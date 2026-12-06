# Adding a GPU to the Catalog

The GPU catalog lives in the SQLite database. There are two ways to add a GPU:

- **Settings → Catalogs → GPUs** in the app. The GPU is available at once and is marked `user`.
- **`data/seed/gpus.seed.json`** for GPUs that should ship as defaults. On start-up the seed loader inserts any entry whose `id` is not in the database yet. It never changes rows that already exist (use **Reset to seed** on the Catalogs page for that). In Docker the seed files are copied into the image, so rebuild it (`docker compose up --build`).

Either way it is a data-only change: no code changes needed, and the sizing engine picks up the new GPU automatically.

---

## 1. Schema

Every GPU entry is a JSON object with this shape:

```json
{
  "id": "h200-sxm",
  "vendor": "nvidia",
  "family": "hopper",
  "model": "H200 SXM",
  "vram_gb": 141,
  "memory_type": "HBM3e",
  "memory_bandwidth_gbps": 4800,
  "fp16_tflops": 989,
  "bf16_tflops": 989,
  "fp8_tflops": 1979,
  "int8_tops": 1979,
  "int4_tops": 3958,
  "tdp_watts": 700,
  "interconnect": {
    "intra_node": "nvlink-4",
    "intra_node_bandwidth_gbps": 900,
    "form_factor": "sxm5"
  },
  "supported_features": [
    "flash-attention-3",
    "transformer-engine",
    "fp8-native",
    "mig"
  ],
  "list_price_usd": 32000,
  "availability": "available",
  "notes": "HBM3e variant of H100; ~1.43x decode throughput vs H100 due to higher bandwidth.",
  "sources": [
    "https://www.nvidia.com/en-us/data-center/h200/"
  ]
}
```

### Field reference

| Field | Type | Required | Notes |
|---|---|---|---|
| `id` | string | ✓ | Kebab-case unique id. Used as key in throughput tables and build state. |
| `vendor` | `"nvidia" \| "amd" \| "intel" \| "google" \| "aws"` | ✓ | Normalized vendor. |
| `family` | string | ✓ | Architecture family (`hopper`, `blackwell`, `ampere`, `ada`, `mi300`, `mi325`). |
| `model` | string | ✓ | Display name. |
| `vram_gb` | number | ✓ | Per-GPU VRAM in GB. |
| `memory_type` | string | | `HBM2e`, `HBM3`, `HBM3e`, `GDDR6`. |
| `memory_bandwidth_gbps` | number | ✓ | Peak HBM bandwidth in GB/s. **Critical for decode sizing.** |
| `fp16_tflops` | number | ✓ | Peak TFLOPS at FP16 (dense). **Critical for prefill sizing.** |
| `bf16_tflops` | number | | Peak TFLOPS at BF16 (usually = FP16 for NVIDIA). |
| `fp8_tflops` | number | | Peak TFLOPS at FP8. Required if you want FP8 sizing. |
| `int8_tops` | number | | Peak TOPS at INT8. |
| `int4_tops` | number | | Peak TOPS at INT4. |
| `tdp_watts` | number | ✓ | Thermal design power. Used for power budget math. |
| `interconnect` | object | ✓ | See below. |
| `supported_features` | string[] | | Flags used by the engine for optimizations (see below). |
| `list_price_usd` | number | | Best public list price, or MSRP estimate. Used for capex. |
| `availability` | `"available" \| "limited" \| "announced"` | | Flags for engine notes. |
| `notes` | string | | Human-readable context. |
| `sources` | string[] | | URLs for verification. |

### Interconnect object

```json
{
  "intra_node": "nvlink-4",
  "intra_node_bandwidth_gbps": 900,
  "form_factor": "sxm5"
}
```

- `intra_node`: one of `"nvlink-4"`, `"nvlink-5"`, `"infinity-fabric"`, `"nvlink-c2c"`, `"pcie-5"`, `"pcie-4"`, `"none"`.
- `intra_node_bandwidth_gbps`: peak per-link (or aggregate, documented in notes).
- `form_factor`: `"sxm5"`, `"sxm4"`, `"oam"`, `"pcie"`, `"mezz"`.

