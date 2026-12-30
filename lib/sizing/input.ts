// Ref: PRD §7.1 — maps a project's Discovery state to the sizing engine input.
// Pure: no I/O. Used by the Build page (useBuildDerived) and the engine snapshot tests.

import type { SizingInput, ModelCatalogEntry } from "./types";
import type { CatalogSnapshot } from "./catalog";
import type { DiscoveryState, DeploymentPattern } from "@/lib/store";

function inferArchParams(paramsB: number): { numLayers: number; numKvHeads: number; headDim: number } {
  if (paramsB <= 9)   return { numLayers: 32, numKvHeads: 8, headDim: 128 };
  if (paramsB <= 16)  return { numLayers: 40, numKvHeads: 8, headDim: 128 };
  if (paramsB <= 35)  return { numLayers: 48, numKvHeads: 8, headDim: 128 };
  if (paramsB <= 80)  return { numLayers: 80, numKvHeads: 8, headDim: 128 };
  if (paramsB <= 150) return { numLayers: 56, numKvHeads: 8, headDim: 128 };
  return { numLayers: 126, numKvHeads: 8, headDim: 128 };
}

/** Attention layout fields from a catalog entry (P14.6b; docs/sizing-math.md §2.2). */
function attentionLayout(
  entry: ModelCatalogEntry
): Pick<SizingInput, "attentionType" | "kvLoraRank" | "qkRopeHeadDim" | "fullAttentionLayers" | "slidingWindow"> {
  const layout = {
    attentionType: entry.attention_type,
    kvLoraRank: entry.kv_lora_rank,
    qkRopeHeadDim: entry.qk_rope_head_dim,
    fullAttentionLayers: entry.full_attention_layers,
    slidingWindow: entry.sliding_window,
  };
  // Drop empty fields so GQA models map to exactly the same input as before P14.6b.
  return Object.fromEntries(Object.entries(layout).filter(([, v]) => v != null)) as typeof layout;
}

type DiscoveryModel = DiscoveryState["model"];
export type ModelArchitecture = Pick<
  SizingInput,
  "numLayers" | "numKvHeads" | "headDim" | "attentionType" | "kvLoraRank" | "qkRopeHeadDim" | "fullAttentionLayers" | "slidingWindow" | "kvEstimatedFrom"
>;

/** Same size, allowing for nominal vs exact counts (DeepSeek-V3: 671 vs 684.5 with its MTP layer). */
const NAME_MATCH_SIZE_TOLERANCE = 0.1;
/** When the project gives no model name, this close in size counts as being in the catalog. */
const UNNAMED_SIZE_TOLERANCE = 0.05;

/** "meta-llama/Llama-3.1-70B" → "llama3170b" */
function normalizeName(name: string): string {
  return name.slice(name.lastIndexOf("/") + 1).toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** True when one name starts with the other, so "-Instruct" or "v0.3" suffixes still match. */
function namesMatch(a: string, b: string): boolean {
  return a !== "" && b !== "" && (a.startsWith(b) || b.startsWith(a));
}

/**
 * Layers, KV heads and attention layout for a project's model. Shared by the Build page and both
 * exporters so they size the same model (open-items A7). Order: catalog entry with the same name
 * and about the same size → nearest size of the same architecture → size table. The last two are
 * estimates, so they set `kvEstimatedFrom`, which the engine turns into a note.
 */
export function resolveModelArchitecture(model: DiscoveryModel, catalog: CatalogSnapshot): ModelArchitecture {
  const sizeGap = (m: ModelCatalogEntry) => Math.abs(m.params_b - model.params);
  const nearest = (list: ModelCatalogEntry[]) =>
    list.reduce<ModelCatalogEntry | null>((best, m) => (!best || sizeGap(m) < sizeGap(best) ? m : best), null);

  const candidates = catalog.modelCatalog.filter((m) => m.architecture === model.architecture && m.layers > 0);
  const name = normalizeName(model.name);
  const named = nearest(candidates.filter((m) =>
    sizeGap(m) <= model.params * NAME_MATCH_SIZE_TOLERANCE &&
    [m.name, m.huggingface_id ?? ""].some((n) => namesMatch(name, normalizeName(n)))
  ));
  const entry = named ?? nearest(candidates);
  if (!entry) return { ...inferArchParams(model.params), kvEstimatedFrom: "a table of typical models by size" };

  const known = named !== null || (name === "" && sizeGap(entry) <= model.params * UNNAMED_SIZE_TOLERANCE);
  return {
    numLayers: entry.layers,
    numKvHeads: entry.num_kv_heads,
    headDim: entry.head_dim,
    ...attentionLayout(entry),
    ...(known ? {} : { kvEstimatedFrom: entry.name }),
  };
}

function mapPattern(pattern: DeploymentPattern): string {
  const map: Record<DeploymentPattern, string> = {
    "internal-inference": "internal-tool",
    "external-api":       "external-api",
    "gpuaas-multi-tenant": "gpuaas",
    "saas-product":        "saas",
  };
  return map[pattern] ?? "internal-tool";
}

export function toSizingInput(
  discovery: DiscoveryState,
  deploymentPattern: DeploymentPattern,
  catalog: CatalogSnapshot
): SizingInput | null {
  const { model, load, hardware, modelPlatform } = discovery;

  if (!model.params || !load.concurrentUsers) return null;

  let gpuId = hardware.preferredGpu ?? "";
  if (!gpuId) {
    gpuId = hardware.preferredVendor === "amd" ? "mi300x" : "h100-sxm";
  }
  const gpu = catalog.getGpuById(gpuId) ?? catalog.getGpuById("h100-sxm");
  if (!gpu) return null;

  const paramsB = model.params;
  const activeParamsB = model.architecture === "moe" && model.moeActiveParams
    ? model.moeActiveParams
    : paramsB;

  return {
    paramsB,
    activeParamsB,
    ...resolveModelArchitecture(model, catalog),
    architecture: model.architecture,
    quantization: model.quantization.toLowerCase(),
    contextLength: model.contextLength,
    avgInputTokens:  load.avgInputTokens  || 512,
    avgOutputTokens: load.avgOutputTokens || 256,
    concurrentUsers: load.concurrentUsers,
    targetEndToEndMs: load.targetLatencyP95Ms || 8000,
    peakBurstMultiplier: load.peakBurstMultiplier || 1.5,
    gpu,
    fp8KvCache:         modelPlatform.optimizations.fp8KvCache,
    speculativeDecoding: modelPlatform.optimizations.speculativeDecoding,
    prefixCaching:       modelPlatform.optimizations.prefixCaching,
    continuousBatching:  modelPlatform.optimizations.continuousBatching,
    flashAttention:      modelPlatform.optimizations.flashAttention,
    chunkedPrefill:      modelPlatform.optimizations.chunkedPrefill,
    deploymentPattern: mapPattern(deploymentPattern),
    networkingPreference: hardware.networking ?? undefined,
    preferredServerId: hardware.preferredServer ?? undefined,
  };
}
