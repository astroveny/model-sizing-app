/** P14.6c — which catalog entry supplies the attention layout, and the "KV estimated" note. */

import { describe, expect, it } from "vitest";
import fixtures from "@/tests/fixtures/sample-projects.json";
import { computeSizing } from "@/lib/sizing/index";
import { resolveModelArchitecture, toSizingInput } from "@/lib/sizing/input";
import { extractBuildReport } from "@/lib/export/build-report-extract";
import { buildBomExport } from "@/lib/export/build-bom-export";
import { buildReportToMarkdown } from "@/lib/export/build-report-md";
import type { CatalogSnapshot } from "@/lib/sizing/catalog";
import { defaultProject, type DiscoveryState } from "@/lib/store";
import { seedCatalog } from "@/tests/helpers/seed-catalog";

const catalog = seedCatalog();
const base = fixtures[0].discovery as unknown as DiscoveryState;
const model = (m: Partial<DiscoveryState["model"]>) => ({ ...base.model, ...m });
const resolve = (m: Partial<DiscoveryState["model"]>, c: CatalogSnapshot = catalog) => resolveModelArchitecture(model(m), c);

describe("resolveModelArchitecture", () => {
  it.each([
    ["Llama-3.1-70B-Instruct", 70, "dense", 80],
    ["meta-llama/Meta-Llama-3.1-8B", 8, "dense", 32],
    ["DeepSeek-V3", 684.5, "moe", 61],
    ["Mistral-7B", 7, "dense", 32],
  ] as const)("%s is in the catalog", (name, params, architecture, layers) => {
    const r = resolve({ name, params, architecture });
    expect(r.numLayers).toBe(layers);
    expect(r.kvEstimatedFrom).toBeUndefined();
  });

  it("a named match beats a closer size", () => {
    const entry = { ...catalog.modelCatalog.find((m) => m.id === "llama-3.1-70b")!, id: "x", name: "Acme-71B", params_b: 71, layers: 64 };
    const r = resolve({ name: "Acme-71B-Chat", params: 70 }, { ...catalog, modelCatalog: [...catalog.modelCatalog, entry] });
    expect(r.numLayers).toBe(64);
  });

  it("a different model of the same size is borrowed, and says so", () => {
    expect(resolve({ name: "Acme-70B", params: 70 }).kvEstimatedFrom).toBe("Llama 3.1 70B");
  });

  it("with no name, a close size counts as a match", () => {
    expect(resolve({ name: "", params: 70 }).kvEstimatedFrom).toBeUndefined();
    expect(resolve({ name: "", params: 140 }).kvEstimatedFrom).toBe("Qwen 2.5 72B");
  });

  it("skips catalog entries without a layer count, and falls back to the size table", () => {
    const empty = { ...catalog.modelCatalog[0], name: "Acme-70B", params_b: 70, layers: 0 };
    const r = resolve({ name: "Acme-70B", params: 70 }, { ...catalog, modelCatalog: [empty] });
    expect(r.numLayers).toBe(80);
    expect(r.kvEstimatedFrom).toMatch(/size/);
  });
});

describe("KV estimated note", () => {
  const discovery = { ...base, model: model({ name: "Acme-140B", params: 140 }) };
  const has = (notes: string[]) => notes.some((n) => n.startsWith("[WARNING] KV estimated: model not in catalog"));

  it("shows on the Build page for a 140B dense model not in the catalog", () => {
    expect(has(computeSizing(toSizingInput(discovery, "internal-inference", catalog)!, catalog).notes)).toBe(true);
    expect(has(computeSizing(toSizingInput(base, "internal-inference", catalog)!, catalog).notes)).toBe(false);
  });

  it("shows in the report, and the report sizes the same as the Build page", () => {
    const p = { ...defaultProject("id", "Test"), deploymentPattern: "internal-inference" as const, discovery };
    const report = extractBuildReport(p, catalog)!;
    expect(has(report.engineNotes)).toBe(true);
    expect(buildReportToMarkdown(report)).toContain("KV estimated: model not in catalog");
    const gpus = computeSizing(toSizingInput(discovery, "internal-inference", catalog)!, catalog).capacity.totalGpus;
    expect(report.totals.totalGpus).toBe(gpus);
    const bomGpu = buildBomExport(p, catalog).items.find((i) => i.category === "gpu")!;
    expect(bomGpu.quantity).toBe(gpus);
  });
});
