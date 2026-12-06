/**
 * P14.5 — decode (ITL) calculator. Ref: [4], [8], [10].
 * Lookup path: data/throughput.json by GPU, size bucket, precision, batch.
 * Analytical path: (weights + KV bytes per token) / (bandwidth × MBU × TP).
 */

import { describe, it, expect } from "vitest";
import { computeDecode } from "@/lib/sizing/decode";
import { input, sharding } from "../helpers/sizing-input";

describe("computeDecode — lookup path", () => {
  // data/throughput.json h100-sxm / 70b / fp16 = { batch_1: 65, batch_8: 310, batch_32: 860 }
  it.each([
    [1, 65],
    [3, 65],
    [5, 310],
    [15, 310],
    [16, 860],
    [50, 860],
  ])("%i users → %i tok/s per replica", (users, tps) => {
    const d = computeDecode(input({ concurrentUsers: users }), sharding(4));
    expect(d.usedLookupTable).toBe(true);
    expect(d.confidence).toBe("high");
    expect(d.decodeTokensPerSecPerReplica).toBe(tps);
    expect(d.itlMs).toBeCloseTo(1000 / tps, 10);
  });
});

describe("computeDecode — analytical path", () => {
  it("1.2T MoE FP8 (1t bucket, no data) uses bandwidth math", () => {
    const d = computeDecode(
      input({
        paramsB: 1200, activeParamsB: 50, architecture: "moe", quantization: "fp8",
        numLayers: 61, numKvHeads: 1, headDim: 512, contextLength: 32768,
        avgInputTokens: 512, avgOutputTokens: 256,
      }),
      sharding(8)
    );
    expect(d.usedLookupTable).toBe(false);
    expect(d.confidence).toBe("low");
    expect(d.mbu).toBe(0.7);
    // weights 1200e9 B / 8 + KV 2×61×1×512×2×640 B / 8, over 3350 GB/s × 0.70 × 8
    expect(d.itlMs).toBeCloseTo(7.99627, 4);
    expect(d.decodeTokensPerSecPerReplica).toBeCloseTo(1000 / d.itlMs, 8);
  });

  it("falls back for a GPU with no throughput entry", () => {
    const d = computeDecode(input({ gpu: { ...input().gpu, id: "unknown-gpu" } }), sharding(4));
    expect(d.usedLookupTable).toBe(false);
    expect(d.itlMs).toBeGreaterThan(0);
  });

  it("FP8 KV cache lowers analytical ITL", () => {
    const base = { paramsB: 1200, activeParamsB: 50, architecture: "moe" as const, quantization: "fp8" };
    const fp16kv = computeDecode(input(base), sharding(8)).itlMs;
    const fp8kv = computeDecode(input({ ...base, fp8KvCache: true }), sharding(8)).itlMs;
    expect(fp8kv).toBeLessThan(fp16kv);
  });
});
