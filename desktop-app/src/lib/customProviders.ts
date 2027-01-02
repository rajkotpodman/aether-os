export type AiCategoryId =
  | "stt"
  | "cleanup"
  | "assistant"
  | "tts"
  | "vision"
  | "image_gen"
  | "video_gen"
  | "tabular_robotics";

export const AI_CATEGORIES: Array<{
  id: AiCategoryId;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: "stt",
    label: "1. Speech to Text (STT)",
    shortLabel: "STT",
    description: "Transcribe microphone, dictation, and call audio locally or via online STT APIs.",
  },
  {
    id: "cleanup",
    label: "2. AI Cleanup & Rewriting",
    shortLabel: "Cleanup",
    description: "Polish raw transcripts, grammar, formatting, and tone rules.",
  },
  {
    id: "assistant",
    label: "3. Assistant / LLMs & Reasoning",
    shortLabel: "Assistant",
    description: "Drives Live Talk, Chat, Agent Planning, and PC Automation.",
  },
  {
    id: "tts",
    label: "4. Voice / Text-to-Speech (TTS)",
    shortLabel: "Voice (TTS)",
    description: "Speak replies aloud with Kokoro, Edge-TTS, ElevenLabs, Cartesia, Sarvam, or Custom TTS.",
  },
  {
    id: "vision",
    label: "5. Vision & DocQA",
    shortLabel: "Vision & DocQA",
    description: "Multimodal screen understanding, OCR, and PDF/document Q&A.",
  },
  {
    id: "image_gen",
    label: "6. Image Generation",
    shortLabel: "Image Gen",
    description: "Generate images via OpenAI, fal.ai, Replicate, ComfyUI, or Custom REST APIs.",
  },
  {
    id: "video_gen",
    label: "7. Video Generation",
    shortLabel: "Video Gen",
    description: "Generate video clips via fal.ai, Replicate, ComfyUI, or Custom REST APIs.",
  },
  {
    id: "tabular_robotics",
    label: "8. Tabular, Embeddings & Robotics",
    shortLabel: "Tabular / APIs",
    description: "Embeddings, tabular analytics, robotics, and specialized custom REST endpoints.",
  },
];

export type ProviderProtocol =
  | "openai_compatible"
  | "anthropic"
  | "fal"
  | "replicate"
  | "custom_rest"
  | "custom_async_rest";

export type AuthHeaderStyle = "bearer" | "x-api-key" | "key" | "none" | "custom";

