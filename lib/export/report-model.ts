// Ref: PRD §6.4.z — one extraction (project + sizing + overrides) behind every export

import type { BomItem, Project } from "@/lib/store";
import type { SizingInput } from "@/lib/sizing/types";
import type { CatalogSnapshot } from "@/lib/sizing/catalog";
import { computeSizing } from "@/lib/sizing/index";
import { toSizingInput } from "@/lib/sizing/input";
import { buildBom } from "@/lib/sizing/bom";
import { BOM_SCHEMA_VERSION, type BomExport } from "./bom-schema";
import {
  BUILD_REPORT_VERSION,
  type BuildReportAssumption,
  type BuildReportBomRow,
  type ReportBase,
  type ReportModel,
} from "./build-report-spec";

/** Price overrides saved before build.bomOverrides existed: overrides["bom:price:<item name>"]. */
const LEGACY_PRICE_PREFIX = "bom:price:";

function legacyPrices(project: Project): Record<string, number> {
  const prices: Record<string, number> = {};
  for (const [k, v] of Object.entries(project.build.overrides as Record<string, unknown>)) {
    if (k.startsWith(LEGACY_PRICE_PREFIX) && typeof v === "number") {
      prices[k.slice(LEGACY_PRICE_PREFIX.length)] = v;
    }
  }
  return prices;
}

/**
 * Row override first, then a legacy price, then the catalog.
 * A total saved in an override is ignored: the quantity may have changed since.
 */
function toBomRow(
  item: BomItem,
  overrides: Record<string, Partial<BomItem>>,
  legacy: Record<string, number>
): BuildReportBomRow {
  const { category, name, quantity, unitPriceUsd, totalPriceUsd, vendor, notes } = item;
  const key = `${category}:${name}`;
  const row = { key, category, name, quantity, unitPriceUsd, totalPriceUsd, vendor, notes, overridden: false };

  const patch = overrides[key];
  if (patch && Object.keys(patch).length > 0) {
    const merged = { ...row, ...patch, key, quantity, overridden: true };
    return { ...merged, totalPriceUsd: (merged.unitPriceUsd ?? 0) * quantity };
  }
  if (legacy[name] !== undefined) {
    return { ...row, unitPriceUsd: legacy[name], totalPriceUsd: legacy[name] * quantity, overridden: true };
  }
  return row;
}

function buildAssumptions(input: SizingInput, project: Project): BuildReportAssumption[] {
  const burstOverridden = "peakBurstMultiplier" in (project.build.overrides as Record<string, unknown>);
  const onOff = (v: boolean) => (v ? "enabled" : "disabled");

  return [
    { label: "Quantization",            value: input.quantization.toUpperCase(),  source: "derived" },
    { label: "Avg input tokens",        value: input.avgInputTokens,              source: "derived" },
    { label: "Avg output tokens",       value: input.avgOutputTokens,             source: "derived" },
    { label: "Concurrent users",        value: input.concurrentUsers,             source: "derived" },
    { label: "Target P95 latency (ms)", value: input.targetEndToEndMs,            source: "derived" },
    { label: "Peak burst multiplier",   value: input.peakBurstMultiplier,         source: burstOverridden ? "override" : "default" },
    { label: "Context length",          value: input.contextLength,               source: "derived" },
    { label: "Architecture",            value: input.architecture,                source: "derived" },
    { label: "FP8 KV cache",            value: onOff(input.fp8KvCache),           source: "derived" },
    { label: "Speculative decoding",    value: onOff(input.speculativeDecoding),  source: "derived" },
    { label: "Prefix caching",          value: onOff(input.prefixCaching),        source: "derived" },
    { label: "Continuous batching",     value: onOff(input.continuousBatching),   source: "derived" },
  ];
}

/**
 * Everything the exports show. `sized` is false while Discovery lacks model params or
 * concurrent users: the proposals and JSON BoM still render, the build reports do not.
 */
