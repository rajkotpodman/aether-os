import React, { useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  EyeOff,
  Monitor,
  RotateCcw,
  Sparkles,
  Upload,
  User,
} from "lucide-react";
import { toast } from "sonner";
import { isRealTauri } from "@/lib/runtime";
import {
  loadAvatarPrefs,
  publishAvatarState,
  saveAvatarPrefs,
  type AvatarLiveState,
  type AvatarPositionPreset,
  type AvatarPrefs,
  type AvatarStyle,
  type ChromaKeyMode,
  type CustomMediaType,
} from "@/lib/avatarState";
import { Page, PageHeader } from "@/components/ui/Page";
import { Switch } from "@/components/ui/Switch";
import { HologramOrb } from "@/components/HologramOrb";
import { ChromaKeyAvatar } from "@/components/ChromaKeyAvatar";

const POSITION_PRESETS: Array<{ id: AvatarPositionPreset; label: string }> = [
  { id: "top-left", label: "Top-Left" },
  { id: "top-right", label: "Top-Right" },
  { id: "bottom-left", label: "Bottom-Left" },
  { id: "bottom-right", label: "Bottom-Right" },
];

const LIVE_STATES: Array<{ id: AvatarLiveState; label: string }> = [
  { id: "idle", label: "Idle" },
  { id: "listening", label: "Listening" },
  { id: "thinking", label: "Thinking" },
  { id: "speaking", label: "Speaking" },
];

