// Evaluate verdict use case

import { IUseCase } from "../../common/use-case.interface";
import {
  EvaluateVerdictDTO,
  VerdictResponseDTO,
} from "../dtos/verdict-response.dto";
import { IOutfitRepository } from "../../../domain/outfit/repositories/outfit.repository.interface";
import { IOccasionRepository } from "../../../domain/occasion/repositories/occasion.repository.interface";
import { Outfit } from "../../../domain/outfit/aggregates/outfit.aggregate";
import { OutfitItem } from "../../../domain/outfit/entities/outfit-item.domain-entity";
import { CompatibilityScore } from "../../../domain/outfit/value-objects/compatibility-score.vo";
import { BullMQPublisher } from "../../../infrastructure/queue/bullmq-combos.publisher";

export function typicalFormality(items: Array<{ formalityLevel?: number }>): number {
  const levels = items.flatMap((item) => (item.formalityLevel ? [item.formalityLevel] : []));
  return levels.length ? Math.round(levels.reduce((sum, level) => sum + level, 0) / levels.length) : 3;
}

export class EvaluateVerdictUseCase implements IUseCase<
  EvaluateVerdictDTO,
  VerdictResponseDTO
> {
  constructor(
    private outfitRepo: IOutfitRepository,
    private occasionRepo: IOccasionRepository,
    private publisher: BullMQPublisher,
  ) {}

  async execute(request: EvaluateVerdictDTO): Promise<VerdictResponseDTO> {
    const chosen = request.occasionId ? await this.occasionRepo.findById(request.occasionId) : null;
    // With no occasion picked, judge the pieces at the level they are already at.
    const occasion = chosen ?? {
      name: "everyday wear, with no particular event in mind",
      formalityLevel: typicalFormality(request.items),
    };

    const outfitItems = request.items.map((i) =>
      OutfitItem.create({
        wardrobeItemId: i.wardrobeItemId,
        itemRole: i.itemRole,
      }),
    );

    const outfit = Outfit.create({
      userId: request.userId,
      occasionId: request.occasionId,
      compatibilityScore: CompatibilityScore.create(0).getValue(),
      verdictText: "processing",
      status: "pending",
      items: outfitItems,
    });

    const savedOutfit = await this.outfitRepo.save(outfit);

    const job = {
      outfitId: savedOutfit.id,
      items: request.items.map((item) => ({
        imageUrl: item.imageUrl || "",
        category: item.itemRole,
        colorHex: item.colorHex || "",
        formalityLevel: item.formalityLevel ?? occasion.formalityLevel,
      })),
      occasion: occasion.name,
      occasionFormality: occasion.formalityLevel,
    };

    try {
      await this.publisher.publishVerdictJob(job);
    } catch (error) {
      savedOutfit.fail("The style check could not be started.");
      await this.outfitRepo.save(savedOutfit);
      throw error;
    }

    return {
      outfitId: savedOutfit.id,
      status: "processing",
    };
  }
}
