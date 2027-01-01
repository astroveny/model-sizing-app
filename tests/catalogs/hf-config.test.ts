/**
 * P14.6c — Hugging Face config.json → catalog fields.
 * Configs below are the relevant fields of the real files (fetched 2026-12-20).
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { importFromHuggingFace, HfImportError, mapHfConfig, parseHfModelId } from "@/lib/catalogs/hf-config";

const LLAMA_70B = {
  model_type: "llama", num_hidden_layers: 80, num_key_value_heads: 8, num_attention_heads: 64,
  hidden_size: 8192, max_position_embeddings: 131072,
};
const DEEPSEEK_V3 = {
  model_type: "deepseek_v3", num_hidden_layers: 61, num_key_value_heads: 128, num_attention_heads: 128,
  hidden_size: 7168, max_position_embeddings: 163840, kv_lora_rank: 512, qk_rope_head_dim: 64,
  v_head_dim: 128, n_routed_experts: 256, num_experts_per_tok: 8,
};
const GEMMA_2_9B = {
  model_type: "gemma2", num_hidden_layers: 42, num_key_value_heads: 8, num_attention_heads: 16,
  head_dim: 256, hidden_size: 3584, max_position_embeddings: 8192, sliding_window: 4096,
};

describe("mapHfConfig", () => {
  it("Llama 3.1 70B → 80 layers, 8 KV heads, head dim 128 (derived)", () => {
    const m = mapHfConfig(LLAMA_70B);
    expect(m).toMatchObject({
      architecture: "dense", layers: 80, numKvHeads: 8, headDim: 128, hiddenSize: 8192,
      contextLengthMax: 131072, attentionType: "gqa", kvLoraRank: null, fullAttentionLayers: null, slidingWindow: null,
    });
    expect(m.warnings).toEqual([]);
  });

  it("DeepSeek-V3 → MLA 512 + 64, MoE, and asks for active params", () => {
    const m = mapHfConfig(DEEPSEEK_V3);
    expect(m).toMatchObject({ architecture: "moe", layers: 61, attentionType: "mla", kvLoraRank: 512, qkRopeHeadDim: 64, headDim: 128 });
    expect(m.warnings.join()).toMatch(/active params/i);
  });

  it("Gemma 2 → half the layers full, with or without layer_types", () => {
    const layer_types = Array.from({ length: 42 }, (_, i) => (i % 2 ? "full_attention" : "sliding_attention"));
    for (const c of [GEMMA_2_9B, { ...GEMMA_2_9B, layer_types }])
      expect(mapHfConfig(c)).toMatchObject({ headDim: 256, fullAttentionLayers: 21, slidingWindow: 4096 });
  });

  it("Gemma 3 → reads text_config; every 6th layer full", () => {
    const m = mapHfConfig({ model_type: "gemma3", text_config: {
      model_type: "gemma3_text", num_hidden_layers: 62, num_key_value_heads: 16, num_attention_heads: 32,
      head_dim: 128, hidden_size: 5376, max_position_embeddings: 131072, sliding_window: 1024, sliding_window_pattern: 6 } });
    expect(m).toMatchObject({ layers: 62, numKvHeads: 16, fullAttentionLayers: 10, slidingWindow: 1024 });
  });

  it("Qwen 2.5 → ignores a sliding window that is switched off", () => {
    const qwen = { ...LLAMA_70B, model_type: "qwen2", sliding_window: 131072, max_window_layers: 80 };
    expect(mapHfConfig({ ...qwen, use_sliding_window: false })).toMatchObject({ fullAttentionLayers: null, slidingWindow: null });
    expect(mapHfConfig({ ...qwen, use_sliding_window: true, max_window_layers: 20 })).toMatchObject({ fullAttentionLayers: 20, slidingWindow: 131072 });
  });

  it("Mistral 7B v0.1 → window on every layer", () => {
    expect(mapHfConfig({ ...LLAMA_70B, model_type: "mistral", num_hidden_layers: 32, sliding_window: 4096 }))
      .toMatchObject({ fullAttentionLayers: 0, slidingWindow: 4096 });
  });

  it("hybrid models → only attention layers hold KV", () => {
    const jamba = mapHfConfig({ ...LLAMA_70B, model_type: "jamba", num_hidden_layers: 32, num_experts: 16, attn_layer_period: 8, attn_layer_offset: 4, sliding_window: null });
    expect(jamba).toMatchObject({ architecture: "moe", layers: 32, fullAttentionLayers: 4, slidingWindow: null });
    const nemotron = mapHfConfig({ ...LLAMA_70B, model_type: "nemotron_h", num_hidden_layers: 8, hybrid_override_pattern: "M-M*-M-*" });
    expect(nemotron).toMatchObject({ layers: 8, fullAttentionLayers: 2, slidingWindow: null });
    const typed = mapHfConfig({ ...LLAMA_70B, num_hidden_layers: 4, layer_types: ["mamba", "mamba", "mamba", "attention"] });
    expect(typed).toMatchObject({ fullAttentionLayers: 1, slidingWindow: null });
  });

  it("an unknown layer type counts as full attention, with a warning", () => {
    const m = mapHfConfig({ ...LLAMA_70B, num_hidden_layers: 2, layer_types: ["mamba", "brand_new"] });
    expect(m.fullAttentionLayers).toBe(1);
    expect(m.warnings.join()).toMatch(/brand_new/);
  });

  it("rejects configs without transformer fields", () => {
    expect(() => mapHfConfig({ model_type: "resnet" })).toThrow(HfImportError);
    expect(() => mapHfConfig(null)).toThrow(HfImportError);
  });
});

describe("parseHfModelId", () => {
  it("accepts an id or a model page URL", () => {
    expect(parseHfModelId(" deepseek-ai/DeepSeek-V3 ")).toBe("deepseek-ai/DeepSeek-V3");
    expect(parseHfModelId("https://huggingface.co/Qwen/Qwen2.5-72B/tree/main")).toBe("Qwen/Qwen2.5-72B");
  });
  it.each(["", "DeepSeek-V3", "../etc", "a/..", "https://evil.example/a/b", "a/b?x=1", "a/b/c"])("rejects %j", (s) => {
    expect(parseHfModelId(s)).toBeNull();
  });
});

describe("importFromHuggingFace", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  function stub(config: Response, info: Response = Response.json({})) {
    const f = vi.fn(async (url: string | URL, init?: RequestInit) => { void init; return String(url).includes("/api/models/") ? info : config; });
    vi.stubGlobal("fetch", f);
    return f;
  }
  const authOf = (f: ReturnType<typeof stub>) => new Headers(f.mock.calls[0][1]?.headers).get("authorization");

  it("returns the mapped fields, name, id and parameter count", async () => {
    vi.stubEnv("HF_TOKEN", "");
    const f = stub(Response.json(LLAMA_70B), Response.json({ safetensors: { total: 70553706496 } }));
    const m = await importFromHuggingFace("meta-llama/Llama-3.1-70B");
    expect(m).toMatchObject({ name: "Llama-3.1-70B", family: "llama", huggingfaceId: "meta-llama/Llama-3.1-70B", paramsB: 70.6, layers: 80 });
    expect(authOf(f)).toBeNull();
  });

  it("sends HF_TOKEN when set", async () => {
    vi.stubEnv("HF_TOKEN", "hf_test");
    const f = stub(Response.json(LLAMA_70B));
    await importFromHuggingFace("a/b");
    expect(authOf(f)).toBe("Bearer hf_test");
  });

  it("accepts the bare Infinity and NaN that Python writes", async () => {
    stub(new Response(JSON.stringify({ ...LLAMA_70B, note: 'NaN " Infinity' }).replace("{", '{"a": [0.0, Infinity, -Infinity], "b": NaN, ')));
    expect((await importFromHuggingFace("a/b")).layers).toBe(80);
  });

  it("still imports when the parameter count is unavailable", async () => {
    stub(Response.json(LLAMA_70B), new Response("", { status: 500 }));
    const m = await importFromHuggingFace("a/b");
    expect(m.paramsB).toBeNull();
    expect(m.warnings.join()).toMatch(/parameter count/i);
  });

  it("explains gated models without leaking the token", async () => {
    vi.stubEnv("HF_TOKEN", "");
    stub(new Response("", { status: 401 }));
    await expect(importFromHuggingFace("a/b")).rejects.toThrow(/HF_TOKEN/);
    vi.stubEnv("HF_TOKEN", "hf_secret");
    stub(new Response("", { status: 403 }));
    const err = await importFromHuggingFace("a/b").catch((e: Error) => e);
    expect(String(err)).toMatch(/access/i);
    expect(String(err)).not.toContain("hf_secret");
  });
});
