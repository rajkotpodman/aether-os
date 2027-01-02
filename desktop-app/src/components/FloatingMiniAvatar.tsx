import React, { useEffect, useState } from "react";
import { X } from "lucide-react";
import {
  loadAvatarPrefs,
  saveAvatarPrefs,
  subscribeAvatarMessages,
  type AvatarLiveState,
  type AvatarPrefs,
} from "@/lib/avatarState";
import { isRealTauri } from "@/lib/runtime";
import { HologramOrb } from "./HologramOrb";
import { ChromaKeyAvatar } from "./ChromaKeyAvatar";

export const FloatingMiniAvatar: React.FC = () => {
  const realTauri = isRealTauri();
  const [prefs, setPrefs] = useState<AvatarPrefs>(() => loadAvatarPrefs());
  const [liveState, setLiveState] = useState<AvatarLiveState>("idle");
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const onPrefs = () => setPrefs(loadAvatarPrefs());
    const onToggle = (ev: Event) => {
      const detail = (ev as CustomEvent<{ visible?: boolean }>).detail;
      if (typeof detail?.visible === "boolean") setDismissed(!detail.visible);
      setPrefs(loadAvatarPrefs());
    };
    window.addEventListener("aether:avatar-prefs", onPrefs);
    window.addEventListener("aether:preview-toggle-avatar", onToggle);
    const unsub = subscribeAvatarMessages((msg) => {
      if (msg.type === "avatar_state" && msg.state) setLiveState(msg.state);
    });
    return () => {
      window.removeEventListener("aether:avatar-prefs", onPrefs);
      window.removeEventListener("aether:preview-toggle-avatar", onToggle);
      unsub();
    };
  }, []);

  if (realTauri || !prefs.enabled || dismissed) return null;

  const stateBadgeColor =
    liveState === "speaking"
      ? "bg-emerald-500/20 text-emerald-400 border-emerald-500/40"
      : liveState === "listening"
        ? "bg-sky-500/20 text-sky-400 border-sky-500/40"
        : liveState === "thinking"
          ? "bg-amber-500/20 text-amber-400 border-amber-500/40"
          : "bg-surface-muted text-muted border-hairline";

  return (
    <div
      data-testid="web-mini-avatar"
      className="spatial-glass fixed right-4 bottom-4 z-40 flex w-28 flex-col items-center rounded-2xl border border-hairline p-2 shadow-xl"
      style={{ opacity: Math.max(0.5, prefs.opacity) }}
    >
      <button
        type="button"
        aria-label="Dismiss Mini Avatar"
        onClick={() => {
          setDismissed(true);
          saveAvatarPrefs({ enabled: false });
        }}
        className="absolute top-1 right-1 cursor-pointer rounded-full p-0.5 text-muted hover:text-ink"
      >
        <X className="h-3 w-3" />
      </button>

      <div className="h-20 w-20 overflow-hidden rounded-xl">
        {prefs.avatarStyle === "custom" && prefs.customImageUrl ? (
          prefs.customMediaType === "video" ? (
            <video
              src={prefs.customImageUrl}
              autoPlay
              loop
              muted
              playsInline
              className="h-full w-full object-contain"
            />
          ) : (
            <img
              src={prefs.customImageUrl}
              alt="Mini Avatar"
              className="h-full w-full object-contain"
            />
          )
        ) : prefs.avatarStyle === "orb" ? (
          <HologramOrb state={liveState} />
        ) : (
          <ChromaKeyAvatar
            src={`/avatars/${prefs.avatarStyle === "male" ? "male" : "female"}_${liveState === "speaking" ? "talking" : "idle"}.mp4`}
            keyMode={prefs.keyMode}
            threshold={prefs.threshold}
            className="h-full w-full object-contain"
          />
        )}
      </div>

      <span
        className={`mt-1 rounded-full border px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider ${stateBadgeColor}`}
      >
        {liveState}
      </span>
    </div>
  );
};
