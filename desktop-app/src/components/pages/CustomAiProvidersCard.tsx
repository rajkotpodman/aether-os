import React, { useEffect, useState } from "react";
import { Button } from "../ui/Button";
import { SettingsGroup } from "../ui/SettingsGroup";
import {
  GROQ_ACTIVE_CHAT_MODELS,
  GROQ_DEFAULT_FAST_MODEL,
  migrateDeprecatedGroqModel,
} from "@/lib/groqModels";

export type StageKey = "stt" | "cleanup" | "chat" | "tts";

interface StageState {
  enabled: boolean;
  preset: string;
  baseUrl: string;
  apiKey: string;
  hasApiKey: boolean;
  apiKeyPreview: string;
  model: string;
  voice: string;
  customModelMode: boolean;
  discoveredModels: string[];
}

interface PresetDef {
  id: string;
  label: string;
  baseUrl: string;
  models: string[];
  voices?: string[];
  supportsRefresh?: boolean;
}

const LLM_PRESETS: PresetDef[] = [
  {
    id: "groq",
    label: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    models: GROQ_ACTIVE_CHAT_MODELS,
    supportsRefresh: true,
  },
  {
    id: "gemini",
    label: "Google Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    models: [
      "gemini-2.5-flash",
      "gemini-2.5-pro",
      "gemini-2.0-flash",
      "gemini-2.0-flash-lite",
    ],
    supportsRefresh: true,
  },
  {
    id: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    models: ["gpt-4.1-mini", "gpt-4.1", "gpt-4o-mini", "gpt-4o", "o3-mini", "o4-mini"],
    supportsRefresh: true,
  },
  {
    id: "anthropic",
    label: "Anthropic",
    baseUrl: "https://api.anthropic.com/v1",
    models: [
      "claude-3-5-haiku-latest",
      "claude-3-7-sonnet-latest",
      "claude-sonnet-4-20250514",
    ],
    supportsRefresh: true,
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    models: [
      "anthropic/claude-3.5-sonnet",
      "openai/gpt-4o-mini",
      "google/gemini-2.5-flash",
      "deepseek/deepseek-chat",
    ],
    supportsRefresh: true,
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    models: ["deepseek-chat", "deepseek-reasoner"],
    supportsRefresh: true,
  },
  {
    id: "ollama",
    label: "Ollama (Local Offline)",
    baseUrl: "http://127.0.0.1:11434/v1",
    models: ["qwen2.5:3b", "qwen2.5:7b", "llama3.2:3b", "mistral:7b"],
    supportsRefresh: true,
  },
  {
    id: "lmstudio",
    label: "LM Studio / vLLM (Local)",
    baseUrl: "http://127.0.0.1:1234/v1",
    models: [],
    supportsRefresh: true,
  },
  {
    id: "custom",
    label: "+ Custom OpenAI-Compatible API...",
    baseUrl: "",
    models: [],
    supportsRefresh: true,
  },
];

