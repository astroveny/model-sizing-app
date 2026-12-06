/**
 * P14.5 — Engine snapshot over every project in tests/fixtures/sample-projects.json.
 *
 * Baseline BEFORE the P14.6 KV-per-replica fix: the "Llama-70B High Concurrency"
 * snapshot records today's oversizing (open-items A1). When P14.6 changes the
 * engine, update with `npx vitest run -u` and review the diff; record the
 * before/after in the CHANGELOG.
 *
 * Inputs go through the same mapper as the Build page (lib/sizing/input.ts)
 * and the catalog comes from data/seed, so a seed edit also shows up here.
 */

import { describe, it, expect } from "vitest";
import fixtures from "@/tests/fixtures/sample-projects.json";
import { computeSizing } from "@/lib/sizing/index";
import { toSizingInput } from "@/lib/sizing/input";
import type { DiscoveryState, DeploymentPattern } from "@/lib/store";
import { seedCatalog } from "@/tests/helpers/seed-catalog";

type Fixture = { name: string; deploymentPattern: DeploymentPattern; discovery: DiscoveryState };

/** Round floats so snapshots stay readable and stable. */
function round(value: unknown): unknown {
  if (typeof value === "number") return Number.isInteger(value) ? value : Number(value.toFixed(4));
  if (Array.isArray(value)) return value.map(round);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, round(v)]));
  }
  return value;
}

const catalog = seedCatalog();

describe("computeSizing snapshot (pre-P14.6 baseline)", () => {
  it.each((fixtures as unknown as Fixture[]).map((f) => [f.name, f] as const))("%s", (_name, f) => {
    const input = toSizingInput(f.discovery, f.deploymentPattern, catalog);
    expect(input).not.toBeNull();
    const result = computeSizing(input!, catalog);
    const { gpu, ...inputWithoutGpu } = input!;
    expect(round({ input: { ...inputWithoutGpu, gpuId: gpu.id }, result })).toMatchSnapshot();
  });
});
