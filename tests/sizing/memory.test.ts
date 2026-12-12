/**
 * P14.5 — memory calculator. Ref: [4], [7]; docs/sizing-math.md §2.
 * Expected values hand-calculated for Llama-3.1-70B (80 layers, 8 KV heads, head_dim 128).
 */

import { describe, it, expect } from "vitest";
import {
  vramModelGb,
  kvCachePerRequestGb,
  computeMemory,
  batchPerReplica,
  MAX_BATCH_PER_REPLICA,
} from "@/lib/sizing/memory";
import { input } from "../helpers/sizing-input";

describe("vramModelGb", () => {
  it("is params × bytes per param", () => {
    expect(vramModelGb(70, "fp16")).toBe(140);
    expect(vramModelGb(70, "bf16")).toBe(140);
    expect(vramModelGb(70, "fp8")).toBe(70);
    expect(vramModelGb(70, "int8")).toBe(70);
    expect(vramModelGb(70, "int4")).toBe(35);
    expect(vramModelGb(70, "fp32")).toBe(280);
  });

  it("ignores case and defaults unknown precisions to 2 bytes", () => {
    expect(vramModelGb(70, "FP8")).toBe(70);
    expect(vramModelGb(70, "mystery")).toBe(140);
  });
});

describe("kvCachePerRequestGb", () => {
  // 2 (K+V) × 80 layers × 8 heads × 128 dim × 2 bytes = 327,680 bytes/token; × 8,192 tokens
  it("uses the GQA formula", () => {
    expect(kvCachePerRequestGb(80, 8, 128, 8192, false)).toBeCloseTo(2.68435456, 8);
  });

  it("halves with FP8 KV cache", () => {
    expect(kvCachePerRequestGb(80, 8, 128, 8192, true)).toBeCloseTo(1.34217728, 8);
  });

  it("scales linearly with context length", () => {
    const k4 = kvCachePerRequestGb(80, 8, 128, 4096, false);
    const k8 = kvCachePerRequestGb(80, 8, 128, 8192, false);
    expect(k8).toBeCloseTo(2 * k4, 10);
  });
});

describe("batchPerReplica", () => {
  it("is concurrent users, capped at MAX_BATCH_PER_REPLICA (32), at least 1", () => {
    expect(MAX_BATCH_PER_REPLICA).toBe(32);
    expect(batchPerReplica(0)).toBe(1);
    expect(batchPerReplica(10)).toBe(10);
    expect(batchPerReplica(32)).toBe(32);
    expect(batchPerReplica(1000)).toBe(32);
  });
});

// P14.6 — KV per replica. Ref: docs/sizing-math.md §2.2, §2.3.
// KV/token = 327,680 B. Avg context = 512 + 256 = 768 tokens → 0.25165824 GB/seq.
// Max context = 8,192 tokens → 2.68435456 GB/seq.
describe("computeMemory", () => {
  it("sizes KV for the replica's batch at avg context (50 users → batch 32)", () => {
    const m = computeMemory(input());
    expect(m.vramModelGb).toBe(140);
    expect(m.batchPerReplica).toBe(32);
    expect(m.kvCachePerRequestGb).toBeCloseTo(2.68435456, 8);
    expect(m.kvCachePerSeqAvgGb).toBeCloseTo(0.25165824, 8);
    expect(m.kvCacheTotalGb).toBeCloseTo(32 * 0.25165824, 6); // 8.05306368
    expect(m.vramOverheadGb).toBeCloseTo(0.15 * (140 + 8.05306368), 6);
    expect(m.vramTotalGb).toBeCloseTo(1.15 * (140 + 8.05306368), 6);
  });

  it("KV per replica does not grow with users past the batch cap", () => {
    const m50 = computeMemory(input({ concurrentUsers: 50 }));
    const m1000 = computeMemory(input({ concurrentUsers: 1000 }));
    expect(m1000.kvCacheTotalGb).toBeCloseTo(m50.kvCacheTotalGb, 10);
  });

  it("one max-context request must fit: floor at KV of one max-length sequence", () => {
    // 2 users × 0.2517 GB = 0.50 GB < 2.68 GB for one 8k request
    const m = computeMemory(input({ concurrentUsers: 2 }));
    expect(m.kvCacheTotalGb).toBeCloseTo(2.68435456, 8);
  });

  it("avg context is capped at the context length", () => {
    const m = computeMemory(input({ contextLength: 512, avgInputTokens: 512, avgOutputTokens: 256 }));
    expect(m.kvCachePerSeqAvgGb).toBeCloseTo(m.kvCachePerRequestGb, 10);
  });
});
