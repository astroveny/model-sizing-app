/**
 * P14.5 — prefill (TTFT) calculator. Ref: [1] 2 FLOPs/param/token, [5] MFU.
 * flops = 2 × params × input tokens; TTFT = flops / (peak × MFU × TP).
 */

import { describe, it, expect } from "vitest";
import { computePrefill } from "@/lib/sizing/prefill";
import { input, gpu, sharding } from "../helpers/sizing-input";

describe("computePrefill", () => {
  it("dense FP16: 2 × 70B × 512 tokens at MFU 0.40, TP 4", () => {
    const p = computePrefill(input(), sharding(4));
    expect(p.prefillFlops).toBeCloseTo(7.168e13, -6);
    expect(p.mfu).toBe(0.4);
    // 7.168e13 / (989 × 0.40 × 4 × 1e12) s
    expect(p.ttftMs).toBeCloseTo(45.2983, 3);
  });

  it("TTFT halves when TP doubles", () => {
    const tp4 = computePrefill(input(), sharding(4)).ttftMs;
    const tp8 = computePrefill(input(), sharding(8)).ttftMs;
    expect(tp8).toBeCloseTo(tp4 / 2, 8);
  });

  it("FlashAttention adds +0.05 MFU on GPUs that list flash-attention-3", () => {
    const p = computePrefill(input({ flashAttention: true }), sharding(4));
    expect(p.mfu).toBeCloseTo(0.45, 10);
    expect(p.ttftMs).toBeCloseTo(40.2651, 3);
  });

  it("no FlashAttention boost on GPUs without flash-attention-3 (L40S)", () => {
    const p = computePrefill(input({ flashAttention: true, gpu: gpu("l40s") }), sharding(4));
    expect(p.mfu).toBe(0.4);
  });

  it("FP8 uses fp8_tflops × 0.90 kernel factor", () => {
    const p = computePrefill(input({ quantization: "fp8" }), sharding(4));
    // 7.168e13 / (1979 × 0.90 × 0.40 × 4 × 1e12) s
    expect(p.ttftMs).toBeCloseTo(25.153, 2);
  });

  it("FP8 on a GPU without fp8_tflops falls back to FP16 peak", () => {
    const a100 = gpu("a100-80gb");
    const fp8 = computePrefill(input({ quantization: "fp8", gpu: a100 }), sharding(4));
    const fp16 = computePrefill(input({ gpu: a100 }), sharding(4));
    expect(fp8.ttftMs).toBeCloseTo(fp16.ttftMs, 10);
  });

  it("MoE uses active parameters for compute", () => {
    const p = computePrefill(
      input({ architecture: "moe", paramsB: 141, activeParamsB: 39 }),
      sharding(4)
    );
    expect(p.prefillFlops).toBeCloseTo(2 * 39e9 * 512, -6);
  });

  it("confidence is high when the GPU has fp8_tflops, else medium", () => {
    expect(computePrefill(input(), sharding(4)).confidence).toBe("high");
    expect(computePrefill(input({ gpu: gpu("a100-80gb") }), sharding(4)).confidence).toBe("medium");
  });
});
