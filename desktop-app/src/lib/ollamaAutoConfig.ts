import type {
  CustomProviderProfile,
  CustomProvidersStore,
} from "./customProviders.ts";
import {
  deleteProviderCascade,
  type AetherCustomRegistry,
  type FallbackChainEntry,
} from "./customRegistry.ts";

export interface OllamaRawModel {
  name: string;
  model?: string;
  modified_at?: string;
  size?: number;
  digest?: string;
  details?: {
    parent_model?: string;
    format?: string;
    family?: string;
    families?: string[] | null;
    parameter_size?: string;
    quantization_level?: string;
  };
}

export interface OllamaDiscoveredModel {
  name: string;
  sizeBytes: number;
  sizeGb: number;
  parameterSize: string;
  parameterBillions: number;
  quantizationLevel: string;
  family: string;
  families: string[];
  modifiedAt: string;
  categories: string[];
  primaryRole: "assistant" | "cleanup" | "vision" | "tabular_robotics";
  roleLabel: string;
  fits8GbRam: boolean;
}

export interface OllamaDiscoveryResult {
  installed: boolean;
  running: boolean;
  baseUrl: string;
  models: OllamaDiscoveredModel[];
  error?: string;
}

export interface OllamaAutoSyncOptions {
  forceOfflineMode?: boolean;
  totalRamGb?: number;
  hasGroqKey?: boolean;
  hasCustomAssistant?: boolean;
  hasCustomCleanup?: boolean;
}

export interface OllamaAutoSyncResult {
  providers: CustomProvidersStore;
  registry: AetherCustomRegistry;
  registryModels: Array<Record<string, unknown>>;
  addedCount: number;
  updatedCount: number;
  removedCount: number;
  activatedCategories: string[];
  fallbackCategories: string[];
}

export function parseParameterBillions(paramSize?: string): number {
  const raw = (paramSize || "").trim().toUpperCase();
  if (!raw) return 0;
  const match = raw.match(/(\d+(?:\.\d+)?)\s*([BMK])/);
  if (!match) return 0;
  const num = Number(match[1]);
  if (!Number.isFinite(num)) return 0;
  const unit = match[2];
  if (unit === "B") return num;
  if (unit === "M") return num / 1000;
  if (unit === "K") return num / 1_000_000;
  return 0;
}

export function ollamaProfileId(modelName: string): string {
  const slug = modelName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
  return `ollama_auto_${slug || "model"}`;
}

export function classifyOllamaModel(
  raw: OllamaRawModel,
  _totalRamGb = 16,
): OllamaDiscoveredModel {
  const name = (raw.name || raw.model || "").trim();
  const sizeBytes = typeof raw.size === "number" && raw.size > 0 ? raw.size : 0;
  const sizeGb = Number((sizeBytes / 1024 ** 3).toFixed(2));
  const parameterSize = (raw.details?.parameter_size || "").trim();
  const parameterBillions = parseParameterBillions(parameterSize);
  const quantizationLevel = (raw.details?.quantization_level || "").trim();
  const family = (raw.details?.family || "").trim();
  const families = Array.isArray(raw.details?.families)
    ? raw.details!.families.filter((f): f is string => typeof f === "string")
    : [];
  const modifiedAt = raw.modified_at || "";

  const lower = name.toLowerCase();
  const famLower = [family, ...families].join(" ").toLowerCase();

  const isVision =
    /(vision|llava|moondream|minicpm-v|bakllava|gemma3|llama3\.2-vision|qwen.*vl|pixtral|internvl|\bvl\b)/i.test(
      lower,
    ) || /\b(clip|mllama)\b/i.test(famLower);

  const isEmbedding =
    /(embed|bge-|minilm|snowflake-arctic-embed|mxbai-embed|all-minilm)/i.test(
      lower,
    );

  let categories: string[];
  let primaryRole: OllamaDiscoveredModel["primaryRole"];
  let roleLabel: string;

  if (isEmbedding) {
    categories = ["tabular_robotics"];
    primaryRole = "tabular_robotics";
    roleLabel = "Embeddings";
  } else if (isVision) {
    categories = ["assistant", "vision"];
    primaryRole = "vision";
    roleLabel = "Vision";
  } else {
    categories = ["assistant", "cleanup"];
    const isSmall =
      (parameterBillions > 0 && parameterBillions <= 4) ||
      (parameterBillions === 0 && sizeBytes > 0 && sizeBytes <= 3.2 * 1024 ** 3);
    primaryRole = isSmall ? "cleanup" : "assistant";
    roleLabel = isSmall ? "Cleanup / Fast" : "Assistant";
  }

  const fits8GbRam =
    (sizeBytes > 0 && sizeBytes <= 5.5 * 1024 ** 3) ||
    (parameterBillions > 0 && parameterBillions <= 8);

  return {
    name,
    sizeBytes,
    sizeGb,
    parameterSize,
    parameterBillions,
    quantizationLevel,
    family,
    families,
    modifiedAt,
    categories,
    primaryRole,
    roleLabel,
    fits8GbRam,
  };
}

