// Opens the live demo the way a judge would, and checks every page has something on it,
// works, and is quick enough.
//
//   npm install --no-save playwright && npx playwright install chromium
//   node scripts/judge-check.mjs [site] [folder for screenshots]
//
// It asks the AI a few questions but never starts a try-on, so it costs no Clothsy credits.
import { chromium } from 'playwright';

const site = process.argv[2] ?? 'https://charis-flame.vercel.app';
const shots = process.argv[3];
const proxy = process.env.HTTPS_PROXY && { server: process.env.HTTPS_PROXY };
const problems = [];

const browser = await chromium.launch({ proxy: proxy || undefined });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
context.setDefaultTimeout(30_000);

async function step(name, limitSeconds, run) {
  const start = Date.now();
  try {
    await run();
    const took = (Date.now() - start) / 1000;
    const slow = took > limitSeconds;
    if (slow) problems.push(`${name}: took ${took.toFixed(1)}s, target ${limitSeconds}s`);
    console.log(`${slow ? 'SLOW' : 'ok  '} ${took.toFixed(1).padStart(5)}s  ${name}`);
  } catch (err) {
    problems.push(`${name}: ${err.message.split('\n')[0]}`);
    console.log(`FAIL        ${name}`);
  }
}

async function visit(path, limitSeconds, expected, act) {
  const page = await context.newPage();
  page.on('pageerror', (err) => problems.push(`${path}: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 400 && /charis|onrender/.test(res.url())) problems.push(`${path}: ${res.status()} from ${res.url()}`);
  });
  await step(path, limitSeconds, async () => {
    await page.goto(site + path);
    for (const text of expected) await page.getByText(text).first().waitFor();
  });
  if (act) await act(page);
  if (shots) {
    await page.waitForTimeout(4000);
    await page.screenshot({ path: `${shots}/${path.slice(1) || 'home'}.png`, fullPage: true });
  }
  await page.close();
}

const start = await context.newPage();
await step('all three servers wake up', 60, async () => {
  const awake = await (await fetch(`${site}/api/wake`)).json();
  const asleep = Object.keys(awake).filter((name) => !awake[name]);
  if (asleep.length) throw new Error(`still asleep: ${asleep.join(', ')}`);
});
await step('open the demo', 8, async () => {
  await start.goto(`${site}/login`);
  await start.getByRole('button', { name: 'Try the demo' }).click();
  await start.waitForURL('**/fitting-room');
});

await Promise.all([
  visit('/', 10, ["You're in a demo", 'Recent Additions'], (page) =>
    step('today’s suggestion uses their own clothes', 15, () =>
      page.locator('p.serif').filter({ hasText: /shirt|jeans|trousers|jumper|dress|skirt/i }).first().waitFor())),
  visit('/wardrobe', 8, ['White cotton shirt']),
  visit('/outfits', 8, ['3 outfits saved', 'monochrome']),
  visit('/analytics', 8, ["Money you didn't spend", '1 thing you checked']),
  visit('/settings', 8, ['demo_']),
  visit('/trips', 8, ['Long weekend in Lisbon', 'Birthday dinner', 'What to wear']),
  visit('/social', 8, ['Too plain?', 'Four things I already had'], (page) =>
    step('accept a friend request', 8, async () => {
      await page.getByRole('button', { name: 'My Profile' }).click();
      await page.getByRole('button', { name: 'Accept', exact: true }).click();
      await page.getByRole('button', { name: 'Community Feed' }).click();
      await page.getByText('First time wearing this skirt').waitFor();
    })),
  visit('/advisor', 8, ['Gold statement hoop earrings'], (page) =>
    step('ask the style advisor', 25, async () => {
      await page.getByPlaceholder('e.g. Birthday dinner').fill('First day at a new office job');
      await page.getByRole('button', { name: /Ask AI/ }).click();
      await page.getByText("Stylist's Overview").waitFor();
    })),
  visit('/styling', 8, ['3 Selected'], (page) =>
    step('AI verdict on an outfit', 25, async () => {
      await page.getByRole('button', { name: /AI Verdict/i }).click();
      await page.getByRole('button', { name: /Save Outfit/i }).and(page.locator(':enabled')).waitFor();
    })),
  visit('/fitting-room', 8, ['White cotton shirt and black wide-leg trousers']),
]);

// On a phone, nothing should spill off the side.
await start.setViewportSize({ width: 390, height: 844 });
for (const path of ['/', '/wardrobe', '/outfits', '/analytics', '/trips', '/social', '/advisor', '/styling', '/fitting-room']) {
  await start.goto(site + path);
  await start.getByText("You're in a demo").waitFor();
  await start.waitForTimeout(1000);
  const spill = await start.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (spill > 1) problems.push(`${path}: ${spill}px too wide on a phone`);
}
console.log('ok          phone layout measured');

await browser.close();
console.log(problems.length ? `\n${problems.length} problem(s):\n- ${problems.join('\n- ')}` : '\nNo problems.');
process.exit(problems.length ? 1 : 0);
