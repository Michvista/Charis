import { NextResponse } from 'next/server';

type Piece = { name: string; category: string };
type Suggestion = { title: string; detail: string };

const TIME_LIMIT_MS = 8000;
const MAX_PIECES = 100;

const text = (value: unknown, max = 60) =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';

function cleanWardrobe(value: unknown): Piece[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, MAX_PIECES)
    .map((piece) => ({ name: text(piece?.name), category: text(piece?.category, 20) }))
    .filter((piece) => piece.name);
}

/** Used without AI: something plain that suits the temperature, from their own clothes when possible. */
function plainSuggestion(celsius: number | null, wardrobe: Piece[]): Suggestion {
  const cold = celsius !== null && celsius < 15;
  const first = (category: string) => wardrobe.find((piece) => piece.category === category)?.name;
  const pieces = [first('top'), first('bottom'), cold ? first('outerwear') : undefined].filter(Boolean);
  if (first('top') && first('bottom')) {
    return { title: pieces.join(', '), detail: cold ? 'Take the extra layer, it is cold out.' : 'An easy one for today.' };
  }
  if (celsius === null) return { title: 'Your favourite jeans and a clean shirt', detail: 'Hard to get wrong.' };
  if (cold) return { title: 'Warm knit and a proper coat', detail: 'It is cold out, so layer up.' };
  if (celsius > 24) return { title: 'Linen shirt and loose trousers', detail: 'Light layers for the heat.' };
  return { title: 'Light jacket and straight trousers', detail: 'Easy to take off if it warms up.' };
}

async function askAI(situation: string, wardrobe: Piece[], apiKey: string): Promise<Suggestion | null> {
  const names = new Map(wardrobe.map((piece) => [piece.name.toLowerCase(), piece.name]));
  const rules = wardrobe.length
    ? 'Choose one outfit using only pieces from their wardrobe: a top with a bottom, or a dress, plus shoes, and ' +
      'outerwear if it is cold. Respond with JSON: {"pieces": [exact names from the list], "detail": string}.'
    : 'Suggest a simple outfit most people could put together. Respond with JSON: {"title": "2 to 5 words", "detail": string}.';

  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    signal: AbortSignal.timeout(TIME_LIMIT_MS),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: 'openai/gpt-oss-120b',
      reasoning_effort: 'low',
      temperature: 0.9,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: `You suggest what to wear today. ${rules} The detail is one plain, friendly sentence under 15 words on why it suits today.`,
        },
        {
          role: 'user',
          content: [
            situation,
            wardrobe.length && `Wardrobe:\n${wardrobe.map((piece) => `- ${piece.name} (${piece.category})`).join('\n')}`,
          ].filter(Boolean).join('\n\n'),
        },
      ],
    }),
  });
  if (!res.ok) throw new Error(`Groq answered ${res.status}`);

  const answer = JSON.parse((await res.json()).choices?.[0]?.message?.content || '{}');
  const detail = text(answer.detail, 160);
  if (!wardrobe.length) return text(answer.title) ? { title: text(answer.title), detail } : null;

  // Only show pieces they really own.
  const pieces = (Array.isArray(answer.pieces) ? answer.pieces : [])
    .flatMap((name: unknown) => names.get(text(name).toLowerCase()) ?? []);
  return pieces.length >= 2 ? { title: pieces.join(', '), detail } : null;
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const celsius = typeof body?.celsius === 'number' ? Math.round(body.celsius) : null;
  const wardrobe = cleanWardrobe(body?.wardrobe);
  const situation = [
    celsius !== null ? `It is ${celsius}°C` : 'The weather is unknown, so do not mention it',
    text(body?.condition) && `weather: ${text(body.condition)}`,
    text(body?.season) && `season: ${text(body.season)}`,
    text(body?.localTime) && `local time: ${text(body.localTime)}`,
  ].filter(Boolean).join(', ');

  const apiKey = process.env.GROQ_API_KEY;
  if (apiKey) {
    try {
      const suggestion = await askAI(situation, wardrobe, apiKey);
      if (suggestion) return NextResponse.json({ ...suggestion, source: 'groq-ai' });
    } catch (err) {
      console.warn('[today-suggestion] AI unavailable:', err);
    }
  }
  return NextResponse.json({ ...plainSuggestion(celsius, wardrobe), source: 'plain' });
}
