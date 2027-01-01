"use client";

import { useProjectStore } from "@/lib/store";
import type { BuildDerivedResult } from "@/lib/hooks/useBuildDerived";
import { ExplainSizingButton } from "./ExplainSizingButton";

type Props = { result: BuildDerivedResult };

function Row({ label, value, sub, highlight }: { label: string; value: string; sub?: string; highlight?: boolean }) {
  return (
    <div className="flex items-start justify-between py-2 border-b last:border-0 gap-4">
      <span className="text-sm text-[var(--text-secondary)] shrink-0">{label}</span>
      <span className={`text-sm font-medium text-right ${highlight ? "text-[var(--warning)]" : ""}`}>
        {value}
        {sub && <span className="block text-xs text-[var(--text-secondary)] font-normal">{sub}</span>}
      </span>
    </div>
  );
}

function LatencyBar({ valueMs, targetMs }: { valueMs: number; targetMs: number }) {
  const pct = Math.min(100, (valueMs / targetMs) * 100);
  const over = valueMs > targetMs;
  return (
    <div className="mt-1 h-1.5 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
      <div
        className={`h-full rounded-full transition-all ${over ? "bg-amber-500" : "bg-emerald-500"}`}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

export function ModelPlatformPanel({ result }: Props) {
  const project = useProjectStore((s) => s.activeProject);
  const modelPlatform = project?.discovery.modelPlatform;
  const { sharding, optimizations, capacity, input } = result;

  if (!modelPlatform) return null;

  const endToEndMs = optimizations.adjustedTtftMs + optimizations.adjustedItlMs * input.avgOutputTokens;
  const targetMs = input.targetEndToEndMs;

  const opts = Object.entries(modelPlatform.optimizations)
    .filter(([, v]) => v)
    .map(([k]) => k.replace(/([A-Z])/g, " $1").toLowerCase())
    .join(", ");

  return (
    <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)]">
      <div className="px-4 py-3 border-b border-[var(--border-default)] bg-[var(--bg-subtle)]">
        <h3 className="text-sm font-semibold">Model Platform</h3>
      </div>
      <div className="px-4 py-1">
        <Row label="Inference server"  value={modelPlatform.inferenceServer.toUpperCase()} />
        <Row label="Replicas"          value={`${capacity.replicas}`}
          sub={`${sharding.gpusPerReplica} GPU/replica → ${capacity.totalGpus} GPU total`} />
        <Row label="Sharding"          value={`TP=${sharding.tensorParallelism} · PP=${sharding.pipelineParallelism} · EP=${sharding.expertParallelism}`} />
        <Row label="KV cache / replica" value={`${result.memory.kvCacheTotalGb.toFixed(1)} GB`}
          sub={result.memory.batchPerReplica * result.memory.kvCachePerSeqAvgGb >= result.memory.kvCachePerRequestGb
            ? `${result.memory.batchPerReplica} seqs × ${result.memory.kvCachePerSeqAvgGb.toFixed(2)} GB (avg context)`
            : `1 max-context request (${result.memory.kvCachePerRequestGb.toFixed(2)} GB) > ${result.memory.batchPerReplica} seqs × ${result.memory.kvCachePerSeqAvgGb.toFixed(2)} GB avg`} />

        <div className="py-2 border-b">
          <div className="flex items-start justify-between gap-4">
            <span className="text-sm text-[var(--text-secondary)]">TTFT</span>
            <span className="text-sm font-medium">{optimizations.adjustedTtftMs.toFixed(1)} ms</span>
          </div>
          <LatencyBar valueMs={optimizations.adjustedTtftMs} targetMs={targetMs * 0.3} />
        </div>

        <div className="py-2 border-b">
          <div className="flex items-start justify-between gap-4">
            <span className="text-sm text-[var(--text-secondary)]">ITL (per token)</span>
            <span className="text-sm font-medium">{optimizations.adjustedItlMs.toFixed(1)} ms</span>
          </div>
        </div>

        <div className="py-2 border-b">
          <div className="flex items-start justify-between gap-4">
            <span className="text-sm text-[var(--text-secondary)] shrink-0">End-to-end P95</span>
            <span className={`text-sm font-medium text-right ${endToEndMs > targetMs ? "text-[var(--warning)]" : "text-[var(--success)]"}`}>
              {endToEndMs.toFixed(0)} ms
              <span className="block text-xs text-[var(--text-secondary)] font-normal">target: {targetMs.toFixed(0)} ms</span>
            </span>
          </div>
          <LatencyBar valueMs={endToEndMs} targetMs={targetMs} />
        </div>

        <Row label="Decode throughput"  value={`${optimizations.adjustedDecodeTokensPerSecPerReplica.toFixed(0)} tok/s`}
          sub="per replica" />
        <Row label="Confidence"         value={result.confidence.toUpperCase()}
          highlight={result.confidence === "low"} />  {/* highlight uses text-[var(--warning)] in Row */}
        <Row label="Optimizations"      value={opts || "None enabled"} />
      </div>
      <div className="px-4 pb-3">
        <ExplainSizingButton context={{
          panel: "model-platform",
          modelName: project?.discovery.model.name ?? "",
          paramsB: input.paramsB,
          quantization: input.quantization,
          concurrentUsers: input.concurrentUsers,
          gpuModel: input.gpu.model,
          totalGpus: capacity.totalGpus,
          serverCount: capacity.serverCount,
          replicas: capacity.replicas,
          tensorParallelism: sharding.tensorParallelism,
          pipelineParallelism: sharding.pipelineParallelism,
          ttftMs: optimizations.adjustedTtftMs,
          itlMs: optimizations.adjustedItlMs,
          endToEndMs,
          powerKw: capacity.powerKw,
          capexUsd: capacity.capexUsd,
          deploymentPattern: project?.deploymentPattern ?? "internal-inference",
          inferenceServer: modelPlatform?.inferenceServer ?? "vllm",
        }} />
      </div>
    </div>
  );
}
