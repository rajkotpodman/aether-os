import { redactSecrets } from "./agentSafety.ts";
import {
  AI_CATEGORIES,
  maskProviderProfile,
  type AiCategoryId,
  type CustomProviderProfile,
  type CustomProvidersStore,
} from "./customProviders.ts";

export type MediaIoType = "text" | "image" | "audio" | "video" | "file" | "json";

export interface DynamicAiCategory {
  id: string;
  name: string;
  shortLabel: string;
  description: string;
  icon: string;
  inputType: MediaIoType;
  outputType: MediaIoType;
  builtin?: boolean;
}

export interface AsyncPollConfig {
  enabled: boolean;
  jobIdPath: string;
  statusUrlTemplate: string;
  statusPath: string;
  doneValues: string[];
  failValues: string[];
  pollIntervalMs: number;
  maxWaitMs: number;
}

export type FallbackEntryKind = "custom_api" | "web_ai" | "gradio" | "local_hf";

export interface FallbackChainEntry {
  id: string;
  kind: FallbackEntryKind;
  targetId: string;
  label: string;
  enabled: boolean;
}

export interface CustomLanguageDef {
  id: string;
  name: string;
  sttLocale: string;
  ttsVoice: string;
  replyInstruction: string;
}

export interface CustomHardwareSpec {
  id: string;
  name: string;
  totalRamGb: number;
  vramGb: number;
  gpuName: string;
}

export interface CustomPersonaDef {
  id: string;
  name: string;
  description: string;
  maxAutoTier: 0 | 1 | 2;
  allowedTools?: string[];
  deniedTools?: string[];
}

export interface CustomSoftwareDef {
  id: string;
  name: string;
  category: string;
  wingetId?: string;
  officialUrl: string;
  controlRating: "A+" | "A" | "B";
  notes?: string;
}

export interface CustomQuickMacro {
  id: string;
  label: string;
  prompt: string;
}

export interface CustomAvatarPreset {
  id: string;
  name: string;
  mediaUrl: string;
  kind: "image" | "gif" | "video";
}

export interface CustomPhoneGreeting {
  id: string;
  name: string;
  text: string;
}

export interface WebAiConnector {
  id: string;
  name: string;
  categoryId: string;
  url: string;
  promptSelector: string;
  submitSelector: string;
  submitByEnter: boolean;
  resultSelector: string;
  mediaSelector?: string;
  generatingIndicatorSelector?: string;
  timeoutMs: number;
  responseMode: "text" | "image" | "audio" | "video";
}

export interface GradioSpaceConfig {
  id: string;
  name: string;
  categoryId: string;
  spaceUrlOrSlug: string;
  resolvedHost: string;
  apiPrefix: "/gradio_api" | "";
  endpointName: string;
  outputType: "text" | "image" | "audio" | "video" | "file";
}

export interface AetherCustomRegistry {
  customCategories: DynamicAiCategory[];
  fallbackChains: Record<string, FallbackChainEntry[]>;
  webAiConnectors: WebAiConnector[];
  gradioSpaces: GradioSpaceConfig[];
  customLanguages: CustomLanguageDef[];
  customHardwareSpecs: CustomHardwareSpec[];
  customPersonas: CustomPersonaDef[];
  customSoftware: CustomSoftwareDef[];
  customQuickMacros: CustomQuickMacro[];
  customAvatarPresets: CustomAvatarPreset[];
  customPhoneGreetings: CustomPhoneGreeting[];
  customTriggers: string[];
  customStopWords: string[];
  customWakeAliases: string[];
}

export function createEmptyRegistry(): AetherCustomRegistry {
  return {
    customCategories: [],
    fallbackChains: {},
    webAiConnectors: [],
    gradioSpaces: [],
    customLanguages: [],
    customHardwareSpecs: [],
    customPersonas: [],
    customSoftware: [],
    customQuickMacros: [],
    customAvatarPresets: [],
    customPhoneGreetings: [],
    customTriggers: [],
    customStopWords: [],
    customWakeAliases: [],
  };
}

export function getAllCategories(registry: AetherCustomRegistry): DynamicAiCategory[] {
  const builtins: DynamicAiCategory[] = AI_CATEGORIES.map((c) => ({
    id: c.id,
    name: c.label,
    shortLabel: c.shortLabel,
    description: c.description,
    icon: "cpu",
    inputType: c.id === "stt" ? "audio" : c.id === "vision" ? "image" : "text",
    outputType:
      c.id === "tts"
        ? "audio"
        : c.id === "image_gen"
          ? "image"
          : c.id === "video_gen"
            ? "video"
            : "text",
    builtin: true,
  }));
  const seen = new Set(builtins.map((b) => b.id));
  const custom = (registry.customCategories ?? []).filter((c) => c.id && !seen.has(c.id));
  return [...builtins, ...custom];
}

