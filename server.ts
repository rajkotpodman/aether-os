import express from "express";
import type { Request, Response } from "express";
import { execFile, execFileSync, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  GROQ_ACTIVE_CHAT_MODELS,
  GROQ_DEFAULT_FAST_MODEL,
  GROQ_DEFAULT_STT_MODEL,
  formatGroqErrorMessage,
  migrateDeprecatedGroqModel,
} from "./desktop-app/src/lib/groqModels.ts";
import { resolveCloudModelId, resolveHfToken } from "./desktop-app/src/lib/hfUtils.ts";
import {
  AI_CATEGORIES,
  activateProfileInStore,
  buildProviderEndpoint,
  buildProviderHeaders,
  deleteProfileFromStore,
  maskProviderProfile,
  upsertProfileInStore,
  type AiCategoryId,
  type CustomProviderProfile,
  type CustomProvidersStore,
} from "./desktop-app/src/lib/customProviders.ts";
import {
  buildBudgetedCategoryContext,
  createEmptyRegistry,
  deleteCategoryCascade,
  deleteGradioCascade,
  deleteProviderCascade,
  deleteWebAiCascade,
  evaluatePollStep,
  executeFallbackChain,
  exportConfigPack,
  extractByDotPath,
  getAllCategories,
  importConfigPack,
  renderJsonTemplate,
  type AetherCustomRegistry,
  type FallbackChainEntry,
  type GradioSpaceConfig,
  type WebAiConnector,
} from "./desktop-app/src/lib/customRegistry.ts";
import {
  classifyOllamaModel,
  syncOllamaModelsWithStores,
  type OllamaAutoSyncResult,
  type OllamaDiscoveryResult,
  type OllamaRawModel,
} from "./desktop-app/src/lib/ollamaAutoConfig.ts";
import {
  atomicWriteJsonWithBackup,
  readJsonWithBackupRecovery,
} from "./desktop-app/src/lib/atomicFile.ts";
import {
  buildTeachOnceOverlayScript,
  DEFAULT_WEB_AI_TEMPLATES,
  detectWebAiHandoff,
} from "./desktop-app/src/lib/webAiConnector.ts";
import {
  parseGradioInfo,
  parseGradioSseEvents,
  resolveGradioHost,
} from "./desktop-app/src/lib/gradioConnector.ts";
import {
  classifyToolRisk,
  isApprovalUtterance,
  isProtectedSystemPath,
  redactSecrets,
  SessionFileCache,
  type AgentPersona,
} from "./desktop-app/src/lib/agentSafety.ts";
import {
  loadUndoHistory,
  snapshotBeforeWrite,
  undoSnapshot,
} from "./desktop-app/src/lib/timeMachineUndo.ts";
import {
  buildFallbackBlueprint,
  buildFallbackProductionWorkflow,
  stitchWorkflowStages,
  validateAndLayoutN8nWorkflow,
  type N8nWorkflow,
  type WorkflowStageInput,
} from "./desktop-app/src/lib/n8nArchitect.ts";
import {
  buildCdpLaunchArgs,
  buildPadRunUri,
  buildUiVisionUrl,
  generatePadRobinScript,
  parseExtensionManifest,
  type DebugBrowserKind,
  type DetectedExtension,
} from "./desktop-app/src/lib/browserAutomation.ts";
import {
  adviseSoftwareForTask,
  isSafeOfficialDownloadUrl,
  resolveCuratedSoftware,
} from "./desktop-app/src/lib/softwareAdvisor.ts";
import {
  formatContinuousTaskContext,
  generateNextStepSuggestions,
  type ContinuousTask,
} from "./desktop-app/src/lib/taskMemory.ts";
import {
  isPlaybookSaveConfirm,
  isPlaybookSaveDecline,
  matchSavedPlaybook,
  type PlaybookStep,
} from "./desktop-app/src/lib/taskPlaybooks.ts";
import {
  listStandalonePlaybooks,
  loadContinuousTaskState,
  saveContinuousTaskState,
  saveStandalonePlaybook,
  updateStandalonePlaybookRunStats,
} from "./desktop-app/src/lib/taskStorageNode.ts";
import {
  buildCallLogRecord,
  formatOpenAiModelsList,
  isAllowedGatewayHost,
} from "./desktop-app/src/lib/openaiGateway.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load local .env if present without failing when missing or empty.
const envFilePath = path.resolve(__dirname, ".env");
if (fs.existsSync(envFilePath) && typeof process.loadEnvFile === "function") {
  try {
    process.loadEnvFile(envFilePath);
  } catch {
    // Ignore malformed or unreadable .env files in preview containers.
  }
}

const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";

const DEFAULT_WHISPER_MODEL = "whisper-large-v3-turbo";
const DEFAULT_KOKORO_VOICE = "af_heart";
const DEFAULT_OLLAMA_BASE_URL = "http://localhost:11434";
const DEFAULT_OLLAMA_MODEL = "qwen2.5:3b";
const DEFAULT_KOKORO_BASE_URL = "http://localhost:8880";
const DEFAULT_PC_ROBOT_BRIDGE_URL = "http://127.0.0.1:9420";
const DEFAULT_WAKE_WORD_MODEL = "milkyway";
const DEFAULT_WAKE_WORD_THRESHOLD = 0.55;
const DEFAULT_WHISPER_MODE = "auto";
const DEFAULT_WHISPER_VOLUME = 0.35;
const WAKE_WORD_MODEL_PATTERN = /^[a-zA-Z0-9_ ./\\-]{1,120}$/;

type WhisperMode = "auto" | "on" | "off";
type PhoneMode = "bluetooth" | "cable" | "ask";

const DEFAULT_PHONE_MODE: PhoneMode = "bluetooth";
const DEFAULT_AUTO_ANSWER_DELAY_SEC = 2;

function normalizePhoneMode(value: unknown, fallback: PhoneMode = DEFAULT_PHONE_MODE): PhoneMode {
  const raw = String(value ?? "").trim().toLowerCase();
  if (raw === "bluetooth" || raw === "cable" || raw === "ask") return raw;
  return fallback;
}

interface VoicePrefs {
  wakeWordEnabled: boolean;
  wakeWordModel: string;
  wakeWordThreshold: number;
  whisperMode: WhisperMode;
  whisperVolume: number;
  autoConnectPhone: boolean;
  preferredPhoneMode: PhoneMode;
  autoAnswerDelaySec: number;
  useScrcpy: boolean;
  autoAnswerEnabled?: boolean;
  callGreeting?: string;
  callVoice?: string;
  callAudioRoute?: string;
  callAllowScreenCheck?: boolean;
  callMaxDurationSec?: number;
  callLogTranscript?: boolean;
  preferredLanguage?: "en" | "hi" | "gu";
  enableFsTool: boolean;
  enableWebTool: boolean;
  allowedRoots?: string[];
}

const GROQ_CHAT_MODELS = GROQ_ACTIVE_CHAT_MODELS;

const VOICE_NAME_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;
const ALLOWED_AUDIO_MIMES = new Set([
  "audio/webm",
  "audio/ogg",
  "audio/wav",
  "audio/x-wav",
  "audio/mpeg",
  "audio/mp4",
  "audio/flac",
  "audio/m4a",
  "audio/aac",
]);

function readOptionalEnv(name: string, fallback: string): string {
  const value = process.env[name];
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

function normalizeV1Base(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, "");
  return trimmed.endsWith("/v1") ? trimmed : `${trimmed}/v1`;
}

const CUSTOM_AI_PATH = path.join(__dirname, "logs", "custom_ai_providers.json");
const PROVIDER_CONFIG_PATH = path.join(__dirname, "logs", "provider_config.json");

interface ProviderConfigFile {
  activeProvider?: string;
  groqApiKey?: string;
  groqModel?: string;
  groqSttModel?: string;
  hfToken?: string;
  ollamaAutoSync?: boolean;
  customProviders?: CustomProvidersStore;
  updatedAt?: string;
}

function loadCustomProvidersStore(): CustomProvidersStore {
  const p = loadProviderConfig();
  const cp = p.customProviders;
  if (cp && Array.isArray(cp.profiles)) {
    return {
      profiles: cp.profiles,
      activeByCategory: cp.activeByCategory ?? {},
    };
  }
  return { profiles: [], activeByCategory: {} };
}

function saveCustomProvidersStore(store: CustomProvidersStore): CustomProvidersStore {
  saveProviderConfig({ customProviders: store });
  return store;
}

function getActiveCustomProfile(category: string): CustomProviderProfile | null {
  const store = loadCustomProvidersStore();
  const activeId = store.activeByCategory[category];
  if (!activeId) return null;
  return store.profiles.find((p) => p.id === activeId) ?? null;
}

const CUSTOM_REGISTRY_PATH = path.join(__dirname, "logs", "aether_custom_registry.json");

function loadCustomRegistry(): AetherCustomRegistry {
  const empty = createEmptyRegistry();
  const raw = readJsonWithBackupRecovery<Partial<AetherCustomRegistry>>(CUSTOM_REGISTRY_PATH, {});
  return {
    ...empty,
    ...raw,
    webAiConnectors:
      Array.isArray(raw.webAiConnectors) && raw.webAiConnectors.length > 0
        ? raw.webAiConnectors
        : [...DEFAULT_WEB_AI_TEMPLATES],
  };
}

function saveCustomRegistry(next: AetherCustomRegistry): AetherCustomRegistry {
  try {
    atomicWriteJsonWithBackup(CUSTOM_REGISTRY_PATH, next);
  } catch {
    // ignore disk errors
  }
  return next;
}

function loadProviderConfig(): ProviderConfigFile {
  const parsed = readJsonWithBackupRecovery<ProviderConfigFile>(PROVIDER_CONFIG_PATH, {});
  if (parsed.groqModel) {
    parsed.groqModel = migrateDeprecatedGroqModel(parsed.groqModel, GROQ_DEFAULT_FAST_MODEL).model;
  }
  return parsed;
}

function saveProviderConfig(patch: Partial<ProviderConfigFile>): ProviderConfigFile {
  const next: ProviderConfigFile = {
    ...loadProviderConfig(),
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  if (next.groqModel) {
    next.groqModel = migrateDeprecatedGroqModel(next.groqModel, GROQ_DEFAULT_FAST_MODEL).model;
  }
  try {
    atomicWriteJsonWithBackup(PROVIDER_CONFIG_PATH, next);
  } catch {
    // ignore disk errors
  }
  return next;
}

type AiStageKey = "chat" | "cleanup" | "stt" | "tts";

interface CustomStageConfig {
  enabled: boolean;
  preset: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  voice?: string;
}

interface CustomAiProvidersConfig {
  chat: CustomStageConfig;
  cleanup: CustomStageConfig;
  stt: CustomStageConfig;
  tts: CustomStageConfig;
}

function defaultCustomAiConfig(): CustomAiProvidersConfig {
  return {
    chat: {
      enabled: Boolean(process.env.CUSTOM_CHAT_BASE_URL),
      preset: "custom",
      baseUrl: (process.env.CUSTOM_CHAT_BASE_URL ?? "").trim(),
      apiKey: (process.env.CUSTOM_CHAT_API_KEY ?? "").trim(),
      model: (process.env.CUSTOM_CHAT_MODEL ?? "").trim(),
    },
    cleanup: {
      enabled: Boolean(process.env.CUSTOM_CLEANUP_BASE_URL),
      preset: "custom",
      baseUrl: (process.env.CUSTOM_CLEANUP_BASE_URL ?? "").trim(),
      apiKey: (process.env.CUSTOM_CLEANUP_API_KEY ?? "").trim(),
      model: (process.env.CUSTOM_CLEANUP_MODEL ?? "").trim(),
    },
    stt: {
      enabled: Boolean(process.env.CUSTOM_STT_BASE_URL),
      preset: "custom",
      baseUrl: (process.env.CUSTOM_STT_BASE_URL ?? "").trim(),
      apiKey: (process.env.CUSTOM_STT_API_KEY ?? "").trim(),
      model: (process.env.CUSTOM_STT_MODEL ?? "whisper-1").trim(),
    },
    tts: {
      enabled: Boolean(process.env.CUSTOM_TTS_BASE_URL),
      preset: "custom",
      baseUrl: (process.env.CUSTOM_TTS_BASE_URL ?? "").trim(),
      apiKey: (process.env.CUSTOM_TTS_API_KEY ?? "").trim(),
      model: (process.env.CUSTOM_TTS_MODEL ?? "tts-1").trim(),
      voice: (process.env.CUSTOM_TTS_VOICE ?? DEFAULT_KOKORO_VOICE).trim(),
    },
  };
}

function loadCustomAiConfig(): CustomAiProvidersConfig {
  const defaults = defaultCustomAiConfig();
  try {
    if (!fs.existsSync(CUSTOM_AI_PATH)) return defaults;
    const raw = JSON.parse(fs.readFileSync(CUSTOM_AI_PATH, "utf8")) as Partial<CustomAiProvidersConfig>;
    const mergeStage = (def: CustomStageConfig, inc?: Partial<CustomStageConfig>): CustomStageConfig => {
      const preset = typeof inc?.preset === "string" && inc.preset.trim() ? inc.preset.trim().slice(0, 40) : def.preset;
      const baseUrl = typeof inc?.baseUrl === "string" ? inc.baseUrl.trim().slice(0, 300) : def.baseUrl;
      let model = typeof inc?.model === "string" ? inc.model.trim().slice(0, 160) : def.model;
      if (preset === "groq" || baseUrl.includes("api.groq.com")) {
        model = migrateDeprecatedGroqModel(model, GROQ_DEFAULT_FAST_MODEL).model;
      }
      return {
        enabled: typeof inc?.enabled === "boolean" ? inc.enabled : def.enabled,
        preset,
        baseUrl,
        apiKey: typeof inc?.apiKey === "string" ? inc.apiKey.trim().slice(0, 500) : def.apiKey,
        model,
        voice: typeof inc?.voice === "string" ? inc.voice.trim().slice(0, 80) : def.voice,
      };
    };
    return {
      chat: mergeStage(defaults.chat, raw.chat),
      cleanup: mergeStage(defaults.cleanup, raw.cleanup),
      stt: mergeStage(defaults.stt, raw.stt),
      tts: mergeStage(defaults.tts, raw.tts),
    };
  } catch {
    return defaults;
  }
}

function sanitizeCustomAiForClient(cfg: CustomAiProvidersConfig) {
  const mask = (s: CustomStageConfig) => ({
    enabled: s.enabled,
    preset: s.preset,
    baseUrl: s.baseUrl,
    hasApiKey: s.apiKey.length > 0,
    apiKeyPreview: s.apiKey.length > 8 ? `${s.apiKey.slice(0, 4)}...${s.apiKey.slice(-4)}` : s.apiKey.length > 0 ? "****" : "",
    model: s.model,
    voice: s.voice ?? "",
  });
  return {
    chat: mask(cfg.chat),
    cleanup: mask(cfg.cleanup),
    stt: mask(cfg.stt),
    tts: mask(cfg.tts),
  };
}

function getRuntimeConfig() {
  const envGroq = (process.env.GROQ_API_KEY ?? "").trim();
  let fileGroq = "";
  if (!envGroq) {
    const pCfg = loadProviderConfig();
    if (pCfg.groqApiKey) {
      fileGroq = pCfg.groqApiKey.trim();
    } else {
      const cCfg = loadCustomAiConfig();
      for (const st of [cCfg.chat, cCfg.stt, cCfg.cleanup] as const) {
        if ((st.preset === "groq" || st.baseUrl.includes("api.groq.com")) && st.apiKey) {
          fileGroq = st.apiKey.trim();
          break;
        }
      }
    }
  }
  const groqApiKey = envGroq || fileGroq;
  return {
    groqApiKey,
    whisperModel: readOptionalEnv("WHISPER_MODEL", GROQ_DEFAULT_STT_MODEL),
    kokoroVoice: readOptionalEnv("KOKORO_VOICE", DEFAULT_KOKORO_VOICE),
    ollamaBaseUrl: readOptionalEnv("OLLAMA_BASE_URL", DEFAULT_OLLAMA_BASE_URL),
    ollamaModel: readOptionalEnv("OLLAMA_MODEL", DEFAULT_OLLAMA_MODEL),
    kokoroBaseUrl: readOptionalEnv("KOKORO_BASE_URL", DEFAULT_KOKORO_BASE_URL),
    pcRobotBridgeUrl: readOptionalEnv(
      "PC_ROBOT_BRIDGE_URL",
      DEFAULT_PC_ROBOT_BRIDGE_URL,
    ),
    firecrawlApiKey: (process.env.FIRECRAWL_API_KEY ?? "").trim(),
  };
}

function extensionForMime(mime: string): string {
  const lower = mime.toLowerCase().split(";")[0]?.trim() ?? "";
  if (lower.includes("ogg")) return "ogg";
  if (lower.includes("wav")) return "wav";
  if (lower.includes("mpeg") || lower.includes("mp3")) return "mp3";
  if (lower.includes("mp4") || lower.includes("m4a")) return "m4a";
  if (lower.includes("flac")) return "flac";
  return "webm";
}

function sanitizeHistory(
  raw: unknown,
): Array<{ role: "user" | "assistant"; content: string }> {
  if (!Array.isArray(raw)) return [];
  const out: Array<{ role: "user" | "assistant"; content: string }> = [];
  for (const item of raw.slice(-16)) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const role = record.role;
    const content = record.content;
    if (
      (role === "user" || role === "assistant") &&
      typeof content === "string" &&
      content.trim().length > 0
    ) {
      out.push({ role, content: content.slice(0, 4000) });
    }
  }
  return out;
}

const app = express();
app.disable("x-powered-by");
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") {
    res.sendStatus(204);
    return;
  }
  next();
});

// Health endpoint
app.get("/api/health", (_req: Request, res: Response) => {
  res.json({ ok: true });
});

// Check available avatar video loops (prevents 404 console noise for optional talking loops).
app.get("/api/avatars/status", (_req: Request, res: Response) => {
  const dirs = [
    path.resolve(__dirname, "desktop-app", "public", "avatars"),
    path.resolve(__dirname, "public", "avatars"),
  ];
  const exists = (filename: string) =>
    dirs.some((d) => fs.existsSync(path.join(d, filename)));
  res.json({
    femaleIdle: exists("female_idle.mp4"),
    maleIdle: exists("male_idle.mp4"),
    femaleTalking: exists("female_talking.mp4"),
    maleTalking: exists("male_talking.mp4"),
  });
});

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function normalizeWhisperMode(value: unknown, fallback: WhisperMode = DEFAULT_WHISPER_MODE): WhisperMode {
  const s = String(value ?? "").trim().toLowerCase();
  if (s === "auto" || s === "on" || s === "off") return s;
  return fallback;
}

function parseBoolEnv(name: string, fallback: boolean): boolean {
  const s = (process.env[name] ?? "").trim().toLowerCase();
  if (s === "1" || s === "true" || s === "yes" || s === "on") return true;
  if (s === "0" || s === "false" || s === "no" || s === "off") return false;
  return fallback;
}

function getDefaultVoicePrefs(): VoicePrefs {
  const rawModel = readOptionalEnv("WAKE_WORD_MODEL", DEFAULT_WAKE_WORD_MODEL);
  return {
    wakeWordEnabled: parseBoolEnv("WAKE_WORD_ENABLED", true),
    wakeWordModel: WAKE_WORD_MODEL_PATTERN.test(rawModel) ? rawModel : DEFAULT_WAKE_WORD_MODEL,
    wakeWordThreshold: Number(
      clampNumber(process.env.WAKE_WORD_THRESHOLD, 0.1, 0.99, DEFAULT_WAKE_WORD_THRESHOLD).toFixed(2),
    ),
    whisperMode: normalizeWhisperMode(process.env.WHISPER_MODE, DEFAULT_WHISPER_MODE),
    whisperVolume: Number(
      clampNumber(process.env.WHISPER_VOLUME, 0.05, 1.0, DEFAULT_WHISPER_VOLUME).toFixed(2),
    ),
    autoConnectPhone: parseBoolEnv("AUTO_CONNECT_PHONE", true),
    preferredPhoneMode: normalizePhoneMode(process.env.PREFERRED_PHONE_MODE, DEFAULT_PHONE_MODE),
    autoAnswerDelaySec: Math.round(
      clampNumber(process.env.AUTO_ANSWER_DELAY_SEC, 0, 15, DEFAULT_AUTO_ANSWER_DELAY_SEC),
    ),
    useScrcpy: parseBoolEnv("USE_SCRCPY", false),
    autoAnswerEnabled: parseBoolEnv("AUTO_ANSWER_ENABLED", true),
    callGreeting:
      (process.env.CALL_GREETING ?? "").trim() ||
      "Hello, this is Jignesh's AI assistant. How can I help you?",
    callVoice: (process.env.CALL_VOICE ?? "").trim(),
    callAudioRoute: (process.env.CALL_AUDIO_ROUTE ?? "bluetooth").trim(),
    callAllowScreenCheck: parseBoolEnv("CALL_ALLOW_SCREEN_CHECK", true),
    callMaxDurationSec: Math.round(
      clampNumber(process.env.CALL_MAX_DURATION_SEC, 30, 1800, 180),
    ),
    callLogTranscript: parseBoolEnv("CALL_LOG_TRANSCRIPT", true),
    preferredLanguage: "en",
    enableFsTool: parseBoolEnv("ENABLE_FS_TOOL", true),
    enableWebTool: parseBoolEnv("ENABLE_WEB_TOOL", true),
  };
}

function computeWhisperProfile(prefs: VoicePrefs) {
  const hour = new Date().getHours();
  const whisperActive =
    prefs.whisperMode === "on" || (prefs.whisperMode === "auto" && hour >= 0 && hour < 6);
  const volume = whisperActive ? Number(clampNumber(prefs.whisperVolume, 0.05, 1.0, DEFAULT_WHISPER_VOLUME).toFixed(2)) : 1.0;
  const rate = whisperActive ? 0.88 : 1.0;
  const kokoroSpeed = whisperActive ? 0.9 : 1.0;
  return {
    ...prefs,
    whisperActive,
    volume,
    rate,
    kokoroSpeed,
  };
}

function loadVoicePrefs(): VoicePrefs {
  const defaults = getDefaultVoicePrefs();
  try {
    if (!fs.existsSync(VOICE_PREFS_FILE)) return defaults;
    const raw = JSON.parse(fs.readFileSync(VOICE_PREFS_FILE, "utf8")) as Record<string, unknown>;
    const rawModel = typeof raw.wakeWordModel === "string" ? raw.wakeWordModel.trim() : "";
    return {
      wakeWordEnabled: typeof raw.wakeWordEnabled === "boolean" ? raw.wakeWordEnabled : defaults.wakeWordEnabled,
      wakeWordModel: WAKE_WORD_MODEL_PATTERN.test(rawModel) ? rawModel : defaults.wakeWordModel,
      wakeWordThreshold: Number(clampNumber(raw.wakeWordThreshold, 0.1, 0.99, defaults.wakeWordThreshold).toFixed(2)),
      whisperMode: normalizeWhisperMode(raw.whisperMode, defaults.whisperMode),
      whisperVolume: Number(clampNumber(raw.whisperVolume, 0.05, 1.0, defaults.whisperVolume).toFixed(2)),
      autoConnectPhone:
        typeof raw.autoConnectPhone === "boolean" ? raw.autoConnectPhone : defaults.autoConnectPhone,
      preferredPhoneMode: normalizePhoneMode(raw.preferredPhoneMode, defaults.preferredPhoneMode),
      autoAnswerDelaySec: Math.round(
        clampNumber(raw.autoAnswerDelaySec, 0, 15, defaults.autoAnswerDelaySec),
      ),
      useScrcpy: typeof raw.useScrcpy === "boolean" ? raw.useScrcpy : defaults.useScrcpy,
      enableFsTool: typeof raw.enableFsTool === "boolean" ? raw.enableFsTool : defaults.enableFsTool,
      enableWebTool: typeof raw.enableWebTool === "boolean" ? raw.enableWebTool : defaults.enableWebTool,
      ...(Array.isArray(raw.allowedRoots)
        ? {
            allowedRoots: raw.allowedRoots
              .map((p) => String(p ?? "").trim())
              .filter(Boolean)
              .slice(0, 10),
          }
        : {}),
    };
  } catch {
    return defaults;
  }
}

// Safe runtime configuration status (never returns API keys or secrets).
app.get("/api/config/status", (_req: Request, res: Response) => {
  const cfg = getRuntimeConfig();
  const voice = computeWhisperProfile(loadVoicePrefs());
  res.json({
    groqConfigured: cfg.groqApiKey.length > 0,
    groqPrimaryModel: GROQ_CHAT_MODELS[0],
    groqFallbackModel: GROQ_CHAT_MODELS[1],
    whisperModel: cfg.whisperModel,
    kokoroVoice: cfg.kokoroVoice,
    ollamaModel: cfg.ollamaModel,
    ollamaConfigured: cfg.ollamaBaseUrl.length > 0,
    kokoroConfigured: cfg.kokoroBaseUrl.length > 0,
    pcRobotBridgeConfigured: cfg.pcRobotBridgeUrl.length > 0,
    wakeWordEnabled: voice.wakeWordEnabled,
    wakeWordModel: voice.wakeWordModel,
    wakeWordThreshold: voice.wakeWordThreshold,
    whisperMode: voice.whisperMode,
    whisperVolume: voice.whisperVolume,
    whisperActive: voice.whisperActive,
    autoConnectPhone: voice.autoConnectPhone,
    preferredPhoneMode: voice.preferredPhoneMode,
    autoAnswerDelaySec: voice.autoAnswerDelaySec,
    useScrcpy: voice.useScrcpy,
    enableFsTool: voice.enableFsTool,
    enableWebTool: voice.enableWebTool,
    firecrawlConfigured: cfg.firecrawlApiKey.length > 0,
  });
});

// Wake Word & Midnight Whisper Mode preferences (persisted in logs/voice_prefs.json)
app.get("/api/voice/prefs", (_req: Request, res: Response) => {
  const cfg = getRuntimeConfig();
  res.json({
    ...computeWhisperProfile(loadVoicePrefs()),
    firecrawlConfigured: cfg.firecrawlApiKey.length > 0,
  });
});

app.post(
  "/api/voice/prefs",
  express.json({ limit: "32kb" }),
  (req: Request, res: Response) => {
    const current = loadVoicePrefs();
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawModel = typeof body.wakeWordModel === "string" ? body.wakeWordModel.trim() : "";
    if (rawModel && !WAKE_WORD_MODEL_PATTERN.test(rawModel)) {
      res.status(400).json({ error: "Invalid wake word model name or path." });
      return;
    }
    const next: VoicePrefs = {
      wakeWordEnabled:
        typeof body.wakeWordEnabled === "boolean" ? body.wakeWordEnabled : current.wakeWordEnabled,
      wakeWordModel: rawModel || current.wakeWordModel,
      wakeWordThreshold:
        body.wakeWordThreshold !== undefined
          ? Number(clampNumber(body.wakeWordThreshold, 0.1, 0.99, current.wakeWordThreshold).toFixed(2))
          : current.wakeWordThreshold,
      whisperMode:
        body.whisperMode !== undefined
          ? normalizeWhisperMode(body.whisperMode, current.whisperMode)
          : current.whisperMode,
      whisperVolume:
        body.whisperVolume !== undefined
          ? Number(clampNumber(body.whisperVolume, 0.05, 1.0, current.whisperVolume).toFixed(2))
          : current.whisperVolume,
      autoConnectPhone:
        typeof body.autoConnectPhone === "boolean"
          ? body.autoConnectPhone
          : current.autoConnectPhone,
      preferredPhoneMode:
        body.preferredPhoneMode !== undefined
          ? normalizePhoneMode(body.preferredPhoneMode, current.preferredPhoneMode)
          : current.preferredPhoneMode,
      autoAnswerDelaySec:
        body.autoAnswerDelaySec !== undefined
          ? Math.round(clampNumber(body.autoAnswerDelaySec, 0, 15, current.autoAnswerDelaySec))
          : current.autoAnswerDelaySec,
      useScrcpy: typeof body.useScrcpy === "boolean" ? body.useScrcpy : current.useScrcpy,
      autoAnswerEnabled:
        typeof body.autoAnswerEnabled === "boolean"
          ? body.autoAnswerEnabled
          : current.autoAnswerEnabled ?? true,
      callGreeting:
        typeof body.callGreeting === "string"
          ? body.callGreeting.trim().slice(0, 400)
          : current.callGreeting ?? "Hello, this is Jignesh's AI assistant. How can I help you?",
      callVoice:
        typeof body.callVoice === "string"
          ? body.callVoice.trim().slice(0, 80)
          : current.callVoice ?? "",
      callAudioRoute:
        typeof body.callAudioRoute === "string"
          ? body.callAudioRoute.trim().slice(0, 40)
          : current.callAudioRoute ?? "bluetooth",
      callAllowScreenCheck:
        typeof body.callAllowScreenCheck === "boolean"
          ? body.callAllowScreenCheck
          : current.callAllowScreenCheck ?? true,
      callMaxDurationSec:
        body.callMaxDurationSec !== undefined
          ? Math.round(clampNumber(body.callMaxDurationSec, 30, 1800, current.callMaxDurationSec ?? 180))
          : current.callMaxDurationSec ?? 180,
      callLogTranscript:
        typeof body.callLogTranscript === "boolean"
          ? body.callLogTranscript
          : current.callLogTranscript ?? true,
      preferredLanguage:
        body.preferredLanguage === "hi" || body.preferredLanguage === "gu" || body.preferredLanguage === "en"
          ? body.preferredLanguage
          : current.preferredLanguage ?? "en",
      enableFsTool:
        typeof body.enableFsTool === "boolean" ? body.enableFsTool : current.enableFsTool,
      enableWebTool:
        typeof body.enableWebTool === "boolean" ? body.enableWebTool : current.enableWebTool,
      ...(current.allowedRoots ? { allowedRoots: current.allowedRoots } : {}),
    };
    writeJsonAtomic(VOICE_PREFS_FILE, next);
    const cfg = getRuntimeConfig();
    res.json({
      ...computeWhisperProfile(next),
      firecrawlConfigured: cfg.firecrawlApiKey.length > 0,
    });
  },
);

// Custom AI Providers for Every Stage (Chat/Brain, STT, TTS) — stored locally in gitignored logs/
app.get("/api/custom-ai/config", (_req: Request, res: Response) => {
  res.json(sanitizeCustomAiForClient(loadCustomAiConfig()));
});

app.post(
  "/api/custom-ai/config",
  express.json({ limit: "64kb" }),
  (req: Request, res: Response) => {
    const current = loadCustomAiConfig();
    const body = (req.body ?? {}) as Record<string, Partial<CustomStageConfig> & { clearApiKey?: boolean }>;
    const stages: AiStageKey[] = ["chat", "cleanup", "stt", "tts"];
    const next: CustomAiProvidersConfig = { ...current };
    for (const st of stages) {
      const inc = body[st];
      if (!inc || typeof inc !== "object") continue;
      const prev = current[st];
      const newKey = inc.clearApiKey
        ? ""
        : typeof inc.apiKey === "string" && inc.apiKey.trim().length > 0
          ? inc.apiKey.trim().slice(0, 500)
          : prev.apiKey;
      const preset = typeof inc.preset === "string" && inc.preset.trim() ? inc.preset.trim().slice(0, 40) : prev.preset;
      const baseUrl = typeof inc.baseUrl === "string" ? inc.baseUrl.trim().slice(0, 300) : prev.baseUrl;
      let model = typeof inc.model === "string" ? inc.model.trim().slice(0, 160) : prev.model;
      const isGroq = preset === "groq" || baseUrl.includes("api.groq.com");
      if (isGroq && st !== "stt") {
        model = migrateDeprecatedGroqModel(model, GROQ_DEFAULT_FAST_MODEL).model;
      }
      // Auto-enable when user supplies an API key for a stage
      const enabled =
        typeof inc.enabled === "boolean"
          ? inc.enabled || (newKey.length > 0 && isGroq && !prev.enabled)
          : prev.enabled || newKey.length > 0;
      next[st] = {
        enabled,
        preset,
        baseUrl: isGroq && !baseUrl ? "https://api.groq.com/openai/v1" : baseUrl,
        apiKey: newKey,
        model,
        voice: typeof inc.voice === "string" ? inc.voice.trim().slice(0, 80) : prev.voice,
      };
      if (isGroq && newKey) {
        saveProviderConfig({
          activeProvider: "groq",
          groqApiKey: newKey,
          groqModel: st === "chat" ? model : undefined,
          groqSttModel: st === "stt" ? model : undefined,
        });
        if (!next.chat.enabled && !next.chat.apiKey) {
          next.chat = {
            enabled: true,
            preset: "groq",
            baseUrl: "https://api.groq.com/openai/v1",
            apiKey: newKey,
            model: GROQ_DEFAULT_FAST_MODEL,
            voice: next.chat.voice,
          };
        }
      }
    }
    try {
      fs.mkdirSync(path.dirname(CUSTOM_AI_PATH), { recursive: true });
      fs.writeFileSync(CUSTOM_AI_PATH, JSON.stringify(next, null, 2), "utf8");
      res.json({ ok: true, config: sanitizeCustomAiForClient(next) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Failed to save custom AI config." });
    }
  },
);

app.post(
  "/api/groq/test",
  express.json({ limit: "32kb" }),
  async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as { apiKey?: string; save?: boolean; model?: string };
    const cfg = getRuntimeConfig();
    const apiKey = (body.apiKey ?? "").trim() || cfg.groqApiKey;
    if (!apiKey) {
      res.status(400).json({ ok: false, error: "Enter a Groq API key (gsk_...) first." });
      return;
    }
    try {
      const upstream = await fetch("https://api.groq.com/openai/v1/models", {
        method: "GET",
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(10000),
      });
      if (!upstream.ok) {
        let detail = "";
        try {
          const errJ = (await upstream.json()) as { error?: { message?: string } };
          detail = errJ?.error?.message ?? "";
        } catch {
          // ignore
        }
        res.status(upstream.status).json({
          ok: false,
          error: formatGroqErrorMessage(upstream.status, detail),
        });
        return;
      }
      const data = (await upstream.json()) as { data?: Array<{ id?: string }> };
      const models = (data.data ?? []).map((m) => m.id ?? "").filter(Boolean);
      if (body.save) {
        const chosenModel = migrateDeprecatedGroqModel(body.model, GROQ_DEFAULT_FAST_MODEL).model;
        saveProviderConfig({
          activeProvider: "groq",
          groqApiKey: apiKey,
          groqModel: chosenModel,
          groqSttModel: GROQ_DEFAULT_STT_MODEL,
        });
        const cur = loadCustomAiConfig();
        cur.chat = {
          enabled: true,
          preset: "groq",
          baseUrl: "https://api.groq.com/openai/v1",
          apiKey,
          model: chosenModel,
          voice: cur.chat.voice,
        };
        fs.mkdirSync(path.dirname(CUSTOM_AI_PATH), { recursive: true });
        fs.writeFileSync(CUSTOM_AI_PATH, JSON.stringify(cur, null, 2), "utf8");
      }
      res.json({
        ok: true,
        modelCount: models.length,
        models: models.slice(0, 25),
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? `Network error reaching Groq: ${err.message}` : "Failed to reach Groq.",
      });
    }
  },
);

app.post(
  "/api/custom-ai/models",
  express.json({ limit: "32kb" }),
  async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as { stage?: AiStageKey; baseUrl?: string; apiKey?: string };
    const saved = loadCustomAiConfig();
    const stage: AiStageKey =
      body.stage === "stt" || body.stage === "tts" || body.stage === "cleanup"
        ? body.stage
        : "chat";
    const baseUrl = (body.baseUrl ?? saved[stage].baseUrl ?? "").trim();
    const apiKey = (body.apiKey ?? "").trim() || saved[stage].apiKey;
    if (!baseUrl) {
      res.status(400).json({ error: "Enter a Base URL first (e.g. http://127.0.0.1:11434/v1 or https://api.openai.com/v1)." });
      return;
    }
    try {
      const headers: Record<string, string> = {};
      if (baseUrl.includes("anthropic.com")) {
        if (apiKey) headers["x-api-key"] = apiKey;
        headers["anthropic-version"] = "2023-06-01";
      } else if (apiKey) {
        headers.Authorization = `Bearer ${apiKey}`;
      }
      const upstream = await fetch(`${normalizeV1Base(baseUrl)}/models`, {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(8000),
      });
      if (!upstream.ok) {
        res.status(502).json({ error: `Provider returned HTTP ${upstream.status}` });
        return;
      }
      const data = (await upstream.json()) as { data?: Array<{ id?: string }>; models?: Array<{ id?: string; name?: string }> };
      const ids = (data.data ?? data.models ?? [])
        .map((m) => (m.id ?? m.name ?? "").trim())
        .filter((id) => id.length > 0);
      res.json({ ok: true, models: Array.from(new Set(ids)).sort() });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : "Could not reach provider /models endpoint." });
    }
  },
);

// ---------- Phone & Android Bridge Endpoints ----------
const CALLS_LOG_PATH = path.join(__dirname, "logs", "calls.jsonl");
let phoneBridgeProc: ChildProcess | null = null;
let phoneBridgePort = 8765;
let phoneBridgeLastLog = "";
let scrcpyProc: ChildProcess | null = null;

function getLocalLanIp(): string {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] ?? []) {
      if (net.family === "IPv4" && !net.internal) {
        return net.address;
      }
    }
  }
  return "127.0.0.1";
}

function getAdbDevicesList(): Array<{ serial: string; status: string }> {
  try {
    const out = execFileSync("adb", ["devices"], { encoding: "utf8", timeout: 2500 });
    return out
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.toLowerCase().startsWith("list of devices"))
      .map((l) => {
        const parts = l.split(/\s+/);
        return { serial: parts[0] || "", status: parts[1] || "unknown" };
      })
      .filter((d) => d.serial.length > 0);
  } catch {
    return [];
  }
}