export function extractReportModel(project: Project, catalog: CatalogSnapshot): ReportModel {
  const { discovery } = project;
  const { model, load, infra, modelPlatform: mp, application: app } = discovery;
  const overrides = project.build.bomOverrides ?? {};
  const legacy = legacyPrices(project);

  const base: ReportBase = {
    version: BUILD_REPORT_VERSION,
    generatedAt: new Date().toISOString(),
    project: {
      id:          project.id,
      name:        project.name,
      customer:    project.customer,
      description: project.description,
      deploymentPattern: project.deploymentPattern,
    },
    workload: {
      modelName:          model.name,
      paramsB:            model.params,
      quantization:       model.quantization,
      contextLength:      model.contextLength,
      concurrentUsers:    load.concurrentUsers,
      avgInputTokens:     load.avgInputTokens,
      avgOutputTokens:    load.avgOutputTokens,
      targetLatencyP95Ms: load.targetLatencyP95Ms,
    },
    bom: [],
    capexUsd: 0,
    hasOverrides: Object.keys(overrides).length > 0 || Object.keys(legacy).length > 0,
  };

  const input = toSizingInput(discovery, project.deploymentPattern, catalog);
  if (!input) return { ...base, sized: false };

  const sizing = computeSizing(input, catalog);
  const { capacity, sharding, optimizations } = sizing;
  const { intraNode, interNode } = sharding.interconnectRecommendation;
  const { server } = catalog.resolveServer(input.gpu.id, input.preferredServerId);
  const bom = buildBom(input, capacity, catalog).map((item) => toBomRow(item, overrides, legacy));
  const capexUsd = bom.reduce((sum, r) => sum + (r.totalPriceUsd ?? 0), 0);

  return {
    ...base,
    sized: true,
    bom,
    capexUsd,

    totals: {
      totalGpus:      capacity.totalGpus,
      serverCount:    capacity.serverCount,
      powerKw:        capacity.powerKw,
      rackUnits:      capacity.rackUnits,
      replicas:       capacity.replicas,
      capexUsd,
      opexMonthlyUsd: capacity.opexMonthlyUsd ?? 0,
    },

    hardware: {
      gpuId:             input.gpu.id,
      gpuModel:          input.gpu.model,
      gpuCount:          capacity.totalGpus,
      vramPerGpuGb:      input.gpu.vram_gb,
      serverModel:       server?.model ?? "Best-match server",
      serverCount:       capacity.serverCount,
      gpusPerServer:     server?.max_gpus ?? sharding.gpusPerReplica,
      networkFabric:     interNode,
      storageType:       "nvme",
      storageCapacityTb: Math.ceil(capacity.serverCount * 15),
    },

    infra: {
      orchestrator: infra.orchestrator,
      loadBalancer: infra.orchestrator === "kubernetes" ? "K8s Service + Ingress" : "Native LB",
      airGapped:    infra.airGapped,
      gitops:       infra.gitops && infra.gitops !== "none" ? infra.gitops : "Not configured",
      monitoring:   infra.observability,
    },

    modelPlatform: {
      inferenceServer:     mp.inferenceServer,
      replicas:            capacity.replicas,
      tensorParallelism:   sharding.tensorParallelism,
      pipelineParallelism: sharding.pipelineParallelism,
      expertParallelism:   sharding.expertParallelism,
      kvCacheGb:           optimizations.adjustedKvCacheTotalGb,
      maxBatchSize:        sizing.memory.batchPerReplica,
      ttftMs:              optimizations.adjustedTtftMs,
      itlMs:               optimizations.adjustedItlMs,
      endToEndMs:          sizing.endToEndMs,
      decodeTokensPerSec:  optimizations.adjustedDecodeTokensPerSecPerReplica,
      intraNodeFabric:     intraNode,
      interNodeFabric:     interNode,
    },

    application: {
      gateway:      app.apiGateway,
      authMethod:   app.auth,
      rateLimitRps: load.requestsPerSecond || 0,
      metering:     app.metering,
    },

    assumptions: buildAssumptions(input, project),
    engineNotes: sizing.notes,
  };
}

/** The JSON BoM file. A published schema (bom-schema.ts), so fields are listed explicitly. */
export function toBomExport(model: ReportModel): BomExport {
  const { id, name, customer, description } = model.project;
  return {
    schemaVersion: BOM_SCHEMA_VERSION,
    generatedAt: model.generatedAt,
    project: { id, name, customer, description },
    sizing: model.sized
      ? {
          totalGpus:   model.totals.totalGpus,
          serverCount: model.totals.serverCount,
          replicas:    model.totals.replicas,
          powerKw:     model.totals.powerKw,
          rackUnits:   model.totals.rackUnits,
          ttftMs:      model.modelPlatform.ttftMs,
          itlMs:       model.modelPlatform.itlMs,
          endToEndMs:  model.modelPlatform.endToEndMs,
          gpuModel:    model.hardware.gpuModel,
          inferenceServer: model.modelPlatform.inferenceServer,
        }
      : undefined,
    items: model.bom.map((row) => ({
      category:      row.category,
      name:          row.name,
      quantity:      row.quantity,
      unitPriceUsd:  row.unitPriceUsd,
      totalPriceUsd: row.totalPriceUsd,
      vendor:        row.vendor,
      notes:         row.notes,
    })),
    totals: { itemCount: model.bom.length, capexUsd: model.capexUsd },
    hasOverrides: model.hasOverrides,
  };
}
