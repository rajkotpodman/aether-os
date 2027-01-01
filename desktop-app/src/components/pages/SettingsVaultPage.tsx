import React, { useState } from "react";
import {
  Cpu,
  KeyRound,
  Moon,
  Sliders,
  Sun,
  Volume2,
} from "lucide-react";
import { useSettings } from "@/hooks/useSettings";
import { useModelSlots } from "@/components/shell/useModelSlots";
import { useNavigation } from "@/components/shell/navigation";
import { CustomAiProvidersCard } from "./CustomAiProvidersCard";
import { applyThemePreference, resolveTheme, type ThemePreference } from "@/lib/theme";
import { Page, PageHeader } from "@/components/ui/Page";

export const SettingsVaultPage: React.FC = () => {
  const { settings, updateSetting } = useSettings();
  const slots = useModelSlots();
  const { openModelSlot, openSettings } = useNavigation();
  const [vaultTab, setVaultTab] = useState<"pipeline" | "keys" | "appearance">(
    "pipeline",
  );

  const themePref = (settings?.theme ?? "dark") as ThemePreference;
  const resolved = resolveTheme(themePref);

  const setTheme = (next: ThemePreference) => {
    applyThemePreference(next);
    void updateSetting("theme", next);
  };

  return (
    <Page>
      <PageHeader
        title="Settings & Vault"
        description="Unified 4-stage voice & intelligence pipeline, OS Keychain API keys, and system preferences."
        actions={
          <button
            type="button"
            onClick={() => openSettings("general")}
            className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-hairline bg-surface px-3 py-1.5 text-xs font-medium text-ink transition hover:border-hairline-strong"
          >
            <Sliders className="h-3.5 w-3.5" />
            All Preferences
          </button>
        }
      />

      {/* Segmented Bar */}
      <div className="mb-6 flex flex-wrap items-center gap-1.5 rounded-2xl border border-hairline bg-surface-muted p-1.5 w-fit">
        <button
          type="button"
          onClick={() => setVaultTab("pipeline")}
          className={`flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-medium transition ${
            vaultTab === "pipeline"
              ? "bg-surface text-ink shadow-sm"
              : "text-muted hover:text-ink"
          }`}
        >
          <Cpu className="h-3.5 w-3.5" />
          4-Stage Pipeline
        </button>
        <button
          type="button"
          onClick={() => setVaultTab("keys")}
          className={`flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-medium transition ${
            vaultTab === "keys"
              ? "bg-surface text-ink shadow-sm"
              : "text-muted hover:text-ink"
          }`}
        >
          <KeyRound className="h-3.5 w-3.5" />
          API Keys & Vault
        </button>
        <button
          type="button"
          onClick={() => setVaultTab("appearance")}
          className={`flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-medium transition ${
            vaultTab === "appearance"
              ? "bg-surface text-ink shadow-sm"
              : "text-muted hover:text-ink"
          }`}
        >
          {resolved === "dark" ? (
            <Moon className="h-3.5 w-3.5" />
          ) : (
            <Sun className="h-3.5 w-3.5" />
          )}
          Theme & Audio
        </button>
      </div>

      {vaultTab === "pipeline" && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {(
            [
              {
                slot: "stt" as const,
                title: "1. Speech-to-Text (STT)",
                desc: "Captures microphone & dictation audio locally or via cloud Whisper.",
              },
              {
                slot: "cleanup" as const,
                title: "2. AI Text Cleanup",
                desc: "Polishes raw transcripts with grammar, punctuation, and tone rules.",
              },
              {
                slot: "assistant" as const,
                title: "3. Assistant Brain (LLM)",
                desc: "Drives Live Talk, Chat, Screen Reasoning, and PC-Robot actions.",
              },
              {
                slot: "voice" as const,
                title: "4. Neural Voice (TTS)",
                desc: "Speaks replies aloud with Kokoro ONNX, System Voice, or Cloud TTS.",
              },
            ] as const
          ).map((stage) => {
            const info = slots[stage.slot];
            return (
              <div
                key={stage.slot}
                className="spatial-glass flex flex-col justify-between rounded-2xl p-5"
              >
                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-ink">
                      {stage.title}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        info.ready
                          ? "bg-emerald-500/15 text-emerald-400"
                          : "bg-amber-500/15 text-amber-400"
                      }`}
                    >
                      {info.ready ? "READY" : "SETUP"}
                    </span>
                  </div>
                  <p className="mb-3 text-xs text-muted">{stage.desc}</p>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-xl border border-hairline bg-surface-muted/70 px-3 py-2 text-xs">
                  <span className="truncate font-medium text-ink">
                    {info.modelLabel ?? "Not configured"}
                  </span>
                  <button
                    type="button"
                    onClick={() => openModelSlot(stage.slot)}
                    className="shrink-0 cursor-pointer font-medium text-accent hover:underline"
                  >
                    Configure →
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {vaultTab === "keys" && (
        <div className="space-y-4">
          <div className="spatial-glass rounded-2xl p-5">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-ink">
              <KeyRound className="h-4 w-4 text-accent" />
              OS Keychain Vault
            </div>
            <p className="mb-4 text-xs text-muted">
              API keys are stored securely in your operating system credential
              vault (Windows Credential Manager / macOS Keychain / Linux Secret
              Service) — never in plain text settings files.
            </p>
            <CustomAiProvidersCard />
          </div>
        </div>
      )}

      {vaultTab === "appearance" && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="spatial-glass space-y-4 rounded-2xl p-5">
            <h2 className="text-sm font-semibold text-ink">
              Spatial Glass Theme
            </h2>
            <p className="text-xs text-muted">
              Choose between Obsidian Dark (default), Crisp Light, or follow your OS.
            </p>
            <div className="grid grid-cols-3 gap-2">
              {(["dark", "light", "system"] as ThemePreference[]).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setTheme(opt)}
                  className={`cursor-pointer rounded-xl border px-3 py-2.5 text-xs font-medium capitalize transition ${
                    themePref === opt
                      ? "border-accent bg-accent/15 text-ink"
                      : "border-hairline bg-surface-muted/60 text-muted hover:text-ink"
                  }`}
                >
                  {opt === "dark"
                    ? "Obsidian Dark"
                    : opt === "light"
                      ? "Crisp Light"
                      : "System"}
                </button>
              ))}
            </div>
          </div>

          <div className="spatial-glass space-y-4 rounded-2xl p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
              <Volume2 className="h-4 w-4 text-accent" />
              Audio, Shortcuts & Privacy
            </h2>
            <p className="text-xs text-muted">
              Fine-tune microphone selection, push-to-talk hotkeys, and telemetry.
            </p>
            <div className="flex flex-wrap gap-2">
              {(["audio", "shortcuts", "dictation", "privacy"] as const).map(
                (t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => openSettings(t)}
                    className="cursor-pointer rounded-xl border border-hairline bg-surface-strong/70 px-3 py-1.5 text-xs font-medium capitalize text-ink transition hover:border-accent/40"
                  >
                    {t} Settings →
                  </button>
                ),
              )}
            </div>
          </div>
        </div>
      )}
    </Page>
  );
};
