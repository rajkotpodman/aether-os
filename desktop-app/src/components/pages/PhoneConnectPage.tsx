import React, { useCallback, useEffect, useState } from "react";
import {
  Copy,
  Download,
  MonitorSmartphone,
  PhoneCall,
  PhoneIncoming,
  PhoneOff,
  Play,
  RefreshCw,
  RotateCcw,
  Smartphone,
  Square,
  Terminal,
  Trash2,
  Volume2,
} from "lucide-react";
import { toast } from "sonner";
import { Page, PageHeader } from "@/components/ui/Page";
import { SettingsGroup } from "@/components/ui/SettingsGroup";
import { Button } from "@/components/ui/Button";

interface AdbDevice {
  serial: string;
  status: string;
}

interface AudioDevice {
  name: string;
  kind: string;
}

interface PhonePrefs {
  autoConnectPhone: boolean;
  preferredPhoneMode: "bluetooth" | "cable" | "ask";
  autoAnswerDelaySec: number;
  useScrcpy: boolean;
  autoAnswerEnabled: boolean;
  callGreeting: string;
  callVoice: string;
  callAudioRoute: string;
  callAllowScreenCheck: boolean;
  callMaxDurationSec: number;
  callLogTranscript: boolean;
}

interface PhoneStatusResponse {
  bridgeRunning: boolean;
  bridgePid: number | null;
  bridgeLastLog: string;
  scrcpyRunning: boolean;
  lanIp: string;
  wsPort: number;
  wsUrl: string;
  adbDevices: AdbDevice[];
  audioDevices: AudioDevice[];
  prefs: PhonePrefs;
}

interface CallLogEntry {
  timestamp?: string;
  caller?: string;
  duration_sec?: number;
  simulated?: boolean;
  summary?: string;
  transcript?: Array<{ role?: string; text?: string }>;
}

const DEFAULT_PREFS: PhonePrefs = {
  autoConnectPhone: true,
  preferredPhoneMode: "bluetooth",
  autoAnswerDelaySec: 2,
  useScrcpy: false,
  autoAnswerEnabled: true,
  callGreeting: "Hello, this is Jignesh's AI assistant. How can I help you?",
  callVoice: "",
  callAudioRoute: "bluetooth",
  callAllowScreenCheck: true,
  callMaxDurationSec: 180,
  callLogTranscript: true,
};

const PHONE_PREFS_LOCAL_KEY = "aether_phone_prefs_v1";