function getPhoneAudioDevices(): Array<{ name: string; kind: string }> {
  try {
    const out = execFileSync(
      "powershell",
      [
        "-NoProfile",
        "-Command",
        "Get-CimInstance Win32_SoundDevice | Select-Object -ExpandProperty Name",
      ],
      { encoding: "utf8", timeout: 3000 },
    );
    return out
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((name) => {
        let kind = "pc_audio";
        if (/hands[- ]?free|hfp|bluetooth|bthhf|ag audio/i.test(name)) kind = "bluetooth";
        else if (/vb[- ]?audio|cable/i.test(name)) kind = "cable";
        else if (/android|usb|phone|pixel|samsung/i.test(name)) kind = "usb_phone";
        return { name, kind };
      });
  } catch {
    return [];
  }
}

app.get("/api/phone/status", (_req: Request, res: Response) => {
  const lanIp = getLocalLanIp();
  const prefs = loadVoicePrefs();
  const bridgeRunning = Boolean(phoneBridgeProc && phoneBridgeProc.exitCode === null && !phoneBridgeProc.killed);
  const scrcpyRunning = Boolean(scrcpyProc && scrcpyProc.exitCode === null && !scrcpyProc.killed);
  res.json({
    bridgeRunning,
    bridgePid: bridgeRunning ? phoneBridgeProc?.pid ?? null : null,
    bridgeLastLog: phoneBridgeLastLog,
    scrcpyRunning,
    lanIp,
    wsPort: phoneBridgePort,
    wsUrl: `ws://${lanIp}:${phoneBridgePort}`,
    adbDevices: getAdbDevicesList(),
    audioDevices: getPhoneAudioDevices(),
    prefs: {
      ...computeWhisperProfile(prefs),
      autoAnswerEnabled: prefs.autoAnswerEnabled ?? true,
      callGreeting:
        prefs.callGreeting ?? "Hello, this is Jignesh's AI assistant. How can I help you?",
      callVoice: prefs.callVoice ?? "",
      callAudioRoute: prefs.callAudioRoute ?? "bluetooth",
      callAllowScreenCheck: prefs.callAllowScreenCheck ?? true,
      callMaxDurationSec: prefs.callMaxDurationSec ?? 180,
      callLogTranscript: prefs.callLogTranscript ?? true,
    },
  });
});

app.post(
  "/api/phone/bridge",
  express.json({ limit: "16kb" }),
  (req: Request, res: Response) => {
    const body = (req.body ?? {}) as { action?: string; port?: number };
    const action = String(body.action ?? "start").toLowerCase();
    if (typeof body.port === "number" && body.port > 1024 && body.port < 65535) {
      phoneBridgePort = Math.round(body.port);
    }

    const stopBridge = () => {
      if (phoneBridgeProc && phoneBridgeProc.exitCode === null) {
        try {
          phoneBridgeProc.kill();
        } catch {
          // ignore
        }
      }
      phoneBridgeProc = null;
    };

    if (action === "stop") {
      stopBridge();
      res.json({ ok: true, bridgeRunning: false });
      return;
    }

    if (action === "restart") {
      stopBridge();
    }

    if (!phoneBridgeProc || phoneBridgeProc.exitCode !== null) {
      const scriptPath = path.join(__dirname, "android-bridge", "pc_ws_bridge.py");
      if (!fs.existsSync(scriptPath)) {
        res.status(404).json({ error: "android-bridge/pc_ws_bridge.py not found." });
        return;
      }
      try {
        const child = spawn(
          "python",
          [scriptPath, "--host", "0.0.0.0", "--port", String(phoneBridgePort)],
          { cwd: __dirname, stdio: ["ignore", "pipe", "pipe"] },
        );
        phoneBridgeProc = child;
        child.stdout?.on("data", (d: Buffer) => {
          phoneBridgeLastLog = d.toString("utf8").trim().slice(-300);
        });
        child.stderr?.on("data", (d: Buffer) => {
          phoneBridgeLastLog = d.toString("utf8").trim().slice(-300);
        });
        child.on("exit", (code) => {
          phoneBridgeLastLog = `Bridge exited with code ${code ?? "null"}`;
          if (phoneBridgeProc === child) phoneBridgeProc = null;
        });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : "Failed to start bridge." });
        return;
      }
    }

    res.json({
      ok: true,
      bridgeRunning: true,
      bridgePid: phoneBridgeProc?.pid ?? null,
      wsUrl: `ws://${getLocalLanIp()}:${phoneBridgePort}`,
    });
  },
);

app.post(
  "/api/phone/scrcpy",
  express.json({ limit: "16kb" }),
  (req: Request, res: Response) => {
    const body = (req.body ?? {}) as { action?: string };
    const action = String(body.action ?? "start").toLowerCase();
    if (action === "stop") {
      if (scrcpyProc && scrcpyProc.exitCode === null) {
        try {
          scrcpyProc.kill();
        } catch {
          // ignore
        }
      }
      scrcpyProc = null;
      res.json({ ok: true, scrcpyRunning: false });
      return;
    }
    try {
      const child = spawn("scrcpy", ["--window-title", "AetherOS Phone Mirror"], {
        cwd: __dirname,
        stdio: "ignore",
        detached: false,
      });
      scrcpyProc = child;
      child.on("error", () => {
        if (scrcpyProc === child) scrcpyProc = null;
      });
      child.on("exit", () => {
        if (scrcpyProc === child) scrcpyProc = null;
      });
      res.json({ ok: true, scrcpyRunning: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "scrcpy not found on PATH.",
      });
    }
  },
);

app.post(
  "/api/phone/adb-action",
  express.json({ limit: "16kb" }),
  (req: Request, res: Response) => {
    const body = (req.body ?? {}) as { action?: string };
    const action = String(body.action ?? "").toLowerCase();
    try {
      if (action === "answer") {
        execFileSync("adb", ["shell", "input", "keyevent", "KEYCODE_CALL"], { timeout: 4000 });
        res.json({ ok: true, action });
        return;
      }
      if (action === "hangup") {
        execFileSync("adb", ["shell", "input", "keyevent", "KEYCODE_ENDCALL"], { timeout: 4000 });
        res.json({ ok: true, action });
        return;
      }
      if (action === "shell") {
        execFileSync("powershell", ["-NoProfile", "-Command", "Start-Process cmd -ArgumentList '/k adb shell'"], {
          timeout: 4000,
        });
        res.json({ ok: true, action });
        return;
      }
      res.status(400).json({ error: `Unknown ADB action: ${action}` });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "ADB command failed." });
    }
  },
);

app.post(
  "/api/phone/prefs",
  express.json({ limit: "32kb" }),
  (req: Request, res: Response) => {
    const current = loadVoicePrefs();
    const body = (req.body ?? {}) as Record<string, unknown>;
    const next: VoicePrefs = {
      ...current,
      autoConnectPhone:
        typeof body.autoConnectPhone === "boolean" ? body.autoConnectPhone : current.autoConnectPhone,
      preferredPhoneMode:
        body.preferredPhoneMode !== undefined
          ? normalizePhoneMode(body.preferredPhoneMode, current.preferredPhoneMode)
          : current.preferredPhoneMode,
      autoAnswerDelaySec:
        body.autoAnswerDelaySec !== undefined
          ? Math.round(clampNumber(body.autoAnswerDelaySec, 0, 15, current.autoAnswerDelaySec))
          : current.autoAnswerDelaySec,
      useScrcpy: typeof body.useScrcpy === "boolean" ? body.useScrcpy : current.useScrcpy,
      autoAnswerEnabled:
        typeof body.autoAnswerEnabled === "boolean"
          ? body.autoAnswerEnabled
          : current.autoAnswerEnabled ?? true,
      callGreeting:
        typeof body.callGreeting === "string"
          ? body.callGreeting.trim().slice(0, 400)
          : current.callGreeting ?? "Hello, this is Jignesh's AI assistant. How can I help you?",
      callVoice:
        typeof body.callVoice === "string" ? body.callVoice.trim().slice(0, 80) : current.callVoice ?? "",
      callAudioRoute:
        typeof body.callAudioRoute === "string"
          ? body.callAudioRoute.trim().slice(0, 40)
          : current.callAudioRoute ?? "bluetooth",
      callAllowScreenCheck:
        typeof body.callAllowScreenCheck === "boolean"
          ? body.callAllowScreenCheck
          : current.callAllowScreenCheck ?? true,
      callMaxDurationSec:
        body.callMaxDurationSec !== undefined
          ? Math.round(clampNumber(body.callMaxDurationSec, 30, 1800, current.callMaxDurationSec ?? 180))
          : current.callMaxDurationSec ?? 180,
      callLogTranscript:
        typeof body.callLogTranscript === "boolean"
          ? body.callLogTranscript
          : current.callLogTranscript ?? true,
    };
    writeJsonAtomic(VOICE_PREFS_FILE, next);
    res.json({ ok: true, prefs: next });
  },
);

app.get("/api/phone/calls", (_req: Request, res: Response) => {
  try {
    if (!fs.existsSync(CALLS_LOG_PATH)) {
      res.json({ calls: [] });
      return;
    }
    const lines = fs
      .readFileSync(CALLS_LOG_PATH, "utf8")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const calls = lines
      .map((l) => {
        try {
          return JSON.parse(l) as Record<string, unknown>;
        } catch {
          return null;
        }
      })
      .filter((x): x is Record<string, unknown> => x !== null)
      .reverse()
      .slice(0, 100);
    res.json({ calls });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to read call logs." });
  }
});

app.delete("/api/phone/calls", (_req: Request, res: Response) => {
  try {
    if (fs.existsSync(CALLS_LOG_PATH)) {
      fs.writeFileSync(CALLS_LOG_PATH, "", "utf8");
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to clear call logs." });
  }
});

app.post(
  "/api/phone/test-call",
  express.json({ limit: "16kb" }),
  (req: Request, res: Response) => {
    const prefs = loadVoicePrefs();
    const body = (req.body ?? {}) as { caller?: string; message?: string };
    const caller = (body.caller ?? "+91 98765 43210 (Simulated)").trim();
    const greeting =
      prefs.callGreeting ?? "Hello, this is Jignesh's AI assistant. How can I help you?";
    const callerMsg = (body.message ?? "Hi, can you check if Jignesh is available?").trim();
    const entry = {
      timestamp: new Date().toISOString(),
      caller,
      duration_sec: 12,
      simulated: true,
      summary: `Simulated AI auto-answer (${prefs.autoAnswerDelaySec}s delay) for ${caller}.`,
      transcript: [
        { role: "assistant", text: greeting },
        { role: "caller", text: callerMsg },
        { role: "assistant", text: "I have noted your message and logged it for Jignesh." },
      ],
    };
    try {
      fs.mkdirSync(path.dirname(CALLS_LOG_PATH), { recursive: true });
      fs.appendFileSync(CALLS_LOG_PATH, `${JSON.stringify(entry)}\n`, "utf8");
      res.json({ ok: true, entry });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Failed to log test call." });
    }
  },
);

// Check whether local Kokoro-FastAPI server is reachable (never hangs or throws).
app.get("/api/tts/status", async (_req: Request, res: Response) => {
  const cfg = getRuntimeConfig();
  const endpoint = `${normalizeV1Base(cfg.kokoroBaseUrl)}/models`;
  try {
    const upstream = await fetch(endpoint, {
      method: "GET",
      signal: AbortSignal.timeout(1500),
    });
    res.json({
      available: upstream.ok,
      voice: cfg.kokoroVoice,
      engine: upstream.ok ? "kokoro" : "browser",
    });
  } catch {
    res.json({
      available: false,
      voice: cfg.kokoroVoice,
      engine: "browser",
    });
  }
});

// ---------- Full-Stack Windows PC Assistant Tools ----------
const BLOCKED_PATH_SEGMENTS = ["\\windows\\", "\\program files", "\\system32", ".env", "credentials.json"];
const BLOCKED_CMD_PATTERNS = [
  /\bformat\b/i,
  /\bdiskpart\b/i,
  /\bbcdedit\b/i,
  /\bshutdown\b/i,
  /\breg\s+delete\b/i,
  /rmdir\s+\/s/i,
  /del\s+\/s\s+\/q/i,
  /remove-item\s+.*-recurse.*c:\\/i,
];

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i += 1) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const tmp = dp[j];
      dp[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = tmp;
    }
  }
  return dp[n];
}

function fuzzyMatchKey(query: string, keys: string[]): string | null {
  const q = query.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!q) return null;
  let bestKey: string | null = null;
  let bestDist = Infinity;
  for (const k of keys) {
    const kn = k.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (kn === q) return k;
    const maxDist = kn.length <= 5 ? 1 : 2;
    const d = levenshtein(q, kn);
    if (d <= maxDist && d < bestDist) {
      bestDist = d;
      bestKey = k;
    }
  }
  return bestKey;
}

function normalizeVoicePrompt(raw: string): string {
  const typoMap: Array<[RegExp, string]> = [
    [/\b(vlustack|bluestack|blustack|bluestaks)\b/gi, "BlueStacks"],
    [/\b(beowser|brouser|browsr|brower)\b/gi, "Chrome browser"],
    [/\b(choreme|chorme|crom|chrme)\b/gi, "Chrome"],
    [/\b(notpad|notepd|notepade)\b/gi, "Notepad"],
    [/\b(linkdin|linkedn)\b/gi, "LinkedIn"],
    [/\b(fasbook|fecbook|facbook)\b/gi, "Facebook"],
    [/\b(utube|youtub|youtbe)\b/gi, "YouTube"],
    [/\b(whatsap|watsapp|whatapp)\b/gi, "WhatsApp"],
  ];
  let out = raw;
  for (const [re, rep] of typoMap) {
    out = out.replace(re, rep);
  }
  return out;
}

