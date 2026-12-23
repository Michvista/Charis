import { randomUUID } from "node:crypto";

// Combo backtracking domain service

import {
  CompatibilityContext,
  StyleCompatibilityService,
  StyleItemInput,
} from "../../shared/services/style-compatibility.service";

export interface WardrobeItemInput {
  id: string;
  imageUrl?: string;
  category: "TOP" | "BOTTOM" | "SHOES" | "OUTERWEAR" | "ACCESSORY" | "DRESS" | "BAG";
  colorHex: string;
  formalityLevel?: number;
  seasonTags?: string[];
}

export interface CombinationResult {
  comboId: string;
  items: WardrobeItemInput[];
  score: number;
}

export interface ComboSearchOptions {
  occasionFormality?: number;
  targetSeason?: string;
  maxResults?: number;
}

export class ComboBacktrackingDomainService {
  private readonly compatibilityService = new StyleCompatibilityService();
  private readonly requiredRoles = ["TOP", "BOTTOM", "SHOES"];
  private readonly dressReplaces = ["TOP", "BOTTOM"];
  private readonly roleOrder = ["DRESS", "TOP", "BOTTOM", "SHOES", "OUTERWEAR", "BAG", "ACCESSORY"];
  // Up to this many possible outfits the search is exact. Beyond it, only the
  // most promising pieces per role are combined so a big wardrobe stays fast.
  private readonly maxSearchSpace = 20_000;

  public generateCombinations(
    items: WardrobeItemInput[],
    options: ComboSearchOptions = {},
  ): CombinationResult[] {
    const topN: CombinationResult[] = [];
    
    const current: WardrobeItemInput[] = [];
    const context: CompatibilityContext = {
      occasionFormality: options.occasionFormality,
      targetSeason: options.targetSeason,
    };
    const groups = this.limitSearchSpace(this.groupByRole(items), context);
    const maxResults = options.maxResults ?? Number.POSITIVE_INFINITY;
    const rankThreshold = { value: Number.NEGATIVE_INFINITY };

    this.backtrack(0, groups, current, topN, context, rankThreshold, maxResults);

    return topN;
  }

  private backtrack(
    roleIndex: number,
    groups: Map<string, WardrobeItemInput[]>,
    current: WardrobeItemInput[],
    topN: CombinationResult[],
    context: CompatibilityContext,
    rankThreshold: { value: number },
    maxResults: number,
  ): void {
    if (roleIndex >= this.roleOrder.length) {
      if (this.isValidCombination(current)) {
        const score = this.scoreCombination(current, context);
        this.insertTopN(topN, {
          comboId: randomUUID(),
          items: [...current],
          score,
        }, maxResults);
        rankThreshold.value = this.getNthBestScore(topN, maxResults);
      }
      return;
    }

    const role = this.roleOrder[roleIndex];

    if (this.dressReplaces.includes(role) && this.hasDress(current)) {
      this.backtrack(roleIndex + 1, groups, current, topN, context, rankThreshold, maxResults);
      return;
    }

    const candidates = this.rankCandidates(groups.get(role) || [], current, context);
    const remainingGroups = this.remainingGroups(groups, roleIndex);

    const optimisticUpperBound = this.compatibilityService.estimateUpperBound(
      current,
      remainingGroups,
      context,
    );

    if (this.shouldPrune(optimisticUpperBound, rankThreshold.value, topN, maxResults)) {
      return;
    }

    if (this.requiredRoles.includes(role) && candidates.length === 0) {
      return;
    }

    if (candidates.length === 0) {
      this.backtrack(roleIndex + 1, groups, current, topN, context, rankThreshold, maxResults);
      return;
    }

    for (const candidate of candidates) {
      current.push(candidate);

      const partialBound = this.compatibilityService.estimateUpperBound(
        current,
        this.remainingGroups(groups, roleIndex + 1),
        context,
      );

      if (!this.shouldPrune(partialBound, rankThreshold.value, topN, maxResults)) {
        this.backtrack(roleIndex + 1, groups, current, topN, context, rankThreshold, maxResults);
      }

      current.pop();
    }

    if (!this.requiredRoles.includes(role)) {
      this.backtrack(roleIndex + 1, groups, current, topN, context, rankThreshold, maxResults);
    }
  }

  private groupByRole(items: WardrobeItemInput[]): Map<string, WardrobeItemInput[]> {
    const groups = new Map<string, WardrobeItemInput[]>();

    for (const item of items) {
      const role = item.category.toUpperCase();
      const bucket = groups.get(role) || [];
      bucket.push(item);
      groups.set(role, bucket);
    }

    return groups;
  }

  private isValidCombination(items: WardrobeItemInput[]): boolean {
    return this.compatibilityService.missingCoreRoles(items.map((item) => item.category)).length === 0;
  }

