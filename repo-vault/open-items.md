# Open Items

Last reviewed: 2026-12-15. Each item has a suggested action. Items marked **(decide)** need an owner decision first.

## A. Correctness: sizing engine

| # | Item | Evidence | Suggested action |
|---|---|---|---|
| A1 | ~~KV cache is double-counted when replicas > 1: `computeMemory` sized KV for all concurrent users at max context into every replica.~~ | `lib/sizing/memory.ts`, `lib/sizing/capacity.ts` | **Closed 2026-12-12 (P14.6):** KV per replica = max(min(users, 32) × KV at avg context, one max-context sequence); replicas get a concurrency floor ceil(users / 32). Llama-70B × 1,000 users: 2,880 → 256 GPUs. Regression test `tests/sizing/kv-per-replica.test.ts`. |
| A2 | ~~The KV per request uses the full `contextLength` (max), not the average prompt + output tokens.~~ | `lib/sizing/memory.ts` | **Closed 2026-12-12 (P14.6):** sizing uses avg input + output tokens; max context is kept for the single-request fit check. |
| A3 | A single global efficiency constant (`DEFAULT_MBU = 0.70`), with no per-engine, per-GPU, or per-precision factors. | `lib/sizing/decode.ts:9` | Needed before "validate my deployment" can be trusted. See proposal Stage 2. |
| A4 | GPU count is only ever an *output*. There is no path to "given N GPUs, what fits / what concurrency?" | `lib/sizing/capacity.ts` | Inverse path. See proposal Stage 1. |
| A5 | ~~5 sizing test files are still `.TODO` (memory, prefill, decode, capacity, llm provider).~~ | | **Closed 2026-12-06 (P14.5):** tests written; snapshot baseline over 4 fixtures in `tests/sizing/__snapshots__/`. |
| A6 | Throughput size buckets use *total* parameters. MoE models with few active parameters (DeepSeek-V3: 671B total, 37B active; 1T-class MoE) land in the `1t` bucket and use the analytical decode estimate, even though their decode cost is closer to a small dense model. The `1t` bucket (added in P14.3b) also has no measured data yet. | `lib/sizing/catalog.ts` `paramsToSizeBucket`; `data/throughput.json` | **(decide)** Bucket MoE by active parameters (or add MoE-specific buckets), and add measured `1t` entries when bench data exists (Phase 19). |
| A7 | ~~Build page and exports can size the same project differently.~~ Three copies of Discovery → `SizingInput`: `lib/sizing/input.ts` (Build page, moved there in P14.5) picks the nearest catalog model *of the same architecture* and falls back to size-based layer counts; `lib/export/build-report-extract.ts` and `lib/export/build-bom-export.ts` pick the nearest model of *any* architecture and fall back to 80/8/128. Example: a dense 140B project gets Qwen-2.5-72B (80 layers) on screen but Mixtral-8x22B (56 layers) in the report and BoM, so KV size and GPU count can differ. | the three `toSizingInput` functions | Fix in P14.8: `ReportModel` uses `lib/sizing/input.ts`; delete the two export copies. **2026-12-20 (P14.6c):** all three now share `resolveModelArchitecture`, so the 140B example is fixed. Still separate: the rest of the mapping, e.g. the BoM copy ignores the preferred server and networking. **Closed 2026-12-30 (P14.8):** every export renders one `ReportModel` (`lib/export/report-model.ts`), sized with `lib/sizing/input.ts`. |
| A8 | ~~KV formula assumes standard (GQA) attention; MLA (DeepSeek-V3, Kimi K2), sliding-window (Gemma 2) and hybrid models are overestimated.~~ | `lib/sizing/memory.ts`, `lib/sizing/decode.ts` | **Closed 2026-12-15 (P14.6b):** catalog fields `attention_type`, `kv_lora_rank`, `qk_rope_head_dim`, `full_attention_layers`, `sliding_window`; KV per layer type; MLA-under-TP per-GPU fit check. DeepSeek-V3 KV/token 124,928 → 70,272 B. |
| A9 | ~~Model architecture values are typed in or read from prose, and missing models are guessed silently.~~ Exact values live in each model's Hugging Face `config.json`; Extract from URL asks an LLM to read a model card instead. When a project's model is not in the catalog, the mapper borrows another model's layers / KV heads without telling the user. | `lib/llm/prompts/catalog-extract-llm-model.ts`; `lib/sizing/input.ts` | P14.6c: import from `config.json`; engine note when KV is estimated. **Done in P14.6c (2026-12-20).** |
| A10 | ~~Decode ITL and per-replica throughput are mixed up (two related errors).~~ (1) Analytical path: `analyticalItlMs` divides weight (and GQA KV) bytes by TP to get bytes per GPU, then also multiplies bandwidth by TP, so ITL is TP× too low (DeepSeek-V3 FP8 on H200 at TP 8: ~3.3 ms in the snapshot; 83.9 GB per GPU ÷ (4,800 GB/s × 0.7) ≈ 25 ms). It then sets throughput per replica = 1000 / ITL for one sequence, with no batch factor, which is batch× too low. The two errors partly cancel. (2) Lookup path: `data/throughput.json` holds per-replica aggregate tok/s at the batch (65 at batch 1, 860 at batch 32 for Llama-70B FP16 on H100), but `itlMs = 1000 / tpsPerReplica` treats it as one sequence, so the ITL and end-to-end latency shown are batch× too low (1.2 ms instead of ~37 ms per token at batch 32). Capacity is right for the lookup path; latency is not. Found during P14.6b. | `lib/sizing/decode.ts` (`analyticalItlMs`, `computeDecode`) | Fix together: analytical ITL per §4.2 (bytes per GPU ÷ per-GPU bandwidth, plus batch), throughput per replica = batch / ITL; lookup ITL = batch / tps. Fixing only the TP divide would cut DeepSeek-V3 / 1.2T throughput ~8× and inflate replicas. Tests + reviewed snapshot diff; latency figures on the Build page will rise. **2026-12-20:** the analytical fix described here gives 2.4× the table's throughput at batch 32; see the [proposal](./decisions/2026-12-20-proposal-a10-decode-itl-throughput.md) (P14.6d) for a better-fitting formula. **Fixed in P14.6d (2026-12-20).** |
| A11 | **Capacity never trades batch size for latency.** Replicas are always filled to batch 32, even when that misses the end-to-end target and a smaller batch would meet it, so the GPU count can meet throughput but not latency. Visible since P14.6d: the DeepSeek-V3 and 1.2T fixtures exceed their 10 s target. | `lib/sizing/capacity.ts`, `lib/sizing/memory.ts` (`batchPerReplica`) | Warn only for now (owner, 2026-12-20). Later: keep that, or pick the largest batch that meets the target and size replicas from it. |
| A12 | ~~`DATABASE_PATH` has no effect.~~ `.env.example` and the deployment guide document it, but the app always opens `data/ml-sizer.db`. Anyone using it to run a second or test instance works on the real database. Found while testing P14.6c. | `lib/db/client.ts`, `drizzle.config.ts` | **Closed 2026-12-30 (P14.6e):** `resolveDbPath` (`lib/db/path.ts`) reads the variable for both the app and drizzle-kit; unset or blank keeps `data/ml-sizer.db`. It covers only the database: `uploads/` is still shared by instances run from the same folder. |
| A13 | ~~Overridden BoM totals go stale when the quantity changes.~~ The Export page saves `totalPriceUsd` with the unit price, and that saved total is kept if Discovery later changes the quantity, so total ≠ unit × quantity in every export and in CapEx. Older than P14.8, which keeps the behaviour. | `components/export/BomTable.tsx` (`handlePriceChange`, swaps), `lib/export/report-model.ts` (`toBomRow`) | **Closed 2027-01-01:** total is always unit price × current quantity; totals in saved overrides are ignored and no longer written. |