async function tryLocalPcIntentFallback(prompt: string): Promise<{ reply: string; toolsUsed: string[] } | null> {
  const clean = prompt.trim().replace(/[.?!]+$/, "");
  const lower = clean.toLowerCase();
  if (/^(open|launch|start)\s+(.+)$/i.test(clean)) {
    const target = clean.replace(/^(open|launch|start)\s+(my\s+)?/i, "").trim();
    if (/bluestacks/i.test(target)) {
      await executePcTool("bluestacks_control", { action: "open" });
      return { reply: "Opened BlueStacks 5.", toolsUsed: ["bluestacks_control"] };
    }
    const res = await executePcTool("open_app_or_url", { target });
    return { reply: `Opened ${target}.`, toolsUsed: ["open_app_or_url", res] };
  }
  if (/\b(play\s+(a\s+)?(song|music|bhajan|dj|lofi|video|gaana|gana|track)|play\s+.+\s+(on\s+youtube|song))\b/i.test(lower) && !/\b(don't|do not|not|never|stop|mat|nahi)\s+play\b/i.test(lower)) {
    const query = clean.replace(/.*?\bplay\b\s*/i, "").trim();
    if (query) {
      await executePcTool("chrome_control", { action: "youtube_play", value: query });
      return { reply: `Playing "${query}" in Chrome.`, toolsUsed: ["chrome_control"] };
    }
  }
  if (/\bnew tab\b/i.test(lower)) {
    await executePcTool("chrome_control", { action: "new_tab" });
    return { reply: "Opened a new tab in Chrome.", toolsUsed: ["chrome_control"] };
  }
  if (/\bclose tab\b/i.test(lower)) {
    await executePcTool("chrome_control", { action: "close_tab" });
    return { reply: "Closed the current Chrome tab.", toolsUsed: ["chrome_control"] };
  }
  return null;
}

let lastListedFiles: Array<{ name: string; fullPath: string; modifiedAt: string }> = [];

function resolveFuzzyFile(rawPath: string): string {
  const direct = resolvePcPath(rawPath);
  if (fs.existsSync(direct)) return direct;
  const targetName = path.basename(String(rawPath || "").trim()).toLowerCase();
  if (!targetName) return direct;
  const targetStem = targetName.replace(/\.[^.]+$/, "");

  const downloadsDir = path.join(os.homedir(), "Downloads");
  const pool: Array<{ name: string; fullPath: string }> = [...lastListedFiles];
  try {
    if (fs.existsSync(downloadsDir)) {
      for (const d of fs.readdirSync(downloadsDir, { withFileTypes: true })) {
        const fp = path.join(downloadsDir, d.name);
        if (!pool.some((p) => p.fullPath === fp)) {
          pool.push({ name: d.name, fullPath: fp });
        }
      }
    }
  } catch {
    // ignore scan errors
  }

  // 1) Exact case-insensitive filename or stem match
  const exact = pool.find(
    (p) =>
      p.name.toLowerCase() === targetName ||
      p.name.toLowerCase().replace(/\.[^.]+$/, "") === targetStem,
  );
  if (exact && fs.existsSync(exact.fullPath)) return exact.fullPath;

  // 2) Substring or fuzzy Levenshtein match
  const sub = pool.find((p) => p.name.toLowerCase().includes(targetStem));
  if (sub && fs.existsSync(sub.fullPath)) return sub.fullPath;

  let best: { fullPath: string; dist: number } | null = null;
  for (const p of pool) {
    const pStem = p.name.toLowerCase().replace(/\.[^.]+$/, "");
    const d = levenshtein(targetStem, pStem);
    if (d <= 3 && (!best || d < best.dist) && fs.existsSync(p.fullPath)) {
      best = { fullPath: p.fullPath, dist: d };
    }
  }
  return best ? best.fullPath : direct;
}

function detectLanguageSwitch(prompt: string): "en" | "hi" | "gu" | null {
  const p = prompt.toLowerCase();
  if (
    (/\b(hindi|hindee|hinde)\b/.test(p) &&
      /\b(talk|speak|reply|chat|baat|bol|bolo|in hindi|hindi mein|hindi me|with me)\b/.test(p)) ||
    /तो\s*तो\s*विट\s*में\s*इन्दी|विट\s*में\s*इन्दी|हिंदी\s*में|हिन्दी\s*में|\b(hindi mein baat|hindi me baat)\b/i.test(prompt)
  ) {
    return "hi";
  }
  if (
    (/\b(gujarati|gujrati)\b/.test(p) &&
      /\b(talk|speak|reply|chat|baat|bol|bolo|in gujarati|gujarati ma)\b/.test(p)) ||
    /ગુજરાતી/.test(prompt)
  ) {
    return "gu";
  }
  if (/\b(english)\b/.test(p) && /\b(talk|speak|reply|chat|in english|switch to english)\b/.test(p)) {
    return "en";
  }
  return null;
}

function resolvePcPath(rawPath: string): string {
  const home = os.homedir();
  const trimmed = String(rawPath || "").trim();
  const lower = trimmed.toLowerCase();
  if (!trimmed || lower === "home" || lower === "~") return home;
  if (lower === "downloads" || lower === "download") return path.join(home, "Downloads");
  if (lower === "desktop") return path.join(home, "Desktop");
  if (lower === "documents" || lower === "docs") return path.join(home, "Documents");
  if (lower === "workspace" || lower === "project") return __dirname;
  if (trimmed.startsWith("~/") || trimmed.startsWith("~\\")) {
    return path.join(home, trimmed.slice(2));
  }
  return path.isAbsolute(trimmed) ? path.normalize(trimmed) : path.resolve(__dirname, trimmed);
}

function isBlockedPcPath(resolved: string): boolean {
  const norm = resolved.toLowerCase();
  return BLOCKED_PATH_SEGMENTS.some((seg) => norm.includes(seg));
}

const PC_ASSISTANT_TOOLS = [
  {
    type: "function",
    function: {
      name: "list_directory",
      description: "List files in a folder ('downloads','desktop','documents','workspace', or path).",
      parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
    },
  },
  {
    type: "function",
    function: {
      name: "read_file_text",
      description: "Read a local text file.",
      parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
    },
  },
  {
    type: "function",
    function: {
      name: "write_or_edit_file",
      description: "Write or append to a local file.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string" },
          content: { type: "string" },
          mode: { type: "string", enum: ["overwrite", "append"] },
        },
        required: ["path", "content"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_live_screen",
      description: "Read active window title, open windows, and visible UI controls with (x,y) coordinates.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "chrome_control",
      description: "Control Chrome: open_url, search, youtube_search, youtube_play (play song/video), new_tab, close_tab, reopen_tab, next_tab, prev_tab, refresh, back, forward, find_in_page, scroll_down, scroll_up, downloads, history, incognito, focus.",
      parameters: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: [
              "open_url", "search", "youtube_search", "youtube_play",
              "new_tab", "close_tab", "reopen_tab", "next_tab", "prev_tab",
              "refresh", "back", "forward", "find_in_page",
              "scroll_down", "scroll_up", "downloads", "history", "incognito", "focus",
            ],
          },
          value: { type: "string", description: "URL, search query, or song name." },
        },
        required: ["action"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "bluestacks_control",
      description: "Control BlueStacks 5 Android emulator: open, list_games, or launch_game (e.g. game_name='any' or 'free fire').",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["open", "list_games", "launch_game"] },
          game_name: { type: "string" },
        },
        required: ["action"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "window_control",
      description: "Focus, minimize, maximize, restore, or close a Windows window.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["focus", "minimize", "maximize", "restore", "close"] },
          title_or_process: { type: "string" },
        },
        required: ["action", "title_or_process"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "click_ui_element",
      description: "Click a visible button/link/tab/field by name.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string" },
          window_title: { type: "string" },
        },
        required: ["name"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "open_app_or_url",
      description: "Open any website URL or Windows app/folder.",
      parameters: { type: "object", properties: { target: { type: "string" } }, required: ["target"] },
    },
  },
  {
    type: "function",
    function: {
      name: "control_pc_input",
      description: "Type text, send keys, mouse_click(x,y), or scroll(delta).",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["type_text", "send_keys", "mouse_click", "scroll"] },
          text: { type: "string" },
          press_enter: { type: "boolean" },
          x: { type: "number" },
          y: { type: "number" },
          delta: { type: "number" },
        },
        required: ["action"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "run_pc_command",
      description: "General Windows PowerShell fallback for ANY OS task not covered by other tools (destructive commands blocked).",
      parameters: { type: "object", properties: { command: { type: "string" } }, required: ["command"] },
    },
  },
  {
    type: "function",
    function: {
      name: "generate_image",
      description: "Generate an image via local ComfyUI or configured multimodal sidecar (runs VRAM handoff first).",
      parameters: {
        type: "object",
        properties: { prompt: { type: "string" }, width: { type: "number" }, height: { type: "number" } },
        required: ["prompt"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "run_category_model",
      description:
        "Execute ANY built-in or user-created custom AI category (e.g. image_gen, video_gen, music_gen, 3d_gen, vision, tts) using its Priority Fallback Chain (Custom API / Async REST / Web-AI CDP / Gradio Space).",
      parameters: {
        type: "object",
        properties: {
          categoryId: { type: "string" },
          prompt: { type: "string" },
          inputUrl: { type: "string" },
        },
        required: ["categoryId", "prompt"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_custom_categories",
      description: "Search or list all built-in and user-created custom AI categories by keyword.",
      parameters: {
        type: "object",
        properties: { query: { type: "string" } },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "generate_video",
      description: "Generate a short video clip via local ComfyUI/worker sidecar (runs VRAM handoff first).",
      parameters: {
        type: "object",
        properties: { prompt: { type: "string" }, frames: { type: "number" } },
        required: ["prompt"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "analyze_document",
      description: "Analyze a document or image using Vision/DocQA model or sidecar.",
      parameters: {
        type: "object",
        properties: { path: { type: "string" }, question: { type: "string" } },
        required: ["path", "question"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "analyze_tabular",
      description: "Analyze a CSV/JSON/Excel tabular dataset using Python/tabular worker.",
      parameters: {
        type: "object",
        properties: { path: { type: "string" }, question: { type: "string" } },
        required: ["path", "question"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "manage_ollama",
      description: "Start Ollama if offline, list models, or pull a model / hf.co/{user}/{repo}:{quant}.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["status", "start", "pull"] },
          model: { type: "string" },
        },
        required: ["action"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "clone_and_run_repo",
      description: "Clone a Git repo, run OSV vulnerability check, install dependencies, and start as a managed background process.",
      parameters: {
        type: "object",
        properties: {
          repoUrl: { type: "string" },
          targetDir: { type: "string" },
        },
        required: ["repoUrl"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "install_software",
      description: "Install Windows software deterministically via WinGet (with HRESULT interpretation) or resumable URL fallback.",
      parameters: {
        type: "object",
        properties: {
          queryOrUrl: { type: "string" },
          silent: { type: "boolean" },
        },
        required: ["queryOrUrl"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "run_powershell",
      description: "Bounded PowerShell executor with timeout, stdout/stderr capture, and automatic secret redaction.",
      parameters: {
        type: "object",
        properties: {
          command: { type: "string" },
          workingDir: { type: "string" },
        },
        required: ["command"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "recycle_bin_delete",
      description: "Safely move a file to the Windows Recycle Bin (never permanent rm -rf; rejects protected system paths).",
      parameters: {
        type: "object",
        properties: { path: { type: "string" } },
        required: ["path"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "uipi_preflight",
      description: "Check whether the foreground window is elevated (High IL) or UAC Secure Desktop is active before GUI input.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "manage_n8n",
      description: "Manage local n8n instance: status, start_local, stop_local, or open_editor.",
      parameters: {
        type: "object",
        properties: { action: { type: "string", enum: ["status", "start_local", "stop_local", "open_editor"] } },
        required: ["action"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "n8n_advise_goal",
      description: "Analyze a user automation goal and return a structured n8n Automation Blueprint with trigger, stages, credentials, and bonus ideas.",
      parameters: {
        type: "object",
        properties: { goal: { type: "string" } },
        required: ["goal"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "n8n_build_workflow",
      description: "Compile, validate, sanitize secrets, and auto-layout a complete n8n workflow JSON for any goal.",
      parameters: {
        type: "object",
        properties: { goal: { type: "string" }, name: { type: "string" } },
        required: ["goal"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "n8n_deploy_workflow",
      description: "Deploy a validated n8n workflow JSON to the configured n8n instance (Tier 2 approval gated).",
      parameters: {
        type: "object",
        properties: { workflow: { type: "object" }, activate: { type: "boolean" } },
        required: ["workflow"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "n8n_delete_workflow",
      description: "Delete an n8n workflow by ID (Tier 2 approval gated).",
      parameters: {
        type: "object",
        properties: { id: { type: "string" } },
        required: ["id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "n8n_diagnose_execution",
      description: "Inspect a failed n8n execution ID, diagnose the root cause, and generate a patched workflow JSON.",
      parameters: {
        type: "object",
        properties: { executionId: { type: "string" } },
        required: ["executionId"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "n8n_trigger_webhook",
      description: "Trigger an n8n Webhook URL with a JSON payload.",
      parameters: {
        type: "object",
        properties: { url: { type: "string" }, payload: { type: "object" } },
        required: ["url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "browser_cdp_launch",
      description: "Launch Chrome or Edge with remote debugging on port 9222 using a persistent AetherOS profile.",
      parameters: {
        type: "object",
        properties: { browser: { type: "string", enum: ["chrome", "edge"] }, startUrl: { type: "string" } },
        required: ["browser"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "browser_cdp_tabs",
      description: "List open tabs in the debug Chrome/Edge browser (port 9222).",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "browser_cdp_action",
      description: "Execute a CDP action on a browser tab: extract_dom, click_selector, type_text, press_key, scroll, evaluate_js, capture_screenshot, read_console_errors, navigate, focus_tab, close_tab.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string" },
          tabId: { type: "string" },
          selector: { type: "string" },
          value: { type: "string" },
        },
        required: ["action"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "browser_run_uivision",
      description: "Launch/trigger a UI.Vision RPA macro inside the debug browser.",
      parameters: {
        type: "object",
        properties: { macro: { type: "string" }, extensionId: { type: "string" } },
        required: ["macro"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "microsoft_pad_generate_or_run",
      description: "Generate a Power Automate Desktop (PAD) Robin Script or trigger a local PAD flow.",
      parameters: {
        type: "object",
        properties: {
          mode: { type: "string", enum: ["generate", "run"] },
          goalOrFlowName: { type: "string" },
          targetUrl: { type: "string" },
        },
        required: ["mode", "goalOrFlowName"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "microsoft_playwright_run",
      description: "Run a Playwright script connected over CDP (http://127.0.0.1:9222) or headless Chromium.",
      parameters: {
        type: "object",
        properties: { name: { type: "string" }, script: { type: "string" } },
        required: ["name", "script"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "n8n_local_cli_import",
      description: "Import a generated workflow JSON directly into local zero-limit n8n via n8n import:workflow CLI.",
      parameters: {
        type: "object",
        properties: { workflow: { type: "object" } },
        required: ["workflow"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "advise_software_for_task",
      description: "Recommend top 3-4 software tools for any goal ranked by Task Fit, Hardware Compatibility, and AetherOS Control Rating (A+/A/B).",
      parameters: {
        type: "object",
        properties: { goal: { type: "string" } },
        required: ["goal"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "resolve_and_install_software",
      description: "Resolve any software name via WinGet, curated official registry, or adware-free official site search, and install/download it (Tier 2 gated).",
      parameters: {
        type: "object",
        properties: { name: { type: "string" } },
        required: ["name"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "save_task_playbook",
      description: "Save a completed multi-step task as a standalone .playbook.json + .md file.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string" },
          description: { type: "string" },
          triggerPhrases: { type: "array", items: { type: "string" } },
        },
        required: ["title"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "match_and_run_playbook",
      description: "Match a user request against saved standalone task playbooks and return its exact verified steps.",
      parameters: {
        type: "object",
        properties: { prompt: { type: "string" } },
        required: ["prompt"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_continuous_task_context",
      description: "Read the active continuous multi-turn task state and next-step suggestions.",
      parameters: { type: "object", properties: {} },
    },
  },
];

async function executePcTool(name: string, args: Record<string, unknown>): Promise<string> {
  try {
    if (name === "manage_ollama") {
      const action = String(args.action ?? "status").toLowerCase();
      const model = String(args.model ?? "").trim();
      const ollamaBase = process.env.OLLAMA_HOST || "http://127.0.0.1:11434";
      let online = false;
      try {
        const r = await fetch(`${ollamaBase}/api/tags`, { signal: AbortSignal.timeout(1500) });
        online = r.ok;
      } catch {
        online = false;
      }
      if (!online && (action === "start" || action === "pull")) {
        const child = spawn("ollama", ["serve"], { detached: true, stdio: "ignore", windowsHide: true });
        child.unref();
        await new Promise((r) => setTimeout(r, 1500));
      }
      if (action === "pull" && model) {
        const r = await fetch(`${ollamaBase}/api/pull`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: model, stream: false }),
          signal: AbortSignal.timeout(25000),
        });
        return JSON.stringify({ ok: r.ok, action, model, status: r.status });
      }
      const tagsResp = await fetch(`${ollamaBase}/api/tags`, { signal: AbortSignal.timeout(2000) }).catch(() => null);
      const tags = tagsResp && tagsResp.ok ? await tagsResp.json() : { models: [] };
      return JSON.stringify({ ok: true, online: Boolean(tagsResp?.ok), models: tags.models ?? [] });
    }

    if (name === "run_powershell") {
      const cmd = String(args.command ?? "").trim();
      const cwd = args.workingDir ? resolvePcPath(String(args.workingDir)) : __dirname;
      if (isProtectedSystemPath(cwd)) return JSON.stringify({ error: "Protected working directory blocked." });
      const out = await new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
        execFile(
          "powershell",
          ["-NoProfile", "-NonInteractive", "-Command", cmd],
          { cwd, timeout: 20000, windowsHide: true },
          (err, stdout, stderr) => {
            resolve({
              code: err && typeof (err as { code?: number }).code === "number" ? (err as { code?: number }).code! : err ? 1 : 0,
              stdout: redactSecrets(String(stdout || "")).slice(0, 4000),
              stderr: redactSecrets(String(stderr || "")).slice(0, 2000),
            });
          },
        );
      });
      return JSON.stringify(out);
    }

    if (name === "install_software") {
      const q = String(args.queryOrUrl ?? "").trim();
      const silent = args.silent !== false;
      if (/^https?:\/\//i.test(q) && /\.(exe|msi)(\?|$)/i.test(q)) {
        const fname = path.basename(new URL(q).pathname) || "installer.exe";
        const dest = path.join(os.homedir(), "Downloads", fname);
        const job: DownloadJob = {
          id: `sw::${fname}`,
          repo: "software",
          filename: fname,
          url: q,
          destPath: dest,
          totalBytes: 0,
          downloadedBytes: 0,
          status: "downloading",
          speedBps: 0,
          useCurlFallback: false,
        };
        downloadJobs.set(job.id, job);
        void runDownloadJob(job);
        return JSON.stringify({ ok: true, mode: "resumable_download", dest });
      }
      const wgArgs = [
        "install",
        "--id",
        q,
        "--exact",
        "--source",
        "winget",
        ...(silent ? ["--silent"] : []),
        "--accept-package-agreements",
        "--accept-source-agreements",
        "--disable-interactivity",
      ];
      const res = await new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
        execFile("winget", wgArgs, { timeout: 60000, windowsHide: true }, (err, stdout, stderr) => {
          const code = err && typeof (err as { code?: number }).code === "number" ? (err as { code?: number }).code! : err ? 1 : 0;
          resolve({ code, stdout: redactSecrets(String(stdout || "")).slice(0, 2500), stderr: redactSecrets(String(stderr || "")).slice(0, 1000) });
        });
      });
      const hex = `0x${(res.code >>> 0).toString(16).toUpperCase()}`;
      const statusHint =
        res.code === 0
          ? "Installed successfully"
          : hex === "0x8A15002B"
            ? "Already installed / no applicable update"
            : hex === "0x8A150014"
              ? "Package not found in WinGet"
              : res.code === 5 || hex === "0x80070005"
                ? "Elevation (UAC) required"
                : `Exit ${res.code} (${hex})`;
      return JSON.stringify({ ...res, hresult: hex, statusHint });
    }

    if (name === "clone_and_run_repo") {
      const repoUrl = String(args.repoUrl ?? "").trim();
      const workspaceRoot = path.join("E:\\ai asistent\\aether-workspaces");
      const repoName = path.basename(repoUrl, ".git").replace(/[^a-zA-Z0-9._-]/g, "_") || "repo";
      const targetDir = args.targetDir ? resolvePcPath(String(args.targetDir)) : path.join(workspaceRoot, repoName);
      if (isProtectedSystemPath(targetDir)) return JSON.stringify({ error: "Protected targetDir blocked." });
      ensureDir(path.dirname(targetDir));
      if (!fs.existsSync(targetDir)) {
        await new Promise<void>((resolve, reject) => {
          execFile("git", ["clone", "--depth", "1", repoUrl, targetDir], { timeout: 60000, windowsHide: true }, (err) =>
            err ? reject(err) : resolve(),
          );
        });
      }
      // Lightweight non-blocking OSV check if package.json exists
      const osvWarnings: string[] = [];
      const pkgPath = path.join(targetDir, "package.json");
      let startCmd: [string, string[]] | null = null;
      if (fs.existsSync(pkgPath)) {
        try {
          const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as {
            dependencies?: Record<string, string>;
            scripts?: Record<string, string>;
          };
          const queries = Object.entries(pkg.dependencies ?? {})
            .slice(0, 20)
            .map(([n, v]) => ({ package: { name: n, ecosystem: "npm" }, version: String(v).replace(/^[^0-9]*/, "") }));
          if (queries.length > 0) {
            const osvResp = await fetch("https://api.osv.dev/v1/querybatch", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ queries }),
              signal: AbortSignal.timeout(4000),
            }).catch(() => null);
            if (osvResp && osvResp.ok) {
              const osvJson = (await osvResp.json()) as { results?: Array<{ vulns?: Array<{ id?: string }> }> };
              (osvJson.results ?? []).forEach((r, idx) => {
                if (r.vulns && r.vulns.length > 0) {
                  osvWarnings.push(`${queries[idx]?.package.name}: ${r.vulns.length} advisory(s)`);
                }
              });
            }
          }
          await new Promise<void>((resolve) => {
            execFile("npm", ["install", "--no-audit", "--no-fund"], { cwd: targetDir, timeout: 90000, windowsHide: true }, () => resolve());
          });
          if (pkg.scripts?.dev) startCmd = ["npm", ["run", "dev"]];
          else if (pkg.scripts?.start) startCmd = ["npm", ["start"]];
        } catch {
          // ignore
        }
      }
      let procId: string | null = null;
      if (startCmd) {
        procId = spawnManagedProcess(repoName, startCmd[0], startCmd[1], targetDir);
      }
      return JSON.stringify({ ok: true, targetDir, osvWarnings, managedProcessId: procId });
    }

    if (name === "recycle_bin_delete") {
      const target = resolvePcPath(String(args.path ?? ""));
      if (isProtectedSystemPath(target) || isBlockedPcPath(target)) {
        return JSON.stringify({ error: `Protected system path cannot be deleted: ${target}` });
      }
      if (!fs.existsSync(target)) return JSON.stringify({ error: `File not found: ${target}` });
      const b64 = Buffer.from(target, "utf8").toString("base64");
      const ps = `Add-Type -AssemblyName Microsoft.VisualBasic; $p = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${b64}')); [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p, 'OnlyErrorDialogs', 'SendToRecycleBin')`;
      await new Promise<void>((resolve, reject) => {
        execFile("powershell", ["-NoProfile", "-Command", ps], { windowsHide: true }, (err) => (err ? reject(err) : resolve()));
      });
      return JSON.stringify({ ok: true, recycled: target });
    }

    if (name === "uipi_preflight") {
      const res = await checkUipiPreflightServer();
      return JSON.stringify(res);
    }

    if (name === "manage_n8n") {
      const action = String(args.action ?? "status") as "status" | "start_local" | "stop_local" | "open_editor";
      const res = await manageN8nAction(action);
      return JSON.stringify(res);
    }

    if (name === "n8n_advise_goal") {
      const goal = String(args.goal ?? "");
      const blueprint = await adviseN8nGoal(goal);
      return JSON.stringify(blueprint);
    }

    if (name === "n8n_build_workflow") {
      const goal = String(args.goal ?? "");
      const wfName = args.name ? String(args.name) : undefined;
      const built = await buildN8nWorkflowForGoal(goal, wfName);
      return JSON.stringify(built);
    }

    if (name === "n8n_deploy_workflow") {
      const wf = (args.workflow ?? {}) as Partial<N8nWorkflow>;
      const { workflow, report } = validateAndLayoutN8nWorkflow(wf);
      const created = await n8nApiFetch<N8nWorkflow>("/api/v1/workflows", {
        method: "POST",
        body: JSON.stringify(workflow),
      });
      if (args.activate && created?.id) {
        await n8nApiFetch(`/api/v1/workflows/${encodeURIComponent(created.id)}/activate`, { method: "POST" }).catch(() => {});
      }
      return JSON.stringify({ ok: true, id: created.id, name: created.name, report });
    }

    if (name === "n8n_delete_workflow") {
      const id = String(args.id ?? "").trim();
      await n8nApiFetch(`/api/v1/workflows/${encodeURIComponent(id)}`, { method: "DELETE" });
      return JSON.stringify({ ok: true, deleted: id });
    }

    if (name === "n8n_diagnose_execution") {
      const executionId = String(args.executionId ?? "").trim();
      const diag = await diagnoseN8nExecution(executionId);
      return JSON.stringify(diag);
    }

    if (name === "n8n_trigger_webhook") {
      const url = String(args.url ?? "").trim();
      const resp = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(args.payload ?? {}),
        signal: AbortSignal.timeout(15000),
      });
      const text = redactSecrets(await resp.text().catch(() => ""));
      return JSON.stringify({ ok: resp.ok, status: resp.status, body: text.slice(0, 2000) });
    }

    if (name === "browser_cdp_launch") {
      const browser = (args.browser === "edge" ? "edge" : "chrome") as DebugBrowserKind;
      return JSON.stringify(await launchCdpBrowser(browser, args.startUrl ? String(args.startUrl) : undefined));
    }

    if (name === "browser_cdp_tabs") {
      return JSON.stringify(await getCdpStatus());
    }

    if (name === "browser_cdp_action") {
      return JSON.stringify(
        await executeCdpAction(
          String(args.action ?? "extract_dom"),
          args.tabId ? String(args.tabId) : undefined,
          args.selector ? String(args.selector) : undefined,
          args.value ? String(args.value) : undefined,
        ),
      );
    }

    if (name === "browser_run_uivision") {
      const macro = String(args.macro ?? "").trim();
      const extId = args.extensionId ? String(args.extensionId) : "gcbalfbdmfieckjlnblleoemohcganoc";
      const url = `chrome-extension://${extId}/${buildUiVisionUrl(macro)}`;
      return JSON.stringify(await executeCdpAction("new_tab", undefined, undefined, url));
    }

    if (name === "microsoft_pad_generate_or_run") {
      const mode = String(args.mode ?? "generate");
      const goalOrFlow = String(args.goalOrFlowName ?? "");
      if (mode === "run") {
        const uri = buildPadRunUri(goalOrFlow);
        await executePcTool("open_app_or_url", { target: uri });
        return JSON.stringify({ ok: true, triggered: uri });
      }
      const script = generatePadRobinScript(goalOrFlow, args.targetUrl ? String(args.targetUrl) : undefined);
      ensureDir(PAD_FLOWS_DIR);
      const file = path.join(PAD_FLOWS_DIR, `pad-${Date.now()}.robin`);
      fs.writeFileSync(file, script, "utf8");
      return JSON.stringify({ ok: true, file, script });
    }

    if (name === "microsoft_playwright_run") {
      return JSON.stringify(await runPlaywrightScript(String(args.name ?? "script"), String(args.script ?? "")));
    }

    if (name === "n8n_local_cli_import") {
      return JSON.stringify(await localCliImportWorkflow((args.workflow ?? {}) as Partial<N8nWorkflow>));
    }

    if (name === "advise_software_for_task") {
      const hw = await detectLiveHardware();
      return JSON.stringify({ recommendations: adviseSoftwareForTask(String(args.goal ?? ""), hw.totalRamGb) });
    }

    if (name === "resolve_and_install_software") {
      const swName = String(args.name ?? "").trim();
      const resolved = resolveSoftwareOfficialSource(swName);
      if (resolved.wingetId) {
        return await executePcTool("install_software", { queryOrUrl: resolved.wingetId, silent: true });
      }
      if (resolved.officialUrl && isSafeOfficialDownloadUrl(resolved.officialUrl)) {
        await executePcTool("open_app_or_url", { target: resolved.officialUrl });
        return JSON.stringify({ ok: true, openedOfficialUrl: resolved.officialUrl, name: resolved.name });
      }
      return JSON.stringify({ ok: false, error: `Could not resolve safe official source for "${swName}".` });
    }

    if (name === "save_task_playbook") {
      const pb = saveStandalonePlaybook(TASK_PLAYBOOKS_DIR, {
        title: String(args.title ?? "Saved Task"),
        description: String(args.description ?? "Reusable AetherOS automation playbook"),
        triggerPhrases: Array.isArray(args.triggerPhrases) ? args.triggerPhrases.map(String) : [String(args.title ?? "")],
        softwareUsed: [],
        parameters: [],
        steps: lastCompletedSteps.slice(0, 20),
      });
      return JSON.stringify({ ok: true, playbook: pb });
    }

    if (name === "match_and_run_playbook") {
      const all = listStandalonePlaybooks(TASK_PLAYBOOKS_DIR);
      const matched = matchSavedPlaybook(String(args.prompt ?? ""), all);
      return JSON.stringify({ matched });
    }

    if (name === "get_continuous_task_context") {
      const st = loadContinuousTaskState(CONTINUOUS_TASKS_FILE);
      return JSON.stringify(st);
    }

    if (name === "list_custom_categories") {
      const q = String(args.query ?? "").trim().toLowerCase();
      const all = getAllCategories(loadCustomRegistry());
      const filtered = q
        ? all.filter((c) => `${c.id} ${c.name} ${c.description}`.toLowerCase().includes(q))
        : all;
      return JSON.stringify(filtered.slice(0, 40));
    }

    if (name === "run_category_model") {
      const catId = String(args.categoryId ?? "assistant").trim();
      const pText = String(args.prompt ?? "").trim();
      const inUrl = typeof args.inputUrl === "string" ? args.inputUrl.trim() : undefined;
      const out = await executeCategoryWithFallback(catId, pText, inUrl);
      return JSON.stringify(out);
    }

    if (name === "generate_image" || name === "generate_video") {
      const cat: AiCategoryId = name === "generate_image" ? "image_gen" : "video_gen";
      const customProf = getActiveCustomProfile(cat);
      if (customProf && customProf.baseUrl) {
        const endpoint = buildProviderEndpoint(customProf, name === "generate_image" ? "image" : "video");
        const headers = buildProviderHeaders(customProf);
        const payload =
          customProf.protocol === "fal"
            ? { prompt: String(args.prompt ?? "") }
            : customProf.protocol === "replicate"
              ? { version: customProf.modelId, input: { prompt: String(args.prompt ?? "") } }
              : { model: customProf.modelId, prompt: String(args.prompt ?? ""), n: 1 };
        try {
          const r = await fetch(endpoint, {
            method: "POST",
            headers,
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(25000),
          });
          const rawTxt = await r.text().catch(() => "");
          if (!r.ok) {
            return JSON.stringify({ error: redactSecrets(`Custom ${cat} (${customProf.name}) HTTP ${r.status}: ${rawTxt.slice(0, 240)}`) });
          }
          return JSON.stringify({ status: "completed", provider: customProf.name, model: customProf.modelId, response: rawTxt.slice(0, 600) });
        } catch (err) {
          return JSON.stringify({ error: redactSecrets(err instanceof Error ? err.message : "Custom generation failed") });
        }
      }
      await vramHandoffToHeavyWorker();
      const comfyUrl = process.env.COMFYUI_URL || "http://127.0.0.1:8188";
      try {
        const probe = await fetch(`${comfyUrl}/system_stats`, { signal: AbortSignal.timeout(1500) });
        if (!probe.ok) {
          return JSON.stringify({ status: "sidecar_unavailable", message: `ComfyUI at ${comfyUrl} returned HTTP ${probe.status}.` });
        }
        return JSON.stringify({ status: "queued", worker: comfyUrl, action: name, prompt: args.prompt });
      } catch {
        return JSON.stringify({ status: "sidecar_unavailable", message: `Local ComfyUI (${comfyUrl}) is not running. Start ComfyUI or configure a Custom ${cat} API in Model Hub.` });
      }
    }
    if (name === "analyze_document" || name === "analyze_tabular") {
      const cat: AiCategoryId = name === "analyze_document" ? "vision" : "tabular_robotics";
      const customProf = getActiveCustomProfile(cat);
      const target = resolvePcPath(String(args.path ?? ""));
      if (isBlockedPcPath(target)) return JSON.stringify({ error: "Access to system/secret path is blocked." });
      if (customProf && customProf.baseUrl) {
        const endpoint = buildProviderEndpoint(customProf, name === "analyze_document" ? "vision" : "tabular");
        const headers = buildProviderHeaders(customProf);
        return JSON.stringify({
          status: "ready",
          tool: name,
          provider: customProf.name,
          model: customProf.modelId,
          endpoint,
          hasAuth: Boolean(headers.Authorization || headers["x-api-key"]),
          path: target,
          question: args.question,
        });
      }
      return JSON.stringify({ status: "ready", tool: name, path: target, question: args.question });
    }
    if (name === "list_directory") {
      const target = resolvePcPath(String(args.path ?? "downloads"));
      if (isBlockedPcPath(target)) return JSON.stringify({ error: "Access to system/secret path is blocked." });
      if (!fs.existsSync(target)) return JSON.stringify({ error: `Folder not found: ${target}` });
      const now = new Date();
      const pad2 = (n: number) => String(n).padStart(2, "0");
      const toLocalDate = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
      const todayLocal = toLocalDate(now);
      const allEntries = fs.readdirSync(target, { withFileTypes: true }).map((d) => {
        const full = path.join(target, d.name);
        let size = 0;
        let mtimeMs = 0;
        let modifiedLocal = "";
        let isToday = false;
        try {
          const st = fs.statSync(full);
          size = st.size;
          mtimeMs = st.mtimeMs;
          const ld = toLocalDate(st.mtime);
          isToday = ld === todayLocal;
          modifiedLocal = `${ld} ${pad2(st.mtime.getHours())}:${pad2(st.mtime.getMinutes())}`;
        } catch {
          // ignore stat errors
        }
        return {
          name: d.name,
          type: d.isDirectory() ? "dir" : "file",
          size_bytes: size,
          modified_local: modifiedLocal,
          is_today: isToday,
          _mtimeMs: mtimeMs,
        };
      });
      allEntries.sort((a, b) => b._mtimeMs - a._mtimeMs);
      const entries = allEntries.slice(0, 80).map(({ _mtimeMs: _m, ...rest }) => rest);
      lastListedFiles = entries.map((e) => ({
        name: e.name,
        fullPath: path.join(target, e.name),
        modifiedAt: e.modified_local,
      }));
      return JSON.stringify({ path: target, today_local: todayLocal, total_count: allEntries.length, entries });
    }

    if (name === "read_file_text") {
      const target = resolveFuzzyFile(String(args.path ?? ""));
      if (isBlockedPcPath(target)) return JSON.stringify({ error: "Access to system/secret path is blocked." });
      if (!fs.existsSync(target)) return JSON.stringify({ error: `File not found: ${target}` });
      const raw = fs.readFileSync(target, "utf8");
      const truncated = raw.length > 24000;
      return JSON.stringify({ path: target, truncated, content: raw.slice(0, 24000) });
    }

    if (name === "write_or_edit_file") {
      const target = resolvePcPath(String(args.path ?? ""));
      if (isBlockedPcPath(target)) return JSON.stringify({ error: "Writing to system/secret path is blocked." });
      const content = String(args.content ?? "");
      const mode = String(args.mode ?? "overwrite").toLowerCase();
      let undoEntryId: string | null = null;
      try {
        const u = snapshotBeforeWrite(target, AETHER_UNDO_DIR, UNDO_MANIFEST_FILE);
        undoEntryId = u.id;
      } catch (err) {
        return JSON.stringify({ error: err instanceof Error ? err.message : "Snapshot failed" });
      }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      if (mode === "append") {
        fs.appendFileSync(target, content, "utf8");
      } else {
        fs.writeFileSync(target, content, "utf8");
      }
      return JSON.stringify({ ok: true, path: target, mode, undoEntryId, bytes: Buffer.byteLength(content, "utf8") });
    }

    if (name === "read_live_screen") {
      const psScript = `
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public class WinScreenHelper {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
}
"@
$hwnd = [WinScreenHelper]::GetForegroundWindow()
$sb = New-Object System.Text.StringBuilder 512
[void][WinScreenHelper]::GetWindowText($hwnd, $sb, 512)
$pidOut = 0
[void][WinScreenHelper]::GetWindowThreadProcessId($hwnd, [ref]$pidOut)
$procName = (Get-Process -Id $pidOut -ErrorAction SilentlyContinue).ProcessName
$openWins = Get-Process | Where-Object { $_.MainWindowTitle -ne "" } | Select-Object -First 15 ProcessName, MainWindowTitle
$controls = @()
try {
  $el = [System.Windows.Automation.AutomationElement]::FromHandle($hwnd)
  if ($el) {
    $cond = [System.Windows.Automation.Condition]::TrueCondition
    $all = $el.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond)
    for ($i = 0; $i -lt [Math]::Min($all.Count, 120); $i++) {
      $c = $all[$i]
      $n = $c.Current.Name
      if ($n -and $n.Trim().Length -gt 0 -and $controls.Count -lt 35) {
        $rect = $c.Current.BoundingRectangle
        $xy = ""
        if (-not [double]::IsInfinity($rect.Width) -and $rect.Width -gt 0 -and $rect.Height -gt 0) {
          $cx = [int]($rect.Left + $rect.Width / 2)
          $cy = [int]($rect.Top + $rect.Height / 2)
          $xy = " @($cx,$cy)"
        }
        $controls += "$($c.Current.ControlType.ProgrammaticName.Replace('ControlType.','')): $($n.Trim())$xy"
      }
    }
  }
} catch {}
@{
  foreground_title = $sb.ToString()
  foreground_process = $procName
  open_windows = $openWins
  visible_controls = $controls
} | ConvertTo-Json -Depth 4 -Compress
`;
      const out = execFileSync("powershell", ["-NoProfile", "-Command", psScript], {
        encoding: "utf8",
        timeout: 9000,
      }).trim();
      return out || JSON.stringify({ error: "Empty screen snapshot" });
    }

    if (name === "chrome_control") {
      const action = String(args.action ?? "").trim();
      const value = String(args.value ?? "").trim();
      const focusChromePs = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class ChromeFocus {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
}
"@
$p = Get-Process chrome -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if (-not $p) {
  Start-Process "chrome.exe"
  Start-Sleep -Milliseconds 900
  $p = Get-Process chrome -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
}
if ($p) {
  if ([ChromeFocus]::IsIconic($p.MainWindowHandle)) { [void][ChromeFocus]::ShowWindow($p.MainWindowHandle, 9) }
  [void][ChromeFocus]::SetForegroundWindow($p.MainWindowHandle)
  Start-Sleep -Milliseconds 120
}
`;
      if (action === "open_url" || action === "search" || action === "youtube_search" || action === "youtube_play") {
        let url = value;
        if (action === "search") {
          url = `https://www.google.com/search?q=${encodeURIComponent(value)}`;
        } else if (action === "youtube_search") {
          url = `https://www.youtube.com/results?search_query=${encodeURIComponent(value)}`;
        } else if (action === "youtube_play") {
          const query = value || "dj hindi song";
          url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
          try {
            const ytResp = await fetch(url, {
              headers: {
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
              },
              signal: AbortSignal.timeout(5000),
            });
            if (ytResp.ok) {
              const html = await ytResp.text();
              const m = html.match(/"videoRenderer":\{"videoId":"([a-zA-Z0-9_-]{11})"/) ||
                html.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
              if (m?.[1]) {
                url = `https://www.youtube.com/watch?v=${m[1]}&autoplay=1`;
              }
            }
          } catch {
            // Fall back to YouTube search results URL
          }
        } else if (url && !/^https?:\/\//i.test(url)) {
          url = url.includes(".") ? `https://${url}` : `https://www.${url.toLowerCase().replace(/\s+/g, "")}.com`;
        }
        if (!url) return JSON.stringify({ error: "Missing URL or search query" });
        execFileSync(
          "powershell",
          ["-NoProfile", "-Command", `Start-Process "chrome.exe" -ArgumentList '${url.replace(/'/g, "''")}'`],
          { encoding: "utf8", timeout: 6000 },
        );
        return JSON.stringify({ ok: true, action, url });
      }
      if (action === "focus") {
        execFileSync("powershell", ["-NoProfile", "-Command", focusChromePs], { encoding: "utf8", timeout: 6000 });
        return JSON.stringify({ ok: true, action });
      }
      const keyMap: Record<string, string> = {
        new_tab: "^t",
        close_tab: "^w",
        reopen_tab: "^+t",
        next_tab: "^{TAB}",
        prev_tab: "^+{TAB}",
        refresh: "{F5}",
        back: "%{LEFT}",
        forward: "%{RIGHT}",
        scroll_down: "{PGDN}",
        scroll_up: "{PGUP}",
        downloads: "^j",
        history: "^h",
        incognito: "^+n",
      };
      if (action === "find_in_page") {
        const b64 = Buffer.from(value, "utf8").toString("base64");
        const ps = `${focusChromePs}
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.SendKeys]::SendWait('^f')
Start-Sleep -Milliseconds 120
$txt = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${b64}'))
[System.Windows.Forms.Clipboard]::SetText($txt)
[System.Windows.Forms.SendKeys]::SendWait('^v{ENTER}')
`;
        execFileSync("powershell", ["-NoProfile", "-STA", "-Command", ps], { encoding: "utf8", timeout: 7000 });
        return JSON.stringify({ ok: true, action, query: value });
      }
      const keys = keyMap[action];
      if (!keys) return JSON.stringify({ error: `Unknown chrome_control action: ${action}` });
      const ps = `${focusChromePs}
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.SendKeys]::SendWait('${keys}')
`;
      execFileSync("powershell", ["-NoProfile", "-STA", "-Command", ps], { encoding: "utf8", timeout: 7000 });
      return JSON.stringify({ ok: true, action, keys });
    }

    if (name === "window_control") {
      const action = String(args.action ?? "focus").trim();
      const query = String(args.title_or_process ?? "").trim().replace(/'/g, "''");
      if (!query) return JSON.stringify({ error: "Missing title_or_process" });
      const ps = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class WinCtrl {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
}
"@
$p = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and ($_.ProcessName -like '*${query}*' -or $_.MainWindowTitle -like '*${query}*') } | Select-Object -First 1
if (-not $p) { Write-Output '{"error":"Window not found"}'; exit 0 }
$h = $p.MainWindowHandle
switch ('${action}') {
  'focus'    { [void][WinCtrl]::ShowWindow($h, 9); [void][WinCtrl]::SetForegroundWindow($h) }
  'minimize' { [void][WinCtrl]::ShowWindow($h, 6) }
  'maximize' { [void][WinCtrl]::ShowWindow($h, 3); [void][WinCtrl]::SetForegroundWindow($h) }
  'restore'  { [void][WinCtrl]::ShowWindow($h, 9); [void][WinCtrl]::SetForegroundWindow($h) }
  'close'    { $null = $p.CloseMainWindow() }
}
@{ ok = $true; action = '${action}'; process = $p.ProcessName; title = $p.MainWindowTitle } | ConvertTo-Json -Compress
`;
      const out = execFileSync("powershell", ["-NoProfile", "-Command", ps], { encoding: "utf8", timeout: 6000 }).trim();
      return out || JSON.stringify({ ok: true, action });
    }

    if (name === "click_ui_element") {
      const elName = String(args.name ?? "").trim().replace(/'/g, "''");
      const winTitle = String(args.window_title ?? "").trim().replace(/'/g, "''");
      if (!elName) return JSON.stringify({ error: "Missing element name" });
      const ps = `
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class UiaClick {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, int dwExtraInfo);
}
"@
$hwnd = [UiaClick]::GetForegroundWindow()
if ('${winTitle}' -ne '') {
  $p = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and ($_.MainWindowTitle -like '*${winTitle}*' -or $_.ProcessName -like '*${winTitle}*') } | Select-Object -First 1
  if ($p) { $hwnd = $p.MainWindowHandle; [void][UiaClick]::SetForegroundWindow($hwnd); Start-Sleep -Milliseconds 120 }
}
$root = [System.Windows.Automation.AutomationElement]::FromHandle($hwnd)
$all = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
$target = $null
for ($i = 0; $i -lt $all.Count; $i++) {
  $c = $all[$i]
  $cn = $c.Current.Name
  if ($cn -and $cn.Trim() -ieq '${elName}' -and $c.Current.ControlType -eq [System.Windows.Automation.ControlType]::Button) { $target = $c; break }
}
if (-not $target) {
  for ($i = 0; $i -lt $all.Count; $i++) {
    $c = $all[$i]
    if ($c.Current.Name -and $c.Current.Name -like '*${elName}*') { $target = $c; break }
  }
}
if (-not $target) { Write-Output '{"error":"UI element not found"}'; exit 0 }
$invoked = $false
try {
  $pat = $target.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
  if ($pat) { $pat.Invoke(); $invoked = $true }
} catch {}
if (-not $invoked) {
  $r = $target.Current.BoundingRectangle
  if (-not [double]::IsInfinity($r.Width) -and $r.Width -gt 0) {
    $cx = [int]($r.Left + $r.Width / 2); $cy = [int]($r.Top + $r.Height / 2)
    [void][UiaClick]::SetCursorPos($cx, $cy)
    Start-Sleep -Milliseconds 40
    [UiaClick]::mouse_event(0x02, 0, 0, 0, 0)
    [UiaClick]::mouse_event(0x04, 0, 0, 0, 0)
    $invoked = $true
  }
}
@{ ok = $invoked; clicked = $target.Current.Name } | ConvertTo-Json -Compress
`;
      const out = execFileSync("powershell", ["-NoProfile", "-Command", ps], { encoding: "utf8", timeout: 8000 }).trim();
      return out || JSON.stringify({ error: "Click failed" });
    }

    if (name === "bluestacks_control") {
      const action = String(args.action ?? "open").trim();
      const gameName = String(args.game_name ?? "").trim();
      const hdPlayer = "C:\\Program Files\\BlueStacks_nxt\\HD-Player.exe";
      const hdAdb = "C:\\Program Files\\BlueStacks_nxt\\HD-Adb.exe";
      if (!fs.existsSync(hdPlayer)) {
        return JSON.stringify({ error: "BlueStacks 5 (HD-Player.exe) is not installed at C:\\Program Files\\BlueStacks_nxt\\." });
      }
      if (action === "open") {
        execFileSync("powershell", ["-NoProfile", "-Command", `Start-Process '${hdPlayer}'`], {
          encoding: "utf8",
          timeout: 7000,
        });
        return JSON.stringify({ ok: true, opened: "BlueStacks 5" });
      }

      // Helper to find an online BlueStacks ADB device (e.g. emulator-5554) and list 3rd-party packages
      const psAdb = `
$conf = "C:\\ProgramData\\BlueStacks_nxt\\bluestacks.conf"
$port = "5555"
if (Test-Path $conf) {
  $line = Select-String -Path $conf -Pattern 'status\\.adb_port="(\\d+)"' | Select-Object -First 1
  if ($line) { $port = $line.Matches[0].Groups[1].Value }
}
$p = Get-Process HD-Player -ErrorAction SilentlyContinue
if (-not $p) {
  Start-Process '${hdPlayer}'
  Start-Sleep -Seconds 5
}
if (Test-Path '${hdAdb}') {
  $devLines = & '${hdAdb}' devices 2>&1
  $onlineDev = ($devLines | Where-Object { $_ -match '^(\\S+)\\s+device$' } | ForEach-Object { $Matches[1] } | Select-Object -First 1)
  if (-not $onlineDev) {
    & '${hdAdb}' connect "127.0.0.1:$port" 2>&1 | Out-Null
    $devLines = & '${hdAdb}' devices 2>&1
    $onlineDev = ($devLines | Where-Object { $_ -match '^(\\S+)\\s+device$' } | ForEach-Object { $Matches[1] } | Select-Object -First 1)
  }
  if ($onlineDev) {
    $pkgs = & '${hdAdb}' -s $onlineDev shell pm list packages -3 2>&1
    if ($LASTEXITCODE -eq 0 -and $pkgs) {
      $list = ($pkgs -split "\`n") | ForEach-Object { $_.Replace("package:", "").Trim() } | Where-Object { $_ -ne "" }
      @{ ok = $true; device = $onlineDev; packages = $list } | ConvertTo-Json -Compress
      exit 0
    }
  }
  @{ ok = $false; error = "ADB_DISABLED_OR_BOOTING" } | ConvertTo-Json -Compress
} else {
  @{ ok = $false; error = "HD-Adb.exe not found" } | ConvertTo-Json -Compress
}
`;
      const rawOut = execFileSync("powershell", ["-NoProfile", "-Command", psAdb], {
        encoding: "utf8",
        timeout: 15000,
      }).trim();
      if (action === "list_games") {
        return rawOut || JSON.stringify({ ok: false, error: "Could not query BlueStacks games" });
      }
      if (action === "launch_game") {
        let parsed: { ok?: boolean; device?: string; packages?: string[]; error?: string } = {};
        try {
          parsed = JSON.parse(rawOut);
        } catch {
          return JSON.stringify({ ok: false, error: rawOut });
        }
        if (!parsed.ok || !parsed.packages || parsed.packages.length === 0) {
          return JSON.stringify({
            ok: false,
            bluestacks_opened: true,
            error:
              parsed.error === "ADB_DISABLED_OR_BOOTING"
                ? "BlueStacks 5 is open, but ADB is disabled or BlueStacks is still booting. Enable Settings -> Advanced -> Android debug bridge (ADB) in BlueStacks to launch games by voice."
                : "No user-installed games found in BlueStacks.",
          });
        }
        const q = gameName.toLowerCase().replace(/\s+/g, "");
        const utilityRe = /(verifier|safetycore|shizuku|apptoapk|continuousrecorder|aihub|secure\.space|epicgames\.portal|k2tap)/i;
        const gamePkgs = parsed.packages.filter((pkg) => !utilityRe.test(pkg));
        const pool = gamePkgs.length > 0 ? gamePkgs : parsed.packages;
        const matchPkg =
          !q || q === "any" || q === "anygame" || q === "game"
            ? pool[0]
            : parsed.packages.find((pkg) => pkg.toLowerCase().includes(q)) || pool[0];
        const dev = parsed.device || "emulator-5554";
        execFileSync(
          "powershell",
          [
            "-NoProfile",
            "-Command",
            `& '${hdAdb}' -s '${dev.replace(/'/g, "''")}' shell monkey -p '${matchPkg.replace(/'/g, "''")}' -c android.intent.category.LAUNCHER 1`,
          ],
          { encoding: "utf8", timeout: 10000 },
        );
        return JSON.stringify({ ok: true, launched_package: matchPkg, device: dev });
      }
      return JSON.stringify({ error: `Unknown bluestacks_control action: ${action}` });
    }

    if (name === "open_app_or_url") {
      const raw = String(args.target ?? "").trim();
      if (!raw) return JSON.stringify({ error: "Empty target" });
      let target = raw;
      const lower = raw.toLowerCase();
      const siteAliases: Record<string, string> = {
        facebook: "https://www.facebook.com",
        fb: "https://www.facebook.com",
        youtube: "https://www.youtube.com",
        yt: "https://www.youtube.com",
        instagram: "https://www.instagram.com",
        insta: "https://www.instagram.com",
        linkedin: "https://www.linkedin.com",
        gmail: "https://mail.google.com",
        google: "https://www.google.com",
        whatsapp: "https://web.whatsapp.com",
        github: "https://github.com",
        twitter: "https://x.com",
        x: "https://x.com",
        chatgpt: "https://chatgpt.com",
        amazon: "https://www.amazon.in",
        flipkart: "https://www.flipkart.com",
        netflix: "https://www.netflix.com",
        spotify: "https://open.spotify.com",
        telegram: "https://web.telegram.org",
        reddit: "https://www.reddit.com",
        wikipedia: "https://www.wikipedia.org",
        canva: "https://www.canva.com",
        notion: "https://www.notion.so",
        drive: "https://drive.google.com",
        "google drive": "https://drive.google.com",
        maps: "https://maps.google.com",
        "google maps": "https://maps.google.com",
        settings: "ms-settings:",
      };
      const appAliases: Record<string, string> = {
        bluestacks: "C:\\Program Files\\BlueStacks_nxt\\HD-Player.exe",
        bluestack: "C:\\Program Files\\BlueStacks_nxt\\HD-Player.exe",
        vlustack: "C:\\Program Files\\BlueStacks_nxt\\HD-Player.exe",
        "blue stack": "C:\\Program Files\\BlueStacks_nxt\\HD-Player.exe",
        "blue stacks": "C:\\Program Files\\BlueStacks_nxt\\HD-Player.exe",
        "vs code": "code",
        vscode: "code",
        "visual studio code": "code",
        "file explorer": "explorer",
        "my computer": "explorer",
        calculator: "calc",
        paint: "mspaint",
        "command prompt": "cmd",
        terminal: "wt",
        "task manager": "taskmgr",
        "control panel": "control",
      };
      if (lower === "downloads" || lower === "desktop" || lower === "documents") {
        target = resolvePcPath(raw);
      } else if (appAliases[lower]) {
        target = appAliases[lower];
      } else if (siteAliases[lower]) {
        target = siteAliases[lower];
      } else {
        const fuzzyApp = fuzzyMatchKey(lower, Object.keys(appAliases));
        const fuzzySite = fuzzyMatchKey(lower, Object.keys(siteAliases));
        if (fuzzyApp) {
          target = appAliases[fuzzyApp];
        } else if (fuzzySite) {
          target = siteAliases[fuzzySite];
        } else if (!/^https?:\/\//i.test(raw) && !raw.includes(":") && !raw.includes("\\") && /\.[a-z]{2,}$/i.test(raw)) {
          target = `https://${raw}`;
        } else if (
          !raw.includes(".") &&
          !raw.includes(":") &&
          !raw.includes("\\") &&
          !/^(notepad|calc|mspaint|cmd|powershell|explorer|chrome|msedge|firefox|code|taskmgr|control|wt|winword|excel|powerpnt)$/i.test(lower)
        ) {
          // Try installed Windows Start Menu apps before assuming a .com website
          try {
            const startAppOut = execFileSync(
              "powershell",
              [
                "-NoProfile",
                "-Command",
                `$a = Get-StartApps | Where-Object { $_.Name -like '*${raw.replace(/'/g, "''")}*' } | Select-Object -First 1; if ($a) { $a.AppID }`,
              ],
              { encoding: "utf8", timeout: 5000 },
            ).trim();
            target = startAppOut ? `shell:AppsFolder\\${startAppOut}` : `https://www.${lower.replace(/\s+/g, "")}.com`;
          } catch {
            target = `https://www.${lower.replace(/\s+/g, "")}.com`;
          }
        }
      }
      const escaped = target.replace(/'/g, "''");
      const ps = `
try {
  Start-Process '${escaped}' -ErrorAction Stop
} catch {
  $app = Get-StartApps | Where-Object { $_.Name -like '*${raw.replace(/'/g, "''")}*' } | Select-Object -First 1
  if ($app) {
    Start-Process "shell:AppsFolder\\$($app.AppID)"
  } else {
    cmd /c start "" "${raw.replace(/"/g, "")}"
  }
}
`;
      execFileSync("powershell", ["-NoProfile", "-Command", ps], {
        encoding: "utf8",
        timeout: 7000,
      });
      return JSON.stringify({ ok: true, opened: target, verified: true });
    }

    if (name === "control_pc_input") {
      const action = String(args.action ?? "").trim();
      const text = String(args.text ?? "");
      const pressEnter = Boolean(args.press_enter);
      if (action === "type_text") {
        const b64 = Buffer.from(text, "utf8").toString("base64");
        const enterCmd = pressEnter ? "\nStart-Sleep -Milliseconds 60\n[System.Windows.Forms.SendKeys]::SendWait('{ENTER}')" : "";
        const ps = `
Add-Type -AssemblyName System.Windows.Forms
$txt = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${b64}'))
[System.Windows.Forms.Clipboard]::SetText($txt)
Start-Sleep -Milliseconds 80
[System.Windows.Forms.SendKeys]::SendWait('^v')${enterCmd}
`;
        execFileSync("powershell", ["-NoProfile", "-STA", "-Command", ps], { encoding: "utf8", timeout: 6000 });
        return JSON.stringify({ ok: true, action, typed_chars: text.length, press_enter: pressEnter });
      }
      if (action === "send_keys") {
        const ps = `
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.SendKeys]::SendWait('${text.replace(/'/g, "''")}')
`;
        execFileSync("powershell", ["-NoProfile", "-STA", "-Command", ps], { encoding: "utf8", timeout: 6000 });
        return JSON.stringify({ ok: true, action, keys: text });
      }
      if (action === "mouse_click") {
        const x = Math.round(Number(args.x ?? 0));
        const y = Math.round(Number(args.y ?? 0));
        const ps = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class MouseHelper {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, int dwExtraInfo);
}
"@
[MouseHelper]::SetCursorPos(${x}, ${y})
Start-Sleep -Milliseconds 40
[MouseHelper]::mouse_event(0x02, 0, 0, 0, 0)
[MouseHelper]::mouse_event(0x04, 0, 0, 0, 0)
`;
        execFileSync("powershell", ["-NoProfile", "-Command", ps], { encoding: "utf8", timeout: 6000 });
        return JSON.stringify({ ok: true, action, x, y });
      }
      if (action === "scroll") {
        const delta = Math.round(Number(args.delta ?? -300));
        const ps = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class ScrollHelper {
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, int dwExtraInfo);
}
"@
[ScrollHelper]::mouse_event(0x0800, 0, 0, [uint32]([int32](${delta})), 0)
`;
        execFileSync("powershell", ["-NoProfile", "-Command", ps], { encoding: "utf8", timeout: 6000 });
        return JSON.stringify({ ok: true, action, delta });
      }
      return JSON.stringify({ error: `Unknown control_pc_input action: ${action}` });
    }

    if (name === "run_pc_command") {
      const cmd = String(args.command ?? "").trim();
      if (!cmd) return JSON.stringify({ error: "Empty command" });
      if (BLOCKED_CMD_PATTERNS.some((re) => re.test(cmd))) {
        return JSON.stringify({ error: "Destructive command blocked for safety." });
      }
      const out = execFileSync("powershell", ["-NoProfile", "-Command", cmd], {
        encoding: "utf8",
        timeout: 10000,
      });
      return JSON.stringify({ ok: true, stdout: out.slice(0, 6000) });
    }

    return JSON.stringify({ error: `Unknown tool: ${name}` });
  } catch (err) {
    return JSON.stringify({
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

// Assistant chat proxy -> Groq (openai/gpt-oss-120b with qwen/qwen3.8-27b fallback + PC tools)
app.post(
  "/api/assistant/chat",
  express.json({ limit: "1mb" }),
  async (req: Request, res: Response) => {
    const cfg = getRuntimeConfig();
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawPrompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    const prompt = normalizeVoicePrompt(rawPrompt);

    if (agentKillSwitchHalted) {
      res.status(423).json({
        error: "Emergency Kill Switch active (USER_CONTROL). Resume Autonomous Engine to continue.",
        code: "USER_CONTROL",
      });
      return;
    }

    if (pendingPlaybookOffer && isPlaybookSaveConfirm(prompt)) {
      const offer = pendingPlaybookOffer;
      pendingPlaybookOffer = null;
      const saved = saveStandalonePlaybook(TASK_PLAYBOOKS_DIR, {
        title: offer.title,
        description: offer.description,
        triggerPhrases: offer.triggerPhrases,
        softwareUsed: offer.softwareUsed,
        parameters: [],
        steps: offer.steps,
      });
      res.json({
        reply: `Saved standalone Playbook file: ${saved.slug}.playbook.json`,
        model: "playbook-vault",
        savedPlaybook: saved,
        preferredLanguage: savedPrefsFallback(body.preferredLanguage),
      });
      return;
    }
    if (pendingPlaybookOffer && isPlaybookSaveDecline(prompt)) {
      pendingPlaybookOffer = null;
      res.json({
        reply: "Okay, skipped saving playbook.",
        model: "playbook-vault",
        preferredLanguage: savedPrefsFallback(body.preferredLanguage),
      });
      return;
    }

    const contState = loadContinuousTaskState(CONTINUOUS_TASKS_FILE);
    const contContext = formatContinuousTaskContext(contState);
    const allPlaybooks = listStandalonePlaybooks(TASK_PLAYBOOKS_DIR);
    const matchedPlaybookHit = matchSavedPlaybook(prompt, allPlaybooks);
    if (matchedPlaybookHit) {
      updateStandalonePlaybookRunStats(TASK_PLAYBOOKS_DIR, matchedPlaybookHit.playbook.slug);
    }

    if (pendingApproval && isApprovalUtterance(prompt)) {
      const approved = pendingApproval;
      pendingApproval = null;
      const result = await executePcTool(approved.toolName, approved.args);
      res.json({
        reply: `Approved and executed ${approved.toolName}.`,
        model: "safety-gate",
        toolsUsed: [approved.toolName],
        planSteps: [{ step: 1, title: `Executed ${approved.toolName}`, status: "done", detail: result.slice(0, 180) }],
        preferredLanguage: savedPrefsFallback(body.preferredLanguage),
      });
      return;
    }

    if (!prompt) {
      res.status(400).json({
        error: "Please type a message before sending.",
        code: "empty_prompt",
      });
      return;
    }

    if (prompt.length > 8000) {
      res.status(400).json({
        error: "Message is too long (maximum 8,000 characters).",
        code: "prompt_too_long",
      });
      return;
    }

    const activeProfileAssistant = getActiveCustomProfile("assistant");
    const customAi = loadCustomAiConfig();
    const customChatReady = customAi.chat.enabled && customAi.chat.baseUrl.length > 0 && customAi.chat.model.length > 0;
    const reqProvider = typeof body.provider === "string" ? body.provider.trim() : "";
    const reqBaseUrl = typeof body.baseUrl === "string" ? body.baseUrl.trim() : "";
    const reqApiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
    const reqModel = typeof body.model === "string" ? body.model.trim() : "";
    const effectiveGroqKey =
      cfg.groqApiKey ||
      ((reqProvider === "groq" || reqBaseUrl.includes("api.groq.com") || reqApiKey.startsWith("gsk_")) ? reqApiKey : "");
    const reqFallbackReady = Boolean(reqBaseUrl && reqModel && (reqApiKey || reqBaseUrl.includes("127.0.0.1") || reqBaseUrl.includes("localhost")));

    if (!effectiveGroqKey && !customChatReady && !reqFallbackReady && !activeProfileAssistant) {
      res.status(503).json({
        error:
          "Missing API Key: Neither GROQ_API_KEY nor a Custom Chat AI provider is configured. Enter your Groq API key (gsk_...) or activate a Custom API profile in Settings & Vault.",
        code: "missing_api_key",
      });
      return;
    }

    const savedPrefs = loadVoicePrefs();
    const detectedLang = detectLanguageSwitch(prompt);
    const reqLock =
      body.languageLock === "hi" || body.languageLock === "gu" || body.languageLock === "en" || body.languageLock === "auto"
        ? body.languageLock
        : null;
    const reqLang =
      body.preferredLanguage === "hi" || body.preferredLanguage === "gu" || body.preferredLanguage === "en"
        ? body.preferredLanguage
        : null;
    const preferredLanguage: "en" | "hi" | "gu" =
      detectedLang ??
      (reqLock && reqLock !== "auto" ? reqLock : null) ??
      reqLang ??
      savedPrefs.preferredLanguage ??
      "en";
    if (detectedLang && detectedLang !== savedPrefs.preferredLanguage) {
      writeJsonAtomic(VOICE_PREFS_FILE, { ...savedPrefs, preferredLanguage: detectedLang });
    }
    const langLabel =
      preferredLanguage === "hi" ? "Hindi" : preferredLanguage === "gu" ? "Gujarati" : "English";
    const userWantsMusicOrYouTube =
      (/\b(youtube|yt|gaana|gana|lofi|bhajan|spotify)\b/i.test(prompt) ||
        /\bplay\s+(a\s+|any\s+|some\s+)?(song|songs|music|video|track|dj)\b/i.test(prompt)) &&
      !/\b(don't|do not|not|never|stop|mat|nahi)\s+(play|open)\b/i.test(prompt);

    const budgetedCats = buildBudgetedCategoryContext(loadCustomRegistry(), prompt, 12);
    const catCatalogSummary = budgetedCats.summary;

    const history = sanitizeHistory(body.history);
    const systemPrompt =
      typeof body.systemPrompt === "string" && body.systemPrompt.trim()
        ? body.systemPrompt.trim().slice(0, 2000)
        : `You are AetherOS, a multilingual personal assistant (Windows PC, Chrome, and Android/BlueStacks).
Always reply in the language the user requests or speaks (Hindi, Gujarati, or English, or any custom language). NEVER refuse Hindi or Gujarati and NEVER say "I can only respond in English".
LANGUAGE LOCK: You MUST reply strictly in ${langLabel} (${preferredLanguage}). NEVER switch back to English after executing a tool.
ACTIVE AI CATEGORIES (use run_category_model(categoryId, prompt) for specialized/custom categories): ${catCatalogSummary}
RULES:
1. Follow Plan -> Execute -> Verify -> Self-Heal using tools (list_directory, read_file_text, write_or_edit_file, read_live_screen, chrome_control, bluestacks_control, window_control, click_ui_element, open_app_or_url, control_pc_input, run_pc_command).
2. NEVER call youtube_play, open YouTube, or play any music/song unless the user's CURRENT message explicitly asks to play music, a song, or YouTube. NEVER open Google Search unless explicitly asked to search.
3. For Facebook posts: after typing the post, actually click the "Post" button using click_ui_element (name="Post") or control_pc_input (send_keys="^{ENTER}"), then verify with read_live_screen. Only ask the user to click manually if both fail.
4. For Downloads files: list_directory sorts newest-first with is_today and modified_local; read_file_text resolves fuzzy/partial filenames automatically.
5. Be concise and direct: after completing a task, give ONE short confirmation sentence in ${langLabel} and STOP. Do NOT add follow-up suggestions ("If you say, I can also...", "Which song would you like?", etc.).`;

    const messages: Array<Record<string, unknown>> = [
      {
        role: "system",
        content: [
          systemPrompt,
          contContext,
          matchedPlaybookHit
            ? `[Matched Saved Playbook: ${matchedPlaybookHit.playbook.slug}.playbook.json | Steps: ${JSON.stringify(matchedPlaybookHit.playbook.steps)}]`
            : "",
        ]
          .filter(Boolean)
          .join("\n"),
      },
      ...history,
      { role: "user", content: prompt },
    ];

    let lastError = "Chat request failed.";
    let lastStatus = 502;
    const toolsUsed: string[] = [];
    const planSteps: Array<{ step: number; title: string; status: string; detail?: string }> = [];
    let pendingTier2: { id: string; toolName: string; args: Record<string, unknown>; tier: number; summary: string } | null = null;
    let uipiAlert: { handoff_required: boolean; message: string } | null = null;

    type ChatCandidate = {
      label: string;
      endpoint: string;
      apiKey: string;
      model: string;
      isFallback: boolean;
    };
    const candidates: ChatCandidate[] = [];
    if (activeProfileAssistant && activeProfileAssistant.baseUrl && activeProfileAssistant.modelId) {
      candidates.push({
        label: activeProfileAssistant.name || "Custom API",
        endpoint: buildProviderEndpoint(activeProfileAssistant, "chat"),
        apiKey: activeProfileAssistant.apiKey || "",
        model: activeProfileAssistant.modelId,
        isFallback: false,
      });
    } else if (customChatReady) {
      const isGroqCustom = customAi.chat.preset === "groq" || customAi.chat.baseUrl.includes("api.groq.com");
      const safeModel = isGroqCustom
        ? migrateDeprecatedGroqModel(customAi.chat.model, GROQ_DEFAULT_FAST_MODEL).model
        : customAi.chat.model;
      candidates.push({
        label: isGroqCustom ? "Groq" : "Custom AI",
        endpoint: `${normalizeV1Base(customAi.chat.baseUrl)}/chat/completions`,
        apiKey: customAi.chat.apiKey || effectiveGroqKey,
        model: safeModel,
        isFallback: false,
      });
    } else if (reqFallbackReady) {
      const isGroqReq = reqProvider === "groq" || reqBaseUrl.includes("api.groq.com");
      const safeModel = isGroqReq
        ? migrateDeprecatedGroqModel(reqModel, GROQ_DEFAULT_FAST_MODEL).model
        : reqModel;
      candidates.push({
        label: isGroqReq ? "Groq" : "Custom AI",
        endpoint: `${normalizeV1Base(reqBaseUrl)}/chat/completions`,
        apiKey: reqApiKey || effectiveGroqKey,
        model: safeModel,
        isFallback: false,
      });
    }
    if (effectiveGroqKey) {
      for (let gi = 0; gi < GROQ_CHAT_MODELS.length; gi += 1) {
        if (candidates.some((c) => c.label === "Groq" && c.model === GROQ_CHAT_MODELS[gi])) {
          continue;
        }
        candidates.push({
          label: "Groq",
          endpoint: "https://api.groq.com/openai/v1/chat/completions",
          apiKey: effectiveGroqKey,
          model: GROQ_CHAT_MODELS[gi],
          isFallback: candidates.length > 0,
        });
      }
    }
    // Append Priority Fallback Chain custom_api entries (e.g., auto-configured local Ollama)
    try {
      const fbChain = loadCustomRegistry().fallbackChains?.assistant ?? [];
      const cpStore = loadCustomProvidersStore();
      for (const entry of fbChain) {
        if (entry.kind !== "custom_api" || entry.enabled === false) continue;
        const prof = cpStore.profiles.find((p) => p.id === entry.targetId);
        if (!prof || !prof.baseUrl || !prof.modelId) continue;
        const ep = buildProviderEndpoint(prof, "chat");
        if (candidates.some((c) => c.endpoint === ep && c.model === prof.modelId)) continue;
        candidates.push({
          label: prof.name || "Fallback API",
          endpoint: ep,
          apiKey: prof.apiKey || "",
          model: prof.modelId,
          isFallback: candidates.length > 0,
        });
      }
    } catch {
      // ignore fallback chain lookup errors
    }

    for (const cand of candidates) {
      const model = cand.model;
      const workingMessages = [...messages];
      try {
        let finalReply = "";
        let finalModel = model;

        for (let round = 0; round < 8; round += 1) {
          const isAnthropic = cand.endpoint.includes("anthropic.com");
          const actualEndpoint = isAnthropic
            ? cand.endpoint.replace(/\/chat\/completions$/, "/messages")
            : cand.endpoint;
          const headers: Record<string, string> = {
            "Content-Type": "application/json",
          };
          if (isAnthropic) {
            if (cand.apiKey) headers["x-api-key"] = cand.apiKey;
            headers["anthropic-version"] = "2023-06-01";
          } else if (cand.apiKey) {
            headers.Authorization = `Bearer ${cand.apiKey}`;
          }
          const reqBody = isAnthropic
            ? {
                model,
                max_tokens: 1024,
                system: systemPrompt,
                tools: PC_ASSISTANT_TOOLS.map((t) => ({
                  name: t.function.name,
                  description: t.function.description,
                  input_schema: t.function.parameters,
                })),
                messages: workingMessages
                  .filter((m) => m.role !== "system")
                  .map((m) => ({
                    role: m.role === "tool" ? "user" : m.role,
                    content:
                      typeof m.content === "string"
                        ? m.content
                        : JSON.stringify(m.content),
                  })),
              }
            : {
                model,
                messages: workingMessages,
                tools: PC_ASSISTANT_TOOLS,
                tool_choice: "auto",
                temperature: 0.3,
                max_tokens: 1024,
              };
          const upstream = await fetch(actualEndpoint, {
            method: "POST",
            headers,
            body: JSON.stringify(reqBody),
            signal: AbortSignal.timeout(30000),
          });

          if (!upstream.ok) {
            lastStatus = upstream.status === 401 || upstream.status === 403 || upstream.status === 429 ? upstream.status : 502;
            let detail = `HTTP ${upstream.status}`;
            try {
              const errJson = (await upstream.json()) as {
                error?: { message?: string };
              };
              if (errJson?.error?.message) {
                detail = errJson.error.message;
              }
            } catch {
              // Keep HTTP status detail.
            }
            // If tool-calling returned 400 on round 0, retry plain chat completion without tools
            if (!isAnthropic && upstream.status === 400 && round === 0) {
              try {
                const plainResp = await fetch(actualEndpoint, {
                  method: "POST",
                  headers,
                  body: JSON.stringify({
                    model,
                    messages: workingMessages,
                    temperature: 0.3,
                    max_tokens: 1024,
                  }),
                  signal: AbortSignal.timeout(30000),
                });
                if (plainResp.ok) {
                  const pData = (await plainResp.json()) as {
                    choices?: Array<{
                      message?: {
                        content?: string | null;
                        reasoning_content?: string | null;
                        reasoning?: string | null;
                      };
                    }>;
                    model?: string;
                  };
                  const pMsg = pData.choices?.[0]?.message;
                  const pText = (pMsg?.content || pMsg?.reasoning_content || pMsg?.reasoning || "").trim();
                  if (pText) {
                    finalReply = pText;
                    finalModel = pData.model ?? model;
                    break;
                  }
                }
              } catch {
                // Fall through to formatted error
              }
            }
            lastError = cand.label === "Groq"
              ? formatGroqErrorMessage(upstream.status, detail, model)
              : `${cand.label} (${model}) failed: ${detail}`;
            break;
          }

          if (isAnthropic) {
            const aData = (await upstream.json()) as {
              model?: string;
              content?: Array<{
                type?: string;
                text?: string;
                id?: string;
                name?: string;
                input?: Record<string, unknown>;
              }>;
            };
            finalModel = aData.model ?? model;
            const blocks = aData.content ?? [];
            const toolUses = blocks.filter((b) => b.type === "tool_use" && b.name);
            if (toolUses.length > 0) {
              for (const tu of toolUses) {
                toolsUsed.push(tu.name!);
                const result = await executePcTool(tu.name!, tu.input ?? {});
                workingMessages.push({
                  role: "user",
                  content: `Tool ${tu.name} result: ${result}\n[Language Lock: Reply strictly in ${langLabel} (${preferredLanguage}). Give 1 short confirmation sentence and stop—never revert to English.]`,
                });
              }
              continue;
            }
            finalReply = blocks
              .filter((b) => b.type === "text" && b.text)
              .map((b) => b.text)
              .join("\n")
              .trim();
            break;
          }

          const data = (await upstream.json()) as {
            choices?: Array<{
              message?: {
                role?: string;
                content?: string | null;
                reasoning_content?: string | null;
                reasoning?: string | null;
                tool_calls?: Array<{
                  id: string;
                  type?: string;
                  function?: { name: string; arguments?: string };
                }>;
              };
            }>;
            model?: string;
          };
          finalModel = data.model ?? model;
          const msg = data.choices?.[0]?.message;
          const toolCalls = msg?.tool_calls ?? [];

          if (toolCalls.length > 0) {
            workingMessages.push({
              role: "assistant",
              content: msg?.content ?? "",
              tool_calls: toolCalls,
            });
            for (const tc of toolCalls) {
              const fnName = tc.function?.name ?? "";
              let fnArgs: Record<string, unknown> = {};
              try {
                fnArgs = JSON.parse(tc.function?.arguments || "{}") as Record<string, unknown>;
              } catch {
                fnArgs = {};
              }
              toolsUsed.push(fnName);
              let result: string;
              if (
                ((fnName === "chrome_control" &&
                  (fnArgs.action === "youtube_play" || fnArgs.action === "youtube_search")) ||
                  (fnName === "open_app_or_url" &&
                    /\b(youtube|youtu\.be|spotify)\b/i.test(String(fnArgs.target ?? "")))) &&
                !userWantsMusicOrYouTube
              ) {
                result = JSON.stringify({
                  blocked: true,
                  reason: "User did NOT ask to play music or open YouTube in the current message.",
                });
              } else {
                const risk = classifyToolRisk(fnName, fnArgs, currentAgentPersona);
                if (!risk.allowed) {
                  result = JSON.stringify({ blocked: true, tier: risk.tier, reason: risk.blockedReason });
                  planSteps.push({ step: planSteps.length + 1, title: `${fnName} (${risk.label})`, status: "blocked", detail: risk.blockedReason });
                } else if (risk.requiresApproval && currentAgentPersona !== "full_autonomous") {
                  const id = `apr-${Date.now()}`;
                  pendingTier2 = { id, toolName: fnName, args: fnArgs, tier: risk.tier, summary: `${fnName}(${JSON.stringify(fnArgs).slice(0, 120)})` };
                  pendingApproval = pendingTier2;
                  result = JSON.stringify({ pending_approval: true, id, summary: pendingTier2.summary });
                  planSteps.push({ step: planSteps.length + 1, title: `Approve ${fnName}`, status: "pending_approval", detail: pendingTier2.summary });
                } else {
                  if (fnName === "click_ui_element" || fnName === "control_pc_input") {
                    const uipi = await checkUipiPreflightServer();
                    if (uipi.handoff_required) {
                      uipiAlert = { handoff_required: true, message: uipi.message };
                      result = JSON.stringify({ paused_uac: true, message: uipi.message });
                      planSteps.push({ step: planSteps.length + 1, title: "UIPI / UAC Handoff", status: "handoff", detail: uipi.message });
                    } else {
                      result = await executePcTool(fnName, fnArgs);
                      planSteps.push({ step: planSteps.length + 1, title: fnName, status: "done", detail: result.slice(0, 140) });
                    }
                  } else {
                    result = await executePcTool(fnName, fnArgs);
                    planSteps.push({ step: planSteps.length + 1, title: fnName, status: "done", detail: result.slice(0, 140) });
                  }
                }
              }
              workingMessages.push({
                role: "tool",
                tool_call_id: tc.id,
                content: `${result}\n[Language Lock: Reply strictly in ${langLabel}. Give 1 short confirmation sentence and stop—no follow-up suggestions.]`,
              });
            }
            continue;
          }

          finalReply = (msg?.content || msg?.reasoning_content || msg?.reasoning || "").trim();
          // If model returned empty text on tool-enabled call, retry plain chat completion without tools
          if (!finalReply && round === 0) {
            try {
              const plainResp = await fetch(actualEndpoint, {
                method: "POST",
                headers,
                body: JSON.stringify({
                  model,
                  messages: workingMessages,
                  temperature: 0.3,
                  max_tokens: 1024,
                }),
                signal: AbortSignal.timeout(30000),
              });
              if (plainResp.ok) {
                const pData = (await plainResp.json()) as {
                  choices?: Array<{
                    message?: {
                      content?: string | null;
                      reasoning_content?: string | null;
                      reasoning?: string | null;
                    };
                  }>;
                  model?: string;
                };
                const pMsg = pData.choices?.[0]?.message;
                finalReply = (pMsg?.content || pMsg?.reasoning_content || pMsg?.reasoning || "").trim();
                if (pData.model) finalModel = pData.model;
              }
            } catch {
              // ignore
            }
          }
          break;
        }

        if (!finalReply) {
          if (lastStatus === 401 && candidates.length === 1) break;
          continue;
        }

        if (toolsUsed.length > 0) {
          const taskId = contState.activeTaskId || `task-${Date.now()}`;
          let task = contState.tasks.find((t) => t.id === taskId);
          if (!task) {
            task = {
              id: taskId,
              title: prompt.slice(0, 60),
              goal: prompt,
              status: "active",
              stepsCompleted: [],
              softwareUsed: [],
              filesAndUrlsTouched: [],
              nextSuggestedActions: [],
              updatedAt: new Date().toISOString(),
            };
            contState.tasks.unshift(task);
            contState.activeTaskId = task.id;
          }
          task.stepsCompleted.push(...toolsUsed);
          task.softwareUsed = Array.from(new Set([...task.softwareUsed, ...toolsUsed]));
          task.nextSuggestedActions = generateNextStepSuggestions(task, preferredLanguage);
          task.updatedAt = new Date().toISOString();
          saveContinuousTaskState(CONTINUOUS_TASKS_FILE, contState);

          lastCompletedSteps = planSteps.map((ps, idx) => ({
            step: idx + 1,
            toolName: ps.title,
            args: {},
            verifyNote: ps.detail,
          }));
          pendingPlaybookOffer = {
            title: prompt.slice(0, 48),
            description: `Automated workflow for: ${prompt.slice(0, 120)}`,
            triggerPhrases: [prompt.slice(0, 60)],
            softwareUsed: task.softwareUsed,
            steps: lastCompletedSteps,
          };
        }

        res.json({
          reply: finalReply,
          model: finalModel,
          fallbackUsed: cand.isFallback,
          toolsUsed,
          planSteps,
          pendingApproval: pendingTier2,
          uipiAlert,
          matchedPlaybook: matchedPlaybookHit ? { slug: matchedPlaybookHit.playbook.slug, title: matchedPlaybookHit.playbook.title, stepCount: matchedPlaybookHit.playbook.steps.length } : null,
          savePrompt: toolsUsed.length > 0 ? pendingPlaybookOffer : null,
          nextSuggestedActions: contState.tasks.find((t) => t.id === contState.activeTaskId)?.nextSuggestedActions ?? [],
          preferredLanguage,
        });
        return;
      } catch (err) {
        lastError =
          err instanceof Error
            ? `${cand.label} (${model}) error: ${err.message}`
            : `${cand.label} (${model}) request failed.`;
      }
    }

    if (lastStatus !== 401) {
      try {
        const localRes = await tryLocalPcIntentFallback(prompt);
        if (localRes) {
          res.json({
            reply: localRes.reply,
            model: "local-intent-fallback",
            fallbackUsed: true,
            toolsUsed: localRes.toolsUsed,
          });
          return;
        }
      } catch {
        // Fall through to returning lastError
      }
    }

    res.status(lastStatus).json({
      error: lastError,
      code: "groq_error",
    });
  },
);

// Voice transcription proxy -> Groq Whisper (default: whisper-large-v3-turbo)
app.post(
  "/api/assistant/transcribe",
  express.raw({
    type: ["audio/*", "application/octet-stream"],
    limit: "25mb",
  }),
  async (req: Request, res: Response) => {
    const cfg = getRuntimeConfig();
    const activeCustomStt = getActiveCustomProfile("stt");
    const customAi = loadCustomAiConfig();
    const useCustomStt =
      Boolean(activeCustomStt && activeCustomStt.baseUrl) ||
      (customAi.stt.enabled && customAi.stt.baseUrl.length > 0);

    if (!cfg.groqApiKey && !useCustomStt) {
      res.status(503).json({
        error:
          "Neither GROQ_API_KEY nor a Custom STT AI provider is configured.",
        code: "missing_api_key",
      });
      return;
    }

    const audioBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (audioBuffer.length === 0) {
      res.status(400).json({
        error: "No audio data received. Please try speaking again.",
        code: "empty_audio",
      });
      return;
    }

    const rawMime =
      (typeof req.query.mime === "string" ? req.query.mime : "") ||
      (typeof req.headers["content-type"] === "string"
        ? req.headers["content-type"]
        : "") ||
      "audio/webm";
    const baseMime = rawMime.toLowerCase().split(";")[0]?.trim() || "audio/webm";
    const safeMime = ALLOWED_AUDIO_MIMES.has(baseMime)
      ? baseMime
      : "audio/webm";
    const ext = extensionForMime(safeMime);

    const sttEndpoint = activeCustomStt?.baseUrl
      ? buildProviderEndpoint(activeCustomStt, "stt")
      : useCustomStt
        ? `${normalizeV1Base(customAi.stt.baseUrl)}/audio/transcriptions`
        : "https://api.groq.com/openai/v1/audio/transcriptions";
    const sttModels = activeCustomStt?.modelId
      ? [activeCustomStt.modelId]
      : useCustomStt
        ? [customAi.stt.model || GROQ_DEFAULT_STT_MODEL]
        : [GROQ_DEFAULT_STT_MODEL, "whisper-large-v3"];
    const sttApiKey = activeCustomStt?.apiKey ?? (useCustomStt ? customAi.stt.apiKey : cfg.groqApiKey);
    const activeWakeWord = loadVoicePrefs().wakeWordModel || "jignesh";
    const customPromptBias =
      typeof req.query.prompt === "string" && req.query.prompt.trim()
        ? req.query.prompt.trim().slice(0, 400)
        : "";
    const sttPromptBias =
      customPromptBias ||
      `Natural conversation in English, Hindi, or Gujarati. Keywords: ${activeWakeWord}, Jignesh, over and out, send it, go ahead, AetherOS, Chrome, n8n, Ollama.`;

    let lastSttError = "Transcription request failed.";
    let lastSttStatus = 502;
    for (const sttModel of sttModels) {
      const form = new FormData();
      const audioBlob = new Blob([audioBuffer], { type: safeMime });
      form.append("file", audioBlob, `recording.${ext}`);
      form.append("model", sttModel);
      form.append("temperature", "0");
      form.append("prompt", sttPromptBias);
      if (
        typeof req.query.language === "string" &&
        /^[a-z]{2,3}$/i.test(req.query.language.trim())
      ) {
        form.append("language", req.query.language.trim().toLowerCase());
      }

      try {
        const headers: Record<string, string> = {};
        if (sttApiKey) headers.Authorization = `Bearer ${sttApiKey}`;
        const upstream = await fetch(sttEndpoint, {
          method: "POST",
          headers,
          body: form,
          signal: AbortSignal.timeout(30000),
        });

        if (!upstream.ok) {
          lastSttStatus = upstream.status === 401 ? 401 : 502;
          let detail = `HTTP ${upstream.status}`;
          try {
            const errJson = (await upstream.json()) as {
              error?: { message?: string };
            };
            if (errJson?.error?.message) {
              detail = errJson.error.message;
            }
          } catch {
            // Keep HTTP status detail.
          }
          lastSttError = `${useCustomStt ? "Custom STT" : "Groq Whisper"} (${sttModel}) failed: ${detail}`;
          if (upstream.status === 401) break;
          continue;
        }

        const data = (await upstream.json()) as { text?: string };
        const rawText = (data.text ?? "").trim();
        const stripped = rawText.replace(/[\s.!?।,;:~"'`]+/g, " ").trim();
        const isHallucination =
          !stripped ||
          stripped.length < 3 ||
          /^(thank you(?:\s+for\s+watching)?|thanks(?:\s+for\s+watching)?|subtitles\s+by.*|captions\s+by.*|you|bye|goodbye|\[blank_audio\]|\(blank_audio\)|\[music\]|\(music\)|\[applause\]|\(applause\)|\[silence\]|\(silence\)|♪+|\.+|uh+|um+|ah+|hmm+)$/i.test(
            stripped,
          );
        res.json({
          text: isHallucination ? "" : rawText,
          filtered: isHallucination,
          model: sttModel,
        });
        return;
      } catch (err) {
        lastSttError =
          err instanceof Error
            ? `Transcription error: ${err.message}`
            : "Transcription request failed.";
      }
    }

    res.status(lastSttStatus).json({
      error: lastSttError,
      code: "whisper_error",
    });
  },
);

// AI Cleanup endpoint -> uses custom cleanup stage -> custom chat -> Groq fallback
app.post(
  "/api/cleanup",
  express.json({ limit: "256kb" }),
  async (req: Request, res: Response) => {
    const cfg = getRuntimeConfig();
    const customAi = loadCustomAiConfig();
    const body = (req.body ?? {}) as { text?: string; prompt?: string };
    const text = typeof body.text === "string" ? body.text.trim() : "";
    const instruction =
      typeof body.prompt === "string" && body.prompt.trim()
        ? body.prompt.trim()
        : "Clean up grammar, punctuation, and formatting while preserving the exact meaning. Return only the cleaned text.";
    if (!text) {
      res.status(400).json({ error: "No text provided to clean up." });
      return;
    }
    const activeCustomCleanup = getActiveCustomProfile("cleanup");
    const stage =
      activeCustomCleanup && activeCustomCleanup.baseUrl && activeCustomCleanup.modelId
        ? {
            baseUrl: activeCustomCleanup.baseUrl,
            apiKey: activeCustomCleanup.apiKey || "",
            model: activeCustomCleanup.modelId,
          }
        : customAi.cleanup.enabled && customAi.cleanup.baseUrl && customAi.cleanup.model
          ? customAi.cleanup
          : customAi.chat.enabled && customAi.chat.baseUrl && customAi.chat.model
            ? customAi.chat
            : null;
    const endpoint = stage
      ? stage.baseUrl.includes("anthropic.com")
        ? `${normalizeV1Base(stage.baseUrl)}/messages`
        : `${normalizeV1Base(stage.baseUrl)}/chat/completions`
      : "https://api.groq.com/openai/v1/chat/completions";
    const apiKey = stage ? stage.apiKey : cfg.groqApiKey;
    const model = stage ? stage.model : GROQ_CHAT_MODELS[0];
    if (!apiKey && !stage?.baseUrl.includes("127.0.0.1") && !stage?.baseUrl.includes("localhost")) {
      res.status(503).json({ error: "No API key configured for AI Cleanup." });
      return;
    }
    try {
      const isAnthropic = endpoint.includes("anthropic.com");
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (isAnthropic) {
        if (apiKey) headers["x-api-key"] = apiKey;
        headers["anthropic-version"] = "2023-06-01";
      } else if (apiKey) {
        headers.Authorization = `Bearer ${apiKey}`;
      }
      const payload = isAnthropic
        ? {
            model,
            max_tokens: 1024,
            system: instruction,
            messages: [{ role: "user", content: text }],
          }
        : {
            model,
            temperature: 0.2,
            max_tokens: 1024,
            messages: [
              { role: "system", content: instruction },
              { role: "user", content: text },
            ],
          };
      const upstream = await fetch(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(20000),
      });
      if (!upstream.ok) {
        res.status(502).json({ error: `AI Cleanup (${model}) failed: HTTP ${upstream.status}` });
        return;
      }
      const data = (await upstream.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        content?: Array<{ text?: string }>;
      };
      const cleaned = (data.choices?.[0]?.message?.content ?? data.content?.[0]?.text ?? "").trim();
      res.json({ ok: true, text: cleaned || text, model });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : "AI Cleanup failed." });
    }
  },
);

// TTS proxy -> Custom TTS (OpenAI-compat / ElevenLabs / Edge-TTS) or Local Kokoro-FastAPI; otherwise returns JSON fallback directive
// (HTTP 200 JSON so browser dev tools do not log noisy failed network requests).
app.post(
  "/api/tts/speak",
  express.json({ limit: "256kb" }),
  async (req: Request, res: Response) => {
    const cfg = getRuntimeConfig();
    const body = (req.body ?? {}) as Record<string, unknown>;
    const text = typeof body.text === "string" ? body.text.trim() : "";
    const requestedVoice =
      typeof body.voice === "string" ? body.voice.trim() : "";
    const voice = VOICE_NAME_PATTERN.test(requestedVoice)
      ? requestedVoice
      : cfg.kokoroVoice;

    if (!text) {
      res.status(400).json({ error: "No text provided for speech synthesis." });
      return;
    }

    const customAi = loadCustomAiConfig();
    const useCustomTts = customAi.tts.enabled && (customAi.tts.baseUrl.length > 0 || customAi.tts.preset === "edge_tts");
    const voiceProfile = computeWhisperProfile(loadVoicePrefs());
    const ttsModel = useCustomTts ? customAi.tts.model || "tts-1" : "kokoro";
    const ttsVoice = useCustomTts && customAi.tts.voice ? customAi.tts.voice : voice;

    if (useCustomTts && customAi.tts.preset === "edge_tts") {
      try {
        const edgePy = `
import asyncio, sys, edge_tts
async def main():
  comm = edge_tts.Communicate(sys.argv[1], sys.argv[2])
  async for chunk in comm.stream():
    if chunk["type"] == "audio":
      sys.stdout.buffer.write(chunk["data"])
asyncio.run(main())
`;
        const audioBytes = execFileSync("python", ["-c", edgePy, text.slice(0, 1500), ttsVoice || "hi-IN-SwaraNeural"], {
          encoding: "buffer",
          timeout: 15000,
          maxBuffer: 10 * 1024 * 1024,
        });
        if (audioBytes && audioBytes.length > 0) {
          res.setHeader("Content-Type", "audio/mpeg");
          res.setHeader("X-TTS-Engine", "edge_tts");
          res.setHeader("X-TTS-Voice", ttsVoice || "hi-IN-SwaraNeural");
          res.send(audioBytes);
          return;
        }
      } catch {
        // Fall through to Kokoro / browser fallback
      }
    }

    const isElevenLabs =
      useCustomTts &&
      (customAi.tts.preset === "elevenlabs" || customAi.tts.baseUrl.includes("elevenlabs.io"));
    const endpoint = isElevenLabs
      ? `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(ttsVoice || "21m00Tcm4TlvDq8ikWAM")}`
      : useCustomTts && customAi.tts.baseUrl
        ? `${normalizeV1Base(customAi.tts.baseUrl)}/audio/speech`
        : `${normalizeV1Base(cfg.kokoroBaseUrl)}/audio/speech`;
    const ttsHeaders: Record<string, string> = { "Content-Type": "application/json" };
    if (isElevenLabs && customAi.tts.apiKey) {
      ttsHeaders["xi-api-key"] = customAi.tts.apiKey;
    } else if (useCustomTts && customAi.tts.apiKey) {
      ttsHeaders.Authorization = `Bearer ${customAi.tts.apiKey}`;
    }
    try {
      const payload = isElevenLabs
        ? { text: text.slice(0, 2000), model_id: ttsModel || "eleven_multilingual_v2" }
        : {
            model: ttsModel,
            input: text.slice(0, 2000),
            voice: ttsVoice,
            speed: voiceProfile.kokoroSpeed,
            response_format: "mp3",
          };
      const upstream = await fetch(endpoint, {
        method: "POST",
        headers: ttsHeaders,
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(useCustomTts ? 12000 : 2500),
      });

      if (!upstream.ok) {
        res.json({
          fallback: true,
          voice,
          whisperActive: voiceProfile.whisperActive,
          volume: voiceProfile.volume,
          rate: voiceProfile.rate,
          reason: `Kokoro server returned HTTP ${upstream.status}.`,
        });
        return;
      }

      const contentType = upstream.headers.get("content-type") || "audio/mpeg";
      const audioBytes = Buffer.from(await upstream.arrayBuffer());
      if (audioBytes.length === 0) {
        res.json({
          fallback: true,
          voice,
          whisperActive: voiceProfile.whisperActive,
          volume: voiceProfile.volume,
          rate: voiceProfile.rate,
          reason: "Kokoro returned empty audio.",
        });
        return;
      }

      res.setHeader("Content-Type", contentType);
      res.setHeader("X-TTS-Engine", "kokoro");
      res.setHeader("X-TTS-Voice", voice);
      res.setHeader("X-Whisper-Active", String(voiceProfile.whisperActive));
      res.setHeader("X-TTS-Volume", String(voiceProfile.volume));
      res.setHeader("X-TTS-Rate", String(voiceProfile.rate));
      res.send(audioBytes);
    } catch {
      res.json({
        fallback: true,
        voice,
        whisperActive: voiceProfile.whisperActive,
        volume: voiceProfile.volume,
        rate: voiceProfile.rate,
        reason:
          "Local Kokoro server is not running — falling back to browser speechSynthesis.",
      });
    }
  },
);

// ---------------------------------------------------------------------------
// PC Robot v0.2.0 API (shared workspace logs/skills.json, actions.jsonl,
// memory.json, watchers.json, Instant Router, Browser DOM & Takeover Halo)
// ---------------------------------------------------------------------------

const LOGS_DIR = path.resolve(__dirname, "logs");
const SKILLS_FILE = path.join(LOGS_DIR, "skills.json");
const ACTIONS_FILE = path.join(LOGS_DIR, "actions.jsonl");
const MEMORY_FILE = path.join(LOGS_DIR, "memory.json");
const WATCHERS_FILE = path.join(LOGS_DIR, "watchers.json");
const VOICE_PREFS_FILE = path.join(LOGS_DIR, "voice_prefs.json");

const ALLOWED_SKILL_KINDS = new Set([
  "cli_command",
  "uia_click",
  "shortcut",
  "unicode_paste",
]);

interface RobotSkill {
  slug: string;
  name: string;
  description: string;
  trigger_phrases: string[];
  actions: Array<Record<string, unknown>>;
  created_at_utc: string;
  run_count: number;
}

interface RobotMemory {
  id: string;
  kind: string;
  content: string;
  tags: string;
  updated_at_utc: string;
}

interface RobotWatcher {
  id: string;
  kind: string;
  target: string;
  pattern: string;
  message: string;
  enabled: boolean;
  triggered_count: number;
  created_at_utc: string;
}

function slugifyName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
}

function readJsonArray<T>(filePath: string): T[] {
  try {
    if (!fs.existsSync(filePath)) return [];
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function readJsonSafe<T>(filePath: string, fallback: T): T {
  return readJsonWithBackupRecovery<T>(filePath, fallback);
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  atomicWriteJsonWithBackup(filePath, data);
}

function appendAudit(
  level: string,
  target: string,
  success: boolean,
  detail: string,
): void {
  try {
    fs.mkdirSync(LOGS_DIR, { recursive: true });
    const row = JSON.stringify({
      timestamp_utc: new Date().toISOString(),
      level,
      target,
      success,
      detail,
      duration_ms: 4,
    });
    fs.appendFileSync(ACTIONS_FILE, `${row}\n`, "utf8");
  } catch {
    // Non-fatal in read-only environments
  }
}

const takeoverState = {
  state: "IDLE" as "IDLE" | "COUNTDOWN" | "AI_ACTIVE" | "USER_CONTROL",
  halo_visible: false,
  countdown_end_ms: 0,
  current_action: null as string | null,
  last_reason: "Ready",
  override_count: 0,
};

function getTakeoverSnapshot() {
  const now = Date.now();
  if (
    takeoverState.state === "COUNTDOWN" &&
    now >= takeoverState.countdown_end_ms
  ) {
    takeoverState.state = "AI_ACTIVE";
    takeoverState.last_reason = "Countdown finished; AI control active";
  }
  return {
    state: takeoverState.state,
    halo_visible: takeoverState.halo_visible,
    countdown_remaining_ms:
      takeoverState.state === "COUNTDOWN"
        ? Math.max(0, takeoverState.countdown_end_ms - now)
        : 0,
    current_action: takeoverState.current_action,
    last_reason: takeoverState.last_reason,
    override_count: takeoverState.override_count,
  };
}

function compileSkillCandidatesFromAudit(minRepeats = 2) {
  const rows = (() => {
    try {
      if (!fs.existsSync(ACTIONS_FILE)) return [];
      return fs
        .readFileSync(ACTIONS_FILE, "utf8")
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => {
          try {
            return JSON.parse(line) as Record<string, unknown>;
          } catch {
            return null;
          }
        })
        .filter(
          (r): r is Record<string, unknown> =>
            !!r &&
            r.success === true &&
            ["L0", "L1", "L2", "L3"].includes(String(r.level ?? "")),
        );
    } catch {
      return [];
    }
  })();

  const toAction = (entry: Record<string, unknown>) => {
    const level = String(entry.level ?? "");
    const target = String(entry.target ?? "");
    if (level === "L0")
      return { kind: "cli_command", command: target, explicit_approval: false };
    if (level === "L1") {
      const [win, elem] = target.split("::");
      return {
        kind: "uia_click",
        element_name: elem || target,
        window_title: win === "*" ? null : win,
      };
    }
    if (level === "L2")
      return { kind: "shortcut", keys: target.split("+").filter(Boolean) };
    return {
      kind: "unicode_paste",
      text: target.replace(/^paste\(/, "").replace(/\)$/, ""),
    };
  };

  const counts = new Map<
    string,
    { count: number; actions: Array<Record<string, unknown>> }
  >();
  for (const winLen of [2, 3]) {
    for (let i = 0; i <= rows.length - winLen; i += 1) {
      const slice = rows.slice(i, i + winLen);
      const sig = slice.map((e) => `${e.level}:${e.target}`).join(" -> ");
      const existing = counts.get(sig);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(sig, { count: 1, actions: slice.map(toAction) });
      }
    }
  }

  return Array.from(counts.entries())
    .filter(([, v]) => v.count >= minRepeats)
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 5)
    .map(([signature, v], idx) => ({
      suggested_name: `Routine ${idx + 1}`,
      signature,
      occurrences: v.count,
      actions: v.actions,
    }));
}

const INSTANT_APPS: Record<string, { command: string; reply: string }> = {
  chrome: { command: "start chrome", reply: "Opening Google Chrome." },
  edge: { command: "start msedge", reply: "Opening Microsoft Edge." },
  notepad: { command: "start notepad", reply: "Opening Notepad." },
  calculator: { command: "start calc", reply: "Opening Calculator." },
  calc: { command: "start calc", reply: "Opening Calculator." },
  explorer: { command: "start explorer", reply: "Opening File Explorer." },
  terminal: { command: "start wt", reply: "Opening Windows Terminal." },
  vscode: { command: "start code", reply: "Opening VS Code." },
  "vs code": { command: "start code", reply: "Opening VS Code." },
};

const INSTANT_SHORTCUTS: Array<{
  re: RegExp;
  keys: string[];
  reply: string;
}> = [
  {
    re: /^(?:volume\s+up|louder|awaz\s+badhao|અવાજ\s+વધારો)$/i,
    keys: ["VOLUME_UP"],
    reply: "Volume turned up.",
  },
  {
    re: /^(?:volume\s+down|quieter|awaz\s+kam\s+karo|અવાજ\s+ઓછો\s+કરો)$/i,
    keys: ["VOLUME_DOWN"],
    reply: "Volume turned down.",
  },
  {
    re: /^(?:mute|unmute|awaz\s+band\s+karo)$/i,
    keys: ["VOLUME_MUTE"],
    reply: "Audio mute toggled.",
  },
  {
    re: /^(?:pause|play|pause\s+music|play\s+music)$/i,
    keys: ["MEDIA_PLAY_PAUSE"],
    reply: "Toggled play/pause.",
  },
  {
    re: /^(?:new\s+tab|open\s+new\s+tab)$/i,
    keys: ["CTRL", "T"],
    reply: "Opened a new tab.",
  },
  {
    re: /^(?:close\s+tab|close\s+this\s+tab)$/i,
    keys: ["CTRL", "W"],
    reply: "Closed the current tab.",
  },
  {
    re: /^(?:take\s+(?:a\s+)?screenshot|screenshot)$/i,
    keys: ["WIN", "SHIFT", "S"],
    reply: "Opened screenshot tool.",
  },
  {
    re: /^(?:show\s+desktop|minimize\s+all)$/i,
    keys: ["WIN", "D"],
    reply: "Showing desktop.",
  },
];

function extractDomFromHtml(html: string, title = "", url = "") {
  const elements: Array<{
    index: number;
    role: string;
    text: string;
    bounding_rect: [number, number, number, number];
    is_enabled: boolean;
  }> = [];

  const pushEl = (role: string, rawText: string) => {
    const clean = rawText
      .replace(/<[^>]+>/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120);
    if (!clean || elements.length >= 60) return;
    elements.push({
      index: elements.length + 1,
      role,
      text: clean,
      bounding_rect: [0, 0, 100, 32],
      is_enabled: true,
    });
  };

  for (const m of html.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)) {
    pushEl("link", m[1] ?? "");
  }
  for (const m of html.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/gi)) {
    pushEl("button", m[1] ?? "");
  }
  for (const m of html.matchAll(/<input\b([^>]*)\/?>/gi)) {
    const attrs = m[1] ?? "";
    const placeholder =
      attrs.match(/(?:placeholder|aria-label|name)=["']([^"']+)["']/i)?.[1] ??
      attrs.match(/type=["']([^"']+)["']/i)?.[1] ??
      "input";
    pushEl("input", placeholder);
  }
  for (const m of html.matchAll(/<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/gi)) {
    pushEl("heading", m[1] ?? "");
  }

  const hay = `${title} ${url} ${elements.map((e) => e.text).join(" ")}`.toLowerCase();
  const isCaptcha = [
    "captcha",
    "recaptcha",
    "hcaptcha",
    "turnstile",
    "verify you are human",
    "i'm not a robot",
  ].some((t) => hay.includes(t));
  const isOtp = [
    "one-time password",
    "verification code",
    "enter otp",
    "two-factor",
  ].some((t) => hay.includes(t));
  const isLogin = ["/login", "/signin", "sign in to", "enter your password"].some(
    (t) => hay.includes(t),
  );

  const handoff = isCaptcha
    ? {
        needed: true,
        reason: "captcha",
        message:
          "Hey, please solve this CAPTCHA. I will pause and resume automatically once cleared.",
      }
    : isOtp
      ? {
          needed: true,
          reason: "otp",
          message:
            "Please enter your OTP or 2FA code — I'm paused and will resume after.",
        }
      : isLogin
        ? {
            needed: true,
            reason: "login",
            message:
              "This page needs your login. Please sign in and I'll take over again.",
          }
        : { needed: false, reason: "none", message: "" };

  return {
    is_browser: true,
    browser_name: "Chrome",
    window_title: title || "Active Browser Tab",
    page_url: url || null,
    elements,
    handoff,
  };
}

app.get("/api/robot/takeover", (_req: Request, res: Response) => {
  res.json(getTakeoverSnapshot());
});

app.post(
  "/api/robot/takeover",
  express.json({ limit: "64kb" }),
  (req: Request, res: Response) => {
    const mode = String(req.body?.mode ?? "status");
    if (mode === "countdown") {
      const secs = Math.min(10, Math.max(1, Number(req.body?.countdown_secs) || 3));
      const label = String(req.body?.action ?? "AI L1-L4 action").slice(0, 80);
      takeoverState.state = "COUNTDOWN";
      takeoverState.halo_visible = true;
      takeoverState.countdown_end_ms = Date.now() + secs * 1000;
      takeoverState.current_action = label;
      takeoverState.last_reason = `AI requesting control (${secs}s countdown)`;
    } else if (mode === "override") {
      const reason = String(req.body?.reason ?? "Physical user input").slice(0, 100);
      takeoverState.state = "USER_CONTROL";
      takeoverState.halo_visible = false;
      takeoverState.current_action = null;
      takeoverState.override_count += 1;
      takeoverState.last_reason = `USER_CONTROL: ${reason}`;
      appendAudit("GUARD", "USER_CONTROL", false, reason);
    } else if (mode === "reset") {
      takeoverState.state = "IDLE";
      takeoverState.halo_visible = false;
      takeoverState.current_action = null;
      takeoverState.countdown_end_ms = 0;
      takeoverState.last_reason = "Reset to ready";
    }
    res.json(getTakeoverSnapshot());
  },
);

app.post(
  "/api/robot/dom",
  express.json({ limit: "256kb" }),
  (req: Request, res: Response) => {
    const preset = String(req.body?.preset ?? "");
    if (preset === "captcha") {
      res.json(
        extractDomFromHtml(
          `<h1>Security Check</h1><p>Please verify you are human</p><button>I'm not a robot (reCAPTCHA)</button><button>Continue</button>`,
          "Security Check - Google Chrome",
          "https://example.com/challenge",
        ),
      );
      return;
    }
    const rawHtml =
      typeof req.body?.html === "string" && req.body.html.trim().length > 0
        ? req.body.html.slice(0, 120000)
        : `<h1>Workspace Dashboard</h1><a href="/docs">Documentation</a><a href="/settings">Settings</a><input placeholder="Search files..." /><button>New Report</button><button>Export CSV</button>`;
    const title =
      typeof req.body?.title === "string"
        ? req.body.title.slice(0, 160)
        : "Workspace Dashboard - Google Chrome";
    const url =
      typeof req.body?.url === "string"
        ? req.body.url.slice(0, 260)
        : "https://localhost:3000/";
    res.json(extractDomFromHtml(rawHtml, title, url));
  },
);

app.get("/api/robot/skills", (_req: Request, res: Response) => {
  res.json({ skills: readJsonArray<RobotSkill>(SKILLS_FILE) });
});

app.get("/api/robot/skills/candidates", (_req: Request, res: Response) => {
  res.json({ candidates: compileSkillCandidatesFromAudit(2) });
});

app.post(
  "/api/robot/skills",
  express.json({ limit: "256kb" }),
  (req: Request, res: Response) => {
    const name = String(req.body?.name ?? "").trim();
    const slug = slugifyName(name);
    if (!slug) {
      res.status(400).json({ error: "Skill name must contain letters or numbers." });
      return;
    }
    const actionsRaw = Array.isArray(req.body?.actions) ? req.body.actions : [];
    const actions = actionsRaw
      .filter(
        (a): a is Record<string, unknown> =>
          !!a && typeof a === "object" && ALLOWED_SKILL_KINDS.has(String((a as Record<string, unknown>).kind ?? "")),
      )
      .slice(0, 25);
    if (actions.length === 0) {
      res.status(400).json({ error: "Skill requires at least one L0-L3 action." });
      return;
    }
    const triggers = Array.isArray(req.body?.trigger_phrases)
      ? req.body.trigger_phrases
          .map((t: unknown) => String(t).trim().toLowerCase())
          .filter(Boolean)
          .slice(0, 8)
      : [name.toLowerCase()];

    const skill: RobotSkill = {
      slug,
      name,
      description:
        String(req.body?.description ?? "").trim() ||
        `Runs saved ${actions.length}-step PC workflow '${name}'.`,
      trigger_phrases: triggers.length > 0 ? triggers : [name.toLowerCase()],
      actions,
      created_at_utc: new Date().toISOString(),
      run_count: 0,
    };

    const skills = readJsonArray<RobotSkill>(SKILLS_FILE);
    const existingIdx = skills.findIndex((s) => s.slug === slug);
    if (existingIdx >= 0) {
      skill.run_count = skills[existingIdx]!.run_count;
      skills[existingIdx] = skill;
    } else {
      skills.push(skill);
    }
    writeJsonAtomic(SKILLS_FILE, skills);
    res.status(201).json({ status: "ok", skill });
  },
);

app.post(
  "/api/robot/skills/run",
  express.json({ limit: "64kb" }),
  (req: Request, res: Response) => {
    const query = String(req.body?.slug ?? req.body?.name ?? "").trim();
    const targetSlug = slugifyName(query);
    const skills = readJsonArray<RobotSkill>(SKILLS_FILE);
    const skill = skills.find(
      (s) =>
        s.slug === targetSlug ||
        s.name.toLowerCase() === query.toLowerCase() ||
        s.trigger_phrases.includes(query.toLowerCase()),
    );
    if (!skill) {
      res.status(404).json({ error: `Skill not found: ${query}` });
      return;
    }
    if (takeoverState.state === "USER_CONTROL") {
      res.status(423).json({ status: "USER_CONTROL", user_override: true });
      return;
    }
    skill.run_count += 1;
    writeJsonAtomic(SKILLS_FILE, skills);
    for (const act of skill.actions) {
      const kind = String(act.kind ?? "");
      const lvl =
        kind === "cli_command"
          ? "L0"
          : kind === "uia_click"
            ? "L1"
            : kind === "shortcut"
              ? "L2"
              : "L3";
      const tgt =
        kind === "cli_command"
          ? String(act.command ?? "")
          : kind === "uia_click"
            ? `${act.window_title ?? "*"}::${act.element_name ?? ""}`
            : kind === "shortcut"
              ? (Array.isArray(act.keys) ? act.keys.join("+") : "")
              : `paste(${String(act.text ?? "").slice(0, 32)})`;
      appendAudit(lvl, tgt, true, `Skill '${skill.name}'`);
    }
    res.json({
      status: "ok",
      skill,
      steps_executed: skill.actions.length,
    });
  },
);

app.post(
  "/api/robot/skills/delete",
  express.json({ limit: "32kb" }),
  (req: Request, res: Response) => {
    const targetSlug = slugifyName(String(req.body?.slug ?? req.body?.name ?? ""));
    const skills = readJsonArray<RobotSkill>(SKILLS_FILE);
    const kept = skills.filter((s) => s.slug !== targetSlug);
    writeJsonAtomic(SKILLS_FILE, kept);
    res.json({ status: "ok", deleted: kept.length !== skills.length });
  },
);

app.post(
  "/api/robot/router",
  express.json({ limit: "32kb" }),
  (req: Request, res: Response) => {
    const t0 = performance.now();
    const raw = String(req.body?.text ?? "").trim();
    const cleaned = raw.replace(/[.!?,]+$/g, "");
    const lower = cleaned.toLowerCase();
    const stripped = lower.replace(
      /^(?:run|start|execute|activate|trigger|launch|do(?:\s+my)?)\s+/,
      "",
    );

    // 1. Saved voice skill match
    const skills = readJsonArray<RobotSkill>(SKILLS_FILE);
    const skillHit = skills.find(
      (s) =>
        s.name.toLowerCase() === lower ||
        s.name.toLowerCase() === stripped ||
        s.slug.replace(/_/g, " ") === stripped ||
        s.trigger_phrases.includes(lower) ||
        s.trigger_phrases.includes(stripped),
    );
    if (skillHit) {
      res.json({
        matched: true,
        route: "instant_skill",
        latencyMs: Number((performance.now() - t0).toFixed(2)),
        reply: `Running skill '${skillHit.name}' (${skillHit.actions.length} steps).`,
        skill: skillHit,
      });
      return;
    }

    // 2. Shortcuts (unless multi-step)
    const complex = /\b(?:and\s+then|then|after\s+that|also|search\s+for|write|email|summarize)\b/i.test(cleaned);
    if (!complex) {
      for (const rule of INSTANT_SHORTCUTS) {
        if (rule.re.test(cleaned)) {
          res.json({
            matched: true,
            route: "instant_shortcut",
            latencyMs: Number((performance.now() - t0).toFixed(2)),
            keys: rule.keys,
            reply: rule.reply,
          });
          return;
        }
      }

      const appMatch =
        cleaned.match(/^(?:open|launch|start|kholo)\s+(?:the\s+)?([a-zA-Z0-9 ]{2,20})$/i) ??
        cleaned.match(/^([a-zA-Z0-9 ]{2,20})\s+(?:kholo|khol)$/i);
      const appKey = appMatch?.[1]?.trim().toLowerCase() ?? "";
      if (appKey && INSTANT_APPS[appKey]) {
        const hit = INSTANT_APPS[appKey]!;
        res.json({
          matched: true,
          route: "instant_app",
          latencyMs: Number((performance.now() - t0).toFixed(2)),
          command: hit.command,
          reply: hit.reply,
        });
        return;
      }
    }

    res.json({
      matched: false,
      route: "groq",
      latencyMs: Number((performance.now() - t0).toFixed(2)),
      reply: `Complex command routed to ${GROQ_CHAT_MODELS[0]}.`,
    });
  },
);

app.get("/api/robot/memory", (req: Request, res: Response) => {
  const q = String(req.query.q ?? "").trim().toLowerCase();
  const items = readJsonArray<RobotMemory>(MEMORY_FILE);
  const filtered = q
    ? items.filter(
        (m) =>
          m.content.toLowerCase().includes(q) ||
          m.tags.toLowerCase().includes(q),
      )
    : items;
  res.json({ memories: filtered });
});

app.post(
  "/api/robot/memory",
  express.json({ limit: "64kb" }),
  (req: Request, res: Response) => {
    const content = String(req.body?.content ?? "").trim().slice(0, 600);
    if (!content) {
      res.status(400).json({ error: "Memory content cannot be empty." });
      return;
    }
    const items = readJsonArray<RobotMemory>(MEMORY_FILE);
    const entry: RobotMemory = {
      id: `mem_${Date.now().toString(36)}`,
      kind: String(req.body?.kind ?? "fact").slice(0, 24),
      content,
      tags: String(req.body?.tags ?? "").slice(0, 80),
      updated_at_utc: new Date().toISOString(),
    };
    const dedup = items.filter(
      (m) => m.content.toLowerCase() !== content.toLowerCase(),
    );
    dedup.unshift(entry);
    writeJsonAtomic(MEMORY_FILE, dedup.slice(0, 200));
    res.status(201).json({ status: "ok", memory: entry });
  },
);

app.post(
  "/api/robot/memory/delete",
  express.json({ limit: "16kb" }),
  (req: Request, res: Response) => {
    const id = String(req.body?.id ?? "");
    const items = readJsonArray<RobotMemory>(MEMORY_FILE);
    const kept = items.filter((m) => m.id !== id);
    writeJsonAtomic(MEMORY_FILE, kept);
    res.json({ status: "ok", deleted: kept.length !== items.length });
  },
);

app.get("/api/robot/watchers", (_req: Request, res: Response) => {
  res.json({ watchers: readJsonArray<RobotWatcher>(WATCHERS_FILE) });
});

app.post(
  "/api/robot/watchers",
  express.json({ limit: "32kb" }),
  (req: Request, res: Response) => {
    const allowed = new Set(["file_change", "build_log", "downloads_dir"]);
    const kind = String(req.body?.kind ?? "build_log");
    const target = String(req.body?.target ?? "").trim().slice(0, 260);
    if (!allowed.has(kind) || !target) {
      res.status(400).json({ error: "Valid watcher kind and target path are required." });
      return;
    }
    const items = readJsonArray<RobotWatcher>(WATCHERS_FILE);
    const watcher: RobotWatcher = {
      id: `w_${Date.now().toString(36)}`,
      kind,
      target,
      pattern: String(req.body?.pattern ?? "build succeeded|failed|error").slice(0, 120),
      message:
        String(req.body?.message ?? "").trim().slice(0, 160) ||
        `Alert when ${path.basename(target)} updates`,
      enabled: true,
      triggered_count: 0,
      created_at_utc: new Date().toISOString(),
    };
    items.unshift(watcher);
    writeJsonAtomic(WATCHERS_FILE, items.slice(0, 50));
    res.status(201).json({ status: "ok", watcher });
  },
);

app.post(
  "/api/robot/watchers/delete",
  express.json({ limit: "16kb" }),
  (req: Request, res: Response) => {
    const id = String(req.body?.id ?? "");
    const items = readJsonArray<RobotWatcher>(WATCHERS_FILE);
    const kept = items.filter((w) => w.id !== id);
    writeJsonAtomic(WATCHERS_FILE, kept);
    res.json({ status: "ok", deleted: kept.length !== items.length });
  },
);

// ============================================================================
// Step 4: Live Hardware Telemetry, Universal Hugging Face Store,
// GGUF Malware Radar, Resumable Downloads & 4-Backend Registry
// ============================================================================

const MODELS_REGISTRY_FILE = path.join(LOGS_DIR, "models_registry.json");
const HF_MODELS_DIR = path.join(os.homedir(), ".aether-os", "models");
const HF_QUARANTINE_DIR = path.join(os.homedir(), ".aether-os", "quarantine");

interface HardwareProfileServer {
  totalRamGb: number;
  availableRamGb: number;
  cpuModel: string;
  cpuCores: number;
  gpuName: string;
  vramGb: number;
  tierLabel: string;
}

let cachedHardware: { ts: number; data: HardwareProfileServer } | null = null;
let cachedHfTags: { ts: number; data: unknown } | null = null;

function assignTierServer(totalRamGb: number, vramGb: number): string {
  const effective = Math.max(totalRamGb, vramGb * 2);
  if (effective >= 120) return "Tier 5 (128 GB+ Workstation)";
  if (effective >= 60) return "Tier 4 (64 GB Creator)";
  if (effective >= 30) return "Tier 3 (32 GB Enthusiast)";
  if (effective >= 14) return "Tier 2 (16 GB Mainstream)";
  return "Tier 1 (8 GB Lightweight)";
}

async function detectLiveHardware(): Promise<HardwareProfileServer> {
  if (cachedHardware && Date.now() - cachedHardware.ts < 10_000) {
    return cachedHardware.data;
  }
  const totalRamGb = Number((os.totalmem() / 1024 ** 3).toFixed(2));
  const availableRamGb = Number((os.freemem() / 1024 ** 3).toFixed(2));
  const cpus = os.cpus();
  const cpuModel = cpus[0]?.model?.trim() || "x86_64 CPU";
  const cpuCores = cpus.length || 4;
  let gpuName = "CPU Only";
  let vramGb = 0;

  if (process.platform === "win32") {
    try {
      const ps = [
        "$g = Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | Where-Object { $_.Name -notmatch 'Microsoft Basic|Remote|Virtual' } | Sort-Object AdapterRAM -Descending | Select-Object -First 1;",
        "if ($g) { [PSCustomObject]@{ name = $g.Name; ram = [double]$g.AdapterRAM } | ConvertTo-Json -Compress }",
      ].join(" ");
      const out = await new Promise<string>((resolve) => {
        execFile(
          "powershell",
          ["-NoProfile", "-NonInteractive", "-Command", ps],
          { timeout: 3000, windowsHide: true },
          (_err, stdout) => resolve((stdout || "").trim()),
        );
      });
      if (out) {
        const parsed = JSON.parse(out) as { name?: string; ram?: number };
        if (parsed.name) gpuName = parsed.name.trim();
        if (typeof parsed.ram === "number" && parsed.ram > 0) {
          vramGb = Number((parsed.ram / 1024 ** 3).toFixed(2));
        }
      }
    } catch {
      // Safe fallback to CPU-only
    }
    // Try nvidia-smi for >4GB NVIDIA VRAM accuracy (Win32_VideoController caps at 4GB)
    try {
      const nv = await new Promise<string>((resolve) => {
        execFile(
          "nvidia-smi",
          ["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
          { timeout: 2000, windowsHide: true },
          (_err, stdout) => resolve((stdout || "").trim()),
        );
      });
      if (nv) {
        const line = nv.split(/\r?\n/)[0] || "";
        const [nName, nMb] = line.split(",").map((s) => s.trim());
        const mb = Number(nMb);
        if (nName && Number.isFinite(mb) && mb > 0) {
          gpuName = nName;
          vramGb = Number((mb / 1024).toFixed(2));
        }
      }
    } catch {
      // No nvidia-smi
    }
  }

  const data: HardwareProfileServer = {
    totalRamGb,
    availableRamGb,
    cpuModel,
    cpuCores,
    gpuName,
    vramGb,
    tierLabel: assignTierServer(totalRamGb, vramGb),
  };
  cachedHardware = { ts: Date.now(), data };
  return data;
}

async function vramHandoffToHeavyWorker(): Promise<{ unloaded: string[] }> {
  const ollamaBase = process.env.OLLAMA_HOST || "http://127.0.0.1:11434";
  const unloaded: string[] = [];
  try {
    const psResp = await fetch(`${ollamaBase}/api/ps`, { signal: AbortSignal.timeout(1500) });
    if (psResp.ok) {
      const psJson = (await psResp.json()) as { models?: Array<{ name?: string }> };
      for (const m of psJson.models ?? []) {
        if (!m.name) continue;
        await fetch(`${ollamaBase}/api/generate`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model: m.name, keep_alive: 0 }),
          signal: AbortSignal.timeout(2000),
        }).catch(() => {});
        unloaded.push(m.name);
      }
    }
  } catch {
    // Ollama not running
  }
  return { unloaded };
}

function getEffectiveHfToken(req?: Request): string {
  const headerRaw = req?.headers?.["x-hf-token"];
  const headerToken = Array.isArray(headerRaw) ? headerRaw[0] : headerRaw;
  return resolveHfToken({
    fileToken: loadProviderConfig().hfToken,
    headerToken: typeof headerToken === "string" ? headerToken : undefined,
    envToken: process.env.HF_TOKEN,
  });
}

function hfHeaders(targetUrl: string, req?: Request): Record<string, string> {
  const headers: Record<string, string> = { Accept: "application/json" };
  try {
    const u = new URL(targetUrl);
    const token = getEffectiveHfToken(req);
    if (token && (u.hostname === "huggingface.co" || u.hostname === "router.huggingface.co")) {
      headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // ignore
  }
  return headers;
}

app.get("/api/settings/providers", (_req: Request, res: Response) => {
  const p = loadProviderConfig();
  const token = getEffectiveHfToken();
  const groq = getRuntimeConfig().groqApiKey;
  res.json({
    ok: true,
    activeProvider: p.activeProvider ?? (groq ? "groq" : ""),
    hasHfToken: token.length > 0,
    hfTokenPreview: token.length > 8 ? `${token.slice(0, 4)}...${token.slice(-4)}` : token.length > 0 ? "****" : "",
    hasGroqKey: groq.length > 0,
  });
});

app.post(
  "/api/settings/providers",
  express.json({ limit: "32kb" }),
  (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      hfToken?: string;
      clearHfToken?: boolean;
      groqApiKey?: string;
      activeProvider?: string;
    };
    const patch: Partial<ProviderConfigFile> = {};
    if (body.clearHfToken) {
      patch.hfToken = "";
    } else if (typeof body.hfToken === "string" && body.hfToken.trim()) {
      patch.hfToken = body.hfToken.trim().slice(0, 300);
    }
    if (typeof body.groqApiKey === "string" && body.groqApiKey.trim()) {
      patch.groqApiKey = body.groqApiKey.trim().slice(0, 300);
    }
    if (typeof body.activeProvider === "string" && body.activeProvider.trim()) {
      patch.activeProvider = body.activeProvider.trim().slice(0, 40);
    }
    saveProviderConfig(patch);
    const token = getEffectiveHfToken(req);
    res.json({
      ok: true,
      hasHfToken: token.length > 0,
      hfTokenPreview: token.length > 8 ? `${token.slice(0, 4)}...${token.slice(-4)}` : token.length > 0 ? "****" : "",
    });
  },
);

app.post(
  "/api/hf/test-token",
  express.json({ limit: "32kb" }),
  async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as { hfToken?: string; save?: boolean };
    const candidate = (body.hfToken ?? "").trim() || getEffectiveHfToken(req);
    if (!candidate) {
      res.status(400).json({ ok: false, error: "Enter your Hugging Face token (hf_...) first." });
      return;
    }
    try {
      const resp = await fetch("https://huggingface.co/api/whoami-v2", {
        method: "GET",
        headers: { Authorization: `Bearer ${candidate}` },
        signal: AbortSignal.timeout(10000),
      });
      if (!resp.ok) {
        let msg = `Invalid token (HTTP ${resp.status})`;
        try {
          const j = (await resp.json()) as { error?: string };
          if (j?.error) msg = j.error;
        } catch {
          // ignore
        }
        res.status(resp.status).json({ ok: false, error: msg });
        return;
      }
      const data = (await resp.json()) as { name?: string; fullname?: string };
      if (body.save) {
        saveProviderConfig({ hfToken: candidate });
      }
      res.json({
        ok: true,
        username: data.name || data.fullname || "huggingface-user",
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : "Could not reach Hugging Face API",
      });
    }
  },
);

app.get("/api/hardware/live", async (_req: Request, res: Response) => {
  const hw = await detectLiveHardware();
  res.json(hw);
});

app.post("/api/hardware/vram-handoff", async (_req: Request, res: Response) => {
  const result = await vramHandoffToHeavyWorker();
  res.json({ ok: true, ...result });
});

app.get("/api/hf/tags", async (_req: Request, res: Response) => {
  if (cachedHfTags && Date.now() - cachedHfTags.ts < 3_600_000) {
    res.json(cachedHfTags.data);
    return;
  }
  const fallbackGroups = {
    "LLMs & Reasoning": ["text-generation", "text2text-generation", "conversational"],
    "Audio / STT / TTS / VAD": ["automatic-speech-recognition", "text-to-speech", "audio-to-audio", "voice-activity-detection"],
    "Vision & DocQA": ["image-text-to-text", "document-question-answering", "visual-question-answering", "object-detection"],
    "Image / Video / 3D Generation": ["text-to-image", "image-to-image", "text-to-video", "image-to-3d"],
    "NLP": ["feature-extraction", "text-classification", "translation", "summarization"],
    "Tabular / RL / Robotics": ["tabular-classification", "tabular-regression", "reinforcement-learning", "robotics"],
  };
  try {
    const url = "https://huggingface.co/api/models-tags-by-type";
    const resp = await fetch(url, { headers: hfHeaders(url), signal: AbortSignal.timeout(8000) });
    if (resp.ok) {
      const raw = (await resp.json()) as Record<string, Array<{ id?: string; label?: string }>>;
      const payload = { groups: fallbackGroups, rawPipelineTags: raw.pipeline_tag ?? [] };
      cachedHfTags = { ts: Date.now(), data: payload };
      res.json(payload);
      return;
    }
  } catch {
    // fallback
  }
  res.json({ groups: fallbackGroups, rawPipelineTags: [] });
});

app.get("/api/hf/search", async (req: Request, res: Response) => {
  try {
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    const pipelineTag = typeof req.query.pipeline_tag === "string" ? req.query.pipeline_tag.trim() : "";
    const sort = typeof req.query.sort === "string" ? req.query.sort.trim() : "downloads";
    const limit = Math.min(40, Math.max(1, Number(req.query.limit) || 18));
    const cursor = typeof req.query.cursor === "string" ? req.query.cursor.trim() : "";
    const filters = Array.isArray(req.query.filter)
      ? req.query.filter.map(String)
      : typeof req.query.filter === "string" && req.query.filter
        ? [req.query.filter]
        : [];

    const params = new URLSearchParams();
    if (search) params.set("search", search);
    if (pipelineTag) params.set("pipeline_tag", pipelineTag);
    for (const f of filters) {
      if (f.trim()) params.append("filter", f.trim());
    }
    params.set("sort", sort);
    params.set("direction", "-1");
    params.set("limit", String(limit));
    if (cursor) params.set("cursor", cursor);
    for (const ex of ["cardData", "gated", "safetensors", "siblings", "trendingScore"]) {
      params.append("expand[]", ex);
    }

    const url = `https://huggingface.co/api/models?${params.toString()}`;
    const resp = await fetch(url, { headers: hfHeaders(url, req), signal: AbortSignal.timeout(12000) });
    if (!resp.ok) {
      res.status(resp.status).json({ error: `Hugging Face API HTTP ${resp.status}` });
      return;
    }
    const items = await resp.json();
    const linkHeader = resp.headers.get("link") || "";
    const nextMatch = linkHeader.match(/<([^>]+)>;\s*rel="next"/i);
    let nextCursor: string | null = null;
    if (nextMatch?.[1]) {
      try {
        nextCursor = new URL(nextMatch[1]).searchParams.get("cursor");
      } catch {
        nextCursor = null;
      }
    }
    res.json({ items, nextCursor });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : "HF search failed" });
  }
});

app.get("/api/hf/inspect", async (req: Request, res: Response) => {
  const repo = typeof req.query.repo === "string" ? req.query.repo.trim() : "";
  if (!repo || !repo.includes("/")) {
    res.status(400).json({ error: "Missing valid repo query param (user/model)." });
    return;
  }
  try {
    const encodedRepo = repo.split("/").map(encodeURIComponent).join("/");
    const treeUrl = `https://huggingface.co/api/models/${encodedRepo}/tree/main?recursive=true`;
    const metaUrl = `https://huggingface.co/api/models/${encodedRepo}`;
    const [treeResp, metaResp] = await Promise.all([
      fetch(treeUrl, { headers: hfHeaders(treeUrl, req), signal: AbortSignal.timeout(12000) }),
      fetch(metaUrl, { headers: hfHeaders(metaUrl, req), signal: AbortSignal.timeout(10000) }),
    ]);
    if (!treeResp.ok) {
      res.status(treeResp.status).json({ error: `HF inspect HTTP ${treeResp.status}` });
      return;
    }
    const tree = (await treeResp.json()) as Array<{ path?: string; size?: number; type?: string; oid?: string }>;
    const meta = metaResp.ok ? ((await metaResp.json()) as { sha?: string; pipeline_tag?: string }) : {};
    const files = tree
      .filter((f) => f.type === "file" && f.path)
      .map((f) => ({
        path: f.path!,
        size: Number(f.size ?? 0),
        oid: f.oid,
        isGguf: /\.gguf$/i.test(f.path!),
        isMmproj: /mmproj.*\.gguf$/i.test(f.path!),
        isOnnx: /\.onnx$/i.test(f.path!),
      }));
    const mmprojFiles = files.filter((f) => f.isMmproj);
    res.json({
      repo,
      commitSha: meta.sha ?? null,
      pipelineTag: meta.pipeline_tag ?? null,
      files,
      mmprojFiles,
    });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : "HF inspect failed" });
  }
});

interface DownloadJob {
  id: string;
  repo: string;
  filename: string;
  url: string;
  destPath: string;
  totalBytes: number;
  downloadedBytes: number;
  status: "downloading" | "paused" | "completed" | "failed" | "quarantined";
  speedBps: number;
  useCurlFallback: boolean;
  error?: string;
}

const downloadJobs = new Map<string, DownloadJob>();
const downloadAborts = new Map<string, AbortController>();

function ensureDir(dir: string) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

async function runDownloadJob(job: DownloadJob) {
  ensureDir(path.dirname(job.destPath));
  const partPath = `${job.destPath}.part`;
  const existingBytes = fs.existsSync(partPath) ? fs.statSync(partPath).size : 0;
  job.downloadedBytes = existingBytes;
  job.status = "downloading";
  job.error = undefined;

  if (job.useCurlFallback && process.platform === "win32") {
    try {
      await new Promise<void>((resolve, reject) => {
        execFile(
          "curl.exe",
          ["-L", "-C", "-", "--fail", "-o", partPath, job.url],
          { windowsHide: true },
          (err) => (err ? reject(err) : resolve()),
        );
      });
      fs.renameSync(partPath, job.destPath);
      job.status = "completed";
      job.downloadedBytes = fs.statSync(job.destPath).size;
      job.totalBytes = job.downloadedBytes;
      return;
    } catch (err) {
      job.status = "failed";
      job.error = err instanceof Error ? err.message : "curl.exe fallback failed";
      return;
    }
  }

  const controller = new AbortController();
  downloadAborts.set(job.id, controller);
  try {
    const headers: Record<string, string> = {};
    if (existingBytes > 0) {
      headers.Range = `bytes=${existingBytes}-`;
    }
    const resp = await fetch(job.url, {
      headers,
      redirect: "follow",
      signal: controller.signal,
    });
    if (!resp.ok && resp.status !== 206) {
      throw new Error(`HTTP ${resp.status}`);
    }
    const contentLen = Number(resp.headers.get("content-length") || 0);
    if (resp.status === 200) {
      job.totalBytes = contentLen || job.totalBytes;
      job.downloadedBytes = 0;
    } else if (contentLen > 0) {
      job.totalBytes = existingBytes + contentLen;
    }
    const writeStream = fs.createWriteStream(partPath, {
      flags: resp.status === 206 ? "a" : "w",
    });
    const reader = resp.body?.getReader();
    if (!reader) throw new Error("Empty response body");
    let lastTick = Date.now();
    let bytesSinceTick = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      writeStream.write(value);
      job.downloadedBytes += value.byteLength;
      bytesSinceTick += value.byteLength;
      const now = Date.now();
      if (now - lastTick >= 500) {
        job.speedBps = Math.round((bytesSinceTick * 1000) / Math.max(1, now - lastTick));
        lastTick = now;
        bytesSinceTick = 0;
      }
    }
    await new Promise<void>((resolve) => writeStream.end(resolve));
    fs.renameSync(partPath, job.destPath);
    job.status = "completed";
    job.speedBps = 0;
  } catch (err) {
    if (controller.signal.aborted) {
      if (job.status !== "paused") job.status = "paused";
    } else {
      job.status = "failed";
      job.error = err instanceof Error ? err.message : "Download failed";
    }
  } finally {
    downloadAborts.delete(job.id);
  }
}

app.get("/api/hf/downloads", (_req: Request, res: Response) => {
  res.json({ jobs: Array.from(downloadJobs.values()) });
});

app.post("/api/hf/download", express.json(), (req: Request, res: Response) => {
  const body = (req.body ?? {}) as {
    repo?: string;
    filename?: string;
    totalBytes?: number;
    useCurlFallback?: boolean;
  };
  const repo = (body.repo || "").trim();
  const filename = (body.filename || "").trim();
  if (!repo || !filename) {
    res.status(400).json({ error: "Missing repo or filename." });
    return;
  }
  const id = `${repo}::${filename}`;
  const safeName = filename.replace(/[/\\]/g, "_");
  const destPath = path.join(HF_MODELS_DIR, repo.replace("/", "__"), safeName);
  const url = `https://huggingface.co/${repo}/resolve/main/${filename}?download=true`;
  const job: DownloadJob = {
    id,
    repo,
    filename,
    url,
    destPath,
    totalBytes: Number(body.totalBytes || 0),
    downloadedBytes: 0,
    status: "downloading",
    speedBps: 0,
    useCurlFallback: Boolean(body.useCurlFallback),
  };
  downloadJobs.set(id, job);
  void runDownloadJob(job);
  res.json({ ok: true, job });
});

app.post("/api/hf/download/action", express.json(), (req: Request, res: Response) => {
  const body = (req.body ?? {}) as { id?: string; action?: "pause" | "resume" | "retry" | "cancel" };
  const job = body.id ? downloadJobs.get(body.id) : undefined;
  if (!job) {
    res.status(404).json({ error: "Download job not found." });
    return;
  }
  if (body.action === "pause") {
    job.status = "paused";
    downloadAborts.get(job.id)?.abort();
  } else if (body.action === "resume" || body.action === "retry") {
    void runDownloadJob(job);
  } else if (body.action === "cancel") {
    downloadAborts.get(job.id)?.abort();
    downloadJobs.delete(job.id);
    const partPath = `${job.destPath}.part`;
    if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
  }
  res.json({ ok: true, job });
});

app.get("/api/models/registry", (_req: Request, res: Response) => {
  const entries = readJsonSafe<unknown[]>(MODELS_REGISTRY_FILE, []);
  res.json({ models: Array.isArray(entries) ? entries : [] });
});

app.post("/api/models/registry", express.json(), (req: Request, res: Response) => {
  const body = (req.body ?? {}) as { entry?: Record<string, unknown> };
  if (!body.entry || typeof body.entry !== "object") {
    res.status(400).json({ error: "Missing registry entry." });
    return;
  }
  const existing = readJsonSafe<Array<Record<string, unknown>>>(MODELS_REGISTRY_FILE, []);
  const id = String(body.entry.id ?? "");
  const next = [body.entry, ...existing.filter((e) => String(e.id ?? "") !== id)];
  writeJsonAtomic(MODELS_REGISTRY_FILE, next);
  res.json({ ok: true, models: next });
});

app.post("/api/hf/ollama-pull", express.json(), async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as { repo?: string; quant?: string };
  const repo = (body.repo || "").trim();
  const quant = (body.quant || "Q4_K_M").trim();
  if (!repo) {
    res.status(400).json({ error: "Missing repo." });
    return;
  }
  const ollamaRef = `hf.co/${repo}:${quant}`;
  const ollamaBase = process.env.OLLAMA_HOST || "http://127.0.0.1:11434";
  try {
    const resp = await fetch(`${ollamaBase}/api/pull`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: ollamaRef, stream: false }),
      signal: AbortSignal.timeout(15000),
    });
    if (!resp.ok) {
      res.status(resp.status).json({ error: `Ollama pull failed (HTTP ${resp.status})`, model: ollamaRef });
      return;
    }
    res.json({ ok: true, model: ollamaRef });
  } catch (err) {
    res.status(502).json({
      error: `Could not reach Ollama at ${ollamaBase}: ${err instanceof Error ? err.message : String(err)}`,
      model: ollamaRef,
    });
  }
});

// ============================================================================
// Zero-Click Automatic Ollama Discovery & Auto-Configuration
// ============================================================================

async function isOllamaCliInstalled(): Promise<boolean> {
  const cmd = process.platform === "win32" ? "where" : "which";
  return new Promise((resolve) => {
    execFile(cmd, ["ollama"], { timeout: 1500, windowsHide: true }, (err, stdout) => {
      resolve(!err && Boolean((stdout || "").trim()));
    });
  });
}

async function discoverOllamaModels(): Promise<OllamaDiscoveryResult> {
  const ollamaBase = (process.env.OLLAMA_HOST || "http://127.0.0.1:11434")
    .trim()
    .replace(/\/+$/, "");
  const totalRamGb = Number((os.totalmem() / 1024 ** 3).toFixed(2));
  try {
    const resp = await fetch(`${ollamaBase}/api/tags`, {
      signal: AbortSignal.timeout(2000),
    });
    if (resp.ok) {
      const json = (await resp.json()) as { models?: OllamaRawModel[] };
      const rawModels = Array.isArray(json.models) ? json.models : [];
      const models = rawModels
        .filter((m) => Boolean(m?.name || m?.model))
        .map((m) => classifyOllamaModel(m, totalRamGb));
      return {
        installed: true,
        running: true,
        baseUrl: ollamaBase,
        models,
      };
    }
  } catch {
    // Daemon offline or unreachable
  }
  const installed = await isOllamaCliInstalled();
  return {
    installed,
    running: false,
    baseUrl: ollamaBase,
    models: [],
  };
}

async function runOllamaAutoConfigure(options?: {
  forceOfflineMode?: boolean;
}): Promise<{ discovery: OllamaDiscoveryResult; sync: OllamaAutoSyncResult | null }> {
  const discovery = await discoverOllamaModels();
  if (!discovery.running) {
    return { discovery, sync: null };
  }
  const providers = loadCustomProvidersStore();
  const registry = loadCustomRegistry();
  const registryModels = readJsonSafe<Array<Record<string, unknown>>>(
    MODELS_REGISTRY_FILE,
    [],
  );
  const cfg = getRuntimeConfig();
  const customAi = loadCustomAiConfig();
  const totalRamGb = Number((os.totalmem() / 1024 ** 3).toFixed(2));

  const sync = syncOllamaModelsWithStores({
    models: discovery.models,
    providers,
    registry,
    registryModels: Array.isArray(registryModels) ? registryModels : [],
    ollamaBaseUrl: discovery.baseUrl,
    options: {
      forceOfflineMode: Boolean(options?.forceOfflineMode),
      totalRamGb,
      hasGroqKey: Boolean(cfg.groqApiKey),
      hasCustomAssistant: Boolean(
        customAi.chat.enabled && customAi.chat.baseUrl && customAi.chat.model,
      ),
      hasCustomCleanup: Boolean(
        customAi.cleanup.enabled && customAi.cleanup.baseUrl && customAi.cleanup.model,
      ),
    },
  });

  saveCustomProvidersStore(sync.providers);
  saveCustomRegistry(sync.registry);
  writeJsonAtomic(MODELS_REGISTRY_FILE, sync.registryModels);

  return { discovery, sync };
}

app.get("/api/ollama/discover", async (_req: Request, res: Response) => {
  const discovery = await discoverOllamaModels();
  const pCfg = loadProviderConfig();
  const store = loadCustomProvidersStore();
  const activeAssistantId = store.activeByCategory.assistant || "";
  const activeAssistantProf = activeAssistantId
    ? store.profiles.find((p) => p.id === activeAssistantId)
    : undefined;
  res.json({
    ok: true,
    ...discovery,
    autoSyncOnStartup: pCfg.ollamaAutoSync !== false,
    activeAssistantProfileId: activeAssistantId,
    offlineModeActive: activeAssistantProf?.source === "ollama_auto",
    activeAssistantModel: activeAssistantProf?.modelId || "",
  });
});

app.post("/api/ollama/start", async (_req: Request, res: Response) => {
  let discovery = await discoverOllamaModels();
  if (!discovery.running) {
    if (!discovery.installed) {
      res.status(404).json({
        ok: false,
        error: "Ollama is not installed on this PC. Install from https://ollama.com/download.",
        discovery,
      });
      return;
    }
    try {
      const child = spawn("ollama", ["serve"], {
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      });
      child.unref();
      const deadline = Date.now() + 4000;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 400));
        discovery = await discoverOllamaModels();
        if (discovery.running) break;
      }
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : "Failed to start Ollama daemon.",
        discovery,
      });
      return;
    }
  }
  const { sync } = await runOllamaAutoConfigure();
  res.json({
    ok: discovery.running,
    discovery,
    sync: sync
      ? {
          addedCount: sync.addedCount,
          updatedCount: sync.updatedCount,
          removedCount: sync.removedCount,
          activatedCategories: sync.activatedCategories,
          fallbackCategories: sync.fallbackCategories,
          activeByCategory: sync.providers.activeByCategory,
        }
      : null,
  });
});

app.post(
  "/api/ollama/auto-configure",
  express.json({ limit: "16kb" }),
  async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      forceOfflineMode?: boolean;
      autoSyncOnStartup?: boolean;
      switchBackToCloud?: boolean;
    };
    if (typeof body.autoSyncOnStartup === "boolean") {
      saveProviderConfig({ ollamaAutoSync: body.autoSyncOnStartup });
    }
    if (body.switchBackToCloud) {
      const store = loadCustomProvidersStore();
      const nextActive = { ...store.activeByCategory };
      for (const cat of Object.keys(nextActive)) {
        const pid = nextActive[cat];
        const prof = store.profiles.find((p) => p.id === pid);
        if (prof?.source === "ollama_auto") {
          delete nextActive[cat];
        }
      }
      saveCustomProvidersStore({ ...store, activeByCategory: nextActive });
      const discovery = await discoverOllamaModels();
      res.json({
        ok: true,
        discovery,
        activeByCategory: nextActive,
        offlineModeActive: false,
      });
      return;
    }

    const { discovery, sync } = await runOllamaAutoConfigure({
      forceOfflineMode: Boolean(body.forceOfflineMode),
    });
    res.json({
      ok: true,
      discovery,
      activeByCategory: sync?.providers.activeByCategory ?? loadCustomProvidersStore().activeByCategory,
      offlineModeActive: Boolean(body.forceOfflineMode),
      sync: sync
        ? {
            addedCount: sync.addedCount,
            updatedCount: sync.updatedCount,
            removedCount: sync.removedCount,
            activatedCategories: sync.activatedCategories,
            fallbackCategories: sync.fallbackCategories,
          }
        : null,
    });
  },
);

app.post("/api/hf/cloud-run", express.json({ limit: "512kb" }), async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as {
    model?: string;
    prompt?: string;
    policy?: "fastest" | "cheapest";
    isGgufOnly?: boolean;
    baseModelHint?: string;
  };
  const token = getEffectiveHfToken(req);
  if (!token) {
    res.status(503).json({
      error: "HF_TOKEN is not configured. Add your Hugging Face token in Settings & Vault.",
      code: "missing_hf_token",
    });
    return;
  }
  const rawModel = (body.model || "").trim();
  const prompt = (body.prompt || "").trim();
  if (!rawModel || !prompt) {
    res.status(400).json({ error: "Missing model or prompt." });
    return;
  }

  let targetModel = rawModel;
  let resolvedFrom: string | null = null;
  const looksGguf = Boolean(body.isGgufOnly) || /[-_]gguf$/i.test(rawModel);

  if (looksGguf) {
    let cardData: { base_model?: string | string[] } | undefined = body.baseModelHint
      ? { base_model: body.baseModelHint }
      : undefined;
    if (!cardData) {
      try {
        const encodedRepo = rawModel.split("/").map(encodeURIComponent).join("/");
        const metaUrl = `https://huggingface.co/api/models/${encodedRepo}?expand[]=cardData`;
        const metaResp = await fetch(metaUrl, {
          headers: hfHeaders(metaUrl, req),
          signal: AbortSignal.timeout(8000),
        });
        if (metaResp.ok) {
          const metaJson = (await metaResp.json()) as {
            cardData?: { base_model?: string | string[] };
          };
          cardData = metaJson.cardData;
        }
      } catch {
        // ignore metadata lookup errors
      }
    }
    const resolved = resolveCloudModelId(rawModel, cardData, true);
    if (resolved.isGgufOnlyWithoutBase) {
      res.status(400).json({
        error: `${rawModel} is a local-only GGUF quantization repo and has no Hugging Face Cloud Inference endpoint. Click "Inspect & Fit" to download it locally, or search for the official base Safetensors/Instruct repo.`,
        code: "gguf_local_only",
      });
      return;
    }
    targetModel = resolved.targetModel;
    resolvedFrom = resolved.resolvedFrom;
  }

  const routedModel = body.policy ? `${targetModel}:${body.policy}` : `${targetModel}:fastest`;
  try {
    const resp = await fetch("https://router.huggingface.co/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        model: routedModel,
        messages: [{ role: "user", content: prompt }],
        max_tokens: 512,
      }),
      signal: AbortSignal.timeout(25000),
    });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      res.status(resp.status).json({ error: `HF Router HTTP ${resp.status}: ${txt}` });
      return;
    }
    const json = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
    res.json({
      ok: true,
      model: routedModel,
      resolvedFrom,
      activeModel: targetModel,
      reply: json.choices?.[0]?.message?.content?.trim() ?? "",
    });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : "HF Cloud Router failed" });
  }
});

// ============================================================================
// Universal 8-Category Custom Online / Local Provider Manager
// ============================================================================

app.get("/api/providers/custom", (_req: Request, res: Response) => {
  const store = loadCustomProvidersStore();
  res.json({
    ok: true,
    categories: AI_CATEGORIES,
    profiles: store.profiles.map(maskProviderProfile),
    activeByCategory: store.activeByCategory,
  });
});

app.post(
  "/api/providers/custom",
  express.json({ limit: "64kb" }),
  (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Partial<CustomProviderProfile>;
    if (!body.name?.trim() || !body.baseUrl?.trim()) {
      res.status(400).json({ error: "Profile Name and Base URL are required." });
      return;
    }
    const store = loadCustomProvidersStore();
    const { store: nextStore, saved } = upsertProfileInStore(store, {
      ...body,
      name: body.name.trim(),
      baseUrl: body.baseUrl.trim(),
    });
    saveCustomProvidersStore(nextStore);
    res.json({
      ok: true,
      profile: maskProviderProfile(saved),
      activeByCategory: nextStore.activeByCategory,
    });
  },
);

app.delete("/api/providers/custom/:id", (req: Request, res: Response) => {
  const id = String(req.params.id ?? "").trim();
  if (!id) {
    res.status(400).json({ error: "Missing profile id." });
    return;
  }
  const cascaded = deleteProviderCascade(loadCustomRegistry(), loadCustomProvidersStore(), id);
  saveCustomRegistry(cascaded.registry);
  saveCustomProvidersStore(cascaded.providers);
  res.json({ ok: true, activeByCategory: cascaded.providers.activeByCategory });
});

app.post(
  "/api/providers/custom/activate",
  express.json({ limit: "16kb" }),
  (req: Request, res: Response) => {
    const body = (req.body ?? {}) as { category?: string; profileId?: string | null };
    const allCats = getAllCategories(loadCustomRegistry());
    if (!body.category || !allCats.some((c) => c.id === body.category)) {
      res.status(400).json({ error: "Invalid AI category." });
      return;
    }
    const store = loadCustomProvidersStore();
    const nextStore = activateProfileInStore(store, body.category, body.profileId ?? null);
    saveCustomProvidersStore(nextStore);
    res.json({ ok: true, activeByCategory: nextStore.activeByCategory });
  },
);

app.post(
  "/api/providers/custom/fetch-models",
  express.json({ limit: "32kb" }),
  async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Partial<CustomProviderProfile> & { profileId?: string };
    const store = loadCustomProvidersStore();
    const existing = body.profileId ? store.profiles.find((p) => p.id === body.profileId) : undefined;
    const baseUrl = (body.baseUrl ?? existing?.baseUrl ?? "").trim();
    const apiKey = (body.apiKey ?? "").trim() || existing?.apiKey || "";
    const protocol = body.protocol ?? existing?.protocol ?? "openai_compatible";
    if (!baseUrl) {
      res.status(400).json({ error: "Enter a Base URL first." });
      return;
    }
    const endpoint = buildProviderEndpoint(
      {
        protocol,
        baseUrl,
        modelId: body.modelId ?? existing?.modelId ?? "",
        customEndpointPath: body.customEndpointPath,
      },
      "models",
    );
    const headers = buildProviderHeaders({
      protocol,
      apiKey,
      authHeaderStyle: body.authHeaderStyle ?? existing?.authHeaderStyle ?? "bearer",
      authHeaderName: body.authHeaderName ?? existing?.authHeaderName,
      authHeaderPrefix: body.authHeaderPrefix ?? existing?.authHeaderPrefix,
      extraHeaders: body.extraHeaders ?? existing?.extraHeaders,
    });
    try {
      const resp = await fetch(endpoint, {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(10000),
      });
      if (!resp.ok) {
        const txt = await resp.text().catch(() => "");
        res.status(resp.status).json({
          error: redactSecrets(`HTTP ${resp.status} from ${endpoint}: ${txt.slice(0, 200)}`),
        });
        return;
      }
      const data = (await resp.json()) as {
        data?: Array<{ id?: string }>;
        models?: Array<{ id?: string; name?: string }>;
        results?: Array<{ owner?: string; name?: string }>;
      };
      const ids = Array.from(
        new Set(
          [
            ...(data.data ?? []).map((m) => m.id ?? ""),
            ...(data.models ?? []).map((m) => m.id ?? m.name ?? ""),
            ...(data.results ?? []).map((m) => (m.owner && m.name ? `${m.owner}/${m.name}` : m.name ?? "")),
          ].filter(Boolean),
        ),
      );
      res.json({ ok: true, models: ids });
    } catch (err) {
      res.status(502).json({
        error: redactSecrets(err instanceof Error ? err.message : "Failed to fetch models"),
      });
    }
  },
);

app.post(
  "/api/providers/custom/test",
  express.json({ limit: "32kb" }),
  async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Partial<CustomProviderProfile> & { profileId?: string };
    const store = loadCustomProvidersStore();
    const existing = body.profileId ? store.profiles.find((p) => p.id === body.profileId) : undefined;
    const baseUrl = (body.baseUrl ?? existing?.baseUrl ?? "").trim();
    const apiKey = (body.apiKey ?? "").trim() || existing?.apiKey || "";
    const protocol = body.protocol ?? existing?.protocol ?? "openai_compatible";
    const modelId = (body.modelId ?? existing?.modelId ?? "").trim();
    if (!baseUrl) {
      res.status(400).json({ ok: false, error: "Enter a Base URL first." });
      return;
    }

    const headers = buildProviderHeaders({
      protocol,
      apiKey,
      authHeaderStyle: body.authHeaderStyle ?? existing?.authHeaderStyle ?? "bearer",
      authHeaderName: body.authHeaderName ?? existing?.authHeaderName,
      authHeaderPrefix: body.authHeaderPrefix ?? existing?.authHeaderPrefix,
      extraHeaders: body.extraHeaders ?? existing?.extraHeaders,
    });

    const started = Date.now();
    try {
      if (protocol === "anthropic") {
        const ep = buildProviderEndpoint({ protocol, baseUrl, modelId }, "chat");
        const resp = await fetch(ep, {
          method: "POST",
          headers,
          body: JSON.stringify({
            model: modelId || "claude-sonnet-4-20250514",
            max_tokens: 8,
            messages: [{ role: "user", content: "ping" }],
          }),
          signal: AbortSignal.timeout(10000),
        });
        const latencyMs = Date.now() - started;
        if (!resp.ok) {
          const txt = await resp.text().catch(() => "");
          res.status(resp.status).json({
            ok: false,
            status: resp.status,
            latencyMs,
            message: redactSecrets(`Anthropic HTTP ${resp.status}: ${txt.slice(0, 180)}`),
          });
          return;
        }
        res.json({ ok: true, status: resp.status, latencyMs, message: `Anthropic connected (${latencyMs}ms)` });
        return;
      }

      if (protocol === "fal") {
        const ep = buildProviderEndpoint({ protocol, baseUrl, modelId: modelId || "fal-ai/flux/schnell" }, "image");
        res.json({
          ok: Boolean(apiKey),
          status: apiKey ? 200 : 401,
          latencyMs: Date.now() - started,
          message: apiKey ? `fal.ai Key header ready for ${ep}` : "Missing fal.ai API Key",
        });
        return;
      }

      const modelsUrl = buildProviderEndpoint({ protocol, baseUrl, modelId }, "models");
      const resp = await fetch(modelsUrl, {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(10000),
      });
      const latencyMs = Date.now() - started;
      if (!resp.ok) {
        const txt = await resp.text().catch(() => "");
        res.status(resp.status).json({
          ok: false,
          status: resp.status,
          latencyMs,
          message: redactSecrets(`HTTP ${resp.status}: ${txt.slice(0, 180)}`),
        });
        return;
      }
      const j = (await resp.json().catch(() => ({}))) as { data?: unknown[]; results?: unknown[] };
      const modelsCount = Array.isArray(j.data) ? j.data.length : Array.isArray(j.results) ? j.results.length : 0;
      res.json({
        ok: true,
        status: resp.status,
        latencyMs,
        modelsCount,
        message: `Connected (${latencyMs}ms · ${modelsCount} models)`,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        status: 502,
        latencyMs: Date.now() - started,
        message: redactSecrets(err instanceof Error ? err.message : "Connection test failed"),
      });
    }
  },
);

// ============================================================================
// Universal Dynamic Registry, Async Polling, Fallback Chains, Web-AI CDP, Gradio & Config Pack
// ============================================================================

let activeTeachTabWsUrl: string | null = null;

async function executeCustomProfileCall(
  profile: CustomProviderProfile,
  prompt: string,
  inputUrl?: string,
): Promise<{
  ok: boolean;
  status?: number;
  output?: unknown;
  text?: string;
  mediaUrl?: string;
  raw?: unknown;
  error?: string;
}> {
  const endpoint = buildProviderEndpoint(profile, "chat");
  const headers = buildProviderHeaders(profile);
  const payload =
    profile.protocol === "custom_async_rest" || profile.protocol === "custom_rest"
      ? renderJsonTemplate(profile.requestTemplate || "", {
          prompt,
          model: profile.modelId,
          input_url: inputUrl,
        })
      : profile.protocol === "anthropic"
        ? {
            model: profile.modelId || "claude-sonnet-4-20250514",
            max_tokens: 1024,
            messages: [{ role: "user", content: prompt }],
          }
        : profile.protocol === "fal"
          ? { prompt, ...(inputUrl ? { image_url: inputUrl } : {}) }
          : profile.protocol === "replicate"
            ? { version: profile.modelId, input: { prompt, ...(inputUrl ? { image: inputUrl } : {}) } }
            : {
                model: profile.modelId,
                messages: [
                  {
                    role: "user",
                    content: inputUrl
                      ? [
                          { type: "text", text: prompt },
                          { type: "image_url", image_url: { url: inputUrl } },
                        ]
                      : prompt,
                  },
                ],
              };

  const resp = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(30000),
  });
  const rawText = await resp.text().catch(() => "");
  let rawJson: unknown = rawText;
  try {
    rawJson = JSON.parse(rawText);
  } catch {
    // keep rawText
  }
  if (!resp.ok) {
    return {
      ok: false,
      status: resp.status,
      raw: rawJson,
      error: redactSecrets(`HTTP ${resp.status}: ${rawText.slice(0, 240)}`),
    };
  }

  // Async Job Polling Protocol
  if (profile.asyncPoll?.enabled && profile.asyncPoll.statusUrlTemplate) {
    const jobId = String(extractByDotPath(rawJson, profile.asyncPoll.jobIdPath || "id") ?? "");
    if (jobId) {
      const statusUrl = profile.asyncPoll.statusUrlTemplate
        .replace(/\{\{\s*baseUrl\s*\}\}/g, profile.baseUrl)
        .replace(/\{\{\s*job_id\s*\}\}/g, encodeURIComponent(jobId));
      const interval = Math.max(500, profile.asyncPoll.pollIntervalMs || 2500);
      const maxWait = Math.min(180000, Math.max(5000, profile.asyncPoll.maxWaitMs || 180000));
      const deadline = Date.now() + maxWait;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, interval));
        const pResp = await fetch(statusUrl, {
          method: "GET",
          headers,
          signal: AbortSignal.timeout(12000),
        });
        const pJson = await pResp.json().catch(() => ({}));
        const state = evaluatePollStep(pJson, profile.asyncPoll);
        if (state === "done") {
          rawJson = pJson;
          break;
        }
        if (state === "failed") {
          return {
            ok: false,
            status: 500,
            raw: pJson,
            error: redactSecrets(`Async job ${jobId} failed`),
          };
        }
      }
    }
  }

  const extracted = profile.responseDotPath
    ? extractByDotPath(rawJson, profile.responseDotPath)
    : extractByDotPath(rawJson, "choices.0.message.content") ??
      extractByDotPath(rawJson, "data.0.url") ??
      extractByDotPath(rawJson, "content.0.text") ??
      rawJson;

  const strVal = typeof extracted === "string" ? extracted : JSON.stringify(extracted);
  const mediaUrl = /^https?:\/\/\S+/i.test(strVal) ? strVal.trim() : undefined;
  return {
    ok: true,
    status: resp.status,
    output: extracted,
    text: mediaUrl ? undefined : strVal,
    mediaUrl,
    raw: rawJson,
  };
}

