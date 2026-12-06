# Proposal: Simplify, then grow into an AI Platform Stack Advisor

- **Date:** 2026-11-13
- **Status:** **Accepted 2026-11-15** (all decisions D1–D10 made). Next: PRD v0.6 addendum (`2026-11-15-prd-v0.6-platform-advisor.md`) for review, and Phase 14–22 in `phase_plan/phase_plan_6.md`. Nothing has been applied to the PRD, `phase_plan/` or the code yet.
- **Scope:** (1) a complexity review with simplification cuts; (2) a staged plan that extends the tool from inference-only sizing to a full AI platform stack advisor: training / fine-tune / inference compute → infra platform → model platform → AI gateway → application. It covers sizing, best-practice guidance and validation of an existing setup.

---

## Part 1: Is it overcomplicated?

**Short answer: the core is not. The surface area around it is.**

### What's healthy (keep)

- **Sizing engine.** About 1,100 lines in `lib/sizing/`. It is a clean pure pipeline: memory → sharding → prefill → decode → optimizations → patterns → capacity → notes. This is the right shape to extend.
- **Stack choice.** Next.js + SQLite + Zustand + Docker is appropriate for a local/LAN tool. No change recommended.
- **Catalog-in-DB with seed merge (Phase 13).** This is a sound foundation for adding accelerators, engines and gateways later.

### Where complexity has accumulated

Rough size: ~19k lines of TS/TSX (app 3.2k, components 7.9k, lib 6.8k, tests 1.6k). Only about 6% of that is the engine.

| Area | What it is today | Why it's heavy | Recommendation |
|---|---|---|---|
| **Docs/process** | 1,782-line PRD, 4 addenda (already merged into it), 6 phase-plan files, CHANGELOG, STRUCTURE.md | Hard to find the source of truth. Status tables drift (see open-items C1). | Vault (done). Archive completed phase plans. Delete STRUCTURE.md. |
| **Export** | 5 outputs (Proposal PDF, DOCX, JSON BoM, Build Report PDF, Build Report MD), 2 extractors (`build-bom-export.ts`, `build-report-extract.ts`), a mix of client-side and server-side rendering, and 3 API routes no longer called | Every new layer would have to be added in 5 places. | **One `ReportModel` extractor → N thin renderers** (md, pdf, docx, json). Delete the unused routes. |
| **LLM settings** | Multiple configured models, 7 routable features, *exclusive* assignment, AES-encrypted keys, env backward-compat migration, 503 on unassigned features | That is enterprise-grade routing for a solo/LAN tool. Exclusivity adds a failure mode: any feature not explicitly assigned returns 503. | **One default model + optional per-feature override (non-exclusive).** Unassigned features fall back to the default. Keep the encryption. |
| **Discovery entry** | Full Discovery (5 tabs, ~50 fields), Quick Sizing wizard, RFI apply-to-Discovery, a required/skippable/optional field system with `_skipped`, a defaults modal and a progress banner | Three ways to fill one state object, each with its own edge cases (P8.18 race, P11.18 bugs). | Treat Quick Sizing as **"Discovery pre-filled with defaults"** (it mostly is already). Drop the separate skip toggle: every field shows its default as a placeholder, and the "Review defaults" modal lists the untouched ones. |
| **State sync** | Zustand + autosave + server actions + "force-save before export" workarounds | Race conditions keep recurring (P8.18, P12.9). | One rule: actions that read from the DB call `await save()` first, via a single helper. Longer term, derive build state on the server from the saved discovery. |
| **Data files** | Dead `data/gpus.json`, `servers.json` and `models.json`, plus live `instances.json` / `throughput.json` static imports beside the DB catalogs | Two catalog sources. The docs point to the dead one. | Delete the dead files. Move throughput/instances into the DB catalogs in Stage 2. |
| **RFI / proposal tooling** | RFP extraction, qualification score, draft response | Pre-sales feature. Valuable only if pre-sales is still the main use. | **(decide)** Keep it, or freeze it if the tool pivots toward platform engineering (see Q2). |

### Correctness issues to fix before extending

These matter most for the "validate my deployment" goal (details in `repo-vault/open-items.md` §A):

