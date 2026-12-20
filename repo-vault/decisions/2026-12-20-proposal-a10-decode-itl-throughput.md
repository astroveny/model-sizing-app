# Proposal: fix decode ITL and throughput per replica (P14.6d, open item A10)

**Status:** **approved 2026-12-20** (all three decisions as recommended; 2 = option b2) and applied in P14.6d to `docs/sizing-math.md`, the PRD (v0.6.2: §7.1.3, §7.7 note) and the engine.
**Refs:** open-items A10; `docs/sizing-math.md` §4.2, §4.4, §5.4; builds on P14.6 and P14.6b.

## Problem

ITL is the time between two tokens of *one* user. Throughput per replica is tokens per second over *all* users in the batch. The link is `throughput = batch / ITL`. The engine leaves out the batch.

1. **Lookup path** (GPU and model size found in `data/throughput.json`): `itlMs = 1000 / tps` uses the whole replica's tok/s as if it were one user's. Llama-70B FP16 on H100 at batch 32 shows 1.2 ms; it should be 32 / 860 = 37.2 ms. Throughput and GPU counts are not affected.
2. **Analytical path** (no table entry: every model above 500B, some GPUs): bytes are divided by TP and bandwidth is also multiplied by TP, so ITL is TP× too low. Throughput is then `1000 / ITL` with no batch. The two errors partly cancel.

## Finding: the fix written in A10 is too optimistic

A10 suggested bytes per GPU ÷ per-GPU bandwidth, then throughput = batch / ITL. Checked against all 75 table rows, that gives 2.4× the table's throughput at batch 32, and 4.9× at TP 8, the setup DeepSeek-V3 and the 1.2T fixture use. It assumes a batch of 32 is almost free; in the table, going from batch 1 to 32 gives about 12.8× the throughput, not 32×.

Ratio of formula to table throughput (geometric mean; 1.00 is a perfect match):

| Option | Batch 1 | Batch 8 | Batch 32 | Batch 32, TP ≥ 4 | Batch 32, TP 8 |
|---|---|---|---|---|---|
| a. A10 as written | 1.17 | 1.85 | 2.39 | 3.30 | 4.86 |
| a2. a + TP/PP overhead (§5.4) | 1.11 | 1.75 | 2.27 | 2.65 | 3.66 |
| b. Batch-1 ITL × batch^0.26 | 1.17 | 1.14 | 1.20 | 1.38 | 2.01 |
| **b2. b + TP/PP overhead (recommended)** | 1.11 | 1.08 | 1.14 | 1.11 | 1.51 |
| c. a × one global factor (2.39) | 0.49 | 0.77 | 1.00 | 1.38 | 2.03 |
| d. b2 with batch × KV and only the MoE experts a batch touches | 1.11 | 1.02 | 0.92 | 1.08 | 1.49 |

Individual rows still scatter by about ×/÷ 1.75 around these means, so the analytical path stays confidence "low".

## Proposed formulas

```
Lookup:      ITL = table_batch / tps_table           # table_batch = the 1, 8 or 32 row used
             throughput_replica = tps_table          # unchanged

Analytical:  itl_1 = bytes_per_gpu / (gpu_bw × mbu) / (tp_overhead × pp_overhead)
             ITL   = itl_1 × batch^0.26
             throughput_replica = batch / ITL
```

`bytes_per_gpu` is today's value: weights / TP plus one sequence's KV (an MLA latent is not divided by TP). `batch` is `batch_per_replica` (§2.3).

## Expected effect

Target end-to-end is 10 s for every fixture.

| Fixture | ITL | tok/s per replica | Replicas | GPUs | End-to-end |
|---|---|---|---|---|---|
| Llama-70B × 50 users | 1.2 → 37.2 ms | 860 (same) | 4 (same) | 16 (same) | 0.3 → 9.6 s |
| Llama-70B × 1,000 users | 1.2 → 37.2 ms | 860 (same) | 64 (same) | 256 (same) | 0.3 → 9.6 s |
| DeepSeek-V3 × 200 users | 3.1 → 80.9 ms | 320 → 395 | 32 → 26 | 256 → 208 | 0.8 → **20.7 s, over target** |
| 1.2T MoE × 100 users | 3.3 → 86.8 ms | 299 → 369 | 18 → 14 | 144 → 112 | 0.9 → **22.2 s, over target** |

MoE fixtures under the other options:

| Option | DeepSeek-V3 GPUs | DeepSeek-V3 end-to-end | 1.2T GPUs | 1.2T end-to-end |
|---|---|---|---|---|
| a | 112 | 6.5 s | 64 | 6.9 s |
| a2 | 112 | 8.6 s | 64 | 9.1 s |
| b | 160 | 15.7 s | 96 | 16.9 s |
| **b2** | 208 | 20.7 s | 112 | 22.2 s |
| c | 160 | 15.5 s | 96 | 16.5 s |
| d | 192 | 17.7 s | 96 | 16.7 s |

Side effects:

- The existing "exceeds target" warning will appear on both MoE fixtures. Today's low ITL hides it.
- The speculative-decoding recommendation (`notes.ts`, ITL > 20 ms) will appear on all four fixtures.
- Latency rises on the Build page, in all exports and in the context sent to the LLM prompts.

## Limits of the evidence

- The table's batch scaling is very uniform: 12.0–14.0× over 75 rows from different GPUs and models. That suggests the rows were derived from a rule, not each measured. The file names only general sources. The 0.26 exponent inherits this.
- The table holds only model-size buckets up to 405B, with no row for a large MoE. Using the curve for DeepSeek-V3 is an extrapolation.
- The comparison used typical layer and head counts for each size bucket, with 512 input and 256 output tokens.
- Phase 19 measurements (bench-LLM) should replace both the table and the exponent.

## Owner decisions needed

1. **Lookup ITL = table batch / tps (recommended).** Latency is corrected; GPU counts do not move.
2. **Analytical formula: b2 (recommended).** Closest to the table at TP ≥ 4 without assuming anything about MoE experts. Option d fits about as well, but its MoE part cannot be checked against this table, and it gives fewer GPUs.
3. **Targets that are missed: warn only in this step (recommended).** Capacity always fills replicas to batch 32, even when a smaller batch would meet the latency target. Under b2 the MoE fixtures meet 10 s only at batch 1, so sizing for latency would mean one replica per user. That is a separate design choice, recorded as open item A11. Until it is settled, the MoE GPU counts above meet the throughput target but not the latency target.

## After approval

Update `docs/sizing-math.md` §4.2, §4.4 and §9, then `decode.ts`; add tests (lookup ITL at batch 1 / 8 / 32, TP divided once, `throughput × ITL = batch`); review the snapshot diff against the table above; record it in the CHANGELOG and close A10.