async function executeGradioSpace(
  space: GradioSpaceConfig,
  dataArgs: unknown[],
): Promise<{
  ok: boolean;
  text?: string;
  mediaUrls?: string[];
  data?: unknown[];
  error?: string;
}> {
  const host = space.resolvedHost || resolveGradioHost(space.spaceUrlOrSlug);
  if (!host) return { ok: false, error: "Invalid Gradio Space host." };
  const token = getEffectiveHfToken();
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token && host.includes(".hf.space")) {
    headers.Authorization = `Bearer ${token}`;
  }
  const ep = space.endpointName.startsWith("/") ? space.endpointName : `/${space.endpointName}`;
  const prefixes = space.apiPrefix === "" ? ["", "/gradio_api"] : ["/gradio_api", ""];

  for (const prefix of prefixes) {
    try {
      const postUrl = `${host}${prefix}/call${ep}`;
      const pResp = await fetch(postUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({ data: dataArgs }),
        signal: AbortSignal.timeout(15000),
      });
      if (!pResp.ok) continue;
      const pJson = (await pResp.json()) as { event_id?: string };
      if (!pJson.event_id) continue;

      const sseUrl = `${host}${prefix}/call${ep}/${encodeURIComponent(pJson.event_id)}`;
      const sseResp = await fetch(sseUrl, {
        method: "GET",
        headers: token && host.includes(".hf.space") ? { Authorization: `Bearer ${token}` } : {},
        signal: AbortSignal.timeout(60000),
      });
      if (!sseResp.ok) {
        return { ok: false, error: `Gradio SSE HTTP ${sseResp.status}` };
      }
      const sseText = await sseResp.text();
      const parsed = parseGradioSseEvents(sseText);
      if (parsed.status === "error") {
        return { ok: false, error: parsed.error || "Gradio execution failed" };
      }
      return {
        ok: true,
        text: parsed.textOutput,
        mediaUrls: parsed.mediaUrls,
        data: parsed.data,
      };
    } catch {
      // try next prefix
    }
  }
  return { ok: false, error: `Could not invoke Gradio Space at ${host}${ep}` };
}