## B. Dead code and stale files

| # | Item | Evidence | Suggested action |
|---|---|---|---|
| B1 | ~~`data/gpus.json`, `data/servers.json`, and `data/models.json` are not read by any code; README and `docs/adding-a-gpu.md` still point to them.~~ | | **Closed 2026-12-06 (P14.3):** files deleted; README, `docs/adding-a-gpu.md` and PRD point to Settings → Catalogs / `data/seed/`. |
| B2 | The `/api/export/pdf`, `/api/export/build-report-pdf` and `/api/export/bom` routes are no longer called from the UI. PDFs and BoM moved client-side in P12.9. | Only `docx` and `build-report-md` are called from `app/project/[id]/export/page.tsx` | Delete them, or keep them deliberately as a headless API **(decide)**. |
| B3 | ~~`components/TabBar.tsx` is orphaned since P7.14.~~ | CHANGELOG P7.20 | **Closed 2026-11-16 (P14.2):** deleted. |
| B4 | ~~9 stale `.TODO` markers sit next to real files.~~ | e.g. `lib/export/pdf.tsx.TODO`, `lib/db/audit.ts.TODO`, `app/api/export/*/route.ts.TODO` | **Closed 2026-11-16 (P14.2):** deleted. |
| B5 | ~~`STRUCTURE.md` contains the original skeleton-unzip instructions and is no longer accurate.~~ | | **Closed 2026-11-16 (P14.2):** deleted. |
| B6 | ~~`lib/sizing/server-catalog.ts` does DB I/O inside `lib/sizing/`, which by convention must be pure.~~ | | **Closed 2026-12-06 (P14.4):** moved to `lib/catalogs/server-catalog.ts`. |

