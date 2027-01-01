/**
 * P14.3b — Throughput size buckets cover models up to 1.2T parameters.
 * Models above 500B must not borrow 405B benchmark numbers: they get their
 * own "1t" bucket, which falls back to the analytical estimate until
 * data/throughput.json has measured entries for it.
 */

import { describe, it, expect } from "vitest";
import { paramsToSizeBucket, lookupThroughput } from "@/lib/sizing/catalog";

describe("paramsToSizeBucket", () => {
  it.each([
    [7, "7b"],
    [13, "13b"],
    [34, "34b"],
    [70, "70b"],
    [141, "140b"],
    [405, "405b"],
    [500, "405b"],
    [671, "1t"],
    [1000, "1t"],
    [1200, "1t"],
  ])("%sB → %s", (paramsB, bucket) => {
    expect(paramsToSizeBucket(paramsB)).toBe(bucket);
  });
});

describe("lookupThroughput for 1t bucket", () => {
  it("has no measured data yet, so the engine uses the analytical path", () => {
    expect(lookupThroughput("h100-sxm", "1t", "fp8", 8)).toBeNull();
  });
});