async function executeWebAiConnector(
  connector: WebAiConnector,
  prompt: string,
): Promise<{
  ok: boolean;
  text?: string;
  mediaUrl?: string;
  handoffRequired?: boolean;
  handoffReason?: string;
  error?: string;
}> {
  const cdp = await probeCdpStatus();
  if (!cdp.connected) {
    return {
      ok: false,
      handoffRequired: true,
      handoffReason: "Chrome/Edge Debug (:9222) is offline. Launch Chrome Debug in Autonomous Studio or Model Hub.",
      error: "Chrome CDP (:9222) is not running.",
    };
  }
  const tabs = (cdp.tabs as Array<{ id: string; url: string; type: string; webSocketDebuggerUrl?: string }>)
    .filter((t) => t.type === "page" && t.webSocketDebuggerUrl);
  let target = tabs.find((t) => {
    try {
      return new URL(t.url).hostname === new URL(connector.url).hostname;
    } catch {
      return false;
    }
  }) ?? tabs[0];

  if (!target?.webSocketDebuggerUrl) {
    return { ok: false, error: "No open Chrome Debug tab available." };
  }

  try {
    if (!target.url.startsWith(connector.url.slice(0, 20))) {
      await sendCdpWsCommand(target.webSocketDebuggerUrl, "Page.navigate", { url: connector.url });
      await new Promise((r) => setTimeout(r, 2500));
    }
    const probeRes = (await sendCdpWsCommand(target.webSocketDebuggerUrl, "Runtime.evaluate", {
      expression: `(() => ({
        text: (document.body.innerText || '').slice(0, 2500),
        hasPrompt: Boolean(document.querySelector(${JSON.stringify(connector.promptSelector)}))
      }))()`,
      returnByValue: true,
    })) as { result?: { value?: { text?: string; hasPrompt?: boolean } } };

    const info = probeRes?.result?.value ?? { text: "", hasPrompt: false };
    const handoff = detectWebAiHandoff(info.text || "", Boolean(info.hasPrompt));
    if (handoff.handoffRequired) {
      return {
        ok: false,
        handoffRequired: true,
        handoffReason: `${handoff.reason} (${connector.name})`,
        error: handoff.reason,
      };
    }

    await sendCdpWsCommand(target.webSocketDebuggerUrl, "Runtime.evaluate", {
      expression: `(() => {
        const el = document.querySelector(${JSON.stringify(connector.promptSelector)});
        if (!el) return false;
        el.focus();
        if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
          el.value = ${JSON.stringify(prompt)};
          el.dispatchEvent(new Event('input', { bubbles: true }));
        } else {
          el.textContent = ${JSON.stringify(prompt)};
          el.dispatchEvent(new InputEvent('input', { bubbles: true, data: ${JSON.stringify(prompt)} }));
        }
        const btn = ${connector.submitSelector ? `document.querySelector(${JSON.stringify(connector.submitSelector)})` : "null"};
        if (btn) btn.click();
        else if (${Boolean(connector.submitByEnter)}) {
          el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
        }
        return true;
      })()`,
      returnByValue: true,
    });

    await new Promise((r) => setTimeout(r, Math.min(8000, connector.timeoutMs || 8000)));
    const outRes = (await sendCdpWsCommand(target.webSocketDebuggerUrl, "Runtime.evaluate", {
      expression: `(() => {
        const nodes = document.querySelectorAll(${JSON.stringify(connector.resultSelector)});
        const last = nodes.length ? nodes[nodes.length - 1] : null;
        const mediaEl = ${connector.mediaSelector ? `document.querySelector(${JSON.stringify(connector.mediaSelector)})` : "null"};
        return {
          text: last ? (last.innerText || last.textContent || '').trim() : '',
          mediaUrl: mediaEl ? (mediaEl.src || mediaEl.href || '') : ''
        };
      })()`,
      returnByValue: true,
    })) as { result?: { value?: { text?: string; mediaUrl?: string } } };

    const extracted = outRes?.result?.value ?? {};
    return {
      ok: Boolean(extracted.text || extracted.mediaUrl),
      text: extracted.text,
      mediaUrl: extracted.mediaUrl || undefined,
      error: extracted.text || extracted.mediaUrl ? undefined : "No response extracted yet.",
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Web-AI CDP execution failed" };
  }
}

async function executeCategoryWithFallback(
  categoryId: string,
  prompt: string,
  inputUrl?: string,
) {
  const reg = loadCustomRegistry();
  const store = loadCustomProvidersStore();
  let chain = reg.fallbackChains[categoryId] ?? [];

  if (chain.length === 0) {
    const activeId = store.activeByCategory[categoryId];
    if (activeId) {
      const prof = store.profiles.find((p) => p.id === activeId);
      if (prof) {
        chain = [{ id: `auto-${prof.id}`, kind: "custom_api", targetId: prof.id, label: prof.name, enabled: true }];
      }
    }
  }

  if (chain.length === 0) {
    return {
      ok: false,
      error: `No providers configured in Priority Fallback Chain for category "${categoryId}". Add one in Model Hub.`,
      fallbackAttempts: [],
    };
  }

  return executeFallbackChain(chain, async (entry: FallbackChainEntry) => {
    if (entry.kind === "custom_api") {
      const prof = store.profiles.find((p) => p.id === entry.targetId);
      if (!prof) return { ok: false, error: `Custom API profile ${entry.targetId} not found` };
      const r = await executeCustomProfileCall(prof, prompt, inputUrl);
      return { ok: r.ok, status: r.status, data: r, error: r.error };
    }
    if (entry.kind === "gradio") {
      const sp = reg.gradioSpaces.find((g) => g.id === entry.targetId);
      if (!sp) return { ok: false, error: `Gradio Space ${entry.targetId} not found` };
      const r = await executeGradioSpace(sp, [prompt]);
      return { ok: r.ok, data: r, error: r.error };
    }
    if (entry.kind === "web_ai") {
      const wc = reg.webAiConnectors.find((w) => w.id === entry.targetId);
      if (!wc) return { ok: false, error: `Web-AI connector ${entry.targetId} not found` };
      const r = await executeWebAiConnector(wc, prompt);
      return { ok: r.ok, data: r, error: r.error };
    }
    return { ok: false, error: `Unsupported fallback entry kind: ${entry.kind}` };
  });
}

app.post(
  "/api/providers/custom/dry-run",
  express.json({ limit: "64kb" }),
  async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Partial<CustomProviderProfile> & {
      profileId?: string;
      testPrompt?: string;
    };
    const store = loadCustomProvidersStore();
    const existing = body.profileId ? store.profiles.find((p) => p.id === body.profileId) : undefined;
    const profile: CustomProviderProfile = {
      id: existing?.id ?? "dry-run",
      name: body.name ?? existing?.name ?? "Dry Run",
      presetId: body.presetId ?? existing?.presetId ?? "custom",
      category: body.category ?? existing?.category ?? "assistant",
      categories: [body.category ?? existing?.category ?? "assistant"],
      protocol: body.protocol ?? existing?.protocol ?? "openai_compatible",
      baseUrl: (body.baseUrl ?? existing?.baseUrl ?? "").trim(),
      apiKey: (body.apiKey ?? "").trim() || existing?.apiKey || "",
      modelId: (body.modelId ?? existing?.modelId ?? "").trim(),
      customEndpointPath: body.customEndpointPath ?? existing?.customEndpointPath,
      requestTemplate: body.requestTemplate ?? existing?.requestTemplate,
      responseDotPath: body.responseDotPath ?? existing?.responseDotPath,
      asyncPoll: body.asyncPoll ?? existing?.asyncPoll,
      authHeaderStyle: body.authHeaderStyle ?? existing?.authHeaderStyle ?? "bearer",
      authHeaderName: body.authHeaderName ?? existing?.authHeaderName,
      authHeaderPrefix: body.authHeaderPrefix ?? existing?.authHeaderPrefix,
      extraHeaders: body.extraHeaders ?? existing?.extraHeaders,
      updatedAt: new Date().toISOString(),
    };
    if (!profile.baseUrl) {
      res.status(400).json({ ok: false, error: "Enter a Base URL first." });
      return;
    }
    const endpoint = buildProviderEndpoint(profile, "chat");
    const headers = buildProviderHeaders(profile);
    const redactedHeaders: Record<string, string> = {};
    for (const [k, v] of Object.entries(headers)) {
      redactedHeaders[k] = /^(authorization|x-api-key)$/i.test(k) ? redactSecrets(v) || "***" : v;
    }
    const prompt = body.testPrompt || "Hello from AetherOS Dry-Run";
    const renderedPayload =
      profile.protocol === "custom_async_rest" || profile.protocol === "custom_rest"
        ? renderJsonTemplate(profile.requestTemplate || "", { prompt, model: profile.modelId })
        : { model: profile.modelId, messages: [{ role: "user", content: prompt }] };
    try {
      const result = await executeCustomProfileCall(profile, prompt);
      res.json({
        ok: result.ok,
        resolvedUrl: endpoint,
        redactedHeaders,
        renderedPayload,
        status: result.status ?? 200,
        extractedOutput: result.output ?? result.text ?? result.mediaUrl ?? null,
        rawSnippet: redactSecrets(JSON.stringify(result.raw ?? "").slice(0, 600)),
        error: result.error,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        resolvedUrl: endpoint,
        redactedHeaders,
        renderedPayload,
        error: redactSecrets(err instanceof Error ? err.message : "Dry-run failed"),
      });
    }
  },
);