export interface ProviderPreset {
  id: string;
  label: string;
  baseUrl: string;
  protocol: ProviderProtocol;
  authHeaderStyle: AuthHeaderStyle;
  defaultModel: string;
  categories: AiCategoryId[];
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    protocol: "openai_compatible",
    authHeaderStyle: "bearer",
    defaultModel: "gpt-4.1-mini",
    categories: ["assistant", "cleanup", "vision", "stt", "tts", "image_gen"],
  },
  {
    id: "gemini",
    label: "Google Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    protocol: "openai_compatible",
    authHeaderStyle: "bearer",
    defaultModel: "gemini-2.5-flash",
    categories: ["assistant", "cleanup", "vision"],
  },
  {
    id: "anthropic",
    label: "Anthropic Claude",
    baseUrl: "https://api.anthropic.com/v1",
    protocol: "anthropic",
    authHeaderStyle: "x-api-key",
    defaultModel: "claude-sonnet-4-20250514",
    categories: ["assistant", "cleanup", "vision"],
  },
  {
    id: "groq",
    label: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    protocol: "openai_compatible",
    authHeaderStyle: "bearer",
    defaultModel: "openai/gpt-oss-20b",
    categories: ["assistant", "cleanup", "stt"],
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    protocol: "openai_compatible",
    authHeaderStyle: "bearer",
    defaultModel: "openai/gpt-4o-mini",
    categories: ["assistant", "cleanup", "vision"],
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    protocol: "openai_compatible",
    authHeaderStyle: "bearer",
    defaultModel: "deepseek-chat",
    categories: ["assistant", "cleanup"],
  },
  {
    id: "mistral",
    label: "Mistral AI",
    baseUrl: "https://api.mistral.ai/v1",
    protocol: "openai_compatible",
    authHeaderStyle: "bearer",
    defaultModel: "mistral-small-latest",
    categories: ["assistant", "cleanup", "vision"],
  },
  {
    id: "cerebras",
    label: "Cerebras",
    baseUrl: "https://api.cerebras.ai/v1",
    protocol: "openai_compatible",
    authHeaderStyle: "bearer",
    defaultModel: "llama-3.3-70b",
    categories: ["assistant", "cleanup"],
  },
  {
    id: "together",
    label: "Together AI",
    baseUrl: "https://api.together.xyz/v1",
    protocol: "openai_compatible",
    authHeaderStyle: "bearer",
    defaultModel: "Qwen/Qwen2.5-72B-Instruct-Turbo",
    categories: ["assistant", "cleanup", "image_gen"],
  },
  {
    id: "fireworks",
    label: "Fireworks AI",
    baseUrl: "https://api.fireworks.ai/inference/v1",
    protocol: "openai_compatible",
    authHeaderStyle: "bearer",
    defaultModel: "accounts/fireworks/models/deepseek-v3",
    categories: ["assistant", "cleanup", "image_gen"],
  },
  {
    id: "hf_router",
    label: "Hugging Face Router",
    baseUrl: "https://router.huggingface.co/v1",
    protocol: "openai_compatible",
    authHeaderStyle: "bearer",
    defaultModel: "Qwen/Qwen2.5-7B-Instruct:fastest",
    categories: ["assistant", "cleanup", "vision"],
  },
  {
    id: "fal",
    label: "fal.ai (Image / Video / Audio)",
    baseUrl: "https://queue.fal.run",
    protocol: "fal",
    authHeaderStyle: "key",
    defaultModel: "fal-ai/flux/schnell",
    categories: ["image_gen", "video_gen", "tts", "stt"],
  },
  {
    id: "replicate",
    label: "Replicate (Image / Video / All)",
    baseUrl: "https://api.replicate.com/v1",
    protocol: "replicate",
    authHeaderStyle: "bearer",
    defaultModel: "black-forest-labs/flux-schnell",
    categories: ["image_gen", "video_gen", "assistant", "vision"],
  },
  {
    id: "elevenlabs",
    label: "ElevenLabs / Deepgram / Cartesia / Sarvam AI",
    baseUrl: "https://api.elevenlabs.io/v1",
    protocol: "custom_rest",
    authHeaderStyle: "custom",
    defaultModel: "eleven_multilingual_v2",
    categories: ["tts", "stt"],
  },
  {
    id: "local_server",
    label: "Ollama / LM Studio / vLLM / Custom Local",
    baseUrl: "http://127.0.0.1:11434/v1",
    protocol: "openai_compatible",
    authHeaderStyle: "none",
    defaultModel: "qwen2.5:3b",
    categories: ["assistant", "cleanup", "vision", "tabular_robotics"],
  },
  {
    id: "custom",
    label: "Custom OpenAI-Compatible or Generic REST API",
    baseUrl: "",
    protocol: "openai_compatible",
    authHeaderStyle: "bearer",
    defaultModel: "",
    categories: [
      "stt",
      "cleanup",
      "assistant",
      "tts",
      "vision",
      "image_gen",
      "video_gen",
      "tabular_robotics",
    ],
  },
];