export const PhoneConnectPage: React.FC = () => {
  const [status, setStatus] = useState<PhoneStatusResponse | null>(null);
  const [prefs, setPrefs] = useState<PhonePrefs>(() => {
    try {
      const raw = window.localStorage.getItem(PHONE_PREFS_LOCAL_KEY);
      if (raw) return { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<PhonePrefs>) };
    } catch {
      // ignore
    }
    return DEFAULT_PREFS;
  });
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const [calls, setCalls] = useState<CallLogEntry[]>([]);
  const [callSearch, setCallSearch] = useState("");
  const [expandedCall, setExpandedCall] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const fetchStatus = useCallback(async () => {
    try {
      const resp = await fetch("/api/phone/status");
      if (!resp.ok) return;
      const data = (await resp.json()) as PhoneStatusResponse;
      setStatus(data);
      if (!prefsLoaded && data.prefs) {
        setPrefs({ ...DEFAULT_PREFS, ...data.prefs });
        setPrefsLoaded(true);
      }
    } catch {
      // Ignore outside Express server
    }
  }, [prefsLoaded]);

  const fetchCalls = useCallback(async () => {
    try {
      const resp = await fetch("/api/phone/calls");
      if (!resp.ok) return;
      const data = (await resp.json()) as { calls?: CallLogEntry[] };
      setCalls(data.calls ?? []);
    } catch {
      // Ignore outside Express server
    }
  }, []);

  useEffect(() => {
    void fetchStatus();
    void fetchCalls();
    const id = window.setInterval(() => {
      void fetchStatus();
    }, 4000);
    return () => window.clearInterval(id);
  }, [fetchStatus, fetchCalls]);

  const handleBridgeAction = async (action: "start" | "stop" | "restart") => {
    setBusy(true);
    try {
      const resp = await fetch("/api/phone/bridge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = (await resp.json()) as { ok?: boolean; error?: string };
      if (!resp.ok || !data.ok) {
        toast.error(data.error || `Failed to ${action} bridge.`);
      } else {
        toast.success(`WebSocket Bridge ${action}ed.`);
      }
      await fetchStatus();
    } finally {
      setBusy(false);
    }
  };

  const handleScrcpyAction = async (action: "start" | "stop") => {
    setBusy(true);
    try {
      const resp = await fetch("/api/phone/scrcpy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = (await resp.json()) as { ok?: boolean; error?: string };
      if (!resp.ok || !data.ok) {
        toast.error(data.error || "scrcpy failed (ensure scrcpy is installed on PATH).");
      } else {
        toast.success(action === "start" ? "Phone screen mirror opened." : "Phone screen mirror closed.");
      }
      await fetchStatus();
    } finally {
      setBusy(false);
    }
  };

  const handleSavePrefs = async (override?: Partial<PhonePrefs>) => {
    const merged = { ...prefs, ...override };
    setPrefs(merged);
    try {
      window.localStorage.setItem(PHONE_PREFS_LOCAL_KEY, JSON.stringify(merged));
    } catch {
      // ignore
    }
    try {
      const resp = await fetch("/api/phone/prefs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(merged),
      });
      if (!resp.ok) {
        toast.info("Saved locally (backend offline).");
        return;
      }
      toast.success("Phone & call preferences saved.");
    } catch {
      toast.info("Saved locally (backend offline).");
    }
  };

  const handleTestGreeting = async () => {
    const text = prefs.callGreeting.trim() || DEFAULT_PREFS.callGreeting;
    try {
      const resp = await fetch("/api/tts/speak", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text,
          voice: prefs.callVoice || "af_heart",
        }),
      });
      const ct = resp.headers.get("content-type") ?? "";
      if (resp.ok && ct.startsWith("audio/")) {
        const blob = await resp.blob();
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audio.onended = () => URL.revokeObjectURL(url);
        await audio.play();
        return;
      }
    } catch {
      // Fall back to browser speechSynthesis
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(new SpeechSynthesisUtterance(text));
    }
  };

  const handleTestCall = async () => {
    const resp = await fetch("/api/phone/test-call", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    if (resp.ok) {
      toast.success("Simulated incoming call logged to logs/calls.jsonl.");
      await fetchCalls();
    } else {
      toast.error("Test call simulation failed.");
    }
  };

  const handleAdbAction = async (action: "answer" | "hangup" | "shell") => {
    const resp = await fetch("/api/phone/adb-action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const data = (await resp.json()) as { ok?: boolean; error?: string };
    if (resp.ok && data.ok) {
      toast.success(`ADB action '${action}' executed.`);
    } else {
      toast.error(data.error || "ADB action failed (connect phone with USB debugging).");
    }
  };

  const handleClearCalls = async () => {
    const resp = await fetch("/api/phone/calls", { method: "DELETE" });
    if (resp.ok) {
      setCalls([]);
      toast.success("Cleared call logs.");
    }
  };

  const handleExportCalls = (fmt: "json" | "txt") => {
    const content =
      fmt === "json"
        ? JSON.stringify(calls, null, 2)
        : calls
            .map(
              (c) =>
                `[${c.timestamp ?? ""}] Caller: ${c.caller ?? "Unknown"} (${c.duration_sec ?? 0}s)\nSummary: ${c.summary ?? ""}\n` +
                (c.transcript ?? []).map((t) => `  ${t.role}: ${t.text}`).join("\n"),
            )
            .join("\n\n");
    const blob = new Blob([content], { type: fmt === "json" ? "application/json" : "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `speakoflow_calls.${fmt}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const wsUrl = status?.wsUrl ?? "ws://127.0.0.1:8765";
  const termuxCmd = `bash android-bridge/termux/install_termux_bridge.sh && python android-bridge/termux/termux_root_call_hook.py --pc-ws ${wsUrl}`;
  const phoneAudioDevices = (status?.audioDevices ?? []).filter((d) => d.kind !== "pc_audio");

  return (
    <Page>
      <PageHeader
        title="Phone & Android Bridge"
        description="Manage Android/iPhone Bluetooth HFP, USB/ADB, scrcpy screen mirroring, WebSocket LAN bridge, and AI call auto-answer."
      />

      {/* 1. Live Connection & Bridge Status */}
      <SettingsGroup title="1. Live Connection & Bridge Status (Auto-refreshes every 4s)">
        <div className="p-4 space-y-4 select-text">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hairline bg-canvas p-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 text-sm font-medium text-ink">
                <Smartphone size={16} />
                <span>PC WebSocket Bridge (pc_ws_bridge.py)</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    status?.bridgeRunning
                      ? "bg-emerald-500/15 text-emerald-500"
                      : "bg-surface-muted text-muted"
                  }`}
                >
                  {status?.bridgeRunning ? `Running (PID ${status.bridgePid ?? "?"})` : "Stopped"}
                </span>
              </div>
              <p className="text-xs text-muted">
                LAN IP: {status?.lanIp ?? "127.0.0.1"} · Port: {status?.wsPort ?? 8765} · URL: {wsUrl}
              </p>
              {status?.bridgeLastLog && (
                <p className="text-[11px] text-muted truncate max-w-xl">{status.bridgeLastLog}</p>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy} onClick={() => void handleBridgeAction("start")}>
                <Play size={13} className="me-1" /> Start
              </Button>
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => void handleBridgeAction("restart")}>
                <RotateCcw size={13} className="me-1" /> Restart
              </Button>
              <Button size="sm" variant="danger" disabled={busy} onClick={() => void handleBridgeAction("stop")}>
                <Square size={13} className="me-1" /> Stop
              </Button>
            </div>
          </div>

          {/* Connected Devices */}
          <div className="rounded-xl border border-hairline bg-canvas p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-ink">
                Connected Phone Detection (Mode: {prefs.preferredPhoneMode.toUpperCase()})
              </div>
              <Button size="sm" variant="secondary" onClick={() => void fetchStatus()}>
                <RefreshCw size={13} className="me-1" /> Refresh Devices
              </Button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
              <div className="rounded-lg border border-hairline bg-surface p-2.5">
                <div className="font-medium text-ink mb-1">ADB Devices</div>
                {status?.adbDevices && status.adbDevices.length > 0 ? (
                  status.adbDevices.map((d) => (
                    <div key={d.serial} className="text-muted">
                      {d.serial} — <span className="text-ink">{d.status}</span>
                    </div>
                  ))
                ) : (
                  <div className="text-muted">No ADB USB/Wi-Fi devices detected.</div>
                )}
              </div>
              <div className="rounded-lg border border-hairline bg-surface p-2.5">
                <div className="font-medium text-ink mb-1">Bluetooth HFP / VB-Cable / USB Audio</div>
                {phoneAudioDevices.length > 0 ? (
                  phoneAudioDevices.map((d) => (
                    <div key={d.name} className="text-muted">
                      [{d.kind}] {d.name}
                    </div>
                  ))
                ) : (
                  <div className="text-muted">No Bluetooth HFP or VB-Cable audio devices detected.</div>
                )}
              </div>
            </div>
          </div>

          {/* Screen Mirroring (scrcpy) */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hairline bg-canvas p-3">
            <div className="flex items-center gap-2 text-xs text-ink">
              <MonitorSmartphone size={16} />
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={prefs.useScrcpy}
                  onChange={(e) => void handleSavePrefs({ useScrcpy: e.target.checked })}
                  className="accent-accent"
                />
                <span className="font-medium">Enable Screen Mirroring (scrcpy)</span>
              </label>
            </div>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={!prefs.useScrcpy || busy}
                onClick={() => void handleScrcpyAction("start")}
              >
                Open Phone Screen
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => void handleScrcpyAction("stop")}
              >
                Disconnect
              </Button>
            </div>
          </div>
        </div>
      </SettingsGroup>

      {/* 2. Phone Link & Audio Preferences */}
      <SettingsGroup title="2. Phone Link & Audio Preferences" className="mt-6">
        <div className="p-4 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="flex items-center gap-2 text-xs text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={prefs.autoConnectPhone}
                onChange={(e) => setPrefs((p) => ({ ...p, autoConnectPhone: e.target.checked }))}
                className="accent-accent"
              />
              <span>Auto-Connect Phone (autoConnectPhone)</span>
            </label>

            <label className="text-xs text-muted space-y-1">
              <span>Preferred Mode</span>
              <select
                value={prefs.preferredPhoneMode}
                onChange={(e) =>
                  setPrefs((p) => ({
                    ...p,
                    preferredPhoneMode: e.target.value as PhonePrefs["preferredPhoneMode"],
                  }))
                }
                className="w-full rounded-lg border border-hairline bg-canvas px-2.5 py-1.5 text-xs text-ink"
              >
                <option value="bluetooth">bluetooth (Hands-Free HFP)</option>
                <option value="cable">cable (USB / VB-Cable)</option>
                <option value="ask">ask (Prompt on Connect)</option>
              </select>
            </label>

            <label className="text-xs text-muted space-y-1">
              <span>Caller Audio Routing</span>
              <select
                value={prefs.callAudioRoute}
                onChange={(e) => setPrefs((p) => ({ ...p, callAudioRoute: e.target.value }))}
                className="w-full rounded-lg border border-hairline bg-canvas px-2.5 py-1.5 text-xs text-ink"
              >
                <option value="bluetooth">Bluetooth HFP</option>
                <option value="vb_cable">VB-Cable Virtual Audio</option>
                <option value="pc_mic">PC Mic / Speakers</option>
              </select>
            </label>
          </div>
          <Button size="sm" onClick={() => void handleSavePrefs()}>
            Save Preferences
          </Button>
        </div>
      </SettingsGroup>

      {/* 3. AI Call Auto-Answer & Greeting */}
      <SettingsGroup title="3. AI Call Auto-Answer & Greeting (call_handler.py)" className="mt-6">
        <div className="p-4 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="flex items-center gap-2 text-xs text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={prefs.autoAnswerEnabled}
                onChange={(e) => setPrefs((p) => ({ ...p, autoAnswerEnabled: e.target.checked }))}
                className="accent-accent"
              />
              <span className="font-medium">AI Call Auto-Answer (Master Toggle)</span>
            </label>

            <div className="text-xs text-muted space-y-1">
              <span>Auto-Answer Delay ({prefs.autoAnswerDelaySec}s, 0–15s)</span>
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={0}
                  max={15}
                  value={prefs.autoAnswerDelaySec}
                  onChange={(e) =>
                    setPrefs((p) => ({ ...p, autoAnswerDelaySec: Number(e.target.value) }))
                  }
                  className="flex-1 accent-accent"
                />
                <input
                  type="number"
                  min={0}
                  max={15}
                  value={prefs.autoAnswerDelaySec}
                  onChange={(e) =>
                    setPrefs((p) => ({ ...p, autoAnswerDelaySec: Number(e.target.value) }))
                  }
                  className="w-16 rounded-lg border border-hairline bg-canvas px-2 py-1 text-xs text-ink"
                />
              </div>
            </div>
          </div>

          <div className="space-y-1 text-xs text-muted">
            <span>Custom Auto-Answer Greeting</span>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={prefs.callGreeting}
                onChange={(e) => setPrefs((p) => ({ ...p, callGreeting: e.target.value }))}
                className="min-w-[240px] flex-1 rounded-lg border border-hairline bg-canvas px-3 py-1.5 text-xs text-ink"
              />
              <Button size="sm" variant="secondary" onClick={() => void handleTestGreeting()}>
                <Volume2 size={13} className="me-1" /> Test Greeting (TTS)
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="text-xs text-muted space-y-1">
              <span>Call Voice Override</span>
              <select
                value={prefs.callVoice}
                onChange={(e) => setPrefs((p) => ({ ...p, callVoice: e.target.value }))}
                className="w-full rounded-lg border border-hairline bg-canvas px-2.5 py-1.5 text-xs text-ink"
              >
                <option value="">Default SpeakoFlow Voice</option>
                <option value="hi-IN-SwaraNeural">Hindi Female (hi-IN-SwaraNeural)</option>
                <option value="hi-IN-MadhurNeural">Hindi Male (hi-IN-MadhurNeural)</option>
                <option value="gu-IN-DhwaniNeural">Gujarati Female (gu-IN-DhwaniNeural)</option>
                <option value="gu-IN-NiranjanNeural">Gujarati Male (gu-IN-NiranjanNeural)</option>
                <option value="af_heart">English Female (af_heart)</option>
              </select>
            </label>

            <label className="text-xs text-muted space-y-1">
              <span>Max Call Duration (sec)</span>
              <input
                type="number"
                min={30}
                max={1800}
                value={prefs.callMaxDurationSec}
                onChange={(e) =>
                  setPrefs((p) => ({ ...p, callMaxDurationSec: Number(e.target.value) }))
                }
                className="w-full rounded-lg border border-hairline bg-canvas px-2.5 py-1.5 text-xs text-ink"
              />
            </label>

            <div className="flex flex-col justify-end gap-1.5 text-xs text-ink">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={prefs.callAllowScreenCheck}
                  onChange={(e) =>
                    setPrefs((p) => ({ ...p, callAllowScreenCheck: e.target.checked }))
                  }
                  className="accent-accent"
                />
                <span>Allow PC screen/file check during calls</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={prefs.callLogTranscript}
                  onChange={(e) =>
                    setPrefs((p) => ({ ...p, callLogTranscript: e.target.checked }))
                  }
                  className="accent-accent"
                />
                <span>Log transcript to logs/calls.jsonl</span>
              </label>
            </div>
          </div>

          <Button size="sm" onClick={() => void handleSavePrefs()}>
            Save Call Settings
          </Button>
        </div>
      </SettingsGroup>

      {/* 4. Quick Actions & Termux / Kotlin Setup Helper */}
      <SettingsGroup title="4. Quick Actions & Termux / Kotlin Setup Helper" className="mt-6">
        <div className="p-4 space-y-3 select-text">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-muted">PC LAN WebSocket URL:</span>
            <code className="rounded bg-canvas px-2 py-1 text-ink border border-hairline">{wsUrl}</code>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                void navigator.clipboard?.writeText(wsUrl);
                toast.success("Copied WebSocket URL.");
              }}
            >
              <Copy size={12} className="me-1" /> Copy URL
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                void navigator.clipboard?.writeText(termuxCmd);
                toast.success("Copied Termux install & hook command.");
              }}
            >
              <Copy size={12} className="me-1" /> Copy Termux Command
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void handleTestCall()}>
              <PhoneIncoming size={13} className="me-1" /> Test Incoming Call Simulation
            </Button>
            <Button size="sm" variant="secondary" onClick={() => void handleAdbAction("answer")}>
              <PhoneCall size={13} className="me-1" /> Answer (ADB)
            </Button>
            <Button size="sm" variant="danger" onClick={() => void handleAdbAction("hangup")}>
              <PhoneOff size={13} className="me-1" /> Hang Up (ADB)
            </Button>
            <Button size="sm" variant="secondary" onClick={() => void handleAdbAction("shell")}>
              <Terminal size={13} className="me-1" /> Open ADB Shell
            </Button>
          </div>
        </div>
      </SettingsGroup>

      {/* 5. Call Transcripts & Summaries Viewer */}
      <SettingsGroup title="5. Call Transcripts & Summaries (logs/calls.jsonl)" className="mt-6">
        <div className="p-4 space-y-3 select-text">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={callSearch}
              onChange={(e) => setCallSearch(e.target.value)}
              placeholder="Search caller or transcript…"
              className="min-w-[180px] flex-1 rounded-lg border border-hairline bg-canvas px-2.5 py-1.5 text-xs text-ink"
            />
            <Button size="sm" variant="secondary" onClick={() => void fetchCalls()}>
              <RefreshCw size={13} className="me-1" /> Refresh
            </Button>
            <Button size="sm" variant="secondary" onClick={() => handleExportCalls("json")}>
              <Download size={13} className="me-1" /> Export JSON
            </Button>
            <Button size="sm" variant="secondary" onClick={() => handleExportCalls("txt")}>
              <Download size={13} className="me-1" /> Export TXT
            </Button>
            <Button size="sm" variant="danger" onClick={() => void handleClearCalls()}>
              <Trash2 size={13} className="me-1" /> Clear Logs
            </Button>
          </div>

          {calls.length === 0 ? (
            <p className="text-xs text-muted">
              No calls logged yet. Click "Test Incoming Call Simulation" above to verify logging.
            </p>
          ) : (
            <div className="space-y-2">
              {calls
                .filter((c) => {
                  const q = callSearch.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    (c.caller ?? "").toLowerCase().includes(q) ||
                    (c.summary ?? "").toLowerCase().includes(q) ||
                    JSON.stringify(c.transcript ?? []).toLowerCase().includes(q)
                  );
                })
                .map((c, idx) => (
                <div key={idx} className="rounded-xl border border-hairline bg-canvas p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-medium text-ink">
                      {c.caller ?? "Unknown"} · {c.duration_sec ?? 0}s{" "}
                      {c.simulated ? "(Simulated)" : ""}
                    </div>
                    <div className="flex items-center gap-2 text-muted">
                      <span>{c.timestamp ?? ""}</span>
                      <button
                        type="button"
                        onClick={() => setExpandedCall(expandedCall === idx ? null : idx)}
                        className="text-accent hover:underline cursor-pointer"
                      >
                        {expandedCall === idx ? "Hide Transcript" : "View Transcript"}
                      </button>
                    </div>
                  </div>
                  {c.summary && <p className="mt-1 text-muted">{c.summary}</p>}
                  {expandedCall === idx && c.transcript && (
                    <div className="mt-2 space-y-1 border-t border-hairline pt-2">
                      {c.transcript.map((line, li) => (
                        <div key={li} className="text-ink">
                          <span className="font-semibold">{line.role}:</span> {line.text}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </SettingsGroup>
    </Page>
  );
};