1. **Likely KV cache double-counting.** `docs/sizing-math.md` defines the KV total as `kv_per_request × max_concurrent_in_flight` (per replica). The code passes `concurrentUsers` (total) instead, so all users' KV lands in *one* replica's memory (which drives TP/PP), and then replicas are multiplied on top. Hand estimate for Llama-70B FP16 with 8k context: ~2.7 GB KV per request → 1,000 users ≈ 2.7 TB in a single replica. **Confirmed 2026-11-15:** at 1,000 users the engine sizes 2,736 H100s (48 per replica × 57 replicas).
2. **KV per request uses the max context.** The capacity math should use average in + out tokens. The max context is for the fit check only.
3. **One global `MBU = 0.70`.** It does not vary by engine, GPU or precision. Validation accuracy is limited by this *data*, not by code.
4. **GPU count is output-only.** There is no inverse "given this hardware, what fits?" path.
5. **5 core sizing test files are still `.TODO`.**

---

## Part 2: Target product, the AI Platform Stack Advisor

### Stack taxonomy: adopt the AI-platform tiers (D9)

Platform Engineering uses the **tiers and layers from the AI-platform project** (`spec/stack.yaml`: 8 tiers, ~55 layers, ~300 components, plus cross-cutting) rather than a second, invented taxonomy. The pre-sales sizing engine keeps its 4 sizing layers internally and maps onto the tiers:

| Tier (AI-platform) | Covers in this app | Today's sizing layer |
|---|---|---|
| T0 Physical, Cloud & Infrastructure Foundation | servers, accelerators, fabric, storage systems, power/racks | Hardware |
| T1 System Software, Cluster Substrate & Accelerated Runtime | host OS, K8s/Slurm, GPU operator/driver, RDMA, storage runtime | Infra |
| T2 Multi-Tenancy, Scheduling & Platform Control | tenancy, Kueue/Volcano, MIG/MPS/time-slicing | Infra |
| T3 Data, Knowledge & Governance | document processing, vector/search (RAG side) | Application |
| T4 AI Development & Model Lifecycle | model choice, registry, **evaluation** | Model Platform |
| T5 Model Optimization & Serving | quantization, inference engines, serving platforms, autoscaling, serving observability | Model Platform (+ inference compute) |
| T6 RAG, MCP & Agent Runtime | RAG frameworks, MCP/agent gateway, agents | Application |
| T7 Access, Gateway & Applications | **AI gateway (Kong)**, API layer, apps/copilots | Application |
| Cross-cutting | identity, secrets, guardrails, observability, LLMOps | — |

Fine-tuning and training (T4 Training / Fine-tuning layers) stay deferred (D1).

### Three modes per layer

| Mode | Input | Output |
|---|---|---|
| **Size** (exists for inference) | Requirements (SLOs, users, model, budget) | Recommended configuration + BoM |
| **Validate** (new) | *Your* current setup: hardware, engine, configs | Pass / warn / fail findings with numbers (headroom, max concurrency, SLO margin) |
| **Best practice** (new) | Requirements and/or setup | Rule checklist per layer, each rule with rationale and a reference |

### Core abstraction

Every layer plugs into one interface. Adding the AI gateway or training becomes "add a module", not "touch 30 files":

```ts
// lib/layers/types.ts (pure; no I/O)
interface LayerModule<Req, Setup, Rec> {
  id: LayerId;                                    // AI-platform tier.layer id, e.g. 'tier5.inference_engines', 'tier7.ai_gateway'
  requirementsSchema: ZodType<Req>;
  setupSchema: ZodType<Setup>;
  size(req: Req, ctx: StackContext): Rec;         // recommend
  validate(setup: Setup, req: Req, ctx: StackContext): Finding[]; // assess existing
  rules: Rule[];                                  // best-practice checks (data, not code)
}

type Finding = {
  ruleId: string;
  severity: 'pass' | 'info' | 'warn' | 'fail';
  message: string;
  evidence?: Record<string, number | string>;     // e.g. { kvHeadroomGb: 3.2, maxConcurrency: 41 }
  fix?: string;
  ref?: string;                                   // docs/sizing-math.md [n] or external source
};
```

`StackContext` carries the catalog snapshot and results from lower layers. The gateway's semantic-cache hit rate, for example, reduces the inference compute layer's required throughput, and the compute layer's GPU count drives infra and power.

---

## Owner decisions (2026-11-13 → 2026-11-15 reviews)

