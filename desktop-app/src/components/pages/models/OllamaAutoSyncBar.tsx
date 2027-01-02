import React, { useEffect, useState } from "react";
import { Cpu, Play, RefreshCw, ShieldCheck, WifiOff } from "lucide-react";
import { toast } from "sonner";
import { ollamaProfileId, type OllamaDiscoveredModel } from "@/lib/ollamaAutoConfig";

interface DiscoverResponse {
  ok: boolean;
  installed: boolean;
  running: boolean;
  baseUrl: string;
  models: OllamaDiscoveredModel[];
  autoSyncOnStartup: boolean;
  activeAssistantProfileId: string;
  offlineModeActive: boolean;
  activeAssistantModel: string;
}

export const OllamaAutoSyncBar: React.FC = () => {
  const [data, setData] = useState<DiscoverResponse | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    try {
      const r = await fetch("/api/ollama/discover");
      if (r.ok) {
        setData((await r.json()) as DiscoverResponse);
      }
    } catch {
      // ignore if backend offline
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const handleStartOllama = async () => {
    setBusy(true);
    try {
      const r = await fetch("/api/ollama/start", { method: "POST" });
      const d = (await r.json()) as {
        ok?: boolean;
        error?: string;
        discovery?: DiscoverResponse;
      };
      if (!r.ok || !d.ok) {
        toast.error(d.error || "Could not start Ollama.");
      } else {
        toast.success(
          `Ollama started (${d.discovery?.models?.length ?? 0} model(s) synced)`,
        );
      }
      await refresh();
    } catch {
      toast.error("Failed to reach backend to start Ollama.");
    } finally {
      setBusy(false);
    }
  };

  const handleRescan = async (opts?: {
    forceOfflineMode?: boolean;
    switchBackToCloud?: boolean;
    autoSyncOnStartup?: boolean;
  }) => {
    setBusy(true);
    try {
      const r = await fetch("/api/ollama/auto-configure", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(opts ?? {}),
      });
      const d = (await r.json()) as {
        ok?: boolean;
        discovery?: { models?: OllamaDiscoveredModel[]; running?: boolean };
        offlineModeActive?: boolean;
      };
      if (r.ok && d.ok) {
        if (opts?.switchBackToCloud) {
          toast.success("Switched back to Cloud primary provider (Ollama kept as fallback #2)");
        } else if (opts?.forceOfflineMode) {
          toast.success("100% Offline Mode active — routing via local Ollama");
        } else if (typeof opts?.autoSyncOnStartup === "boolean") {
          toast.success(
            opts.autoSyncOnStartup
              ? "Auto-Sync on Startup enabled"
              : "Auto-Sync on Startup paused",
          );
        } else {
          toast.success(
            `Ollama scan complete: ${d.discovery?.models?.length ?? 0} local model(s) synced`,
          );
        }
        window.dispatchEvent(new CustomEvent("aether:ollama-synced"));
      }
      await refresh();
    } catch {
      toast.error("Ollama re-scan failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleUseNow = async (model: OllamaDiscoveredModel) => {
    setBusy(true);
    try {
      const pid = ollamaProfileId(model.name);
      const r = await fetch("/api/providers/custom/activate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: "assistant", profileId: pid }),
      });
      if (r.ok) {
        toast.success(`Assistant switched to local Ollama: ${model.name}`);
        window.dispatchEvent(new CustomEvent("aether:ollama-synced"));
        await refresh();
      } else {
        toast.error("Could not activate local Ollama model.");
      }
    } finally {
      setBusy(false);
    }
  };

  const models = data?.models ?? [];

  return (
    <div
      data-testid="ollama-autosync-bar"
      className="spatial-glass mb-4 rounded-2xl border border-hairline p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
            <Cpu className="h-4 w-4 text-accent" />
            <span>Local Ollama Auto-Sync</span>
          </div>

          {!data ? (
            <span className="rounded-full border border-hairline bg-surface-muted px-2.5 py-0.5 text-[11px] text-muted">
              Checking local Ollama…
            </span>
          ) : data.running ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-500">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              Ollama Online ({models.length} local model{models.length === 1 ? "" : "s"} detected)
            </span>
          ) : data.installed ? (
            <div className="flex items-center gap-2">
              <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-500">
                Ollama Installed (Stopped)
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleStartOllama()}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-accent px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-90 disabled:opacity-50"
              >
                <Play className="h-3 w-3" />
                Start Ollama
              </button>
            </div>
          ) : (
            <span className="rounded-full border border-hairline bg-surface-muted px-2.5 py-0.5 text-[11px] text-muted">
              Ollama Not Detected
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-muted select-none">
            <input
              type="checkbox"
              checked={data?.autoSyncOnStartup ?? true}
              disabled={busy}
              onChange={(e) =>
                void handleRescan({ autoSyncOnStartup: e.target.checked })
              }
              className="accent-accent"
            />
            <span>Auto-Sync on Startup</span>
          </label>

          {data?.running && models.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void handleRescan(
                  data.offlineModeActive
                    ? { switchBackToCloud: true }
                    : { forceOfflineMode: true },
                )
              }
              className={`inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                data.offlineModeActive
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-500"
                  : "border-hairline bg-surface text-ink hover:border-accent/50"
              }`}
            >
              <WifiOff className="h-3 w-3" />
              {data.offlineModeActive
                ? "100% Offline Active (Switch to Cloud)"
                : "Go 100% Offline (Use Ollama)"}
            </button>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleRescan()}
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-hairline bg-surface px-2.5 py-1 text-[11px] font-medium text-ink hover:border-accent/50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${busy ? "animate-spin" : ""}`} />
            Re-Scan Ollama
          </button>
        </div>
      </div>

      {models.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-2">
          {models.map((m) => {
            const pid = ollamaProfileId(m.name);
            const isActive = data?.activeAssistantProfileId === pid;
            return (
              <div
                key={m.name}
                className={`flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs ${
                  isActive
                    ? "border-accent/50 bg-accent/10"
                    : "border-hairline bg-canvas/70"
                }`}
              >
                <span className="font-semibold text-ink">{m.name}</span>
                {m.sizeGb > 0 && (
                  <span className="text-[11px] text-muted">{m.sizeGb} GB</span>
                )}
                <span className="rounded-md bg-surface-muted px-1.5 py-0.5 text-[10px] font-medium text-accent">
                  {m.roleLabel}
                </span>
                {m.fits8GbRam && (
                  <span
                    className="inline-flex items-center gap-0.5 text-[10px] text-emerald-500"
                    title="Fits 8 GB RAM laptops"
                  >
                    <ShieldCheck className="h-3 w-3" />
                    8GB OK
                  </span>
                )}
                <button
                  type="button"
                  disabled={busy || isActive}
                  onClick={() => void handleUseNow(m)}
                  className={`cursor-pointer rounded-md px-2 py-0.5 text-[11px] font-semibold transition ${
                    isActive
                      ? "bg-accent text-white"
                      : "border border-hairline bg-surface text-ink hover:border-accent/50"
                  }`}
                >
                  {isActive ? "Active" : "Use Now"}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
