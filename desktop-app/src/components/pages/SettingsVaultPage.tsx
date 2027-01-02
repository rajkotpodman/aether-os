import React, { useEffect, useState } from "react";
import {
  Copy,
  Cpu,
  Download,
  KeyRound,
  Moon,
  Server,
  Sliders,
  Sun,
  Upload,
  Volume2,
} from "lucide-react";
import { toast } from "sonner";
import { loadGatewayPrefs, saveGatewayPrefs } from "@/lib/openaiGateway";
import { GROQ_ACTIVE_CHAT_MODELS, GROQ_DEFAULT_FAST_MODEL } from "@/lib/groqModels";
import { useSettings } from "@/hooks/useSettings";
import { useModelSlots } from "@/components/shell/useModelSlots";
import { useNavigation } from "@/components/shell/navigation";
import { CustomAiProvidersCard } from "./CustomAiProvidersCard";
import { CustomApiManagerCard } from "./models/CustomApiManagerCard";
import { applyThemePreference, resolveTheme, type ThemePreference } from "@/lib/theme";
import { Page, PageHeader } from "@/components/ui/Page";

export const SettingsVaultPage: React.FC = () => {
  const { settings, updateSetting } = useSettings();
  const slots = useModelSlots();
  const { openModelSlot, openSettings } = useNavigation();
  const [vaultTab, setVaultTab] = useState<"pipeline" | "keys" | "appearance">(
    "pipeline",
  );
  const [gwPrefs, setGwPrefs] = useState(() => loadGatewayPrefs());
  const [gwRunning, setGwRunning] = useState(false);
  const [groqKeyInput, setGroqKeyInput] = useState("");
  const [groqModel, setGroqModel] = useState(GROQ_DEFAULT_FAST_MODEL);
  const [groqTesting, setGroqTesting] = useState(false);
  const [groqStatus, setGroqStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [hfTokenInput, setHfTokenInput] = useState(() => {
    try {
      return window.localStorage.getItem("aether_hf_token_v1") ?? "";
    } catch {
      return "";
    }
  });
  const [hfTokenSavedPreview, setHfTokenSavedPreview] = useState("");
  const [hfTesting, setHfTesting] = useState(false);
  const [hfStatus, setHfStatus] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    void fetch("/api/gateway/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) {
          setGwRunning(Boolean((d as { running?: boolean }).running));
          setGwPrefs((prev) => ({
            ...prev,
            enabled: Boolean((d as { enabled?: boolean }).enabled),
            port: Number((d as { port?: number }).port || prev.port),
          }));
        }
      })
      .catch(() => {});
    void fetch("/api/settings/providers")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && (d as { hasHfToken?: boolean; hfTokenPreview?: string }).hasHfToken) {
          setHfTokenSavedPreview((d as { hfTokenPreview?: string }).hfTokenPreview || "saved");
        }
      })
      .catch(() => {});
  }, []);

  const toggleGateway = async () => {
    const next = saveGatewayPrefs({ enabled: !gwPrefs.enabled });
    setGwPrefs(next);
    try {
      const r = await fetch("/api/gateway/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: next.enabled, port: next.port }),
      });
      if (r.ok) {
        const d = (await r.json()) as { running?: boolean };
        setGwRunning(Boolean(d.running));
      }
    } catch {
      // offline
    }
    toast.success(next.enabled ? `Local OpenAI Gateway enabled on 127.0.0.1:${next.port}` : "Local OpenAI Gateway disabled");
  };

  const handleTestAndSaveGroq = async () => {
    setGroqTesting(true);
    setGroqStatus(null);
    try {
      const resp = await fetch("/api/groq/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          apiKey: groqKeyInput.trim(),
          save: true,
          model: groqModel,
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        modelCount?: number;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        setGroqStatus({ ok: false, text: data.error || `HTTP ${resp.status}` });
      } else {
        setGroqStatus({
          ok: true,
          text: `Connected — ${data.modelCount ?? 0} active models (saved & activated)`,
        });
        if (groqKeyInput.trim()) {
          try {
            window.localStorage.setItem(
              "aether_groq_fallback_v1",
              JSON.stringify({ model: groqModel, hasKey: true }),
            );
          } catch {
            // ignore
          }
          setGroqKeyInput("");
        }
        toast.success(`Groq connected (${data.modelCount ?? 0} active models)`);
      }
    } catch (err) {
      setGroqStatus({
        ok: false,
        text: err instanceof Error ? err.message : "Failed to reach Groq.",
      });
    } finally {
      setGroqTesting(false);
    }
  };

  const handleSaveHfToken = async () => {
    const clean = hfTokenInput.trim();
    if (!clean) {
      toast.error("Enter a Hugging Face token (hf_...) first");
      return;
    }
    try {
      window.localStorage.setItem("aether_hf_token_v1", clean);
    } catch {
      // ignore
    }
    try {
      const resp = await fetch("/api/settings/providers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hfToken: clean }),
      });
      const d = (await resp.json()) as { ok?: boolean; hfTokenPreview?: string };
      if (resp.ok && d.ok) {
        setHfTokenSavedPreview(d.hfTokenPreview || "saved");
        setHfStatus({ ok: true, text: "Saved locally (provider_config.json + localStorage)" });
        toast.success("HF_TOKEN saved locally");
      }
    } catch {
      toast.success("HF_TOKEN saved to localStorage");
    }
  };

  const handleTestHfToken = async () => {
    setHfTesting(true);
    setHfStatus(null);
    const clean = hfTokenInput.trim();
    if (clean) {
      try {
        window.localStorage.setItem("aether_hf_token_v1", clean);
      } catch {
        // ignore
      }
    }
    try {
      const resp = await fetch("/api/hf/test-token", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(clean ? { "x-hf-token": clean } : {}),
        },
        body: JSON.stringify({ hfToken: clean, save: true }),
      });
      const d = (await resp.json()) as { ok?: boolean; username?: string; error?: string };
      if (!resp.ok || !d.ok) {
        setHfStatus({ ok: false, text: d.error || `Invalid token (HTTP ${resp.status})` });
      } else {
        setHfStatus({ ok: true, text: `Connected as ${d.username}` });
        setHfTokenSavedPreview(clean ? `${clean.slice(0, 4)}...${clean.slice(-4)}` : hfTokenSavedPreview || "saved");
        toast.success(`Hugging Face connected as ${d.username}`);
      }
    } catch (err) {
      setHfStatus({
        ok: false,
        text: err instanceof Error ? err.message : "Failed to reach Hugging Face.",
      });
    } finally {
      setHfTesting(false);
    }
  };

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
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                <KeyRound className="h-4 w-4 text-accent" />
                Groq Fast Cloud AI (Chat + Whisper STT)
              </div>
              {groqStatus && (
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    groqStatus.ok
                      ? "bg-emerald-500/15 text-emerald-400"
                      : "bg-rose-500/15 text-rose-400"
                  }`}
                >
                  {groqStatus.text}
                </span>
              )}
            </div>
            <p className="mb-3 text-xs text-muted">
              Enter your Groq API key (<code>gsk_...</code>) to activate two-way voice chat &amp; Whisper STT immediately. Saved strictly locally in gitignored <code>logs/provider_config.json</code>.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="password"
                value={groqKeyInput}
                onChange={(e) => setGroqKeyInput(e.target.value)}
                placeholder="gsk_... (leave blank to test already-saved key)"
                className="min-w-[240px] flex-1 rounded-xl border border-hairline bg-canvas px-3 py-2 text-xs text-ink"
              />
              <select
                value={groqModel}
                onChange={(e) => setGroqModel(e.target.value)}
                className="rounded-xl border border-hairline bg-canvas px-3 py-2 text-xs text-ink"
              >
                {GROQ_ACTIVE_CHAT_MODELS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={groqTesting}
                onClick={() => void handleTestAndSaveGroq()}
                className="cursor-pointer rounded-xl bg-accent px-3.5 py-2 text-xs font-medium text-on-primary disabled:opacity-50"
              >
                {groqTesting ? "Testing..." : "Test Groq Connection"}
              </button>
            </div>
          </div>

          <div className="spatial-glass rounded-2xl p-5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                <KeyRound className="h-4 w-4 text-accent" />
                Hugging Face Token (<code>HF_TOKEN</code> · Cloud Inference &amp; Gated Models)
                {hfTokenSavedPreview && (
                  <span className="rounded-full border border-hairline bg-surface px-2 py-0.5 text-[10px] text-muted">
                    Saved: {hfTokenSavedPreview}
                  </span>
                )}
              </div>
              {hfStatus && (
                <span
                  data-testid="hf-token-status"
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    hfStatus.ok
                      ? "bg-emerald-500/15 text-emerald-400"
                      : "bg-rose-500/15 text-rose-400"
                  }`}
                >
                  {hfStatus.text}
                </span>
              )}
            </div>
            <p className="mb-3 text-xs text-muted">
              Create a token at{" "}
              <a
                href="https://huggingface.co/settings/tokens"
                target="_blank"
                rel="noreferrer"
                className="text-accent underline"
              >
                huggingface.co/settings/tokens
              </a>{" "}
              and enable <strong>Make calls to Inference Providers</strong>. Saved strictly locally in gitignored <code>logs/provider_config.json</code> &amp; <code>localStorage</code>.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="password"
                data-testid="hf-token-input"
                value={hfTokenInput}
                onChange={(e) => setHfTokenInput(e.target.value)}
                placeholder={
                  hfTokenSavedPreview
                    ? "hf_... (leave blank to test saved token)"
                    : "hf_... (Hugging Face access token)"
                }
                className="min-w-[240px] flex-1 rounded-xl border border-hairline bg-canvas px-3 py-2 text-xs text-ink"
              />
              <button
                type="button"
                onClick={() => void handleSaveHfToken()}
                className="cursor-pointer rounded-xl border border-hairline bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:border-accent/50"
              >
                Save HF Token
              </button>
              <button
                type="button"
                data-testid="hf-test-token-btn"
                disabled={hfTesting}
                onClick={() => void handleTestHfToken()}
                className="cursor-pointer rounded-xl bg-accent px-3.5 py-2 text-xs font-medium text-on-primary disabled:opacity-50"
              >
                {hfTesting ? "Testing..." : "Test HF Token"}
              </button>
            </div>
          </div>

          <CustomApiManagerCard />

          {/* Safe Config Pack Export / Import (.aetherpack.json) */}
          <div className="spatial-glass rounded-2xl p-5" data-testid="config-pack-card">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-ink">
              <Download className="h-4 w-4 text-accent" />
              Export / Import Safe Config Pack (<code>.aetherpack.json</code>)
            </div>
            <p className="mb-3 text-xs text-muted">
              Back up or share all custom categories, API profiles, fallback chains, Web-AI connectors, Gradio spaces, custom languages, personas, and software entries. <strong>All API keys &amp; secret headers are strictly stripped on export.</strong>
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="export-pack-btn"
                onClick={() => {
                  window.open("/api/config/export-pack", "_blank");
                  toast.success("Exported .aetherpack.json (all secrets stripped)");
                }}
                className="flex cursor-pointer items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-on-primary"
              >
                <Download className="h-3.5 w-3.5" />
                Export .aetherpack.json
              </button>
              <label className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-hairline bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:border-accent/50">
                <Upload className="h-3.5 w-3.5" />
                Import .aetherpack.json
                <input
                  type="file"
                  accept=".json,.aetherpack.json"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    try {
                      const pack = JSON.parse(await file.text());
                      const r = await fetch("/api/config/import-pack", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify(pack),
                      });
                      const d = (await r.json()) as { ok?: boolean; importedCount?: number; error?: string };
                      if (r.ok && d.ok) {
                        toast.success(`Imported ${d.importedCount ?? 0} custom items safely`);
                      } else {
                        toast.error(d.error || "Invalid config pack");
                      }
                    } catch {
                      toast.error("Could not parse .aetherpack.json");
                    }
                  }}
                />
              </label>
              <button
                type="button"
                data-testid="clear-all-custom-btn"
                onClick={async () => {
                  if (!window.confirm("Clear ALL custom categories, APIs, Web-AI connectors, Gradio spaces, languages, and personas? Built-in defaults and API keys are preserved.")) {
                    return;
                  }
                  const r = await fetch("/api/registry/clear-all", { method: "POST" });
                  if (r.ok) {
                    toast.success("Cleared all custom items cleanly");
                  }
                }}
                className="cursor-pointer rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs font-medium text-rose-400 hover:bg-rose-500/20"
              >
                Clear All Custom Items
              </button>
            </div>
          </div>

          <div className="spatial-glass rounded-2xl p-5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                <Server className="h-4 w-4 text-accent" />
                Local OpenAI Gateway (127.0.0.1:{gwPrefs.port})
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    gwRunning
                      ? "bg-emerald-500/15 text-emerald-400"
                      : "bg-surface-strong text-muted"
                  }`}
                >
                  {gwRunning ? "RUNNING" : gwPrefs.enabled ? "ENABLED" : "STOPPED"}
                </span>
                <button
                  type="button"
                  onClick={() => void toggleGateway()}
                  className={`cursor-pointer rounded-lg px-3 py-1 text-xs font-medium ${
                    gwPrefs.enabled
                      ? "bg-accent text-on-primary"
                      : "border border-hairline bg-surface text-ink"
                  }`}
                >
                  {gwPrefs.enabled ? "Disable" : "Enable"}
                </button>
              </div>
            </div>
            <p className="mb-3 text-xs text-muted">
              DNS-rebinding-protected OpenAI-compatible endpoint (`/v1/models`, `/v1/chat/completions`, `/v1/audio/speech`, `/v1/audio/transcriptions`) bound strictly to `127.0.0.1`.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <code className="rounded-lg border border-hairline bg-canvas px-2.5 py-1 text-xs text-ink">
                http://127.0.0.1:{gwPrefs.port}/v1
              </code>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(`http://127.0.0.1:${gwPrefs.port}/v1`);
                  toast.success("Copied Gateway Base URL");
                }}
                className="flex cursor-pointer items-center gap-1 rounded-lg border border-hairline bg-surface px-2.5 py-1 text-xs text-ink"
              >
                <Copy className="h-3 w-3" />
                Copy Base URL
              </button>
            </div>
            <pre className="mt-3 overflow-x-auto rounded-xl border border-hairline bg-black/50 p-2.5 font-mono text-[11px] text-slate-200">
              {`curl http://127.0.0.1:${gwPrefs.port}/v1/models`}
            </pre>
          </div>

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
