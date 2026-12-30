// Ref: PRD §7.1 — sizing engine orchestration
// Ref: docs/sizing-math.md §1 (pipeline order)

import type { SizingInput, SizingEngineResult } from "./types";
import type { CatalogSnapshot } from "./catalog";
import type { Finding } from "@/lib/stack/types";
import { computeMemory } from "./memory";
import { computeSharding } from "./sharding";
import { computePrefill } from "./prefill";
import { computeDecode } from "./decode";
import { applyOptimizations } from "./optimizations";
import { applyDeploymentPattern } from "./patterns";
import { computeCapacity } from "./capacity";
import { formatNote, generateFindings } from "./notes";

/**
 * Full sizing pipeline: memory → sharding → prefill → decode →
 * optimizations → patterns → capacity → notes.
 *
 * All functions are pure; no I/O, no randomness.
 * Ref: PRD §7.1
 */
export function computeSizing(input: SizingInput, catalog?: CatalogSnapshot): SizingEngineResult {
  const memory = computeMemory(input);
  const sharding = computeSharding(input, memory);
  const prefill = computePrefill(input, sharding);
  const decode = computeDecode(input, sharding);
  const optimizations = applyOptimizations(input, memory, prefill, decode);
  const pattern = applyDeploymentPattern(input);
  const capacity = computeCapacity(input, sharding, optimizations, pattern, catalog);

  const { incompatibilityNote } = catalog
    ? catalog.resolveServer(input.gpu.id, input.preferredServerId)
    : { incompatibilityNote: null };
  const engineFindings: Finding[] = [
    ...(incompatibilityNote
      ? [{ ruleId: "sizing.server-gpu-compat", tier: "tier0", severity: "warn", message: incompatibilityNote } as const]
      : []),
    ...generateFindings(input, memory, sharding, prefill, decode, optimizations, capacity, catalog),
  ];
  const patternFindings = pattern.notes.map((message): Finding => (
    { ruleId: "sizing.deployment-pattern", tier: "cross_cutting", severity: "info", message }
  ));

  // End-to-end latency: TTFT + ITL × output tokens
  const endToEndMs =
    optimizations.adjustedTtftMs + optimizations.adjustedItlMs * input.avgOutputTokens;

  // Overall confidence: min of prefill/decode confidences
  const confidenceRank: Record<string, number> = { high: 2, medium: 1, low: 0 };
  const minConfidence =
    confidenceRank[prefill.confidence] <= confidenceRank[decode.confidence]
      ? prefill.confidence
      : decode.confidence;

  return {
    memory,
    sharding,
    prefill,
    decode,
    optimizations,
    capacity,
    endToEndMs,
    findings: [...engineFindings, ...patternFindings],
    // Pattern notes have never had a category prefix in the exports.
    notes: [...engineFindings.map(formatNote), ...pattern.notes],
    confidence: minConfidence,
  };
}
