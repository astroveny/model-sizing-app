# Phase Plan 6: Phases 14–22 (Platform Advisor)

> **Status:** Proposed 2026-11-15. Phases 14 and 15 are detailed. Phases 16–22 have goals, exit criteria and step outlines; each one gets detailed steps when it starts.
> **Refs:** PRD v0.6 addendum [`repo-vault/decisions/2026-11-15-prd-v0.6-platform-advisor.md`](../repo-vault/decisions/2026-11-15-prd-v0.6-platform-advisor.md) (cited below as "v0.6 §…"). Decisions D1–D10 are in [`repo-vault/decisions/2026-11-13-proposal-simplify-and-ai-platform-stack.md`](../repo-vault/decisions/2026-11-13-proposal-simplify-and-ai-platform-stack.md).
> **Gate:** P14.1 applied the v0.6 addendum to the PRD on 2026-11-16 (owner-approved).

---

## Phase 14 — Foundation: clean-up, engine correctness, simplification

**Goal:** Remove dead weight, fix the KV sizing, and simplify exports and LLM routing so later phases add modules instead of touching everything.

**Exit criteria:** Typecheck, lint and tests green. No dead files from `repo-vault/open-items.md` §B. KV sized per replica with regression tests. One `ReportModel` behind all exports. LLM features fall back to a default model. `Finding` type in place.

### ☑ P14.1 — Apply PRD v0.6
- **Action:** After owner approval, apply the v0.6 addendum section by section to `repo-vault/explanation/PRD.md`; add the revision-log row; mark the addendum "applied".
- **Deliverable:** updated PRD
- **Verify:** every A.x section is reflected in the PRD; addendum status = applied
- **Refs:** v0.6 all

### ☑ P14.2 — Repo hygiene
- **Action:**
  - Add `.gitattributes` (`* text=auto eol=lf`) and renormalise in a dedicated commit (open-items C7).
  - Delete stale `.TODO` markers next to real files (B4), `components/TabBar.tsx` (B3), `STRUCTURE.md` (B5).
  - Rename the `package.json` name (C6); refresh the README model id / Node version (C5).
  - Fix the `phase_plan/PHASE_PLAN.md` status table (C1).
- **Deliverable:** clean tree
- **Verify:** `git status` clean after renormalise commit; `npm run typecheck && npm run lint && npm test` green
- **Refs:** open-items B3–B5, C1, C5–C7
- **Result (2026-11-22):** done. Typecheck clean, 127/127 tests pass. Lint fails with 25 errors that were there before this step; moved to P14.2b (owner decision 2026-11-22). Also archived phase plans 1–4 to `phase_plan/archive/` (open-items C8).

### ☑ P14.2b — Lint clean-up
- **Action:**
  - Fix the 16 `react-hooks/set-state-in-effect` errors (theme toggles, Sidebar, catalog pages and dialogs, OnboardingBanner, QuickSizingBanner). Use a mounted check via `useSyncExternalStore`, derive the state during render, or reset dialog state with a `key` instead.
  - `require()` imports in `lib/llm/factory.ts` and `lib/db/client.ts` (8): convert to static or dynamic `import()`, or add a commented per-line disable if the lazy load must stay synchronous.
  - `prefer-const` in `lib/sizing/optimizations.ts`; remove the unused vars and stale disable directives that lint warns about.
- **Deliverable:** `npm run lint` with 0 errors
- **Verify:** `npm run typecheck && npm run lint && npm test` green; manual check of theme toggle (no hydration warning), catalog add/edit dialogs, and the banners
- **Refs:** Phase 14 exit criteria
- **Result (2026-11-23):** done. Lint 0 errors / 0 warnings, typecheck clean, 127/127 tests pass. New hooks `lib/hooks/useMounted.ts` and `lib/hooks/useBrowserStorage.ts` (try/catch on every access; also closes the C4 follow-up for all 4 storage call sites, including the export page). Settings pages set state in `.then()`; catalog dialogs reset during render; `useAutosave` subscribes to the store and no longer saves on project load. `prefill.ts` now uses `INT4_MFU_FACTOR` for INT4 (same value, 0.85; no output change). Manual check in dev: theme toggle, sidebar collapse, onboarding / Quick Sizing / pricing banners persist across reload with no hydration warnings; GPU dialog resets on open; autosave shows Saving… → Saved and persists. Found: autosave runs twice per edit (open-items F5).

