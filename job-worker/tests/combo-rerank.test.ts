import assert from "node:assert/strict";
import { GeneratedCombo, rerankCombos } from "../src/processors/combo.processor";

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

  console.log("combo rerank checks passed");
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});
