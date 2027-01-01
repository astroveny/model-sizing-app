import { describe, it, expect } from "vitest";
import { extractReportModel, toBomExport } from "@/lib/export/report-model";
import { computeSizing } from "@/lib/sizing/index";
import { toSizingInput } from "@/lib/sizing/input";
import { defaultProject, type DeploymentPattern, type DiscoveryState, type Project } from "@/lib/store";
import fixtures from "@/tests/fixtures/sample-projects.json";
import { seedCatalog } from "@/tests/helpers/seed-catalog";

const catalog = seedCatalog();
type Fixture = { name: string; deploymentPattern: DeploymentPattern; discovery: DiscoveryState };

function project(i = 0, edit?: (p: Project) => void): Project {
  const f = (fixtures as unknown as Fixture[])[i];
  const p = { ...defaultProject("id", f.name), deploymentPattern: f.deploymentPattern, discovery: structuredClone(f.discovery) };
  edit?.(p);
  return p;
}

function sized(p: Project) {
  const model = extractReportModel(p, catalog);
  if (!model.sized) throw new Error("project should be sized");
  return model;
}

/** An H100 server other than the one picked automatically. */
const autoServer = catalog.resolveServer("h100-sxm").server!.id;
const OTHER_SERVER = "nvidia-dgx-h100";

describe("extractReportModel matches the Build page (A7)", () => {
  it.each([
    ...fixtures.map((f, i) => [f.name, project(i)] as const),
    ["preferred server", project(0, (p) => { p.discovery.hardware.preferredServer = OTHER_SERVER; })] as const,
    ["empty GPU, AMD vendor", project(0, (p) => { Object.assign(p.discovery.hardware, { preferredGpu: "", preferredVendor: "amd" }); })] as const,
  ])("%s", (_name, p) => {
    const onScreen = computeSizing(toSizingInput(p.discovery, p.deploymentPattern, catalog)!, catalog);
    const model = sized(p);
    const bom = toBomExport(model);
    expect(model.totals).toMatchObject({ totalGpus: onScreen.capacity.totalGpus, serverCount: onScreen.capacity.serverCount });
    expect(model.modelPlatform.endToEndMs).toBe(onScreen.endToEndMs);
    expect(model.engineNotes).toEqual(onScreen.notes);
    expect(bom.sizing).toMatchObject({ totalGpus: onScreen.capacity.totalGpus, serverCount: onScreen.capacity.serverCount });
    expect(bom.items.find((i) => i.category === "server")?.name).toBe(model.hardware.serverModel);
    expect(bom.totals.capexUsd).toBe(model.totals.capexUsd);
  });

  it("uses the preferred server in the BoM", () => {
    expect(autoServer).not.toBe(OTHER_SERVER);
    const bom = toBomExport(sized(project(0, (p) => { p.discovery.hardware.preferredServer = OTHER_SERVER; })));
    expect(bom.items.find((i) => i.category === "server")?.name).toBe("DGX H100");
  });
});

describe("BoM overrides", () => {
  const KEY = "gpu:H100 SXM5";

  it("keeps the original key when an item is swapped", () => {
    const row = sized(project(0, (p) => { p.build.bomOverrides = { [KEY]: { name: "Other GPU", unitPriceUsd: 5 } }; })).bom[0];
    expect(row).toMatchObject({ key: KEY, name: "Other GPU", overridden: true, totalPriceUsd: 5 * row.quantity });
  });

  it("recomputes an overridden total when the quantity changes after saving (A13)", () => {
    const savedQty = sized(project()).bom[0].quantity;
    const model = sized(project(0, (p) => {
      p.build.bomOverrides = { [KEY]: { unitPriceUsd: 1000, totalPriceUsd: 1000 * savedQty } };
      p.discovery.load.concurrentUsers *= 20;
    }));
    const row = model.bom[0];
    expect(row.quantity).not.toBe(savedQty);
    expect(row.totalPriceUsd).toBe(1000 * row.quantity);
    expect(model.capexUsd).toBe(model.bom.reduce((sum, r) => sum + (r.unitPriceUsd ?? 0) * r.quantity, 0));
  });

  it("applies legacy prices to the JSON BoM, and a row override wins over them", () => {
    const legacy = (p: Project) => { (p.build.overrides as Record<string, unknown>)["bom:price:H100 SXM5"] = 28000; };
    const bom = toBomExport(sized(project(0, legacy)));
    expect(bom.items[0].unitPriceUsd).toBe(28000);
    expect(bom.hasOverrides).toBe(true);
    const both = sized(project(0, (p) => { legacy(p); p.build.bomOverrides = { [KEY]: { unitPriceUsd: 111 } }; }));
    expect(both.bom[0].unitPriceUsd).toBe(111);
  });

  it("does not add internal fields to the JSON BoM", () => {
    const item = toBomExport(sized(project())).items[0];
    expect(Object.keys(item)).toEqual(["category", "name", "quantity", "unitPriceUsd", "totalPriceUsd", "vendor", "notes"]);
  });
});

it("an incomplete project gives an unsized model with an empty BoM", () => {
  const model = extractReportModel(project(0, (p) => { p.discovery.model.params = 0; }), catalog);
  expect(model).toMatchObject({ sized: false, bom: [], capexUsd: 0 });
  expect(toBomExport(model).sizing).toBeUndefined();
});