### ☑ P14.3 — Remove dead catalog JSON + fix docs
- **Action:** Delete `data/gpus.json`, `data/servers.json`, `data/models.json`. Update README "Extending the tool". Propose the `docs/adding-a-gpu.md` change in chat (protected doc), then apply.
- **Deliverable:** files removed; docs point to Settings → Catalogs / `data/seed/`
- **Verify:** grep finds no reference to the removed files; app boots; catalogs load
- **Refs:** open-items B1
- **Result (2026-12-06):** done. Files deleted (no code read them). README "Extending the tool" and `docs/adding-a-gpu.md` (owner-approved) now point to Settings → Catalogs or `data/seed/*.seed.json` and explain insert-only seeding and the Docker rebuild. The guide also had other stale parts, now fixed: `fp32_tflops` removed (never stored), the supported-features list now says only `flash-attention-3` affects sizing, the throughput example is keyed by size bucket, and the link to the unwritten server guide is gone. PRD (owner-approved) §10 tree and 3 path mentions updated. Grep: only historical mentions remain (archive, migration notes). App boots on a fresh DB: 9 GPUs, 7 servers, 12 models; catalog pages return 200. Typecheck clean, tests green.

### ☑ P14.3b — Throughput size bucket for 500B – 1.2T models
- **Action:** `paramsToSizeBucket` sent every model above 200B to `405b`, so a 671B or 1.2T model used 405B benchmark numbers at "high" confidence. Add a `1t` bucket for > 500B (owner: models now go up to 1.2T parameters). No throughput data for `1t` yet, so these models use the analytical decode path (confidence "low").
- **Deliverable:** `lib/sizing/catalog.ts` bucket; `tests/sizing/catalog.test.ts`
- **Verify:** `npm test` green; 671B / 1T / 1.2T map to `1t`; 405B and 500B stay `405b`
- **Refs:** owner request 2026-12-06
- **Result (2026-12-06):** done. 11 new tests (failed before the fix), 138/138 pass; typecheck and lint clean. Output change: DeepSeek-V3 (671B) decode now uses the analytical estimate instead of 405B lookup data. The bucket uses total parameters; MoE models with few active parameters (DeepSeek-V3 activates 37B) may want active-parameter buckets later (open-items A6).

### ☑ P14.4 — Move `server-catalog.ts` out of the pure engine
- **Action:** Move `lib/sizing/server-catalog.ts` to `lib/catalogs/server-catalog.ts`; update imports.
- **Verify:** no file under `lib/sizing/` imports `lib/db` or `lib/catalogs/index`; typecheck green
- **Refs:** open-items B6
- **Result (2026-12-06):** done. `git mv` to `lib/catalogs/server-catalog.ts`; its type imports now use `@/lib/sizing/*`; the 5 export routes import from the new path. No file under `lib/sizing/` imports `lib/db`, `lib/catalogs`, drizzle, better-sqlite3, `fs` or `path`. Typecheck and lint clean, 138/138 tests pass.

### ☑ P14.5 — Engine snapshot tests
- **Action:** Write the 5 missing sizing tests (memory, prefill, decode, capacity, llm provider) and delete their `.TODO` files. Add a snapshot test of `computeSizing` over all fixtures in `tests/fixtures/sample-projects.json`, plus a high-concurrency fixture (Llama-70B FP16, 1,000 users).
- **Deliverable:** tests + committed snapshots (pre-fix baseline)
- **Verify:** `npm test` green
- **Refs:** open-items A5
- **Result (2026-12-06):** done. Unit tests: `memory`, `prefill`, `decode`, `capacity` (hand-calculated values) and `tests/llm/provider.test.ts` (factory, OpenAI-compatible error mapping, retry; no network); 5 `.TODO` files deleted. Snapshot test `tests/sizing/snapshot.test.ts` runs every fixture through the Build page's mapper and a seed-built catalog (`tests/helpers/seed-catalog.ts`). To share that mapper, `toSizingInput` moved unchanged from `useBuildDerived.ts` to `lib/sizing/input.ts`. Fixtures added: Llama-70B FP16 × 1,000 users (H100), DeepSeek-V3 671B FP8 MoE (H200), 1.2T MoE FP8 (B200). Baseline: 70B × 50 users → 16 GPUs; 70B × 1,000 users → **2,880 GPUs** (TP 8 × PP 6 = 48 per replica, 2.68 TB KV each, 60 replicas; open-items A1); DeepSeek-V3 → 512; 1.2T → 288. 184/184 tests pass; typecheck and lint clean. Found: two more copies of the mapper in the exporters behave differently (open-items A7 → P14.8).

