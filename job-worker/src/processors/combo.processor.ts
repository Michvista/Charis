import { Worker } from "bullmq";
import {
  callGeminiVision,
  parseGeminiJson,
  validateComboVisualResult,
  ValidatedGeminiComboVisualResult,
} from "../shared/gemini";
import { sendJson } from "../shared/http";
import { createWorkerOptions } from "../shared/worker-options";
import { ComboJobData } from "../queues/combo.queue";

const getStylingServiceBaseUrl = (): string =>
  process.env.STYLING_SERVICE_INTERNAL_URL || process.env.STYLING_SERVICE_URL || "http://charis_styling:3300";

const getVerdictCompleteUrl = (outfitId: string): string =>
  `${getStylingServiceBaseUrl()}/verdict/${outfitId}/complete`;

export interface GeneratedCombo {
  items: Array<{
    id: string;
    imageUrl?: string;
    category: string;
    colorHex: string;
    formalityLevel?: number;
    seasonTags?: string[];
  }>;
  score: number;
  comboId?: string;
  finalScore?: number;
  visualScore?: number;
  visualNotes?: string;
  confirmed?: boolean;
}

const COMBO_PROMPT = (occasion: string) =>
  `These clothing items are intended for ${occasion}. Do they work together visually? Check pattern clashes, colour harmony, and overall aesthetic.
Return ONLY valid JSON with no markdown:
{
  confirmed: boolean,
  visualScore: number 0-100,
  visualNotes: string one sentence max
}`;

const RERANK_CONCURRENCY = 3;
// Each check is one Gemini call, so only the strongest looks get one.
const VISUAL_CHECKS = 4;
// After this long, people get the engine's ranking rather than a spinner.
const VISUAL_BUDGET_MS = 20_000;

/**
 * Blends the style engine's score with a visual check, a few looks at a time.
 * The visual check is a bonus: when it fails for a look, that look keeps its
 * engine score instead of taking every other suggestion down with it.
 */
export async function rerankCombos(
  combos: GeneratedCombo[],
  check: (combo: GeneratedCombo) => Promise<ValidatedGeminiComboVisualResult>,
  budgetMs = VISUAL_BUDGET_MS,
): Promise<Array<GeneratedCombo & { finalScore: number }>> {
  const byScore = [...combos].sort((left, right) => Number(right.score) - Number(left.score));
  const queue = byScore.slice(0, VISUAL_CHECKS);
  const unchecked = byScore.slice(VISUAL_CHECKS);
  const reranked: Array<GeneratedCombo & { finalScore: number }> = [];

  let expire: ReturnType<typeof setTimeout> | undefined;
  const outOfTime = new Promise<never>((_, reject) => {
    expire = setTimeout(() => reject(new Error("visual checks ran out of time")), budgetMs);
  });
  outOfTime.catch(() => {}); // it may fire when nobody is waiting on it

  async function drain(): Promise<void> {
    for (let combo = queue.shift(); combo; combo = queue.shift()) {
      try {
        const visual = await Promise.race([check(combo), outOfTime]);
        reranked.push({
          ...combo,
          ...visual,
          finalScore: Number(combo.score) * 0.5 + visual.visualScore * 0.5,
        });
      } catch (error) {
        console.warn(
          "[combo-generation] visual check failed, keeping engine score:",
          error instanceof Error ? error.message : error,
        );
        reranked.push({ ...combo, finalScore: Number(combo.score) });
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(RERANK_CONCURRENCY, combos.length) }, drain));
  clearTimeout(expire);
  reranked.sort((left, right) => right.finalScore - left.finalScore);
  // A look nobody checked shouldn't outrank one that was, so its score is capped.
  const ceiling = reranked.at(-1)?.finalScore ?? 100;
  return [
    ...reranked,
    ...unchecked.map((combo) => ({ ...combo, finalScore: Math.min(ceiling, Number(combo.score)) })),
  ];
}

export function startComboWorker(): Worker<ComboJobData> {
  return new Worker<ComboJobData>(
    "combo-generation",
    async (job) => {
      const {
        outfitId,
        wardrobeItems,
        occasion,
        occasionFormality,
        targetSeason,
        maxResults,
      } = job.data;
      console.log(`[combo-generation] started job ${job.id} for outfit ${outfitId}`);

      try {
        const response = await sendJson<{ combinations: GeneratedCombo[]; status: string }>(
          `${getStylingServiceBaseUrl()}/combos/generate-sync`,
          "POST",
          {
            wardrobeItems,
            occasion,
            occasionFormality,
            targetSeason,
            maxResults,
          },
          {
            Authorization: `Bearer ${process.env.INTERNAL_API_KEY || ""}`,
          },
        );

        const topCombos = (response.combinations || []).slice(0, 10);
        const imageFor = new Map(wardrobeItems.map((item) => [item.id, item.imageUrl]));
        const prompt = `${COMBO_PROMPT(occasion)}${targetSeason ? ` Season context: ${targetSeason}.` : ""}`;

        const reranked = await rerankCombos(topCombos, async (combo) => {
          const imageUrls = combo.items
            .map((item) => item.imageUrl || imageFor.get(item.id))
            .filter((url): url is string => Boolean(url));
          const raw = await callGeminiVision(prompt, imageUrls);
          return validateComboVisualResult(parseGeminiJson(raw));
        });

        await sendJson(
          getVerdictCompleteUrl(outfitId),
          "PATCH",
          {
            combos: reranked,
            status: "done",
          },
          {
            Authorization: `Bearer ${process.env.INTERNAL_API_KEY || ""}`,
          },
        );

        console.log(`[combo-generation] completed job ${job.id} for outfit ${outfitId}`);
      } catch (error) {
        console.error(`[combo-generation] failed job ${job.id} for outfit ${outfitId}`, error);
        await sendJson(
          getVerdictCompleteUrl(outfitId),
          "PATCH",
          {
            status: "failed",
            errorMessage: error instanceof Error ? error.message : "Combo worker failed",
          },
          {
            Authorization: `Bearer ${process.env.INTERNAL_API_KEY || ""}`,
          },
        ).catch((patchError) => {
          console.error(`[combo-generation] failed to mark outfit ${outfitId} as failed`, patchError);
        });
        throw error;
      }
    },
    createWorkerOptions(),
  );
}
