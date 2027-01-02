import React, { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  Command,
  Cpu,
  Eye,
  EyeOff,
  Moon,
  OctagonAlert,
  Sparkles,
  Sun,
  Wifi,
  WifiOff,
} from "lucide-react";
import { toast } from "sonner";
import { isRealTauri } from "@/lib/runtime";
import { loadAvatarPrefs, saveAvatarPrefs } from "@/lib/avatarState";
import type { HardwareProfile } from "@/lib/hardwareFit";
import { loadAgentPersona, type AgentPersona } from "@/lib/agentSafety";
import {
  loadLiveTalkPrefs,
  saveLiveTalkPrefs,
  type LanguageLock,
} from "@/lib/liveTalkEngine";
import { useModelSlots } from "./useModelSlots";
import { useSettings } from "@/hooks/useSettings";
import { applyThemePreference, resolveTheme, type ThemePreference } from "@/lib/theme";

interface ConnectivityStatus {
  status: string;
  reason: string;
  backend_running: boolean;
  has_api_keys: boolean;
  ollama_reachable: boolean;
}

export interface TelemetryStripProps {
  onOpenCommandPalette: () => void;
}

export const TelemetryStrip: React.FC<TelemetryStripProps> = ({
  onOpenCommandPalette,
}) => {
  const realTauri = isRealTauri();
  const slots = useModelSlots();
  const { settings, updateSetting } = useSettings();
  const [conn, setConn] = useState<ConnectivityStatus>({
    status: "LOCAL",
    reason: "Checking local runtime & API readiness…",
    backend_running: false,
    has_api_keys: false,
    ollama_reachable: false,
  });
  const [stealth, setStealth] = useState<boolean>(() => loadAvatarPrefs().stealthMode);
  const [avatarVisible, setAvatarVisible] = useState<boolean>(() => loadAvatarPrefs().enabled);
  const [halted, setHalted] = useState(false);
  const [langLock, setLangLock] = useState<LanguageLock>(
    () => loadLiveTalkPrefs().languageLock,
  );
  const [hw, setHw] = useState<HardwareProfile | null>(null);
  const [persona, setPersona] = useState<AgentPersona>(() => loadAgentPersona());
  const [customLanguages, setCustomLanguages] = useState<
    Array<{ id: string; name: string; locale: string }>
  >([]);

  useEffect(() => {
    const loadLangs = async () => {
      try {
        const r = await fetch("/api/registry");
        if (!r.ok) return;
        const d = (await r.json()) as {
          registry?: { customLanguages?: Array<{ id: string; name: string; locale: string }> };
        };
        const list = d.registry?.customLanguages ?? [];
        setCustomLanguages(list);
        const cur = loadLiveTalkPrefs().languageLock;
        if (
          cur !== "auto" &&
          cur !== "en" &&
          cur !== "hi" &&
          cur !== "gu" &&
          !list.some((l) => l.id === cur)
        ) {
          const reset = saveLiveTalkPrefs({ languageLock: "auto" });
          setLangLock(reset.languageLock);
        }
      } catch {
        // ignore
      }
    };
    void loadLangs();
    const onRegUpdate = () => void loadLangs();
    window.addEventListener("aether:registry-updated", onRegUpdate);
    return () => window.removeEventListener("aether:registry-updated", onRegUpdate);
  }, []);

  useEffect(() => {
    const onPersona = (ev: Event) => {
      const p = (ev as CustomEvent<AgentPersona>).detail;
      if (p) setPersona(p);
    };
    window.addEventListener("aether:agent-persona", onPersona);
    return () => window.removeEventListener("aether:agent-persona", onPersona);
  }, []);

  useEffect(() => {
    let active = true;
    const loadHw = async () => {
      try {
        const r = await fetch("/api/hardware/live");
        if (r.ok && active) {
          setHw((await r.json()) as HardwareProfile);
        }
      } catch {
        // ignore if offline
      }
    };
    void loadHw();
    const id = window.setInterval(() => void loadHw(), 15000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, []);

  useEffect(() => {
    const onPrefs = (ev: Event) => {
      const detail = (ev as CustomEvent<{ languageLock?: LanguageLock }>).detail;
      if (detail?.languageLock) setLangLock(detail.languageLock);
    };
    window.addEventListener("aether:live-talk-prefs", onPrefs);
    return () => window.removeEventListener("aether:live-talk-prefs", onPrefs);
  }, []);

  const themePref = (settings?.theme ?? "dark") as ThemePreference;
  const resolvedTheme = resolveTheme(themePref);

  // Poll connectivity status
  useEffect(() => {
    let active = true;
    const check = async () => {
      if (realTauri) {
        try {
          const res = await invoke<ConnectivityStatus>("pc_robot_get_connectivity_status");
          if (active && res) setConn(res);
        } catch {
          // ignore
        }
        try {
          const h = await invoke<boolean>("pc_robot_kill_switch_status");
          if (active) setHalted(Boolean(h));
        } catch {
          // ignore
        }
      } else {
        try {
          const r = await fetch("/api/voice/status");
          if (r.ok && active) {
            setConn({
              status: "ONLINE",
              reason: "Local Express voice server is running on port 3000.",
              backend_running: true,
              has_api_keys: true,
              ollama_reachable: false,
            });
          } else if (active) {
            setConn({
              status: "LOCAL",
              reason: "Start local backend server (npm run dev / server.ts) for full voice & web tools.",
              backend_running: false,
              has_api_keys: false,
              ollama_reachable: false,
            });
          }
        } catch {
          if (active) {
            setConn({
              status: "LOCAL",
              reason: "Backend stopped. Run server.ts or add API keys in Settings & Vault.",
              backend_running: false,
              has_api_keys: false,
              ollama_reachable: false,
            });
          }
        }
      }
    };
    void check();
    const id = window.setInterval(() => void check(), 8000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [realTauri]);

  // Listen for stealth mode changes from tray or Avatar Stage
  useEffect(() => {
    if (!realTauri) return;
    const unlisten = listen<{ window_label: string; enabled: boolean }>(
      "aether-stealth-changed",
      (ev) => {
        if (ev.payload) {
          setStealth(Boolean(ev.payload.enabled));
        }
      },
    );
    return () => {
      void unlisten.then((fn) => fn());
    };
  }, [realTauri]);

  const handleToggleStealth = async () => {
    const next = !stealth;
    setStealth(next);
    saveAvatarPrefs({ stealthMode: next });
    if (realTauri) {
      try {
        await invoke("set_stealth_mode", { windowLabel: "main", enabled: next });
        await invoke("set_stealth_mode", { windowLabel: "avatar", enabled: next }).catch(() => {});
        toast.success(
          next
            ? "Stealth Mode ON — Hidden from Zoom, Teams, Meet & OBS"
            : "Stealth Mode OFF — Visible to screen capture",
        );
      } catch (e) {
        toast.error(`Stealth Mode failed: ${String(e)}`);
      }
    } else {
      toast.info(next ? "Stealth Mode ON (preview)" : "Stealth Mode OFF (preview)");
    }
  };

  const handleToggleAvatar = async () => {
    if (realTauri) {
      try {
        const visible = await invoke<boolean>("pc_robot_toggle_avatar");
        setAvatarVisible(Boolean(visible));
        saveAvatarPrefs({ enabled: Boolean(visible) });
        return;
      } catch {
        // fallback
      }
    }
    const next = !avatarVisible;
    setAvatarVisible(next);
    saveAvatarPrefs({ enabled: next });
    window.dispatchEvent(
      new CustomEvent("aether:preview-toggle-avatar", { detail: { visible: next } }),
    );
  };

  const handleEmergencyStop = async () => {
    const next = !halted;
    setHalted(next);
    if (realTauri) {
      await invoke(
        next ? "pc_robot_trigger_kill_switch" : "pc_robot_reset_kill_switch",
      ).catch(() => {});
      await invoke("pc_robot_emit_avatar_state", {
        state: next ? "USER_CONTROL" : "idle",
      }).catch(() => {});
    }
    toast[next ? "warning" : "success"](
      next
        ? "Emergency Stop Engaged — Autonomous actions halted"
        : "Autonomous Engine Resumed",
    );
  };

  const handleToggleTheme = () => {
    const next: ThemePreference = resolvedTheme === "dark" ? "light" : "dark";
    applyThemePreference(next);
    void updateSetting("theme", next);
  };

  const statusTone =
    conn.status === "ONLINE"
      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
      : conn.status === "API READY"
        ? "border-sky-500/30 bg-sky-500/10 text-sky-400"
        : "border-amber-500/30 bg-amber-500/10 text-amber-400";

  const sttName = slots.stt.modelLabel ?? "No STT";
  const llmName = slots.assistant.modelLabel ?? "No LLM";
  const voiceName = slots.voice.modelLabel ?? "System Voice";

  return (
    <header className="spatial-telemetry-bar z-20 flex h-11 shrink-0 items-center justify-between gap-3 px-4 select-none">
      {/* Left: Connection Pill + Active Pipeline Badge */}
      <div className="flex min-w-0 items-center gap-2.5">
        <div
          title={
            conn.backend_running
              ? conn.reason
              : `${conn.reason} — Tip: Run 'npm run dev' or start AetherOS backend to enable local voice tools.`
          }
          className={`flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold tracking-wider ${statusTone}`}
        >
          {conn.backend_running || conn.has_api_keys ? (
            <Wifi className="h-3 w-3" />
          ) : (
            <WifiOff className="h-3 w-3" />
          )}
          <span>{conn.status}</span>
        </div>

        <div className="hidden items-center gap-1.5 truncate rounded-full border border-hairline bg-surface/60 px-3 py-1 text-[11px] text-muted md:flex">
          <span className="font-medium text-ink">{sttName}</span>
          <span className="opacity-40">·</span>
          <span className="truncate max-w-[120px]">{llmName}</span>
          <span className="opacity-40">·</span>
          <span className="truncate max-w-[100px]">{voiceName}</span>
        </div>

        {hw && (
          <div
            title={`${hw.tierLabel} · ${hw.cpuModel} · ${hw.gpuName}`}
            className="hidden items-center gap-1.5 rounded-full border border-hairline bg-surface/60 px-2.5 py-1 text-[11px] text-muted xl:flex"
          >
            <Cpu className="h-3 w-3 text-accent" />
            <span className="font-mono text-ink">
              {Math.round(hw.totalRamGb)}G RAM
            </span>
            <span className="opacity-40">·</span>
            <span className="font-mono">
              {hw.vramGb > 0 ? `${hw.vramGb}G VRAM` : "CPU"}
            </span>
          </div>
        )}

        <span
          title="Active Agent Safety Persona (configure in Autonomous Studio)"
          className="hidden rounded-full border border-hairline bg-surface/60 px-2.5 py-1 text-[11px] font-medium text-muted lg:inline-flex"
        >
          {persona === "voice_chat_only"
            ? "Voice Only"
            : persona === "office_helper"
              ? "Office Helper"
              : "Autonomous"}
        </span>
      </div>

      {/* Right: Quick Command Palette, Language Lock, Theme, Stealth, Avatar, Emergency Stop */}
      <div className="flex shrink-0 items-center gap-1.5">
        <select
          aria-label="Language Lock"
          data-testid="telemetry-language-lock"
          title="Persistent Language Lock (Auto / English / Hindi / Gujarati / Custom)"
          value={langLock}
          onChange={(e) => {
            const next = saveLiveTalkPrefs({
              languageLock: e.target.value as LanguageLock,
            });
            setLangLock(next.languageLock);
          }}
          className="h-7 cursor-pointer rounded-lg border border-hairline bg-surface/60 px-2 text-[11px] font-medium text-ink focus:border-accent focus:outline-none"
        >
          <option value="auto">Lang: Auto</option>
          <option value="en">Lang: EN</option>
          <option value="hi">Lang: HI</option>
          <option value="gu">Lang: GU</option>
          {customLanguages.map((cl) => (
            <option key={cl.id} value={cl.id}>
              Lang: {cl.name}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={onOpenCommandPalette}
          title="Open Command Palette (Ctrl+K)"
          className="flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border border-hairline bg-surface/60 px-2.5 text-xs text-muted transition hover:border-hairline-strong hover:text-ink"
        >
          <Command className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Palette</span>
          <kbd className="rounded bg-surface-strong px-1 py-0.5 text-[10px] font-mono text-muted">
            Ctrl+K
          </kbd>
        </button>

        <button
          type="button"
          onClick={handleToggleTheme}
          title={
            resolvedTheme === "dark"
              ? "Switch to Crisp Light"
              : "Switch to Obsidian Dark"
          }
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-hairline bg-surface/60 text-muted transition hover:border-hairline-strong hover:text-ink"
        >
          {resolvedTheme === "dark" ? (
            <Sun className="h-3.5 w-3.5" />
          ) : (
            <Moon className="h-3.5 w-3.5" />
          )}
        </button>

        <button
          type="button"
          onClick={() => void handleToggleStealth()}
          title="Stealth Mode: Hide AetherOS & Avatar from Zoom/Teams/Meet/OBS screen shares"
          className={`flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition ${
            stealth
              ? "border-cyan-400/50 bg-cyan-500/15 text-cyan-300"
              : "border-hairline bg-surface/60 text-muted hover:border-hairline-strong hover:text-ink"
          }`}
        >
          {stealth ? (
            <EyeOff className="h-3.5 w-3.5" />
          ) : (
            <Eye className="h-3.5 w-3.5" />
          )}
          <span className="hidden lg:inline">
            {stealth ? "Stealth ON" : "Stealth"}
          </span>
        </button>

        <button
          type="button"
          onClick={() => void handleToggleAvatar()}
          title="Show or hide Floating Desktop Avatar"
          className={`flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition ${
            avatarVisible
              ? "border-accent/40 bg-accent/12 text-accent"
              : "border-hairline bg-surface/60 text-muted hover:border-hairline-strong hover:text-ink"
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span className="hidden lg:inline">Avatar</span>
        </button>

        <button
          type="button"
          onClick={() => void handleEmergencyStop()}
          title="Emergency Stop (Ctrl+Shift+X)"
          className={`flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition ${
            halted
              ? "border-amber-400/50 bg-amber-500/20 text-amber-300"
              : "border-rose-500/35 bg-rose-500/12 text-rose-400 hover:bg-rose-500/20"
          }`}
        >
          <OctagonAlert className="h-3.5 w-3.5" />
          <span>{halted ? "RESUME" : "STOP · Ctrl+Shift+X"}</span>
        </button>
      </div>
    </header>
  );
};
