export interface HardwareProfile {
  totalRamGb: number;
  availableRamGb: number;
  cpuModel: string;
  cpuCores: number;
  gpuName: string;
  vramGb: number;
  tierLabel: string;
}

export type SimulatorPresetId =
  | "my_pc"
  | "8gb_cpu"
  | "16gb_8gb"
  | "32gb_16gb"
  | "128gb_48gb";

export const HARDWARE_SIMULATOR_PRESETS: Record<
  Exclude<SimulatorPresetId, "my_pc">,
  HardwareProfile
> = {
  "8gb_cpu": {
    totalRamGb: 8,
    availableRamGb: 5.5,
    cpuModel: "Simulated 8 GB CPU",
    cpuCores: 8,
    gpuName: "CPU Only",
    vramGb: 0,
    tierLabel: "Tier 1 (8 GB Lightweight)",
  },
  "16gb_8gb": {
    totalRamGb: 16,
    availableRamGb: 11,
    cpuModel: "Simulated 16 GB + 8 GB GPU",
    cpuCores: 12,
    gpuName: "NVIDIA RTX 4060 8GB (Sim)",
    vramGb: 8,
    tierLabel: "Tier 2 (16 GB Mainstream)",
  },
  "32gb_16gb": {
    totalRamGb: 32,
    availableRamGb: 24,
    cpuModel: "Simulated 32 GB + 16 GB GPU",
    cpuCores: 16,
    gpuName: "NVIDIA RTX 4080 16GB (Sim)",
    vramGb: 16,
    tierLabel: "Tier 3 (32 GB Enthusiast)",
  },
  "128gb_48gb": {
    totalRamGb: 128,
    availableRamGb: 110,
    cpuModel: "Simulated 128 GB Workstation",
    cpuCores: 32,
    gpuName: "NVIDIA RTX 6000 Ada 48GB (Sim)",
    vramGb: 48,
    tierLabel: "Tier 5 (128 GB+ Workstation)",
  },
};

export const GGUF_BPP: Record<string, number> = {
  IQ2_XS: 0.3,
  Q2_K: 0.34,
  IQ3_M: 0.46,
  Q4_K_M: 0.58,
  Q5_K_M: 0.7,
  Q6_K: 0.82,
  Q8_0: 1.07,
  FP16: 2.0,
};

export type FitRating = "Perfect" | "Good" | "Marginal" | "Advisory · Cloud";
export type ExecutionMode = "GPU" | "Split" | "CPU" | "Cloud";

export interface ModelMemoryEstimate {
  weightsGiB: number;
  kvCacheGiB: number;
  overheadGiB: number;
  totalGiB: number;
}

export interface ModelFitResult {
  rating: FitRating;
  mode: ExecutionMode;
  utilizationPct: number;
  memory: ModelMemoryEstimate;
  advisory: string;
  allowDownload: boolean;
  suggestCloud: boolean;
  suggestSmallerQuant: boolean;
}

export function assignHardwareTier(totalRamGb: number, vramGb: number): string {
  const effective = Math.max(totalRamGb, vramGb * 2);
  if (effective >= 120) return "Tier 5 (128 GB+ Workstation)";
  if (effective >= 60) return "Tier 4 (64 GB Creator)";
  if (effective >= 30) return "Tier 3 (32 GB Enthusiast)";
  if (effective >= 14) return "Tier 2 (16 GB Mainstream)";
  return "Tier 1 (8 GB Lightweight)";
}

export function normalizeQuantKey(quant?: string): string {
  if (!quant) return "Q4_K_M";
  const upper = quant.toUpperCase().replace(/[^A-Z0-9_]/g, "");
  for (const key of Object.keys(GGUF_BPP)) {
    if (upper.includes(key)) return key;
  }
  return "Q4_K_M";
}

