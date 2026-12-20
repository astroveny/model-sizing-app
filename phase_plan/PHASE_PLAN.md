# Phase Plan — model-sizing-app

> **This file is an index.** Full step details live in the numbered files below.
> Each file covers 3 phases. Files 1–4 (Phases 0–11, all complete) are in `archive/`. Phases are listed in numerical order; note that Phases 10 and 11 were built out of order but are documented in order here.

---

## File index

| File | Phases covered |
|---|---|
| [archive/phase_plan_1.md](./archive/phase_plan_1.md) | Phase 0 — Scaffold & Dockerize · Phase 1 — Discovery · Phase 2 — Sizing Engine |
| [archive/phase_plan_2.md](./archive/phase_plan_2.md) | Phase 3 — Build Section · Phase 4 — RFI · Phase 5 — Export |
| [archive/phase_plan_3.md](./archive/phase_plan_3.md) | Phase 6 — Polish & LLM Expansion · Phase 7 — UX Redesign · Phase 8 — Bug Fixes |
| [archive/phase_plan_4.md](./archive/phase_plan_4.md) | Phase 9 — Build Report Export · Phase 10 — LLM Settings · Phase 11 — UX Polish Round 2 |
| [phase_plan_5.md](./phase_plan_5.md) | Phase 12 — Server & BoM Override · Phase 13 — Dynamic Catalogs + UX Additions · Future phases (superseded) · Troubleshooting · Revision log |
| [phase_plan_6.md](./phase_plan_6.md) | Phases 14–22 — Platform Advisor (proposed 2026-11-15; Phases 14–15 detailed) |

---

## Current status snapshot

| Phase | Title | Status |
|---|---|---|
| 0 | Scaffold & Dockerize | ☑ done |
| 1 | Discovery Section | ☑ done |
| 2 | Sizing Engine | ☑ done |
| 3 | Build Section | ☑ done |
| 4 | RFI Section | ☑ done |
| 5 | Export | ☑ done |
| 6 | Polish & LLM Expansion | ☑ done |
| 7 | UX Redesign | ☑ done |
| 8 | Bug Fixes + BoM Pricing Audit | ☑ done |
| 9 | Build Report Export | ☑ done |
| 10 | LLM Settings & Multi-Model Routing | ☑ done |
| 11 | UX Polish Round 2 | ☑ done |
| 12 | Server & BoM Override | ☑ done |
| 13 | Dynamic Catalogs + UX Additions | ☑ done |
| 14 | Foundation: clean-up, engine correctness, simplification | ◐ P14.1–P14.6b, P14.6d done |
| 15 | Two-phase app shell + stack catalog | ☐ proposed |
| 16 | Inference validation (T0/T1 + T5) | ☐ proposed |
| 17 | Integration graph + add-on suggestions | ☐ proposed |
| 18 | Infra + model platform validation | ☐ proposed |
| 19 | Measurements (bench-LLM) + eval + calibration | ☐ proposed |
| 20 | AI gateway (Kong first) | ☐ proposed |
| 21 | RAG, agents, applications + cross-cutting | ☐ proposed |
| 22 | Engineering report + drift | ☐ proposed |

**Next step:** [P14.6c — Import model architecture from Hugging Face `config.json`](./phase_plan_6.md#-p146c--import-model-architecture-from-hugging-face-configjson)

---

## Legend

- ☐ = not started · ◐ = in progress · ☑ = done · ⊘ = skipped/deferred

---

## Purpose & conventions

> **Purpose:** Step-by-step build plan with stable numeric identifiers. Reference any step as `P{phase}.{step}` (e.g., `P2.4`) when editing, updating, or troubleshooting.
> **Companion docs:** [PRD.md](../repo-vault/explanation/PRD.md) §9 (phased delivery), [README.md](../README.md) (user-facing), [docs/sizing-math.md](../docs/sizing-math.md).
> **Status:** Living document. Steps can be re-ordered within a phase but IDs remain stable once assigned.

### Working conventions
- Mark steps complete (☐ → ☑) in the relevant `phase_plan_X.md` file as work progresses.
- Update the status snapshot table above when a full phase completes.
- Log failures in [phase_plan_5.md — Troubleshooting](./phase_plan_5.md#troubleshooting-reference-by-step) with the step ID.
- Commit message pattern: `P0.2: install core dependencies`.