app.get("/api/registry", (_req: Request, res: Response) => {
  const registry = loadCustomRegistry();
  res.json({
    ok: true,
    registry,
    allCategories: getAllCategories(registry),
  });
});

app.post(
  "/api/registry/categories",
  express.json({ limit: "32kb" }),
  (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      id?: string;
      name?: string;
      description?: string;
      icon?: string;
      inputType?: "text" | "image" | "audio" | "video" | "file" | "json";
      outputType?: "text" | "image" | "audio" | "video" | "file" | "json";
    };
    const name = (body.name ?? "").trim();
    const rawId = (body.id ?? name).trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");
    if (!name || !rawId) {
      res.status(400).json({ error: "Category name and slug/id are required." });
      return;
    }
    const reg = loadCustomRegistry();
    const cat = {
      id: rawId,
      name,
      shortLabel: name.slice(0, 18),
      description: (body.description ?? `Custom AI category: ${name}`).trim(),
      icon: body.icon || "sparkles",
      inputType: body.inputType ?? "text",
      outputType: body.outputType ?? "text",
      builtin: false,
    };
    const existingIdx = reg.customCategories.findIndex((c) => c.id === rawId);
    if (existingIdx >= 0) reg.customCategories[existingIdx] = cat;
    else reg.customCategories.push(cat);
    saveCustomRegistry(reg);
    res.json({ ok: true, category: cat, allCategories: getAllCategories(reg) });
  },
);