/**
 * Safely renders a JSON request template with placeholders:
 * {{prompt}}, {{model}}, {{input_url}}, {{language}}, {{extra_json}}
 */
export function renderJsonTemplate(
  template: string,
  vars: {
    prompt?: string;
    model?: string;
    input_url?: string;
    language?: string;
    extra_json?: Record<string, unknown>;
  },
): unknown {
  const raw = (template ?? "").trim();
  if (!raw) {
    return {
      model: vars.model ?? "",
      prompt: vars.prompt ?? "",
    };
  }
  const escapeJsonString = (s: string) =>
    JSON.stringify(s).slice(1, -1);

  let rendered = raw
    .replace(/\{\{\s*prompt\s*\}\}/g, escapeJsonString(vars.prompt ?? ""))
    .replace(/\{\{\s*model\s*\}\}/g, escapeJsonString(vars.model ?? ""))
    .replace(/\{\{\s*input_url\s*\}\}/g, escapeJsonString(vars.input_url ?? ""))
    .replace(/\{\{\s*language\s*\}\}/g, escapeJsonString(vars.language ?? "en"));

  if (/\{\{\s*extra_json\s*\}\}/.test(rendered)) {
    const extraStr = JSON.stringify(vars.extra_json ?? {});
    rendered = rendered.replace(/\{\{\s*extra_json\s*\}\}/g, extraStr);
  }
  return JSON.parse(rendered);
}

/**
 * Extracts a nested value from a JSON response using a dot-path
 * like `data.0.url`, `output.video_url`, or `choices.0.message.content`.
 */
