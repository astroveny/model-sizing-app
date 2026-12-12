// Ref: [4] Kwon et al. 2023 — PagedAttention memory management
// Ref: [7] HF "Making LLMs Go Brrr"

import type { SizingInput, MemoryResult } from "./types";

const BYTES_PER_PARAM: Record<string, number> = {
  fp32: 4,
  fp16: 2,
  bf16: 2,
  fp8: 1,
  int8: 1,
  int4: 0.5,
};

function bytesPerParam(quantization: string): number {
  return BYTES_PER_PARAM[quantization.toLowerCase()] ?? 2;
}

/**
 * Model weight VRAM in GB.
 * For MoE: uses total params (all experts must be resident).
 * Ref: [1] §2.1
 */
export function vramModelGb(paramsB: number, quantization: string): number {
  return (paramsB * 1e9 * bytesPerParam(quantization)) / 1e9;
}

/**
 * KV cache VRAM for one sequence of `contextLength` tokens, in GB.
 * Uses GQA-aware formula: 2 × layers × (kv_heads × head_dim) × bytes × context_length.
 * Ref: [4] §2.2; [7]
 */
export function kvCachePerRequestGb(
  numLayers: number,
  numKvHeads: number,
  headDim: number,
  contextLength: number,
  fp8KvCache: boolean
): number {
  const bytesKv = fp8KvCache ? 1 : 2; // FP8 KV halves cache size
  const bytesPerToken = 2 * numLayers * numKvHeads * headDim * bytesKv;
  return (bytesPerToken * contextLength) / 1e9;
}

/**
 * Largest batch (in-flight sequences) one replica is assumed to hold.
 * Matches the largest batch in data/throughput.json, which decode also uses.
 * Cautious: vLLM's default max_num_seqs is 256. Ref: docs/sizing-math.md §2.3, §4.4
 */
export const MAX_BATCH_PER_REPLICA = 32;

/** In-flight sequences per replica: concurrent users capped at MAX_BATCH_PER_REPLICA, at least 1. */
export function batchPerReplica(concurrentUsers: number): number {
  return Math.min(MAX_BATCH_PER_REPLICA, Math.max(1, Math.floor(concurrentUsers)));
}

/**
 * VRAM needed for one replica (Ref: docs/sizing-math.md §2.3):
 *   kv_replica = max(batch_per_replica × kv_per_seq(avg_context), kv_per_seq(max_context))
 *   vram_total = vram_model + kv_replica + 15% overhead (PagedAttention; Ref: [4])
 * avg_context = avg input + avg output tokens (a sequence at the end of generation),
 * capped at the context length. The max-context term makes sure one full-length request fits.
 */
export function computeMemory(input: SizingInput): MemoryResult {
  const vramModel = vramModelGb(input.paramsB, input.quantization);

  const kvPerSeq = (tokens: number) =>
    kvCachePerRequestGb(input.numLayers, input.numKvHeads, input.headDim, tokens, input.fp8KvCache);

  const avgContext = Math.min(input.avgInputTokens + input.avgOutputTokens, input.contextLength);
  const kvPerSeqMax = kvPerSeq(input.contextLength);
  const kvPerSeqAvg = kvPerSeq(avgContext);
  const batch = batchPerReplica(input.concurrentUsers);

  const kvTotal = Math.max(batch * kvPerSeqAvg, kvPerSeqMax);

  // 15% overhead: activations, CUDA context, framework, fragmentation (Ref: [4])
  const vramOverhead = 0.15 * (vramModel + kvTotal);
  const vramTotal = vramModel + kvTotal + vramOverhead;

  return {
    vramModelGb: vramModel,
    kvCachePerRequestGb: kvPerSeqMax,
    kvCachePerSeqAvgGb: kvPerSeqAvg,
    batchPerReplica: batch,
    kvCacheTotalGb: kvTotal,
    vramOverheadGb: vramOverhead,
    vramTotalGb: vramTotal,
  };
}
