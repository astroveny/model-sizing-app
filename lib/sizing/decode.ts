// Ref: [4] Kwon et al. 2023 — batching amortises weight reads
// Ref: [8] HF — "A guide to LLM inference and performance"
// Ref: [10] vLLM docs — memory bandwidth sizing

import type { SizingInput, DecodeResult, ShardingResult } from "./types";
import { lookupThroughput, paramsToSizeBucket } from "./catalog";
import { batchPerReplica, isMla, kvPerSeqGb, vramModelGb } from "./memory";
import { ppOverheadFactor, tpOverheadFactor } from "./sharding";

/** Memory Bandwidth Utilization — achievable with vLLM/TRT-LLM on modern GPUs */
const DEFAULT_MBU = 0.70;

/**
 * How ITL grows with batch: ITL(batch) = ITL(1) × batch^0.26. Fitted to the batch-1 / 8 / 32
 * scaling in data/throughput.json (dense models only); to be replaced by measurements (Phase 19).
 * Ref: docs/sizing-math.md §4.4
 */
const BATCH_ITL_EXPONENT = 0.26;

/**
 * Analytical ITL for one sequence, from memory bandwidth (Ref: [8]; docs/sizing-math.md §4.2):
 *   bytes_per_gpu = weights / TP + KV (GQA: / TP; MLA latent: not split)
 *   itl_1 = bytes_per_gpu / (gpu_bw × mbu) / (tp_overhead × pp_overhead)
 * TP is applied once, to the bytes. PP adds no speed-up: a token passes every stage in turn.
 */
function singleSequenceItlMs(input: SizingInput, sharding: ShardingResult): number {
  const { tensorParallelism: tp, pipelineParallelism: pp } = sharding;
  const weightBytesPerGpu = (vramModelGb(input.paramsB, input.quantization) * 1e9) / tp;

  // KV at the mid-decode context. GQA heads split across TP; an MLA latent cannot be split, so
  // every TP GPU reads the whole latent (§5.5).
  const avgContext = Math.min(input.avgInputTokens + input.avgOutputTokens / 2, input.contextLength);
  const kvBytes = kvPerSeqGb(input, avgContext, input.fp8KvCache) * 1e9;
  const kvBytesPerGpu = isMla(input) ? kvBytes : kvBytes / tp;

  const gpuBytesPerSec = input.gpu.memory_bandwidth_gbps * 1e9 * DEFAULT_MBU;
  const overhead = tpOverheadFactor(tp) * ppOverheadFactor(pp);
  return ((weightBytesPerGpu + kvBytesPerGpu) / gpuBytesPerSec / overhead) * 1000;
}

/**
 * Decode calculator.
 * Prefers empirical throughput lookup; falls back to analytical estimate.
 * ITL is per user; throughput is per replica (the whole batch): throughput = batch / ITL.
 * Ref: [4] §4, [8]
 */
export function computeDecode(
  input: SizingInput,
  sharding: ShardingResult
): DecodeResult {
  const bucket = paramsToSizeBucket(input.paramsB);
  const batchSize = batchPerReplica(input.concurrentUsers); // same batch memory.ts sizes KV for
  const nearestBatch = batchSize >= 16 ? 32 : batchSize >= 4 ? 8 : 1;

  const lookupTps = lookupThroughput(
    input.gpu.id,
    bucket,
    input.quantization,
    nearestBatch as 1 | 8 | 32
  );

  let itlMs: number;
  let tpsPerReplica: number;
  let usedLookup = false;
  let confidence: DecodeResult["confidence"] = "medium";

  if (lookupTps !== null) {
    // Empirical path: the table holds tok/s for the whole batch of the row used
    tpsPerReplica = lookupTps;
    itlMs = (nearestBatch * 1000) / tpsPerReplica;
    usedLookup = true;
    confidence = "high";
  } else {
    // Analytical fallback
    itlMs = singleSequenceItlMs(input, sharding) * Math.pow(batchSize, BATCH_ITL_EXPONENT);
    tpsPerReplica = itlMs > 0 ? (batchSize * 1000) / itlMs : 1;
    confidence = "low";
  }

  return {
    itlMs,
    decodeTokensPerSecPerReplica: tpsPerReplica,
    mbu: DEFAULT_MBU,
    usedLookupTable: usedLookup,
    confidence,
  };
}
