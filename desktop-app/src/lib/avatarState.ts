export type AvatarGender = "female" | "male";
export type AvatarStyle = "female" | "male" | "orb" | "custom";
export type CustomMediaType = "image" | "video" | "";
export type ChromaKeyMode = "green" | "white" | "none";
export type AvatarPositionPreset =
  | "bottom-right"
  | "bottom-left"
  | "top-right"
  | "top-left";
export type AvatarLiveState =
  | "idle"
  | "listening"
  | "thinking"
  | "speaking"
  | "USER_CONTROL";

export interface AvatarPrefs {
  enabled: boolean;
  showOnMinimize: boolean;
  alwaysOnTop: boolean;
  stealthMode: boolean;
  avatarStyle: AvatarStyle;
  gender: AvatarGender;
  customImageUrl: string;
  customMediaType: CustomMediaType;
  sizePx: number;
  opacity: number;
  positionPreset: AvatarPositionPreset;
  lipSyncEnabled: boolean;
  keyMode: ChromaKeyMode;
  threshold: number;
}

export interface AvatarStateMessage {
  type: "avatar_state" | "avatar_prefs";
  state?: AvatarLiveState;
  detail?: string;
  prefs?: Partial<AvatarPrefs>;
  ts: number;
}

const CHANNEL_NAME = "speakoflow-avatar-state";
const PREFS_KEY = "speakoflow_avatar_prefs_v1";

const DEFAULT_PREFS: AvatarPrefs = {
  enabled: true,
  showOnMinimize: true,
  alwaysOnTop: true,
  stealthMode: false,
  avatarStyle: "female",
  gender: "female",
  customImageUrl: "",
  customMediaType: "",
  sizePx: 220,
  opacity: 1,
  positionPreset: "bottom-right",
  lipSyncEnabled: true,
  keyMode: "green",
  threshold: 0.16,
};

function getChannel(): BroadcastChannel | null {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") {
    return null;
  }
  try {
    return new BroadcastChannel(CHANNEL_NAME);
  } catch {
    return null;
  }
}

export function loadAvatarPrefs(): AvatarPrefs {
  if (typeof window === "undefined") return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<AvatarPrefs>;
    const pos = parsed.positionPreset;
    const gender: AvatarGender = parsed.gender === "male" ? "male" : "female";
    const customImageUrl =
      typeof parsed.customImageUrl === "string" ? parsed.customImageUrl : "";
    const avatarStyle: AvatarStyle =
      parsed.avatarStyle === "orb" ||
      parsed.avatarStyle === "custom" ||
      parsed.avatarStyle === "male" ||
      parsed.avatarStyle === "female"
        ? parsed.avatarStyle
        : customImageUrl
          ? "custom"
          : gender;
    const customMediaType: CustomMediaType =
      parsed.customMediaType === "video" || parsed.customMediaType === "image"
        ? parsed.customMediaType
        : customImageUrl.startsWith("data:video/") ||
            /\.(mp4|webm|mov)(\?|$)/i.test(customImageUrl)
          ? "video"
          : customImageUrl
            ? "image"
            : "";
    return {
      enabled: typeof parsed.enabled === "boolean" ? parsed.enabled : DEFAULT_PREFS.enabled,
      showOnMinimize:
        typeof parsed.showOnMinimize === "boolean"
          ? parsed.showOnMinimize
          : DEFAULT_PREFS.showOnMinimize,
      alwaysOnTop:
        typeof parsed.alwaysOnTop === "boolean"
          ? parsed.alwaysOnTop
          : DEFAULT_PREFS.alwaysOnTop,
      stealthMode:
        typeof parsed.stealthMode === "boolean"
          ? parsed.stealthMode
          : DEFAULT_PREFS.stealthMode,
      avatarStyle,
      gender,
      customImageUrl,
      customMediaType,
      sizePx:
        typeof parsed.sizePx === "number" && Number.isFinite(parsed.sizePx)
          ? Math.max(140, Math.min(420, Math.round(parsed.sizePx)))
          : DEFAULT_PREFS.sizePx,
      opacity:
        typeof parsed.opacity === "number" && Number.isFinite(parsed.opacity)
          ? Math.max(0.3, Math.min(1, parsed.opacity))
          : DEFAULT_PREFS.opacity,
      positionPreset:
        pos === "bottom-left" || pos === "top-right" || pos === "top-left"
          ? pos
          : "bottom-right",
      lipSyncEnabled:
        typeof parsed.lipSyncEnabled === "boolean"
          ? parsed.lipSyncEnabled
          : DEFAULT_PREFS.lipSyncEnabled,
      keyMode:
        parsed.keyMode === "white" || parsed.keyMode === "none"
          ? parsed.keyMode
          : "green",
      threshold:
        typeof parsed.threshold === "number" &&
        Number.isFinite(parsed.threshold)
          ? Math.max(0.06, Math.min(0.45, parsed.threshold))
          : DEFAULT_PREFS.threshold,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function saveAvatarPrefs(patch: Partial<AvatarPrefs>): AvatarPrefs {
  const next: AvatarPrefs = { ...loadAvatarPrefs(), ...patch };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
    void fetch("/api/voice/prefs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ avatarPrefs: next }),
    }).catch(() => {});
  }
  const msg: AvatarStateMessage = {
    type: "avatar_prefs",
    prefs: next,
    ts: Date.now(),
  };
  const ch = getChannel();
  if (ch) {
    ch.postMessage(msg);
    ch.close();
  }
  return next;
}

export function publishAvatarState(
  state: AvatarLiveState,
  detail?: string,
): void {
  const msg: AvatarStateMessage = {
    type: "avatar_state",
    state,
    detail,
    ts: Date.now(),
  };
  const ch = getChannel();
  if (ch) {
    ch.postMessage(msg);
    ch.close();
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("speakoflow-avatar-state", { detail: msg }));
  }
}

export function subscribeAvatarMessages(
  onMessage: (msg: AvatarStateMessage) => void,
): () => void {
  const ch = getChannel();
  const handleBc = (ev: MessageEvent<AvatarStateMessage>) => {
    if (ev.data) onMessage(ev.data);
  };
  if (ch) {
    ch.addEventListener("message", handleBc);
  }
  const handleDom = (ev: Event) => {
    const custom = ev as CustomEvent<AvatarStateMessage>;
    if (custom.detail) onMessage(custom.detail);
  };
  if (typeof window !== "undefined") {
    window.addEventListener("speakoflow-avatar-state", handleDom);
  }
  return () => {
    if (ch) {
      ch.removeEventListener("message", handleBc);
      ch.close();
    }
    if (typeof window !== "undefined") {
      window.removeEventListener("speakoflow-avatar-state", handleDom);
    }
  };
}