  private hasDress(items: WardrobeItemInput[]): boolean {
    return items.some((item) => item.category.toUpperCase() === "DRESS");
  }

  private searchSpace(groups: Map<string, WardrobeItemInput[]>): number {
    const size = (role: string) => groups.get(role)?.length ?? 0;
    const bases = size("DRESS") + size("TOP") * size("BOTTOM");
    return (
      bases * size("SHOES") * (size("OUTERWEAR") + 1) * (size("BAG") + 1) * (size("ACCESSORY") + 1)
    );
  }

  private limitSearchSpace(
    groups: Map<string, WardrobeItemInput[]>,
    context: CompatibilityContext,
  ): Map<string, WardrobeItemInput[]> {
    if (this.searchSpace(groups) <= this.maxSearchSpace) {
      return groups;
    }

    const ranked = new Map(
      [...groups].map(([role, items]) => [role, this.rankCandidates(items, [], context)]),
    );
    let limit = Math.max(...[...ranked.values()].map((items) => items.length));
    let limited = ranked;
    while (limit > 1 && this.searchSpace(limited) > this.maxSearchSpace) {
      limit -= 1;
      limited = new Map([...ranked].map(([role, items]) => [role, items.slice(0, limit)]));
    }
    return limited;
  }

  private rankCandidates(
    candidates: WardrobeItemInput[],
    current: WardrobeItemInput[],
    context: CompatibilityContext,
  ): WardrobeItemInput[] {
    return [...candidates].sort((left, right) => {
      const leftScore = this.estimateItemPotential(left, current, context);
      const rightScore = this.estimateItemPotential(right, current, context);
      if (rightScore !== leftScore) {
        return rightScore - leftScore;
      }
      return left.id.localeCompare(right.id);
    });
  }

  private scoreCombination(
    items: WardrobeItemInput[],
    context: CompatibilityContext,
  ): number {
    return this.compatibilityService.scoreOutfit(
      items as unknown as StyleItemInput[],
      context,
    ).score;
  }

  private insertTopN(
    topN: CombinationResult[],
    candidate: CombinationResult,
    maxResults: number,
  ): void {
    topN.push(candidate);
    topN.sort(this.byRank);

    if (topN.length > maxResults) {
      topN.pop();
    }
  }

  private readonly byRank = (left: CombinationResult, right: CombinationResult): number => {
    if (right.score !== left.score) {
      return right.score - left.score;
    }
    const key = (combo: CombinationResult) => combo.items.map((item) => item.id).join(",");
    return key(left).localeCompare(key(right));
  };

  // topN is kept sorted by insertTopN, so the worst kept score is the last one.
  private getNthBestScore(topN: CombinationResult[], maxResults: number): number {
    return topN.length < maxResults
      ? Number.NEGATIVE_INFINITY
      : (topN[topN.length - 1]?.score ?? Number.NEGATIVE_INFINITY);
  }

  private shouldPrune(
    optimisticUpperBound: number,
    threshold: number,
    topN: CombinationResult[],
    maxResults: number,
  ): boolean {
    if (topN.length < maxResults) {
      return false;
    }

    return optimisticUpperBound < threshold;
  }

  private estimateItemPotential(
    candidate: WardrobeItemInput,
    current: WardrobeItemInput[],
    context: CompatibilityContext,
  ): number {
    const roleBonus = ["TOP", "BOTTOM", "SHOES", "DRESS"].includes(candidate.category.toUpperCase())
      ? 10
      : 6;
    const formalityBonus =
      typeof context.occasionFormality === "number"
        ? Math.max(
            0,
            12 - Math.abs((candidate.formalityLevel ?? context.occasionFormality) - context.occasionFormality) * 3,
          )
        : Math.max(0, 10 - Math.abs((candidate.formalityLevel ?? 3) - 3) * 2);
    const colorBonus = current.reduce((sum, item) => {
      return sum + Math.max(0, this.compatibilityService.evaluateColorPair(candidate.colorHex, item.colorHex) * 0.75);
    }, 0);
    const seasonBonus = this.compatibilityService.scoreSeasonCompatibility([candidate], context);

    return roleBonus + formalityBonus + colorBonus + seasonBonus;
  }

  private remainingGroups(
    groups: Map<string, WardrobeItemInput[]>,
    roleIndex: number,
  ): Array<{ role: string; items: WardrobeItemInput[] }> {
    const remaining: Array<{ role: string; items: WardrobeItemInput[] }> = [];

    for (let index = roleIndex; index < this.roleOrder.length; index += 1) {
      const role = this.roleOrder[index];
      const items = groups.get(role);
      if (items && items.length > 0) {
        remaining.push({ role, items });
      }
    }

    return remaining;
  }
}
