/**
 * P14.6b — attention-aware KV cache (MLA, sliding window, hybrid) and the MLA-under-TP fit check.
 * Ref: docs/sizing-math.md §2.2, §5.5; proposal repo-vault/decisions/2026-12-12-proposal-p14.6b-attention-aware-kv.md.
 */

import { describe, it, expect } from "vitest";
import { kvPerSeqGb, kvBytesPerLayerToken, kvCachePerRequestGb, computeMemory, type KvLayout } from "@/lib/sizing/memory";
import { computeSharding, mlaVramPerGpuGb } from "@/lib/sizing/sharding";
import { computeDecode } from "@/lib/sizing/decode";
import type { MemoryResult } from "@/lib/sizing/types";
import { input, gpu, sharding } from "../helpers/sizing-input";

const LLAMA_70B: KvLayout = { numLayers: 80, numKvHeads: 8, headDim: 128 };
// DeepSeek-V3: 61 layers, MLA latent 512 + RoPE key 64. Old catalog approximation: 1 KV head × 512.
const DEEPSEEK_V3: KvLayout = { numLayers: 61, numKvHeads: 1, headDim: 512, attentionType: "mla", kvLoraRank: 512, qkRopeHeadDim: 64 };
// Gemma 2 9B: 42 layers, 8 KV heads × 256, every other layer has a 4,096-token window.
const GEMMA_2_9B: KvLayout = { numLayers: 42, numKvHeads: 8, headDim: 256, attentionType: "gqa", fullAttentionLayers: 21, slidingWindow: 4096 };

describe("kvPerSeqGb — GQA", () => {
  it("matches the plain GQA formula when no layout fields are set", () => {
    expect(kvPerSeqGb(LLAMA_70B, 8192, false)).toBeCloseTo(kvCachePerRequestGb(80, 8, 128, 8192, false), 12);
    expect(kvPerSeqGb(LLAMA_70B, 8192, true)).toBeCloseTo(kvCachePerRequestGb(80, 8, 128, 8192, true), 12);
  });

  it("an explicit 'gqa' with no window changes nothing", () => {
    expect(kvPerSeqGb({ ...LLAMA_70B, attentionType: "gqa" }, 8192, false)).toBeCloseTo(kvPerSeqGb(LLAMA_70B, 8192, false), 12);
  });
});

describe("kvPerSeqGb — MLA", () => {
  it("DeepSeek-V3 KV per token = 61 × 576 × 2 bytes = 70,272 B", () => {
    expect(kvBytesPerLayerToken(DEEPSEEK_V3, false)).toBe(576 * 2);
    expect(kvPerSeqGb(DEEPSEEK_V3, 1, false) * 1e9).toBeCloseTo(70_272, 6);
  });

  it("is ≈ 1.78× less than the old 1 × 512 GQA approximation", () => {
    const old = kvCachePerRequestGb(61, 1, 512, 1, false) * 1e9; // 124,928 B
    expect(old).toBeCloseTo(124_928, 6);
    expect(old / (kvPerSeqGb(DEEPSEEK_V3, 1, false) * 1e9)).toBeCloseTo(1.7778, 3);
  });

  it("halves with FP8 KV cache", () => {
    expect(kvPerSeqGb(DEEPSEEK_V3, 1000, true)).toBeCloseTo(kvPerSeqGb(DEEPSEEK_V3, 1000, false) / 2, 12);
  });

  it("falls back to GQA when kv_lora_rank is missing", () => {
    const partial: KvLayout = { ...DEEPSEEK_V3, kvLoraRank: undefined };
    expect(kvPerSeqGb(partial, 1, false) * 1e9).toBeCloseTo(124_928, 6);
  });
});

describe("kvPerSeqGb — sliding window and hybrid", () => {
  const perLayerToken = 2 * 8 * 256 * 2; // 8,192 B

  it("Gemma 2 is unchanged up to the window (4,096 tokens)", () => {
    expect(kvPerSeqGb(GEMMA_2_9B, 4096, false)).toBeCloseTo((perLayerToken * 42 * 4096) / 1e9, 12);
  });

  it("Gemma 2 window layers stop growing past 4,096 tokens: 0.75× at 8,192", () => {
    const at8k = kvPerSeqGb(GEMMA_2_9B, 8192, false);
    expect(at8k).toBeCloseTo((perLayerToken * (21 * 8192 + 21 * 4096)) / 1e9, 12);
    expect(at8k / kvPerSeqGb({ ...GEMMA_2_9B, fullAttentionLayers: undefined }, 8192, false)).toBeCloseTo(0.75, 10);
    // past the window only the 21 full layers grow
    const growth = kvPerSeqGb(GEMMA_2_9B, 8192, false) - kvPerSeqGb(GEMMA_2_9B, 6000, false);
    expect(growth).toBeCloseTo((perLayerToken * 21 * 2192) / 1e9, 12);
  });

  it("hybrid without a window: non-attention layers hold no KV", () => {
    const hybrid: KvLayout = { numLayers: 40, numKvHeads: 8, headDim: 128, fullAttentionLayers: 10 };
    expect(kvPerSeqGb(hybrid, 8192, false)).toBeCloseTo(kvCachePerRequestGb(10, 8, 128, 8192, false), 12);
  });

  it("full_attention_layers = 0 is honoured (every layer windowed)", () => {
    const allWindow: KvLayout = { numLayers: 40, numKvHeads: 8, headDim: 128, fullAttentionLayers: 0, slidingWindow: 1024 };
    expect(kvPerSeqGb(allWindow, 8192, false)).toBeCloseTo(kvCachePerRequestGb(40, 8, 128, 1024, false), 12);
  });

  it("full_attention_layers is clamped to the layer count", () => {
    expect(kvPerSeqGb({ ...LLAMA_70B, fullAttentionLayers: 500 }, 100, false)).toBeCloseTo(kvPerSeqGb(LLAMA_70B, 100, false), 12);
  });
});