export function pickBestOllamaModelForCategory(
  models: OllamaDiscoveredModel[],
  category: string,
  totalRamGb = 16,
): OllamaDiscoveredModel | null {
  const candidates = models.filter((m) => m.categories.includes(category));
  if (candidates.length === 0) return null;

  if (category === "cleanup") {
    // Prefer smallest/fastest model for cleanup
    return [...candidates].sort((a, b) => {
      const pa = a.parameterBillions || a.sizeGb || 999;
      const pb = b.parameterBillions || b.sizeGb || 999;
      return pa - pb;
    })[0];
  }

  if (category === "tabular_robotics") {
    return candidates[0];
  }

  // For assistant or vision: prefer largest model that comfortably fits RAM
  const maxSafeGb = Math.max(4, totalRamGb * 0.72);
  const fitting = candidates.filter(
    (m) => m.sizeGb === 0 || m.sizeGb <= maxSafeGb,
  );
  const pool = fitting.length > 0 ? fitting : candidates;
  return [...pool].sort((a, b) => {
    const pa = a.parameterBillions || a.sizeGb || 0;
    const pb = b.parameterBillions || b.sizeGb || 0;
    return pb - pa;
  })[0];
}

export function syncOllamaModelsWithStores(params: {
  models: OllamaDiscoveredModel[];
  providers: CustomProvidersStore;
  registry: AetherCustomRegistry;
  registryModels: Array<Record<string, unknown>>;
  ollamaBaseUrl?: string;
  options?: OllamaAutoSyncOptions;
}): OllamaAutoSyncResult {
  const ollamaBase = (params.ollamaBaseUrl || "http://127.0.0.1:11434")
    .trim()
    .replace(/\/+$/, "");
  const v1Base = `${ollamaBase}/v1`;
  const opts = params.options ?? {};

  let nextProviders: CustomProvidersStore = {
    profiles: [...params.providers.profiles],
    activeByCategory: { ...params.providers.activeByCategory },
  };
  let nextRegistry: AetherCustomRegistry = {
    ...params.registry,
    fallbackChains: { ...params.registry.fallbackChains },
  };
  let nextRegistryModels = [...params.registryModels];

  let addedCount = 0;
  let updatedCount = 0;
  let removedCount = 0;
  const activatedCategories: string[] = [];
  const fallbackCategories: string[] = [];

  const discoveredIds = new Set(params.models.map((m) => ollamaProfileId(m.name)));

  // 1. Prune stale ollama_auto profiles removed via `ollama rm`
  const staleProfiles = nextProviders.profiles.filter(
    (p) => p.source === "ollama_auto" && !discoveredIds.has(p.id),
  );
  for (const stale of staleProfiles) {
    const cascaded = deleteProviderCascade(nextRegistry, nextProviders, stale.id);
    nextRegistry = cascaded.registry;
    nextProviders = cascaded.providers;
    removedCount += 1;
  }

  // Prune stale ollama_auto entries from models_registry.json
  const discoveredRegistryIds = new Set(
    params.models.map((m) => `ollama:${m.name}`),
  );
  nextRegistryModels = nextRegistryModels.filter((entry) => {
    if (entry.source === "ollama_auto") {
      return discoveredRegistryIds.has(String(entry.id ?? ""));
    }
    return true;
  });

  // 2. Upsert discovered Ollama models
  const now = new Date().toISOString();
  for (const m of params.models) {
    const pid = ollamaProfileId(m.name);
    const existingIdx = nextProviders.profiles.findIndex((p) => p.id === pid);
    const profile: CustomProviderProfile = {
      id: pid,
      name: `Ollama: ${m.name}`,
      presetId: "local_server",
      category: m.primaryRole,
      categories: m.categories,
      protocol: "openai_compatible",
      baseUrl: v1Base,
      apiKey: "",
      hasApiKey: false,
      modelId: m.name,
      authHeaderStyle: "none",
      source: "ollama_auto",
      sizeBytes: m.sizeBytes,
      updatedAt: now,
    };
    if (existingIdx >= 0) {
      nextProviders.profiles[existingIdx] = profile;
      updatedCount += 1;
    } else {
      nextProviders.profiles.push(profile);
      addedCount += 1;
    }

    const regId = `ollama:${m.name}`;
    const regEntry = {
      id: regId,
      name: m.name,
      repoId: m.name,
      backend: "ollama",
      source: "ollama_auto",
      sizeBytes: m.sizeBytes,
      sizeGb: m.sizeGb,
      parameterSize: m.parameterSize,
      quantizationLevel: m.quantizationLevel,
      categories: m.categories,
      primaryRole: m.primaryRole,
      roleLabel: m.roleLabel,
      status: "ready",
      updatedAt: now,
    };
    nextRegistryModels = [
      regEntry,
      ...nextRegistryModels.filter((e) => String(e.id ?? "") !== regId),
    ];
  }

  // 3. Smart routing: activate if no cloud provider, or append as Fallback #2
  const targetCategories = ["assistant", "cleanup", "vision", "tabular_robotics"];
  for (const cat of targetCategories) {
    const best = pickBestOllamaModelForCategory(
      params.models,
      cat,
      opts.totalRamGb ?? 16,
    );
    if (!best) continue;
    const bestPid = ollamaProfileId(best.name);

    const activeId = nextProviders.activeByCategory[cat];
    const activeProf = activeId
      ? nextProviders.profiles.find((p) => p.id === activeId)
      : undefined;

    const hasCloudForCat =
      (cat === "assistant" &&
        (Boolean(opts.hasGroqKey) || Boolean(opts.hasCustomAssistant))) ||
      (cat === "cleanup" &&
        (Boolean(opts.hasGroqKey) || Boolean(opts.hasCustomCleanup))) ||
      Boolean(activeProf && activeProf.source !== "ollama_auto");

    if (opts.forceOfflineMode || !hasCloudForCat) {
      if (
        opts.forceOfflineMode ||
        !activeId ||
        activeProf?.source === "ollama_auto"
      ) {
        nextProviders.activeByCategory[cat] = bestPid;
        activatedCategories.push(cat);
      }
    } else {
      // Keep cloud provider as #1, append best local Ollama model as fallback #2
      const existingChain: FallbackChainEntry[] = Array.isArray(
        nextRegistry.fallbackChains[cat],
      )
        ? [...nextRegistry.fallbackChains[cat]]
        : [];
      const alreadyInChain = existingChain.some(
        (e) => e.kind === "custom_api" && e.targetId === bestPid,
      );
      if (!alreadyInChain) {
        existingChain.push({
          id: `fb_${bestPid}`,
          kind: "custom_api",
          targetId: bestPid,
          label: `Ollama: ${best.name}`,
          enabled: true,
        });
        nextRegistry.fallbackChains[cat] = existingChain;
        fallbackCategories.push(cat);
      }
    }
  }

  return {
    providers: nextProviders,
    registry: nextRegistry,
    registryModels: nextRegistryModels,
    addedCount,
    updatedCount,
    removedCount,
    activatedCategories,
    fallbackCategories,
  };
}
