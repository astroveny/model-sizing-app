/**
 * P14.6 regression — KV is sized per replica, so more users means more replicas,
 * not bigger replicas. Ref: docs/sizing-math.md §2.3, §6.2; open-items A1, A2.
 */

import { describe, it, expect } from "vitest";
import { computeSizing } from "@/lib/sizing/index";
import { input, catalog } from "../helpers/sizing-input";

describe("KV per replica (P14.6)", () => {
  const run = (users: number) =>
    computeSizing(input({ concurrentUsers: users, targetEndToEndMs: 10000, peakBurstMultiplier: 2 }), catalog);

  it("raising concurrentUsers 10 → 1,000 grows replicas, not GPUs per replica", () => {
    const small = run(10);
    const large = run(1000);

    // One replica's batch is capped at 32: 1,000 users need no bigger replica than 32 users do.
    expect(large.sharding.gpusPerReplica).toBe(run(32).sharding.gpusPerReplica);
    expect(large.sharding.tensorParallelism).toBeLessThanOrEqual(8);
    expect(large.sharding.pipelineParallelism).toBe(1);
    expect(large.sharding.gpusPerReplica).toBeGreaterThanOrEqual(small.sharding.gpusPerReplica);

    expect(large.capacity.replicas).toBeGreaterThan(small.capacity.replicas);
    expect(large.capacity.replicas).toBeGreaterThanOrEqual(Math.ceil(1000 / 32) * 2);
  });

  it("Llama-70B FP16 × 1,000 users on H100 → TP 4 × 64 replicas = 256 GPUs", () => {
    const r = run(1000);
    expect(r.memory.kvCacheTotalGb).toBeCloseTo(8.05306368, 6);
    expect(r.sharding.tensorParallelism).toBe(4);
    expect(r.capacity.replicas).toBe(64);
    expect(r.capacity.totalGpus).toBe(256);
  });
});