export function extractByDotPath(obj: unknown, dotPath: string): unknown {
  const clean = (dotPath ?? "").trim();
  if (!clean) return obj;
  const parts = clean.split(".").filter(Boolean);
  let cur: unknown = obj;
  for (const part of parts) {
    if (cur === null || cur === undefined) return undefined;
    if (Array.isArray(cur)) {
      const idx = Number(part);
      if (!Number.isInteger(idx) || idx < 0 || idx >= cur.length) return undefined;
      cur = cur[idx];
    } else if (typeof cur === "object") {
      cur = (cur as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return cur;
}

export function evaluatePollStep(
  statusResponse: unknown,
  pollCfg: Pick<AsyncPollConfig, "statusPath" | "doneValues" | "failValues">,
): "done" | "failed" | "pending" {
  const rawVal = extractByDotPath(statusResponse, pollCfg.statusPath);
  const valStr = String(rawVal ?? "").trim().toLowerCase();
  if (pollCfg.doneValues.some((d) => d.trim().toLowerCase() === valStr)) {
    return "done";
  }
  if (pollCfg.failValues.some((f) => f.trim().toLowerCase() === valStr)) {
    return "failed";
  }
  return "pending";
}

export interface FallbackAttempt {
  entryId: string;
  label: string;
  kind: FallbackEntryKind;
  ok: boolean;
  status?: number;
  error?: string;
}

export async function executeFallbackChain<T>(
  entries: FallbackChainEntry[],
  runner: (entry: FallbackChainEntry) => Promise<{ ok: boolean; status?: number; data?: T; error?: string }>,
): Promise<{
  ok: boolean;
  providerUsed: FallbackChainEntry | null;
  data?: T;
  fallbackAttempts: FallbackAttempt[];
}> {
  const activeEntries = entries.filter((e) => e.enabled);
  const attempts: FallbackAttempt[] = [];

  for (const entry of activeEntries) {
    try {
      const res = await runner(entry);
      attempts.push({
        entryId: entry.id,
        label: entry.label,
        kind: entry.kind,
        ok: res.ok,
        status: res.status,
        error: res.error ? redactSecrets(res.error) : undefined,
      });
      if (res.ok) {
        return {
          ok: true,
          providerUsed: entry,
          data: res.data,
          fallbackAttempts: attempts,
        };
      }
    } catch (err) {
      attempts.push({
        entryId: entry.id,
        label: entry.label,
        kind: entry.kind,
        ok: false,
        error: redactSecrets(err instanceof Error ? err.message : String(err)),
      });
    }
  }

  return {
    ok: false,
    providerUsed: null,
    fallbackAttempts: attempts,
  };
}

export interface AetherConfigPack {
  format: "aether-config-pack-v1";
  exportedAt: string;
  secretsStripped: true;
  registry: AetherCustomRegistry;
  customProfiles: CustomProviderProfile[];
  activeByCategory: Partial<Record<AiCategoryId, string>>;
}

const SECRET_HEADER_RE = /^(authorization|x-api-key|api-key|x-auth-token|cookie)$/i;

/**
 * Exports all custom definitions into a shareable `.aetherpack.json`
 * with ALL API keys, Bearer tokens, and secret headers strictly stripped.
 */
export function exportConfigPack(
  registry: AetherCustomRegistry,
  providersStore: CustomProvidersStore,
): AetherConfigPack {
  const sanitizedProfiles = (providersStore.profiles ?? []).map((p) => {
    const masked = maskProviderProfile(p);
    const safeExtra: Record<string, string> = {};
    if (masked.extraHeaders) {
      for (const [k, v] of Object.entries(masked.extraHeaders)) {
        safeExtra[k] = SECRET_HEADER_RE.test(k.trim()) ? "" : redactSecrets(v);
      }
    }
    return {
      ...masked,
      apiKey: "",
      hasApiKey: false,
      apiKeyPreview: "",
      extraHeaders: Object.keys(safeExtra).length ? safeExtra : undefined,
    };
  });

  return {
    format: "aether-config-pack-v1",
    exportedAt: new Date().toISOString(),
    secretsStripped: true,
    registry: JSON.parse(JSON.stringify(registry)) as AetherCustomRegistry,
    customProfiles: sanitizedProfiles,
    activeByCategory: { ...(providersStore.activeByCategory ?? {}) },
  };
}

function mergeById<T extends { id: string }>(existing: T[], incoming: T[]): T[] {
  const map = new Map<string, T>();
  for (const item of existing) {
    if (item?.id) map.set(item.id, item);
  }
  for (const item of incoming) {
    if (item?.id && !map.has(item.id)) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values());
}

/**
 * Imports a `.aetherpack.json` cleanly without duplicating IDs or
 * overwriting existing locally saved API keys.
 */
export function importConfigPack(
  existingRegistry: AetherCustomRegistry,
  existingProviders: CustomProvidersStore,
  pack: Partial<AetherConfigPack>,
): { registry: AetherCustomRegistry; providers: CustomProvidersStore; importedCount: number } {
  const incReg = pack.registry ?? createEmptyRegistry();
  const nextRegistry: AetherCustomRegistry = {
    customCategories: mergeById(existingRegistry.customCategories, incReg.customCategories ?? []),
    fallbackChains: {
      ...incReg.fallbackChains,
      ...existingRegistry.fallbackChains,
    },
    webAiConnectors: mergeById(existingRegistry.webAiConnectors, incReg.webAiConnectors ?? []),
    gradioSpaces: mergeById(existingRegistry.gradioSpaces, incReg.gradioSpaces ?? []),
    customLanguages: mergeById(existingRegistry.customLanguages, incReg.customLanguages ?? []),
    customHardwareSpecs: mergeById(existingRegistry.customHardwareSpecs, incReg.customHardwareSpecs ?? []),
    customPersonas: mergeById(existingRegistry.customPersonas, incReg.customPersonas ?? []),
    customSoftware: mergeById(existingRegistry.customSoftware, incReg.customSoftware ?? []),
    customQuickMacros: mergeById(existingRegistry.customQuickMacros, incReg.customQuickMacros ?? []),
    customAvatarPresets: mergeById(existingRegistry.customAvatarPresets, incReg.customAvatarPresets ?? []),
    customPhoneGreetings: mergeById(existingRegistry.customPhoneGreetings, incReg.customPhoneGreetings ?? []),
    customTriggers: Array.from(new Set([...existingRegistry.customTriggers, ...(incReg.customTriggers ?? [])])),
    customStopWords: Array.from(new Set([...existingRegistry.customStopWords, ...(incReg.customStopWords ?? [])])),
    customWakeAliases: Array.from(new Set([...existingRegistry.customWakeAliases, ...(incReg.customWakeAliases ?? [])])),
  };

  const existingProfileMap = new Map(existingProviders.profiles.map((p) => [p.id, p]));
  const mergedProfiles = [...existingProviders.profiles];
  let importedCount = 0;

  for (const incProf of pack.customProfiles ?? []) {
    if (!incProf?.id || !incProf?.baseUrl) continue;
    if (!existingProfileMap.has(incProf.id)) {
      mergedProfiles.push({
        ...incProf,
        apiKey: "",
        hasApiKey: false,
        apiKeyPreview: "",
      });
      importedCount += 1;
    }
  }

  importedCount +=
    (incReg.customCategories?.length ?? 0) +
    (incReg.webAiConnectors?.length ?? 0) +
    (incReg.gradioSpaces?.length ?? 0);

  return {
    registry: nextRegistry,
    providers: {
      profiles: mergedProfiles,
      activeByCategory: {
        ...(pack.activeByCategory ?? {}),
        ...existingProviders.activeByCategory,
      },
    },
    importedCount,
  };
}
