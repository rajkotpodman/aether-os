import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  CheckCircle2,
  Download,
  ExternalLink,
  GitBranch,
  Play,
  Power,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import {
  buildFallbackBlueprint,
  buildFallbackProductionWorkflow,
  type N8nBlueprint,
  type N8nValidationReport,
  type N8nWorkflow,
} from "@/lib/n8nArchitect";

interface N8nStatus {
  baseUrl: string;
  webhookBaseUrl: string;
  hasApiKey: boolean;
  maskedApiKey: string;
  healthy: boolean;
  apiReady: boolean;
  error?: string;
}

interface N8nWorkflowSummary {
  id: string;
  name: string;
  active: boolean;
  nodes?: unknown[];
  updatedAt?: string;
}

interface N8nExecutionSummary {
  id: string;
  workflowId?: string;
  status?: string;
  finished?: boolean;
  startedAt?: string;
}

const N8N_LOCAL_CFG_KEY = "aether_n8n_config_v1";

export const N8nMasterStudio: React.FC = () => {
  const [baseUrl, setBaseUrl] = useState<string>(() => {
    try {
      const raw = window.localStorage.getItem(N8N_LOCAL_CFG_KEY);
      if (raw) return (JSON.parse(raw) as { baseUrl?: string }).baseUrl || "http://127.0.0.1:5678";
    } catch {
      // ignore
    }
    return "http://127.0.0.1:5678";
  });
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [status, setStatus] = useState<N8nStatus | null>(null);
  const [workflows, setWorkflows] = useState<N8nWorkflowSummary[]>([]);
  const [executions, setExecutions] = useState<N8nExecutionSummary[]>([]);
  const [goal, setGoal] = useState("");
  const [blueprint, setBlueprint] = useState<N8nBlueprint | null>(null);
  const [builtWorkflow, setBuiltWorkflow] = useState<N8nWorkflow | null>(null);
  const [builtReport, setBuiltReport] = useState<N8nValidationReport | null>(null);
  const [extendId, setExtendId] = useState<string>("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [diagnosis, setDiagnosis] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refreshN8n = useCallback(async () => {
    try {
      const st = await fetch("/api/n8n/status").then((r) => (r.ok ? r.json() : null));
      if (st) {
        const s = st as N8nStatus;
        setStatus(s);
        if (s.baseUrl) setBaseUrl(s.baseUrl);
        if (s.healthy && s.apiReady) {
          const [wfs, exs] = await Promise.all([
            fetch("/api/n8n/workflows").then((r) => (r.ok ? r.json() : null)).catch(() => null),
            fetch("/api/n8n/executions?limit=10").then((r) => (r.ok ? r.json() : null)).catch(() => null),
          ]);
          if (wfs?.workflows) setWorkflows(wfs.workflows as N8nWorkflowSummary[]);
          if (exs?.executions) setExecutions(exs.executions as N8nExecutionSummary[]);
        }
      }
    } catch {
      // offline fallback
    }
  }, []);

  useEffect(() => {
    void refreshN8n();
  }, [refreshN8n]);

  const handleSaveConfig = async () => {
    try {
      window.localStorage.setItem(N8N_LOCAL_CFG_KEY, JSON.stringify({ baseUrl }));
    } catch {
      // ignore
    }
    const resp = await fetch("/api/n8n/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ baseUrl, apiKey: apiKeyInput || undefined }),
    }).catch(() => null);
    if (resp && resp.ok) {
      setApiKeyInput("");
      toast.success("n8n connection config saved & probed");
      void refreshN8n();
    } else {
      toast.info("Saved locally (backend offline)");
    }
  };

  const handleManage = async (action: "start_local" | "stop_local" | "open_editor") => {
    setBusy(true);
    try {
      const r = await fetch("/api/n8n/manage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (r.ok) {
        toast.success(`n8n: ${action.replace("_", " ")} executed`);
        void refreshN8n();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSuggestPlan = async () => {
    if (!goal.trim()) return;
    setBusy(true);
    try {
      const r = await fetch("/api/n8n/advise", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ goal }),
      });
      if (r.ok) {
        setBlueprint((await r.json()) as N8nBlueprint);
      } else {
        setBlueprint(buildFallbackBlueprint(goal));
      }
    } catch {
      setBlueprint(buildFallbackBlueprint(goal));
    } finally {
      setBusy(false);
    }
  };

  const handleBuildWorkflow = async () => {
    if (!goal.trim()) return;
    setBusy(true);
    try {
      let extendWorkflow: N8nWorkflow | null = null;
      if (extendId) {
        const ex = await fetch(`/api/n8n/workflows/${encodeURIComponent(extendId)}`).then((r) =>
          r.ok ? r.json() : null,
        );
        if (ex) extendWorkflow = ex as N8nWorkflow;
      }
      const r = await fetch("/api/n8n/build", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ goal, extendWorkflow }),
      });
      if (r.ok) {
        const data = (await r.json()) as { workflow: N8nWorkflow; report: N8nValidationReport };
        setBuiltWorkflow(data.workflow);
        setBuiltReport(data.report);
      } else {
        const fb = buildFallbackProductionWorkflow(goal);
        setBuiltWorkflow(fb.workflow);
        setBuiltReport(fb.report);
      }
      toast.success("Workflow compiled, validated & auto-laid out");
    } catch {
      const fb = buildFallbackProductionWorkflow(goal);
      setBuiltWorkflow(fb.workflow);
      setBuiltReport(fb.report);
    } finally {
      setBusy(false);
    }
  };

  const handleDeploy = async (activateAfter = false) => {
    if (!builtWorkflow) return;
    setBusy(true);
    try {
      const isUpdate = Boolean(extendId && builtWorkflow.id);
      const url = isUpdate
        ? `/api/n8n/workflows/${encodeURIComponent(builtWorkflow.id!)}`
        : "/api/n8n/workflows";
      const r = await fetch(url, {
        method: isUpdate ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(builtWorkflow),
      });
      const d = (await r.json()) as { ok?: boolean; workflow?: { id?: string }; error?: string };
      if (!r.ok || !d.ok) {
        toast.error(d.error || "Deploy failed — check n8n URL & API key");
        return;
      }
      const newId = d.workflow?.id;
      if (activateAfter && newId) {
        await fetch(`/api/n8n/workflows/${encodeURIComponent(newId)}/activate`, { method: "POST" });
      }
      toast.success(activateAfter ? "Deployed & Activated in n8n!" : "Deployed to n8n!");
      void refreshN8n();
    } finally {
      setBusy(false);
    }
  };

  const handleExportJson = () => {
    if (!builtWorkflow) return;
    const blob = new Blob([JSON.stringify(builtWorkflow, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${builtWorkflow.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const toggleWorkflowActive = async (wf: N8nWorkflowSummary) => {
    const ep = wf.active ? "deactivate" : "activate";
    const r = await fetch(`/api/n8n/workflows/${encodeURIComponent(wf.id)}/${ep}`, { method: "POST" });
    if (r.ok) {
      toast.success(`${wf.name} ${wf.active ? "deactivated" : "activated"}`);
      void refreshN8n();
    }
  };

  const handleDiagnoseExecution = async (execId: string) => {
    setBusy(true);
    try {
      const r = await fetch(`/api/n8n/executions/${encodeURIComponent(execId)}/diagnose`, {
        method: "POST",
      });
      if (r.ok) {
        const d = (await r.json()) as {
          diagnosis: string;
          patchedWorkflow?: N8nWorkflow;
          report?: N8nValidationReport;
        };
        setDiagnosis(d.diagnosis);
        if (d.patchedWorkflow) {
          setBuiltWorkflow(d.patchedWorkflow);
          if (d.report) setBuiltReport(d.report);
        }
        toast.success("Diagnosed failed execution & prepared patched workflow");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="spatial-glass space-y-5 rounded-2xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
            <GitBranch className="h-4 w-4 text-accent" />
            n8n Master Studio &amp; AI Workflow Architect
          </h2>
          <p className="text-xs text-muted">
            Goal-to-Blueprint advisor, unlimited-length multi-stage compiler, zero-overlap layout, and live execution healer.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-emerald-500/30 bg-emerald-500/12 px-2.5 py-1 text-[10px] font-semibold uppercase text-emerald-400">
            Local Zero-Limit Mode (Unlimited Executions)
          </span>
          <span
            className={`rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase ${
              status?.healthy
                ? "bg-emerald-500/15 text-emerald-400"
                : "bg-amber-500/15 text-amber-400"
            }`}
          >
            {status?.healthy ? (status.apiReady ? "n8n API Ready" : "n8n Online (No API Key)") : "n8n Offline"}
          </span>
        </div>
      </div>

      {/* Connection Bar */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-hairline bg-surface-muted/60 p-3">
        <input
          value={baseUrl}
          onChange={(e) => setBaseUrl(e.target.value)}
          placeholder="http://127.0.0.1:5678"
          className="min-w-[180px] flex-1 rounded-lg border border-hairline bg-canvas px-2.5 py-1.5 text-xs text-ink"
        />
        <input
          type="password"
          value={apiKeyInput}
          onChange={(e) => setApiKeyInput(e.target.value)}
          placeholder={status?.hasApiKey ? `Key: ${status.maskedApiKey}` : "X-N8N-API-KEY"}
          className="min-w-[160px] flex-1 rounded-lg border border-hairline bg-canvas px-2.5 py-1.5 text-xs text-ink"
        />
        <button
          type="button"
          onClick={() => void handleSaveConfig()}
          className="cursor-pointer rounded-lg border border-hairline bg-surface px-3 py-1.5 text-xs font-medium text-ink"
        >
          Save &amp; Test
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleManage("start_local")}
          className="flex cursor-pointer items-center gap-1 rounded-lg bg-accent/15 px-3 py-1.5 text-xs font-medium text-accent"
        >
          <Play className="h-3 w-3" />
          Start Local n8n
        </button>
        <button
          type="button"
          onClick={() => void handleManage("open_editor")}
          className="flex cursor-pointer items-center gap-1 rounded-lg border border-hairline px-2.5 py-1.5 text-xs text-muted hover:text-ink"
        >
          <ExternalLink className="h-3 w-3" />
          Editor
        </button>
      </div>

      {/* AI Architect & Builder */}
      <div className="space-y-3 rounded-xl border border-hairline bg-canvas/50 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            placeholder="Describe any automation goal (e.g. YouTube new video -> AI summary -> WhatsApp & Google Sheets)…"
            className="min-w-[240px] flex-1 rounded-xl border border-hairline bg-canvas px-3 py-2 text-xs text-ink"
          />
          {workflows.length > 0 && (
            <select
              value={extendId}
              onChange={(e) => setExtendId(e.target.value)}
              className="rounded-xl border border-hairline bg-canvas px-2.5 py-2 text-xs text-ink"
            >
              <option value="">New Workflow</option>
              {workflows.map((w) => (
                <option key={w.id} value={w.id}>
                  Extend: {w.name}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            disabled={busy || !goal.trim()}
            onClick={() => void handleSuggestPlan()}
            className="flex cursor-pointer items-center gap-1 rounded-xl border border-hairline bg-surface px-3 py-2 text-xs font-medium text-ink"
          >
            <Sparkles className="h-3.5 w-3.5 text-accent" />
            Suggest Plan
          </button>
          <button
            type="button"
            disabled={busy || !goal.trim()}
            onClick={() => void handleBuildWorkflow()}
            className="flex cursor-pointer items-center gap-1 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-on-primary"
          >
            <Wrench className="h-3.5 w-3.5" />
            Build &amp; Validate
          </button>
        </div>

        {blueprint && (
          <div className="space-y-2 rounded-xl border border-hairline bg-surface-muted/60 p-3 text-xs">
            <div className="font-semibold text-ink">
              Blueprint · Trigger: <span className="text-accent">{blueprint.recommendedTrigger}</span> (~{blueprint.estimatedNodeCount} nodes)
            </div>
            <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
              {blueprint.stages.map((st) => (
                <div key={st.stage} className="rounded-lg border border-hairline bg-canvas/70 p-2.5">
                  <div className="font-medium text-ink">{st.stage}. {st.name}</div>
                  <div className="text-[11px] text-muted">{st.purpose}</div>
                </div>
              ))}
            </div>
            {blueprint.bonusSuggestions.length > 0 && (
              <div className="text-[11px] text-muted">
                <strong>Bonus ideas:</strong> {blueprint.bonusSuggestions.join(" · ")}
              </div>
            )}
          </div>
        )}

        {builtWorkflow && builtReport && (
          <div className="space-y-3 rounded-xl border border-accent/30 bg-accent/5 p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-ink">{builtWorkflow.name}</span>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                  <CheckCircle2 className="h-3 w-3" />
                  {builtReport.nodeCount} nodes · {builtReport.overlappingPositions === 0 ? "Zero-Overlap Layout" : "Layout Warning"}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold text-sky-400">
                  <ShieldCheck className="h-3 w-3" />
                  {builtReport.secretFindings.length === 0 ? "Secret Scan Clean" : `${builtReport.secretFindings.length} sanitized`}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="flex cursor-pointer items-center gap-1 rounded-lg border border-hairline bg-surface px-2.5 py-1 text-[11px] font-medium text-ink"
                >
                  <Download className="h-3 w-3" />
                  Export .json
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    const r = await fetch("/api/n8n/local-cli-import", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify(builtWorkflow),
                    });
                    toast[r.ok ? "success" : "error"](
                      r.ok ? "Imported via local n8n CLI!" : "CLI import failed",
                    );
                  }}
                  className="cursor-pointer rounded-lg border border-emerald-500/40 bg-emerald-500/12 px-2.5 py-1 text-[11px] font-medium text-emerald-400"
                >
                  CLI Import (No Key)
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDeploy(false)}
                  className="cursor-pointer rounded-lg border border-accent/40 bg-accent/15 px-2.5 py-1 text-[11px] font-medium text-accent"
                >
                  Deploy to n8n
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDeploy(true)}
                  className="cursor-pointer rounded-lg bg-accent px-2.5 py-1 text-[11px] font-semibold text-on-primary"
                >
                  Deploy &amp; Activate
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {builtWorkflow.nodes.map((n) => (
                <span key={n.id} className="rounded-lg border border-hairline bg-surface px-2 py-1 text-[11px] text-ink">
                  {n.name}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Live Workflows & Failed Execution Healer */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="space-y-2 rounded-xl border border-hairline bg-surface-muted/40 p-3">
          <div className="flex items-center justify-between text-xs font-semibold text-ink">
            <span>Workflows ({workflows.length})</span>
            <button type="button" onClick={() => void refreshN8n()} className="cursor-pointer text-muted hover:text-ink">
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
          {workflows.length === 0 ? (
            <p className="text-xs text-muted">Connect n8n with API key to manage live workflows.</p>
          ) : (
            <div className="max-h-48 space-y-1.5 overflow-y-auto">
              {workflows.map((wf) => (
                <div key={wf.id} className="flex items-center justify-between rounded-lg border border-hairline bg-canvas/70 px-2.5 py-1.5 text-xs">
                  <span className="truncate font-medium text-ink">{wf.name}</span>
                  <button
                    type="button"
                    onClick={() => void toggleWorkflowActive(wf)}
                    className={`flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[10px] font-semibold ${
                      wf.active ? "bg-emerald-500/15 text-emerald-400" : "bg-surface text-muted"
                    }`}
                  >
                    <Power className="h-3 w-3" />
                    {wf.active ? "Active" : "Inactive"}
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="flex gap-1.5 pt-1">
            <input
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="Test Webhook URL…"
              className="flex-1 rounded-lg border border-hairline bg-canvas px-2.5 py-1 text-xs text-ink"
            />
            <button
              type="button"
              onClick={async () => {
                if (!webhookUrl.trim()) return;
                const r = await fetch("/api/n8n/webhook-trigger", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ url: webhookUrl.trim(), payload: { source: "AetherOS" } }),
                });
                toast[r.ok ? "success" : "error"](r.ok ? "Webhook triggered" : "Webhook failed");
              }}
              className="flex cursor-pointer items-center gap-1 rounded-lg border border-hairline bg-surface px-2.5 py-1 text-xs text-ink"
            >
              <Send className="h-3 w-3" />
              Trigger
            </button>
          </div>
        </div>

        <div className="space-y-2 rounded-xl border border-hairline bg-surface-muted/40 p-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
            <Activity className="h-3.5 w-3.5 text-accent" />
            Executions &amp; Self-Healer ({executions.length})
          </div>
          {diagnosis && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-200">
              {diagnosis}
            </div>
          )}
          {executions.length === 0 ? (
            <p className="text-xs text-muted">No recent executions loaded.</p>
          ) : (
            <div className="max-h-48 space-y-1.5 overflow-y-auto">
              {executions.map((ex) => (
                <div key={ex.id} className="flex items-center justify-between rounded-lg border border-hairline bg-canvas/70 px-2.5 py-1.5 text-xs">
                  <span className="truncate text-ink">
                    #{ex.id} · {ex.status || (ex.finished ? "success" : "error")}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleDiagnoseExecution(ex.id)}
                    className="cursor-pointer rounded border border-hairline px-2 py-0.5 text-[10px] font-medium text-accent hover:underline"
                  >
                    Diagnose &amp; Fix
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
