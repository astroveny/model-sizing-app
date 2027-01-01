// P14.6c — import a model's architecture from its Hugging Face config.json. No LLM involved.
// Server-side only (reads HF_TOKEN). Ref: docs/sizing-math.md §2.2 for the attention layout.

const HF_HOST = "https://huggingface.co";
const TIMEOUT_MS = 10_000;

export class HfImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HfImportError";
  }
}

export interface HfArchitecture {
  architecture: "dense" | "moe";
  layers: number;
  hiddenSize: number | null;
  numKvHeads: number;
  headDim: number;
  contextLengthMax: number | null;
  attentionType: "gqa" | "mla";
  kvLoraRank: number | null;
  qkRopeHeadDim: number | null;
  fullAttentionLayers: number | null; // null = every layer
  slidingWindow: number | null;
  warnings: string[];
}

export interface HfImport extends HfArchitecture {
  huggingfaceId: string;
  name: string;
  family: string | null;
  paramsB: number | null;
}

type Config = Record<string, unknown>;

function isConfig(v: unknown): v is Config {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** First of `keys` holding a positive integer; null otherwise. */
function int(c: Config, ...keys: string[]): number | null {
  for (const k of keys) {
    const v = c[k];
    if (typeof v === "number" && Number.isInteger(v) && v > 0) return v;
  }
  return null;
}

const FULL_LAYER_TYPES = new Set(["full_attention", "attention", "global_attention"]);
const NO_KV_LAYER_TYPES = new Set(["mamba", "mamba2", "linear_attention", "recurrent", "conv", "mlp"]);

type LayerMix = Pick<HfArchitecture, "fullAttentionLayers" | "slidingWindow">;
const ALL_FULL: LayerMix = { fullAttentionLayers: null, slidingWindow: null };

/** How many layers hold full-context KV, and the window of the others. */
function layerMix(c: Config, layers: number, warnings: string[]): LayerMix {
  const window = c.use_sliding_window === false ? null : int(c, "sliding_window");

  if (Array.isArray(c.layer_types) && c.layer_types.length > 0) {
    const types = c.layer_types.map(String);
    const sliding = types.filter((t) => t === "sliding_attention").length;
    const noKv = types.filter((t) => NO_KV_LAYER_TYPES.has(t)).length;
    const unknown = [...new Set(types.filter((t) => t !== "sliding_attention" && !NO_KV_LAYER_TYPES.has(t) && !FULL_LAYER_TYPES.has(t)))];
    if (unknown.length > 0) warnings.push(`Unknown layer types counted as full attention: ${unknown.join(", ")}.`);
    if (sliding > 0 && noKv > 0) warnings.push("Mixes sliding-window layers with layers that hold no KV; all of them are counted as window layers, so KV may be too high.");
    if (sliding > 0 && window === null) {
      warnings.push("Sliding-window layers without a window size; counted as full attention.");
      return noKv > 0 ? { fullAttentionLayers: types.length - noKv, slidingWindow: null } : ALL_FULL;
    }
    const full = types.length - sliding - noKv;
    return full === types.length ? ALL_FULL : { fullAttentionLayers: full, slidingWindow: sliding > 0 ? window : null };
  }

  // Hybrid models with their own layout fields: Nemotron-H ("*" = attention), Jamba.
  if (typeof c.hybrid_override_pattern === "string" && c.hybrid_override_pattern.length > 0) {
    return { fullAttentionLayers: [...c.hybrid_override_pattern].filter((ch) => ch === "*").length, slidingWindow: null };
  }
  const period = int(c, "attn_layer_period");
  if (period !== null) {
    const offset = typeof c.attn_layer_offset === "number" ? c.attn_layer_offset : 0;
    const full = Array.from({ length: layers }, (_, i) => i % period === offset).filter(Boolean).length;
    return { fullAttentionLayers: full, slidingWindow: null };
  }

  if (window === null) return ALL_FULL;
  const pattern = int(c, "sliding_window_pattern", "_sliding_window_pattern") ?? (c.model_type === "gemma2" ? 2 : null);
  if (pattern !== null) return { fullAttentionLayers: Math.floor(layers / pattern), slidingWindow: window };
  // Qwen: layers below max_window_layers use full attention. Otherwise (Mistral 7B v0.1) all use the window.
  const full = c.use_sliding_window === true ? Math.min(layers, int(c, "max_window_layers") ?? 0) : 0;
  return full === layers ? ALL_FULL : { fullAttentionLayers: full, slidingWindow: window };
}

/** Pure mapper: parsed config.json → catalog architecture fields. */
export function mapHfConfig(raw: unknown): HfArchitecture {
  if (!isConfig(raw)) throw new HfImportError("config.json is not a JSON object.");
  const c = isConfig(raw.text_config) ? raw.text_config : raw; // multimodal models nest the text model
  const warnings: string[] = [];

  const layers = int(c, "num_hidden_layers", "n_layer", "num_layers");
  const heads = int(c, "num_attention_heads", "n_head");
  const hiddenSize = int(c, "hidden_size", "n_embd", "d_model");
  const headDim = int(c, "head_dim", "v_head_dim") ?? (hiddenSize && heads ? Math.floor(hiddenSize / heads) : null);
  const numKvHeads = int(c, "num_key_value_heads") ?? heads;
  const missing = [
    layers === null && "layer count",
    numKvHeads === null && "attention heads",
    headDim === null && "head size",
  ].filter(Boolean);
  if (layers === null || numKvHeads === null || headDim === null) {
    throw new HfImportError(`config.json has no ${missing.join(", ")}. Enter this model manually.`);
  }

  const moe = (int(c, "num_local_experts", "n_routed_experts", "num_experts") ?? 1) > 1;
  if (moe) warnings.push("MoE model: enter Active Params yourself, config.json does not state it.");
  if (isConfig(raw.quantization_config) || isConfig(c.quantization_config)) {
    warnings.push("The published weights are quantized; check Params (B) against the model card.");
  }

  const kvLoraRank = int(c, "kv_lora_rank");
  return {
    architecture: moe ? "moe" : "dense",
    layers,
    hiddenSize,
    numKvHeads,
    headDim,
    contextLengthMax: int(c, "max_position_embeddings", "n_positions"),
    attentionType: kvLoraRank !== null ? "mla" : "gqa",
    kvLoraRank,
    qkRopeHeadDim: kvLoraRank !== null ? int(c, "qk_rope_head_dim") : null,
    ...layerMix(c, layers, warnings),
    warnings,
  };
}

/** Accepts "org/name" or a huggingface.co model URL; null when it is neither. */
export function parseHfModelId(text: string): string | null {
  const url = text.trim().match(/^https:\/\/huggingface\.co\/([^/?#]+\/[^/?#]+)(?:[/?#].*)?$/);
  const id = url ? url[1] : text.trim();
  const parts = id.split("/");
  const ok = parts.length === 2 && parts.every((p) => /^[A-Za-z0-9][\w.-]*$/.test(p) && !p.includes(".."));
  return ok ? id : null;
}

/** JSON.parse that reads the bare Infinity / NaN Python writes (e.g. Nemotron-H) as null. */
function parseConfigJson(text: string): unknown {
  return JSON.parse(text.replace(/"(?:[^"\\]|\\.)*"|-?Infinity|NaN/g, (t) => (t.startsWith('"') ? t : "null")));
}

async function hfGet(path: string): Promise<Response> {
  const token = process.env.HF_TOKEN?.trim();
  return fetch(`${HF_HOST}/${path}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

/** Parameter count from the repo's safetensors metadata; null when unavailable. */
async function fetchParamsB(id: string): Promise<number | null> {
  try {
    const res = await hfGet(`api/models/${id}`);
    if (!res.ok) return null;
    const info = (await res.json()) as { safetensors?: { total?: unknown } };
    const total = info.safetensors?.total;
    return typeof total === "number" && total > 0 ? Math.round(total / 1e8) / 10 : null;
  } catch {
    return null;
  }
}

async function fetchConfig(id: string): Promise<unknown> {
  let res: Response;
  try {
    res = await hfGet(`${id}/resolve/main/config.json`);
  } catch {
    throw new HfImportError("Could not reach huggingface.co. Without internet access, use manual entry.");
  }
  if (res.status === 401 || res.status === 403) {
    throw new HfImportError(
      process.env.HF_TOKEN?.trim()
        ? `No access to ${id}. Check the name, and that the account behind HF_TOKEN has been granted access to it.`
        : `${id} was not found or is gated. Check the name; for a gated model, set HF_TOKEN in .env and restart.`
    );
  }
  if (res.status === 404) throw new HfImportError(`${id} was not found, or has no config.json.`);
  if (!res.ok) throw new HfImportError(`Hugging Face returned HTTP ${res.status}.`);
  try {
    return parseConfigJson(await res.text());
  } catch {
    throw new HfImportError("config.json is not valid JSON.");
  }
}

/** Fetches and maps one model. `id` must come from parseHfModelId. */
export async function importFromHuggingFace(id: string): Promise<HfImport> {
  const [config, paramsB] = await Promise.all([fetchConfig(id), fetchParamsB(id)]);
  const arch = mapHfConfig(config);
  if (paramsB === null) arch.warnings.push("Parameter count not available; enter Params (B) yourself.");
  const modelType = (config as Config).model_type;
  return {
    ...arch,
    huggingfaceId: id,
    name: id.split("/")[1],
    family: typeof modelType === "string" ? modelType : null,
    paramsB,
  };
}