### ☑ P14.6 — KV per replica + avg-context capacity
- **Action:**
  - Propose the `docs/sizing-math.md` §2/§6 change in chat first.
  - `memory.ts`: KV total per replica = KV per sequence × in-flight sequences per replica; capacity uses avg prompt + output tokens; the single-request fit check uses max context.
  - Update snapshots with a reviewed diff; record the before/after for the high-concurrency fixture in the CHANGELOG.
- **Verify:** regression test: raising `concurrentUsers` 10 → 1,000 grows replicas, not TP/PP per replica beyond what one replica's batch needs
- **Refs:** v0.6 A.7 §7.1; open-items A1, A2
- **Status (2026-12-06):** proposal written — [`repo-vault/decisions/2026-12-06-proposal-p14.6-kv-per-replica.md`](../repo-vault/decisions/2026-12-06-proposal-p14.6-kv-per-replica.md). Waiting for owner decision on batch cap (32 constant) and concurrency floor; then apply the `docs/sizing-math.md` change and implement.
- **Result (2026-12-12):** done. Owner approved the batch cap of 32 (constant `MAX_BATCH_PER_REPLICA` in `lib/sizing/memory.ts`, shared with decode) and the concurrency floor (`capacity.ts`). `docs/sizing-math.md` §2.2, §2.3, §4.4, §6.2, §8.1 (new high-concurrency example), §9 updated. `MemoryResult` gains `kvCachePerSeqAvgGb` and `batchPerReplica`; `kvCachePerRequestGb` is now the max-context fit check. Snapshot diff reviewed: Llama-70B × 50 users 16 → 16 GPUs; × 1,000 users **2,880 → 256**; DeepSeek-V3 512 → 256; 1.2T MoE 288 → 144 (PP 2 → 1 for both MoE). New tests: `batchPerReplica`, avg/max context, concurrency floor, regression `tests/sizing/kv-per-replica.test.ts`. Build report `maxBatchSize` now shows the batch per replica (was concurrent users). Side effect: fewer GPUs per replica means higher TTFT on the 1,000-user fixture (20 → 40 ms; TP 8 → 4), still far within target. Beyond the proposal text, `docs/sizing-math.md` also got the "Why per replica / Why 32" paragraphs and a §9 assumptions row. PRD §7.1 already carries the v0.6 correction; the §7.7 worked example (50 users, approximate KV) is not changed. 191/191 tests pass; typecheck and lint clean.

### ☑ P14.6b — Attention-aware KV cache (MLA, sliding window, hybrid)
- **Action:**
  - Propose the `docs/sizing-math.md` §2 change and the PRD §5 catalog fields in chat first.
  - Add optional LLM-model catalog fields (migration + seed + Settings form + extraction prompt): `attention_type` (`gqa` default · `mla` · `hybrid`), `kv_lora_rank` and `qk_rope_head_dim` (MLA), `sliding_window` and `full_attention_layers` (sliding-window / hybrid models).
  - `memory.ts` and the analytical decode path: KV bytes per token by attention type: GQA = 2 × layers × KV heads × head dim × bytes; MLA = layers × (kv_lora_rank + qk_rope_head_dim) × bytes; sliding-window layers hold at most `sliding_window` tokens; layers without attention hold none.
  - Seed: DeepSeek-V3 as MLA (512 + 64); Gemma 2 with its 4,096-token window on half the layers.