export interface CustomProviderProfile {
  id: string;
  name: string;
  presetId: string;
  category: string;
  categories: string[];
  protocol: ProviderProtocol;
  baseUrl: string;
  apiKey?: string;
  hasApiKey?: boolean;
  apiKeyPreview?: string;
  modelId: string;
  customEndpointPath?: string;
  requestTemplate?: string;
  responseDotPath?: string;
  asyncPoll?: {
    enabled: boolean;
    jobIdPath: string;
    statusUrlTemplate: string;
    statusPath: string;
    doneValues: string[];
    failValues: string[];
    pollIntervalMs: number;
    maxWaitMs: number;
  };
  authHeaderStyle: AuthHeaderStyle;
  authHeaderName?: string;
  authHeaderPrefix?: string;
  extraHeaders?: Record<string, string>;
  source?: "manual" | "ollama_auto";
  sizeBytes?: number;
  updatedAt: string;
}

export interface CustomProvidersStore {
  profiles: CustomProviderProfile[];
  activeByCategory: Partial<Record<string, string>>;
}

export function normalizeBaseUrl(baseUrl: string): string {
  return (baseUrl ?? "").trim().replace(/\/+$/, "");
}

export function buildProviderHeaders(
  profile: Pick<
    CustomProviderProfile,
    | "protocol"
    | "apiKey"
    | "authHeaderStyle"
    | "authHeaderName"
    | "authHeaderPrefix"
    | "extraHeaders"
  >,
): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const key = (profile.apiKey ?? "").trim();

  if (profile.protocol === "anthropic") {
    if (key) headers["x-api-key"] = key;
    headers["anthropic-version"] = "2023-06-01";
  } else if (profile.protocol === "fal") {
    if (key) headers.Authorization = `Key ${key}`;
  } else if (profile.protocol === "replicate") {
    if (key) headers.Authorization = `Bearer ${key}`;
  } else {
    const style = profile.authHeaderStyle || "bearer";
    if (key && style !== "none") {
      if (style === "x-api-key") {
        headers["x-api-key"] = key;
      } else if (style === "key") {
        headers.Authorization = `Key ${key}`;
      } else if (style === "custom") {
        const headerName = (profile.authHeaderName || "Authorization").trim();
        const prefix = (profile.authHeaderPrefix ?? "Bearer").trim();
        headers[headerName] = prefix ? `${prefix} ${key}` : key;
      } else {
        headers.Authorization = `Bearer ${key}`;
      }
    }
  }

  if (profile.extraHeaders && typeof profile.extraHeaders === "object") {
    for (const [k, v] of Object.entries(profile.extraHeaders)) {
      if (k.trim() && typeof v === "string") {
        headers[k.trim()] = v;
      }
    }
  }

  return headers;
}

