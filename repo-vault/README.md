# repo-vault

Project knowledge base (named `repo-vault` so it is not confused with HashiCorp Vault in the stack catalog). Code-adjacent docs (`docs/*.md`) and the build plan (`phase_plan/`) stay where they are. They are cited from source comments and CLAUDE.md.

| Folder / file | What goes here |
|---|---|
| [`decisions/`](./decisions/) | Records of what changed and why: the CHANGELOG plus dated decision documents (PRD addenda, plan additions, proposals). File name pattern: `YYYY-MM-DD-<topic>.md`. |
| [`explanation/`](./explanation/) | Explanations of features and technology: the PRD (scope, data model, sizing formulas, architecture). |
| [`open-items.md`](./open-items.md) | Known gaps, inconsistencies, and open questions that still need an owner decision. |

## decisions/

| File | Status | Summary |
|---|---|---|
| [CHANGELOG.md](./decisions/CHANGELOG.md) | living | Step-by-step change history (P0.1 → P13.19) |
| [2026-04-21-prd-v0.3-design-refresh.md](./decisions/2026-04-21-prd-v0.3-design-refresh.md) | applied to PRD v0.3 | Sidebar nav, landing page, onboarding, Build Report, Design System |
| [2026-04-21-phase-plan-v0.3-phases-7-9.md](./decisions/2026-04-21-phase-plan-v0.3-phases-7-9.md) | applied to phase_plan | Phases 7 (UX), 8 (bugs + BoM pricing), 9 (Build Report) |
| [2026-04-22-prd-v0.4a-bugfix-ux-polish.md](./decisions/2026-04-22-prd-v0.4a-bugfix-ux-polish.md) | applied to PRD v0.4a | Required/skippable fields, Quick Sizing, RFI apply flow, accessible text |
| [2026-04-22-prd-v0.4b-llm-settings-bom-override.md](./decisions/2026-04-22-prd-v0.4b-llm-settings-bom-override.md) | applied to PRD v0.4b | Multi-model LLM routing, server/BoM overrides |
| [2026-11-13-proposal-simplify-and-ai-platform-stack.md](./decisions/2026-11-13-proposal-simplify-and-ai-platform-stack.md) | **accepted 2026-11-15** | Complexity review, owner decisions D1–D6, Pre-sales / Platform Engineering split, per-layer validation catalog, Stages 0–8 (inference → AI gateway; fine-tune/training deferred), integration with GuideLLM bench, lm-eval, AI-platform stack and Kong (D7–D10) |
| [2026-11-15-prd-v0.6-platform-advisor.md](./decisions/2026-11-15-prd-v0.6-platform-advisor.md) | applied to PRD v0.6 (2026-11-16) | PRD v0.6 changes: two app phases, AI-platform taxonomy, validation catalog, integration graph, parsers, bench-LLM / lm-eval / Kong integration, KV fix, ReportModel, LLM default + override |
| [2026-12-06-proposal-p14.6-kv-per-replica.md](./decisions/2026-12-06-proposal-p14.6-kv-per-replica.md) | **approved, applied 2026-12-12** | P14.6: KV per replica (batch cap 32), avg vs max context, concurrency floor on replicas; Llama-70B × 1,000 users 2,880 → 256 GPUs |
| [2026-12-12-proposal-p14.6b-attention-aware-kv.md](./decisions/2026-12-12-proposal-p14.6b-attention-aware-kv.md) | **approved, applied 2026-12-15** | P14.6b: MLA / sliding-window / hybrid KV fields and formula; seed + migration; MLA-under-TP fit check |
| [2026-12-20-proposal-a10-decode-itl-throughput.md](./decisions/2026-12-20-proposal-a10-decode-itl-throughput.md) | **approved, applied 2026-12-20** | P14.6d / A10: lookup-path ITL, analytical ITL and throughput per replica; formula options compared with the throughput table |

The dated addenda are historical. Their content has already been merged into `explanation/PRD.md` (see PRD §14 Revision Log). Edit the PRD, not the addenda.

## explanation/

| File | Summary |
|---|---|
| [PRD.md](./explanation/PRD.md) | Product requirements: the source of truth (v0.6) |
| [inference-serving-and-replicas.md](./explanation/inference-serving-and-replicas.md) | Sequences, batch cap and replicas; who creates replicas (vLLM vs Kubernetes / KServe / llm-d / Ray); what that means for the sizing tool |

Related explanations outside `repo-vault/`: [`docs/sizing-math.md`](../docs/sizing-math.md), [`docs/adding-a-gpu.md`](../docs/adding-a-gpu.md), [`docs/adding-explain-content.md`](../docs/adding-explain-content.md), [`docs/llm-provider-guide.md`](../docs/llm-provider-guide.md).