## C. Documentation and process consistency

| # | Item | Suggested action |
|---|---|---|
| C1 | ~~Phase-plan status table out of date~~ | **Closed 2026-11-15:** Phase 13 shown as ◐ (P13.19 open), next step updated, Phases 14–22 added. |
| C2 | ~~PRD §10 file tree lists `PRD.md` / `CHANGELOG.md` at the repo root~~ | **Closed 2026-11-16 (P14.1).** |
| C3 | ~~PRD header says "Draft v0.3"~~ | **Closed 2026-11-16 (P14.1):** header is v0.6. |
| C4 | ~~CLAUDE.md "No browser storage" vs 4 call sites~~ | **Closed 2026-11-15 (D4):** UI-only preferences may use browser storage; CLAUDE.md updated. Follow-up done 2026-11-23 (P14.2b): all 4 call sites go through `lib/hooks/useBrowserStorage.ts`, which wraps every access in try/catch. |
| C5 | ~~README shows an old example model id and "Node 20".~~ | **Closed 2026-11-16 (P14.2).** |
| C6 | ~~`package.json` name is `model-sizing-app-tmp`.~~ | **Closed 2026-11-16 (P14.2).** |
| C7 | ~~**Line-ending churn:** CRLF/LF noise from editing on `/mnt/c` under WSL.~~ | **Closed 2026-11-16 (P14.2):** `.gitattributes` added (`eol=lf`). |
| C8 | ~~Phase-plan files 1–4 cover phases that are all complete (~1,200 lines).~~ | **Closed 2026-11-22:** owner chose archive; moved to `phase_plan/archive/`. |

## F. Found in the P13.19 smoke test (2026-11-15)

| # | Item | Suggested action |
|---|---|---|
| F1 | **No way to un-deprecate a catalog row** in the UI or `lib/catalogs/admin.ts` (deprecate only). The PRD doesn't specify it either. | Add "Restore" next to deprecated rows (shown with "Show deprecated") for all four catalogs. |
| F2 | Add Server with a single GPU configuration still demands "Mark one GPU configuration as default". | Auto-mark the only configuration as default. |
| F3 | User-added servers show the vendor in lowercase ("dell") while seed rows show "Dell": the form stores the enum value, the seed stores the display name. | Normalise on save or map enum → label on display. |
| F4 | Dev build logs "A Node.js module is loaded ('path') which is not supported in the Edge Runtime" for `instrumentation.ts` on every compile. Harmless (the code is guarded by `NEXT_RUNTIME !== "edge"`) but noisy. | Move the Node-only code into `instrumentation-node.ts` imported under the runtime guard, per the Next.js 16 instrumentation docs. |
| F5 | **Autosave runs twice per edit.** `useAutosave()` is called in both `ProjectHydrator` and `SavedIndicator`; each instance subscribes and calls `saveProjectAction`, so every edit sends two identical saves (seen in the P14.2b dev check). Harmless (same payload) but wasteful, and the indicator reflects only its own copy. | Run the save in one place (ProjectHydrator) and publish status through the store; `SavedIndicator` only reads it. |

## D. Product open questions (carried over from PRD §12.1)

1. Should projects be shareable as portable JSON bundles (export/import)?
2. Templates: canned discovery starting points (e.g. "internal chatbot, 500 users")? *Quick Sizing partly covers this.*
3. ~~Network diagram in Build?~~ Closed in PRD v0.6: diagrams via AI-platform variant export.
4. "What-if" compare mode: two builds side by side (cost vs performance)?
5. ~~MoE handling in throughput lookup.~~ Closed in PRD v0.6: performance profiles by model class (§7.9).

## E. Decisions and open questions from the 2026-11-13 review

See [decisions/2026-11-13-proposal-simplify-and-ai-platform-stack.md § Still open](./decisions/2026-11-13-proposal-simplify-and-ai-platform-stack.md#still-open).
