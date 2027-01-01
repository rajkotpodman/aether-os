import React, { useCallback, useEffect, useState } from "react";
import {
  Blocks,
  Chrome,
  Clock,
  Code2,
  Eye,
  Globe,
  Play,
  RefreshCw,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { generatePadRobinScript } from "@/lib/browserAutomation";

interface CdpTab {
  id: string;
  title: string;
  url: string;
  type: string;
}

interface DetectedExtension {
  id: string;
  name: string;
  version: string;
  popupUrl?: string;
  isUiVision: boolean;
}

export const BrowserMicrosoftHub: React.FC = () => {
  const [cdpConnected, setCdpConnected] = useState(false);
  const [tabs, setTabs] = useState<CdpTab[]>([]);
  const [extensions, setExtensions] = useState<DetectedExtension[]>([]);
  const [macroName, setMacroName] = useState("DemoMacro");
  const [domPreview, setDomPreview] = useState<string | null>(null);

  const [padInstalled, setPadInstalled] = useState(false);
  const [padGoal, setPadGoal] = useState("Open Edge and fill CRM form");
  const [padScript, setPadScript] = useState("");
  const [padFlowName, setPadFlowName] = useState("");

  const [pwScript, setPwScript] = useState(
    `// Connects to live Chrome/Edge CDP :9222\nconsole.log("Playwright ready for AetherOS");`,
  );
  const [pwOutput, setPwOutput] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const [cdp, ext, pad] = await Promise.all([
        fetch("/api/browser/cdp/status").then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch("/api/browser/extensions").then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch("/api/microsoft/pad/status").then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);
      if (cdp) {
        setCdpConnected(Boolean((cdp as { connected?: boolean }).connected));
        const list = ((cdp as { tabs?: CdpTab[] }).tabs ?? []).filter((t) => t.type === "page");
        setTabs(list);
      }
      if (ext?.extensions) setExtensions(ext.extensions as DetectedExtension[]);
      if (pad) setPadInstalled(Boolean((pad as { installed?: boolean }).installed));
    } catch {
      // ignore offline
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const launchBrowser = async (browser: "chrome" | "edge") => {
    setBusy(true);
    try {
      const r = await fetch("/api/browser/cdp/launch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ browser }),
      });
      const d = (await r.json()) as { ok?: boolean; connected?: boolean; error?: string };
      if (d.ok || d.connected) {
        toast.success(`${browser === "edge" ? "Microsoft Edge" : "Google Chrome"} CDP :9222 ready`);
        void refresh();
      } else {
        toast.error(d.error || `Failed to launch ${browser}`);
      }
    } finally {
      setBusy(false);
    }
  };

  const cdpAction = async (action: string, tabId?: string) => {
    const r = await fetch("/api/browser/cdp/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, tabId }),
    });
    const d = (await r.json()) as { ok?: boolean; elements?: unknown; error?: string };
    if (action === "extract_dom" && d.elements) {
      setDomPreview(JSON.stringify(d.elements, null, 2));
    } else if (d.ok) {
      void refresh();
    } else if (d.error) {
      toast.error(d.error);
    }
  };

  const handleGeneratePad = async () => {
    try {
      const r = await fetch("/api/microsoft/pad/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ goal: padGoal }),
      });
      if (r.ok) {
        const d = (await r.json()) as { script: string };
        setPadScript(d.script);
        toast.success("Generated & saved PAD Robin Script");
        return;
      }
    } catch {
      // fallback
    }
    setPadScript(generatePadRobinScript(padGoal));
  };

  const handleRunPlaywright = async () => {
    setBusy(true);
    try {
      const r = await fetch("/api/microsoft/playwright/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "aether-pw-task", script: pwScript }),
      });
      const d = (await r.json()) as { ok?: boolean; stdout?: string; stderr?: string };
      setPwOutput([d.stdout, d.stderr].filter(Boolean).join("\n") || (d.ok ? "Done (exit 0)" : "Failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="spatial-glass space-y-5 rounded-2xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
            <Chrome className="h-4 w-4 text-accent" />
            Browser CDP (:9222) &amp; Microsoft Automation Hub
          </h2>
          <p className="text-xs text-muted">
            Chrome/Edge remote debugging, Extensions &amp; UI.Vision RPA, Power Automate Desktop (PAD), Playwright, and Task Scheduler.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase ${
              cdpConnected
                ? "bg-emerald-500/15 text-emerald-400"
                : "bg-surface-strong text-muted"
            }`}
          >
            {cdpConnected ? "Connected :9222" : "CDP Not Running"}
          </span>
          <button
            type="button"
            onClick={() => void refresh()}
            className="cursor-pointer rounded-lg border border-hairline p-1.5 text-muted hover:text-ink"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Chrome / Edge Launch & Tabs */}
      <div className="space-y-3 rounded-xl border border-hairline bg-surface-muted/40 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void launchBrowser("chrome")}
            className="flex cursor-pointer items-center gap-1.5 rounded-xl bg-accent/15 px-3 py-1.5 text-xs font-medium text-accent"
          >
            <Globe className="h-3.5 w-3.5" />
            Launch Chrome (Debug)
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void launchBrowser("edge")}
            className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-hairline bg-surface px-3 py-1.5 text-xs font-medium text-ink"
          >
            <Globe className="h-3.5 w-3.5" />
            Launch Edge (Debug)
          </button>
          {cdpConnected && (
            <button
              type="button"
              onClick={() => void cdpAction("extract_dom")}
              className="flex cursor-pointer items-center gap-1 rounded-xl border border-hairline bg-surface px-3 py-1.5 text-xs text-ink"
            >
              <Eye className="h-3.5 w-3.5 text-accent" />
              Inspect Active DOM
            </button>
          )}
        </div>

        {tabs.length > 0 && (
          <div className="max-h-40 space-y-1.5 overflow-y-auto">
            {tabs.map((tab) => (
              <div
                key={tab.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-hairline bg-canvas/70 px-3 py-1.5 text-xs"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium text-ink">{tab.title || tab.url}</div>
                  <div className="truncate text-[11px] text-muted">{tab.url}</div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void cdpAction("focus_tab", tab.id)}
                    className="cursor-pointer rounded border border-hairline px-2 py-0.5 text-[10px] text-ink"
                  >
                    Focus
                  </button>
                  <button
                    type="button"
                    onClick={() => void cdpAction("close_tab", tab.id)}
                    className="cursor-pointer rounded p-1 text-muted hover:text-rose-400"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {domPreview && (
          <pre className="max-h-36 overflow-y-auto rounded-xl border border-hairline bg-black/50 p-2.5 font-mono text-[11px] text-slate-200">
            {domPreview}
          </pre>
        )}
      </div>

      {/* Extensions & UI.Vision + Microsoft PAD & Playwright */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {/* Extensions & UI.Vision */}
        <div className="space-y-3 rounded-xl border border-hairline bg-surface-muted/40 p-4">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
            <Blocks className="h-4 w-4 text-accent" />
            Extensions &amp; UI.Vision RPA ({extensions.length})
          </div>
          <div className="flex gap-1.5">
            <input
              value={macroName}
              onChange={(e) => setMacroName(e.target.value)}
              placeholder="UI.Vision Macro Name"
              className="flex-1 rounded-lg border border-hairline bg-canvas px-2.5 py-1.5 text-xs text-ink"
            />
            <button
              type="button"
              onClick={async () => {
                const r = await fetch("/api/browser/extensions/run", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ macro: macroName }),
                });
                const d = (await r.json()) as { ok?: boolean; error?: string };
                toast[d.ok ? "success" : "error"](d.ok ? `Triggered UI.Vision macro: ${macroName}` : d.error || "Failed");
              }}
              className="flex cursor-pointer items-center gap-1 rounded-lg bg-accent/15 px-2.5 py-1.5 text-xs font-medium text-accent"
            >
              <Play className="h-3 w-3" />
              Run Macro
            </button>
          </div>
          {extensions.length > 0 && (
            <div className="max-h-32 space-y-1 overflow-y-auto">
              {extensions.slice(0, 12).map((ext) => (
                <div key={ext.id} className="flex items-center justify-between rounded-lg border border-hairline bg-canvas/60 px-2.5 py-1 text-[11px]">
                  <span className="truncate text-ink">
                    {ext.name} {ext.isUiVision ? "⭐ UI.Vision" : ""}
                  </span>
                  <span className="text-muted">v{ext.version}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Microsoft PAD & Playwright */}
        <div className="space-y-3 rounded-xl border border-hairline bg-surface-muted/40 p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-ink">
            <span className="flex items-center gap-1.5">
              <Terminal className="h-4 w-4 text-accent" />
              Microsoft PAD &amp; Playwright
            </span>
            <span className="text-[10px] text-muted">
              PAD: {padInstalled ? "Installed" : "Not Found"}
            </span>
          </div>

          <div className="flex gap-1.5">
            <input
              value={padGoal}
              onChange={(e) => setPadGoal(e.target.value)}
              placeholder="PAD Automation Goal…"
              className="flex-1 rounded-lg border border-hairline bg-canvas px-2.5 py-1.5 text-xs text-ink"
            />
            <button
              type="button"
              onClick={() => void handleGeneratePad()}
              className="cursor-pointer rounded-lg border border-hairline bg-surface px-2.5 py-1.5 text-xs font-medium text-ink"
            >
              Robin Script
            </button>
          </div>
          {padScript && (
            <pre className="max-h-28 overflow-y-auto rounded-lg border border-hairline bg-black/50 p-2 font-mono text-[10px] text-slate-200">
              {padScript}
            </pre>
          )}

          <div className="flex gap-1.5">
            <input
              value={padFlowName}
              onChange={(e) => setPadFlowName(e.target.value)}
              placeholder="PAD Flow Name to Run…"
              className="flex-1 rounded-lg border border-hairline bg-canvas px-2.5 py-1.5 text-xs text-ink"
            />
            <button
              type="button"
              onClick={async () => {
                if (!padFlowName.trim()) return;
                await fetch("/api/microsoft/pad/run", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ workflowName: padFlowName.trim() }),
                });
                toast.info(`Triggered PAD flow: ${padFlowName}`);
              }}
              className="cursor-pointer rounded-lg border border-hairline bg-surface px-2.5 py-1.5 text-xs text-ink"
            >
              Run PAD
            </button>
          </div>

          <div className="space-y-1.5 border-t border-hairline pt-2">
            <div className="flex items-center justify-between text-[11px] text-muted">
              <span className="flex items-center gap-1">
                <Code2 className="h-3.5 w-3.5" />
                Playwright CDP Runner
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRunPlaywright()}
                className="cursor-pointer rounded bg-accent px-2 py-0.5 text-[10px] font-semibold text-on-primary"
              >
                Run Script
              </button>
            </div>
            <textarea
              rows={2}
              value={pwScript}
              onChange={(e) => setPwScript(e.target.value)}
              className="w-full rounded-lg border border-hairline bg-canvas p-2 font-mono text-[11px] text-ink"
            />
            {pwOutput && (
              <pre className="max-h-24 overflow-y-auto rounded-lg border border-hairline bg-black/50 p-2 font-mono text-[10px] text-emerald-300">
                {pwOutput}
              </pre>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
