/**
 * P14.5 — capacity (replicas, GPUs, servers, power, capex). Ref: docs/sizing-math.md §6.
 * required tok/s = users × avg output / target E2E s;
 * replicas = ceil(max(ceil(req / per-replica), ceil(users / 32)) × burst × pattern)  (P14.6 concurrency floor).
 */

import { describe, it, expect } from "vitest";
import { computeCapacity } from "@/lib/sizing/capacity";
import type { OptimizationsResult, PatternResult } from "@/lib/sizing/types";
import { input, sharding, catalog } from "../helpers/sizing-input";

function opt(tpsPerReplica: number): OptimizationsResult {
  return {
    adjustedKvCacheTotalGb: 0,
    adjustedTtftMs: 0,
    adjustedItlMs: 0,
    adjustedDecodeTokensPerSecPerReplica: tpsPerReplica,
    notes: [],
  };
}

const NO_OVERHEAD: PatternResult = { overheadMultiplier: 1, extraSubsystems: [], notes: [] };

describe("computeCapacity", () => {
  it("50 users × 256 tokens / 8 s = 1,600 tok/s; 860 per replica → 2, × 1.5 burst → 3 replicas", () => {
    const c = computeCapacity(input(), sharding(4), opt(860), NO_OVERHEAD);
    expect(c.replicas).toBe(3);
    expect(c.totalGpus).toBe(12);
    // no catalog: 8 GPUs and 4U per server
    expect(c.serverCount).toBe(2);
    expect(c.rackUnits).toBe(8);
    expect(c.powerKw).toBeCloseTo((700 * 12) / 1000 * 1.2, 10);
    expect(c.capexUsd).toBe(30000 * 12);
  });

  it("applies the deployment pattern overhead", () => {
    const c = computeCapacity(input(), sharding(4), opt(860), { ...NO_OVERHEAD, overheadMultiplier: 2 });
    expect(c.replicas).toBe(6); // ceil(2 × 1.5 × 2)
  });

  it("always at least 1 replica, also with zero throughput", () => {
    expect(computeCapacity(input({ concurrentUsers: 1, peakBurstMultiplier: 1 }), sharding(1), opt(100000), NO_OVERHEAD).replicas).toBe(1);
    // zero throughput → throughput base 1; concurrency floor ceil(50 / 32) = 2 → × 1.5 → 3
    expect(computeCapacity(input(), sharding(1), opt(0), NO_OVERHEAD).replicas).toBe(3);
  });

  it("P14.6 concurrency floor: every user needs a batch slot", () => {
    // 1,000 users × 256 / 10 s = 25,600 tok/s ÷ 860 = 30 by throughput; floor ceil(1000 / 32) = 32
    const c = computeCapacity(
      input({ concurrentUsers: 1000, targetEndToEndMs: 10000, peakBurstMultiplier: 2 }),
      sharding(4), opt(860), NO_OVERHEAD
    );
    expect(c.replicas).toBe(64); // 32 × 2 burst
    expect(c.totalGpus).toBe(256);
  });

  it("throughput wins over the floor when it needs more replicas", () => {
    // 1,000 users: throughput base ceil(25,600 / 100) = 256 > floor 32
    const c = computeCapacity(
      input({ concurrentUsers: 1000, targetEndToEndMs: 10000, peakBurstMultiplier: 1 }),
      sharding(4), opt(100), NO_OVERHEAD
    );
    expect(c.replicas).toBe(256);
  });

  it("uses the catalog server for GPUs per server, rack units and chassis price", () => {
    const { server } = catalog.resolveServer("h100-sxm");
    expect(server).toBeDefined();
    const c = computeCapacity(input(), sharding(4), opt(860), NO_OVERHEAD, catalog);
    const servers = Math.ceil(12 / server!.max_gpus);
    expect(c.serverCount).toBe(servers);
    expect(c.rackUnits).toBe(servers * server!.rack_units);
    expect(c.capexUsd).toBe(30000 * 12 + (server!.list_price_usd ?? 0) * servers);
  });
});