const PRESETS: Record<StageKey, PresetDef[]> = {
  stt: [
    {
      id: "groq",
      label: "Groq Whisper",
      baseUrl: "https://api.groq.com/openai/v1",
      models: [
        "whisper-large-v3-turbo",
        "whisper-large-v3",
        "distil-whisper-large-v3-en",
      ],
      supportsRefresh: true,
    },
    {
      id: "openai",
      label: "OpenAI STT",
      baseUrl: "https://api.openai.com/v1",
      models: ["gpt-4o-transcribe", "gpt-4o-mini-transcribe", "whisper-1"],
      supportsRefresh: true,
    },
    {
      id: "deepgram",
      label: "Deepgram",
      baseUrl: "https://api.deepgram.com/v1",
      models: ["nova-3", "nova-2"],
      supportsRefresh: false,
    },
    {
      id: "faster_whisper",
      label: "Local / Offline (faster-whisper)",
      baseUrl: "http://127.0.0.1:8000/v1",
      models: ["tiny", "base", "small", "medium", "large-v3-turbo"],
      supportsRefresh: true,
    },
    {
      id: "custom",
      label: "+ Custom STT Model / API...",
      baseUrl: "",
      models: [],
      supportsRefresh: true,
    },
  ],
  cleanup: LLM_PRESETS,
  chat: LLM_PRESETS,
  tts: [
    {
      id: "kokoro",
      label: "Kokoro (Local / FastAPI)",
      baseUrl: "http://127.0.0.1:8880/v1",
      models: ["kokoro"],
      voices: [
        "af_heart",
        "af_bella",
        "af_sarah",
        "af_nicole",
        "af_sky",
        "am_adam",
        "am_michael",
        "bf_emma",
        "bm_george",
        "hf_alpha",
        "hf_beta",
        "hm_omega",
      ],
      supportsRefresh: true,
    },
    {
      id: "edge_tts",
      label: "Edge-TTS (Free Online)",
      baseUrl: "edge-tts://local",
      models: ["edge-tts"],
      voices: [
        "hi-IN-SwaraNeural",
        "hi-IN-MadhurNeural",
        "gu-IN-DhwaniNeural",
        "gu-IN-NiranjanNeural",
        "en-IN-NeerjaNeural",
        "en-US-AriaNeural",
        "en-US-GuyNeural",
      ],
      supportsRefresh: false,
    },
    {
      id: "openai",
      label: "OpenAI TTS",
      baseUrl: "https://api.openai.com/v1",
      models: ["gpt-4o-mini-tts", "tts-1", "tts-1-hd"],
      voices: [
        "alloy",
        "ash",
        "coral",
        "echo",
        "fable",
        "nova",
        "onyx",
        "sage",
        "shimmer",
      ],
      supportsRefresh: true,
    },
    {
      id: "elevenlabs",
      label: "ElevenLabs",
      baseUrl: "https://api.elevenlabs.io/v1",
      models: ["eleven_multilingual_v2", "eleven_flash_v2_5", "eleven_turbo_v2_5"],
      voices: [
        "21m00Tcm4TlvDq8ikWAM",
        "EXAVITQu4vr4xnSDxMaL",
        "pNInz6obpgDQGcFmaJgB",
        "ErXwobaYiN019PkySvjV",
      ],
      supportsRefresh: false,
    },
    {
      id: "browser",
      label: "Browser SpeechSynthesis (Local System)",
      baseUrl: "",
      models: ["browser-sapi"],
      voices: [],
      supportsRefresh: true,
    },
    {
      id: "custom",
      label: "+ Custom TTS API...",
      baseUrl: "",
      models: [],
      voices: [],
      supportsRefresh: true,
    },
  ],
};

const STAGE_META: Record<StageKey, { title: string; subtitle: string }> = {
  stt: {
    title: "1. Speech to Text (STT)",
    subtitle: "Groq Whisper, OpenAI, Deepgram, faster-whisper, or + Custom STT API",
  },
  cleanup: {
    title: "2. AI Cleanup (LLM)",
    subtitle: "Groq, Gemini, OpenAI, Anthropic, or + Custom OpenAI-Compatible API",
  },
  chat: {
    title: "3. Assistant (Chat & PC Agent)",
    subtitle: "Groq, Gemini, OpenAI (incl. o3-mini), Anthropic, or + Custom API",
  },
  tts: {
    title: "4. Voice (Text to Speech / TTS)",
    subtitle: "Kokoro, Edge-TTS, OpenAI TTS, ElevenLabs, Browser SAPI, or + Custom TTS API",
  },
};

const CUSTOM_MODEL_SENTINEL = "__custom_model__";
const CUSTOM_VOICE_SENTINEL = "__custom_voice__";

const emptyStage = (): StageState => ({
  enabled: false,
  preset: "custom",
  baseUrl: "",
  apiKey: "",
  hasApiKey: false,
  apiKeyPreview: "",
  model: "",
  voice: "",
  customModelMode: false,
  discoveredModels: [],
});