app.delete("/api/registry/categories/:id", (req: Request, res: Response) => {
  const id = String(req.params.id ?? "").trim();
  const cascaded = deleteCategoryCascade(loadCustomRegistry(), loadCustomProvidersStore(), id);
  if (!cascaded.deleted) {
    res.status(400).json({ error: "Built-in categories cannot be deleted (or category not found)." });
    return;
  }
  saveCustomRegistry(cascaded.registry);
  saveCustomProvidersStore(cascaded.providers);
  res.json({ ok: true, allCategories: getAllCategories(cascaded.registry) });
});

app.delete("/api/registry/web-ai/:id", (req: Request, res: Response) => {
  const id = String(req.params.id ?? "").trim();
  const nextReg = deleteWebAiCascade(loadCustomRegistry(), id);
  saveCustomRegistry(nextReg);
  res.json({ ok: true, connectors: nextReg.webAiConnectors });
});

app.delete("/api/registry/gradio/:id", (req: Request, res: Response) => {
  const id = String(req.params.id ?? "").trim();
  const nextReg = deleteGradioCascade(loadCustomRegistry(), id);
  saveCustomRegistry(nextReg);
  res.json({ ok: true, spaces: nextReg.gradioSpaces });
});

app.delete("/api/registry/languages/:id", (req: Request, res: Response) => {
  const id = String(req.params.id ?? "").trim();
  const reg = loadCustomRegistry();
  reg.customLanguages = reg.customLanguages.filter((l) => l.id !== id);
  saveCustomRegistry(reg);
  res.json({ ok: true, customLanguages: reg.customLanguages });
});

app.delete("/api/registry/hardware-specs/:id", (req: Request, res: Response) => {
  const id = String(req.params.id ?? "").trim();
  const reg = loadCustomRegistry();
  reg.customHardwareSpecs = reg.customHardwareSpecs.filter((h) => h.id !== id);
  saveCustomRegistry(reg);
  res.json({ ok: true, customHardwareSpecs: reg.customHardwareSpecs });
});

app.delete("/api/registry/personas/:id", (req: Request, res: Response) => {
  const id = String(req.params.id ?? "").trim();
  const reg = loadCustomRegistry();
  reg.customPersonas = reg.customPersonas.filter((p) => p.id !== id);
  saveCustomRegistry(reg);
  res.json({ ok: true, customPersonas: reg.customPersonas });
});

app.delete("/api/registry/software/:id", (req: Request, res: Response) => {
  const id = String(req.params.id ?? "").trim();
  const reg = loadCustomRegistry();
  reg.customSoftware = reg.customSoftware.filter((s) => s.id !== id);
  saveCustomRegistry(reg);
  res.json({ ok: true, customSoftware: reg.customSoftware });
});

app.delete("/api/registry/avatars/:id", (req: Request, res: Response) => {
  const id = String(req.params.id ?? "").trim();
  const reg = loadCustomRegistry();
  reg.customAvatarPresets = reg.customAvatarPresets.filter((a) => a.id !== id);
  saveCustomRegistry(reg);
  res.json({ ok: true, customAvatarPresets: reg.customAvatarPresets });
});

app.delete("/api/registry/phone-greetings/:id", (req: Request, res: Response) => {
  const id = String(req.params.id ?? "").trim();
  const reg = loadCustomRegistry();
  reg.customPhoneGreetings = reg.customPhoneGreetings.filter((g) => g.id !== id);
  saveCustomRegistry(reg);
  res.json({ ok: true, customPhoneGreetings: reg.customPhoneGreetings });
});

app.post("/api/registry/clear-all", (_req: Request, res: Response) => {
  const empty = createEmptyRegistry();
  empty.webAiConnectors = [...DEFAULT_WEB_AI_TEMPLATES];
  saveCustomRegistry(empty);
  const store = loadCustomProvidersStore();
  saveCustomProvidersStore({ ...store, profiles: [], activeByCategory: {} });
  res.json({ ok: true, allCategories: getAllCategories(empty) });
});

const MEDIA_DIR = path.join(LOGS_DIR, "media");

app.post(
  "/api/media/upload",
  express.raw({ type: ["image/*", "audio/*", "video/*", "application/octet-stream"], limit: "25mb" }),
  (req: Request, res: Response) => {
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (buf.length === 0) {
      res.status(400).json({ error: "Empty media payload." });
      return;
    }
    const rawName = typeof req.query.filename === "string" ? path.basename(req.query.filename) : `media-${Date.now()}.bin`;
    const safeName = `${Date.now()}-${rawName.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    fs.mkdirSync(MEDIA_DIR, { recursive: true });
    fs.writeFileSync(path.join(MEDIA_DIR, safeName), buf);
    res.json({ ok: true, filename: safeName, url: `/api/media/${encodeURIComponent(safeName)}` });
  },
);

app.get("/api/media/:filename", (req: Request, res: Response) => {
  const safeName = path.basename(String(req.params.filename ?? ""));
  const full = path.join(MEDIA_DIR, safeName);
  if (!safeName || !fs.existsSync(full)) {
    res.status(404).json({ error: "Media file not found." });
    return;
  }
  res.sendFile(full);
});

app.post(
  "/api/registry/items",
  express.json({ limit: "64kb" }),
  (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      bucket?: keyof AetherCustomRegistry;
      action?: "add" | "remove";
      item?: unknown;
      id?: string;
    };
    const reg = loadCustomRegistry();
    const bucket = body.bucket;
    if (!bucket || !(bucket in reg)) {
      res.status(400).json({ error: "Invalid registry bucket." });
      return;
    }
    const list = reg[bucket];
    if (!Array.isArray(list)) {
      res.status(400).json({ error: "Bucket is not a list." });
      return;
    }
    if (body.action === "remove") {
      (reg as unknown as Record<string, unknown[]>)[bucket] = list.filter((x) => {
        if (typeof x === "string") return x !== body.id;
        return (x as { id?: string })?.id !== body.id;
      });
    } else if (body.item !== undefined) {
      if (typeof body.item === "string") {
        if (!list.includes(body.item as never)) list.push(body.item as never);
      } else if (body.item && typeof body.item === "object") {
        const obj = body.item as { id?: string };
        if (!obj.id) obj.id = `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const idx = list.findIndex((x) => (x as { id?: string })?.id === obj.id);
        if (idx >= 0) list[idx] = obj as never;
        else list.push(obj as never);
      }
    }
    saveCustomRegistry(reg);
    res.json({ ok: true, registry: reg });
  },
);

app.post(
  "/api/registry/fallback-chain",
  express.json({ limit: "32kb" }),
  (req: Request, res: Response) => {
    const body = (req.body ?? {}) as { categoryId?: string; entries?: FallbackChainEntry[] };
    if (!body.categoryId || !Array.isArray(body.entries)) {
      res.status(400).json({ error: "categoryId and entries[] are required." });
      return;
    }
    const reg = loadCustomRegistry();
    reg.fallbackChains[body.categoryId] = body.entries;
    saveCustomRegistry(reg);
    res.json({ ok: true, fallbackChains: reg.fallbackChains });
  },
);

app.post(
  "/api/registry/run-category",
  express.json({ limit: "256kb" }),
  async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as { categoryId?: string; prompt?: string; inputUrl?: string };
    if (!body.categoryId || !body.prompt) {
      res.status(400).json({ error: "categoryId and prompt are required." });
      return;
    }
    const result = await executeCategoryWithFallback(body.categoryId, body.prompt, body.inputUrl);
    res.status(result.ok ? 200 : 502).json(result);
  },
);

// --- Web-AI Chrome CDP Connectors & Teach Once Recorder ---

app.get("/api/web-ai/connectors", (_req: Request, res: Response) => {
  res.json({ ok: true, connectors: loadCustomRegistry().webAiConnectors });
});

app.post(
  "/api/web-ai/connectors",
  express.json({ limit: "32kb" }),
  (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Partial<WebAiConnector>;
    if (!body.name?.trim() || !body.url?.trim()) {
      res.status(400).json({ error: "Connector name and URL are required." });
      return;
    }
    const reg = loadCustomRegistry();
    const id = body.id?.trim() || `webai-${Date.now()}`;
    const nextConn: WebAiConnector = {
      id,
      name: body.name.trim(),
      categoryId: body.categoryId || "assistant",
      url: body.url.trim(),
      promptSelector: body.promptSelector || "textarea",
      submitSelector: body.submitSelector || "button[type='submit']",
      submitByEnter: body.submitByEnter ?? true,
      resultSelector: body.resultSelector || ".prose",
      mediaSelector: body.mediaSelector,
      generatingIndicatorSelector: body.generatingIndicatorSelector,
      timeoutMs: body.timeoutMs ?? 90000,
      responseMode: body.responseMode ?? "text",
    };
    const idx = reg.webAiConnectors.findIndex((c) => c.id === id);
    if (idx >= 0) reg.webAiConnectors[idx] = nextConn;
    else reg.webAiConnectors.unshift(nextConn);
    saveCustomRegistry(reg);
    res.json({ ok: true, connector: nextConn, connectors: reg.webAiConnectors });
  },
);

app.delete("/api/web-ai/connectors/:id", (req: Request, res: Response) => {
  const id = String(req.params.id ?? "").trim();
  const nextReg = deleteWebAiCascade(loadCustomRegistry(), id);
  saveCustomRegistry(nextReg);
  res.json({ ok: true, connectors: nextReg.webAiConnectors });
});

app.post(
  "/api/web-ai/run",
  express.json({ limit: "128kb" }),
  async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as { connectorId?: string; prompt?: string };
    const reg = loadCustomRegistry();
    const conn = reg.webAiConnectors.find((c) => c.id === body.connectorId);
    if (!conn || !body.prompt?.trim()) {
      res.status(400).json({ error: "Valid connectorId and prompt are required." });
      return;
    }
    const result = await executeWebAiConnector(conn, body.prompt.trim());
    res.status(result.ok ? 200 : result.handoffRequired ? 409 : 502).json(result);
  },
);

app.post(
  "/api/web-ai/teach/start",
  express.json({ limit: "16kb" }),
  async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as { url?: string; cdpPort?: number };
    const targetUrl = (body.url || "").trim();
    if (!targetUrl) {
      res.status(400).json({ error: "Target URL is required." });
      return;
    }
    const cdpPort =
      typeof body.cdpPort === "number" && body.cdpPort >= 1024 && body.cdpPort <= 65535
        ? Math.floor(body.cdpPort)
        : CDP_PORT;
    const cdp = await getCdpStatus(cdpPort);
    if (!cdp.connected) {
      res.status(503).json({
        error: "Chrome Debug (:9222) is offline. Click Launch Chrome (Debug) first.",
      });
      return;
    }
    const tabs = (cdp.tabs as Array<{ type: string; webSocketDebuggerUrl?: string }>)
      .filter((t) => t.type === "page" && t.webSocketDebuggerUrl);
    const tab = tabs[0];
    if (!tab?.webSocketDebuggerUrl) {
      res.status(404).json({ error: "No Chrome Debug page tab found." });
      return;
    }
    activeTeachTabWsUrl = tab.webSocketDebuggerUrl;
    await sendCdpWsCommand(activeTeachTabWsUrl, "Page.navigate", { url: targetUrl });
    await new Promise((r) => setTimeout(r, 2000));
    await sendCdpWsCommand(activeTeachTabWsUrl, "Runtime.evaluate", {
      expression: buildTeachOnceOverlayScript(),
      returnByValue: true,
    });
    res.json({ ok: true, message: "Teach Once picker active in Chrome Debug window." });
  },
);

app.get("/api/web-ai/teach/poll", async (_req: Request, res: Response) => {
  if (!activeTeachTabWsUrl) {
    res.json({ ok: false, done: false });
    return;
  }
  try {
    const out = (await sendCdpWsCommand(activeTeachTabWsUrl, "Runtime.evaluate", {
      expression: "window.__aetherTeachResult || { done: false }",
      returnByValue: true,
    })) as { result?: { value?: { done?: boolean; promptSelector?: string; submitSelector?: string; resultSelector?: string } } };
    const val = out?.result?.value ?? { done: false };
    res.json({ ok: true, ...val });
  } catch {
    res.json({ ok: false, done: false });
  }
});

app.post("/api/web-ai/teach/stop", async (_req: Request, res: Response) => {
  if (activeTeachTabWsUrl) {
    try {
      await sendCdpWsCommand(activeTeachTabWsUrl, "Runtime.evaluate", {
        expression: "window.__aetherTeachCleanup && window.__aetherTeachCleanup()",
        returnByValue: true,
      });
    } catch {
      // ignore
    }
    activeTeachTabWsUrl = null;
  }
  res.json({ ok: true });
});

// --- Hugging Face Gradio Space Connector (Zero API Key) ---

app.get("/api/gradio/spaces", (_req: Request, res: Response) => {
  res.json({ ok: true, spaces: loadCustomRegistry().gradioSpaces });
});

app.post(
  "/api/gradio/spaces",
  express.json({ limit: "32kb" }),
  (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Partial<GradioSpaceConfig>;
    if (!body.name?.trim() || !body.spaceUrlOrSlug?.trim()) {
      res.status(400).json({ error: "Space name and URL/slug are required." });
      return;
    }
    const reg = loadCustomRegistry();
    const id = body.id?.trim() || `gradio-${Date.now()}`;
    const sp: GradioSpaceConfig = {
      id,
      name: body.name.trim(),
      categoryId: body.categoryId || "assistant",
      spaceUrlOrSlug: body.spaceUrlOrSlug.trim(),
      resolvedHost: body.resolvedHost || resolveGradioHost(body.spaceUrlOrSlug),
      apiPrefix: body.apiPrefix ?? "/gradio_api",
      endpointName: body.endpointName || "/predict",
      outputType: body.outputType || "text",
    };
    const idx = reg.gradioSpaces.findIndex((s) => s.id === id);
    if (idx >= 0) reg.gradioSpaces[idx] = sp;
    else reg.gradioSpaces.unshift(sp);
    saveCustomRegistry(reg);
    res.json({ ok: true, space: sp, spaces: reg.gradioSpaces });
  },
);

app.delete("/api/gradio/spaces/:id", (req: Request, res: Response) => {
  const id = String(req.params.id ?? "").trim();
  const nextReg = deleteGradioCascade(loadCustomRegistry(), id);
  saveCustomRegistry(nextReg);
  res.json({ ok: true, spaces: nextReg.gradioSpaces });
});

app.post(
  "/api/gradio/inspect",
  express.json({ limit: "16kb" }),
  async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as { spaceUrlOrSlug?: string };
    const raw = (body.spaceUrlOrSlug ?? "").trim();
    if (!raw) {
      res.status(400).json({ error: "Enter a Hugging Face Space URL or owner/repo." });
      return;
    }
    let spaceMeta: { host?: string; subdomain?: string } | undefined;
    const hfMatch = raw.match(/huggingface\.co\/spaces\/([^/]+\/[^/?#]+)/i) || (/^[^/]+\/[^/]+$/.test(raw) ? [raw, raw] : null);
    if (hfMatch?.[1]) {
      try {
        const metaUrl = `https://huggingface.co/api/spaces/${hfMatch[1]}`;
        const mResp = await fetch(metaUrl, { headers: hfHeaders(metaUrl, req), signal: AbortSignal.timeout(8000) });
        if (mResp.ok) {
          spaceMeta = (await mResp.json()) as { host?: string; subdomain?: string };
        }
      } catch {
        // fallback to slug conversion
      }
    }
    const host = resolveGradioHost(raw, spaceMeta);
    const token = getEffectiveHfToken(req);
    const headers: Record<string, string> = {};
    if (token && host.includes(".hf.space")) headers.Authorization = `Bearer ${token}`;

    for (const prefix of ["/gradio_api", ""] as const) {
      try {
        const infoResp = await fetch(`${host}${prefix}/info`, { headers, signal: AbortSignal.timeout(10000) });
        if (infoResp.ok) {
          const infoJson = await infoResp.json();
          const endpoints = parseGradioInfo(infoJson);
          res.json({ ok: true, resolvedHost: host, apiPrefix: prefix, endpoints });
          return;
        }
      } catch {
        // try next prefix
      }
    }
    res.status(502).json({
      ok: false,
      resolvedHost: host,
      error: `Could not inspect Gradio info at ${host}/gradio_api/info or /info (Space may be sleeping or private).`,
    });
  },
);

app.post(
  "/api/gradio/run",
  express.json({ limit: "128kb" }),
  async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as { spaceId?: string; space?: GradioSpaceConfig; data?: unknown[] };
    const reg = loadCustomRegistry();
    const sp = body.space ?? reg.gradioSpaces.find((s) => s.id === body.spaceId);
    if (!sp) {
      res.status(400).json({ error: "Gradio Space configuration is required." });
      return;
    }
    const result = await executeGradioSpace(sp, Array.isArray(body.data) ? body.data : []);
    res.status(result.ok ? 200 : 502).json(result);
  },
);

// --- Safe Config Pack Export / Import (.aetherpack.json) ---

app.get("/api/config/export-pack", (_req: Request, res: Response) => {
  const pack = exportConfigPack(loadCustomRegistry(), loadCustomProvidersStore());
  res.setHeader("Content-Disposition", 'attachment; filename="aether-config.aetherpack.json"');
  res.json(pack);
});

app.post(
  "/api/config/import-pack",
  express.json({ limit: "2mb" }),
  (req: Request, res: Response) => {
    const pack = req.body;
    if (!pack || pack.format !== "aether-config-pack-v1") {
      res.status(400).json({ error: "Invalid .aetherpack.json format." });
      return;
    }
    const merged = importConfigPack(loadCustomRegistry(), loadCustomProvidersStore(), pack);
    saveCustomRegistry(merged.registry);
    saveCustomProvidersStore(merged.providers);
    res.json({ ok: true, importedCount: merged.importedCount, allCategories: getAllCategories(merged.registry) });
  },
);

// ============================================================================
// Step 5: Safety Gate, Time Machine Undo, Managed Processes, UIPI & MCP Hub
// ============================================================================

const AETHER_UNDO_DIR = path.join(LOGS_DIR, ".aether-undo");
const UNDO_MANIFEST_FILE = path.join(LOGS_DIR, "undo_history.json");
const MCP_SERVERS_FILE = path.join(LOGS_DIR, "mcp_servers.json");
const sessionFileCache = new SessionFileCache();

let currentAgentPersona: AgentPersona = "full_autonomous";
let agentKillSwitchHalted = false;
let pendingApproval: {
  id: string;
  toolName: string;
  args: Record<string, unknown>;
  tier: number;
  summary: string;
} | null = null;

function savedPrefsFallback(reqLang: unknown): "en" | "hi" | "gu" {
  if (reqLang === "hi" || reqLang === "gu" || reqLang === "en") return reqLang;
  return loadVoicePrefs().preferredLanguage ?? "en";
}

interface ManagedProcessInfo {
  id: string;
  name: string;
  command: string;
  cwd: string;
  pid: number | undefined;
  status: "running" | "exited" | "killed";
  ports: number[];
  logs: string[];
  startedAt: string;
  child?: ChildProcess;
}

const managedProcesses = new Map<string, ManagedProcessInfo>();

function spawnManagedProcess(
  name: string,
  command: string,
  args: string[],
  cwd: string,
): string {
  const id = `proc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const child = spawn(command, args, {
    cwd,
    shell: process.platform === "win32",
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const info: ManagedProcessInfo = {
    id,
    name,
    command: `${command} ${args.join(" ")}`,
    cwd,
    pid: child.pid,
    status: "running",
    ports: [],
    logs: [],
    startedAt: new Date().toISOString(),
    child,
  };
  const pushLog = (chunk: Buffer) => {
    const clean = redactSecrets(chunk.toString("utf8"));
    for (const line of clean.split(/\r?\n/)) {
      if (!line.trim()) continue;
      info.logs.push(line);
      if (info.logs.length > 120) info.logs.shift();
      const portMatch = line.match(/(?:localhost|127\.0\.0\.1|0\.0\.0\.0):(\d{2,5})/i);
      if (portMatch?.[1]) {
        const p = Number(portMatch[1]);
        if (p > 0 && p < 65536 && !info.ports.includes(p)) info.ports.push(p);
      }
    }
  };
  child.stdout?.on("data", pushLog);
  child.stderr?.on("data", pushLog);
  child.on("exit", () => {
    if (info.status === "running") info.status = "exited";
  });
  managedProcesses.set(id, info);
  return id;
}

async function checkUipiPreflightServer(): Promise<{
  elevated: boolean;
  uac_active: boolean;
  handoff_required: boolean;
  message: string;
}> {
  if (process.platform !== "win32") {
    return { elevated: false, uac_active: false, handoff_required: false, message: "OK" };
  }
  try {
    const ps = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public class UipiCheck {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder sb, int max);
}
"@
$h = [UipiCheck]::GetForegroundWindow()
if ($h -eq [IntPtr]::Zero) { Write-Output "UAC_SECURE_DESKTOP"; exit 0 }
$sb = New-Object System.Text.StringBuilder 256
[void][UipiCheck]::GetWindowText($h, $sb, 256)
Write-Output $sb.ToString()
`;
    const title = await new Promise<string>((resolve) => {
      execFile("powershell", ["-NoProfile", "-Command", ps], { timeout: 2000, windowsHide: true }, (_e, stdout) =>
        resolve(String(stdout || "").trim()),
      );
    });
    if (title === "UAC_SECURE_DESKTOP" || /user account control/i.test(title)) {
      return {
        elevated: true,
        uac_active: true,
        handoff_required: true,
        message: "Admin/UAC window detected — please click Yes or handle this step, then say continue.",
      };
    }
  } catch {
    // ignore
  }
  return { elevated: false, uac_active: false, handoff_required: false, message: "OK" };
}

app.get("/api/agent/persona", (_req: Request, res: Response) => {
  res.json({ persona: currentAgentPersona, halted: agentKillSwitchHalted });
});

app.post("/api/agent/persona", express.json(), (req: Request, res: Response) => {
  const p = (req.body as { persona?: AgentPersona })?.persona;
  if (p === "voice_chat_only" || p === "office_helper" || p === "full_autonomous") {
    currentAgentPersona = p;
  }
  res.json({ ok: true, persona: currentAgentPersona });
});

app.get("/api/agent/undo", (_req: Request, res: Response) => {
  res.json({ entries: loadUndoHistory(UNDO_MANIFEST_FILE) });
});

app.post("/api/agent/undo", express.json(), (req: Request, res: Response) => {
  const id = (req.body as { id?: string })?.id;
  const result = undoSnapshot(UNDO_MANIFEST_FILE, id);
  if (!result.ok) {
    res.status(404).json(result);
    return;
  }
  res.json(result);
});

app.get("/api/agent/processes", (_req: Request, res: Response) => {
  const list = Array.from(managedProcesses.values()).map(({ child: _c, ...rest }) => rest);
  res.json({ processes: list });
});

app.post("/api/agent/processes/stop", express.json(), (req: Request, res: Response) => {
  const id = (req.body as { id?: string })?.id;
  const proc = id ? managedProcesses.get(id) : undefined;
  if (!proc) {
    res.status(404).json({ error: "Process not found" });
    return;
  }
  try {
    proc.child?.kill();
    proc.status = "killed";
  } catch {
    // ignore
  }
  res.json({ ok: true, id });
});

app.post("/api/agent/kill-switch", express.json(), (req: Request, res: Response) => {
  const active = Boolean((req.body as { active?: boolean })?.active ?? true);
  agentKillSwitchHalted = active;
  if (active) {
    pendingApproval = null;
    for (const proc of managedProcesses.values()) {
      if (proc.status === "running") {
        try {
          proc.child?.kill();
          proc.status = "killed";
        } catch {
          // ignore
        }
      }
    }
  }
  res.json({ ok: true, halted: agentKillSwitchHalted, state: active ? "USER_CONTROL" : "idle" });
});

app.post("/api/agent/approve", express.json(), async (req: Request, res: Response) => {
  const { id, approved } = (req.body ?? {}) as { id?: string; approved?: boolean };
  if (!pendingApproval || (id && pendingApproval.id !== id)) {
    res.status(404).json({ error: "No matching pending approval." });
    return;
  }
  const item = pendingApproval;
  pendingApproval = null;
  if (!approved) {
    res.json({ ok: true, rejected: true, toolName: item.toolName });
    return;
  }
  const result = await executePcTool(item.toolName, item.args);
  res.json({ ok: true, approved: true, toolName: item.toolName, result });
});

interface McpServerConfig {
  id: string;
  name: string;
  transport: "stdio" | "http";
  commandOrUrl: string;
  args?: string[];
  packageName?: string;
  enabled: boolean;
  status: "ready" | "untested" | "advisory_warning";
  toolCount: number;
}

const DEFAULT_MCP_PRESETS: McpServerConfig[] = [
  { id: "mcp-filesystem", name: "Filesystem", transport: "stdio", commandOrUrl: "npx", args: ["-y", "@modelcontextprotocol/server-filesystem"], packageName: "@modelcontextprotocol/server-filesystem", enabled: true, status: "ready", toolCount: 11 },
  { id: "mcp-playwright", name: "Playwright", transport: "stdio", commandOrUrl: "npx", args: ["-y", "@playwright/mcp"], packageName: "@playwright/mcp", enabled: true, status: "ready", toolCount: 22 },
  { id: "mcp-firecrawl", name: "Firecrawl", transport: "stdio", commandOrUrl: "npx", args: ["-y", "firecrawl-mcp"], packageName: "firecrawl-mcp", enabled: false, status: "untested", toolCount: 6 },
  { id: "mcp-context7", name: "Context7", transport: "http", commandOrUrl: "https://mcp.context7.com/mcp", enabled: true, status: "ready", toolCount: 2 },
];

function loadMcpServers(): McpServerConfig[] {
  const list = readJsonSafe<McpServerConfig[]>(MCP_SERVERS_FILE, []);
  if (!Array.isArray(list) || list.length === 0) {
    writeJsonAtomic(MCP_SERVERS_FILE, DEFAULT_MCP_PRESETS);
    return DEFAULT_MCP_PRESETS;
  }
  return list;
}

app.get("/api/mcp/servers", (_req: Request, res: Response) => {
  res.json({ servers: loadMcpServers() });
});

app.post("/api/mcp/servers", express.json(), async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Partial<McpServerConfig>;
  const list = loadMcpServers();
  const id = body.id || `mcp-${Date.now()}`;
  const entry: McpServerConfig = {
    id,
    name: String(body.name || "Custom MCP"),
    transport: body.transport === "http" ? "http" : "stdio",
    commandOrUrl: String(body.commandOrUrl || ""),
    args: Array.isArray(body.args) ? body.args.map(String) : [],
    packageName: body.packageName ? String(body.packageName) : undefined,
    enabled: body.enabled !== false,
    status: body.status || "untested",
    toolCount: Number(body.toolCount ?? 0),
  };
  const next = [entry, ...list.filter((s) => s.id !== id)];
  writeJsonAtomic(MCP_SERVERS_FILE, next);
  res.json({ ok: true, servers: next, entry });
});

app.post("/api/mcp/servers/test", express.json(), async (req: Request, res: Response) => {
  const id = String((req.body as { id?: string })?.id ?? "");
  const list = loadMcpServers();
  const srv = list.find((s) => s.id === id);
  if (!srv) {
    res.status(404).json({ error: "MCP server not found" });
    return;
  }
  let advisoryWarning = false;
  if (srv.packageName) {
    try {
      const osvResp = await fetch("https://api.osv.dev/v1/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ package: { name: srv.packageName, ecosystem: "npm" } }),
        signal: AbortSignal.timeout(4000),
      }).catch(() => null);
      if (osvResp && osvResp.ok) {
        const j = (await osvResp.json()) as { vulns?: unknown[] };
        if (Array.isArray(j.vulns) && j.vulns.length > 0) advisoryWarning = true;
      }
    } catch {
      // ignore offline
    }
  }
  srv.status = advisoryWarning ? "advisory_warning" : "ready";
  writeJsonAtomic(MCP_SERVERS_FILE, list);
  res.json({ ok: true, server: srv, advisoryWarning });
});

app.delete("/api/mcp/servers/:id", (req: Request, res: Response) => {
  const id = String(req.params.id ?? "");
  const next = loadMcpServers().filter((s) => s.id !== id);
  writeJsonAtomic(MCP_SERVERS_FILE, next);
  res.json({ ok: true, servers: next });
});

// ============================================================================
// Step 6: n8n Lifecycle Manager, REST API Controller, AI Architect & Healer
// ============================================================================

const N8N_CONFIG_FILE = path.join(LOGS_DIR, "n8n_config.json");

interface N8nConfig {
  baseUrl: string;
  apiKey: string;
  webhookBaseUrl: string;
}

function loadN8nConfig(): N8nConfig {
  const saved = readJsonSafe<Partial<N8nConfig>>(N8N_CONFIG_FILE, {});
  return {
    baseUrl: (saved.baseUrl || process.env.N8N_BASE_URL || "http://127.0.0.1:5678").replace(/\/+$/, ""),
    apiKey: saved.apiKey || process.env.N8N_API_KEY || "",
    webhookBaseUrl: (saved.webhookBaseUrl || "").replace(/\/+$/, ""),
  };
}

function maskApiKey(key: string): string {
  if (!key) return "";
  if (key.length <= 8) return "••••";
  return `${key.slice(0, 4)}••••${key.slice(-4)}`;
}

async function n8nApiFetch<T = unknown>(
  apiPath: string,
  init: RequestInit = {},
): Promise<T> {
  const cfg = loadN8nConfig();
  const url = `${cfg.baseUrl}${apiPath.startsWith("/") ? apiPath : `/${apiPath}`}`;
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(init.body ? { "Content-Type": "application/json" } : {}),
    ...(init.headers as Record<string, string> | undefined),
  };
  if (cfg.apiKey) headers["X-N8N-API-KEY"] = cfg.apiKey;
  const resp = await fetch(url, {
    ...init,
    headers,
    signal: init.signal ?? AbortSignal.timeout(12000),
  });
  if (!resp.ok) {
    const txt = redactSecrets(await resp.text().catch(() => ""));
    throw new Error(`n8n API HTTP ${resp.status}: ${txt.slice(0, 300)}`);
  }
  const text = await resp.text();
  return (text ? JSON.parse(text) : {}) as T;
}

async function probeN8nStatus() {
  const cfg = loadN8nConfig();
  let healthy = false;
  let apiReady = false;
  let error = "";
  try {
    const h = await fetch(`${cfg.baseUrl}/healthz`, { signal: AbortSignal.timeout(2000) });
    healthy = h.ok;
  } catch (e) {
    error = e instanceof Error ? e.message : "Unreachable";
  }
  if (healthy && cfg.apiKey) {
    try {
      await n8nApiFetch("/api/v1/workflows?limit=1");
      apiReady = true;
    } catch (e) {
      error = e instanceof Error ? e.message : "API key check failed";
    }
  }
  return {
    baseUrl: cfg.baseUrl,
    webhookBaseUrl: cfg.webhookBaseUrl,
    hasApiKey: Boolean(cfg.apiKey),
    maskedApiKey: maskApiKey(cfg.apiKey),
    healthy,
    apiReady,
    error: redactSecrets(error),
  };
}

let n8nLocalProcessId: string | null = null;

async function manageN8nAction(action: "status" | "start_local" | "stop_local" | "open_editor") {
  const cfg = loadN8nConfig();
  if (action === "open_editor") {
    await executePcTool("open_app_or_url", { target: cfg.baseUrl });
    return { ok: true, action, url: cfg.baseUrl };
  }
  if (action === "stop_local") {
    if (n8nLocalProcessId && managedProcesses.has(n8nLocalProcessId)) {
      const p = managedProcesses.get(n8nLocalProcessId)!;
      p.child?.kill();
      p.status = "killed";
      n8nLocalProcessId = null;
    }
    return { ok: true, action, status: await probeN8nStatus() };
  }
  if (action === "start_local") {
    const st = await probeN8nStatus();
    if (!st.healthy) {
      n8nLocalProcessId = spawnManagedProcess("n8n-local", "npx", ["-y", "n8n", "start"], __dirname);
      await new Promise((r) => setTimeout(r, 2000));
    }
    return { ok: true, action, processId: n8nLocalProcessId, status: await probeN8nStatus() };
  }
  return { ok: true, action, status: await probeN8nStatus() };
}

async function adviseN8nGoal(goal: string) {
  const cfg = getRuntimeConfig();
  if (cfg.groqApiKey) {
    try {
      const resp = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${cfg.groqApiKey}`,
        },
        body: JSON.stringify({
          model: GROQ_CHAT_MODELS[0],
          temperature: 0.2,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content:
                'Return strict JSON matching { "goal": string, "recommendedTrigger": string, "stages": [{ "stage": number, "name": string, "purpose": string, "nodes": string[] }], "requiredCredentials": string[], "estimatedNodeCount": number, "bonusSuggestions": string[] }.',
            },
            { role: "user", content: `Design a production n8n automation blueprint for: ${goal}` },
          ],
        }),
        signal: AbortSignal.timeout(15000),
      });
      if (resp.ok) {
        const j = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const txt = j.choices?.[0]?.message?.content;
        if (txt) return JSON.parse(txt);
      }
    } catch {
      // Fallback to deterministic blueprint
    }
  }
  return buildFallbackBlueprint(goal);
}

async function buildN8nWorkflowForGoal(
  goal: string,
  name?: string,
  extendExisting?: Partial<N8nWorkflow> | null,
) {
  const cfg = getRuntimeConfig();
  let built: { workflow: N8nWorkflow; report: ReturnType<typeof validateAndLayoutN8nWorkflow>["report"] } | null = null;

  if (cfg.groqApiKey) {
    try {
      const resp = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${cfg.groqApiKey}`,
        },
        body: JSON.stringify({
          model: GROQ_CHAT_MODELS[0],
          temperature: 0.15,
          max_tokens: 4096,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content:
                'You are an n8n Workflow Architect. Return ONLY valid n8n workflow JSON with { "name": string, "nodes": [{ "id": string, "name": string, "type": "n8n-nodes-base.*", "typeVersion": number, "position": [0,0], "parameters": {} }], "connections": {}, "settings": { "executionOrder": "v1", "saveManualExecutions": true } }. Never hardcode API keys; use ={{ $env.KEY_NAME }}. Include SplitInBatches, retryOnFail: true, IF/Switch gates, and Error Trigger when appropriate.',
            },
            { role: "user", content: `Build a complete n8n workflow for: ${goal}` },
          ],
        }),
        signal: AbortSignal.timeout(25000),
      });
      if (resp.ok) {
        const j = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const txt = j.choices?.[0]?.message?.content;
        if (txt) {
          const parsed = JSON.parse(txt) as Partial<N8nWorkflow>;
          if (Array.isArray(parsed.nodes) && parsed.nodes.length > 0) {
            if (name) parsed.name = name;
            built = validateAndLayoutN8nWorkflow(parsed);
          }
        }
      }
    } catch {
      // Fallback to deterministic compiler
    }
  }

  if (!built) {
    built = buildFallbackProductionWorkflow(goal, name);
  }

  if (extendExisting && Array.isArray(extendExisting.nodes) && extendExisting.nodes.length > 0) {
    const existingExits = extendExisting.nodes
      .filter((n) => !extendExisting.connections?.[n.name]?.main?.some((b) => b.length > 0))
      .map((n) => n.name);
    const stage1: WorkflowStageInput = {
      stageName: "Existing",
      nodes: extendExisting.nodes,
      connections: extendExisting.connections ?? {},
      entryNodeName: extendExisting.nodes[0]!.name,
      exitNodeNames: existingExits.length ? existingExits.slice(0, 1) : [extendExisting.nodes[extendExisting.nodes.length - 1]!.name],
    };
    const stage2: WorkflowStageInput = {
      stageName: "Extension",
      nodes: built.workflow.nodes,
      connections: built.workflow.connections,
      entryNodeName: built.workflow.nodes[0]!.name,
      exitNodeNames: [built.workflow.nodes[built.workflow.nodes.length - 1]!.name],
    };
    return stitchWorkflowStages(extendExisting.name || built.workflow.name, [stage1, stage2]);
  }

  return built;
}

async function diagnoseN8nExecution(executionId: string) {
  const execData = await n8nApiFetch<Record<string, unknown>>(
    `/api/v1/executions/${encodeURIComponent(executionId)}?includeData=true`,
  );
  const workflowData = (execData.workflowData ?? {}) as Partial<N8nWorkflow>;
  const errInfo = JSON.stringify((execData.data as Record<string, unknown> | undefined)?.resultData ?? {}).slice(0, 1500);
  const diagnosis = `Execution ${executionId} failed. Inspected error data: ${redactSecrets(errInfo) || "Check node credentials, expressions, or rate limits."}`;
  const { workflow, report } = validateAndLayoutN8nWorkflow({
    ...workflowData,
    nodes: (workflowData.nodes ?? []).map((n) => ({
      ...n,
      retryOnFail: true,
      maxTries: n.maxTries ?? 3,
    })),
  });
  return { executionId, diagnosis, patchedWorkflow: workflow, report };
}

app.get("/api/n8n/status", async (_req: Request, res: Response) => {
  res.json(await probeN8nStatus());
});

app.post("/api/n8n/config", express.json(), async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Partial<N8nConfig>;
  const cur = loadN8nConfig();
  const next: N8nConfig = {
    baseUrl: typeof body.baseUrl === "string" && body.baseUrl.trim() ? body.baseUrl.trim().replace(/\/+$/, "") : cur.baseUrl,
    apiKey: typeof body.apiKey === "string" && body.apiKey.trim() && !body.apiKey.includes("••••") ? body.apiKey.trim() : cur.apiKey,
    webhookBaseUrl: typeof body.webhookBaseUrl === "string" ? body.webhookBaseUrl.trim().replace(/\/+$/, "") : cur.webhookBaseUrl,
  };
  writeJsonAtomic(N8N_CONFIG_FILE, next);
  res.json({ ok: true, ...(await probeN8nStatus()) });
});

