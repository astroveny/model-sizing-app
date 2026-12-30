// Ref: PRD §6.3 — engine notes surfaced in the Build section

import type {
  SizingInput,
  MemoryResult,
  ShardingResult,
  PrefillResult,
  DecodeResult,
  OptimizationsResult,
  CapacityResult,
} from "./types";
import type { CatalogSnapshot } from "./catalog";
import type { Finding } from "@/lib/stack/types";

export type NoteCategory = "info" | "warning" | "recommendation";

/** A recommendation is an info finding that suggests a change. */
export function noteCategory(finding: Finding): NoteCategory {
  if (finding.severity === "warn" || finding.severity === "fail") return "warning";
  return finding.severity === "info" && finding.fix ? "recommendation" : "info";
}

/** Message and fix as one sentence run, as shown on the Build page and in reports. */
export function findingText(finding: Finding): string {
  return finding.fix ? `${finding.message} ${finding.fix}` : finding.message;
}

/** Text form used by the exports: "[WARNING] …". */
export function formatNote(finding: Finding): string {
  return `[${noteCategory(finding).toUpperCase()}] ${findingText(finding)}`;
}

/** Generates the sizing findings shown in the Build section. */
export function generateFindings(
  input: SizingInput,
  memory: MemoryResult,
  sharding: ShardingResult,
  prefill: PrefillResult,
  decode: DecodeResult,
  optimizations: OptimizationsResult,
  capacity: CapacityResult,
  catalog?: CatalogSnapshot
): Finding[] {
  const findings: Finding[] = [];

  // --- Sharding notes ---
  for (const message of sharding.notes) {
    findings.push({ ruleId: "sizing.sharding", tier: "tier5", severity: "info", message });
  }

  // --- Borrowed architecture (P14.6c) ---
  if (input.kvEstimatedFrom) {
    findings.push({
      ruleId: "sizing.kv-estimated",
      tier: "tier4",
      severity: "warn",
      message:
        `KV estimated: model not in catalog. Layers and KV size are taken from ${input.kvEstimatedFrom}.`,
      fix:
        `Add the model in Settings → Catalogs → LLM Models (Import from Hugging Face) for exact values.`,
    });
  }

  // --- Latency vs target ---
  const estimatedEndToEndMs = optimizations.adjustedTtftMs + optimizations.adjustedItlMs * input.avgOutputTokens;
  if (estimatedEndToEndMs > input.targetEndToEndMs) {
    findings.push({
      ruleId: "sizing.latency-target",
      tier: "tier5",
      severity: "warn",
      message:
        `Estimated end-to-end latency (~${estimatedEndToEndMs.toFixed(0)} ms) exceeds target ` +
        `(${input.targetEndToEndMs} ms).`,
      fix: "Consider increasing TP, enabling FlashAttention-3, or reducing context length.",
    });
  } else {
    findings.push({
      ruleId: "sizing.latency-target",
      tier: "tier5",
      severity: "info",
      message:
        `Estimated end-to-end latency ~${estimatedEndToEndMs.toFixed(0)} ms — within target of ${input.targetEndToEndMs} ms.`,
    });
  }

  // --- FP8 KV cache recommendation ---
  if (!input.fp8KvCache && memory.kvCacheTotalGb > memory.vramModelGb * 0.5) {
    findings.push({
      ruleId: "sizing.fp8-kv-cache",
      tier: "tier5",
      severity: "info",
      message: `KV cache (${memory.kvCacheTotalGb.toFixed(1)} GB) is >50% of model weight size.`,
      fix: "Enabling FP8 KV cache would halve this, potentially reducing GPU count.",
    });
  }

  // --- Speculative decoding recommendation ---
  if (!input.speculativeDecoding && decode.itlMs > 20) {
    findings.push({
      ruleId: "sizing.speculative-decoding",
      tier: "tier5",
      severity: "info",
      message: `ITL is ${decode.itlMs.toFixed(1)} ms.`,
      fix:
        `Speculative decoding (e.g., Medusa or Eagle) ` +
        `could improve throughput by ~1.6× if a suitable draft model is available.`,
    });
  }

  // --- MI300X alternative ---
  if (catalog && input.gpu.vendor === "nvidia" && sharding.tensorParallelism >= 4) {
    const mi300x = catalog.getGpuById("mi300x");
    if (mi300x) {
      const mi300xMinGpus = Math.ceil(memory.vramTotalGb / mi300x.vram_gb);
      if (mi300xMinGpus < sharding.gpusPerReplica) {
        findings.push({
          ruleId: "sizing.mi300x-alternative",
          tier: "tier0",
          severity: "info",
          message:
            `MI300X (192 GB VRAM) would require ${mi300xMinGpus} GPU(s) per replica vs ` +
            `${sharding.gpusPerReplica} with ${input.gpu.model}.`,
          fix: "Consider AMD for lower GPU count.",
        });
      }
    }
  }

  // --- Decode confidence warning ---
  if (decode.confidence === "low") {
    findings.push({
      ruleId: "sizing.decode-confidence",
      tier: "tier5",
      severity: "warn",
      message:
        `Decode throughput is analytically estimated (no empirical data for ${input.gpu.model} at this model size). ` +
        `Treat ITL and replica count as directional only.`,
    });
  }

  // --- High replica count ---
  if (capacity.replicas > 8) {
    findings.push({
      ruleId: "sizing.replica-count",
      tier: "tier5",
      severity: "info",
      message:
        `${capacity.replicas} replicas required. At this scale, consider a distributed KV cache ` +
        `(e.g., LMCache or Mooncake) to share prompt cache across replicas.`,
    });
  }

  // --- Optimizations notes ---
  for (const message of optimizations.notes) {
    findings.push({ ruleId: "sizing.optimizations", tier: "tier5", severity: "info", message });
  }

  return findings;
}