- **Deliverable:** catalog fields; KV formula per attention type; updated seed
- **Verify:** DeepSeek-V3 KV per token = 61 × 576 × 2 bytes (≈ 1.78× less than today); Gemma 2 KV stops growing on window layers past 4,096 tokens; GQA models unchanged in the snapshot diff
- **Refs:** open-items A8; owner request 2026-12-06 (models up to 1.2T)
- **Result (2026-12-15):** done. Owner approved all four proposal decisions ([proposal](../repo-vault/decisions/2026-12-12-proposal-p14.6b-attention-aware-kv.md)): no `hybrid` type (layer mix via `full_attention_layers` + `sliding_window`); migration `0003` fills unedited `seed` rows (tested on a simulated install: `seed-edited` row untouched); sliding-window savings counted; MLA-under-TP per-GPU fit check raises PP (`sharding.ts`). `kvPerSeqGb` / `kvBytesPerLayerToken` in `memory.ts`, used by memory and the analytical decode path; `attentionLayout()` in `lib/sizing/input.ts` shared by the Build page and both export mappers. Settings form gets an "Attention (KV cache)" section; extraction prompt 1.2.0. `docs/sizing-math.md` §2.2, §4.2, §5.5 and PRD §5.2 / §8.6 (v0.6.1) updated. Verify: DeepSeek-V3 KV/token 70,272 B (1.78× less); Gemma 2 0.75× at 8,192 and window layers stop past 4,096; GQA fixtures unchanged in the snapshot. Snapshot: DeepSeek-V3 and 1.2T MoE KV 4.09 → 2.30 GB, GPUs unchanged (256 / 144), ITL +0.03%. Migration checked with drizzle's real migrator on a scratch DB at 0002 with seed-like rows: DeepSeek-V3 / Gemma 2 27B filled, `seed-edited` Gemma 2 9B and Llama untouched, second boot a no-op. Found A10 (decode ITL vs per-replica throughput: analytical path divides by TP twice and ignores batch; lookup-path ITL is batch× too low). 207/207 tests pass; typecheck and lint clean.

### ☑ P14.6c — Import model architecture from Hugging Face `config.json`
- **Action:**
  - Settings → Catalogs → LLM Models: "Import from Hugging Face" takes an `org/name` id, fetches `config.json` (optional HF token for gated models) and maps `num_hidden_layers`, `num_key_value_heads`, `head_dim` (or `hidden_size / num_attention_heads`), `max_position_embeddings`, and the P14.6b fields (`kv_lora_rank`, `qk_rope_head_dim`, `sliding_window`, layer types). No LLM involved. Air-gapped installs keep manual entry and Extract from URL.
  - When a project's model is not in the catalog and the mapper borrows another model's architecture or the size table, add an engine note ("KV estimated: model not in catalog") shown on the Build page and in reports.
- **Deliverable:** import action + mapper in `lib/catalogs/`; engine note
- **Verify:** importing `meta-llama/Llama-3.1-70B` gives 80 / 8 / 128; importing `deepseek-ai/DeepSeek-V3` gives MLA 512 + 64; a 140B dense project not in the catalog shows the note
- **Refs:** open-items A9
- **Result (2026-12-20):** done. `lib/catalogs/hf-config.ts` (mapper + fetch), `POST /api/admin/catalogs/llm-models/import-hf`, and an "Import from Hugging Face" tab that fills the form; nothing is saved until submit. Gated models use `HF_TOKEN` from `.env` (owner, 2026-12-20). Also fills Params (B) from the repo's safetensors metadata; MoE active params stay manual. Project → architecture matching now goes by model name first, then nearest size of the same architecture, in one function (`resolveModelArchitecture`, `lib/sizing/input.ts`) shared by the Build page and both exporters; anything borrowed adds a "KV estimated: model not in catalog" warning. Export numbers can change for projects where the exporters used to borrow from the other architecture (A7). Verify: DeepSeek-V3 live → 61 layers, MLA 512 + 64; Llama 3.1 70B → 80 / 8 / 128 from the ungated `unsloth/Meta-Llama-3.1-70B` copy (`meta-llama` itself needs a token with access, not tested); 140B dense project shows the note on the Build page, report and Markdown. Also imported live: Gemma 2 / 3, Qwen 2.5, Jamba, Nemotron-H, gpt-oss, Kimi K2.

### ☑ P14.6d — Fix decode ITL and throughput per replica
- **Order:** before P14.6c (owner, 2026-12-20), because the latency shown today is wrong.
- **Action:** propose the `docs/sizing-math.md` §4 change first; after approval, correct the lookup-path ITL and the analytical ITL / throughput in `decode.ts`.
- **Deliverable:** corrected `decode.ts`, tests, reviewed snapshot diff
- **Verify:** Llama-70B FP16 on H100 at batch 32 shows ITL ≈ 37.2 ms with GPU counts unchanged; throughput per replica × ITL = batch; MoE fixtures match the proposal's table
- **Refs:** open-items A10, A11
- **Result (2026-12-20):** done. Owner approved all three decisions ([proposal](../repo-vault/decisions/2026-12-20-proposal-a10-decode-itl-throughput.md)): lookup ITL = table batch / tps; analytical option b2 (TP applied once, TP/PP overhead, batch^0.26, throughput = batch / ITL); missed latency targets only warn (A11). `ppOverheadFactor` floored at 0.2, because the linear rule reaches zero at PP 21. `docs/sizing-math.md` §4.2, §4.4, §5.2, §9 updated. Snapshot: Llama-70B ITL 1.2 → 37.2 ms, GPUs unchanged (16 / 256); DeepSeek-V3 256 → 208 GPUs and 1.2T MoE 144 → 112, both now over the 10 s target with a warning. PRD §7.1.3 and a §7.7 note updated (v0.6.2). 214/214 tests pass; typecheck and lint clean.

