/**
 * P14.5 — decode (ITL) calculator. Ref: [4], [8], [10].
 * Lookup path: data/throughput.json by GPU, size bucket, precision, batch.
 * Analytical path (P14.6d): one-sequence ITL from bytes per GPU ÷ bandwidth per GPU,
 * with TP/PP overhead, slowed by batch^0.26; throughput = batch / ITL.
 */

import { describe, it, expect } from "vitest";
import { computeDecode } from "@/lib/sizing/decode";
import { input, sharding } from "../helpers/sizing-input";

describe("computeDecode — lookup path", () => {
  // data/throughput.json h100-sxm / 70b / fp16 = { batch_1: 65, batch_8: 310, batch_32: 860 }
  it.each([
    [1, 65, 1],
    [3, 65, 1],
    [5, 310, 8],
    [15, 310, 8],
    [16, 860, 32],
    [50, 860, 32],
  ])("%i users → %i tok/s per replica, ITL for table batch %i", (users, tps, tableBatch) => {
    const d = computeDecode(input({ concurrentUsers: users }), sharding(4));
    expect(d.usedLookupTable).toBe(true);
    expect(d.confidence).toBe("high");
    expect(d.decodeTokensPerSecPerReplica).toBe(tps);
    expect(d.itlMs).toBeCloseTo((tableBatch * 1000) / tps, 10);
  });

  it("Llama-70B FP16 on H100 at batch 32 → 37.2 ms per token", () => {
    expect(computeDecode(input({ concurrentUsers: 50 }), sharding(4)).itlMs).toBeCloseTo(37.2, 1);
  });
});

describe("computeDecode — analytical path", () => {
  it("1.2T MoE FP8 (1t bucket, no data) uses bandwidth math", () => {
    const d = computeDecode(
      input({
        paramsB: 1200, activeParamsB: 50, architecture: "moe", quantization: "fp8",
        numLayers: 61, numKvHeads: 1, headDim: 512, contextLength: 32768,
        avgInputTokens: 512, avgOutputTokens: 256, concurrentUsers: 100,
      }),
      sharding(8)
    );
    expect(d.usedLookupTable).toBe(false);
    expect(d.confidence).toBe("low");
    expect(d.mbu).toBe(0.7);
    // per GPU: weights 1200e9 B / 8 + KV 2×61×1×512×2×640 B / 8, over 3350 GB/s × 0.70
    // = 63.9701 ms for one sequence; ÷ 0.76 TP-8 overhead; × 32^0.26 at batch 32
    expect(d.itlMs).toBeCloseTo((63.9701 / 0.76) * 32 ** 0.26, 2);
    expect(d.decodeTokensPerSecPerReplica).toBeCloseTo(32_000 / d.itlMs, 8);
  });

  const noTable = { gpu: { ...input().gpu, id: "unknown-gpu" } };

  it.each([1, 8, 32])("batch %i: throughput × ITL = batch", (users) => {
    const d = computeDecode(input({ ...noTable, concurrentUsers: users }), sharding(4));
    expect((d.decodeTokensPerSecPerReplica * d.itlMs) / 1000).toBeCloseTo(users, 8);
  });

  it("TP divides ITL once (2× the GPUs gives at most 2× the speed)", () => {
    const tp1 = computeDecode(input(noTable), sharding(1)).itlMs;
    const tp2 = computeDecode(input(noTable), sharding(2)).itlMs;
    expect(tp1 / tp2).toBeCloseTo(2 * 0.92, 8);
  });

  it("a larger batch raises ITL and throughput", () => {
    const b1 = computeDecode(input({ ...noTable, concurrentUsers: 1 }), sharding(4));
    const b32 = computeDecode(input({ ...noTable, concurrentUsers: 32 }), sharding(4));
    expect(b32.itlMs / b1.itlMs).toBeCloseTo(32 ** 0.26, 8);
    expect(b32.decodeTokensPerSecPerReplica).toBeGreaterThan(b1.decodeTokensPerSecPerReplica);
  });

  it("ITL stays positive and finite at very deep pipelines (PP 64)", () => {
    const d = computeDecode(input(noTable), { ...sharding(8), pipelineParallelism: 64 });
    expect(Number.isFinite(d.itlMs)).toBe(true);
    expect(d.itlMs).toBeGreaterThan(0);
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
