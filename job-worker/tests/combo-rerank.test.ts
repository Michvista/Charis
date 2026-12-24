import assert from "node:assert/strict";
import { GeneratedCombo, rerankCombos } from "../src/processors/combo.processor";
import { taggingPrompt } from "../src/processors/tagging.processor";

const combo = (comboId: string, score: number): GeneratedCombo => ({ comboId, score, items: [] });

async function main(): Promise<void> {
  const result = await rerankCombos([combo("a", 80), combo("b", 70), combo("c", 60)], async (value) => {
    if (value.comboId === "a") throw new Error("model unavailable");
    return {
      confirmed: true,
      visualScore: value.comboId === "b" ? 100 : 40,
      visualNotes: "Nice balance.",
    };
  });

  assert.deepEqual(
    result.map((value) => [value.comboId, value.finalScore]),
    [["b", 85], ["a", 80], ["c", 50]],
    "one failed check keeps its engine score and does not drop the rest",
  );
  assert.equal(result[1].visualNotes, undefined, "no made-up notes for an unchecked look");
  assert.deepEqual(await rerankCombos([], async () => { throw new Error("unused"); }), []);

  let calls = 0;
  const many = await rerankCombos(
    [90, 95, 80, 85, 99, 70].map((score) => combo(String(score), score)),
    async () => { calls += 1; return { confirmed: true, visualScore: 10, visualNotes: "Clash." }; },
  );
  assert.equal(calls, 4, "only the strongest looks cost a Gemini call");
  assert.deepEqual(many.map((value) => value.comboId), ["99", "95", "90", "85", "80", "70"]);

  const slow = await rerankCombos(
    [90, 80].map((score) => combo(String(score), score)),
    (value) => value.score === 80
      ? Promise.resolve({ confirmed: true, visualScore: 100, visualNotes: "Lovely." })
      : new Promise(() => {}), // never answers
    50,
  );
  assert.deepEqual(slow.map((value) => value.finalScore), [90, 90], "a silent Gemini cannot hold up the looks");

  const prompt = taggingPrompt("Loafers", "shoes");
  assert.ok(prompt.includes('"Loafers"') && prompt.includes("SHOES"), "tagging sees the owner's label");
  assert.ok(!taggingPrompt().includes("owner"));

  console.log("combo rerank checks passed");
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});