### ☑ P14.6e — Make `DATABASE_PATH` select the database file
- **Action:** read `DATABASE_PATH` in the app and in `drizzle.config.ts`; keep `data/ml-sizer.db` when unset or blank.
- **Deliverable:** `lib/db/path.ts`, tests
- **Verify:** migrate, dev server and build with a scratch path leave `data/ml-sizer.db` unchanged
- **Refs:** open-items A12
- **Result (2026-12-30):** done; all three verified by checksum.

### ☑ P14.7 — `Finding` / `Rule` types
- **Action:** Create `lib/stack/types.ts` (`Finding`, `Rule`, `TierStatus`). Convert engine notes to `Finding[]` at the boundary; Build page `EngineNotes` renders findings.
- **Verify:** Build page shows the same notes; typecheck green
- **Refs:** v0.6 A.4
- **Result (2026-12-30):** done. `computeSizing` returns `findings` (stable `sizing.*` rule IDs, tier, severity, separate `fix`); `notes` is derived from them, so export text is unchanged. A recommendation is an `info` finding with a `fix`. Snapshot: 216 lines added, none removed. Notes panel HTML is identical before and after for the 4 fixtures. `Rule` is only a type until Phase 16.

### ☑ P14.8 — Unified `ReportModel`
- **Action:** `lib/export/report-model.ts` extracts once from project + sizing + overrides; Proposal PDF, DOCX, JSON BoM and Build Report PDF/MD render from it. Remove the duplicate logic in `build-bom-export.ts` / `build-report-extract.ts`.
- **Verify:** existing export tests green; the 5 outputs for the fixture project match the pre-change outputs (apart from intended fixes)
- **Also:** exports map Discovery → `SizingInput` with `lib/sizing/input.ts` (the Build page's mapper); delete the copies in `build-report-extract.ts` and `build-bom-export.ts` (open-items A7).
- **Refs:** v0.6 A.6 §6.4; D3; open-items A7
- **Result (2026-12-30):** done. `lib/export/report-model.ts` (`extractReportModel`, `toBomExport`) replaces both extractors. Text of all five outputs compared before and after over 23 cases: 19 identical; the other 4 are intended (preferred server ×2, legacy price overrides, empty GPU with AMD vendor), see CHANGELOG. All downloads and the swap / edit / reset flow checked in the browser. New open item A13.

### ☐ P14.9 — Remove unused export routes
- **Action:** Delete `app/api/export/pdf`, `app/api/export/build-report-pdf`, `app/api/export/bom` (and their `.TODO`s).
- **Verify:** grep finds no caller; all Export page buttons work
- **Refs:** open-items B2; D3

### ☐ P14.10 — LLM routing: default + override
- **Action:** `settings_kv.llm.defaultModelId`; routing = feature override → default → error only if no model exists. Settings page: "Default model" selector; per-feature override optional, non-exclusive. Migration: the current single model (if any) becomes the default.
- **Verify:** unassigned feature uses the default; no 503 `FEATURE_UNASSIGNED` when a default exists; settings tests green
- **Refs:** v0.6 A.8; D3

### ☐ P14.11 — Browser-storage call sites
- **Action:** Wrap the 4 localStorage/sessionStorage call sites in try/catch with a safe default.
- **Verify:** app works with storage blocked (private window)
- **Refs:** D4

### ☐ P14.12 — Smoke test
- **Action:** Full Pre-sales flow on the fixture project; all exports; LLM features with only a default model configured.
- **Deliverable:** CHANGELOG entry
- **Refs:** Phase 14 exit criteria

---

## Phase 15 — Two-phase app shell + stack catalog

**Goal:** Split the app into Pre-sales and Platform Engineering, import the AI-platform stack catalog, and let a project record its stack with per-tier status.

**Exit criteria:** A project can be promoted with a frozen baseline, or created directly in Platform Engineering. The stack picker shows AI-platform tiers/layers/components filtered by deploy posture. Variant YAML export renders in AI-platform (`make md CUSTOMER=…`) without errors.

### ☐ P15.1 — Schema + store
- **Action:** Drizzle migration: `projects.phase`, `baseline_json`, `stack_json`; tables `stack_catalog`, `measurements`, `eval_results`, `perf_profiles`. Zustand: `phase`, `baseline`, `stack` slices with autosave.
- **Verify:** migrate on a copy of an existing DB; old projects load as `pre-sales`
- **Refs:** v0.6 A.4, A.5

### ☐ P15.2 — Import AI-platform `stack.yaml`
- **Action:** `lib/stack/catalog.ts`: parse and validate `stack.yaml` (tiers → layers → components, `deploy`, `major`, cross-cutting); store with `meta.version`. Settings → Catalogs → "AI-platform stack": upload, show version, diff against the current import. Ship a copy in `data/seed/ai-platform-stack.yaml` for first boot.
- **Verify:** imports `training/AI-platform/spec/stack.yaml` (8 tiers, ~300 components); re-import of the same version is a no-op
- **Refs:** v0.6 A.6 §6.8; D9

### ☐ P15.3 — Sidebar grouping + new-project choice
- **Action:** Sidebar groups Pre-sales / Platform Engineering; "New project" offers both starting phases.
- **Verify:** navigation for both kinds of project; no regression in Pre-sales nav
- **Refs:** v0.6 A.6 §6.0

### ☐ P15.4 — Promote to Platform Engineering
- **Action:** Button on Build and Export; freeze discovery + sizing + BoM into `baseline`; pre-fill the stack (GPU/server → T0, engine → T5, gateway need → T7); banner when pre-sales data changes after promotion.
- **Verify:** baseline unchanged after editing Discovery; stack pre-filled
- **Refs:** v0.6 A.6 §6.7

### ☐ P15.5 — Stack page
- **Action:** Tier → layer → component picker; deploy-posture filter; status per tier and per layer (`in-scope` / `managed-externally` / `not-used`).
- **Verify:** air-gapped posture hides public-only components; layer status overrides tier status
- **Refs:** v0.6 A.6 §6.8

### ☐ P15.6 — Variant YAML export
- **Action:** `lib/stack/variant-export.ts` (pure): `include_deploy`, `select` per layer, `not_in_scope` for not-used tiers/layers. Download from the Stack page.
- **Verify:** unit tests; exported file renders with `make md CUSTOMER=<dir>/<file>` in AI-platform (manual check, read-only on that repo)
- **Refs:** v0.6 A.6 §6.8; D9

### ☐ P15.7 — Quick Sizing merge decision
- **Action:** With the new shell in place, decide: keep Quick Sizing, or make it "Discovery pre-filled with defaults". Record a decision in `repo-vault/decisions/`.
- **Refs:** D3

### ☐ P15.8 — Smoke test
- **Action:** Pre-sales project → promote → stack → export variant; standalone Platform Engineering project → stack → export variant.
- **Deliverable:** CHANGELOG entry

---

## Phase 16 — Inference validation (T0/T1 + T5)

**Goal:** "Does this deployment fit and meet its SLOs?" for a specific hardware + engine + config.
**Exit criteria:** Paste a vLLM command + GPU type → correct fit / KV headroom / max concurrency / SLO margin per workload preset, as findings.

Step outline:
- P16.1 Workload presets from bench-LLM workloads + default SLOs (v0.6 §7.12)
- P16.2 Engine inverse path (v0.6 §7.8) with tests
- P16.3 HF `config.json` parser
- P16.4 Engine-args parser (vLLM, SGLang, TensorRT-LLM)
- P16.5 Validate page: setup forms for T0/T1/T5 + "Import config"
- P16.6 T0/T1 hardware rules
- P16.7 T5 inference-engine rules
- P16.8 Model × hardware fit matrix
- P16.9 Smoke test

## Phase 17 — Integration graph + add-on suggestions

**Goal:** Selected components are checked for integration; missing pieces produce add-on suggestions.
**Exit criteria:** For the ~25 inference-path components, unmet `requires` produce findings and posture-filtered suggestions; the drift test against the imported catalog passes.

Step outline:
- P17.1 Interface vocabulary + overlay data (v0.6 §7.11)
- P17.2 Overlay-vs-catalog drift test
- P17.3 Integration checks (pure) + tests
- P17.4 Pattern-driven recommendations (multi-tenant → metering / token limits; RAG → embeddings + vector store + reranker)
- P17.5 Integrations page; one-click "add to stack"
- P17.6 Smoke test

## Phase 18 — Infra + model platform validation (T1/T2 + T4/T5)

**Goal:** Cluster, tenancy, scheduling, serving-platform and autoscaling checks.
**Exit criteria:** A K8s manifest / Helm values import produces T1/T2/T5 findings; engine ↔ driver/CUDA/ROCm compatibility is checked.

Step outline:
- P18.1 Serving-engine catalog + feature-support matrix + version compatibility
- P18.2 K8s manifest / Helm values parser
- P18.3 T1/T2 rules (GPU operator, requests vs TP, `/dev/shm`, topology, MIG/time-slicing, isolation, DCGM)
- P18.4 T4/T5 platform rules (autoscaling signal, cold start, probes, rollout, registry, multi-LoRA)
- P18.5 Smoke test

## Phase 19 — Measurements (bench-LLM) + eval (lm-eval) + calibration

**Goal:** Reference vs predicted vs measured, per environment; quality check of the served config.
**Exit criteria:** A real bench-LLM results directory imports; SLO verdicts match bench-LLM `summarize.py`; predictions on golden fixtures within the agreed tolerance; an lm-eval result produces accuracy-delta findings.

Step outline:
- P19.1 Tokenizer / HF repo id on LLM-model catalog entries
- P19.2 bench-LLM target + suite generator (direct and gateway)
- P19.3 Report importer (GuideLLM 0.8.1 report JSON + host.json) with fixtures from bench-LLM lab results
- P19.4 SLO verdict parity test against `summarize.py` output
- P19.5 Public reference profiles (cited) in `perf_profiles`
- P19.6 Calibration: per-environment factors from direct runs, excluding client-bottleneck runs
- P19.7 Measurements page: reference / predicted / measured, environment comparison findings
- P19.8 lm-eval command generator + results importer + findings
- P19.9 Smoke test

## Phase 20 — AI gateway (Kong first, T7)

**Goal:** Gateway sizing and Kong configuration checks, with measured overhead.
**Exit criteria:** A decK `kong.yaml` import produces findings; gateway overhead from matched direct/gateway runs is in the latency budget.

Step outline:
- P20.1 Gateway sizing (RPS, concurrent streams, token throughput)
- P20.2 decK `kong.yaml` parser
- P20.3 Kong rules (AI proxy upstreams, auth, token rate limits vs measured TPM, timeouts vs p95 end-to-end, streaming, optional semantic cache / prompt guard / metrics). Verify plugin names against the deployed Kong version
- P20.4 Generic gateway rules for other gateways
- P20.5 Gateway overhead + feed-down (cache hit rate, routing split → T5 demand)
- P20.6 Smoke test

## Phase 21 — RAG, agents, applications + cross-cutting (T3/T6/T7)

**Goal:** Application-side checks and light RAG sizing.
**Exit criteria:** A RAG project produces context-budget, vector-store and embedding-throughput findings; cross-cutting checks run.

Step outline:
- P21.1 RAG context-budget rule (system + chunks + history ≤ `max_model_len`)
- P21.2 Vector-store and embedding-throughput sizing
- P21.3 Agent / MCP gateway rules
- P21.4 Cross-cutting rules (TLS, secrets, metrics/alerts, cost per 1M tokens)
- P21.5 Smoke test

## Phase 22 — Engineering report + drift

**Goal:** One report of the whole stack, against the pre-sales baseline.
**Exit criteria:** Engineering report (PDF / MD / DOCX) with tier scorecard, findings, integration gaps, measurements, eval deltas and baseline drift.

Step outline:
- P22.1 Drift computation (as-built vs baseline) + findings
- P22.2 Scorecard per tier (skipped tiers listed)
- P22.3 Engineering report renderers on `ReportModel`
- P22.4 Smoke test + CHANGELOG + README update

---

## Deferred (D1)
Fine-tuning module, training module, additional accelerators (Gaudi, Trainium, TPU), IaC/Helm export, live pricing via MCP, multi-region & DR.
