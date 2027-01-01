import React, { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Bot,
  Command,
  Cpu,
  EyeOff,
  History,
  KeyRound,
  Moon,
  OctagonAlert,
  Search,
  Smartphone,
  Sparkles,
  Sun,
  Terminal,
} from "lucide-react";
import { isRealTauri } from "@/lib/runtime";
import { useNavigation, type PageId } from "./navigation";
import { useSettings } from "@/hooks/useSettings";
import { applyThemePreference, resolveTheme, type ThemePreference } from "@/lib/theme";
import { loadAvatarPrefs, saveAvatarPrefs } from "@/lib/avatarState";
import { toast } from "sonner";

interface PaletteAction {
  id: string;
  label: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  keywords: string;
  run: () => void | Promise<void>;
}

export const CommandPalette: React.FC<{
  open: boolean;
  onClose: () => void;
}> = ({ open, onClose }) => {
  const realTauri = isRealTauri();
  const { navigateRoot, openSettings } = useNavigation();
  const { settings, updateSetting } = useSettings();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);

  const themePref = (settings?.theme ?? "dark") as ThemePreference;
  const resolvedTheme = resolveTheme(themePref);

  const actions = useMemo<PaletteAction[]>(() => {
    const go = (page: PageId) => () => {
      navigateRoot(page);
      onClose();
    };
    return [
      {
        id: "nav-command",
        label: "Command Center",
        subtitle: "Live Talk, Chat, and Mission Execution Timeline",
        icon: Terminal,
        keywords: "home chat voice talk command",
        run: go("command"),
      },
      {
        id: "nav-models",
        label: "Model Hub",
        subtitle: "Local STT/TTS/LLM models & Import Local Model File",
        icon: Cpu,
        keywords: "models whisper kokoro huggingface import",
        run: go("models"),
      },
      {
        id: "nav-autonomous",
        label: "Autonomous Studio",
        subtitle: "Agent Controls, Skills, Replay, and Watchers",
        icon: Bot,
        keywords: "agent robot skills replay watcher",
        run: go("autonomous"),
      },
      {
        id: "nav-avatar",
        label: "Avatar Stage",
        subtitle: "Floating Desktop Avatar Studio & Controls",
        icon: Sparkles,
        keywords: "avatar orb chroma hologram overlay",
        run: go("avatar"),
      },
      {
        id: "nav-phone",
        label: "Phone Bridge",
        subtitle: "Android Bluetooth/ADB/WebSocket Call Copilot",
        icon: Smartphone,
        keywords: "phone android bluetooth adb call",
        run: go("phone"),
      },
      {
        id: "nav-memory",
        label: "Memory & Meetings",
        subtitle: "History, Dictation, AI Cleanup, Dictionary, Insights",
        icon: History,
        keywords: "memory meetings history cleanup dictionary insights",
        run: go("memory"),
      },
      {
        id: "nav-settings",
        label: "Settings & Vault",
        subtitle: "4-Stage Pipeline & API Keys in OS Keychain",
        icon: KeyRound,
        keywords: "settings vault api keys groq openai keychain",
        run: go("settings"),
      },
      {
        id: "act-theme",
        label:
          resolvedTheme === "dark"
            ? "Switch to Crisp Light Theme"
            : "Switch to Obsidian Dark Theme",
        subtitle: "Toggle global Spatial Glass appearance",
        icon: resolvedTheme === "dark" ? Sun : Moon,
        keywords: "theme dark light obsidian crisp",
        run: () => {
          const next: ThemePreference = resolvedTheme === "dark" ? "light" : "dark";
          applyThemePreference(next);
          void updateSetting("theme", next);
          onClose();
        },
      },
      {
        id: "act-avatar",
        label: "Toggle Floating Avatar",
        subtitle: "Show or hide the always-on-top desktop avatar",
        icon: Sparkles,
        keywords: "avatar toggle show hide floating",
        run: async () => {
          if (realTauri) {
            await invoke("pc_robot_toggle_avatar").catch(() => {});
          } else {
            const cur = loadAvatarPrefs().enabled;
            saveAvatarPrefs({ enabled: !cur });
          }
          onClose();
        },
      },
      {
        id: "act-stealth",
        label: "Toggle Stealth Mode",
        subtitle: "Hide AetherOS & Avatar from Zoom, Teams, Meet & OBS",
        icon: EyeOff,
        keywords: "stealth screen share hide obs zoom teams",
        run: async () => {
          const next = !loadAvatarPrefs().stealthMode;
          saveAvatarPrefs({ stealthMode: next });
          if (realTauri) {
            await invoke("set_stealth_mode", { windowLabel: "main", enabled: next }).catch(() => {});
            await invoke("set_stealth_mode", { windowLabel: "avatar", enabled: next }).catch(() => {});
          }
          toast.success(next ? "Stealth Mode enabled" : "Stealth Mode disabled");
          onClose();
        },
      },
      {
        id: "act-stop",
        label: "Emergency Stop (Ctrl+Shift+X)",
        subtitle: "Halt all autonomous agent actions immediately",
        icon: OctagonAlert,
        keywords: "stop kill switch emergency halt",
        run: async () => {
          if (realTauri) {
            await invoke("pc_robot_trigger_kill_switch").catch(() => {});
          }
          toast.warning("Emergency Stop triggered");
          onClose();
        },
      },
      {
        id: "act-prefs",
        label: "Open Advanced Preferences Dialog",
        subtitle: "Audio devices, shortcuts, privacy & debug",
        icon: Command,
        keywords: "preferences dialog shortcuts audio",
        run: () => {
          openSettings("general");
          onClose();
        },
      },
    ];
  }, [navigateRoot, onClose, openSettings, realTauri, resolvedTheme, updateSetting]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter(
      (a) =>
        a.label.toLowerCase().includes(q) ||
        a.subtitle.toLowerCase().includes(q) ||
        a.keywords.toLowerCase().includes(q),
    );
  }, [actions, query]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setSelected(0);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelected((s) => (filtered.length ? (s + 1) % filtered.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelected((s) =>
          filtered.length ? (s - 1 + filtered.length) % filtered.length : 0,
        );
      } else if (e.key === "Enter" && filtered[selected]) {
        e.preventDefault();
        void filtered[selected].run();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [filtered, onClose, open, selected]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 pt-[12vh] backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="spatial-glass w-full max-w-xl overflow-hidden rounded-2xl shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-hairline px-4 py-3">
          <Search className="h-4 w-4 text-muted" />
          <input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelected(0);
            }}
            placeholder="Jump to workspace, toggle theme, stealth, avatar…"
            className="w-full bg-transparent text-sm text-ink placeholder:text-muted focus:outline-none"
          />
          <kbd className="rounded bg-surface-strong px-1.5 py-0.5 text-[10px] font-mono text-muted">
            ESC
          </kbd>
        </div>
        <div className="max-h-80 overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-muted">
              No matching commands
            </div>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const active = idx === selected;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setSelected(idx)}
                  onClick={() => void item.run()}
                  className={`flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-start transition ${
                    active
                      ? "bg-accent/15 text-ink"
                      : "text-body hover:bg-surface-strong/60"
                  }`}
                >
                  <div
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                      active
                        ? "border-accent/40 bg-accent/15 text-accent"
                        : "border-hairline bg-surface-strong/50 text-muted"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-ink">
                      {item.label}
                    </div>
                    <div className="truncate text-xs text-muted">
                      {item.subtitle}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