| # | Question | Decision |
|---|---|---|
| D1 | Fine-tuning / training | **Deferred.** Focus on inference and every layer above it. Fine-tuning and training come back later as compute modules in the same layer-module slot. |
| D2 | Audience | **Both.** The app is split into two phases: **Pre-sales** and **Platform Engineering** (see Part 3). |
| D3 | Simplification cuts | **Decided (2026-11-15): as recommended below.** |
| D4 | Browser storage | **Decided (2026-11-15): browser storage for UI preferences only.** Project and catalog data stay in SQLite. Reason: there are no user accounts, so UI preferences stored in SQLite would be shared by everyone on the LAN. CLAUDE.md rule updated. |
| D5 | Validation inputs | **All validations required per layer.** A layer marked not used skips its validations. Inputs come from manual forms **and** parsers: vLLM/SGLang/TensorRT-LLM launch args, K8s manifests / Helm values, and HF `config.json`. |
| D6 | Benchmark data | **Decided (2026-11-14):** public sources are the **reference** (what this hardware/engine should achieve). Your **bench-LLM** measurements are the **actual**, tagged by environment (lab / test-dev / production). Production measurements outrank test/dev ones. See Stage 5 and Part 4.1. |
| D7 | Performance testing | **Decided (2026-11-14): `training/bench-LLM` is the canonical bench tool.** Integrate through files: the app generates bench-LLM targets and suites and imports its results directories. See Part 4.1. |
| D8 | Evaluation (lm-evaluation-harness) | **Yes, scoped to one job:** check that the quantization / TP / model swap the sizing recommends doesn't degrade quality versus the reference weights. Same file-based pattern. Not a general eval programme. See Part 4.2. |
| D9 | AI-platform stack project | **Decided (2026-11-14): use it as data, not code.** Import `spec/stack.yaml` as the component catalog and taxonomy; export project selections as an AI-platform variant YAML for diagrams. No codebase merge. **Split:** AI-platform keeps the reference stack and diagram rendering; per-customer discovery and sizing move into this app over time. See Part 4.3. |
| D10 | AI gateway | **Kong AI Gateway is the first-class gateway** (checks, config parser, bench comparison). Others (LiteLLM, Portkey…) get generic checks only. See Part 4.4. |

**D3 (accepted):**
- Do now, in Stage 0: unify the export extractor (`ReportModel`) and switch LLM routing to "default model + optional per-feature override". Both are low-risk, and later stages depend on them: the engineering report needs one report model, and new LLM features shouldn't each need an assignment.
- Defer the Quick Sizing → Discovery merge. Stage 1 reorganises the pre-sales flow anyway, so decide it there.
- Delete the unused export routes. Nothing calls them.

---

## Part 3: Staged plan (revised after owner review)

### The two app phases

A project moves through two phases. A project can also start directly in Platform Engineering when there was no pre-sales, for example an existing deployment to audit.

```
┌──────────────── PRE-SALES ────────────────┐        ┌──────────── PLATFORM ENGINEERING ────────────┐
│ Discovery → RFI → Size (Build) → Proposal │ ─────► │ As-built setup → Validate → Best practice → │
│                                           │handoff │ Drift vs baseline → Engineering report       │
│ "What should we sell / build?"            │baseline│ "Does what we built / plan actually work?"   │
└───────────────────────────────────────────┘        └──────────────────────────────────────────────┘
```

- **Pre-sales** is today's app: Discovery, RFI, Quick Sizing, Build, proposal exports. Its output is the **sizing baseline**, a frozen snapshot of the recommended stack, created by "Promote to Platform Engineering".
- **Platform Engineering** is new. Per layer, the user records the **as-built (or as-planned) setup**, by form or by parsing configs. The tool runs that layer's validations and best-practice checks, compares the result to the baseline (drift), and produces an engineering report.
- Data model: `project.phase: 'pre-sales' | 'platform-engineering'`, `project.baseline` (a snapshot), and `project.layers[layerId] = { status, setup }`. The sidebar groups sections by phase.

### Layer status (D5: skip validations for unused layers)

Each layer in a Platform Engineering project has one status:

| Status | Validations run | Shown as |
|---|---|---|
| `in-scope` | All of that layer's validations | pass / info / warn / fail |
| `managed-externally` | Only interface checks (e.g. gateway timeout ≥ end-to-end latency) | as above |
| `not-used` | None | "skipped": never counted as a pass |

