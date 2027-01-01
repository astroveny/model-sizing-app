/**
 * P14.5 — LLM provider layer: factory, OpenAI-compatible error mapping, retry.
 * Ref: docs/llm-provider-guide.md §3, §8. No network: fetch is stubbed.
 */

import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("@/lib/settings/routing", () => ({ getAssignedModelId: vi.fn() }));
vi.mock("@/lib/settings/models", () => ({ getModelConfig: vi.fn() }));

import { getAssignedModelId } from "@/lib/settings/routing";
import { getModelConfig } from "@/lib/settings/models";
import { getLlmProviderFromConfig, getLlmProviderForFeature } from "@/lib/llm/factory";
import { AnthropicProvider } from "@/lib/llm/anthropic";
import { OpenAiCompatibleProvider } from "@/lib/llm/openai-compatible";
import { LlmFatalError, LlmRateLimitError, LlmTransientError } from "@/lib/llm/provider";
import { withRetry } from "@/lib/llm/retry";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.mocked(getAssignedModelId).mockReset();
  vi.mocked(getModelConfig).mockReset();
});

describe("getLlmProviderFromConfig", () => {
  it("builds the provider named in the config", () => {
    expect(getLlmProviderFromConfig({ provider: "anthropic", apiKey: "k", model: "m" })).toBeInstanceOf(AnthropicProvider);
    expect(
      getLlmProviderFromConfig({ provider: "openai-compatible", baseUrl: "http://x/v1", model: "m" })
    ).toBeInstanceOf(OpenAiCompatibleProvider);
  });

  it("rejects an unknown provider", () => {
    expect(() =>
      getLlmProviderFromConfig({ provider: "nope" as "anthropic", model: "m" })
    ).toThrow(LlmFatalError);
  });

  it("OpenAI-compatible requires a base URL and a model", () => {
    vi.stubEnv("OPENAI_COMPATIBLE_BASE_URL", "");
    vi.stubEnv("OPENAI_COMPATIBLE_MODEL", "");
    expect(() => new OpenAiCompatibleProvider(undefined, undefined, "m")).toThrow(LlmFatalError);
    expect(() => new OpenAiCompatibleProvider("http://x/v1", undefined, undefined)).toThrow(LlmFatalError);
    vi.unstubAllEnvs();
  });
});

describe("getLlmProviderForFeature", () => {
  it("returns null when no model is assigned", () => {
    vi.mocked(getAssignedModelId).mockReturnValue(null);
    expect(getLlmProviderForFeature("rfp-extract")).toBeNull();
  });

  it("builds the assigned model's provider", () => {
    vi.mocked(getAssignedModelId).mockReturnValue("m1");
    vi.mocked(getModelConfig).mockReturnValue({
      provider: "openai-compatible", baseUrl: "http://x/v1", apiKey: "k", model: "gemma",
    } as ReturnType<typeof getModelConfig>);
    expect(getLlmProviderForFeature("rfp-extract")).toBeInstanceOf(OpenAiCompatibleProvider);
  });

  it("returns null instead of throwing when lookup fails", () => {
    vi.mocked(getAssignedModelId).mockImplementation(() => {
      throw new Error("db down");
    });
    expect(getLlmProviderForFeature("rfp-extract")).toBeNull();
  });
});

describe("OpenAiCompatibleProvider.complete", () => {
  const provider = () => new OpenAiCompatibleProvider("http://x/v1/", "key", "gemma");

  function stubFetch(res: Partial<Response> | Error) {
    const fn = vi.fn(async () => {
      if (res instanceof Error) throw res;
      return res as Response;
    });
    vi.stubGlobal("fetch", fn);
    return fn;
  }

  it("sends system + user messages and returns text and token counts", async () => {
    const fetchFn = stubFetch({
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{ message: { content: "hi" } }],
        usage: { prompt_tokens: 3, completion_tokens: 1 },
      }),
    });
    const r = await provider().complete({ system: "sys", messages: [{ role: "user", content: "q" }] });
    expect(r).toEqual({ text: "hi", inputTokens: 3, outputTokens: 1 });

    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://x/v1/chat/completions");
    const body = JSON.parse(init.body as string);
    expect(body.model).toBe("gemma");
    expect(body.messages).toEqual([
      { role: "system", content: "sys" },
      { role: "user", content: "q" },
    ]);
  });

  it("maps 429 to LlmRateLimitError with retry-after in ms", async () => {
    stubFetch({ ok: false, status: 429, headers: new Headers({ "retry-after": "7" }) });
    const err = await provider().complete({ messages: [] }).catch((e) => e);
    expect(err).toBeInstanceOf(LlmRateLimitError);
    expect(err.retryAfterMs).toBe(7000);
  });

  it("maps 5xx and network errors to LlmTransientError", async () => {
    stubFetch({ ok: false, status: 503 });
    await expect(provider().complete({ messages: [] })).rejects.toBeInstanceOf(LlmTransientError);
    stubFetch(new TypeError("fetch failed"));
    await expect(provider().complete({ messages: [] })).rejects.toBeInstanceOf(LlmTransientError);
  });

  it("maps other 4xx to LlmFatalError", async () => {
    stubFetch({ ok: false, status: 401, text: async () => "bad key" });
    await expect(provider().complete({ messages: [] })).rejects.toBeInstanceOf(LlmFatalError);
  });
});

describe("withRetry", () => {
  it("retries transient errors with backoff, then succeeds", async () => {
    vi.useFakeTimers();
    const fn = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new LlmTransientError("blip"))
      .mockRejectedValueOnce(new LlmTransientError("blip"))
      .mockResolvedValue("ok");
    const p = withRetry(fn);
    await vi.runAllTimersAsync();
    await expect(p).resolves.toBe("ok");
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("waits retryAfterMs on rate limits", async () => {
    vi.useFakeTimers();
    const fn = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new LlmRateLimitError(5000))
      .mockResolvedValue("ok");
    const p = withRetry(fn);
    await vi.advanceTimersByTimeAsync(4999);
    expect(fn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(p).resolves.toBe("ok");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("gives up after max attempts and rethrows the last error", async () => {
    vi.useFakeTimers();
    const fn = vi.fn<() => Promise<string>>().mockRejectedValue(new LlmTransientError("down"));
    const p = withRetry(fn, 3);
    const assertion = expect(p).rejects.toThrow("down");
    await vi.runAllTimersAsync();
    await assertion;
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("does not retry fatal errors", async () => {
    const fn = vi.fn<() => Promise<string>>().mockRejectedValue(new LlmFatalError("nope"));
    await expect(withRetry(fn)).rejects.toBeInstanceOf(LlmFatalError);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
