# Open Items

Last reviewed: 2026-12-06. Each item has a suggested action. Items marked **(decide)** need an owner decision first.

## A. Correctness: sizing engine

| # | Item | Evidence | Suggested action |
|---|---|---|---|
| A1 | **KV cache is double-counted when replicas > 1 (confirmed 2026-11-15).** Probe on the end-to-end fixture (Llama-70B FP16, H100, 8k context): 10 users → 12 GPUs; 100 → 48; **1,000 → 2,736 GPUs** (48 GPUs/replica holding 2.7 TB KV for all users × 57 replicas, i.e. ~18 users per replica actually served). `computeMemory` sizes the KV for *all* `concurrentUsers` into one replica. Sharding then picks TP from that total (`minGpus = ceil(vramTotalGb / gpuVram)`). `computeCapacity` then multiplies replicas on top of it. Large-concurrency projects are likely oversized. This also contradicts `docs/sizing-math.md:70`, which uses `max_concurrent_in_flight`, not total users.  | `lib/sizing/memory.ts` (`kvTotal = kvPerRequest * concurrentUsers`), `lib/sizing/sharding.ts:47`, `lib/sizing/capacity.ts` | Size KV per replica from in-flight sequences per replica (max batch), not total users. Add a regression test with a high-concurrency fixture. Propose the matching change to `docs/sizing-math.md` §2/§6 first. |
| A2 | The KV per request uses the full `contextLength` (max), not the average prompt + output tokens. | `lib/sizing/memory.ts` | Use avg in + out for capacity and max for the single-request fit check. |
| A3 | A single global efficiency constant (`DEFAULT_MBU = 0.70`), with no per-engine, per-GPU, or per-precision factors. | `lib/sizing/decode.ts:9` | Needed before "validate my deployment" can be trusted. See proposal Stage 2. |
| A4 | GPU count is only ever an *output*. There is no path to "given N GPUs, what fits / what concurrency?" | `lib/sizing/capacity.ts` | Inverse path. See proposal Stage 1. |
| A5 | ~~5 sizing test files are still `.TODO` (memory, prefill, decode, capacity, llm provider).~~ | | **Closed 2026-12-06 (P14.5):** tests written; snapshot baseline over 4 fixtures in `tests/sizing/__snapshots__/`. |
| A6 | Throughput size buckets use *total* parameters. MoE models with few active parameters (DeepSeek-V3: 671B total, 37B active; 1T-class MoE) land in the `1t` bucket and use the analytical decode estimate, even though their decode cost is closer to a small dense model. The `1t` bucket (added in P14.3b) also has no measured data yet. | `lib/sizing/catalog.ts` `paramsToSizeBucket`; `data/throughput.json` | **(decide)** Bucket MoE by active parameters (or add MoE-specific buckets), and add measured `1t` entries when bench data exists (Phase 19). |
| A7 | **Build page and exports can size the same project differently.** Three copies of Discovery → `SizingInput`: `lib/sizing/input.ts` (Build page, moved there in P14.5) picks the nearest catalog model *of the same architecture* and falls back to size-based layer counts; `lib/export/build-report-extract.ts` and `lib/export/build-bom-export.ts` pick the nearest model of *any* architecture and fall back to 80/8/128. Example: a dense 140B project gets Qwen-2.5-72B (80 layers) on screen but Mixtral-8x22B (56 layers) in the report and BoM, so KV size and GPU count can differ. | the three `toSizingInput` functions | Fix in P14.8: `ReportModel` uses `lib/sizing/input.ts`; delete the two export copies. |
| A8 | **KV formula assumes standard (GQA) attention.** MLA models (DeepSeek-V3, Kimi K2 family) cache one compressed vector per token per layer (512 + 64 values), not K and V per head; the catalog approximates DeepSeek-V3 as 1 × 512 and the formula doubles it, so KV is overestimated ≈ 1.78×. Sliding-window layers (Gemma 2) and hybrid models (Mamba / linear-attention layers) are also overestimated at long context. | `lib/sizing/memory.ts` `kvCachePerRequestGb`; `lib/sizing/decode.ts` analytical path | P14.6b: attention-type fields in the LLM-model catalog and a KV formula per type. |
| A9 | **Model architecture values are typed in or read from prose, and missing models are guessed silently.** Exact values live in each model's Hugging Face `config.json`; Extract from URL asks an LLM to read a model card instead. When a project's model is not in the catalog, the mapper borrows another model's layers / KV heads without telling the user. | `lib/llm/prompts/catalog-extract-llm-model.ts`; `lib/sizing/input.ts` | P14.6c: import from `config.json`; engine note when KV is estimated. |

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