### Validation catalog per tier (inference scope)

These are *component-level* checks (is this component configured correctly?). *Integration* checks (do the selected components work together, and what's missing?) come from the integration graph in Part 4.3.

These are the validations each layer runs. Every validation is a `Rule` with an ID, a severity, the inputs it needs, and a reference. A rule whose inputs are missing reports "insufficient data" instead of passing.

**T0 + T1: Hardware and accelerator runtime**
- Weights fit at the chosen precision; KV headroom after `gpu_memory_utilization`.
- Precision supported by the GPU generation (e.g. FP8 needs Hopper / MI300+).
- TP over PCIe vs NVLink / Infinity Fabric; a multi-node PP/EP fabric (IB/RoCE bandwidth) is present.
- Server–GPU compatibility; GPUs per node vs TP size.
- Power and rack budget vs available capacity.
- MIG slice memory vs model footprint, when MIG is used.

**T1 + T2: Cluster substrate, tenancy, scheduling**
- Driver / CUDA / ROCm versions compatible with the serving-engine version.
- K8s GPU operator / device plugin present; GPU resource requests match TP.
- `/dev/shm` size sufficient for multi-GPU TP.
- Topology-aware placement (all TP ranks on one NVLink domain).
- MIG / time-slicing used only where isolation and latency allow.
- Model-weight storage throughput vs cold-start target.
- Node-pool / namespace isolation matches the deployment pattern (GPUaaS / SaaS).
- DCGM / GPU metrics exported.

**T5: Inference engine (compute)**
- `max_model_len` ≥ required context.
- `max_num_seqs` × KV per sequence ≤ KV budget.
- TP size divides the attention and KV head counts.
- Quantization supported by the engine × GPU combination.
- TTFT and ITL vs SLO at target concurrency, with margin.
- Aggregate throughput vs peak demand × burst; replicas ≥ N+1 for availability.
- Prefix caching, chunked prefill, speculative decoding and FP8 KV: on when beneficial, flagged when off.

**T4 + T5: Model lifecycle and serving platform**
- Autoscaling signal is queue depth / KV utilization / tokens per second, not CPU; min replicas vs cold start.
- Cold-start time (pull + load) vs scale-up SLO.
- Readiness / liveness probes that respect model load time.
- Rollout strategy (canary / blue-green) with enough spare GPU capacity.
- Model registry and pinned model versions; multi-LoRA limits when adapters are served.

**T7: AI gateway** (Kong-specific checks in Part 4.4)
- AuthN/Z present; per-tenant quotas and **token-based** rate limits.
- Metering / usage export required when the pattern is GPUaaS or SaaS.
- Streaming timeouts ≥ end-to-end latency; connection capacity vs concurrent streams.
- Fallback / routing rules; a semantic cache with its hit-rate assumption fed down to T5 sizing.
- Guardrail / PII latency fits inside the SLO budget; audit logging.

**T3 + T6 + T7: RAG, agents and applications**
- RAG prompt (system + retrieved chunks + history) fits `max_model_len`.
- Vector DB sized for corpus × embedding dimensions; embedding throughput vs ingest rate.
- Client retries / backoff and timeouts aligned with the gateway.

**Cross-cutting**
- TLS everywhere; secrets not in manifests.
- TTFT / ITL / token-usage metrics and alerts; cost per 1M tokens computed.

### Config parsers (D5)

Parsers are deterministic code, not the LLM. The LLM is only an optional fallback for unrecognised formats, and its results are always shown for the user to confirm.

| Parser | Fills |
|---|---|
| HF `config.json` | Model architecture: layers, heads, KV heads, head dim, MoE experts, max position |
| vLLM / SGLang / TensorRT-LLM launch args | Engine, TP/PP/EP, quantization, `max_model_len`, `max_num_seqs`, memory utilization, feature flags |
| K8s manifests / Helm values | GPU requests, node selectors / affinity, `/dev/shm`, probes, HPA/KEDA config, replicas, image (engine version) |

### Stages (revised 2026-11-14: integration and existing tools folded in)

Proposed phase IDs continue after Phase 13. They would be written into `phase_plan/` only after approval.

**Stage 0: Foundation (Phase 14)**
- Clean up `repo-vault/open-items.md` §B and §C.
- Snapshot current engine outputs, then fix the KV sizing (A1/A2); write the 5 missing sizing tests.
- Add the `Finding` / `Rule` types; render existing engine notes as Findings.
- D3 items as decided.

**Stage 1: Two-phase shell + stack catalog (Phase 15)**
- `project.phase`, sidebar grouped Pre-sales / Platform Engineering, "Promote to Platform Engineering" (creates the baseline), standalone Platform Engineering projects.
- **Import AI-platform `spec/stack.yaml`** as a read-only, versioned component catalog (tiers → layers → components, `deploy` tags).
- Per project: a status per tier/layer (`in-scope` / `managed-externally` / `not-used`) and the selected components per layer.
- **Export the selection as an AI-platform variant YAML** (`include_deploy`, `select`, `not_in_scope`), so AI-platform's `make svg` / `make drawio` renders the stack diagram. No diagram code duplicated here.

**Stage 2: Inference validation, T0/T1 + T5 (Phase 16)**
- Engine inverse path: given the hardware, compute KV budget → max concurrency → TTFT/ITL → SLO margin.
- Hardware and inference-engine rules; HF `config.json` and engine-args parsers.
- Model × hardware fit matrix.
- **Workload presets = the bench-LLM workloads** (`short-chat-2k-512`, `standard-rag-8k-1k`, `agent-context-16k-1k`, `long-document-32k-2k`, `generation-heavy-2k-2k`), with SLOs per preset. Sizing, validation and benchmarking then use the same traffic shapes, so predicted vs measured compares like with like.
- **Exit:** paste a vLLM command plus the GPU type and get a correct fit / headroom / SLO report per scenario.

**Stage 3: Integration graph + add-on suggestions (Phase 17)**
- Interface overlay for the ~25 inference-path components (Part 4.3).
- Checks: every in-scope component's required interfaces are satisfied by a selected component, or flagged as missing with add-on suggestions filtered by deployment posture (e.g. air-gapped).
- Pattern-driven recommendations: e.g. multi-tenant/GPUaaS → token-based rate limiting + metering at the gateway; RAG → embeddings endpoint + vector DB + reranker.

**Stage 4: Infra + model platform validation, T1/T2 + T4/T5 (Phase 18)**
- Cluster, tenancy, scheduling, serving-platform and autoscaling rules; K8s / Helm parser.
- Serving-engine catalog with a feature-support matrix and version compatibility (driver / CUDA / ROCm).

**Stage 5: Measured performance + quality, via bench-LLM and lm-eval (Phase 19). D6, D7, D8.**
- **Generate:** bench-LLM target JSON(s) and suite JSON with SLOs from the project, and an lm-eval command for the served model vs its reference.
- **Import:** GuideLLM report JSON (per step) → predicted vs measured per scenario and concurrency step; SLO validation from measured p95 TTFT/ITL; lm-eval results JSON → accuracy delta vs reference.
- **Three numbers per metric (D6):**
  - **Reference:** the public source for this GPU × engine × precision × model class (MLPerf Inference, engine and vendor benchmarks), with citation.
  - **Predicted:** this app's engine estimate.
  - **Measured:** bench-LLM, tagged lab / test-dev / production.
- **Precedence:** production measurement → test/dev measurement → public reference → generic default. Every number shows its source, environment and confidence. Test/dev results are labelled as indicative when a production number exists.
- **Findings from the comparison:** e.g. "production ITL p95 is 35% worse than test-dev on the same config: check contention / noisy neighbours"; "measured throughput 60% of public reference: check engine flags".
- **Calibration:** per-environment correction of the engine's efficiency factors, only from direct-to-backend runs (Part 4.1).
- **Exit:** predictions on golden fixtures within an agreed tolerance (e.g. ±20%).

**Stage 6: AI gateway, Kong first, T7 (Phase 20)**
- Gateway sizing (RPS, concurrent streams, token throughput) and generic gateway rules.
- **Kong:** decK `kong.yaml` parser and plugin checks (Part 4.4).
- **Gateway overhead** from the bench tool's direct-vs-Kong comparison, fed into the end-to-end latency budget.
- Feed-down: semantic-cache hit rate and model-routing split reduce T5 demand.

**Stage 7: RAG / agents / applications + cross-cutting, T3/T6/T7 (Phase 21)**
- RAG / agent / application rules, light vector-DB sizing, cross-cutting checks.

**Stage 8: Engineering report + drift (Phase 22)**
- As-built vs baseline drift (e.g. "sold 16× H100, built 12×: SLO margin now −8%").
- Full-stack scorecard per tier (skipped tiers listed), measured results and eval deltas, stack diagram via the variant export; one report through the unified `ReportModel`.

**Later (deferred by D1):** fine-tuning module, training module, additional accelerators, IaC/Helm export, live pricing via MCP.

```
Stage 0 ─► Stage 1 ─► Stage 2 ─┬─► Stage 3 ─┬─► Stage 6 ─► Stage 7 ─┐
                               ├─► Stage 4 ─┘                       ├─► Stage 8
                               └─► Stage 5 ─────────────────────────┘
```

---

## Part 4: Integration with your existing tools

All three integrations follow one rule: **connect through files and data, never by merging codebases.** Each tool stays independently runnable; this app generates their inputs and imports their outputs. The sibling repos are read-only from this project's point of view.

### 4.1 GuideLLM bench tool: bench-LLM (D7)

`training/bench-LLM` is the canonical tool (`training/LLM-bench` is not integrated).

**What the app generates (bench-LLM inputs):**
- **Target JSON** per endpoint: `name`, `backend` (`llm-backend` for direct, `ai-gw` for through Kong), `endpoint`, `model`, `tokenizer`, `context_limit`, `request_formats`, `api_key_env` (the variable *name* only, never a key). *Needs:* an HF tokenizer / repo id on LLM-model catalog entries.
- **Suite JSON** from the project's workload presets and SLOs: smoke / capacity (knee) / goodput (`slo.ttft_ms`, `slo.tpot_ms`, `target_attainment`) / stress.
- The exact `bash tools/run.sh <target> <suite>` command to run. The app doesn't run the bench; it runs where bench-LLM is installed (test/dev or production), during an approved window.

**What the app imports (bench-LLM outputs):**
- A results directory: `results/<UTC>/<target>/<suite>/<api-route>/<workload>.report.json`, i.e. GuideLLM 0.8.1 report JSON (p50/p95/p99 TTFT and ITL, token counts, request outcomes, concurrency per stage).
- `<workload>.host.json` when the run used `--monitor-host`. If the client host showed CPU, memory or throttling warnings, the run is flagged "client may have been the bottleneck" and **not used for calibration**.
- The SLO PASS / FAIL / NOT EVALUATED semantics are kept exactly as bench-LLM's `summarize.py` defines them, so the app and the bench report never disagree.

**Context the app attaches on import:**
- **Environment:** lab / test-dev / production. Suggested from the target name prefix (`lab-*`, `production-*`), confirmed by the user.
- **Path:** direct vs gateway, from the target's `backend` field.
- **Setup:** GPU, count, engine + version, TP, quantization. Taken from the project's as-built setup; the bench tool itself doesn't record hardware.

**Rules:**
- Calibrate engine profiles only from **direct** (`llm-backend`) runs.
- **Gateway overhead** = matched `ai-gw` run minus `llm-backend` run (same workload, concurrency and environment), used in Stage 6.
- Customer-facing findings keep following bench-LLM's reporting standard (`docs/reporting/STANDARD.md`). The app's engineering report links to them rather than re-writing them.

### 4.2 Evaluation with lm-evaluation-harness (D8)

Performance tests can't show whether quantization or a model swap hurt quality. Published scores are for reference (BF16) weights, so an FP8 / INT4 / TP recommendation from this app is untested until someone measures it. The AI-platform project reached the same conclusion in its eval decision.

- **Scope:** regression check of *served config vs reference*, on a small task set per use case (e.g. a coding set, an MMLU-style knowledge set). Not a golden-set programme or a CI gate.
- **Generate:** an lm-eval command pointing at the served OpenAI-compatible endpoint and at the reference.
- **Import:** lm-eval results JSON → finding per task: "FP8 TP2 within 1 point of BF16 on X: pass" / "−4.2 points: warn".
- Gotchas to carry over (from AI-platform `repo-vault/explanation/llm-eval-harness-gotchas.md`): Python-only code benchmarks overstate quality for other languages; fill-in-the-middle needs a different harness.

### 4.3 AI-platform stack project (D9)

**Does it help? Yes, and it removes work.** It already has what this app would otherwise invent: a vetted tier/layer taxonomy, ~300 real components, deployment-posture tags, and a variant model (`select`, `not_in_scope`) that matches this app's layer status.

**Is it overcomplicating? Only if used the wrong way.**

| Do | Don't |
|---|---|
| Import `spec/stack.yaml` as a versioned, read-only catalog | Merge the Python docs-as-code repo into this Next.js app |
| Export variant YAML and let AI-platform render diagrams | Re-implement its SVG / draw.io generators |
| Add integration metadata for ~25 inference-path components | Model all ~300 components as validated entities |
| Keep the overlay here, keyed by tier.layer id + component name | Edit `stack.yaml` / its schema from this project (it has goldens and a "don't bend stack.yaml" rule) |

**Integration graph (what makes "app-layer tools integrate with inference-layer tools, or suggest add-ons" work):**

```ts
// lib/stack/interfaces.ts (overlay; pure data)
type InterfaceId =
  | 'openai-chat-api' | 'openai-embeddings-api' | 'rerank-api' | 'mcp'
  | 'prometheus-metrics' | 'otel-traces' | 'oidc' | 's3-object-store'
  | 'k8s-gpu-resource' | 'vector-store' | 'kv-cache-store' | 'model-registry';

type ComponentIntegration = {
  key: { layer: 'tier5.inference_engines'; name: 'vLLM' };   // must exist in imported stack.yaml
  provides: InterfaceId[];        // vLLM → openai-chat-api, openai-embeddings-api, prometheus-metrics
  requires: InterfaceId[];        // Open WebUI → openai-chat-api
  recommends?: { when: string; iface: InterfaceId; why: string }[];
  notFor?: string[];              // e.g. Ollama: 'multi-tenant production'
};
```

- **Check:** every in-scope component's `requires` must be met by a selected component (or a `managed-externally` tier). Otherwise: a finding plus add-on suggestions = components that `provide` it, filtered by the project's `deploy` posture.
- **Examples:** Open WebUI selected, no OpenAI-compatible endpoint → suggest vLLM/SGLang behind Kong. GPUaaS pattern, gateway without token metering → suggest Kong AI rate limiting. RAG app, no `vector-store` → suggest Milvus/Qdrant/pgvector (filtered by air-gapped).
- **Drift guard:** a test fails when an overlay key no longer exists in the imported `stack.yaml` (components are keyed by name; there are no component ids yet).
- **Later, in the AI-platform repo (its own change, proposed there):** component ids, and possibly moving `provides`/`requires` into its schema so there is one source.

**Duplication to decide:** `AI-platform/customers/<name>/` already holds discovery questions, sizing and reference-architecture documents per customer. That is the same job as this app's pre-sales phase. Suggested split: AI-platform stays the *reference stack + diagram renderer*; per-customer discovery and sizing move into this app over time (variant export keeps AI-platform's customer diagrams working). *Open: see below.*

