import assert from "node:assert/strict";
import test from "node:test";
import {
  assignHardwareTier,
  estimateModelMemoryGiB,
  evaluateModelFit,
  HARDWARE_SIMULATOR_PRESETS,
} from "./hardwareFit.ts";

test("Hardware tier assignment covers 8 GB to 128 GB+", () => {
  assert.equal(assignHardwareTier(8, 0), "Tier 1 (8 GB Lightweight)");
  assert.equal(assignHardwareTier(16, 8), "Tier 2 (16 GB Mainstream)");
  assert.equal(assignHardwareTier(32, 16), "Tier 3 (32 GB Enthusiast)");
  assert.equal(assignHardwareTier(64, 24), "Tier 4 (64 GB Creator)");
  assert.equal(assignHardwareTier(128, 48), "Tier 5 (128 GB+ Workstation)");
});

test("Qwen2.5-3B Q4_K_M scores Good on 8 GB CPU (~2.42 GiB)", () => {
  const est = estimateModelMemoryGiB({ paramBillions: 3, quant: "Q4_K_M" });
  assert.ok(est.totalGiB >= 2.2 && est.totalGiB <= 2.7, `Got ${est.totalGiB}`);

  const fit = evaluateModelFit(
    { paramBillions: 3, quant: "Q4_K_M" },
    HARDWARE_SIMULATOR_PRESETS["8gb_cpu"],
  );
  assert.equal(fit.rating, "Good");
  assert.equal(fit.mode, "CPU");
  assert.equal(fit.allowDownload, true);
});

test("Qwen3-8B Q4_K_M scores Perfect on 12 GB VRAM (~5.42 GiB)", () => {
  const hw12 = {
    totalRamGb: 32,
    availableRamGb: 24,
    cpuModel: "Test CPU",
    cpuCores: 12,
    gpuName: "RTX 3060 12GB",
    vramGb: 12,
    tierLabel: "Tier 3 (32 GB Enthusiast)",
  };
  const fit = evaluateModelFit({ paramBillions: 8, quant: "Q4_K_M" }, hw12);
  assert.ok(fit.memory.totalGiB >= 5.1 && fit.memory.totalGiB <= 5.7, `Got ${fit.memory.totalGiB}`);
  assert.equal(fit.rating, "Perfect");
  assert.equal(fit.mode, "GPU");
});

test("Llama-3.3-70B Q4_K_M returns non-blocking Advisory · Cloud on 8 GB RAM and fits 128 GB / 48 GB VRAM", () => {
  const smallFit = evaluateModelFit(
    { paramBillions: 70, quant: "Q4_K_M" },
    HARDWARE_SIMULATOR_PRESETS["8gb_cpu"],
  );
  assert.ok(smallFit.memory.totalGiB > 40, `Got ${smallFit.memory.totalGiB}`);
  assert.equal(smallFit.rating, "Advisory · Cloud");
  assert.equal(smallFit.allowDownload, true);
  assert.equal(smallFit.suggestCloud, true);

  const bigFit = evaluateModelFit(
    { paramBillions: 70, quant: "Q4_K_M" },
    HARDWARE_SIMULATOR_PRESETS["128gb_48gb"],
  );
  assert.equal(bigFit.mode, "GPU");
  assert.equal(bigFit.rating, "Marginal");
  assert.equal(bigFit.allowDownload, true);
});