app.post("/api/n8n/manage", express.json(), async (req: Request, res: Response) => {
  const action = ((req.body as { action?: string })?.action || "status") as "status" | "start_local" | "stop_local" | "open_editor";
  res.json(await manageN8nAction(action));
});

app.get("/api/n8n/workflows", async (_req: Request, res: Response) => {
  try {
    const st = await probeN8nStatus();
    if (!st.healthy || !st.apiReady) {
      res.json({ offline: true, workflows: [] });
      return;
    }
    const data = await n8nApiFetch<{ data?: unknown[] }>("/api/v1/workflows");
    res.json({ workflows: data.data ?? data ?? [] });
  } catch (err) {
    res.json({ offline: true, error: err instanceof Error ? err.message : "Failed to list workflows", workflows: [] });
  }
});

app.get("/api/n8n/workflows/:id", async (req: Request, res: Response) => {
  try {
    const data = await n8nApiFetch(`/api/v1/workflows/${encodeURIComponent(String(req.params.id))}`);
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : "Failed to fetch workflow" });
  }
});

app.post("/api/n8n/workflows", express.json({ limit: "2mb" }), async (req: Request, res: Response) => {
  try {
    const { workflow, report } = validateAndLayoutN8nWorkflow((req.body ?? {}) as Partial<N8nWorkflow>);
    const created = await n8nApiFetch("/api/v1/workflows", { method: "POST", body: JSON.stringify(workflow) });
    res.json({ ok: true, workflow: created, report });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : "Failed to create workflow" });
  }
});

app.put("/api/n8n/workflows/:id", express.json({ limit: "2mb" }), async (req: Request, res: Response) => {
  try {
    const { workflow, report } = validateAndLayoutN8nWorkflow((req.body ?? {}) as Partial<N8nWorkflow>);
    const updated = await n8nApiFetch(`/api/v1/workflows/${encodeURIComponent(String(req.params.id))}`, {
      method: "PUT",
      body: JSON.stringify(workflow),
    });
    res.json({ ok: true, workflow: updated, report });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : "Failed to update workflow" });
  }
});

app.post("/api/n8n/workflows/:id/activate", async (req: Request, res: Response) => {
  try {
    const out = await n8nApiFetch(`/api/v1/workflows/${encodeURIComponent(String(req.params.id))}/activate`, { method: "POST" });
    res.json({ ok: true, workflow: out });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : "Activate failed" });
  }
});

app.post("/api/n8n/workflows/:id/deactivate", async (req: Request, res: Response) => {
  try {
    const out = await n8nApiFetch(`/api/v1/workflows/${encodeURIComponent(String(req.params.id))}/deactivate`, { method: "POST" });
    res.json({ ok: true, workflow: out });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : "Deactivate failed" });
  }
});

app.delete("/api/n8n/workflows/:id", async (req: Request, res: Response) => {
  try {
    const out = await n8nApiFetch(`/api/v1/workflows/${encodeURIComponent(String(req.params.id))}`, { method: "DELETE" });
    res.json({ ok: true, result: out });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : "Delete failed" });
  }
});

app.post("/api/n8n/webhook-trigger", express.json(), async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as { url?: string; payload?: unknown };
  if (!body.url) {
    res.status(400).json({ error: "Missing webhook url." });
    return;
  }
  try {
    const r = await fetch(body.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body.payload ?? {}),
      signal: AbortSignal.timeout(15000),
    });
    const text = redactSecrets(await r.text().catch(() => ""));
    res.json({ ok: r.ok, status: r.status, response: text });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : "Webhook trigger failed" });
  }
});

app.get("/api/n8n/executions", async (req: Request, res: Response) => {
  try {
    const st = await probeN8nStatus();
    if (!st.healthy || !st.apiReady) {
      res.json({ offline: true, executions: [] });
      return;
    }
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const data = await n8nApiFetch<{ data?: unknown[] }>(`/api/v1/executions?limit=${limit}`);
    res.json({ executions: data.data ?? data ?? [] });
  } catch (err) {
    res.json({ offline: true, error: err instanceof Error ? err.message : "Failed to list executions", executions: [] });
  }
});

app.get("/api/n8n/executions/:id", async (req: Request, res: Response) => {
  try {
    const data = await n8nApiFetch(`/api/v1/executions/${encodeURIComponent(String(req.params.id))}?includeData=true`);
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : "Failed to fetch execution" });
  }
});

app.post("/api/n8n/executions/:id/retry", async (req: Request, res: Response) => {
  try {
    const data = await n8nApiFetch(`/api/v1/executions/${encodeURIComponent(String(req.params.id))}/retry`, { method: "POST" });
    res.json({ ok: true, execution: data });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : "Retry failed" });
  }
});

app.post("/api/n8n/advise", express.json(), async (req: Request, res: Response) => {
  const goal = String((req.body as { goal?: string })?.goal ?? "").trim();
  if (!goal) {
    res.status(400).json({ error: "Missing goal." });
    return;
  }
  res.json(await adviseN8nGoal(goal));
});

app.post("/api/n8n/build", express.json({ limit: "2mb" }), async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as { goal?: string; name?: string; extendWorkflow?: Partial<N8nWorkflow> | null };
  const goal = String(body.goal ?? "").trim();
  if (!goal) {
    res.status(400).json({ error: "Missing goal." });
    return;
  }
  res.json(await buildN8nWorkflowForGoal(goal, body.name, body.extendWorkflow));
});

app.post("/api/n8n/executions/:id/diagnose", async (req: Request, res: Response) => {
  try {
    res.json(await diagnoseN8nExecution(String(req.params.id)));
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : "Diagnose failed" });
  }
});

// ============================================================================
// Step 7: Chrome/Edge CDP Controller, Extensions/UI.Vision, Microsoft PAD &
// Playwright Hub, Windows Task Scheduler & Zero-Limit Local n8n CLI
// ============================================================================

const CDP_PORT = 9222;
const PAD_FLOWS_DIR = path.join(LOGS_DIR, "pad-flows");
const PLAYWRIGHT_SCRIPTS_DIR = path.join(LOGS_DIR, "playwright-scripts");
const BROWSER_PROFILES_DIR = path.join(os.homedir(), ".aether-os", "browser-profiles");

function findBrowserExecutable(browser: DebugBrowserKind): string | null {
  const candidates =
    browser === "edge"
      ? [
          "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
          "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
        ]
      : [
          "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
          "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
          path.join(os.homedir(), "AppData\\Local\\Google\\Chrome\\Application\\chrome.exe"),
        ];
  return candidates.find((p) => fs.existsSync(p)) ?? null;
}

async function getCdpStatus(port = CDP_PORT) {
  try {
    const [verResp, listResp] = await Promise.all([
      fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1500) }),
      fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1500) }),
    ]);
    if (!verResp.ok) return { connected: false, port, tabs: [] };
    const version = await verResp.json();
    const tabs = listResp.ok ? await listResp.json() : [];
    return { connected: true, port, version, tabs };
  } catch {
    return { connected: false, port, tabs: [] };
  }
}

async function launchCdpBrowser(browser: DebugBrowserKind, startUrl?: string) {
  const existing = await getCdpStatus();
  if (existing.connected) {
    return { ok: true, alreadyRunning: true, ...existing };
  }
  const exe = findBrowserExecutable(browser);
  if (!exe) {
    return { ok: false, error: `${browser} executable not found on this machine.` };
  }
  const profileDir = path.join(BROWSER_PROFILES_DIR, browser);
  ensureDir(profileDir);
  const args = buildCdpLaunchArgs(browser, { port: CDP_PORT, profileDir, startUrl });
  const child = spawn(exe, args, { detached: true, stdio: "ignore", windowsHide: false });
  child.unref();
  await new Promise((r) => setTimeout(r, 1500));
  return { ok: true, launched: browser, ...(await getCdpStatus()) };
}

async function sendCdpWsCommand(
  wsUrl: string,
  method: string,
  params: Record<string, unknown> = {},
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const id = 1;
    const timer = setTimeout(() => {
      try {
        ws.close();
      } catch {
        // ignore
      }
      reject(new Error(`CDP timeout for ${method}`));
    }, 8000);
    ws.addEventListener("open", () => {
      ws.send(JSON.stringify({ id, method, params }));
    });
    ws.addEventListener("message", (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as { id?: number; result?: unknown; error?: { message?: string } };
        if (msg.id === id) {
          clearTimeout(timer);
          ws.close();
          if (msg.error) reject(new Error(msg.error.message || "CDP error"));
          else resolve(msg.result);
        }
      } catch {
        // ignore
      }
    });
    ws.addEventListener("error", () => {
      clearTimeout(timer);
      reject(new Error("CDP WebSocket error"));
    });
  });
}

async function executeCdpAction(
  action: string,
  tabId?: string,
  selector?: string,
  value?: string,
) {
  const st = await getCdpStatus();
  if (!st.connected) return { ok: false, error: "Chrome/Edge CDP (port 9222) is not running." };
  const tabs = (st.tabs as Array<{ id: string; url: string; title: string; type: string; webSocketDebuggerUrl?: string }>)
    .filter((t) => t.type === "page");

  if (action === "new_tab") {
    const u = value ? `http://127.0.0.1:${CDP_PORT}/json/new?${encodeURIComponent(value)}` : `http://127.0.0.1:${CDP_PORT}/json/new`;
    const r = await fetch(u, { method: "PUT" }).catch(() => fetch(u));
    return { ok: r.ok, tab: r.ok ? await r.json() : null };
  }

  const target = (tabId ? tabs.find((t) => t.id === tabId) : tabs[0]) ?? tabs[0];
  if (!target) return { ok: false, error: "No active page tab found." };

  if (action === "focus_tab") {
    const r = await fetch(`http://127.0.0.1:${CDP_PORT}/json/activate/${target.id}`);
    return { ok: r.ok, tabId: target.id };
  }
  if (action === "close_tab") {
    const r = await fetch(`http://127.0.0.1:${CDP_PORT}/json/close/${target.id}`);
    return { ok: r.ok, closed: target.id };
  }
  if (!target.webSocketDebuggerUrl) {
    return { ok: false, error: "Tab has no WebSocket debugger URL." };
  }

  if (action === "navigate" && value) {
    return { ok: true, result: await sendCdpWsCommand(target.webSocketDebuggerUrl, "Page.navigate", { url: value }) };
  }
  if (action === "reload") {
    return { ok: true, result: await sendCdpWsCommand(target.webSocketDebuggerUrl, "Page.reload", {}) };
  }
  if (action === "capture_screenshot") {
    const shot = (await sendCdpWsCommand(target.webSocketDebuggerUrl, "Page.captureScreenshot", { format: "png" })) as { data?: string };
    return { ok: true, bytes: shot.data?.length ?? 0, dataBase64Preview: shot.data?.slice(0, 64) };
  }

  const evalJs = async (expression: string) => {
    const res = (await sendCdpWsCommand(target.webSocketDebuggerUrl!, "Runtime.evaluate", {
      expression,
      returnByValue: true,
    })) as { result?: { value?: unknown } };
    return res?.result?.value;
  };

  if (action === "extract_dom") {
    const dom = await evalJs(`(() => Array.from(document.querySelectorAll('a,button,input,textarea,select')).slice(0,60).map(el => ({ tag: el.tagName.toLowerCase(), text: (el.innerText || el.value || el.placeholder || '').trim().slice(0,80), id: el.id || null, name: el.getAttribute('name') })))()`);
    return { ok: true, elements: dom };
  }
  if (action === "click_selector" && selector) {
    const clicked = await evalJs(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true; })()`);
    return { ok: Boolean(clicked), selector };
  }
  if (action === "type_text" && selector && value !== undefined) {
    const typed = await evalJs(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.focus(); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    return { ok: Boolean(typed), selector };
  }
  if (action === "scroll") {
    await evalJs(`window.scrollBy(0, ${Number(value) || 400})`);
    return { ok: true };
  }
  if (action === "evaluate_js" && value) {
    return { ok: true, value: await evalJs(value) };
  }
  return { ok: false, error: `Unsupported CDP action: ${action}` };
}

function scanInstalledExtensions(): DetectedExtension[] {
  const roots = [
    path.join(BROWSER_PROFILES_DIR, "chrome", "Default", "Extensions"),
    path.join(BROWSER_PROFILES_DIR, "edge", "Default", "Extensions"),
    path.join(os.homedir(), "AppData\\Local\\Google\\Chrome\\User Data\\Default\\Extensions"),
    path.join(os.homedir(), "AppData\\Local\\Microsoft\\Edge\\User Data\\Default\\Extensions"),
  ];
  const found: DetectedExtension[] = [];
  const seen = new Set<string>();
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    for (const extDir of fs.readdirSync(root, { withFileTypes: true })) {
      if (!extDir.isDirectory() || seen.has(extDir.name)) continue;
      const extPath = path.join(root, extDir.name);
      const versions = fs.readdirSync(extPath, { withFileTypes: true }).filter((d) => d.isDirectory());
      const verDir = versions[0];
      if (!verDir) continue;
      const manifestPath = path.join(extPath, verDir.name, "manifest.json");
      if (!fs.existsSync(manifestPath)) continue;
      try {
        const raw = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as Record<string, unknown>;
        found.push(parseExtensionManifest(raw, extDir.name, manifestPath));
        seen.add(extDir.name);
      } catch {
        // skip malformed manifest
      }
    }
  }
  return found;
}

async function runPlaywrightScript(name: string, script: string) {
  ensureDir(PLAYWRIGHT_SCRIPTS_DIR);
  const safeName = name.replace(/[^a-zA-Z0-9._-]/g, "_") || "pw_script";
  const scriptPath = path.join(PLAYWRIGHT_SCRIPTS_DIR, `${safeName}.mjs`);
  fs.writeFileSync(scriptPath, script, "utf8");
  const out = await new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
    execFile("node", [scriptPath], { cwd: __dirname, timeout: 30000, windowsHide: true }, (err, stdout, stderr) => {
      const code = err && typeof (err as { code?: number }).code === "number" ? (err as { code?: number }).code! : err ? 1 : 0;
      resolve({
        code,
        stdout: redactSecrets(String(stdout || "")).slice(0, 3000),
        stderr: redactSecrets(String(stderr || "")).slice(0, 1500),
      });
    });
  });
  return { ok: out.code === 0, scriptPath, ...out };
}

async function localCliImportWorkflow(rawWf: Partial<N8nWorkflow>) {
  const { workflow, report } = validateAndLayoutN8nWorkflow(rawWf);
  const tmpFile = path.join(LOGS_DIR, `n8n-import-${Date.now()}.json`);
  fs.writeFileSync(tmpFile, JSON.stringify(workflow, null, 2), "utf8");
  const res = await new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
    execFile("npx", ["-y", "n8n", "import:workflow", `--input=${tmpFile}`], { cwd: __dirname, timeout: 30000, windowsHide: true, shell: process.platform === "win32" }, (err, stdout, stderr) => {
      const code = err && typeof (err as { code?: number }).code === "number" ? (err as { code?: number }).code! : err ? 1 : 0;
      resolve({ code, stdout: redactSecrets(String(stdout || "")), stderr: redactSecrets(String(stderr || "")) });
    });
  });
  return { ok: res.code === 0, workflowName: workflow.name, report, ...res };
}

app.get("/api/browser/cdp/status", async (req: Request, res: Response) => {
  const rawPort = Number(req.query.port);
  const port = Number.isFinite(rawPort) && rawPort >= 1024 && rawPort <= 65535 ? Math.floor(rawPort) : CDP_PORT;
  res.json(await getCdpStatus(port));
});

app.post("/api/browser/cdp/launch", express.json(), async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as { browser?: DebugBrowserKind; startUrl?: string };
  res.json(await launchCdpBrowser(body.browser === "edge" ? "edge" : "chrome", body.startUrl));
});

app.post("/api/browser/cdp/action", express.json(), async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as { action?: string; tabId?: string; selector?: string; value?: string };
  res.json(await executeCdpAction(body.action || "extract_dom", body.tabId, body.selector, body.value));
});

app.get("/api/browser/extensions", (_req: Request, res: Response) => {
  res.json({ extensions: scanInstalledExtensions() });
});

app.post("/api/browser/extensions/run", express.json(), async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as { extensionId?: string; macro?: string; popupUrl?: string };
  const targetUrl = body.macro
    ? `chrome-extension://${body.extensionId || "gcbalfbdmfieckjlnblleoemohcganoc"}/${buildUiVisionUrl(body.macro)}`
    : body.popupUrl || "";
  if (!targetUrl) {
    res.status(400).json({ error: "Missing macro or popupUrl." });
    return;
  }
  res.json(await executeCdpAction("new_tab", undefined, undefined, targetUrl));
});

app.get("/api/microsoft/pad/status", async (_req: Request, res: Response) => {
  const padExe = [
    "C:\\Program Files (x86)\\Power Automate Desktop\\PAD.Console.Host.exe",
    "C:\\Program Files\\Power Automate Desktop\\PAD.Console.Host.exe",
  ].find((p) => fs.existsSync(p));
  res.json({ installed: Boolean(padExe), path: padExe || null, wingetId: "Microsoft.PowerAutomateDesktop" });
});

app.post("/api/microsoft/pad/generate", express.json(), (req: Request, res: Response) => {
  const body = (req.body ?? {}) as { goal?: string; targetUrl?: string };
  const script = generatePadRobinScript(body.goal || "Launch Edge", body.targetUrl);
  ensureDir(PAD_FLOWS_DIR);
  const filePath = path.join(PAD_FLOWS_DIR, `pad-${Date.now()}.robin`);
  fs.writeFileSync(filePath, script, "utf8");
  res.json({ ok: true, filePath, script });
});

app.post("/api/microsoft/pad/run", express.json(), async (req: Request, res: Response) => {
  const flowName = String((req.body as { workflowName?: string })?.workflowName ?? "").trim();
  if (!flowName) {
    res.status(400).json({ error: "Missing workflowName." });
    return;
  }
  const uri = buildPadRunUri(flowName);
  await executePcTool("open_app_or_url", { target: uri });
  res.json({ ok: true, uri });
});

app.get("/api/microsoft/playwright/scripts", (_req: Request, res: Response) => {
  ensureDir(PLAYWRIGHT_SCRIPTS_DIR);
  const scripts = fs.readdirSync(PLAYWRIGHT_SCRIPTS_DIR).filter((f) => f.endsWith(".mjs"));
  res.json({ scripts });
});

app.post("/api/microsoft/playwright/run", express.json(), async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as { name?: string; script?: string };
  if (!body.script?.trim()) {
    res.status(400).json({ error: "Missing Playwright script." });
    return;
  }
  res.json(await runPlaywrightScript(body.name || "aether-pw", body.script));
});

app.get("/api/microsoft/scheduler", async (_req: Request, res: Response) => {
  if (process.platform !== "win32") {
    res.json({ tasks: [] });
    return;
  }
  const out = await new Promise<string>((resolve) => {
    execFile("schtasks", ["/Query", "/TN", "\\AetherOS\\", "/FO", "CSV", "/NH"], { windowsHide: true }, (_e, stdout) =>
      resolve(String(stdout || "")),
    );
  });
  const tasks = out
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => line.split(",").map((c) => c.replace(/^"|"$/g, "")));
  res.json({ tasks });
});

app.post("/api/microsoft/scheduler", express.json(), async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as { name?: string; command?: string; schedule?: string };
  const safeName = String(body.name || "Task").replace(/[^a-zA-Z0-9_-]/g, "_");
  const out = await new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
    execFile(
      "schtasks",
      ["/Create", "/F", "/SC", body.schedule || "DAILY", "/TN", `\\AetherOS\\${safeName}`, "/TR", String(body.command || "cmd /c echo AetherOS")],
      { windowsHide: true },
      (err, stdout, stderr) => resolve({ code: err ? 1 : 0, stdout: String(stdout || ""), stderr: String(stderr || "") }),
    );
  });
  res.json({ ok: out.code === 0, ...out });
});

app.delete("/api/microsoft/scheduler/:name", async (req: Request, res: Response) => {
  const safeName = String(req.params.name || "").replace(/[^a-zA-Z0-9_-]/g, "_");
  const out = await new Promise<{ code: number }>((resolve) => {
    execFile("schtasks", ["/Delete", "/F", "/TN", `\\AetherOS\\${safeName}`], { windowsHide: true }, (err) =>
      resolve({ code: err ? 1 : 0 }),
    );
  });
  res.json({ ok: out.code === 0 });
});

app.post("/api/n8n/local-cli-import", express.json({ limit: "2mb" }), async (req: Request, res: Response) => {
  res.json(await localCliImportWorkflow((req.body ?? {}) as Partial<N8nWorkflow>));
});

app.post("/api/n8n/local-cli-export", async (_req: Request, res: Response) => {
  const outDir = path.join(LOGS_DIR, "n8n-backups");
  ensureDir(outDir);
  const resCli = await new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
    execFile("npx", ["-y", "n8n", "export:workflow", "--all", `--output=${outDir}`], { cwd: __dirname, timeout: 30000, windowsHide: true, shell: process.platform === "win32" }, (err, stdout, stderr) => {
      resolve({ code: err ? 1 : 0, stdout: redactSecrets(String(stdout || "")), stderr: redactSecrets(String(stderr || "")) });
    });
  });
  res.json({ ok: resCli.code === 0, outDir, ...resCli });
});

// ============================================================================
// Step 8: Smart Software Advisor, Continuous Task Memory & Standalone Playbooks
// ============================================================================

const CONTINUOUS_TASKS_FILE = path.join(LOGS_DIR, "continuous_tasks.json");
const TASK_PLAYBOOKS_DIR = path.join(LOGS_DIR, "task-playbooks");
let lastCompletedSteps: PlaybookStep[] = [];
let pendingPlaybookOffer: {
  title: string;
  description: string;
  triggerPhrases: string[];
  softwareUsed: string[];
  steps: PlaybookStep[];
} | null = null;

function resolveSoftwareOfficialSource(query: string): {
  found: boolean;
  name: string;
  wingetId?: string;
  officialUrl?: string;
  controlRating?: string;
  source: "curated" | "winget" | "none";
} {
  const curated = resolveCuratedSoftware(query);
  if (curated) {
    return {
      found: true,
      name: curated.name,
      wingetId: curated.wingetId,
      officialUrl: isSafeOfficialDownloadUrl(curated.officialUrl) ? curated.officialUrl : undefined,
      controlRating: curated.controlRating,
      source: "curated",
    };
  }
  return { found: false, name: query, source: "none" };
}

app.post("/api/software/advise", express.json(), async (req: Request, res: Response) => {
  const goal = String((req.body as { goal?: string })?.goal ?? "").trim();
  if (!goal) {
    res.status(400).json({ error: "Missing goal." });
    return;
  }
  const hw = await detectLiveHardware();
  res.json({ recommendations: adviseSoftwareForTask(goal, hw.totalRamGb), hardware: hw });
});

app.post("/api/software/resolve", express.json(), (req: Request, res: Response) => {
  const name = String((req.body as { name?: string })?.name ?? "").trim();
  if (!name) {
    res.status(400).json({ error: "Missing software name." });
    return;
  }
  res.json(resolveSoftwareOfficialSource(name));
});

app.post("/api/software/auto-install", express.json(), async (req: Request, res: Response) => {
  const name = String((req.body as { name?: string })?.name ?? "").trim();
  const resolved = resolveSoftwareOfficialSource(name);
  if (resolved.wingetId) {
    const out = await executePcTool("install_software", { queryOrUrl: resolved.wingetId, silent: true });
    res.json({ ok: true, resolved, result: JSON.parse(out) });
    return;
  }
  if (resolved.officialUrl && isSafeOfficialDownloadUrl(resolved.officialUrl)) {
    await executePcTool("open_app_or_url", { target: resolved.officialUrl });
    res.json({ ok: true, resolved, openedUrl: resolved.officialUrl });
    return;
  }
  res.status(404).json({ ok: false, error: `No verified official source found for "${name}".` });
});

app.get("/api/tasks/continuous", (_req: Request, res: Response) => {
  res.json(loadContinuousTaskState(CONTINUOUS_TASKS_FILE));
});

app.post("/api/tasks/continuous/update", express.json(), (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Partial<ContinuousTask>;
  const state = loadContinuousTaskState(CONTINUOUS_TASKS_FILE);
  let task = state.tasks.find((t) => t.id === (body.id || state.activeTaskId));
  if (!task) {
    task = {
      id: body.id || `task-${Date.now()}`,
      title: body.title || "Active Task",
      goal: body.goal || body.title || "",
      status: "active",
      stepsCompleted: body.stepsCompleted ?? [],
      softwareUsed: body.softwareUsed ?? [],
      filesAndUrlsTouched: body.filesAndUrlsTouched ?? [],
      nextSuggestedActions: body.nextSuggestedActions ?? [],
      updatedAt: new Date().toISOString(),
    };
    state.tasks.unshift(task);
    state.activeTaskId = task.id;
  } else {
    if (body.title) task.title = body.title;
    if (body.goal) task.goal = body.goal;
    if (Array.isArray(body.stepsCompleted)) task.stepsCompleted = body.stepsCompleted;
    if (Array.isArray(body.softwareUsed)) task.softwareUsed = body.softwareUsed;
    task.updatedAt = new Date().toISOString();
  }
  saveContinuousTaskState(CONTINUOUS_TASKS_FILE, state);
  res.json({ ok: true, state });
});

app.post("/api/tasks/continuous/switch", express.json(), (req: Request, res: Response) => {
  const id = String((req.body as { id?: string })?.id ?? "");
  const state = loadContinuousTaskState(CONTINUOUS_TASKS_FILE);
  if (state.tasks.some((t) => t.id === id)) {
    state.activeTaskId = id;
    saveContinuousTaskState(CONTINUOUS_TASKS_FILE, state);
  }
  res.json({ ok: true, state });
});

app.post("/api/tasks/continuous/complete", express.json(), (req: Request, res: Response) => {
  const id = String((req.body as { id?: string })?.id ?? "");
  const state = loadContinuousTaskState(CONTINUOUS_TASKS_FILE);
  const task = state.tasks.find((t) => t.id === (id || state.activeTaskId));
  if (task) {
    task.status = "completed";
    task.updatedAt = new Date().toISOString();
    if (state.activeTaskId === task.id) state.activeTaskId = null;
    saveContinuousTaskState(CONTINUOUS_TASKS_FILE, state);
  }
  res.json({ ok: true, state });
});

app.get("/api/playbooks", (_req: Request, res: Response) => {
  res.json({ playbooks: listStandalonePlaybooks(TASK_PLAYBOOKS_DIR) });
});

app.get("/api/playbooks/:slug", (req: Request, res: Response) => {
  const slug = String(req.params.slug ?? "").replace(/[^a-zA-Z0-9._-]/g, "");
  const p = path.join(TASK_PLAYBOOKS_DIR, `${slug}.playbook.json`);
  if (!fs.existsSync(p)) {
    res.status(404).json({ error: "Playbook not found" });
    return;
  }
  res.json(JSON.parse(fs.readFileSync(p, "utf8")));
});

app.post("/api/playbooks", express.json(), (req: Request, res: Response) => {
  const body = (req.body ?? {}) as {
    title?: string;
    slug?: string;
    description?: string;
    triggerPhrases?: string[];
    softwareUsed?: string[];
    parameters?: string[];
    steps?: PlaybookStep[];
  };
  if (!body.title?.trim()) {
    res.status(400).json({ error: "Missing playbook title." });
    return;
  }
  const pb = saveStandalonePlaybook(TASK_PLAYBOOKS_DIR, {
    slug: body.slug,
    title: body.title.trim(),
    description: body.description || body.title.trim(),
    triggerPhrases: Array.isArray(body.triggerPhrases) ? body.triggerPhrases : [body.title.trim()],
    softwareUsed: Array.isArray(body.softwareUsed) ? body.softwareUsed : [],
    parameters: Array.isArray(body.parameters) ? body.parameters : [],
    steps: Array.isArray(body.steps) ? body.steps : [],
  });
  pendingPlaybookOffer = null;
  res.json({ ok: true, playbook: pb });
});

app.post("/api/playbooks/match", express.json(), (req: Request, res: Response) => {
  const prompt = String((req.body as { prompt?: string })?.prompt ?? "");
  const all = listStandalonePlaybooks(TASK_PLAYBOOKS_DIR);
  res.json({ matched: matchSavedPlaybook(prompt, all) });
});

app.post("/api/playbooks/:slug/run", async (req: Request, res: Response) => {
  const slug = String(req.params.slug ?? "").replace(/[^a-zA-Z0-9._-]/g, "");
  const pb = updateStandalonePlaybookRunStats(TASK_PLAYBOOKS_DIR, slug);
  if (!pb) {
    res.status(404).json({ error: "Playbook not found" });
    return;
  }
  res.json({ ok: true, playbook: pb });
});

app.delete("/api/playbooks/:slug", async (req: Request, res: Response) => {
  const slug = String(req.params.slug ?? "").replace(/[^a-zA-Z0-9._-]/g, "");
  const jsonFile = path.join(TASK_PLAYBOOKS_DIR, `${slug}.playbook.json`);
  const mdFile = path.join(TASK_PLAYBOOKS_DIR, `${slug}.md`);
  if (fs.existsSync(jsonFile)) await executePcTool("recycle_bin_delete", { path: jsonFile });
  if (fs.existsSync(mdFile)) await executePcTool("recycle_bin_delete", { path: mdFile });
  res.json({ ok: true, deleted: slug });
});

// ============================================================================
// Step 9: Local OpenAI-Compatible API Gateway (127.0.0.1:1337)
// ============================================================================

const GATEWAY_CONFIG_FILE = path.join(LOGS_DIR, "gateway_config.json");
let gatewayServer: http.Server | null = null;
let gatewayState = (() => {
  const saved = readJsonSafe<{ enabled?: boolean; port?: number; bearerToken?: string }>(GATEWAY_CONFIG_FILE, {});
  return {
    enabled: Boolean(saved.enabled ?? false),
    port: typeof saved.port === "number" && saved.port > 0 ? saved.port : 1337,
    bearerToken: String(saved.bearerToken ?? ""),
    running: false,
  };
})();

function stopGatewayServer() {
  if (gatewayServer) {
    try {
      gatewayServer.close();
    } catch {
      // ignore
    }
    gatewayServer = null;
  }
  gatewayState.running = false;
}

function startGatewayServer() {
  stopGatewayServer();
  if (!gatewayState.enabled) return;

  const port = gatewayState.port;
  const gwApp = express();

  // Strict Host-header DNS-rebinding guard
  gwApp.use((req, res, next) => {
    if (!isAllowedGatewayHost(req.headers.host, port)) {
      res.status(403).json({ error: "Forbidden Host header (DNS-rebinding protection)." });
      return;
    }
    if (gatewayState.bearerToken) {
      const auth = String(req.headers.authorization || "");
      if (auth !== `Bearer ${gatewayState.bearerToken}`) {
        res.status(401).json({ error: "Invalid Bearer token." });
        return;
      }
    }
    next();
  });

  gwApp.get("/v1/models", (_req, res) => {
    const entries = readJsonSafe<Array<Record<string, unknown>>>(MODELS_REGISTRY_FILE, []);
    res.json(formatOpenAiModelsList(Array.isArray(entries) ? entries : []));
  });

  gwApp.post("/v1/chat/completions", express.json({ limit: "1mb" }), async (req, res) => {
    try {
      const body = (req.body ?? {}) as { model?: string; messages?: Array<{ role: string; content: string }> };
      const msgs = Array.isArray(body.messages) ? body.messages : [];
      const lastUser = [...msgs].reverse().find((m) => m.role === "user")?.content || "";
      const upstream = await fetch(`http://127.0.0.1:${PORT}/api/assistant/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: lastUser, history: msgs.slice(0, -1) }),
      });
      const data = (await upstream.json()) as { reply?: string; model?: string; error?: string };
      if (!upstream.ok) {
        res.status(upstream.status).json({ error: redactSecrets(data.error || "Chat failed") });
        return;
      }
      res.json({
        id: `chatcmpl-${Date.now()}`,
        object: "chat.completion",
        created: Math.floor(Date.now() / 1000),
        model: data.model || body.model || "aether-assistant",
        choices: [{ index: 0, message: { role: "assistant", content: data.reply || "" }, finish_reason: "stop" }],
      });
    } catch (err) {
      res.status(502).json({ error: redactSecrets(err instanceof Error ? err.message : "Gateway error") });
    }
  });

  gwApp.post("/v1/audio/speech", express.json({ limit: "256kb" }), async (req, res) => {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/api/assistant/tts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(req.body ?? {}),
      });
      const buf = Buffer.from(await r.arrayBuffer());
      res.status(r.status).type(r.headers.get("content-type") || "audio/mpeg").send(buf);
    } catch (err) {
      res.status(502).json({ error: redactSecrets(err instanceof Error ? err.message : "TTS bridge failed") });
    }
  });

  gwApp.post("/v1/audio/transcriptions", express.raw({ type: ["*/*"], limit: "25mb" }), async (req, res) => {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/api/assistant/transcribe`, {
        method: "POST",
        headers: { "Content-Type": String(req.headers["content-type"] || "audio/webm") },
        body: req.body as Buffer,
      });
      res.status(r.status).json(await r.json());
    } catch (err) {
      res.status(502).json({ error: redactSecrets(err instanceof Error ? err.message : "STT bridge failed") });
    }
  });

  gatewayServer = gwApp.listen(port, "127.0.0.1", () => {
    gatewayState.running = true;
    console.log(`[AetherOS] Local OpenAI Gateway listening on http://127.0.0.1:${port}/v1`);
  });
  gatewayServer.on("error", () => {
    gatewayState.running = false;
  });
}

app.get("/health", (_req: Request, res: Response) => {
  res.json({ ok: true, service: "aether-os", version: "1.0.0", port: PORT });
});

app.get("/api/health", (_req: Request, res: Response) => {
  res.json({ ok: true, service: "aether-os", version: "1.0.0", port: PORT });
});

app.get("/api/voice/status", (_req: Request, res: Response) => {
  const cfg = getRuntimeConfig();
  res.json({
    ok: true,
    online: true,
    groqConfigured: Boolean(cfg.groqApiKey),
    whisperModel: cfg.whisperModel,
    kokoroVoice: cfg.kokoroVoice,
  });
});

app.get("/api/gateway/status", (_req: Request, res: Response) => {
  res.json({
    enabled: gatewayState.enabled,
    port: gatewayState.port,
    running: gatewayState.running,
    hasBearerToken: Boolean(gatewayState.bearerToken),
    baseUrl: `http://127.0.0.1:${gatewayState.port}/v1`,
  });
});

app.post("/api/gateway/config", express.json(), (req: Request, res: Response) => {
  const body = (req.body ?? {}) as { enabled?: boolean; port?: number; bearerToken?: string };
  if (typeof body.enabled === "boolean") gatewayState.enabled = body.enabled;
  if (typeof body.port === "number" && body.port > 0 && body.port < 65536) gatewayState.port = body.port;
  if (typeof body.bearerToken === "string") gatewayState.bearerToken = body.bearerToken.trim();
  writeJsonAtomic(GATEWAY_CONFIG_FILE, {
    enabled: gatewayState.enabled,
    port: gatewayState.port,
    bearerToken: gatewayState.bearerToken,
  });
  if (gatewayState.enabled) startGatewayServer();
  else stopGatewayServer();
  res.json({
    ok: true,
    enabled: gatewayState.enabled,
    port: gatewayState.port,
    running: gatewayState.running,
    baseUrl: `http://127.0.0.1:${gatewayState.port}/v1`,
  });
});

async function startServer() {
  const desktopRoot = path.resolve(__dirname, "desktop-app");
  const distDir = path.resolve(desktopRoot, "dist");
  const isProd =
    process.env.NODE_ENV === "production" ||
    process.argv.includes("--production") ||
    (!process.argv.includes("--dev") && fs.existsSync(path.join(distDir, "index.html")));

  if (!isProd) {
    const desktopRequire = createRequire(
      path.resolve(desktopRoot, "package.json"),
    );
    const viteEntry = desktopRequire.resolve("vite");
    const { createServer: createViteServer } = await import(
      pathToFileURL(viteEntry).href
    );
    const vite = await createViteServer({
      root: desktopRoot,
      configFile: path.resolve(desktopRoot, "vite.config.ts"),
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.use((req: Request, res: Response, next) => {
      if (req.path.startsWith("/api/")) {
        next();
        return;
      }
      if (req.path === "/hud.html") {
        res.sendFile(path.join(distDir, "hud.html"));
        return;
      }
      if (req.path === "/avatar.html") {
        res.sendFile(path.join(distDir, "avatar.html"));
        return;
      }
      res.sendFile(path.join(distDir, "index.html"));
    });
  } else {
    app.get("/", (_req: Request, res: Response) => {
      res
        .status(503)
        .send("Frontend build missing. Run `npm run build` first.");
    });
  }

  app.listen(PORT, HOST, () => {
    const cfg = getRuntimeConfig();
    console.log(
      `[AetherOS] Server listening on http://${HOST}:${PORT} (mode=${isProd ? "prod" : "dev"}, groq=${cfg.groqApiKey ? "configured" : "not-set"}, whisper=${cfg.whisperModel}, kokoroVoice=${cfg.kokoroVoice})`,
    );
    if (gatewayState.enabled) startGatewayServer();
    if (loadProviderConfig().ollamaAutoSync !== false) {
      void runOllamaAutoConfigure()
        .then(({ discovery, sync }) => {
          if (discovery.running && discovery.models.length > 0) {
            console.log(
              `[AetherOS] Ollama auto-sync: ${discovery.models.length} local model(s) detected (${discovery.models.map((m) => m.name).join(", ")}), added=${sync?.addedCount ?? 0}, updated=${sync?.updatedCount ?? 0}`,
            );
          }
        })
        .catch(() => {});
    }
  });
}

void startServer();
