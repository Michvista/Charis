// BullMQ queue publisher

import IORedis from "ioredis";
import { Queue } from "bullmq";
import { getRedisConnection } from "./redis";

export interface ComboGenerationJobData {
  outfitId: string;
  wardrobeItems: Array<{
    id: string;
    imageUrl?: string;
    category: string;
    colorHex: string;
    formalityLevel?: number;
    seasonTags?: string[];
  }>;
  occasion: string;
  occasionFormality: number;
  targetSeason?: string;
  maxResults?: number;
}

export interface VerdictJobData {
  outfitId: string;
  items: Array<{
    imageUrl: string;
    category: string;
    colorHex: string;
    formalityLevel: number;
  }>;
  occasion: string;
  occasionFormality: number;
}

// ioredis queues commands while it is offline, so without a limit an unreachable
// Redis would leave the HTTP request hanging instead of failing.
const PUBLISH_TIMEOUT_MS = 5_000;

function withTimeout<T>(work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Queue did not respond in time")), PUBLISH_TIMEOUT_MS);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

const JOB_OPTIONS = {
  removeOnComplete: { age: 24 * 3600, count: 500 },
  removeOnFail: { age: 7 * 24 * 3600, count: 500 },
};

export class BullMQPublisher {
  private readonly connection: IORedis;
  private readonly comboQueue: Queue<ComboGenerationJobData>;
  private readonly verdictQueue: Queue<VerdictJobData>;

  constructor() {
    this.connection = getRedisConnection();
    this.comboQueue = new Queue<ComboGenerationJobData>("combo-generation", {
      connection: this.connection as any,
    });
    this.verdictQueue = new Queue<VerdictJobData>("outfit-verdict", {
      connection: this.connection as any,
    });
  }

  /** Returns false when the queue is unreachable, so the caller can do without it. */
  async publishComboJob(data: ComboGenerationJobData): Promise<boolean> {
    try {
      await withTimeout(this.comboQueue.add("combo-generation", data, JOB_OPTIONS));
      return true;
    } catch (error) {
      console.error("[combos] failed to publish combo job:", (error as Error).message);
      return false;
    }
  }

  async publishVerdictJob(data: VerdictJobData): Promise<string> {
    // Verdicts REQUIRE the worker, so a Redis failure stays loud here.
    const job = await withTimeout(this.verdictQueue.add("outfit-verdict", data, JOB_OPTIONS));
    return job.id || "job-queued";
  }
}
