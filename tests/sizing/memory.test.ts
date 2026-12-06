/**
 * P14.5 — memory calculator. Ref: [4], [7]; docs/sizing-math.md §2.
 * Expected values hand-calculated for Llama-3.1-70B (80 layers, 8 KV heads, head_dim 128).
 */

import { describe, it, expect } from "vitest";
import { vramModelGb, kvCachePerRequestGb, computeMemory } from "@/lib/sizing/memory";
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

describe("computeMemory", () => {
  it("adds 15% overhead on weights + KV", () => {
    const m = computeMemory(input());
    expect(m.vramModelGb).toBe(140);
    expect(m.kvCachePerRequestGb).toBeCloseTo(2.68435456, 8);
    expect(m.kvCacheTotalGb).toBeCloseTo(134.217728, 6);
    expect(m.vramOverheadGb).toBeCloseTo(0.15 * (140 + 134.217728), 6);
    expect(m.vramTotalGb).toBeCloseTo(315.3503872, 6);
  });

  // Pre-P14.6 behaviour (open-items A1): KV is sized for ALL concurrent users in
  // one replica, using max context. P14.6 changes this to in-flight sequences per
  // replica with avg context; this test is expected to change then.
  it("pre-P14.6: KV total = KV per request × all concurrent users", () => {
    const m = computeMemory(input({ concurrentUsers: 1000 }));
    expect(m.kvCacheTotalGb).toBeCloseTo(2.68435456 * 1000, 4);
  });
});