export const StageAiProviderPanel: React.FC<{
  stagesToShow?: StageKey[];
  title?: string;
  collapsible?: boolean;
  defaultOpen?: boolean;
}> = ({
  stagesToShow = ["stt", "cleanup", "chat", "tts"],
  title = "All-Stage AI Providers & + Custom Models (STT · Cleanup · Assistant · Voice)",
  collapsible = false,
  defaultOpen = true,
}) => {
  const [open, setOpen] = useState(defaultOpen);
  const [stages, setStages] = useState<Record<StageKey, StageState>>({
    stt: emptyStage(),
    cleanup: emptyStage(),
    chat: emptyStage(),
    tts: emptyStage(),
  });
  const [status, setStatus] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [groqTestResult, setGroqTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [testingGroq, setTestingGroq] = useState(false);

  const normalizeLoadedStage = (
    base: StageState,
    inc?: Partial<StageState>,
    isStt = false,
  ): StageState => {
    const merged = { ...base, ...inc, apiKey: "", discoveredModels: [] };
    if (
      !isStt &&
      (merged.preset === "groq" || merged.baseUrl.includes("api.groq.com"))
    ) {
      merged.model = migrateDeprecatedGroqModel(
        merged.model,
        GROQ_DEFAULT_FAST_MODEL,
      ).model;
    }
    return merged;
  };

  useEffect(() => {
    try {
      const cached = window.localStorage.getItem("speakoflow.customAiProviders.v1");
      if (cached) {
        const parsed = JSON.parse(cached) as Partial<Record<StageKey, Partial<StageState>>>;
        setStages((prev) => ({
          stt: normalizeLoadedStage(prev.stt, parsed.stt, true),
          cleanup: normalizeLoadedStage(prev.cleanup, parsed.cleanup),
          chat: normalizeLoadedStage(prev.chat, parsed.chat),
          tts: normalizeLoadedStage(prev.tts, parsed.tts, true),
        }));
      }
    } catch {
      // Ignore invalid local cache
    }
    void (async () => {
      try {
        const resp = await fetch("/api/custom-ai/config");
        if (!resp.ok) return;
        const data = (await resp.json()) as Partial<
          Record<StageKey, Partial<StageState>>
        >;
        setStages((prev) => ({
          stt: normalizeLoadedStage(prev.stt, data.stt, true),
          cleanup: normalizeLoadedStage(prev.cleanup, data.cleanup),
          chat: normalizeLoadedStage(prev.chat, data.chat),
          tts: normalizeLoadedStage(prev.tts, data.tts, true),
        }));
      } catch {
        // Ignore when running outside Express server
      }
    })();
  }, []);

  const handleTestGroq = async (key: StageKey) => {
    const st = stages[key];
    setTestingGroq(true);
    setGroqTestResult(null);
    try {
      const resp = await fetch("/api/groq/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          apiKey: st.apiKey,
          save: true,
          model: st.model || GROQ_DEFAULT_FAST_MODEL,
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        modelCount?: number;
        models?: string[];
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        setGroqTestResult({
          ok: false,
          message: data.error || `HTTP ${resp.status}`,
        });
      } else {
        setGroqTestResult({
          ok: true,
          message: `Connected — ${data.modelCount ?? 0} active models`,
        });
        if (data.models?.length) {
          updateStage(key, {
            enabled: true,
            discoveredModels: data.models,
          });
        }
      }
    } catch (err) {
      setGroqTestResult({
        ok: false,
        message: err instanceof Error ? err.message : "Failed to reach Groq.",
      });
    } finally {
      setTestingGroq(false);
    }
  };

  const updateStage = (key: StageKey, patch: Partial<StageState>) => {
    setStages((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }));
  };

  const handleRefreshModels = async (key: StageKey) => {
    const st = stages[key];
    if (key === "tts" && st.preset === "browser") {
      const voices =
        typeof window !== "undefined" && "speechSynthesis" in window
          ? window.speechSynthesis.getVoices().map((v) => v.name)
          : [];
      updateStage(key, {
        discoveredModels: voices,
        voice: st.voice || voices[0] || "",
      });
      setStatus(`Detected ${voices.length} system browser voices.`);
      return;
    }
    setStatus(`Refreshing models for ${key.toUpperCase()}...`);
    try {
      const resp = await fetch("/api/custom-ai/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stage: key, baseUrl: st.baseUrl, apiKey: st.apiKey }),
      });
      const data = (await resp.json()) as { models?: string[]; error?: string };
      if (!resp.ok || !data.models) {
        setStatus(data.error || "Could not refresh models from endpoint.");
        return;
      }
      updateStage(key, {
        discoveredModels: data.models,
        model: st.model || data.models[0] || "",
      });
      setStatus(`Loaded ${data.models.length} live models for ${key.toUpperCase()}.`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Failed to reach provider.");
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setStatus(null);
    const localSnapshot: Record<string, unknown> = {};
    for (const k of Object.keys(stages) as StageKey[]) {
      const st = stages[k];
      localSnapshot[k] = {
        enabled: st.enabled,
        preset: st.preset,
        baseUrl: st.baseUrl,
        model: st.model,
        voice: st.voice,
      };
    }
    try {
      window.localStorage.setItem(
        "speakoflow.customAiProviders.v1",
        JSON.stringify(localSnapshot),
      );
    } catch {
      // Ignore storage quota errors
    }

    try {
      const payload: Record<string, unknown> = {};
      for (const k of stagesToShow) {
        const st = stages[k];
        payload[k] = {
          enabled: st.enabled,
          preset: st.preset,
          baseUrl: st.baseUrl,
          apiKey: st.apiKey,
          model: st.model,
          voice: st.voice,
        };
      }
      const resp = await fetch("/api/custom-ai/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        error?: string;
        config?: Partial<Record<StageKey, Partial<StageState>>>;
      };
      if (!resp.ok || !data.ok) {
        setStatus("Saved locally (backend endpoint returned an error).");
        return;
      }
      if (data.config) {
        setStages((prev) => ({
          stt: { ...prev.stt, ...data.config!.stt, apiKey: "" },
          cleanup: { ...prev.cleanup, ...data.config!.cleanup, apiKey: "" },
          chat: { ...prev.chat, ...data.config!.chat, apiKey: "" },
          tts: { ...prev.tts, ...data.config!.tts, apiKey: "" },
        }));
      }
      setStatus("Saved locally to gitignored logs/custom_ai_providers.json.");
    } catch {
      setStatus("Saved locally");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SettingsGroup title={title} className="mt-6">
      <div className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted">
            Choose any popular provider/model or add a + Custom Model / Custom API URL. Keys stay strictly local.
          </p>
          {collapsible && (
            <Button size="sm" variant="secondary" onClick={() => setOpen((v) => !v)}>
              {open ? "Hide Custom AI" : "Configure Custom AI"}
            </Button>
          )}
        </div>

        {open && (
          <div className="space-y-4 pt-2 border-t border-hairline">
            {stagesToShow.map((key) => {
              const meta = STAGE_META[key];
              const st = stages[key];
              const presets = PRESETS[key];
              const activePreset = presets.find((p) => p.id === st.preset) ?? presets[0];
              const modelOptions = Array.from(
                new Set([...(activePreset?.models ?? []), ...st.discoveredModels]),
              );
              const voiceOptions =
                key === "tts" && st.preset === "browser"
                  ? st.discoveredModels
                  : (activePreset?.voices ?? []);
              const isCustomModel =
                st.customModelMode ||
                (modelOptions.length > 0 && st.model.length > 0 && !modelOptions.includes(st.model));

              return (
                <div
                  key={key}
                  className="rounded-xl border border-hairline bg-canvas p-3 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-ink">{meta.title}</div>
                      <div className="text-[11px] text-muted">{meta.subtitle}</div>
                    </div>
                    <label className="inline-flex items-center gap-1.5 text-xs text-ink cursor-pointer">
                      <input
                        type="checkbox"
                        checked={st.enabled}
                        onChange={(e) => updateStage(key, { enabled: e.target.checked })}
                        className="accent-accent"
                      />
                      <span>Enable Custom / Selected Provider</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    <label className="text-[11px] text-muted space-y-1">
                      <span>Provider</span>
                      <select
                        value={st.preset}
                        onChange={(e) => {
                          const p = presets.find((x) => x.id === e.target.value);
                          updateStage(key, {
                            preset: e.target.value,
                            baseUrl: p?.baseUrl ?? "",
                            model: p?.models[0] ?? "",
                            voice: p?.voices?.[0] ?? st.voice,
                            customModelMode: p?.id === "custom" || (p?.models.length ?? 0) === 0,
                            discoveredModels: [],
                          });
                        }}
                        className="w-full rounded-lg border border-hairline bg-surface px-2.5 py-1.5 text-xs text-ink"
                      >
                        {presets.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="text-[11px] text-muted space-y-1">
                      <span>API Base URL</span>
                      <input
                        type="text"
                        value={st.baseUrl}
                        onChange={(e) => updateStage(key, { baseUrl: e.target.value })}
                        placeholder="https://api.openai.com/v1 or http://127.0.0.1:11434/v1"
                        className="w-full rounded-lg border border-hairline bg-surface px-2.5 py-1.5 text-xs text-ink"
                      />
                    </label>

                    <label className="text-[11px] text-muted space-y-1">
                      <span>
                        API Key {st.hasApiKey ? `(saved: ${st.apiKeyPreview})` : "(optional for local)"}
                      </span>
                      <div className="flex gap-1.5">
                        <input
                          type="password"
                          value={st.apiKey}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateStage(key, {
                              apiKey: val,
                              enabled: val.trim().length > 0 ? true : st.enabled,
                            });
                          }}
                          placeholder={
                            st.hasApiKey
                              ? "Leave blank to keep saved key"
                              : "API key (optional for Ollama / Kokoro / Edge-TTS)"
                          }
                          className="flex-1 rounded-lg border border-hairline bg-surface px-2.5 py-1.5 text-xs text-ink"
                        />
                        {(st.preset === "groq" || st.baseUrl.includes("api.groq.com")) && (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={testingGroq}
                            onClick={() => void handleTestGroq(key)}
                          >
                            {testingGroq ? "Testing..." : "Test Groq Connection"}
                          </Button>
                        )}
                      </div>
                      {groqTestResult && (st.preset === "groq" || st.baseUrl.includes("api.groq.com")) && (
                        <div
                          className={`text-[11px] font-medium ${
                            groqTestResult.ok ? "text-emerald-400" : "text-rose-400"
                          }`}
                        >
                          {groqTestResult.message}
                        </div>
                      )}
                    </label>

                    <div className="text-[11px] text-muted space-y-1">
                      <span>Model ID</span>
                      <div className="flex gap-1.5">
                        {modelOptions.length > 0 && !isCustomModel ? (
                          <select
                            value={st.model || modelOptions[0] || ""}
                            onChange={(e) => {
                              if (e.target.value === CUSTOM_MODEL_SENTINEL) {
                                updateStage(key, { customModelMode: true, model: "" });
                              } else {
                                updateStage(key, { customModelMode: false, model: e.target.value });
                              }
                            }}
                            className="flex-1 rounded-lg border border-hairline bg-surface px-2.5 py-1.5 text-xs text-ink"
                          >
                            {modelOptions.map((m) => (
                              <option key={m} value={m}>
                                {m}
                              </option>
                            ))}
                            <option value={CUSTOM_MODEL_SENTINEL}>+ Custom Model...</option>
                          </select>
                        ) : (
                          <input
                            type="text"
                            value={st.model}
                            onChange={(e) => updateStage(key, { model: e.target.value })}
                            placeholder="Enter any model ID (e.g. gpt-4.1, claude-sonnet-4-20250514)"
                            className="flex-1 rounded-lg border border-hairline bg-surface px-2.5 py-1.5 text-xs text-ink"
                          />
                        )}
                        {isCustomModel && modelOptions.length > 0 && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              updateStage(key, {
                                customModelMode: false,
                                model: modelOptions[0] ?? "",
                              })
                            }
                          >
                            List
                          </Button>
                        )}
                        {activePreset?.supportsRefresh !== false && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => void handleRefreshModels(key)}
                            title="Refresh models from /models endpoint"
                          >
                            Refresh Models
                          </Button>
                        )}
                      </div>
                    </div>

                    {key === "tts" && (
                      <div className="text-[11px] text-muted space-y-1 md:col-span-2">
                        <span>Voice ID</span>
                        <div className="flex gap-1.5">
                          {voiceOptions.length > 0 ? (
                            <select
                              value={
                                voiceOptions.includes(st.voice)
                                  ? st.voice
                                  : CUSTOM_VOICE_SENTINEL
                              }
                              onChange={(e) => {
                                if (e.target.value === CUSTOM_VOICE_SENTINEL) {
                                  updateStage(key, { voice: "" });
                                } else {
                                  updateStage(key, { voice: e.target.value });
                                }
                              }}
                              className="flex-1 rounded-lg border border-hairline bg-surface px-2.5 py-1.5 text-xs text-ink"
                            >
                              {voiceOptions.map((v) => (
                                <option key={v} value={v}>
                                  {v}
                                </option>
                              ))}
                              <option value={CUSTOM_VOICE_SENTINEL}>+ Custom Voice ID...</option>
                            </select>
                          ) : null}
                          <input
                            type="text"
                            value={st.voice}
                            onChange={(e) => updateStage(key, { voice: e.target.value })}
                            placeholder="Enter Voice ID (e.g. hi-IN-SwaraNeural, gu-IN-DhwaniNeural, af_heart, alloy)"
                            className="flex-1 rounded-lg border border-hairline bg-surface px-2.5 py-1.5 text-xs text-ink"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            <div className="flex flex-wrap items-center gap-3">
              <Button size="sm" onClick={() => void handleSave()} disabled={saving}>
                {saving ? "Saving..." : "Save Provider Settings"}
              </Button>
              {status && <span className="text-xs text-muted">{status}</span>}
            </div>
          </div>
        )}
      </div>
    </SettingsGroup>
  );
};

export const CustomAiProvidersCard: React.FC = () => (
  <StageAiProviderPanel
    stagesToShow={["stt", "cleanup", "chat", "tts"]}
    title="Custom AI Providers (Every Stage: STT · Cleanup · Assistant · Voice)"
    collapsible={true}
    defaultOpen={false}
  />
);