The sharding decision logic (see `docs/sizing-math.md` §5.5) uses `intra_node` to decide if TP is viable — PCIe-only GPUs get TP penalty or flagged as "not recommended for TP>2".

### Supported features

Only one flag changes the sizing today:

- `"flash-attention-3"` — prefill MFU +0.05 when flash attention is enabled (`lib/sizing/prefill.ts`)

The others are stored and shown, but the engine does not read them yet:

- `"fp8-native"` — native FP8 support (FP8 sizing uses `fp8_tflops`)
- `"transformer-engine"` — NVIDIA Transformer Engine support
- `"mig"` — Multi-Instance GPU partitioning (GPUaaS multi-tenant scenarios)
- `"sr-iov"` — AMD partitioning analog
- `"sparsity-2-4"` — 2:4 structured sparsity

Unknown flags are ignored. To make a flag change the sizing, read it in the relevant `lib/sizing/*.ts` calculator.

---

## 2. Step-by-step: add a new GPU

### Step 1 — gather the specs

You need, at minimum:
- VRAM (GB)
- HBM bandwidth (GB/s)
- FP16 TFLOPS (dense, not sparse-marketing)
- TDP (W)
- Intra-node interconnect type and bandwidth

From the vendor's official datasheet. **Never from reseller sites** — they publish sparse numbers and mislabeled units.

### Step 2 — add the entry

**Option A — in the app.** Open **Settings → Catalogs → GPUs** and click Add. The form has every field in the schema above.

**Option B — as a shipped default.** Append a new object to the `gpus` array in `data/seed/gpus.seed.json`. Keep the schema above. Restart the app (or rebuild the Docker image) to load it.

```json
{
  "gpus": [
    { "id": "h100-sxm", ... },
    { "id": "h200-sxm", ... },
    { "id": "YOUR_NEW_GPU", ... }   ← here
  ]
}
```

### Step 3 — add throughput data

Edit `data/throughput.json` to add at least one realistic tokens/sec entry for the new GPU. The engine uses it for decode throughput; without it, decode falls back to an analytical estimate.

Entries are keyed by GPU id, then by **model size bucket** (not model name), then quantization, then batch size. Values are per-replica output tokens/sec.

```json
{
  "h200-sxm": {
    "70b": {
      "fp16": { "batch_1": 42, "batch_8": 210, "batch_32": 580 },
      "fp8":  { "batch_1": 78, "batch_8": 380, "batch_32": 1050 }
    },
    "1t": { ... }
  }
}
```

Size buckets (`paramsToSizeBucket` in `lib/sizing/catalog.ts`), by total parameter count:

| Bucket | Parameters |
|---|---|
| `7b` | ≤ 10B |
| `13b` | 10B – 16B |
| `34b` | 16B – 45B |
| `70b` | 45B – 100B |
| `140b` | 100B – 200B |
| `405b` | 200B – 500B |
| `1t` | above 500B, including 1T-class models up to 1.2T and beyond |

No GPU has `1t` data yet, so models above 500B (for example DeepSeek-V3 at 671B) always use the analytical estimate. Add `1t` entries only from measurements of models in that range; do not copy 405B numbers.

**Where to get these numbers:**
- MLPerf Inference results (authoritative for reviewed submissions)
- Vendor benchmarks (NVIDIA, AMD publish inference benchmarks)
- vLLM benchmark repo
- Your own measurements if you have access

If you only have partial data, leave others as `null` — the engine will fall back to analytical estimates and flag the estimate as lower-confidence in build notes.

### Step 4 — update server catalog (if needed)