### 4.4 Kong AI Gateway (D10)

- **Input:** parse a decK declarative config (`kong.yaml`): services, routes, consumers, and plugins per route/service.
- **Checks** (plugin names to verify against your Kong version):
  - Upstream: an AI proxy plugin (`ai-proxy` / `ai-proxy-advanced`) points at the in-scope inference endpoints; load-balancing / fallback configured when there are multiple replicas or models.
  - Auth on every AI route (`key-auth` / `openid-connect` / …); consumers or consumer groups per tenant.
  - **Token-based** rate limiting per consumer (`ai-rate-limiting-advanced`) when the pattern is multi-tenant / GPUaaS / SaaS; limits consistent with the measured TPM ceiling from the bench run.
  - Timeouts: upstream read/write timeouts ≥ end-to-end latency at p95 for the longest scenario; streaming enabled.
  - Optional add-ons flagged when relevant: semantic cache (`ai-semantic-cache`), prompt guard / sanitizer, metrics (`prometheus`) and logging for metering.
- **Measured overhead:** direct-vs-Kong delta from the bench tool (4.1) is shown per scenario and included in the latency budget.

---

## Still open

None. All decisions D1–D10 were made by 2026-11-15. The PRD changes are drafted as `2026-11-15-prd-v0.6-platform-advisor.md` for review before they are applied to `explanation/PRD.md`.
