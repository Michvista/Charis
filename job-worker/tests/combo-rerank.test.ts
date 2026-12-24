import assert from "node:assert/strict";
import { describeLooks, GeneratedCombo, readLooks, rerankCombos } from "../src/processors/combo.processor";
import { taggingPrompt } from "../src/processors/tagging.processor";

const combo = (comboId: string, score: number): GeneratedCombo => ({ comboId, score, items: [] });

async function main(): Promise<void> {
  const visual = (visualScore: number) => ({ confirmed: true, visualScore, visualNotes: "Nice balance." });

  // Looks 2 and 3 were judged; look 1 came back unusable.
  const result = await rerankCombos([combo("a", 80), combo("b", 70), combo("c", 60)], async () =>
    readLooks({ looks: [{ look: 1, visualScore: "high" }, { look: 2, ...visual(100) }, { look: 3, ...visual(40) }] }));
  assert.deepEqual(
    result.map((value) => [value.comboId, value.finalScore]),
    [["b", 85], ["a", 80], ["c", 50]],
    "a look without a usable check keeps its engine score",
  );
  assert.equal(result[1].visualNotes, undefined, "no made-up notes for an unchecked look");
  assert.deepEqual(await rerankCombos([], async () => { throw new Error("unused"); }), []);

  const failed = await rerankCombos([combo("a", 80)], async () => { throw new Error("quota"); });
  assert.deepEqual(failed.map((value) => value.finalScore), [80]);

  let calls = 0;
  const many = await rerankCombos(
    [90, 95, 80, 85, 99, 70].map((score) => combo(String(score), score)),
    async (looks) => { calls += 1; return new Map(looks.map((_, index) => [index, visual(10)])); },
  );
  assert.equal(calls, 1, "one Gemini call per build");
  assert.deepEqual(many.map((value) => value.comboId), ["99", "95", "90", "85", "80", "70"]);

  const slow = await rerankCombos([combo("a", 90)], () => new Promise(() => {}), 50);
  assert.deepEqual(slow.map((value) => value.finalScore), [90], "a silent Gemini cannot hold up the looks");

  const item = (id: string) => ({ id, category: "top", colorHex: "#000000" });
  const { prompt: looksPrompt, imageUrls } = describeLooks(
    [{ score: 1, items: [item("x"), item("y")] }, { score: 1, items: [item("x"), item("z")] }],
    new Map([["x", "http://x"], ["y", "http://y"], ["z", "http://z"]]),
    "work",
  );
  assert.deepEqual(imageUrls, ["http://x", "http://y", "http://z"], "a shared piece is sent once");
  assert.ok(looksPrompt.includes("Look 2: photos 1, 3"));

  const prompt = taggingPrompt("Loafers", "shoes");
  assert.ok(prompt.includes('"Loafers"') && prompt.includes("SHOES"), "tagging sees the owner's label");
  assert.ok(!taggingPrompt().includes("owner"));

  console.log("combo rerank checks passed");
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});
