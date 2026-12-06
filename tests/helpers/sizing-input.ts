/** Shared SizingInput template for engine unit tests (Llama-3.1-70B FP16 on H100). */

import type { SizingInput, ShardingResult } from "@/lib/sizing/types";
import { seedCatalog } from "./seed-catalog";

export const catalog = seedCatalog();

export function gpu(id: string) {
  const g = catalog.getGpuById(id);
  if (!g) throw new Error(`GPU not in seed catalog: ${id}`);
  return g;
}

export function input(overrides: Partial<SizingInput> = {}): SizingInput {
  return {
    paramsB: 70,
    activeParamsB: 70,
    numLayers: 80,
    numKvHeads: 8,
    headDim: 128,
    architecture: "dense",
    quantization: "fp16",
    contextLength: 8192,
    avgInputTokens: 512,
    avgOutputTokens: 256,
    concurrentUsers: 50,
    targetEndToEndMs: 8000,
    peakBurstMultiplier: 1.5,
    gpu: gpu("h100-sxm"),
    fp8KvCache: false,
    speculativeDecoding: false,
    prefixCaching: false,
    continuousBatching: true,
    flashAttention: false,
    chunkedPrefill: false,
    deploymentPattern: "internal-tool",
    ...overrides,
  };
}

/** Minimal ShardingResult with the given TP (calculators read only TP and gpusPerReplica). */
export function sharding(tp: number, pp = 1): ShardingResult {
  return {
    tensorParallelism: tp,
    pipelineParallelism: pp,
    expertParallelism: 1,
    gpusPerReplica: tp * pp,
    interconnectRecommendation: { intraNode: "nvlink", interNode: "none" },
    notes: [],
  };
}
