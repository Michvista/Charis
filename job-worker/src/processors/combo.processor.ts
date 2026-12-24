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

// One Gemini call covers all of these: free keys only get a handful a day.
const VISUAL_CHECKS = 4;
// After this long, people get the engine's ranking rather than a spinner.
const VISUAL_BUDGET_MS = 25_000;

type VisualResults = Map<number, ValidatedGeminiComboVisualResult>;

/** Asks about several looks at once. Shared pieces are only sent one time. */
export function describeLooks(
  combos: GeneratedCombo[],
  imageFor: Map<string, string | undefined>,
  occasion: string,
  season?: string,
): { prompt: string; imageUrls: string[] } {
  const imageUrls: string[] = [];
  const looks = combos.map((combo, index) => {
    const photos = combo.items.flatMap((item) => {
      const url = item.imageUrl || imageFor.get(item.id);
      if (!url) return [];
      if (!imageUrls.includes(url)) imageUrls.push(url);
      return [imageUrls.indexOf(url) + 1];
    });
    return `Look ${index + 1}: photos ${photos.join(", ")}`;
  });
  return {
    imageUrls,
    prompt: `The attached photos are numbered in order, starting at 1. They make up these outfits for ${occasion}${season ? ` in ${season}` : ""}:
${looks.join("\n")}
Judge how each outfit looks as a whole: pattern clashes, colour harmony and overall style. Ignore the background in the photos.
Return ONLY valid JSON with no markdown, with one entry per look:
{ "looks": [{ "look": number, "confirmed": boolean, "visualScore": number 0-100, "visualNotes": string, one sentence max }] }`,
  };
}

/** Keeps every usable answer; one malformed entry doesn't spoil the others. */
export function readLooks(raw: unknown): VisualResults {
  const results: VisualResults = new Map();
  const looks = (raw as { looks?: unknown })?.looks;
  for (const entry of Array.isArray(looks) ? looks : []) {
    try {
      results.set(Number(entry.look) - 1, validateComboVisualResult(entry));
    } catch (error) {
      console.warn("[combo-generation] ignoring an unusable visual check:", error);
    }
  }
  return results;
}

/**
 * Blends the style engine's score with a visual check of the strongest looks.
 * The visual check is a bonus: without one, a look keeps its engine score.
 */
export async function rerankCombos(
  combos: GeneratedCombo[],
  check: (combos: GeneratedCombo[]) => Promise<VisualResults>,
  budgetMs = VISUAL_BUDGET_MS,
): Promise<Array<GeneratedCombo & { finalScore: number }>> {
  if (combos.length === 0) return [];
  const byScore = [...combos].sort((left, right) => Number(right.score) - Number(left.score));
  const strongest = byScore.slice(0, VISUAL_CHECKS);

  let expire: ReturnType<typeof setTimeout> | undefined;
  let visuals: VisualResults = new Map();
  try {
    visuals = await Promise.race([
      check(strongest),
      new Promise<never>((_, reject) => {
        expire = setTimeout(() => reject(new Error("visual check ran out of time")), budgetMs);
      }),
    ]);
  } catch (error) {
    console.warn(
      "[combo-generation] visual check failed, keeping engine scores:",
      error instanceof Error ? error.message : error,
    );
  } finally {
    clearTimeout(expire);
  }

  const reranked = strongest
    .map((combo, index) => {
      const visual = visuals.get(index);
      const score = Number(combo.score);
      return visual
        ? { ...combo, ...visual, finalScore: score * 0.5 + visual.visualScore * 0.5 }
        : { ...combo, finalScore: score };
    })
    .sort((left, right) => right.finalScore - left.finalScore);
  // A look nobody checked shouldn't outrank one that was, so its score is capped.
  const ceiling = reranked.at(-1)?.finalScore ?? 100;
  return [
    ...reranked,
    ...byScore
      .slice(VISUAL_CHECKS)
      .map((combo) => ({ ...combo, finalScore: Math.min(ceiling, Number(combo.score)) })),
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
        const reranked = await rerankCombos(topCombos, async (looks) => {
          const { prompt, imageUrls } = describeLooks(looks, imageFor, occasion, targetSeason);
          return readLooks(parseGeminiJson(await callGeminiVision(prompt, imageUrls)));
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
