# Inference serving: batches, replicas, and who runs them

**Written:** 2026-12-12 (from the P14.6 discussion). **Related:** [`docs/sizing-math.md`](../../docs/sizing-math.md) §2.3, §4.4, §6.2, §8.1; [P14.6 proposal](../decisions/2026-12-06-proposal-p14.6-kv-per-replica.md); PRD §7.1.

This note explains what the sizing tool means by *sequence*, *batch* and *replica*, and which software creates and runs replicas in a real deployment. The sizing math is in `docs/sizing-math.md`. This note covers the operational picture behind it.

---

## 1. Sequences, batches and replicas

- **Replica:** one full copy of the model running on its own group of GPUs. For Llama-70B FP16 on H100 that is 4 GPUs with tensor parallelism (TP 4). To serve more users you add replicas.
- **Sequence:** one request being generated: one user's prompt plus the answer so far.
- **Batch:** the inference engine (vLLM, TensorRT-LLM, …) does not serve users one at a time. At each step it produces the next token for every active sequence together (continuous batching). That is how one replica serves many users at once.
- **KV cache:** each active sequence keeps its attention state (keys and values for every token so far) in GPU memory. More sequences in the batch means more VRAM.

### Batch cap

The **batch cap** is how many sequences the sizing engine assumes one replica holds at once: `MAX_BATCH_PER_REPLICA = 32` in `lib/sizing/memory.ts`. Users beyond 32 go to more replicas.

| Llama-70B FP16, 1,000 users, H100 | Before P14.6 (bug) | With the cap of 32 |
|---|---|---|
| KV per replica | all 1,000 users at max context = 2,684 GB | 32 sequences at avg context ≈ 8 GB |
| GPUs per replica | 48 (TP 8 × PP 6) | 4 (TP 4) |
| Replicas | 60 | 64 |
| Total GPUs | **2,880** | **256** |

Before P14.6 the engine put the KV of *all* users into *every* replica and then multiplied replicas on top, so the memory was counted many times.

**Why 32:**
- It matches the largest batch in `data/throughput.json`, so memory and decode use the same assumption.
- It is cautious. Real engines often run larger batches (vLLM's default `max_num_seqs` is 256). A larger batch means fewer replicas but more KV per replica and slower tokens for each user. With 32 the estimate may be a little high on GPUs, but it will not come out short.
- A per-project setting fits better with the inverse path (PRD v0.6 §7.8) than here.

**Concurrency floor:** if a replica holds 32 sequences, 1,000 users need at least `ceil(1000 / 32) = 32` replicas before burst. On throughput alone the engine would pick 30, which would put about 33 users on each replica while KV is sized for 32. The floor keeps memory and replica count consistent.

---

## 2. Who creates the replicas

The inference engine runs **one replica**. Starting several replicas and sending users to them is the job of the layers above it.

| Layer | What it does | Examples |
|---|---|---|
| **Inference engine** | Loads one copy of the model across its GPUs (TP/PP) and batches the sequences inside that copy | vLLM, TensorRT-LLM, SGLang, TGI |
| **Orchestrator / serving platform** | Starts N copies of the engine, restarts failed ones, scales up and down with load | Kubernetes Deployment, KServe, llm-d, Ray Serve, NVIDIA Dynamo |
| **Router / load balancer** | Sends each request to a replica that has room | Kubernetes Service, Gateway API Inference Extension (used by llm-d), KServe ingress, an AI gateway such as Kong |

So the batch of 32 happens **inside** vLLM, which handles it automatically. The 64 replicas are **64 vLLM processes** that something else has to start and route to.

---

## 3. How it works in practice

1. **Fixed replica count (plain Kubernetes).** A Deployment with `replicas: 64`; each pod runs vLLM with `--tensor-parallel-size 4` on 4 GPUs. A Service spreads requests across pods (round-robin). This is simple, but you pay for peak capacity all the time, and round-robin does not know which replica is busy.
2. **KServe.** You declare an `InferenceService` and KServe creates the pods (vLLM runtime). It autoscales on concurrency or request rate (Knative, HPA or KEDA) between a minimum and a maximum, and can scale to zero.
3. **llm-d.** Kubernetes-native, built around vLLM. Its main gain is **smarter routing**: the gateway picks a replica by queue depth and KV-cache hits, so prompts that share a prefix land on the same replica. It can also split prefill and decode onto separate GPU pools, and autoscale on load.
4. **Others.** Ray Serve (Python-level replicas and autoscaling) and NVIDIA Dynamo (disaggregated serving with KV-aware routing) fill the same role.

On bare metal without Kubernetes you would start N vLLM processes yourself (systemd or Docker) and put nginx or HAProxy in front. That works, but there is no autoscaling and no load-aware routing.

---

## 4. What this means for the sizing tool

- **The replica count is the peak.** It includes the burst multiplier (e.g. 2×). With KServe or llm-d autoscaling, that number becomes the **maximum**, and the **minimum** could be the replicas without burst (32 in the example above). Possible later improvement: show min and max replicas instead of one number.
- **Smarter routing raises useful load per replica.** Prefix-cache reuse, as in llm-d, lets a replica do more work. The tool does not model this yet; it belongs with measured calibration (Phase 19).
- **Choosing the platform is the Model Platform layer.** KServe, llm-d or Ray is a Model Platform choice in the four-layer stack. Phase 18 (infra and model platform validation) is where the tool would check that one is chosen, and raise a finding such as "64 replicas but no autoscaler or router".
- **The sizing math does not depend on the platform.** Memory per replica and the replica count are the same whichever platform runs them.