export const AvatarStagePage: React.FC = () => {
  const realTauri = isRealTauri();
  const [prefs, setPrefs] = useState<AvatarPrefs>(() => loadAvatarPrefs());
  const [previewState, setPreviewState] = useState<AvatarLiveState>("idle");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const syncToNative = async (
    next: AvatarPrefs,
    opts?: { resetPosition?: boolean; positionPreset?: AvatarPositionPreset },
  ) => {
    if (!realTauri) return;
    await invoke("pc_robot_set_avatar_runtime_flags", {
      enabled: next.enabled,
      showOnMinimize: next.showOnMinimize,
      alwaysOnTop: next.alwaysOnTop,
    }).catch(() => {});

    const height =
      next.avatarStyle === "orb"
        ? next.sizePx
        : Math.round(next.sizePx / (280 / 480));

    await invoke("pc_robot_apply_avatar_window", {
      visible: next.enabled,
      alwaysOnTop: next.alwaysOnTop,
      width: next.sizePx,
      height,
      positionPreset: opts?.positionPreset ?? next.positionPreset,
      resetPosition: opts?.resetPosition ?? false,
    }).catch(() => {});
  };

  const patchPrefs = (
    patch: Partial<AvatarPrefs>,
    opts?: { resetPosition?: boolean; positionPreset?: AvatarPositionPreset },
  ) => {
    const next = saveAvatarPrefs(patch);
    setPrefs(next);
    void syncToNative(next, opts);
  };

  const handleToggleStealth = async (enabled: boolean) => {
    patchPrefs({ stealthMode: enabled });
    if (realTauri) {
      await invoke("set_stealth_mode", { windowLabel: "avatar", enabled }).catch(() => {});
      await invoke("set_stealth_mode", { windowLabel: "main", enabled }).catch(() => {});
    }
    toast.info(
      enabled
        ? "Stealth Mode ON — Hidden from Zoom, Teams, Meet & OBS"
        : "Stealth Mode OFF — Visible to screen capture",
    );
  };

  const handleCustomUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isVideo = file.type.startsWith("video/") || /\.(mp4|webm|mov)$/i.test(file.name);
    const mediaType: CustomMediaType = isVideo ? "video" : "image";

    if (file.size > 15 * 1024 * 1024) {
      toast.error("Please choose an image, GIF, or video under 15 MB.");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : "";
      if (!dataUrl) return;
      patchPrefs({
        avatarStyle: "custom",
        customImageUrl: dataUrl,
        customMediaType: mediaType,
      });
      toast.success(`Loaded custom ${mediaType}: ${file.name}`);
    };
    reader.readAsDataURL(file);
  };

  const handlePreviewState = (state: AvatarLiveState) => {
    setPreviewState(state);
    publishAvatarState(state, "Avatar Stage preview");
    if (realTauri) {
      void invoke("pc_robot_emit_avatar_state", { state }).catch(() => {});
    }
  };

  const handleResetPosition = () => {
    patchPrefs(
      { positionPreset: "bottom-right" },
      { resetPosition: true, positionPreset: "bottom-right" },
    );
    toast.success("Floating avatar position reset to Bottom-Right");
  };

  return (
    <Page>
      <PageHeader
        title="Avatar Stage"
        description="Configure your always-on-top floating desktop avatar. Stays active and smooth even when AetherOS is minimized."
        actions={
          <button
            type="button"
            onClick={handleResetPosition}
            className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-hairline bg-surface px-3 py-1.5 text-xs font-medium text-ink transition hover:border-hairline-strong"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Position
          </button>
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
        {/* Left Controls */}
        <div className="space-y-5">
          {/* Core Toggles */}
          <div className="spatial-glass space-y-4 rounded-2xl p-5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">
              Window & Visibility
            </h2>

            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-ink">
                  Enable Desktop Avatar
                </div>
                <div className="text-xs text-muted">
                  Show the independent transparent floating avatar window
                </div>
              </div>
              <Switch
                label="Enable Desktop Avatar"
                checked={prefs.enabled}
                onChange={(v) => patchPrefs({ enabled: v })}
              />
            </div>

            <div className="h-px bg-hairline" />

            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-ink">
                  Show Avatar Automatically When Minimized
                </div>
                <div className="text-xs text-muted">
                  Keeps the avatar running on screen when the main window is minimized
                </div>
              </div>
              <Switch
                label="Show Avatar Automatically When Minimized"
                checked={prefs.showOnMinimize}
                onChange={(v) => patchPrefs({ showOnMinimize: v })}
              />
            </div>

            <div className="h-px bg-hairline" />

            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-ink">Always On Top</div>
                <div className="text-xs text-muted">
                  Keep avatar floating above browsers, editors, and meetings
                </div>
              </div>
              <Switch
                label="Always On Top"
                checked={prefs.alwaysOnTop}
                onChange={(v) => patchPrefs({ alwaysOnTop: v })}
              />
            </div>

            <div className="h-px bg-hairline" />

            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <EyeOff className="h-4 w-4 text-cyan-400" />
                <div>
                  <div className="text-sm font-medium text-ink">
                    Screen-Share Stealth Mode
                  </div>
                  <div className="text-xs text-muted">
                    Hide Main Window & Avatar from Zoom, Teams, Meet, and OBS (WDA_EXCLUDEFROMCAPTURE)
                  </div>
                </div>
              </div>
              <Switch
                label="Screen-Share Stealth Mode"
                checked={prefs.stealthMode}
                onChange={(v) => void handleToggleStealth(v)}
              />
            </div>
          </div>

          {/* Avatar Style Selector */}
          <div className="spatial-glass space-y-4 rounded-2xl p-5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">
              Avatar Style
            </h2>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {(
                [
                  { id: "female", label: "Female Loop", icon: User },
                  { id: "male", label: "Male Loop", icon: User },
                  { id: "orb", label: "Hologram Orb", icon: Sparkles },
                  { id: "custom", label: "Custom Upload", icon: Upload },
                ] as Array<{
                  id: AvatarStyle;
                  label: string;
                  icon: React.ComponentType<{ className?: string }>;
                }>
              ).map((opt) => {
                const Icon = opt.icon;
                const active = prefs.avatarStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      if (opt.id === "custom" && !prefs.customImageUrl) {
                        fileInputRef.current?.click();
                        return;
                      }
                      patchPrefs({
                        avatarStyle: opt.id,
                        gender:
                          opt.id === "male"
                            ? "male"
                            : opt.id === "female"
                              ? "female"
                              : prefs.gender,
                      });
                    }}
                    className={`flex cursor-pointer flex-col items-center gap-1.5 rounded-xl border px-3 py-3 text-xs font-medium transition ${
                      active
                        ? "border-accent bg-accent/15 text-ink"
                        : "border-hairline bg-surface-muted/60 text-muted hover:border-hairline-strong hover:text-ink"
                    }`}
                  >
                    <Icon className={`h-4 w-4 ${active ? "text-accent" : ""}`} />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,video/*,.gif,.mp4,.webm"
                onChange={handleCustomUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-hairline bg-surface-strong/70 px-3 py-1.5 text-xs font-medium text-ink transition hover:border-accent/40"
              >
                <Upload className="h-3.5 w-3.5" />
                Upload Custom Image / GIF / Video
              </button>
              {prefs.customImageUrl && (
                <button
                  type="button"
                  onClick={() =>
                    patchPrefs({
                      customImageUrl: "",
                      customMediaType: "",
                      avatarStyle: prefs.gender,
                    })
                  }
                  className="cursor-pointer text-xs text-muted underline hover:text-ink"
                >
                  Clear custom media
                </button>
              )}
            </div>
          </div>

          {/* Geometry, Opacity & Position */}
          <div className="spatial-glass space-y-4 rounded-2xl p-5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">
              Size, Opacity & Screen Position
            </h2>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <div className="mb-1.5 flex justify-between text-xs">
                  <span className="font-medium text-ink">Size</span>
                  <span className="font-mono text-muted">{prefs.sizePx}px</span>
                </div>
                <input
                  type="range"
                  min={140}
                  max={420}
                  step={10}
                  value={prefs.sizePx}
                  onChange={(e) => patchPrefs({ sizePx: Number(e.target.value) })}
                  className="w-full cursor-pointer"
                />
              </div>

              <div>
                <div className="mb-1.5 flex justify-between text-xs">
                  <span className="font-medium text-ink">Opacity</span>
                  <span className="font-mono text-muted">
                    {Math.round(prefs.opacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={30}
                  max={100}
                  step={5}
                  value={Math.round(prefs.opacity * 100)}
                  onChange={(e) =>
                    patchPrefs({ opacity: Number(e.target.value) / 100 })
                  }
                  className="w-full cursor-pointer"
                />
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 font-medium text-ink">
                  <Monitor className="h-3.5 w-3.5 text-muted" />
                  Screen Position Presets (or drag floating avatar directly)
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {POSITION_PRESETS.map((pos) => {
                  const active = prefs.positionPreset === pos.id;
                  return (
                    <button
                      key={pos.id}
                      type="button"
                      onClick={() =>
                        patchPrefs(
                          { positionPreset: pos.id },
                          { positionPreset: pos.id },
                        )
                      }
                      className={`cursor-pointer rounded-xl border px-3 py-2 text-xs font-medium transition ${
                        active
                          ? "border-accent bg-accent/15 text-ink"
                          : "border-hairline bg-surface-muted/60 text-muted hover:text-ink"
                      }`}
                    >
                      {pos.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Chroma-Key Controls */}
          <div className="spatial-glass space-y-4 rounded-2xl p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">
                Chroma-Key Transparency
              </h2>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-ink select-none">
                <input
                  type="checkbox"
                  data-testid="remove-green-screen-toggle"
                  checked={prefs.keyMode !== "none"}
                  onChange={(e) =>
                    patchPrefs({ keyMode: e.target.checked ? "green" : "none" })
                  }
                  className="accent-accent"
                />
                <span>Remove Green Screen</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(["green", "white", "none"] as ChromaKeyMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => patchPrefs({ keyMode: mode })}
                  className={`cursor-pointer rounded-xl border px-3.5 py-1.5 text-xs font-medium capitalize transition ${
                    prefs.keyMode === mode
                      ? "border-accent bg-accent/15 text-ink"
                      : "border-hairline bg-surface-muted/60 text-muted hover:text-ink"
                  }`}
                >
                  {mode === "none" ? "None (Original)" : `${mode} Screen`}
                </button>
              ))}
            </div>

            {prefs.keyMode !== "none" && (
              <div>
                <div className="mb-1.5 flex justify-between text-xs">
                  <span className="font-medium text-ink">Key Threshold</span>
                  <span className="font-mono text-muted">
                    {prefs.threshold.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0.06}
                  max={0.45}
                  step={0.02}
                  value={prefs.threshold}
                  onChange={(e) =>
                    patchPrefs({ threshold: Number(e.target.value) })
                  }
                  className="w-full cursor-pointer"
                />
              </div>
            )}
          </div>
        </div>

        {/* Right: Live Stage Preview */}
        <div className="spatial-glass flex flex-col justify-between rounded-2xl p-5">
          <div>
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted">
                Live State Preview
              </span>
              <span className="rounded-full border border-accent/30 bg-accent/12 px-2 py-0.5 text-[10px] font-semibold uppercase text-accent">
                {previewState}
              </span>
            </div>

            <div
              className="relative mx-auto flex h-72 w-full items-center justify-center overflow-hidden rounded-2xl border border-hairline bg-black/40"
              style={{ opacity: prefs.opacity }}
            >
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
                    alt="Custom Avatar Preview"
                    className="h-full w-full object-contain"
                  />
                )
              ) : prefs.avatarStyle === "orb" ? (
                <HologramOrb state={previewState} />
              ) : (
                <div className="relative flex h-full w-full items-center justify-center">
                  <ChromaKeyAvatar
                    key={`${prefs.avatarStyle}-${previewState === "speaking" ? "talking" : "idle"}`}
                    src={`/avatars/${prefs.avatarStyle === "male" ? "male" : "female"}_${previewState === "speaking" ? "talking" : "idle"}.mp4`}
                    keyMode={prefs.keyMode}
                    threshold={prefs.threshold}
                    className="h-full w-full object-contain"
                  />
                </div>
              )}
            </div>
          </div>

          <div className="mt-4 space-y-2">
            <div className="text-[11px] font-medium text-muted">
              Test Assistant State Sync
            </div>
            <div className="grid grid-cols-2 gap-2">
              {LIVE_STATES.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => handlePreviewState(st.id)}
                  className={`cursor-pointer rounded-xl border px-3 py-2 text-xs font-medium transition ${
                    previewState === st.id
                      ? "border-accent bg-accent/15 text-ink"
                      : "border-hairline bg-surface-muted/60 text-muted hover:text-ink"
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </Page>
  );
};