export function buildProviderEndpoint(
  profile: Pick<CustomProviderProfile, "protocol" | "baseUrl" | "modelId" | "customEndpointPath">,
  action: "models" | "chat" | "stt" | "tts" | "image" | "video" | "vision" | "tabular",
): string {
  const base = normalizeBaseUrl(profile.baseUrl);
  if (!base) return "";
  const customPath = (profile.customEndpointPath ?? "").trim();
  if (customPath && action !== "models") {
    if (/^https?:\/\//i.test(customPath)) return customPath;
    return `${base}/${customPath.replace(/^\/+/, "")}`;
  }

  if (profile.protocol === "anthropic") {
    if (action === "models") return `${base}/models`;
    return `${base}/messages`;
  }
  if (profile.protocol === "fal") {
    const modelSlug = (profile.modelId || "").trim().replace(/^\/+/, "");
    return modelSlug ? `${base}/${modelSlug}` : base;
  }
  if (profile.protocol === "replicate") {
    if (action === "models") return `${base}/models`;
    return `${base}/predictions`;
  }

  // OpenAI-compatible & default REST
  switch (action) {
    case "models":
      return `${base}/models`;
    case "stt":
      return `${base}/audio/transcriptions`;
    case "tts":
      return `${base}/audio/speech`;
    case "image":
      return `${base}/images/generations`;
    case "video":
      return `${base}/videos/generations`;
    case "tabular":
      return `${base}/embeddings`;
    case "vision":
    case "chat":
    default:
      return `${base}/chat/completions`;
  }
}

export function maskProviderProfile(profile: CustomProviderProfile): CustomProviderProfile {
  const key = (profile.apiKey ?? "").trim();
  const hasApiKey = key.length > 0 || Boolean(profile.hasApiKey);
  const apiKeyPreview =
    key.length > 8
      ? `${key.slice(0, 4)}...${key.slice(-4)}`
      : key.length > 0
        ? "****"
        : profile.apiKeyPreview || "";
  const { apiKey: _removed, ...rest } = profile;
  return {
    ...rest,
    hasApiKey,
    apiKeyPreview,
  };
}

export function upsertProfileInStore(
  store: CustomProvidersStore,
  incoming: Partial<CustomProviderProfile> & { name: string; baseUrl: string },
): { store: CustomProvidersStore; saved: CustomProviderProfile } {
  const id =
    (incoming.id ?? "").trim() ||
    `cp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const existing = store.profiles.find((p) => p.id === id);
  const category: string = incoming.category ?? existing?.category ?? "assistant";
  const categories: string[] =
    Array.isArray(incoming.categories) && incoming.categories.length > 0
      ? incoming.categories
      : existing?.categories?.length
        ? existing.categories
        : [category];
  const apiKey =
    typeof incoming.apiKey === "string" && incoming.apiKey.trim().length > 0
      ? incoming.apiKey.trim()
      : existing?.apiKey ?? "";

  const saved: CustomProviderProfile = {
    id,
    name: incoming.name.trim(),
    presetId: incoming.presetId ?? existing?.presetId ?? "custom",
    category,
    categories: Array.from(new Set([category, ...categories])),
    protocol: incoming.protocol ?? existing?.protocol ?? "openai_compatible",
    baseUrl: normalizeBaseUrl(incoming.baseUrl),
    apiKey,
    modelId: (incoming.modelId ?? existing?.modelId ?? "").trim(),
    customEndpointPath: (incoming.customEndpointPath ?? existing?.customEndpointPath ?? "").trim(),
    requestTemplate: incoming.requestTemplate ?? existing?.requestTemplate,
    responseDotPath: incoming.responseDotPath ?? existing?.responseDotPath,
    asyncPoll: incoming.asyncPoll ?? existing?.asyncPoll,
    authHeaderStyle: incoming.authHeaderStyle ?? existing?.authHeaderStyle ?? "bearer",
    authHeaderName: (incoming.authHeaderName ?? existing?.authHeaderName ?? "").trim(),
    authHeaderPrefix: incoming.authHeaderPrefix ?? existing?.authHeaderPrefix ?? "Bearer",
    extraHeaders: incoming.extraHeaders ?? existing?.extraHeaders,
    updatedAt: new Date().toISOString(),
  };

  const nextProfiles = existing
    ? store.profiles.map((p) => (p.id === id ? saved : p))
    : [saved, ...store.profiles];

  return {
    store: { ...store, profiles: nextProfiles },
    saved,
  };
}

export function activateProfileInStore(
  store: CustomProvidersStore,
  category: string,
  profileId: string | null,
): CustomProvidersStore {
  const nextActive = { ...store.activeByCategory };
  if (!profileId) {
    delete nextActive[category];
  } else {
    nextActive[category] = profileId;
  }
  return { ...store, activeByCategory: nextActive };
}

export function deleteProfileFromStore(
  store: CustomProvidersStore,
  id: string,
): CustomProvidersStore {
  const nextProfiles = store.profiles.filter((p) => p.id !== id);
  const nextActive = { ...store.activeByCategory };
  for (const cat of Object.keys(nextActive)) {
    if (nextActive[cat] === id) {
      delete nextActive[cat];
    }
  }
  return { profiles: nextProfiles, activeByCategory: nextActive };
}