describe("computeMemory uses the attention layout", () => {
  it("DeepSeek-V3 avg-context KV shrinks by the MLA ratio", () => {
    const gqa = computeMemory(input({ paramsB: 671, numLayers: 61, numKvHeads: 1, headDim: 512 }));
    const mla = computeMemory(input({ paramsB: 671, ...DEEPSEEK_V3 }));
    expect(gqa.kvCachePerSeqAvgGb / mla.kvCachePerSeqAvgGb).toBeCloseTo(1.7778, 3);
    expect(gqa.kvCacheTotalGb / mla.kvCacheTotalGb).toBeCloseTo(1.7778, 3);
  });
});

describe("MLA under tensor parallelism (§5.5)", () => {
  // DeepSeek-V3 FP8 weights 671 GB; 32 sequences × 32k tokens of MLA KV = 73.7 GB per replica.
  const kv = 32 * kvPerSeqGb(DEEPSEEK_V3, 32_768, false);
  const memory: MemoryResult = {
    vramModelGb: 671,
    kvCachePerRequestGb: 0,
    kvCachePerSeqAvgGb: 0,
    batchPerReplica: 32,
    kvCacheTotalGb: kv,
    vramOverheadGb: 0.15 * (671 + kv),
    vramTotalGb: 1.15 * (671 + kv),
  };
  const h200 = gpu("h200-sxm");

  it("per-GPU VRAM = (weights / (TP × PP) + latent KV / PP) × 1.15", () => {
    expect(kv).toBeCloseTo(73.69, 1);
    expect(mlaVramPerGpuGb(memory, 8, 1)).toBeCloseTo((671 / 8 + kv) * 1.15, 8); // ≈ 181 GB
  });

  it("raises PP until the replicated latent fits on each H200", () => {
    const s = computeSharding(input({ paramsB: 671, quantization: "fp8", gpu: h200, ...DEEPSEEK_V3 }), memory);
    expect(s.tensorParallelism).toBe(8);
    expect(s.pipelineParallelism).toBe(2); // pp 1: 181 GB > 141; pp 2: 90.6 GB
    expect(mlaVramPerGpuGb(memory, 8, 2)).toBeLessThanOrEqual(h200.vram_gb);
    expect(s.notes.some((n) => n.includes("MLA KV cache is replicated") && n.includes("raised from 1 to 2"))).toBe(true);
  });

  it("GQA with the same totals keeps PP 1 (heads split over TP)", () => {
    const s = computeSharding(input({ paramsB: 671, quantization: "fp8", gpu: h200, numLayers: 61, numKvHeads: 8, headDim: 128 }), memory);
    expect(s.pipelineParallelism).toBe(1);
    expect(s.notes.some((n) => n.includes("MLA"))).toBe(false);
  });

  it("analytical decode reads the whole MLA latent on every TP GPU", () => {
    const base = { paramsB: 671, quantization: "fp8", gpu: h200, avgInputTokens: 30_000, contextLength: 32_768 } as const;
    // Same KV bytes per token as MLA (2 × 1 × 288 × 2 = 576 × 2), but GQA heads split over TP.
    const gqaSameBytes = { numLayers: 61, numKvHeads: 1, headDim: 288 };
    expect(kvPerSeqGb(gqaSameBytes, 1000, false)).toBeCloseTo(kvPerSeqGb(DEEPSEEK_V3, 1000, false), 12);
    // 671B falls in the 1t bucket with no lookup data → analytical path
    const mla = computeDecode(input({ ...base, ...DEEPSEEK_V3 }), sharding(8));
    const gqa = computeDecode(input({ ...base, ...gqaSameBytes }), sharding(8));
    expect(mla.usedLookupTable).toBe(false);
    expect(mla.itlMs).toBeGreaterThan(gqa.itlMs);
    // at TP 1 nothing is split, so they match
    expect(computeDecode(input({ ...base, ...DEEPSEEK_V3 }), sharding(1)).itlMs)
      .toBeCloseTo(computeDecode(input({ ...base, ...gqaSameBytes }), sharding(1)).itlMs, 10);
  });
});
