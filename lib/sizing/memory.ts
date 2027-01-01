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

/** The model fields the KV formula reads (a subset of SizingInput). */
export type KvLayout = Pick<
  SizingInput,
  "numLayers" | "numKvHeads" | "headDim" | "attentionType" | "kvLoraRank" | "qkRopeHeadDim" | "fullAttentionLayers" | "slidingWindow"
>;

/** True when the layout is MLA with `kvLoraRank` set; otherwise the GQA formula applies. */
export function isMla(layout: KvLayout): boolean {
  return layout.attentionType === "mla" && (layout.kvLoraRank ?? 0) > 0;
}

/**
 * KV bytes one attention layer stores per token (Ref: docs/sizing-math.md §2.2):
 *   gqa: 2 × kv_heads × head_dim × bytes_kv          (K and V per KV head)
 *   mla: (kv_lora_rank + qk_rope_head_dim) × bytes_kv (one compressed latent + RoPE key)
 */
export function kvBytesPerLayerToken(layout: KvLayout, fp8KvCache: boolean): number {
  const bytesKv = fp8KvCache ? 1 : 2;
  if (isMla(layout)) return ((layout.kvLoraRank ?? 0) + (layout.qkRopeHeadDim ?? 0)) * bytesKv;
  return 2 * layout.numKvHeads * layout.headDim * bytesKv;
}

/**
 * KV cache for one sequence of `tokens` tokens, in GB (Ref: docs/sizing-math.md §2.2):
 *   full layers hold every token; the other layers hold min(tokens, sliding_window),
 *   or nothing when there is no window (SSM / linear-attention layers).
 */
export function kvPerSeqGb(layout: KvLayout, tokens: number, fp8KvCache: boolean): number {
  const full = Math.min(layout.numLayers, Math.max(0, layout.fullAttentionLayers ?? layout.numLayers));
  const other = layout.numLayers - full;
  const windowTokens = layout.slidingWindow != null && layout.slidingWindow > 0
    ? Math.min(tokens, layout.slidingWindow)
    : 0;
  const tokenLayers = full * tokens + other * windowTokens;
  return (kvBytesPerLayerToken(layout, fp8KvCache) * tokenLayers) / 1e9;
}

/**
 * GQA KV cache for one sequence of `contextLength` tokens on every layer, in GB.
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
 * VRAM needed for one replica (Ref: docs/sizing-math.md §2.2, §2.3):
 *   kv_replica = max(batch_per_replica × kv_per_seq(avg_context), kv_per_seq(max_context))
 *   vram_total = vram_model + kv_replica + 15% overhead (PagedAttention; Ref: [4])
 * avg_context = avg input + avg output tokens (a sequence at the end of generation),
 * capped at the context length. The max-context term makes sure one full-length request fits.
 */
export function computeMemory(input: SizingInput): MemoryResult {
  const vramModel = vramModelGb(input.paramsB, input.quantization);

  const kvPerSeq = (tokens: number) => kvPerSeqGb(input, tokens, input.fp8KvCache);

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