export function estimateModelMemoryGiB(opts: {
  exactBytes?: number;
  paramBillions?: number;
  quant?: string;
  contextLength?: number;
  kvQuant?: "fp16" | "fp8" | "q8_0";
}): ModelMemoryEstimate {
  const overheadGiB = 0.6;
  const ctx = opts.contextLength ?? 4096;
  const kvFactor = opts.kvQuant === "fp8" || opts.kvQuant === "q8_0" ? 0.5 : 1;

  let weightsGiB = 0;
  let estParams = opts.paramBillions ?? 0;

  if (typeof opts.exactBytes === "number" && opts.exactBytes > 0) {
    weightsGiB = opts.exactBytes / 1024 ** 3;
    if (estParams <= 0) {
      const bpp = GGUF_BPP[normalizeQuantKey(opts.quant)] ?? 0.58;
      estParams = weightsGiB / bpp;
    }
  } else {
    const bpp = GGUF_BPP[normalizeQuantKey(opts.quant)] ?? 0.58;
    estParams = Math.max(0.1, estParams || 7);
    weightsGiB = estParams * bpp;
  }

  // GQA KV-cache budget (~0.08 GiB per 8B params at 4k context)
  const kvCacheGiB = Math.max(0.04, 0.08 * (ctx / 4096) * Math.max(1, estParams / 8) * kvFactor);
  const totalGiB = Number((weightsGiB + kvCacheGiB + overheadGiB).toFixed(2));

  return {
    weightsGiB: Number(weightsGiB.toFixed(2)),
    kvCacheGiB: Number(kvCacheGiB.toFixed(2)),
    overheadGiB,
    totalGiB,
  };
}

export function evaluateModelFit(
  opts: {
    exactBytes?: number;
    paramBillions?: number;
    quant?: string;
    contextLength?: number;
    kvQuant?: "fp16" | "fp8" | "q8_0";
    isMoe?: boolean;
  },
  hw: HardwareProfile,
): ModelFitResult {
  const memory = estimateModelMemoryGiB(opts);
  const req = memory.totalGiB;
  const vram = Math.max(0, hw.vramGb);
  const ramPool = Math.max(1, hw.totalRamGb * 0.85);

  let mode: ExecutionMode = "CPU";
  let poolGiB = ramPool;

  if (vram > 0 && req <= vram * 0.98) {
    mode = "GPU";
    poolGiB = vram;
  } else if (vram > 0 && req <= vram + ramPool) {
    mode = "Split";
    poolGiB = vram + ramPool;
  }

  const utilizationPct = Math.round((req / poolGiB) * 100);
  let rating: FitRating;
  let advisory: string;

  if (utilizationPct <= 60) {
    // Full GPU only gets Perfect; CPU/Split/MoE caps at Good
    if (mode === "GPU" && !opts.isMoe) {
      rating = "Perfect";
      advisory = `Fits comfortably in ${vram} GB VRAM (${req} GiB / ${utilizationPct}%).`;
    } else {
      rating = "Good";
      advisory = `Runs smoothly in ${mode} mode (${req} GiB / ${utilizationPct}% of pool).`;
    }
  } else if (utilizationPct <= 85) {
    rating = "Good";
    advisory = `Good fit in ${mode} mode (${req} GiB / ${utilizationPct}%).`;
  } else if (utilizationPct <= 98) {
    rating = "Marginal";
    advisory = `Tight fit (${utilizationPct}%). Enable Q8_0/FP8 KV cache or halve context for stability.`;
  } else {
    rating = "Advisory · Cloud";
    mode = "Cloud";
    advisory = `Needs ${req} GiB (>98% of local pool). Download still allowed, or try smaller quant / HF Cloud.`;
  }

  return {
    rating,
    mode,
    utilizationPct,
    memory,
    advisory,
    allowDownload: true,
    suggestCloud: rating === "Advisory · Cloud",
    suggestSmallerQuant: rating === "Marginal" || rating === "Advisory · Cloud",
  };
}
