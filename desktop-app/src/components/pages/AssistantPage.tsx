import React, { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Copy, Mic, Send, Square, Trash2, Volume2, VolumeX } from "lucide-react";
import { commands } from "@/bindings";
import { isRealTauri } from "@/lib/runtime";
import { publishAvatarState } from "@/lib/avatarState";
import { acquireMicLock, forceReleaseMicLock, releaseMicLock } from "@/lib/micLock";
import type { CustomLanguageDef, CustomQuickMacro } from "@/lib/customRegistry";
import {
  getPairedTtsVoice,
  isHallucinatedOrSilentTranscript,
  isLocalStopCommand,
  loadLiveTalkPrefs,
  mapLanguageLockToLocale,
  matchOverAndOutTrigger,
  mergeStreamingTranscript,
  processOverAndOutChunk,
  detectIndicOrCustomLocale,
  resolveEffectiveLanguage,
  saveLiveTalkPrefs,
  type LanguageLock,
  type LiveTalkMode,
  type LiveTalkPrefs,
  type VoiceRecognitionEngine,
} from "@/lib/liveTalkEngine";
import { Button } from "@/components/ui/Button";
import { useSettings } from "@/hooks/useSettings";
import { useSettingCommand } from "@/hooks/useSettingCommand";
import { Page, PageHeader } from "@/components/ui/Page";
import { Switch } from "@/components/ui/Switch";
import { Dialog } from "@/components/ui/Dialog";
import { Hero, HeroShortcut, HeroTitle } from "@/components/ui/Hero";
import { SettingsGroup } from "@/components/ui/SettingsGroup";
import { SettingContainer } from "@/components/ui/SettingContainer";
import { ShortcutInput } from "@/components/settings/ShortcutInput";
import {
  Avatar,
  CharactersSettings,
} from "@/components/settings/assistant/CharactersSettings";
import { LlmModelPicker, VoicePicker } from "@/components/shell/ModelPicker";
import { CustomAiProvidersCard } from "./CustomAiProvidersCard";
import {
  MemoryRow,
  ProfilesRow,
  RemindersRow,
  RepliesRows,
  VisionRows,
  WebSearchRows,
} from "./assistant/AssistantRows";
import { PanelCard } from "./assistant/PanelCard";

interface PlanStep {
  step: number;
  title: string;
  status: string;
  detail?: string;
}

interface PendingApproval {
  id: string;
  toolName: string;
  tier: number;
  summary: string;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  model?: string;
  fallbackUsed?: boolean;
  toolsUsed?: string[];
  planSteps?: PlanStep[];
  pendingApproval?: PendingApproval | null;
  uipiAlert?: { handoff_required: boolean; message: string } | null;
  matchedPlaybook?: { slug: string; title: string; stepCount: number } | null;
  savePrompt?: {
    title: string;
    description: string;
    triggerPhrases: string[];
    softwareUsed: string[];
    steps: unknown[];
  } | null;
  nextSuggestedActions?: string[];
  mediaOutputs?: Array<{
    kind: "image" | "audio" | "video" | "file" | "json";
    url?: string;
    text?: string;
    filename?: string;
    providerLabel?: string;
  }>;
}

interface ConfigStatus {
  groqConfigured: boolean;
  groqPrimaryModel: string;
  groqFallbackModel: string;
  whisperModel: string;
  kokoroVoice: string;
}

type WhisperMode = "auto" | "on" | "off";

interface VoicePrefs {
  wakeWordEnabled: boolean;
  wakeWordModel: string;
  wakeWordThreshold: number;
  whisperMode: WhisperMode;
  whisperVolume: number;
  whisperActive: boolean;
  volume: number;
  rate: number;
  enableFsTool: boolean;
  enableWebTool: boolean;
  preferredLanguage?: "en" | "hi" | "gu";
  firecrawlConfigured?: boolean;
}

const DEFAULT_VOICE_PREFS: VoicePrefs = {
  wakeWordEnabled: true,
  wakeWordModel: "milkyway",
  wakeWordThreshold: 0.55,
  whisperMode: "auto",
  whisperVolume: 0.35,
  whisperActive: false,
  volume: 1.0,
  rate: 1.0,
  enableFsTool: true,
  enableWebTool: true,
  preferredLanguage: "en",
  firecrawlConfigured: false,
};