If this GPU goes into a new server platform, add the server in **Settings → Catalogs → Servers**, or add it to `data/seed/servers.seed.json`. Each server lists its GPU configurations in `gpu_configs` (`gpu_id`, `gpu_count`, `interconnect`, `list_price_usd`); the config marked `is_default` supplies the server's list price.

### Step 5 — add to supported GPU dropdowns

The Discovery → Hardware form reads the GPU catalog from the database, so no UI code change is needed. Your new GPU appears in the `preferredGpu` dropdown.

### Step 6 — test

Run the sizing unit tests:
```bash
npm test -- sizing
```

Add a test fixture in `tests/fixtures/sample-projects.json` using your new GPU to confirm end-to-end sizing still makes sense.

---

## 3. Example additions

### Example 1 — B200 (Blackwell)

```json
{
  "id": "b200-sxm",
  "vendor": "nvidia",
  "family": "blackwell",
  "model": "B200",
  "vram_gb": 192,
  "memory_type": "HBM3e",
  "memory_bandwidth_gbps": 8000,
  "fp16_tflops": 2250,
  "bf16_tflops": 2250,
  "fp8_tflops": 4500,
  "int4_tops": 9000,
  "tdp_watts": 1000,
  "interconnect": {
    "intra_node": "nvlink-5",
    "intra_node_bandwidth_gbps": 1800,
    "form_factor": "sxm6"
  },
  "supported_features": ["flash-attention-3", "fp8-native", "transformer-engine", "mig"],
  "list_price_usd": 45000,
  "notes": "Blackwell generation; 2.4x decode throughput vs H100.",
  "sources": ["https://www.nvidia.com/en-us/data-center/dgx-b200/"]
}
```

### Example 2 — MI325X (AMD)

```json
{
  "id": "mi325x",
  "vendor": "amd",
  "family": "mi325",
  "model": "Instinct MI325X",
  "vram_gb": 256,
  "memory_type": "HBM3e",
  "memory_bandwidth_gbps": 6000,
  "fp16_tflops": 1307,
  "bf16_tflops": 1307,
  "fp8_tflops": 2614,
  "int4_tops": 5230,
  "tdp_watts": 1000,
  "interconnect": {
    "intra_node": "infinity-fabric",
    "intra_node_bandwidth_gbps": 896,
    "form_factor": "oam"
  },
  "supported_features": ["flash-attention-3", "fp8-native", "sr-iov"],
  "list_price_usd": 20000,
  "notes": "256GB HBM3e — best-in-class VRAM capacity; often fits 70B FP16 on 1 GPU.",
  "sources": ["https://www.amd.com/en/products/accelerators/instinct/mi300/mi325x.html"]
}
```

---

## 4. Common pitfalls

**Using sparse TFLOPS numbers.** NVIDIA marketing often quotes 2× the dense FLOPS assuming 2:4 sparsity. For inference sizing, **use dense numbers** unless you've explicitly enabled sparsity in the model. If you must use a sparse number, document it clearly in `notes`.

**Confusing TFLOPS and TOPS.** Both are 10¹² ops/sec but TFLOPS is usually for FP operations, TOPS for integer. Don't mix them in the same field.

**Wrong memory bandwidth units.** Datasheets vary: `GB/s`, `TB/s`, `GT/s`. The schema expects GB/s. H100 SXM is 3350 GB/s, not 3.35.

**Forgetting the throughput table.** Without a `data/throughput.json` entry, the engine falls back to analytical estimation, which is less accurate. At minimum, add one or two model-size entries.

**Price inflation.** `list_price_usd` should be best-available public pricing. Real customer pricing is almost always lower — capture that in project-level overrides, not the catalog.

---

## 5. Proposing changes

Since this is an internal tool, submit catalog additions as a PR with:
1. The new entry in `data/seed/gpus.seed.json`
2. At least one throughput data point (with source)
3. Updated `tests/fixtures/sample-projects.json` if it enables a new sizing scenario
4. Sources linked in the entry's `sources` array

Catalog correctness matters — one wrong bandwidth number affects every sizing using that GPU.
