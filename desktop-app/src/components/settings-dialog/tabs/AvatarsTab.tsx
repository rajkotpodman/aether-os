import React, { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { RotateCcw, Upload } from "lucide-react";
import { isRealTauri } from "@/lib/runtime";
import {
  loadAvatarPrefs,
  publishAvatarState,
  saveAvatarPrefs,
  type AvatarGender,
  type AvatarLiveState,
  type AvatarPositionPreset,
  type AvatarPrefs,
} from "@/lib/avatarState";
import { SettingsGroup } from "@/components/ui/SettingsGroup";
import { SettingContainer } from "@/components/ui/SettingContainer";
import { Switch } from "@/components/ui/Switch";
import { Button } from "@/components/ui/Button";

const POSITION_OPTIONS: { id: AvatarPositionPreset; label: string }[] = [
  { id: "bottom-right", label: "Bottom-Right" },
  { id: "bottom-left", label: "Bottom-Left" },
  { id: "top-right", label: "Top-Right" },
  { id: "top-left", label: "Top-Left" },
];

const SIZE_PRESETS: { label: string; px: number }[] = [
  { label: "Small", px: 120 },
  { label: "Medium", px: 180 },
  { label: "Large", px: 240 },
];

const PREVIEW_STATES: { id: AvatarLiveState; label: string }[] = [
  { id: "idle", label: "Idle" },
  { id: "listening", label: "Listening" },
  { id: "thinking", label: "Thinking" },
  { id: "speaking", label: "Speaking" },
];

export const AvatarsTab: React.FC = () => {
  const [prefs, setPrefs] = useState<AvatarPrefs>(() => loadAvatarPrefs());
  const [previewState, setPreviewState] = useState<AvatarLiveState>("idle");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const syncWindow = async (next: AvatarPrefs, resetPos = false) => {
    if (!isRealTauri()) return;
    await invoke("pc_robot_set_avatar_runtime_flags", {
      enabled: next.enabled,
      showOnMinimize: next.showOnMinimize,
      alwaysOnTop: next.alwaysOnTop,
    }).catch(() => {});
    const aspect = 280 / 480;
    await invoke("pc_robot_apply_avatar_window", {
      visible: next.enabled ? undefined : false,
      alwaysOnTop: next.alwaysOnTop,
      width: next.sizePx,
      height: Math.round(next.sizePx / aspect),
      positionPreset: next.positionPreset,
      resetPosition: resetPos,
    }).catch(() => {});
  };

  const update = (patch: Partial<AvatarPrefs>, resetPos = false) => {
    const next = saveAvatarPrefs(patch);
    setPrefs(next);
    void syncWindow(next, resetPos);
    setStatusMsg("Avatar settings saved.");
  };

  const handleUploadCustomAvatar = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        update({ customImageUrl: reader.result });
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="space-y-6">
      <SettingsGroup title="Desktop Avatar Overlay">
        <SettingContainer
          title="Enable Desktop Avatar"
          description="Show a lightweight floating avatar window on your desktop."
          layout="horizontal"
          grouped={true}
        >
          <Switch
            label="Enable Desktop Avatar"
            checked={prefs.enabled}
            onChange={(checked) => update({ enabled: checked })}
          />
        </SettingContainer>

        <SettingContainer
          title="Show Avatar When Main Window Is Minimized"
          description="Keep the floating avatar visible and animated when SpeakoFlow is minimized."
          layout="horizontal"
          grouped={true}
        >
          <Switch
            label="Show Avatar When Main Window Is Minimized"
            checked={prefs.showOnMinimize}
            onChange={(checked) => update({ showOnMinimize: checked })}
            disabled={!prefs.enabled}
          />
        </SettingContainer>

        <SettingContainer
          title="Always On Top"
          description="Keep the avatar overlay above other desktop windows."
          layout="horizontal"
          grouped={true}
        >
          <Switch
            label="Always On Top"
            checked={prefs.alwaysOnTop}
            onChange={(checked) => update({ alwaysOnTop: checked })}
            disabled={!prefs.enabled}
          />
        </SettingContainer>

        <SettingContainer
          title="Lip-Sync / Speaking Animation"
          description="Animate mouth and glow ring when SpeakoFlow is listening, thinking, or speaking."
          layout="horizontal"
          grouped={true}
        >
          <Switch
            label="Lip-Sync / Speaking Animation"
            checked={prefs.lipSyncEnabled}
            onChange={(checked) => update({ lipSyncEnabled: checked })}
            disabled={!prefs.enabled}
          />
        </SettingContainer>
      </SettingsGroup>

      <SettingsGroup title="Appearance & Character">
        <SettingContainer
          title="Avatar Style / Character"
          description="Choose a built-in human video avatar or upload a custom image, SVG, or GIF."
          layout="horizontal"
          grouped={true}
        >
          <div className="flex flex-wrap items-center gap-2">
            {(["female", "male"] as AvatarGender[]).map((g) => (
              <Button
                key={g}
                size="sm"
                variant={
                  !prefs.customImageUrl && prefs.gender === g
                    ? "primary"
                    : "secondary"
                }
                onClick={() => update({ gender: g, customImageUrl: "" })}
              >
                {g === "female" ? "Female" : "Male"}
              </Button>
            ))}
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-strong">
              <Upload className="h-3.5 w-3.5" />
              <span>Upload Custom</span>
              <input
                type="file"
                accept="image/*,.svg,.gif,.png,.webp"
                onChange={handleUploadCustomAvatar}
                className="hidden"
              />
            </label>
            {prefs.customImageUrl && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => update({ customImageUrl: "" })}
              >
                Clear Custom
              </Button>
            )}
          </div>
        </SettingContainer>

        <SettingContainer
          title={`Size (${prefs.sizePx}px)`}
          description="Adjust avatar width (80px–260px) or choose a preset."
          layout="horizontal"
          grouped={true}
        >
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="range"
              min={80}
              max={260}
              step={4}
              value={prefs.sizePx}
              onChange={(e) => update({ sizePx: Number(e.target.value) })}
              className="w-32 accent-accent"
            />
            {SIZE_PRESETS.map((p) => (
              <Button
                key={p.label}
                size="sm"
                variant={
                  Math.abs(prefs.sizePx - p.px) <= 8 ? "primary" : "secondary"
                }
                onClick={() => update({ sizePx: p.px })}
              >
                {p.label}
              </Button>
            ))}
          </div>
        </SettingContainer>

        <SettingContainer
          title={`Opacity (${Math.round(prefs.opacity * 100)}%)`}
          description="Set transparency level from 30% to 100%."
          layout="horizontal"
          grouped={true}
        >
          <input
            type="range"
            min={30}
            max={100}
            step={5}
            value={Math.round(prefs.opacity * 100)}
            onChange={(e) => update({ opacity: Number(e.target.value) / 100 })}
            className="w-44 accent-accent"
          />
        </SettingContainer>
      </SettingsGroup>

      <SettingsGroup title="Position & Preview">
        <SettingContainer
          title="Screen Position Preset"
          description="Snap the avatar to a corner or drag it anywhere on screen."
          layout="horizontal"
          grouped={true}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {POSITION_OPTIONS.map((pos) => (
              <Button
                key={pos.id}
                size="sm"
                variant={
                  prefs.positionPreset === pos.id ? "primary" : "secondary"
                }
                onClick={() => update({ positionPreset: pos.id })}
              >
                {pos.label}
              </Button>
            ))}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => update({ positionPreset: "bottom-right" }, true)}
              title="Reset Position"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Position
            </Button>
          </div>
        </SettingContainer>

        <SettingContainer
          title="Preview Animation"
          description="Test live states and toggle the desktop avatar window."
          layout="horizontal"
          grouped={true}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {PREVIEW_STATES.map((st) => (
              <Button
                key={st.id}
                size="sm"
                variant={previewState === st.id ? "primary" : "secondary"}
                onClick={() => {
                  setPreviewState(st.id);
                  publishAvatarState(st.id);
                  if (isRealTauri()) {
                    void invoke("pc_robot_emit_avatar_state", { state: st.id }).catch(() => {});
                  }
                }}
              >
                {st.label}
              </Button>
            ))}
            {isRealTauri() && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void invoke("pc_robot_toggle_avatar").catch(() => {})}
              >
                Toggle Avatar Window
              </Button>
            )}
          </div>
        </SettingContainer>
      </SettingsGroup>

      {statusMsg && <p className="text-xs text-muted">{statusMsg}</p>}
    </div>
  );
};