function cleanTextForSpeech(raw: string): string {
  return raw
    .replace(/https?:\/\/\S+/gi, "link")
    .replace(/\|/g, ", ")
    .replace(/[-_]{2,}/g, " ")
    .replace(/[`*_#>\[\]]/g, "")
    .replace(/([a-zA-Z0-9])[-_]([a-zA-Z0-9])/g, "$1 $2")
    .replace(/\.([a-zA-Z0-9]{2,5})\b/g, " dot $1")
    .replace(/\s+/g, " ")
    .trim();
}

function computeLocalWhisperProfile(mode: WhisperMode, whisperVolume: number) {
  const hour = new Date().getHours();
  const whisperActive = mode === "on" || (mode === "auto" && hour >= 0 && hour < 6);
  const volume = whisperActive ? Math.max(0.05, Math.min(1.0, whisperVolume)) : 1.0;
  const rate = whisperActive ? 0.88 : 1.0;
  return { whisperActive, volume, rate };
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence?: number;
}
interface SpeechRecognitionResultLike {
  isFinal?: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  resultIndex?: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionErrorEventLike {
  error: string;
}
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const KOKORO_VOICES = [
  { id: "af_heart", label: "af_heart (English F · Default)" },
  { id: "af_bella", label: "af_bella (English F)" },
  { id: "af_sarah", label: "af_sarah (English F)" },
  { id: "am_adam", label: "am_adam (English M)" },
  { id: "hf_alpha", label: "hf_alpha (Hindi F)" },
  { id: "hf_beta", label: "hf_beta (Hindi F)" },
  { id: "hm_omega", label: "hm_omega (Hindi M)" },
  { id: "hm_psi", label: "hm_psi (Hindi M)" },
];

function getSpeechRecognitionCtor():
  | (new () => SpeechRecognitionLike)
  | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as Record<string, unknown>;
  const ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return typeof ctor === "function"
    ? (ctor as new () => SpeechRecognitionLike)
    : null;
}

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === "undefined") return "audio/webm";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
    "audio/mp4",
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return "audio/webm";
}

function describeMicError(err: unknown): string {
  const name =
    err && typeof err === "object" && "name" in err
      ? String((err as { name: unknown }).name)
      : "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Microphone permission denied. Allow microphone access in your browser/OS settings and try again.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "No microphone device was found. Connect a microphone and try again.";
  }
  if (name === "NotReadableError") {
    return "Microphone is busy in another application.";
  }
  return err instanceof Error ? err.message : "Could not access microphone.";
}

interface QuickAssistantOption {
  id: string;
  label: string;
  source?: string;
}

export const AssistantPage: React.FC = () => {
  const { t } = useTranslation();
  const { settings, getSetting } = useSettings();
  const run = useSettingCommand();
  const [profilesOpen, setProfilesOpen] = useState(false);
  const [quickModels, setQuickModels] = useState<QuickAssistantOption[]>([]);
  const [activeQuickModelId, setActiveQuickModelId] = useState<string>("");

  const refreshQuickModels = async () => {
    try {
      const r = await fetch("/api/providers/custom");
      if (!r.ok) return;
      const d = (await r.json()) as {
        profiles?: Array<{
          id: string;
          name: string;
          modelId: string;
          category?: string;
          categories?: string[];
          source?: string;
        }>;
        activeByCategory?: Record<string, string>;
      };
      const list = (d.profiles ?? [])
        .filter(
          (p) =>
            p.category === "assistant" ||
            (Array.isArray(p.categories) && p.categories.includes("assistant")),
        )
        .map((p) => ({
          id: p.id,
          label: p.source === "ollama_auto" ? `Ollama · ${p.modelId}` : `${p.name} (${p.modelId})`,
          source: p.source,
        }));
      setQuickModels(list);
      setActiveQuickModelId(d.activeByCategory?.assistant || "");
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void refreshQuickModels();
    const onSync = () => void refreshQuickModels();
    window.addEventListener("aether:ollama-synced", onSync);
    return () => window.removeEventListener("aether:ollama-synced", onSync);
  }, []);
  const [switching, setSwitching] = useState(false);
  const enabled = settings?.assistant_enabled ?? true;
  const ttsEnabled = settings?.assistant_tts_enabled ?? false;
  const holdToTalk = getSetting("assistant_push_to_talk") ?? true;

  // Interactive Ask & Voice Studio state
  const [configStatus, setConfigStatus] = useState<ConfigStatus | null>(null);
  const [promptInput, setPromptInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [micError, setMicError] = useState<string | null>(null);
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [selectedVoice, setSelectedVoice] = useState("af_heart");
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [continuousMode, setContinuousMode] = useState(false);
  const [liveTalkPrefs, setLiveTalkPrefs] = useState<LiveTalkPrefs>(() =>
    loadLiveTalkPrefs(),
  );
  const [editingTriggers, setEditingTriggers] = useState(false);
  const [triggerDraft, setTriggerDraft] = useState(() =>
    loadLiveTalkPrefs().triggerPhrases.join(", "),
  );
  const [ttsStatus, setTtsStatus] = useState<string | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [voicePrefs, setVoicePrefs] = useState<VoicePrefs>(DEFAULT_VOICE_PREFS);
  const [interimText, setInterimText] = useState("");
  const [overAndOutBanner, setOverAndOutBanner] = useState<string | null>(null);
  const [wakeLiveStatus, setWakeLiveStatus] = useState<
    "listening_web_speech" | "listening_groq_vad" | "needs_gesture" | "paused" | "error" | "off"
  >("off");
  const [wakeMicLevel, setWakeMicLevel] = useState(0);
  const [wakeErrorMsg, setWakeErrorMsg] = useState<string | null>(null);
  const [wakeLastHeard, setWakeLastHeard] = useState<string | null>(null);
  const wakeLastHeardTimerRef = useRef<number | null>(null);
  const [customLanguages, setCustomLanguages] = useState<CustomLanguageDef[]>([]);
  const [activeCustomLangId, setActiveCustomLangId] = useState<string | null>(null);
  const [addingCustomLang, setAddingCustomLang] = useState(false);
  const [newLangName, setNewLangName] = useState("");
  const [newLangLocale, setNewLangLocale] = useState("es-ES");
  const [newLangVoice, setNewLangVoice] = useState("af_heart");
  const [newLangInstr, setNewLangInstr] = useState("");
  const [customMacros, setCustomMacros] = useState<CustomQuickMacro[]>([]);
  const [addingMacro, setAddingMacro] = useState(false);
  const [newMacroLabel, setNewMacroLabel] = useState("");
  const [newMacroPrompt, setNewMacroPrompt] = useState("");
  const [visibleMsgLimit, setVisibleMsgLimit] = useState(50);

  useEffect(() => {
    void fetch("/api/registry")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const reg = (d as { registry?: { customLanguages?: CustomLanguageDef[]; customQuickMacros?: CustomQuickMacro[] } } | null)?.registry;
        if (reg?.customLanguages) setCustomLanguages(reg.customLanguages);
        if (reg?.customQuickMacros) setCustomMacros(reg.customQuickMacros);
      })
      .catch(() => {});
  }, []);

  const liveTalkPrefsRef = useRef(liveTalkPrefs);
  liveTalkPrefsRef.current = liveTalkPrefs;
  const promptInputRef = useRef(promptInput);
  promptInputRef.current = promptInput;
  const committedBufferRef = useRef("");
  const interimTextRef = useRef("");
  const interimDebounceRef = useRef<number | null>(null);
  const lastDispatchedAtRef = useRef(0);
  const isSpeakingRef = useRef(false);
  isSpeakingRef.current = isSpeaking;
  const peakRmsRef = useRef(0);
  const consecutiveRapidEndsRef = useRef(0);
  const speechSessionStartedAtRef = useRef(0);
  const speechErrorThisSessionRef = useRef<string | null>(null);
  const speechRestartTimerRef = useRef<number | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const speechRecRef = useRef<SpeechRecognitionLike | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const messagesRef = useRef<ChatMessage[]>([]);
  const continuousRef = useRef(false);
  const askingRef = useRef(false);
  const isRecordingRef = useRef(false);
  const isTranscribingRef = useRef(false);
  const silentRoundsRef = useRef(0);
  const vadTimerRef = useRef<number | null>(null);
  const vadCtxRef = useRef<AudioContext | null>(null);
  const bargeInTimerRef = useRef<number | null>(null);
  const bargeInCtxRef = useRef<AudioContext | null>(null);
  const bargeInStreamRef = useRef<MediaStream | null>(null);
  const playbackResolveRef = useRef<(() => void) | null>(null);
  const chatAbortRef = useRef<AbortController | null>(null);
  const startVoiceRef = useRef<() => Promise<void>>(async () => {});

  messagesRef.current = messages;

  useEffect(() => {
    if (isSpeaking) {
      // Prevent echo / self-listening while TTS is speaking
      if (speechRecRef.current) {
        try {
          speechRecRef.current.stop();
        } catch {
          // ignore
        }
      }
      publishAvatarState("speaking");
    } else if (isRecording) {
      publishAvatarState("listening");
    } else if (asking || isTranscribing) {
      publishAvatarState("thinking");
    } else {
      publishAvatarState("idle");
    }
  }, [asking, isRecording, isSpeaking, isTranscribing]);

  const stopAudioPlayback = useCallback(() => {
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.src = "";
      audioElRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
    if (playbackResolveRef.current) {
      const resolve = playbackResolveRef.current;
      playbackResolveRef.current = null;
      resolve();
    }
  }, []);

  const stopBargeInMonitor = useCallback(() => {
    if (bargeInTimerRef.current !== null) {
      window.clearInterval(bargeInTimerRef.current);
      bargeInTimerRef.current = null;
    }
    if (bargeInCtxRef.current) {
      void bargeInCtxRef.current.close().catch(() => {});
      bargeInCtxRef.current = null;
    }
    if (bargeInStreamRef.current) {
      bargeInStreamRef.current.getTracks().forEach((track) => track.stop());
      bargeInStreamRef.current = null;
    }
  }, []);

  const startBargeInMonitor = useCallback(
    (onInterrupt: () => void) => {
      let active = true;
      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices?.getUserMedia ||
        typeof AudioContext === "undefined"
      ) {
        return () => {
          active = false;
        };
      }
      void navigator.mediaDevices
        .getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        })
        .then((stream) => {
          if (!active) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          bargeInStreamRef.current = stream;
          const ctx = new AudioContext();
          bargeInCtxRef.current = ctx;
          if (ctx.state === "suspended") {
            void ctx.resume().catch(() => {});
          }
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 1024;
          src.connect(analyser);
          const buf = new Uint8Array(analyser.fftSize);
          let speechFrames = 0;
          let elapsedMs = 0;
          bargeInTimerRef.current = window.setInterval(() => {
            if (!active) return;
            elapsedMs += 100;
            // Grace period so initial speaker output doesn't false-trigger
            if (elapsedMs < 550) return;
            analyser.getByteTimeDomainData(buf);
            let sum = 0;
            for (let i = 0; i < buf.length; i++) {
              const v = (buf[i] - 128) / 128;
              sum += v * v;
            }
            const rms = Math.sqrt(sum / buf.length);
            if (rms > 0.042) {
              speechFrames += 1;
              if (speechFrames >= 3) {
                active = false;
                stopBargeInMonitor();
                onInterrupt();
              }
            } else {
              speechFrames = 0;
            }
          }, 100);
        })
        .catch(() => {
          // Mic unavailable for barge-in; normal post-reply listening still works
        });

      return () => {
        active = false;
        stopBargeInMonitor();
      };
    },
    [stopBargeInMonitor],
  );

  const stopMicResources = useCallback(() => {
    stopBargeInMonitor();
    if (vadTimerRef.current !== null) {
      window.clearInterval(vadTimerRef.current);
      vadTimerRef.current = null;
    }
    if (vadCtxRef.current) {
      void vadCtxRef.current.close().catch(() => {});
      vadCtxRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    if (speechRecRef.current) {
      try {
        speechRecRef.current.stop();
      } catch {
        // ignore
      }
      speechRecRef.current = null;
    }
  }, []);

  // Load safe server configuration status (no secrets).
  useEffect(() => {
    let active = true;
    fetch("/api/config/status")
      .then((res) => (res.ok ? (res.json() as Promise<ConfigStatus>) : null))
      .then((cfg) => {
        if (!active || !cfg) return;
        setConfigStatus(cfg);
        if (cfg.kokoroVoice) {
          setSelectedVoice(cfg.kokoroVoice);
        }
      })
      .catch(() => {
        // Expected inside standalone Tauri desktop without Express proxy
      });
    fetch("/api/voice/prefs")
      .then((res) => (res.ok ? (res.json() as Promise<VoicePrefs>) : null))
      .then((prefs) => {
        if (active && prefs && (prefs.whisperMode === "auto" || prefs.whisperMode === "on" || prefs.whisperMode === "off")) {
          setVoicePrefs(prefs);
        }
      })
      .catch(() => {
        // Safe fallback inside standalone Tauri desktop
      });
    return () => {
      active = false;
      stopAudioPlayback();
      stopMicResources();
    };
  }, [stopAudioPlayback, stopMicResources]);

  const updateVoicePrefs = useCallback(
    async (
      patch: Partial<
        Pick<
          VoicePrefs,
          | "wakeWordEnabled"
          | "wakeWordModel"
          | "whisperMode"
          | "whisperVolume"
          | "enableFsTool"
          | "enableWebTool"
          | "preferredLanguage"
        >
      >,
    ) => {
      setVoicePrefs((prev) => {
        const nextMode = patch.whisperMode ?? prev.whisperMode;
        const nextVol = patch.whisperVolume ?? prev.whisperVolume;
        const profile = computeLocalWhisperProfile(nextMode, nextVol);
        return { ...prev, ...patch, ...profile };
      });
      try {
        const resp = await fetch("/api/voice/prefs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        });
        if (resp.ok) {
          const updated = (await resp.json()) as VoicePrefs;
          setVoicePrefs(updated);
          window.dispatchEvent(
            new CustomEvent("aetheros:wake-prefs-updated", {
              detail: {
                wakeWordEnabled: updated.wakeWordEnabled,
                wakeWordModel: updated.wakeWordModel,
              },
            }),
          );
        }
      } catch {
        // Keep local preference state without console error outside preview server
      }
    },
    [],
  );

  // Listen to Tauri assistant events when running on desktop.
  useEffect(() => {
    if (!isRealTauri()) return;
    let mounted = true;
    const unlisteners: Array<() => void> = [];
    void listen<string>("assistant-token", (e) => {
      if (!mounted) return;
      setMessages((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.role === "assistant" && last.id === "tauri-stream") {
          return [
            ...prev.slice(0, -1),
            { ...last, content: last.content + e.payload },
          ];
        }
        return [
          ...prev,
          {
            id: "tauri-stream",
            role: "assistant",
            content: e.payload,
            model: "tauri-local",
          },
        ];
      });
    }).then((u) => unlisteners.push(u));
    void listen<string>("assistant-done", (e) => {
      if (!mounted) return;
      setMessages((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.role === "assistant" && last.id === "tauri-stream") {
          return [
            ...prev.slice(0, -1),
            {
              ...last,
              id: `a-${Date.now()}`,
              content: e.payload || last.content,
            },
          ];
        }
        return e.payload
          ? [
              ...prev,
              {
                id: `a-${Date.now()}`,
                role: "assistant",
                content: e.payload,
                model: "tauri-local",
              },
            ]
          : prev;
      });
      setAsking(false);
    }).then((u) => unlisteners.push(u));
    void listen<{ code?: string; detail?: string }>("assistant-error", (e) => {
      if (!mounted) return;
      setAskError(
        e.payload?.detail || e.payload?.code || "Assistant request failed.",
      );
      setAsking(false);
    }).then((u) => unlisteners.push(u));
    return () => {
      mounted = false;
      unlisteners.forEach((u) => u());
    };
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, asking]);

  const speakWithBrowserFallback = useCallback(
    (text: string, voiceId: string, reason?: string, forcedLocale?: string | null) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        setTtsStatus("Voice playback is unavailable in this browser.");
        setIsSpeaking(false);
        return;
      }
      const profile = computeLocalWhisperProfile(
        voicePrefs.whisperMode,
        voicePrefs.whisperVolume,
      );
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.volume = profile.volume;
      utter.rate = profile.rate;
      const wantsHindi =
        voicePrefs.preferredLanguage === "hi" ||
        voiceId.startsWith("hf_") ||
        voiceId.startsWith("hm_") ||
        /[\u0900-\u097F]/.test(text);
      const wantsGujarati =
        voicePrefs.preferredLanguage === "gu" ||
        /[\u0A80-\u0AFF]/.test(text);
      const wantsFemale = voiceId.includes("f_");
      const availableVoices = window.speechSynthesis.getVoices();
      let savedCustomVoiceName = "";
      try {
        const raw = window.localStorage.getItem("aetheros.customAiProviders.v1");
        if (raw) {
          const parsed = JSON.parse(raw) as { tts?: { voice?: string } };
          savedCustomVoiceName = parsed?.tts?.voice?.trim() ?? "";
        }
      } catch {
        // ignore
      }
      const customMatchedVoice = savedCustomVoiceName
        ? availableVoices.find(
            (v) =>
              v.name.toLowerCase() === savedCustomVoiceName.toLowerCase() ||
              v.name.toLowerCase().includes(savedCustomVoiceName.toLowerCase()),
          )
        : undefined;
      const genderPattern = wantsFemale
        ? /\b(zira|heera|kalpana|swara|dhwani|aria|jenny|hazel|samantha|female)\b/i
        : /\b(david|ravi|mark|madhur|niranjan|guy|george|male)\b/i;
      const pickVoice = (langPrefix: string) => {
        const langMatches = availableVoices.filter((v) =>
          v.lang.toLowerCase().startsWith(langPrefix)
        );
        return (
          langMatches.find((v) => genderPattern.test(v.name)) ||
          langMatches[0]
        );
      };
      const matchedVoice =
        (forcedLocale
          ? pickVoice(forcedLocale.split("-")[0].toLowerCase())
          : undefined) ||
        customMatchedVoice ||
        (wantsHindi ? pickVoice("hi") : wantsGujarati ? pickVoice("gu") : undefined) ||
        pickVoice("en") ||
        availableVoices.find((v) => genderPattern.test(v.name));
      if (matchedVoice) {
        utter.voice = matchedVoice;
        utter.lang = forcedLocale || matchedVoice.lang;
      } else if (forcedLocale) {
        utter.lang = forcedLocale;
      } else if (wantsHindi) {
        utter.lang = "hi-IN";
      } else if (wantsGujarati) {
        utter.lang = "gu-IN";
      }
      utter.onstart = () => setIsSpeaking(true);
      setIsSpeaking(true);
      const whisperNote = profile.whisperActive
        ? ` · Whisper Mode (${Math.round(profile.volume * 100)}% vol)`
        : "";
      setTtsStatus(
        (reason ||
          `Local Kokoro not running — speaking with browser voice (${matchedVoice?.name ?? utter.lang})`) +
          `${whisperNote}.`,
      );
      return new Promise<void>((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          if (playbackResolveRef.current === finish) {
            playbackResolveRef.current = null;
          }
          setIsSpeaking(false);
          resolve();
        };
        playbackResolveRef.current = finish;
        const safetyMs = Math.min(30000, Math.max(4000, text.length * 95));
        const timer = window.setTimeout(finish, safetyMs);
        utter.onend = () => {
          window.clearTimeout(timer);
          finish();
        };
        utter.onerror = (ev) => {
          window.clearTimeout(timer);
          const errCode = (ev as SpeechSynthesisErrorEvent | undefined)?.error;
          if (errCode !== "interrupted" && errCode !== "canceled") {
            setTtsStatus("Browser speech synthesis failed.");
          }
          finish();
        };
        window.setTimeout(() => {
          if (!settled) {
            window.speechSynthesis.speak(utter);
          }
        }, 40);
      });
    },
    [voicePrefs.whisperMode, voicePrefs.whisperVolume],
  );

  const handleSpeakReply = useCallback(
    async (explicitText?: string) => {
      if (isSpeaking && !explicitText) {
        stopAudioPlayback();
        setTtsStatus("Playback stopped.");
        return;
      }
      const lastAssistant = [...messages]
        .reverse()
        .find((m) => m.role === "assistant");
      const rawText =
        (explicitText ?? lastAssistant?.content ?? "").trim() ||
        "Hello! AetherOS voice reply is working.";
      const text = cleanTextForSpeech(rawText);
      const profile = computeLocalWhisperProfile(
        voicePrefs.whisperMode,
        voicePrefs.whisperVolume,
      );

      stopAudioPlayback();

      const indicCheck = detectIndicOrCustomLocale(
        text,
        activeCustomLangId || liveTalkPrefs.languageLock,
        customLanguages.map((c) => ({ id: c.id, locale: c.sttLocale })),
      );
      if (indicCheck.skipKokoro) {
        await speakWithBrowserFallback(
          text,
          selectedVoice,
          `${indicCheck.reason} — using matching browser voice (${indicCheck.locale})`,
          indicCheck.locale,
        );
        return;
      }

      setTtsStatus(`Synthesizing with ${selectedVoice}...`);

      // 1) Try local Kokoro via backend proxy (fails fast if offline)
      try {
        const resp = await fetch("/api/tts/speak", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text, voice: selectedVoice }),
        });

        const contentType = resp.headers.get("content-type") ?? "";
        if (resp.ok && contentType.startsWith("audio/")) {
          const blob = await resp.blob();
          const url = URL.createObjectURL(blob);
          audioUrlRef.current = url;
          const audio = new Audio(url);
          audio.volume = profile.volume;
          audio.playbackRate = profile.rate;
          audioElRef.current = audio;
          setIsSpeaking(true);
          const whisperNote = profile.whisperActive
            ? ` · Whisper Mode (${Math.round(profile.volume * 100)}% vol)`
            : "";
          setTtsStatus(`Speaking via local Kokoro (${selectedVoice})${whisperNote}.`);
          await new Promise<void>((resolve) => {
            let settled = false;
            const finish = () => {
              if (settled) return;
              settled = true;
              if (playbackResolveRef.current === finish) {
                playbackResolveRef.current = null;
              }
              resolve();
            };
            playbackResolveRef.current = finish;
            audio.onended = () => {
              stopAudioPlayback();
              finish();
            };
            audio.onerror = () => {
              stopAudioPlayback();
              speakWithBrowserFallback(
                text,
                selectedVoice,
                "Kokoro audio could not play — switched to browser voice.",
              );
              finish();
            };
            audio.play().catch(() => {
              stopAudioPlayback();
              finish();
            });
          });
          return;
        }
      } catch {
        // Fall through to native Tauri TTS or browser speechSynthesis
      }

      // 2) On real Tauri desktop, try Tauri TTS before browser fallback
      if (isRealTauri()) {
        try {
          const res = await commands.assistantTestTts(text);
          if (res.status === "ok") {
            setTtsStatus(`Spoke reply via desktop TTS (${selectedVoice}).`);
            return;
          }
        } catch {
          // Fall through to browser speechSynthesis
        }
      }

      // 3) Instant browser speechSynthesis fallback
      await speakWithBrowserFallback(text, selectedVoice);
    },
    [
      isSpeaking,
      messages,
      selectedVoice,
      speakWithBrowserFallback,
      stopAudioPlayback,
      voicePrefs.whisperMode,
      voicePrefs.whisperVolume,
    ],
  );

  const triggerImmediateStop = useCallback(
    (statusMsg = "Stopped.") => {
      chatAbortRef.current?.abort();
      chatAbortRef.current = null;
      stopAudioPlayback();
      stopMicResources();
      askingRef.current = false;
      setAsking(false);
      isRecordingRef.current = false;
      setIsRecording(false);
      setVoiceStatus(statusMsg);
      publishAvatarState("listening", statusMsg);
      if (isRealTauri()) {
        void invoke("pc_robot_emit_avatar_state", { state: "listening" }).catch(() => {});
      }
    },
    [stopAudioPlayback, stopMicResources],
  );

  const sendPromptText = useCallback(
    async (rawText: string) => {
      const q = rawText.trim();
      if (!q) return;
      if (isLocalStopCommand(q)) {
        continuousRef.current = false;
        setContinuousMode(false);
        setPromptInput("");
        triggerImmediateStop("Live Talk stopped.");
        return;
      }
      if (isHallucinatedOrSilentTranscript(q)) {
        if (continuousRef.current) {
          setVoiceStatus("Live Talk: listening...");
          window.setTimeout(() => {
            if (continuousRef.current) void startVoiceRef.current();
          }, 200);
        }
        return;
      }
      if (askingRef.current) return;
      askingRef.current = true;
      setAsking(true);
      setAskError(null);
      committedBufferRef.current = "";
      interimTextRef.current = "";
      setInterimText("");
      setPromptInput("");
      publishAvatarState("thinking");
      if (isRealTauri()) {
        void invoke("pc_robot_emit_avatar_state", { state: "thinking" }).catch(() => {});
      }

      const effectiveLang = resolveEffectiveLanguage(
        liveTalkPrefsRef.current.languageLock,
        q,
        voicePrefs.preferredLanguage ?? "en",
      );
      if (effectiveLang !== voicePrefs.preferredLanguage) {
        setVoicePrefs((prev) => ({ ...prev, preferredLanguage: effectiveLang }));
        const paired = getPairedTtsVoice(effectiveLang);
        setSelectedVoice(paired.kokoroVoice);
      }

      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: "user",
        content: q,
      };
      const priorHistory = messagesRef.current.map((m) => ({
        role: m.role,
        content: m.content,
      }));
      setMessages((prev) => [...prev, userMsg]);

      chatAbortRef.current?.abort();
      const controller = new AbortController();
      chatAbortRef.current = controller;

      try {
        let localProviderPatch: Record<string, string> = {};
        try {
          const cached = window.localStorage.getItem("aetheros.customAiProviders.v1");
          if (cached) {
            const parsed = JSON.parse(cached) as {
              chat?: { enabled?: boolean; preset?: string; baseUrl?: string; model?: string };
            };
            if (parsed.chat?.enabled && parsed.chat.baseUrl && parsed.chat.model) {
              localProviderPatch = {
                provider: parsed.chat.preset || "",
                baseUrl: parsed.chat.baseUrl,
                model: parsed.chat.model,
              };
            }
          }
        } catch {
          // ignore
        }

        const resp = await fetch("/api/assistant/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            prompt: q,
            history: priorHistory,
            preferredLanguage: effectiveLang,
            languageLock: liveTalkPrefsRef.current.languageLock,
            ...localProviderPatch,
          }),
        });
        const contentType = resp.headers.get("content-type") ?? "";
        if (contentType.includes("application/json")) {
          const data = (await resp.json()) as {
            reply?: string;
            model?: string;
            fallbackUsed?: boolean;
            toolsUsed?: string[];
            planSteps?: PlanStep[];
            pendingApproval?: PendingApproval | null;
            uipiAlert?: { handoff_required: boolean; message: string } | null;
            matchedPlaybook?: { slug: string; title: string; stepCount: number } | null;
            savePrompt?: ChatMessage["savePrompt"];
            nextSuggestedActions?: string[];
            preferredLanguage?: "en" | "hi" | "gu";
            error?: string;
          };
          if (!resp.ok || !data.reply) {
            const errText = data.error || `Groq request failed (HTTP ${resp.status}).`;
            setAskError(errText);
            setMessages((prev) => [
              ...prev,
              {
                id: `err-${Date.now()}`,
                role: "assistant",
                content: `⚠️ ${errText}`,
                model: "error",
              },
            ]);
            askingRef.current = false;
            setAsking(false);
            if (continuousRef.current) {
              window.setTimeout(() => {
                if (continuousRef.current) void startVoiceRef.current();
              }, 1200);
            }
            return;
          }
          if (data.preferredLanguage) {
            setVoicePrefs((prev) => ({ ...prev, preferredLanguage: data.preferredLanguage }));
            if (data.preferredLanguage === "hi" && !selectedVoice.startsWith("h")) {
              setSelectedVoice("hf_alpha");
            } else if (data.preferredLanguage === "en" && selectedVoice.startsWith("h")) {
              setSelectedVoice("af_heart");
            }
          }
          const assistantMsg: ChatMessage = {
            id: `a-${Date.now()}`,
            role: "assistant",
            content: data.reply,
            model: data.model,
            fallbackUsed: data.fallbackUsed,
            toolsUsed: data.toolsUsed,
            planSteps: data.planSteps,
            pendingApproval: data.pendingApproval,
            uipiAlert: data.uipiAlert,
            matchedPlaybook: data.matchedPlaybook,
            savePrompt: data.savePrompt,
            nextSuggestedActions: data.nextSuggestedActions,
          };
          setMessages((prev) => [...prev, assistantMsg]);
          askingRef.current = false;
          setAsking(false);
          if (autoSpeak || continuousRef.current) {
            let bargedIn = false;
            const stopBargeIn = continuousRef.current
              ? startBargeInMonitor(() => {
                  bargedIn = true;
                  setVoiceStatus("Interrupted — listening to you...");
                  chatAbortRef.current?.abort();
                  stopAudioPlayback();
                })
              : () => {};
            try {
              await handleSpeakReply(data.reply);
            } finally {
              stopBargeIn();
            }
            if (continuousRef.current) {
              if (bargedIn) {
                setVoiceStatus("Interrupted — listening to you...");
                void startVoiceRef.current();
              } else {
                // Brief cooldown so speaker echo decays before mic re-opens
                await new Promise((r) => window.setTimeout(r, 450));
                if (continuousRef.current) {
                  setVoiceStatus("Live Talk: listening for your next question...");
                  void startVoiceRef.current();
                }
              }
            }
          }
          return;
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          askingRef.current = false;
          setAsking(false);
          return;
        }
        if (!isRealTauri()) {
          setAskError(
            err instanceof Error
              ? `Could not reach assistant server: ${err.message}`
              : "Could not reach assistant server.",
          );
          askingRef.current = false;
          setAsking(false);
          return;
        }
      }

      // Real Tauri desktop fallback: call Groq directly via Rust before local stub
      try {
        const direct = await invoke<{
          reply: string;
          model: string;
          preferred_language?: "en" | "hi" | "gu";
        }>("pc_robot_direct_chat", {
          prompt: q,
          preferredLanguage: voicePrefs.preferredLanguage ?? "en",
          history: priorHistory,
        });
        if (direct?.reply) {
          if (direct.preferred_language) {
            setVoicePrefs((prev) => ({
              ...prev,
              preferredLanguage: direct.preferred_language,
            }));
          }
          setMessages((prev) => [
            ...prev,
            {
              id: `a-${Date.now()}`,
              role: "assistant",
              content: direct.reply,
              model: direct.model,
            },
          ]);
          askingRef.current = false;
          setAsking(false);
          if (autoSpeak) {
            await handleSpeakReply(direct.reply);
          }
          if (continuousRef.current) {
            window.setTimeout(() => {
              if (continuousRef.current) void startVoiceRef.current();
            }, 450);
          }
          return;
        }
      } catch {
        // Fall back to Tauri built-in assistant
      }
      try {
        const res = await commands.assistantSendText(q);
        if (res.status !== "ok") {
          setAskError(String(res.error));
          askingRef.current = false;
          setAsking(false);
        }
      } catch (err) {
        setAskError(err instanceof Error ? err.message : String(err));
        askingRef.current = false;
        setAsking(false);
      }
    },
    [
      asking,
      autoSpeak,
      handleSpeakReply,
      messages,
      selectedVoice,
      startBargeInMonitor,
      stopAudioPlayback,
      triggerImmediateStop,
      voicePrefs.preferredLanguage,
    ],
  );

  const handleDirectAsk = async () => {
    await sendPromptText(promptInput);
  };

  const dispatchOverAndOutPrompt = useCallback(
    (strippedText: string, matchedTrigger: string | null) => {
      const now = Date.now();
      if (now - lastDispatchedAtRef.current < 1500) return;
      const clean = strippedText.trim();
      if (!clean) return;
      lastDispatchedAtRef.current = now;
      if (interimDebounceRef.current !== null) {
        window.clearTimeout(interimDebounceRef.current);
        interimDebounceRef.current = null;
      }
      committedBufferRef.current = "";
      interimTextRef.current = "";
      setInterimText("");
      setPromptInput("");
      setOverAndOutBanner("Over & Out detected — Sending...");
      setVoiceStatus(
        matchedTrigger
          ? `Over & Out ("${matchedTrigger}") detected — Sending...`
          : "Over & Out detected — Sending...",
      );
      window.setTimeout(() => setOverAndOutBanner(null), 2200);
      if (speechRecRef.current) {
        try {
          speechRecRef.current.stop();
        } catch {
          // ignore
        }
      }
      void sendPromptText(clean);
    },
    [sendPromptText],
  );

  const startBrowserSpeechFallback = () => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setMicError(
        "Voice transcription requires GROQ_API_KEY for Groq Whisper or a browser with Web Speech API support.",
      );
      setIsRecording(false);
      isRecordingRef.current = false;
      setVoiceStatus(null);
      return;
    }
    if (isSpeakingRef.current) return;
    if (speechRestartTimerRef.current !== null) {
      window.clearTimeout(speechRestartTimerRef.current);
      speechRestartTimerRef.current = null;
    }
    const lockOwner = continuousRef.current ? "live_talk" : "voice_input";
    acquireMicLock(lockOwner);
    try {
      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 5;
      rec.lang = mapLanguageLockToLocale(liveTalkPrefsRef.current.languageLock);
      speechRecRef.current = rec;
      speechSessionStartedAtRef.current = Date.now();
      speechErrorThisSessionRef.current = null;
      isRecordingRef.current = true;
      setIsRecording(true);
      setVoiceStatus(
        liveTalkPrefsRef.current.mode === "over_and_out"
          ? `Listening continuously (${rec.lang})… say "over and out" to send`
          : `Live Stream listening (${rec.lang})…`,
      );

      rec.onresult = (event) => {
        if (isSpeakingRef.current) return;
        consecutiveRapidEndsRef.current = 0;
        const results = event.results;
        if (!results || results.length === 0) return;

        let finalizedThisEvent = "";
        let latestInterim = "";
        const interimAlts: string[] = [];
        const finalAlts: string[] = [];
        const startIdx = typeof event.resultIndex === "number" ? event.resultIndex : 0;

        for (let i = startIdx; i < results.length; i++) {
          const res = results[i];
          if (!res || res.length === 0) continue;
          const primary = (res[0]?.transcript ?? "").trim();
          const altCount = Math.min(res.length, 5);
          const alts: string[] = [];
          for (let a = 0; a < altCount; a++) {
            const altText = (res[a]?.transcript ?? "").trim();
            if (altText) alts.push(altText);
          }

          // Local Stop-Word Intercept across all 3 alternatives
          if (alts.some((alt) => isLocalStopCommand(alt))) {
            continuousRef.current = false;
            setContinuousMode(false);
            committedBufferRef.current = "";
            interimTextRef.current = "";
            setInterimText("");
            triggerImmediateStop("Stopped by voice command.");
            return;
          }

          if (res.isFinal) {
            // Pick an alternative that matches a trigger cleanly if primary missed it
            let chosen = primary;
            if (liveTalkPrefsRef.current.mode === "over_and_out") {
              for (const alt of alts) {
                if (
                  matchOverAndOutTrigger(
                    alt,
                    liveTalkPrefsRef.current.triggerPhrases,
                  ).matched
                ) {
                  chosen = alt;
                  break;
                }
              }
            }
            if (chosen) {
              finalizedThisEvent = mergeStreamingTranscript(
                finalizedThisEvent,
                chosen,
              );
              finalAlts.push(...alts);
            }
          } else {
            if (primary) {
              latestInterim = mergeStreamingTranscript(latestInterim, primary);
              interimAlts.push(...alts);
            }
          }
        }

        if (finalizedThisEvent) {
          if (interimDebounceRef.current !== null) {
            window.clearTimeout(interimDebounceRef.current);
            interimDebounceRef.current = null;
          }
          const hasTriggerInFinal =
            liveTalkPrefsRef.current.mode === "over_and_out" &&
            (matchOverAndOutTrigger(
              finalizedThisEvent,
              liveTalkPrefsRef.current.triggerPhrases,
            ).matched ||
              finalAlts.some(
                (alt) =>
                  matchOverAndOutTrigger(
                    alt,
                    liveTalkPrefsRef.current.triggerPhrases,
                  ).matched,
              ));

          if (!hasTriggerInFinal && isHallucinatedOrSilentTranscript(finalizedThisEvent)) {
            return;
          }

          const merged = mergeStreamingTranscript(
            committedBufferRef.current,
            finalizedThisEvent,
          );
          committedBufferRef.current = merged;
          interimTextRef.current = "";
          setInterimText("");
          setPromptInput(merged);

          if (liveTalkPrefsRef.current.mode === "over_and_out") {
            let matchRes = matchOverAndOutTrigger(
              merged,
              liveTalkPrefsRef.current.triggerPhrases,
            );
            if (!matchRes.matched) {
              for (const alt of finalAlts) {
                const candidate = mergeStreamingTranscript(
                  committedBufferRef.current.slice(
                    0,
                    Math.max(0, committedBufferRef.current.length - finalizedThisEvent.length),
                  ),
                  alt,
                );
                const altMatch = matchOverAndOutTrigger(
                  candidate,
                  liveTalkPrefsRef.current.triggerPhrases,
                );
                if (altMatch.matched) {
                  matchRes = altMatch;
                  break;
                }
              }
            }
            if (matchRes.matched) {
              dispatchOverAndOutPrompt(
                matchRes.strippedText,
                matchRes.matchedTrigger,
              );
              return;
            }
            setVoiceStatus(
              `Listening continuously (${rec.lang})… say "over and out" to send`,
            );
          } else if (continuousRef.current) {
            committedBufferRef.current = "";
            setPromptInput("");
            setVoiceStatus(`Heard: "${merged}" — sending...`);
            void sendPromptText(merged);
          }
        }

        if (latestInterim) {
          interimTextRef.current = latestInterim;
          setInterimText(latestInterim);
          const liveCombined = mergeStreamingTranscript(
            committedBufferRef.current,
            latestInterim,
          );
          setPromptInput(liveCombined);

          if (liveTalkPrefsRef.current.mode === "over_and_out") {
            if (interimDebounceRef.current !== null) {
              window.clearTimeout(interimDebounceRef.current);
            }
            const baseSnapshot = committedBufferRef.current;
            const altsSnapshot = [...interimAlts];
            interimDebounceRef.current = window.setTimeout(() => {
              if (!isRecordingRef.current || isSpeakingRef.current) return;
              const currentLive = mergeStreamingTranscript(
                baseSnapshot,
                interimTextRef.current,
              );
              let triggerRes = matchOverAndOutTrigger(
                currentLive,
                liveTalkPrefsRef.current.triggerPhrases,
              );
              if (!triggerRes.matched) {
                for (const alt of altsSnapshot) {
                  const candidate = mergeStreamingTranscript(baseSnapshot, alt);
                  const altRes = matchOverAndOutTrigger(
                    candidate,
                    liveTalkPrefsRef.current.triggerPhrases,
                  );
                  if (altRes.matched) {
                    triggerRes = altRes;
                    break;
                  }
                }
              }
              if (triggerRes.matched) {
                dispatchOverAndOutPrompt(
                  triggerRes.strippedText,
                  triggerRes.matchedTrigger,
                );
              }
            }, 100);
          }
        }
      };

      rec.onerror = (event) => {
        speechErrorThisSessionRef.current = event.error;
        if (event.error === "no-speech") {
          // Normal silence pause; onend restarts smoothly without error
          return;
        }
        if (event.error === "aborted" || event.error === "audio-capture") {
          // Handled by rapid-end circuit breaker in onend
          return;
        }
        if (event.error === "not-allowed") {
          setMicError(
            "Microphone permission denied. Allow mic access in browser settings.",
          );
          continuousRef.current = false;
          setContinuousMode(false);
          isRecordingRef.current = false;
          setIsRecording(false);
          forceReleaseMicLock();
          return;
        }
        setMicError(`Browser speech error: ${event.error}`);
      };

      rec.onend = () => {
        speechRecRef.current = null;
        const elapsedMs = Date.now() - speechSessionStartedAtRef.current;
        const errKind = speechErrorThisSessionRef.current;

        if (continuousRef.current) {
          if (isSpeakingRef.current || askingRef.current) {
            isRecordingRef.current = false;
            setIsRecording(false);
            return;
          }
          const isRapidOrError =
            elapsedMs < 400 ||
            errKind === "aborted" ||
            errKind === "audio-capture" ||
            errKind === "network";

          if (isRapidOrError) {
            consecutiveRapidEndsRef.current += 1;
            if (consecutiveRapidEndsRef.current >= 3) {
              continuousRef.current = false;
              setContinuousMode(false);
              isRecordingRef.current = false;
              setIsRecording(false);
              releaseMicLock("live_talk");
              setMicError(
                "Speech recognition paused after repeated browser mic aborts. Check mic permission or switch Engine to Whisper / Groq STT.",
              );
              setVoiceStatus("Live Talk paused (mic circuit breaker).");
              return;
            }
            const backoffMs =
              [500, 1000, 2000][consecutiveRapidEndsRef.current - 1] ?? 2000;
            // Keep UI steadily in Live Talk active mode (no 500ms flicker)
            speechRestartTimerRef.current = window.setTimeout(() => {
              speechRestartTimerRef.current = null;
              if (
                continuousRef.current &&
                !isSpeakingRef.current &&
                !askingRef.current
              ) {
                startBrowserSpeechFallback();
              }
            }, backoffMs);
            return;
          }

          consecutiveRapidEndsRef.current = 0;
          // Keep UI steadily in Live Talk active mode across normal silence restarts
          speechRestartTimerRef.current = window.setTimeout(() => {
            speechRestartTimerRef.current = null;
            if (
              continuousRef.current &&
              !isSpeakingRef.current &&
              !askingRef.current
            ) {
              startBrowserSpeechFallback();
            }
          }, 120);
          return;
        }

        isRecordingRef.current = false;
        setIsRecording(false);
        releaseMicLock("voice_input");
      };

      rec.start();
    } catch (err) {
      setMicError(describeMicError(err));
      isRecordingRef.current = false;
      setIsRecording(false);
      setVoiceStatus(null);
    }
  };

  const handleToggleVoiceInput = async (allowDuringLiveTalk = false) => {
    setMicError(null);

    if (!allowDuringLiveTalk && continuousRef.current) {
      // Never allow single-shot Voice Input to collide with active Live Talk
      return;
    }

    if (isRecordingRef.current || mediaRecorderRef.current?.state === "recording") {
      if (speechRestartTimerRef.current !== null) {
        window.clearTimeout(speechRestartTimerRef.current);
        speechRestartTimerRef.current = null;
      }
      if (speechRecRef.current) {
        speechRecRef.current.stop();
        return;
      }
      if (
        mediaRecorderRef.current &&
        mediaRecorderRef.current.state !== "inactive"
      ) {
        mediaRecorderRef.current.stop();
      }
      return;
    }

    // Check browser mic capability
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      if (isRealTauri()) {
        try {
          await commands.assistantToggleVoice();
          setVoiceStatus("Toggled desktop voice capture.");
          return;
        } catch (err) {
          setMicError(describeMicError(err));
          return;
        }
      }
      startBrowserSpeechFallback();
      return;
    }

    // Prefer Live Stream / Hybrid (Chrome/Edge SpeechRecognition) when selected & supported;
    // otherwise use Groq Whisper / MediaRecorder rolling chunked STT
    if (
      (liveTalkPrefsRef.current.voiceEngine === "live_stream" ||
        liveTalkPrefsRef.current.voiceEngine === "hybrid") &&
      getSpeechRecognitionCtor()
    ) {
      committedBufferRef.current = promptInputRef.current.trim();
      startBrowserSpeechFallback();
      return;
    }

    if (configStatus && !configStatus.groqConfigured && getSpeechRecognitionCtor()) {
      committedBufferRef.current = promptInputRef.current.trim();
      startBrowserSpeechFallback();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      mediaStreamRef.current = stream;
      const mimeType = pickSupportedAudioMime();
      const recorder = new MediaRecorder(stream, { mimeType });
      mediaRecorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onerror = () => {
        setMicError("Audio recording failed. Please try again.");
        isRecordingRef.current = false;
        setIsRecording(false);
        setVoiceStatus(null);
        stopMicResources();
      };

      let vadHeardSpeech = false;
      let timedOutSilent = false;
      recorder.onstop = () => {
        const vadWasRunning = vadCtxRef.current?.state === "running";
        const blob = new Blob(chunksRef.current, { type: mimeType });
        chunksRef.current = [];
        stopMicResources();
        isRecordingRef.current = false;
        setIsRecording(false);

        if (continuousRef.current && timedOutSilent && !vadHeardSpeech && vadWasRunning) {
          setVoiceStatus("Live Talk: still listening... speak whenever ready.");
          window.setTimeout(() => {
            if (continuousRef.current) void startVoiceRef.current();
          }, 200);
          return;
        }
        silentRoundsRef.current = 0;

        if (blob.size < 50) {
          if (continuousRef.current) {
            setVoiceStatus("Live Talk: still listening...");
            window.setTimeout(() => {
              if (continuousRef.current) void startVoiceRef.current();
            }, 200);
          } else {
            setVoiceStatus("Recording was too short. Hold and speak clearly.");
          }
          return;
        }

        isTranscribingRef.current = true;
        setIsTranscribing(true);
        setVoiceStatus(
          `Transcribing via Groq Whisper (${configStatus?.whisperModel ?? "whisper-large-v3-turbo"})...`,
        );

        const sttLang =
          selectedVoice.startsWith("hf_") || selectedVoice.startsWith("hm_")
            ? "hi"
            : "en";
        fetch(
          `/api/assistant/transcribe?mime=${encodeURIComponent(mimeType.split(";")[0] ?? "audio/webm")}&language=${sttLang}`,
          {
            method: "POST",
            headers: {
              "Content-Type": mimeType.split(";")[0] || "audio/webm",
            },
            body: blob,
          },
        )
          .then(async (resp) => {
            const data = (await resp.json()) as {
              text?: string;
              error?: string;
              model?: string;
              code?: string;
            };
            if (!resp.ok) {
              if (data.code === "missing_api_key") {
                setMicError(
                  "GROQ_API_KEY is not set for Whisper transcription. Add GROQ_API_KEY in secrets or use browser speech recognition.",
                );
              } else {
                setMicError(
                  data.error || `Transcription failed (HTTP ${resp.status}).`,
                );
              }
              setVoiceStatus(null);
              if (continuousRef.current && data.code !== "missing_api_key") {
                window.setTimeout(() => {
                  if (continuousRef.current) void startVoiceRef.current();
                }, 1200);
              }
              return;
            }
            const text = (data.text ?? "").trim();
            isTranscribingRef.current = false;
            setIsTranscribing(false);
            if (isLocalStopCommand(text)) {
              continuousRef.current = false;
              setContinuousMode(false);
              triggerImmediateStop("Stopped by voice command.");
              return;
            }
            const rejected = isHallucinatedOrSilentTranscript(
              text,
              vadWasRunning ? peakRmsRef.current : undefined,
            );
            if (!rejected) {
              silentRoundsRef.current = 0;
              if (continuousRef.current) {
                if (liveTalkPrefsRef.current.mode === "over_and_out") {
                  const res = processOverAndOutChunk(
                    promptInputRef.current,
                    text,
                    liveTalkPrefsRef.current.triggerPhrases,
                  );
                  if (res.shouldDispatch) {
                    setPromptInput("");
                    setVoiceStatus(`Trigger "${res.matchedTrigger}" heard — sending...`);
                    void sendPromptText(res.dispatchedText);
                  } else {
                    setPromptInput(res.nextBuffer);
                    setVoiceStatus("Buffer updated — say 'over and out' to send.");
                    window.setTimeout(() => {
                      if (continuousRef.current) void startVoiceRef.current();
                    }, 150);
                  }
                } else {
                  setVoiceStatus(`Heard: "${text}" — sending...`);
                  void sendPromptText(text);
                }
              } else if (liveTalkPrefsRef.current.mode === "push_to_talk") {
                setVoiceStatus(`Heard: "${text}" — sending...`);
                void sendPromptText(text);
              } else {
                setPromptInput((prev) => (prev ? `${prev} ${text}` : text));
                setVoiceStatus(`Transcribed with ${data.model ?? "Whisper"}.`);
              }
            } else {
              if (continuousRef.current) {
                setVoiceStatus("Live Talk: still listening... speak whenever ready.");
                window.setTimeout(() => {
                  if (continuousRef.current) void startVoiceRef.current();
                }, 200);
              } else {
                setVoiceStatus("No speech detected in recording.");
              }
            }
          })
          .catch(async (err) => {
            if (isRealTauri()) {
              try {
                const buf = await blob.arrayBuffer();
                const bytes = new Uint8Array(buf);
                let bin = "";
                for (let i = 0; i < bytes.length; i += 0x8000) {
                  bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
                }
                const direct = await invoke<{ text: string; model: string }>(
                  "pc_robot_direct_transcribe",
                  {
                    audioBase64: btoa(bin),
                    mime: mimeType.split(";")[0] || "audio/webm",
                    language: sttLang,
                  },
                );
                const text = (direct.text ?? "").trim();
                if (text) {
                  if (continuousRef.current) {
                    setVoiceStatus(`Heard: "${text}" — sending...`);
                    void sendPromptText(text);
                  } else {
                    setPromptInput((prev) => (prev ? `${prev} ${text}` : text));
                    setVoiceStatus(`Transcribed with ${direct.model}.`);
                  }
                  return;
                }
              } catch (directErr) {
                setMicError(
                  directErr instanceof Error
                    ? `Transcription error: ${directErr.message}`
                    : String(directErr),
                );
                setVoiceStatus(null);
                return;
              }
            }
            setMicError(
              err instanceof Error
                ? `Transcription error: ${err.message}`
                : "Transcription request failed.",
            );
            setVoiceStatus(null);
          })
          .finally(() => {
            isTranscribingRef.current = false;
            setIsTranscribing(false);
          });
      };

      recorder.start(250);
      peakRmsRef.current = 0;
      isRecordingRef.current = true;
      setIsRecording(true);
      setVoiceStatus(
        continuousRef.current
          ? liveTalkPrefsRef.current.mode === "over_and_out"
            ? "Over & Out listening... speak freely across pauses; say 'over and out' to send."
            : "Long Pause Smart VAD listening..."
          : liveTalkPrefsRef.current.mode === "push_to_talk"
            ? "Push to Talk recording... release Spacebar or click Stop to send."
            : "Recording... click Stop when finished speaking.",
      );

      // Silence VAD auto-stop for hands-free Live Talk mode (disabled in Push-to-Talk)
      if (
        continuousRef.current &&
        liveTalkPrefsRef.current.mode !== "push_to_talk" &&
        typeof AudioContext !== "undefined"
      ) {
        try {
          const ctx = new AudioContext();
          vadCtxRef.current = ctx;
          if (ctx.state === "suspended") {
            void ctx.resume().catch(() => {});
          }
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 1024;
          src.connect(analyser);
          const buf = new Uint8Array(analyser.fftSize);
          let speechFrames = 0;
          let silenceMs = 0;
          let totalMs = 0;
          let noiseSum = 0;
          let noiseSamples = 0;
          let noiseFloor = 0.005;
          const activeTimeoutMs =
            liveTalkPrefsRef.current.mode === "over_and_out"
              ? 850
              : liveTalkPrefsRef.current.silenceTimeoutMs;
          vadTimerRef.current = window.setInterval(() => {
            if (!mediaRecorderRef.current || mediaRecorderRef.current.state !== "recording") return;
            analyser.getByteTimeDomainData(buf);
            let sum = 0;
            for (let i = 0; i < buf.length; i++) {
              const v = (buf[i] - 128) / 128;
              sum += v * v;
            }
            const rms = Math.sqrt(sum / buf.length);
            if (rms > peakRmsRef.current) peakRmsRef.current = rms;
            totalMs += 100;
            if (totalMs <= 400) {
              noiseSum += rms;
              noiseSamples += 1;
              noiseFloor = noiseSum / noiseSamples;
            }
            const speechThreshold = Math.min(0.06, Math.max(0.01, noiseFloor * 2.2));
            if (rms > speechThreshold) {
              speechFrames += 1;
              if (speechFrames >= 3) {
                vadHeardSpeech = true;
              }
              silenceMs = 0;
              if (totalMs >= 5000) {
                if (vadTimerRef.current !== null) {
                  window.clearInterval(vadTimerRef.current);
                  vadTimerRef.current = null;
                }
                mediaRecorderRef.current.stop();
              }
            } else if (vadHeardSpeech) {
              silenceMs += 100;
              if (silenceMs >= activeTimeoutMs || totalMs >= 20000) {
                if (vadTimerRef.current !== null) {
                  window.clearInterval(vadTimerRef.current);
                  vadTimerRef.current = null;
                }
                mediaRecorderRef.current.stop();
              }
            } else {
              speechFrames = 0;
              if (totalMs >= 10000) {
                timedOutSilent = true;
                if (vadTimerRef.current !== null) {
                  window.clearInterval(vadTimerRef.current);
                  vadTimerRef.current = null;
                }
                mediaRecorderRef.current.stop();
              }
            }
          }, 100);
        } catch {
          // VAD unavailable; user can still click Stop manually
        }
      }
    } catch (err) {
      setMicError(describeMicError(err));
      setIsRecording(false);
      setVoiceStatus(null);
      stopMicResources();
    }
  };

  startVoiceRef.current = async () => {
    if (!isRecordingRef.current && !isTranscribingRef.current && !askingRef.current) {
      await handleToggleVoiceInput(true);
    }
  };

  const toggleContinuousTalk = useCallback(() => {
    const next = !continuousRef.current;
    continuousRef.current = next;
    silentRoundsRef.current = 0;
    consecutiveRapidEndsRef.current = 0;
    if (speechRestartTimerRef.current !== null) {
      window.clearTimeout(speechRestartTimerRef.current);
      speechRestartTimerRef.current = null;
    }
    setContinuousMode(next);
    if (next) {
      acquireMicLock("live_talk");
      setMicError(null);
      setAutoSpeak(true);
      setVoiceStatus("Live Talk started — speak naturally, AI will auto-reply and keep listening.");
      if (!isRecordingRef.current && !isTranscribingRef.current && !askingRef.current) {
        // Brief 60ms yield so Wake Word's SpeechRecognition closes cleanly before Live Talk starts
        speechRestartTimerRef.current = window.setTimeout(() => {
          speechRestartTimerRef.current = null;
          if (continuousRef.current && !isRecordingRef.current && !isTranscribingRef.current) {
            void handleToggleVoiceInput(true);
          }
        }, 60);
      }
    } else {
      stopAudioPlayback();
      if (speechRecRef.current) {
        try {
          speechRecRef.current.stop();
        } catch {
          // ignore
        }
        speechRecRef.current = null;
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.stop();
      }
      isRecordingRef.current = false;
      setIsRecording(false);
      releaseMicLock("live_talk");
      setVoiceStatus("Live Talk ended.");
    }
  }, [stopAudioPlayback]);

  // Broadcast recording/live-talk busy state so GlobalWakeWordListener pauses cleanly
  useEffect(() => {
    if (continuousMode || isRecording || isTranscribing || asking) {
      acquireMicLock(continuousMode ? "live_talk" : "voice_input");
    } else {
      releaseMicLock("live_talk");
      releaseMicLock("voice_input");
    }
  }, [asking, continuousMode, isRecording, isTranscribing]);

  // Sync Live Talk 2.0 prefs across TelemetryStrip & AssistantPage
  useEffect(() => {
    const onPrefs = (ev: Event) => {
      const detail = (ev as CustomEvent<LiveTalkPrefs>).detail;
      if (detail) setLiveTalkPrefs(detail);
    };
    const onWakeStatus = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{
          status?: "listening_web_speech" | "listening_groq_vad" | "needs_gesture" | "paused" | "error" | "off";
          lastHeard?: string;
          level?: number;
          errorMsg?: string;
        }>
      ).detail;
      if (detail?.status) {
        setWakeLiveStatus(detail.status);
        if (detail.status !== "error" && detail.status !== "needs_gesture") {
          setWakeErrorMsg(null);
        }
      }
      if (typeof detail?.level === "number") {
        setWakeMicLevel(detail.level);
      }
      if (detail?.errorMsg) {
        setWakeErrorMsg(detail.errorMsg);
      }
      if (detail?.lastHeard) {
        setWakeLastHeard(detail.lastHeard);
        if (wakeLastHeardTimerRef.current !== null) {
          window.clearTimeout(wakeLastHeardTimerRef.current);
        }
        wakeLastHeardTimerRef.current = window.setTimeout(() => {
          setWakeLastHeard(null);
          wakeLastHeardTimerRef.current = null;
        }, 5000);
      }
    };
    window.addEventListener("aether:live-talk-prefs", onPrefs);
    window.addEventListener("aether:wake-status", onWakeStatus);
    return () => {
      window.removeEventListener("aether:live-talk-prefs", onPrefs);
      window.removeEventListener("aether:wake-status", onWakeStatus);
    };
  }, []);

  // Spacebar Push-to-Talk when not typing in an input/textarea
  useEffect(() => {
    if (liveTalkPrefs.mode !== "push_to_talk") return;
    let spaceHeld = false;
    const isTypingTarget = (el: EventTarget | null) => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName.toLowerCase();
      return tag === "input" || tag === "textarea" || tag === "select" || el.isContentEditable;
    };
    const onDown = (e: KeyboardEvent) => {
      if (e.code === "Space" && !e.repeat && !isTypingTarget(e.target)) {
        e.preventDefault();
        if (!spaceHeld && !isRecordingRef.current && !isTranscribingRef.current) {
          spaceHeld = true;
          void handleToggleVoiceInput();
        }
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.code === "Space" && spaceHeld) {
        e.preventDefault();
        spaceHeld = false;
        if (isRecordingRef.current) {
          void handleToggleVoiceInput();
        }
      }
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
    };
  }, [liveTalkPrefs.mode]);

  // In-browser shortcuts: Ctrl+Alt+C toggles Live Talk; Ctrl+Alt toggles Voice Input.
  // Also auto-start Live Talk when minimized or triggered by GlobalWakeWordListener.
  useEffect(() => {
    const onAutoLiveTalk = (ev: Event) => {
      const cmd = (ev as CustomEvent<{ command?: string }>).detail?.command?.trim() ?? "";
      if (cmd.length > 0) {
        const triggerCheck = matchOverAndOutTrigger(
          cmd,
          liveTalkPrefsRef.current.triggerPhrases,
        );
        if (triggerCheck.matched) {
          setAutoSpeak(true);
          setVoiceStatus(`Wake word + trigger ("${triggerCheck.matchedTrigger}") — sending...`);
          void sendPromptText(triggerCheck.strippedText);
          return;
        }
        committedBufferRef.current = cmd;
        setPromptInput(cmd);
        setVoiceStatus(`Wake word heard — continuing Live Talk: "${cmd}"`);
      }
      if (!continuousRef.current) {
        toggleContinuousTalk();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.altKey && (e.key === "c" || e.key === "C")) {
        e.preventDefault();
        toggleContinuousTalk();
      } else if (
        e.ctrlKey &&
        e.altKey &&
        !e.shiftKey &&
        !e.metaKey &&
        (e.key === "Alt" || e.key === "Control") &&
        !e.repeat
      ) {
        void handleToggleVoiceInput();
      }
    };
    window.addEventListener("aetheros:start-live-talk", onAutoLiveTalk);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("aetheros:start-live-talk", onAutoLiveTalk);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [sendPromptText, toggleContinuousTalk]);

  const setEnabled = async (value: boolean) => {
    setSwitching(true);
    await run(commands.setAssistantEnabled(value));
    setSwitching(false);
  };

  return (
    <Page>
      <PageHeader
        title={t("nav.assistant")}
        description={t("assistantPage.description")}
        actions={
          <div className="inline-flex items-center gap-2.5 text-sm font-medium text-ink">
            <span aria-hidden="true">
              {enabled ? t("common.on") : t("common.off")}
            </span>
            <Switch
              checked={enabled}
              onChange={(value) => void setEnabled(value)}
              disabled={switching}
              label={t("settings.assistant.enable.label")}
            />
          </div>
        }
      />

      {!enabled ? (
        <p className="rounded-2xl border border-hairline bg-surface-muted px-5 py-4 text-sm text-body">
          {t("assistantPage.offNotice")}
        </p>
      ) : (
        <>
          <Hero
            art="assistant"
            title={<HeroTitle i18nKey="assistantPage.hero.title" />}
            subtitle={t("assistantPage.hero.subtitle")}
            actions={
              <div className="flex flex-wrap gap-x-9 gap-y-5">
                <HeroShortcut
                  label={t("assistantPage.hero.ask")}
                  hint={
                    holdToTalk
                      ? t("assistantPage.hero.askHoldShort")
                      : t("assistantPage.hero.askTapShort")
                  }
                >
                  <ShortcutInput
                    shortcutId="assistant"
                    bare
                    finish="hero"
                    size="lg"
                  />
                </HeroShortcut>
                <HeroShortcut
                  label={t("assistantPage.hero.callLabel")}
                  hint={t("assistantPage.hero.callShort")}
                >
                  <ShortcutInput
                    shortcutId="assistant_call"
                    bare
                    finish="hero"
                    size="lg"
                  />
                </HeroShortcut>
              </div>
            }
          />

          <SettingsGroup
            className="mt-6"
            title="Ask & Voice Studio"
            description={
              configStatus
                ? configStatus.groqConfigured
                  ? `Groq online (${configStatus.groqPrimaryModel} -> ${configStatus.groqFallbackModel}) · Whisper: ${configStatus.whisperModel}`
                  : "GROQ_API_KEY not configured yet — add it in secrets for live Groq replies & Whisper transcription. Browser voice fallback remains ready."
                : "Type a prompt or use voice input. Replies use Groq online and Kokoro or browser voice output."
            }
          >
            {quickModels.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline bg-surface-muted/40 px-4 py-2 text-xs">
                <span className="font-medium text-muted">Active Brain / Model:</span>
                <select
                  data-testid="command-center-model-switcher"
                  value={activeQuickModelId}
                  onChange={async (e) => {
                    const nextId = e.target.value;
                    setActiveQuickModelId(nextId);
                    if (!nextId) {
                      await fetch("/api/ollama/auto-configure", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ switchBackToCloud: true }),
                      });
                      setVoiceStatus("Switched to Cloud Default (Groq / Active).");
                    } else {
                      await fetch("/api/providers/custom/activate", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ category: "assistant", profileId: nextId }),
                      });
                      const picked = quickModels.find((m) => m.id === nextId);
                      setVoiceStatus(`Switched Assistant model to ${picked?.label ?? nextId}.`);
                    }
                  }}
                  className="rounded-lg border border-hairline bg-canvas px-2.5 py-1 text-xs font-medium text-ink"
                >
                  <option value="">Cloud Default (Groq / Configured)</option>
                  {quickModels.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="space-y-3 p-4">
              {/* Conversation thread */}
              {messages.length > 0 && (
                <div className="max-h-72 space-y-2.5 overflow-y-auto rounded-xl border border-hairline bg-canvas p-3 select-text">
                  {messages.length > visibleMsgLimit && (
                    <button
                      type="button"
                      onClick={() => setVisibleMsgLimit((n) => n + 50)}
                      className="w-full cursor-pointer rounded-lg border border-hairline bg-surface py-1.5 text-xs font-medium text-accent hover:border-accent/50"
                    >
                      Load Older Messages ({messages.length - visibleMsgLimit} hidden)
                    </button>
                  )}
                  {messages.slice(-visibleMsgLimit).map((msg) => (
                    <div
                      key={msg.id}
                      data-testid={
                        msg.role === "assistant"
                          ? "assistant-direct-reply"
                          : "assistant-direct-user"
                      }
                      className={`rounded-xl px-3.5 py-2.5 text-sm whitespace-pre-wrap select-text ${
                        msg.role === "user"
                          ? "ms-auto max-w-[85%] bg-accent/12 text-ink"
                          : "me-auto max-w-[90%] border border-hairline bg-surface-muted text-ink"
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-between gap-2 text-[11px] font-medium text-muted">
                        <span>
                          {msg.role === "user" ? "You" : "Assistant"}
                          {msg.model ? ` · ${msg.model}` : ""}
                          {msg.fallbackUsed ? " (fallback)" : ""}
                        </span>
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard?.writeText(msg.content);
                              setVoiceStatus("Copied message to clipboard.");
                            }}
                            className="inline-flex items-center gap-1 text-xs text-muted hover:text-ink cursor-pointer"
                            title="Copy text"
                          >
                            <Copy size={12} />
                            <span>Copy</span>
                          </button>
                          {msg.role === "assistant" && (
                            <button
                              type="button"
                              onClick={() => void handleSpeakReply(msg.content)}
                              className="inline-flex items-center gap-1 text-xs text-muted hover:text-ink cursor-pointer"
                              title="Speak this reply"
                            >
                              <Volume2 size={13} />
                              <span>Speak</span>
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="select-text cursor-text">{msg.content}</div>
                      {msg.matchedPlaybook && (
                        <div className="mt-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-300">
                          <strong>Matched Saved Playbook:</strong>{" "}
                          <code>{msg.matchedPlaybook.slug}.playbook.json</code> ({msg.matchedPlaybook.stepCount} steps)
                        </div>
                      )}
                      {msg.savePrompt && (
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent/35 bg-accent/10 px-3 py-2 text-xs">
                          <span className="text-ink">
                            <strong>Task complete</strong> — Save{" "}
                            <em>{msg.savePrompt.title}</em> as a separate reusable Playbook file?
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                const r = await fetch("/api/playbooks", {
                                  method: "POST",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify(msg.savePrompt),
                                });
                                setVoiceStatus(
                                  r.ok
                                    ? `Saved standalone Playbook file for "${msg.savePrompt?.title}"`
                                    : "Failed to save playbook",
                                );
                              }}
                              className="cursor-pointer rounded-md bg-accent px-2.5 py-1 text-[11px] font-semibold text-on-primary"
                            >
                              Save Separate Task File
                            </button>
                            <button
                              type="button"
                              onClick={() => setVoiceStatus("Skipped saving playbook.")}
                              className="cursor-pointer rounded-md border border-hairline bg-surface px-2.5 py-1 text-[11px] text-muted"
                            >
                              Don&apos;t Save
                            </button>
                          </div>
                        </div>
                      )}
                      {msg.nextSuggestedActions && msg.nextSuggestedActions.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {msg.nextSuggestedActions.map((act, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => void sendPromptText(act)}
                              className="cursor-pointer rounded-full border border-hairline bg-canvas px-2.5 py-1 text-[11px] text-muted transition hover:border-accent/40 hover:text-ink"
                            >
                              → {act}
                            </button>
                          ))}
                        </div>
                      )}
                      {msg.mediaOutputs && msg.mediaOutputs.length > 0 && (
                        <div className="mt-2 space-y-2">
                          {msg.mediaOutputs.map((mo, mIdx) => (
                            <div key={mIdx} className="rounded-xl border border-hairline bg-canvas p-2.5 text-xs">
                              {mo.providerLabel && (
                                <div className="mb-1 text-[10px] font-semibold text-accent">
                                  Via: {mo.providerLabel}
                                </div>
                              )}
                              {mo.kind === "image" && mo.url && (
                                <div className="space-y-1.5">
                                  <img loading="lazy" src={mo.url} alt={mo.filename || "Generated"} className="max-h-64 rounded-lg border border-hairline" />
                                  <a href={mo.url} download={mo.filename || "image.png"} target="_blank" rel="noreferrer" className="inline-block rounded-md border border-hairline bg-surface px-2 py-0.5 text-[11px] text-accent hover:underline">
                                    Download Image
                                  </a>
                                </div>
                              )}
                              {mo.kind === "audio" && mo.url && (
                                <div className="space-y-1.5">
                                  <audio controls preload="none" src={mo.url} className="w-full" />
                                  <a href={mo.url} download={mo.filename || "audio.mp3"} target="_blank" rel="noreferrer" className="inline-block rounded-md border border-hairline bg-surface px-2 py-0.5 text-[11px] text-accent hover:underline">
                                    Download Audio
                                  </a>
                                </div>
                              )}
                              {mo.kind === "video" && mo.url && (
                                <div className="space-y-1.5">
                                  <video controls preload="none" src={mo.url} className="max-h-64 w-full rounded-lg border border-hairline" />
                                  <a href={mo.url} download={mo.filename || "video.mp4"} target="_blank" rel="noreferrer" className="inline-block rounded-md border border-hairline bg-surface px-2 py-0.5 text-[11px] text-accent hover:underline">
                                    Download Video
                                  </a>
                                </div>
                              )}
                              {(mo.kind === "json" || mo.kind === "file") && (
                                <details className="text-[11px]">
                                  <summary className="cursor-pointer font-medium text-ink">
                                    {mo.filename || "Output Payload"}
                                  </summary>
                                  <pre className="mt-1 max-h-40 overflow-auto rounded bg-black/40 p-2 font-mono text-[10px] text-slate-200">
                                    {mo.text}
                                  </pre>
                                </details>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                      {msg.uipiAlert?.handoff_required && (
                        <div className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/12 px-2.5 py-1.5 text-xs text-amber-300">
                          <strong>UAC / Elevated Window Handoff:</strong> {msg.uipiAlert.message}
                        </div>
                      )}
                      {msg.pendingApproval && (
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-2 text-xs">
                          <span className="text-ink">
                            <strong>Tier {msg.pendingApproval.tier} Approval:</strong>{" "}
                            {msg.pendingApproval.summary}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                await fetch("/api/agent/approve", {
                                  method: "POST",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({ id: msg.pendingApproval?.id, approved: true }),
                                });
                                setVoiceStatus(`Approved ${msg.pendingApproval?.toolName}`);
                              }}
                              className="cursor-pointer rounded-md bg-accent px-2.5 py-1 text-[11px] font-semibold text-on-primary"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await fetch("/api/agent/approve", {
                                  method: "POST",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({ id: msg.pendingApproval?.id, approved: false }),
                                });
                                setVoiceStatus("Action rejected.");
                              }}
                              className="cursor-pointer rounded-md border border-hairline bg-surface px-2.5 py-1 text-[11px] text-muted"
                            >
                              Reject
                            </button>
                          </div>
                        </div>
                      )}
                      {msg.planSteps && msg.planSteps.length > 0 && (
                        <details className="mt-2 rounded-lg border border-hairline bg-canvas/60 px-2.5 py-1.5 text-[11px]">
                          <summary className="cursor-pointer font-medium text-muted hover:text-ink">
                            Plan → Execute → Verify ({msg.planSteps.length} steps)
                          </summary>
                          <div className="mt-1.5 space-y-1">
                            {msg.planSteps.map((ps) => (
                              <div key={ps.step} className="flex items-center justify-between gap-2 text-muted">
                                <span className="truncate text-ink">
                                  {ps.step}. {ps.title}
                                </span>
                                <span className="rounded bg-surface px-1.5 py-0.5 text-[10px] uppercase">
                                  {ps.status}
                                </span>
                              </div>
                            ))}
                          </div>
                        </details>
                      )}
                      {msg.toolsUsed && msg.toolsUsed.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
                          <span>Tools used: {Array.from(new Set(msg.toolsUsed)).join(", ")}</span>
                          {msg.toolsUsed.includes("write_or_edit_file") && (
                            <button
                              type="button"
                              onClick={async () => {
                                const r = await fetch("/api/agent/undo", {
                                  method: "POST",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({}),
                                });
                                setVoiceStatus(r.ok ? "Time Machine Undo restored previous file." : "Nothing to undo.");
                              }}
                              className="cursor-pointer rounded border border-hairline px-2 py-0.5 text-[10px] font-medium text-accent hover:underline"
                            >
                              Undo Edit
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                  {asking && (
                    <div className="me-auto rounded-xl border border-hairline bg-surface-muted px-3.5 py-2 text-xs text-muted">
                      Thinking via Groq...
                    </div>
                  )}
                  <div ref={messagesEndRef} />
                </div>
              )}

              {/* Live Talk 2.0 Mode Selector + Language Lock */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-hairline bg-surface-muted/60 px-3 py-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-muted me-1">
                    Mode
                  </span>
                  {(
                    [
                      { id: "over_and_out", label: "Over & Out" },
                      { id: "smart_vad", label: "Long Pause (VAD)" },
                      { id: "push_to_talk", label: "Push to Talk" },
                    ] as Array<{ id: LiveTalkMode; label: string }>
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        const next = saveLiveTalkPrefs({ mode: m.id });
                        setLiveTalkPrefs(next);
                      }}
                      className={`cursor-pointer rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                        liveTalkPrefs.mode === m.id
                          ? "bg-accent text-on-primary shadow-sm"
                          : "bg-surface text-muted hover:text-ink"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-muted me-1">
                    Engine
                  </span>
                  {(
                    [
                      {
                        id: "hybrid",
                        label: "Hybrid (Groq + Live)",
                      },
                      {
                        id: "live_stream",
                        label: getSpeechRecognitionCtor()
                          ? "Live Stream (Smooth)"
                          : "Live Stream (N/A)",
                      },
                      { id: "whisper_chunked", label: "Whisper / Groq STT" },
                    ] as Array<{ id: VoiceRecognitionEngine; label: string }>
                  ).map((eng) => (
                    <button
                      key={eng.id}
                      type="button"
                      onClick={() => {
                        const next = saveLiveTalkPrefs({ voiceEngine: eng.id });
                        setLiveTalkPrefs(next);
                      }}
                      className={`cursor-pointer rounded-lg px-2 py-1 text-xs font-medium transition ${
                        liveTalkPrefs.voiceEngine === eng.id
                          ? "border border-accent/50 bg-accent/15 text-accent"
                          : "bg-surface text-muted hover:text-ink"
                      }`}
                    >
                      {eng.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-muted me-1">
                    Language
                  </span>
                  {(
                    [
                      { id: "auto", label: "Auto" },
                      { id: "en", label: "English" },
                      { id: "hi", label: "Hindi" },
                      { id: "gu", label: "Gujarati" },
                    ] as Array<{ id: LanguageLock; label: string }>
                  ).map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => {
                        const next = saveLiveTalkPrefs({ languageLock: l.id });
                        setLiveTalkPrefs(next);
                        if (l.id !== "auto") {
                          const resolvedLang = l.id;
                          setVoicePrefs((prev) => ({
                            ...prev,
                            preferredLanguage: resolvedLang,
                          }));
                          setSelectedVoice(getPairedTtsVoice(resolvedLang).kokoroVoice);
                        }
                      }}
                      className={`cursor-pointer rounded-lg px-2 py-1 text-xs font-medium transition ${
                        !activeCustomLangId && liveTalkPrefs.languageLock === l.id
                          ? "border border-accent/50 bg-accent/15 text-accent"
                          : "bg-surface text-muted hover:text-ink"
                      }`}
                    >
                      {l.label}
                    </button>
                  ))}
                  {customLanguages.map((cl) => (
                    <span
                      key={cl.id}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium transition ${
                        activeCustomLangId === cl.id
                          ? "border border-accent/50 bg-accent/15 text-accent"
                          : "bg-surface text-muted hover:text-ink"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveCustomLangId(cl.id);
                          setSelectedVoice(cl.ttsVoice || "af_heart");
                          setVoiceStatus(`Custom Language: ${cl.name} (${cl.sttLocale})`);
                        }}
                        className="cursor-pointer"
                      >
                        {cl.name}
                      </button>
                      <button
                        type="button"
                        data-testid={`delete-language-${cl.id}`}
                        onClick={async () => {
                          const r = await fetch(`/api/registry/languages/${encodeURIComponent(cl.id)}`, {
                            method: "DELETE",
                          });
                          if (r.ok) {
                            setCustomLanguages((prev) => prev.filter((x) => x.id !== cl.id));
                            if (activeCustomLangId === cl.id) {
                              setActiveCustomLangId(null);
                              const next = saveLiveTalkPrefs({ languageLock: "auto" });
                              setLiveTalkPrefs(next);
                            }
                            window.dispatchEvent(new CustomEvent("aether:registry-updated"));
                          }
                        }}
                        className="cursor-pointer text-[11px] text-muted hover:text-rose-400"
                        title={`Delete ${cl.name}`}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                  <button
                    type="button"
                    data-testid="add-custom-language-btn"
                    onClick={() => setAddingCustomLang((v) => !v)}
                    className="cursor-pointer rounded-lg border border-hairline bg-surface px-2 py-1 text-[11px] font-medium text-accent hover:border-accent/50"
                  >
                    + Add Custom Language
                  </button>
                </div>
              </div>

              {addingCustomLang && (
                <div className="grid grid-cols-1 gap-2 rounded-xl border border-hairline bg-canvas/80 p-3 md:grid-cols-5">
                  <input
                    type="text"
                    value={newLangName}
                    onChange={(e) => setNewLangName(e.target.value)}
                    placeholder="Name (e.g. Marathi, Spanish)"
                    className="rounded-lg border border-hairline bg-surface px-2.5 py-1.5 text-xs text-ink"
                  />
                  <input
                    type="text"
                    value={newLangLocale}
                    onChange={(e) => setNewLangLocale(e.target.value)}
                    placeholder="BCP-47 Locale (mr-IN, es-ES)"
                    className="rounded-lg border border-hairline bg-surface px-2.5 py-1.5 text-xs text-ink"
                  />
                  <input
                    type="text"
                    value={newLangVoice}
                    onChange={(e) => setNewLangVoice(e.target.value)}
                    placeholder="TTS Voice ID"
                    className="rounded-lg border border-hairline bg-surface px-2.5 py-1.5 text-xs text-ink"
                  />
                  <input
                    type="text"
                    value={newLangInstr}
                    onChange={(e) => setNewLangInstr(e.target.value)}
                    placeholder="Reply instruction (optional)"
                    className="rounded-lg border border-hairline bg-surface px-2.5 py-1.5 text-xs text-ink"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      if (!newLangName.trim()) return;
                      const item: CustomLanguageDef = {
                        id: `lang-${Date.now()}`,
                        name: newLangName.trim(),
                        sttLocale: newLangLocale.trim() || "en-IN",
                        ttsVoice: newLangVoice.trim() || "af_heart",
                        replyInstruction: newLangInstr.trim() || `Reply strictly in ${newLangName.trim()}.`,
                      };
                      const r = await fetch("/api/registry/items", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ bucket: "customLanguages", action: "add", item }),
                      });
                      if (r.ok) {
                        setCustomLanguages((prev) => [...prev, item]);
                        setActiveCustomLangId(item.id);
                        setNewLangName("");
                        setAddingCustomLang(false);
                        window.dispatchEvent(new CustomEvent("aether:registry-updated"));
                      }
                    }}
                    className="cursor-pointer rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-on-primary"
                  >
                    Save Language
                  </button>
                </div>
              )}

              {/* Custom Quick Prompt Macros */}
              <div className="flex flex-wrap items-center gap-1.5">
                {customMacros.map((m) => (
                  <span
                    key={m.id}
                    className="inline-flex items-center gap-1 rounded-full border border-hairline bg-surface px-2.5 py-1 text-[11px] text-ink"
                  >
                    <button
                      type="button"
                      onClick={() => void sendPromptText(m.prompt)}
                      className="cursor-pointer hover:text-accent"
                      title={m.prompt}
                    >
                      ⚡ {m.label}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const r = await fetch("/api/registry/items", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ bucket: "customQuickMacros", action: "remove", id: m.id }),
                        });
                        if (r.ok) setCustomMacros((prev) => prev.filter((x) => x.id !== m.id));
                      }}
                      className="cursor-pointer text-muted hover:text-rose-400"
                      title="Delete macro"
                    >
                      ×
                    </button>
                  </span>
                ))}
                <button
                  type="button"
                  onClick={() => setAddingMacro((v) => !v)}
                  className="cursor-pointer rounded-full border border-hairline bg-canvas px-2.5 py-1 text-[11px] text-muted hover:text-accent"
                >
                  + Add Quick Macro
                </button>
              </div>
              {addingMacro && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-hairline bg-canvas/80 p-2.5">
                  <input
                    type="text"
                    value={newMacroLabel}
                    onChange={(e) => setNewMacroLabel(e.target.value)}
                    placeholder="Macro Label (e.g. Morning Briefing)"
                    className="rounded-lg border border-hairline bg-surface px-2.5 py-1 text-xs text-ink"
                  />
                  <input
                    type="text"
                    value={newMacroPrompt}
                    onChange={(e) => setNewMacroPrompt(e.target.value)}
                    placeholder="Prompt text..."
                    className="min-w-[220px] flex-1 rounded-lg border border-hairline bg-surface px-2.5 py-1 text-xs text-ink"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      if (!newMacroLabel.trim() || !newMacroPrompt.trim()) return;
                      const item: CustomQuickMacro = {
                        id: `macro-${Date.now()}`,
                        label: newMacroLabel.trim(),
                        prompt: newMacroPrompt.trim(),
                      };
                      const r = await fetch("/api/registry/items", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ bucket: "customQuickMacros", action: "add", item }),
                      });
                      if (r.ok) {
                        setCustomMacros((prev) => [...prev, item]);
                        setNewMacroLabel("");
                        setNewMacroPrompt("");
                        setAddingMacro(false);
                      }
                    }}
                    className="cursor-pointer rounded-lg bg-accent px-3 py-1 text-xs font-semibold text-on-primary"
                  >
                    Save Macro
                  </button>
                </div>
              )}

              {/* Mode-specific controls: Over & Out Triggers OR Smart VAD Timeout */}
              {liveTalkPrefs.mode === "over_and_out" && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-hairline bg-canvas/70 px-3 py-2 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-muted">Triggers:</span>
                    {!editingTriggers ? (
                      <>
                        {liveTalkPrefs.triggerPhrases.slice(0, 4).map((tp) => (
                          <span
                            key={tp}
                            className="rounded-md border border-hairline bg-surface px-2 py-0.5 text-[11px] text-ink"
                          >
                            {tp}
                          </span>
                        ))}
                        <button
                          type="button"
                          onClick={() => {
                            const hasShort = liveTalkPrefs.triggerPhrases.includes("over out");
                            const shortList = ["over out", "ok send", "done"];
                            const nextPhrases = hasShort
                              ? liveTalkPrefs.triggerPhrases.filter((p) => !shortList.includes(p))
                              : Array.from(new Set([...liveTalkPrefs.triggerPhrases, ...shortList]));
                            const next = saveLiveTalkPrefs({ triggerPhrases: nextPhrases });
                            setLiveTalkPrefs(next);
                          }}
                          className={`cursor-pointer rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                            liveTalkPrefs.triggerPhrases.includes("over out")
                              ? "border-accent/50 bg-accent/15 text-accent"
                              : "border-hairline bg-surface text-muted hover:text-ink"
                          }`}
                          title="Toggle ultra-short triggers: over out, ok send, done"
                        >
                          {liveTalkPrefs.triggerPhrases.includes("over out")
                            ? "Short Triggers: ON"
                            : "+ Short Triggers (over out / ok send / done)"}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setTriggerDraft(liveTalkPrefs.triggerPhrases.join(", "));
                            setEditingTriggers(true);
                          }}
                          className="cursor-pointer text-[11px] font-medium text-accent hover:underline"
                        >
                          Edit triggers
                        </button>
                      </>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <input
                          type="text"
                          value={triggerDraft}
                          onChange={(e) => setTriggerDraft(e.target.value)}
                          className="w-64 rounded-lg border border-hairline bg-surface px-2 py-1 text-xs text-ink"
                          placeholder="over and out, send it, go ahead"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const list = triggerDraft
                              .split(",")
                              .map((s) => s.trim())
                              .filter(Boolean);
                            const next = saveLiveTalkPrefs({
                              triggerPhrases: list.length ? list : undefined,
                            });
                            setLiveTalkPrefs(next);
                            setEditingTriggers(false);
                          }}
                          className="cursor-pointer rounded-lg bg-accent px-2 py-1 text-[11px] font-medium text-on-primary"
                        >
                          Save
                        </button>
                      </div>
                    )}
                  </div>
                  {promptInput.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        committedBufferRef.current = "";
                        interimTextRef.current = "";
                        setInterimText("");
                        setPromptInput("");
                      }}
                      className="cursor-pointer rounded-lg border border-hairline bg-surface px-2 py-1 text-[11px] text-muted hover:text-ink"
                    >
                      Clear Buffer
                    </button>
                  )}
                </div>
              )}

              {liveTalkPrefs.mode === "smart_vad" && (
                <div className="flex items-center justify-between gap-4 rounded-xl border border-hairline bg-canvas/70 px-3 py-2 text-xs">
                  <span className="text-muted">
                    Silence Timeout:{" "}
                    <strong className="text-ink">
                      {(liveTalkPrefs.silenceTimeoutMs / 1000).toFixed(1)}s
                    </strong>
                  </span>
                  <input
                    type="range"
                    min={1500}
                    max={10000}
                    step={500}
                    value={liveTalkPrefs.silenceTimeoutMs}
                    onChange={(e) => {
                      const next = saveLiveTalkPrefs({
                        silenceTimeoutMs: Number(e.target.value),
                      });
                      setLiveTalkPrefs(next);
                    }}
                    className="w-48 cursor-pointer"
                    aria-label="Silence Timeout"
                  />
                </div>
              )}

              {/* Prompt input + Send + Mic + Stop Reply */}
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  data-testid="assistant-direct-input"
                  value={promptInput}
                  onChange={(e) => {
                    committedBufferRef.current = e.target.value;
                    interimTextRef.current = "";
                    setInterimText("");
                    setPromptInput(e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void handleDirectAsk();
                    }
                  }}
                  placeholder={
                    liveTalkPrefs.mode === "over_and_out"
                      ? "Live Transcript Buffer — speak across pauses, then say 'over and out' or press Enter..."
                      : liveTalkPrefs.mode === "push_to_talk"
                        ? "Hold Spacebar or Mic to record, release to send..."
                        : "Type a prompt and press Enter (or click Mic to speak)..."
                  }
                  className="min-w-[200px] flex-1 rounded-xl border border-hairline bg-canvas px-3.5 py-2 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none"
                />
                <Button
                  size="sm"
                  disabled={asking || !promptInput.trim()}
                  onClick={() => void handleDirectAsk()}
                >
                  <Send size={14} className="me-1.5" />
                  {asking ? "Thinking..." : "Send"}
                </Button>
                {(asking || isSpeaking) && (
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => {
                      chatAbortRef.current?.abort();
                      triggerImmediateStop("Reply stopped.");
                    }}
                  >
                    <Square size={14} className="me-1.5" />
                    Stop Reply
                  </Button>
                )}
                <Button
                  size="sm"
                  data-testid="assistant-mic-btn"
                  variant={!continuousMode && isRecording ? "danger" : "secondary"}
                  disabled={continuousMode || isTranscribing}
                  title={continuousMode ? "Active in Live Talk" : "Record single voice prompt"}
                  onClick={() => void handleToggleVoiceInput()}
                >
                  {!continuousMode && isRecording ? (
                    <>
                      <Square size={14} className="me-1.5" />
                      Stop Mic
                    </>
                  ) : (
                    <>
                      <Mic size={14} className="me-1.5" />
                      {isTranscribing ? "Transcribing..." : "Voice Input"}
                    </>
                  )}
                </Button>
                <Button
                  size="sm"
                  variant={continuousMode ? "danger" : "secondary"}
                  onClick={toggleContinuousTalk}
                  title="Hands-free continuous voice conversation (Ctrl+Alt+C in browser)"
                >
                  {continuousMode ? "End Live Talk" : "Live Talk (Hands-Free)"}
                </Button>
                {messages.length > 0 && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      stopAudioPlayback();
                      setMessages([]);
                      setAskError(null);
                      setTtsStatus(null);
                    }}
                    title="Clear conversation"
                  >
                    <Trash2 size={14} />
                  </Button>
                )}
              </div>

              {/* Over & Out continuous status + live interim preview */}
              {(liveTalkPrefs.mode === "over_and_out" || overAndOutBanner || interimText) && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-hairline bg-surface/60 px-3 py-1.5 text-xs">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-block h-2 w-2 rounded-full ${
                        overAndOutBanner
                          ? "bg-emerald-400 animate-ping"
                          : isRecording
                            ? "bg-emerald-400 animate-pulse"
                            : "bg-muted"
                      }`}
                    />
                    <span className={overAndOutBanner ? "font-semibold text-emerald-400" : "text-muted"}>
                      {overAndOutBanner
                        ? overAndOutBanner
                        : isRecording && liveTalkPrefs.mode === "over_and_out"
                          ? 'Listening continuously… say "over and out" to send'
                          : liveTalkPrefs.mode === "over_and_out"
                            ? 'Over & Out ready — click Live Talk or Mic, then say "over and out" to send'
                            : ""}
                    </span>
                  </div>
                  {interimText && (
                    <span className="max-w-md truncate rounded-md border border-accent/30 bg-accent/10 px-2 py-0.5 text-[11px] text-accent">
                      Live: {interimText}
                    </span>
                  )}
                </div>
              )}

              {/* Voice output selector & Speak Reply button */}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <label className="flex items-center gap-2 text-xs text-muted">
                  <span>Voice (KOKORO_VOICE):</span>
                  <select
                    value={selectedVoice}
                    onChange={(e) => setSelectedVoice(e.target.value)}
                    className="rounded-lg border border-hairline bg-canvas px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
                  >
                    {KOKORO_VOICES.map((voice) => (
                      <option key={voice.id} value={voice.id}>
                        {voice.label}
                      </option>
                    ))}
                  </select>
                </label>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void handleSpeakReply()}
                >
                  {isSpeaking ? (
                    <>
                      <VolumeX size={14} className="me-1.5" />
                      Stop Voice
                    </>
                  ) : (
                    <>
                      <Volume2 size={14} className="me-1.5" />
                      Speak Reply
                    </>
                  )}
                </Button>
                <label className="inline-flex items-center gap-1.5 text-xs text-muted cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoSpeak}
                    onChange={(e) => setAutoSpeak(e.target.checked)}
                    className="accent-accent"
                  />
                  <span>Auto-speak replies</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-muted">
                  <span>Whisper Mode:</span>
                  <select
                    aria-label="Whisper Mode"
                    value={voicePrefs.whisperMode}
                    onChange={(e) =>
                      void updateVoicePrefs({
                        whisperMode: e.target.value as WhisperMode,
                      })
                    }
                    className="rounded-lg border border-hairline bg-canvas px-2 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
                  >
                    <option value="auto">Auto (00:00–06:00)</option>
                    <option value="on">
                      On ({Math.round(voicePrefs.whisperVolume * 100)}%)
                    </option>
                    <option value="off">Off</option>
                  </select>
                </label>
                <label
                  className="inline-flex items-center gap-1.5 text-xs text-muted cursor-pointer"
                  title={`Wake word model: ${voicePrefs.wakeWordModel} (threshold ${voicePrefs.wakeWordThreshold})`}
                >
                  <input
                    type="checkbox"
                    checked={voicePrefs.wakeWordEnabled}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      void updateVoicePrefs({ wakeWordEnabled: checked });
                      if (checked) {
                        window.dispatchEvent(new CustomEvent("aether:arm-wake-word"));
                      }
                    }}
                    className="accent-accent"
                  />
                  <span>Wake Word:</span>
                </label>
                <input
                  type="text"
                  data-testid="wake-word-input"
                  value={voicePrefs.wakeWordModel}
                  onChange={(e) => {
                    const val = e.target.value;
                    setVoicePrefs((prev) => ({ ...prev, wakeWordModel: val }));
                    if (val.trim()) {
                      window.dispatchEvent(
                        new CustomEvent("aetheros:wake-prefs-updated", {
                          detail: { wakeWordModel: val.trim() },
                        }),
                      );
                    }
                  }}
                  onBlur={(e) => {
                    const cleaned = e.target.value.trim() || "milkyway";
                    void updateVoicePrefs({ wakeWordModel: cleaned });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.currentTarget.blur();
                    }
                  }}
                  placeholder="jignesh, hey aether"
                  title="Comma-separated wake words (supports fuzzy & Indian-name phonetics)"
                  className="w-36 rounded-lg border border-hairline bg-canvas px-2 py-1 text-xs text-ink focus:border-accent focus:outline-none"
                />
                {voicePrefs.wakeWordEnabled && (
                  <div className="inline-flex flex-wrap items-center gap-1.5">
                    {/* Live Mic Level Bar */}
                    <div
                      data-testid="wake-mic-level"
                      title={`Wake mic input level: ${wakeMicLevel}%`}
                      className="flex h-2 w-14 overflow-hidden rounded-full border border-hairline bg-canvas"
                    >
                      <div
                        className="h-full bg-emerald-400 transition-all duration-100"
                        style={{ width: `${Math.max(4, wakeMicLevel)}%` }}
                      />
                    </div>

                    {/* Exact State Pill */}
                    <span
                      data-testid="wake-status-pill"
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                        wakeLiveStatus === "listening_web_speech" ||
                        wakeLiveStatus === "listening_groq_vad"
                          ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-400"
                          : wakeLiveStatus === "error"
                            ? "border-rose-500/40 bg-rose-500/15 text-rose-400"
                            : wakeLiveStatus === "needs_gesture"
                              ? "border-amber-500/40 bg-amber-500/15 text-amber-400"
                              : "border-hairline bg-surface text-muted"
                      }`}
                    >
                      <span
                        className={`inline-block h-1.5 w-1.5 rounded-full ${
                          wakeLiveStatus === "listening_web_speech" ||
                          wakeLiveStatus === "listening_groq_vad"
                            ? "bg-emerald-400 animate-pulse"
                            : wakeLiveStatus === "error"
                              ? "bg-rose-400"
                              : wakeLiveStatus === "needs_gesture"
                                ? "bg-amber-400"
                                : "bg-muted"
                        }`}
                      />
                      {wakeLiveStatus === "listening_web_speech"
                        ? "Listening (Web Speech)"
                        : wakeLiveStatus === "listening_groq_vad"
                          ? "Listening (Groq VAD)"
                          : wakeLiveStatus === "paused"
                            ? "Paused (Live Talk Active)"
                            : wakeLiveStatus === "needs_gesture"
                              ? "Click to Arm"
                              : wakeLiveStatus === "error"
                                ? `Mic Error: ${wakeErrorMsg || "Unavailable"}`
                                : "Wake: Standby"}
                    </span>

                    {/* Arm / Restart button */}
                    <button
                      type="button"
                      data-testid="wake-arm-btn"
                      onClick={() =>
                        window.dispatchEvent(new CustomEvent("aether:arm-wake-word"))
                      }
                      className="cursor-pointer rounded-full border border-hairline bg-surface px-2.5 py-0.5 text-[11px] font-medium text-ink hover:border-accent/50 hover:text-accent"
                      title="Reset and restart Wake Word microphone listener"
                    >
                      Arm / Restart
                    </button>

                    {/* Live Heard text */}
                    {wakeLastHeard && (
                      <span
                        data-testid="wake-last-heard"
                        className="max-w-[220px] truncate rounded-full border border-hairline bg-canvas px-2 py-0.5 text-[11px] text-muted"
                      >
                        Heard: "{wakeLastHeard}"
                      </span>
                    )}
                  </div>
                )}
                <label
                  className="inline-flex items-center gap-1.5 text-xs text-muted cursor-pointer"
                  title="Search and manage files in Desktop, Documents, and Downloads"
                >
                  <input
                    type="checkbox"
                    checked={voicePrefs.enableFsTool}
                    onChange={(e) =>
                      void updateVoicePrefs({ enableFsTool: e.target.checked })
                    }
                    className="accent-accent"
                  />
                  <span>File Search</span>
                </label>
                <label
                  className="inline-flex items-center gap-1.5 text-xs text-muted cursor-pointer"
                  title={
                    voicePrefs.firecrawlConfigured
                      ? "Live web search & scrape via Firecrawl"
                      : "Firecrawl API key not configured (set FIRECRAWL_API_KEY in .env)"
                  }
                >
                  <input
                    type="checkbox"
                    checked={voicePrefs.enableWebTool}
                    onChange={(e) =>
                      void updateVoicePrefs({ enableWebTool: e.target.checked })
                    }
                    className="accent-accent"
                  />
                  <span>Web Search (Firecrawl)</span>
                </label>
              </div>
              {voicePrefs.whisperActive && (
                <p className="text-xs text-muted">
                  Midnight Whisper Mode is active ({Math.round(voicePrefs.volume * 100)}% volume, softened tone).
                </p>
              )}

              {/* Inline feedback messages (never fail silently) */}
              {askError && (
                <p
                  role="alert"
                  className="rounded-lg border border-error/30 bg-error/10 px-3 py-2 text-xs text-error"
                >
                  {askError}
                </p>
              )}
              {micError && (
                <p
                  role="alert"
                  className="rounded-lg border border-error/30 bg-error/10 px-3 py-2 text-xs text-error"
                >
                  {micError}
                </p>
              )}
              {voiceStatus && (
                <p className="text-xs text-muted">{voiceStatus}</p>
              )}
              {ttsStatus && <p className="text-xs text-muted">{ttsStatus}</p>}
            </div>
          </SettingsGroup>

          <SettingsGroup className="mt-6">
            <SettingContainer
              title={t("assistantPage.models.assistant")}
              description={t("assistantPage.tips.thinksWith")}
              grouped={true}
            >
              <LlmModelPicker role="assistant" />
            </SettingContainer>
            <SettingContainer
              title={t("assistantPage.models.voice")}
              description={t("assistantPage.tips.speaks")}
              grouped={true}
            >
              <div className="flex items-center gap-3">
                {ttsEnabled && <VoicePicker className="w-[15rem]" />}
                <Switch
                  checked={ttsEnabled}
                  onChange={(value) =>
                    void run(commands.setAssistantTtsEnabled(value))
                  }
                  label={t("settings.assistant.tts.enableLabel")}
                />
              </div>
            </SettingContainer>
          </SettingsGroup>

          <CustomAiProvidersCard />

          <section className="mt-10 space-y-8">
            <SettingsGroup title={t("assistantPage.features.title")}>
              <VisionRows />
              <WebSearchRows />
              <RemindersRow />
            </SettingsGroup>
            <SettingsGroup title={t("assistantPage.groups.personal")}>
              <MemoryRow />
              <ProfilesRow
                onManage={() => setProfilesOpen(true)}
                avatar={(character, size) => (
                  <Avatar character={character} size={size} />
                )}
              />
            </SettingsGroup>
            <SettingsGroup title={t("assistantPage.groups.replies")}>
              <RepliesRows />
            </SettingsGroup>
            <PanelCard />
          </section>
        </>
      )}

      <Dialog
        open={profilesOpen}
        onClose={() => setProfilesOpen(false)}
        size="settings"
        title={t("assistantPage.features.profiles.title")}
        description={t("assistantPage.features.profiles.description")}
        bodyClassName="border-t border-hairline"
      >
        <CharactersSettings />
      </Dialog>
    </Page>
  );
};
