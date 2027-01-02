import React, { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Bot,
  Eye,
  OctagonAlert,
  Play,
  Plug,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  Workflow,
} from "lucide-react";
import { toast } from "sonner";
import { isRealTauri } from "@/lib/runtime";
import {
  loadAgentPersona,
  saveAgentPersona,
  type AgentPersona,
} from "@/lib/agentSafety";
import type { CustomPersonaDef } from "@/lib/customRegistry";
import { Page, PageHeader } from "@/components/ui/Page";
import { N8nMasterStudio } from "./N8nMasterStudio";
import { BrowserMicrosoftHub } from "./BrowserMicrosoftHub";
import { SoftwarePlaybooksPanel } from "./SoftwarePlaybooksPanel";

interface VoiceSkill {
  slug: string;
  name: string;
  description?: string;
  actions?: unknown[];
}

interface AuditEntry {
  timestamp_ms?: number;
  action?: string;
  target?: string;
  status?: string;
  detail?: string;
}

interface ManagedProcess {
  id: string;
  name: string;
  command: string;
  pid?: number;
  status: string;
  ports: number[];
  logs: string[];
}

interface McpServer {
  id: string;
  name: string;
  transport: "stdio" | "http";
  commandOrUrl: string;
  enabled: boolean;
  status: string;
  toolCount: number;
}

interface UndoEntry {
  id: string;
  timestamp: string;
  action: string;
  filePath: string;
  restored: boolean;
}

const PERSONA_CARDS: Array<{
  id: AgentPersona;
  title: string;
  desc: string;
}> = [
  {
    id: "voice_chat_only",
    title: "Voice Chat Only",
    desc: "Disables all PC mutation, shell, and GUI automation tools.",
  },
  {
    id: "office_helper",
    title: "Office Helper",
    desc: "Allows Tier 0–1 read/local tools and asks approval for Tier 2 mutations.",
  },
  {
    id: "full_autonomous",
    title: "Full Autonomous Engineer",
    desc: "Unlocks Ollama, Git clone/run, WinGet, PowerShell, GUI & MCP under 4-Tier Gate.",
  },
];

export const AutonomousStudioPage: React.FC = () => {
  const realTauri = isRealTauri();
  const [persona, setPersona] = useState<AgentPersona>(() => loadAgentPersona());
  const [screenWatching, setScreenWatching] = useState(true);
  const [halted, setHalted] = useState(false);
  const [skills, setSkills] = useState<VoiceSkill[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [processes, setProcesses] = useState<ManagedProcess[]>([]);
  const [selectedProcLogs, setSelectedProcLogs] = useState<string[] | null>(null);
  const [mcpServers, setMcpServers] = useState<McpServer[]>([]);
  const [undoEntries, setUndoEntries] = useState<UndoEntry[]>([]);
  const [customPersonas, setCustomPersonas] = useState<CustomPersonaDef[]>([]);
  const [addingPersona, setAddingPersona] = useState(false);
  const [pName, setPName] = useState("");
  const [pDesc, setPDesc] = useState("");
  const [pTier, setPTier] = useState<0 | 1 | 2>(1);

  useEffect(() => {
    void fetch("/api/registry")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const list = (d as { registry?: { customPersonas?: CustomPersonaDef[] } } | null)?.registry?.customPersonas;
        if (Array.isArray(list)) setCustomPersonas(list);
      })
      .catch(() => {});
  }, []);
  const [showAddMcp, setShowAddMcp] = useState(false);
  const [newMcpName, setNewMcpName] = useState("");
  const [newMcpTransport, setNewMcpTransport] = useState<"stdio" | "http">("stdio");
  const [newMcpTarget, setNewMcpTarget] = useState("");
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [procRes, mcpRes, undoRes] = await Promise.all([
        fetch("/api/agent/processes").then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch("/api/mcp/servers").then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch("/api/agent/undo").then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);
      if (procRes?.processes) setProcesses(procRes.processes as ManagedProcess[]);
      if (mcpRes?.servers) setMcpServers(mcpRes.servers as McpServer[]);
      if (undoRes?.entries) setUndoEntries(undoRes.entries as UndoEntry[]);

      if (realTauri) {
        const [watch, ks, sk, log] = await Promise.all([
          invoke<boolean>("pc_robot_get_screen_watching").catch(() => true),
          invoke<boolean>("pc_robot_kill_switch_status").catch(() => false),
          invoke<VoiceSkill[]>("pc_robot_list_skills").catch(() => []),
          invoke<AuditEntry[]>("pc_robot_read_audit_log", { limit: 25 }).catch(() => []),
        ]);
        setScreenWatching(Boolean(watch));
        setHalted(Boolean(ks));
        setSkills(Array.isArray(sk) ? sk : []);
        setAudit(Array.isArray(log) ? log : []);
      }
    } finally {
      setLoading(false);
    }
  }, [realTauri]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleSelectPersona = (next: AgentPersona) => {
    saveAgentPersona(next);
    setPersona(next);
    toast.success(`Switched persona to ${PERSONA_CARDS.find((c) => c.id === next)?.title}`);
  };

  const toggleScreenWatch = async () => {
    const next = !screenWatching;
    setScreenWatching(next);
    if (realTauri) {
      await invoke("pc_robot_set_screen_watching", { enabled: next }).catch(() => {});
    }
    toast.info(next ? "Screen Perception Watcher resumed" : "Screen Perception Watcher paused");
  };

  const toggleKillSwitch = async () => {
    const next = !halted;
    setHalted(next);
    if (realTauri) {
      await invoke(
        next ? "pc_robot_trigger_kill_switch" : "pc_robot_reset_kill_switch",
      ).catch(() => {});
    }
    await fetch("/api/agent/kill-switch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ active: next }),
    }).catch(() => {});
    toast[next ? "warning" : "success"](
      next ? "Emergency Kill Switch active (USER_CONTROL)" : "Autonomous execution resumed",
    );
    void refresh();
  };

  const stopManagedProcess = async (id: string) => {
    await fetch("/api/agent/processes/stop", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    }).catch(() => {});
    toast.info("Stopped background process");
    void refresh();
  };

  const handleUndo = async (id?: string) => {
    const resp = await fetch("/api/agent/undo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    }).catch(() => null);
    if (resp && resp.ok) {
      toast.success("Time Machine Undo restored file");
      void refresh();
    } else {
      toast.error("Nothing to undo");
    }
  };

  const handleAddMcp = async () => {
    if (!newMcpName.trim() || !newMcpTarget.trim()) return;
    await fetch("/api/mcp/servers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newMcpName.trim(),
        transport: newMcpTransport,
        commandOrUrl: newMcpTarget.trim(),
        enabled: true,
      }),
    });
    setNewMcpName("");
    setNewMcpTarget("");
    setShowAddMcp(false);
    void refresh();
  };

  const toggleMcp = async (srv: McpServer) => {
    await fetch("/api/mcp/servers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...srv, enabled: !srv.enabled }),
    });
    void refresh();
  };

  const testMcp = async (id: string) => {
    const r = await fetch("/api/mcp/servers/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    if (r.ok) {
      toast.success("MCP server checked (OSV & reachability)");
      void refresh();
    }
  };

  const deleteMcp = async (id: string) => {
    await fetch(`/api/mcp/servers/${encodeURIComponent(id)}`, { method: "DELETE" });
    void refresh();
  };

  return (
    <Page>
      <PageHeader
        title="Autonomous Studio"
        description="Least-privilege personas, 4-Tier Safety Gate, managed background processes, MCP Server Hub, and Time Machine Undo."
        actions={
          <button
            type="button"
            onClick={() => void refresh()}
            className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-hairline bg-surface px-3 py-1.5 text-xs font-medium text-ink transition hover:border-hairline-strong"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        }
      />

      <div className="space-y-6">
        {/* Least-Privilege Personas */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {PERSONA_CARDS.map((card) => {
            const active = persona === card.id;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => handleSelectPersona(card.id)}
                className={`spatial-glass cursor-pointer rounded-2xl p-4 text-start transition ${
                  active ? "border-accent bg-accent/10" : "hover:border-hairline-strong"
                }`}
              >
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-xs font-semibold text-ink">{card.title}</span>
                  {active && (
                    <span className="rounded-full bg-accent/20 px-2 py-0.5 text-[10px] font-semibold text-accent">
                      ACTIVE
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted">{card.desc}</p>
              </button>
            );
          })}
          {customPersonas.map((cp) => (
            <div key={cp.id} className="spatial-glass rounded-2xl p-4 text-start">
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-ink">{cp.name}</span>
                <div className="flex items-center gap-1.5">
                  <span className="rounded-full bg-surface px-2 py-0.5 text-[10px] text-muted">
                    Tier ≤ {cp.maxAutoTier}
                  </span>
                  <button
                    type="button"
                    data-testid={`delete-persona-${cp.id}`}
                    onClick={async () => {
                      if (!window.confirm(`Delete custom persona "${cp.name}"?`)) return;
                      const r = await fetch(`/api/registry/personas/${encodeURIComponent(cp.id)}`, {
                        method: "DELETE",
                      });
                      if (r.ok) {
                        setCustomPersonas((prev) => prev.filter((x) => x.id !== cp.id));
                        handleSelectPersona("office_helper");
                      }
                    }}
                    className="cursor-pointer rounded p-1 text-muted hover:text-rose-400"
                    title={`Delete ${cp.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <p className="text-xs text-muted">{cp.description}</p>
            </div>
          ))}
        </div>

        <div>
          <button
            type="button"
            data-testid="create-custom-persona-btn"
            onClick={() => setAddingPersona((v) => !v)}
            className="cursor-pointer rounded-xl border border-hairline bg-surface px-3 py-1.5 text-xs font-medium text-accent hover:border-accent/50"
          >
            + Create Custom Safety Persona
          </button>
          {addingPersona && (
            <div className="spatial-glass mt-2 grid grid-cols-1 gap-2 rounded-2xl p-3 md:grid-cols-4">
              <input
                type="text"
                value={pName}
                onChange={(e) => setPName(e.target.value)}
                placeholder="Persona Name (e.g. Research Reviewer)"
                className="rounded-xl border border-hairline bg-canvas px-2.5 py-1.5 text-xs text-ink"
              />
              <input
                type="text"
                value={pDesc}
                onChange={(e) => setPDesc(e.target.value)}
                placeholder="Description & allowed scope"
                className="rounded-xl border border-hairline bg-canvas px-2.5 py-1.5 text-xs text-ink"
              />
              <select
                value={pTier}
                onChange={(e) => setPTier(Number(e.target.value) as 0 | 1 | 2)}
                className="rounded-xl border border-hairline bg-canvas px-2.5 py-1.5 text-xs text-ink"
              >
                <option value={0}>Max Auto Tier 0 (Read-Only)</option>
                <option value={1}>Max Auto Tier 1 (Local Reversible)</option>
                <option value={2}>Max Auto Tier 2 (With Confirm)</option>
              </select>
              <button
                type="button"
                onClick={async () => {
                  if (!pName.trim()) return;
                  const item: CustomPersonaDef = {
                    id: `persona-${Date.now()}`,
                    name: pName.trim(),
                    description: pDesc.trim() || "Custom safety persona",
                    maxAutoTier: pTier,
                  };
                  const r = await fetch("/api/registry/items", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ bucket: "customPersonas", action: "add", item }),
                  });
                  if (r.ok) {
                    setCustomPersonas((prev) => [...prev, item]);
                    setPName("");
                    setPDesc("");
                    setAddingPersona(false);
                    toast.success(`Created persona "${item.name}"`);
                  }
                }}
                className="cursor-pointer rounded-xl bg-accent px-3 py-1.5 text-xs font-semibold text-on-primary"
              >
                Save Persona
              </button>
            </div>
          )}
        </div>

        {/* Watcher & Kill Switch */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="spatial-glass flex items-center justify-between gap-4 rounded-2xl p-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-ink">
                <Eye className="h-4 w-4 text-accent" />
                Screen Perception Watcher
              </div>
              <p className="text-xs text-muted">Tracks active window & UIA deltas.</p>
            </div>
            <button
              type="button"
              onClick={() => void toggleScreenWatch()}
              className="cursor-pointer rounded-xl border border-hairline bg-surface-strong/70 px-3 py-1.5 text-xs font-medium text-ink"
            >
              {screenWatching ? "Pause" : "Resume"}
            </button>
          </div>

          <div className="spatial-glass flex items-center justify-between gap-4 rounded-2xl p-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-ink">
                <ShieldAlert className="h-4 w-4 text-rose-400" />
                Emergency Kill Switch (Ctrl+Shift+X)
              </div>
              <p className="text-xs text-muted">
                {halted ? "HALTED (USER_CONTROL)" : "Armed — stops all steps & child processes."}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void toggleKillSwitch()}
              className={`flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                halted
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                  : "border-rose-500/40 bg-rose-500/15 text-rose-300"
              }`}
            >
              <OctagonAlert className="h-3.5 w-3.5" />
              {halted ? "Resume" : "Stop All"}
            </button>
          </div>
        </div>

        {/* Running Managed Processes */}
        <div className="spatial-glass rounded-2xl p-5">
          <div className="mb-3 flex items-center gap-2">
            <Terminal className="h-4 w-4 text-accent" />
            <h2 className="text-sm font-semibold text-ink">
              Running Managed Processes ({processes.length})
            </h2>
          </div>
          {processes.length === 0 ? (
            <p className="text-xs text-muted">
              No background repo servers running. Ask AetherOS to clone and run a repository to manage it here.
            </p>
          ) : (
            <div className="space-y-2">
              {processes.map((proc) => (
                <div
                  key={proc.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hairline bg-surface-muted/60 px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-ink">
                      {proc.name} ({proc.status}) {proc.ports.length ? `· Ports: ${proc.ports.join(", ")}` : ""}
                    </div>
                    <div className="truncate font-mono text-[11px] text-muted">{proc.command}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedProcLogs(proc.logs)}
                      className="cursor-pointer rounded-lg border border-hairline px-2.5 py-1 text-[11px] text-ink"
                    >
                      Logs
                    </button>
                    {proc.status === "running" && (
                      <button
                        type="button"
                        onClick={() => void stopManagedProcess(proc.id)}
                        className="flex cursor-pointer items-center gap-1 rounded-lg bg-rose-500/15 px-2.5 py-1 text-[11px] font-medium text-rose-400"
                      >
                        <Square className="h-3 w-3" />
                        Stop
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
          {selectedProcLogs && (
            <pre className="mt-3 max-h-40 overflow-y-auto rounded-xl border border-hairline bg-black/50 p-3 font-mono text-[11px] text-slate-200">
              {selectedProcLogs.join("\n") || "(no output yet)"}
            </pre>
          )}
        </div>

        {/* Native MCP Server Hub */}
        <div className="spatial-glass rounded-2xl p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Plug className="h-4 w-4 text-accent" />
              <h2 className="text-sm font-semibold text-ink">MCP Server Hub</h2>
            </div>
            <button
              type="button"
              onClick={() => setShowAddMcp((v) => !v)}
              className="flex cursor-pointer items-center gap-1 rounded-xl border border-hairline bg-surface px-2.5 py-1 text-xs font-medium text-ink"
            >
              <Plus className="h-3.5 w-3.5" />
              Custom MCP Server
            </button>
          </div>

          {showAddMcp && (
            <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-hairline bg-surface-muted/60 p-3">
              <input
                value={newMcpName}
                onChange={(e) => setNewMcpName(e.target.value)}
                placeholder="Name (e.g. GitHub)"
                className="rounded-lg border border-hairline bg-canvas px-2.5 py-1.5 text-xs text-ink"
              />
              <select
                value={newMcpTransport}
                onChange={(e) => setNewMcpTransport(e.target.value as "stdio" | "http")}
                className="rounded-lg border border-hairline bg-canvas px-2.5 py-1.5 text-xs text-ink"
              >
                <option value="stdio">stdio</option>
                <option value="http">HTTP</option>
              </select>
              <input
                value={newMcpTarget}
                onChange={(e) => setNewMcpTarget(e.target.value)}
                placeholder="Command or URL"
                className="min-w-[200px] flex-1 rounded-lg border border-hairline bg-canvas px-2.5 py-1.5 text-xs text-ink"
              />
              <button
                type="button"
                onClick={() => void handleAddMcp()}
                className="cursor-pointer rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-on-primary"
              >
                Add
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {mcpServers.map((srv) => (
              <div
                key={srv.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-hairline bg-surface-muted/60 p-3 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 font-medium text-ink">
                    <ShieldCheck
                      className={`h-3.5 w-3.5 ${
                        srv.status === "advisory_warning" ? "text-amber-400" : "text-emerald-400"
                      }`}
                    />
                    <span>{srv.name}</span>
                    <span className="rounded bg-surface px-1.5 py-0.5 text-[10px] text-muted">
                      {srv.transport} · {srv.toolCount} tools
                    </span>
                  </div>
                  <div className="truncate font-mono text-[11px] text-muted">
                    {srv.commandOrUrl}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void toggleMcp(srv)}
                    className={`cursor-pointer rounded-lg px-2 py-1 text-[11px] font-medium ${
                      srv.enabled ? "bg-accent/15 text-accent" : "bg-surface text-muted"
                    }`}
                  >
                    {srv.enabled ? "ON" : "OFF"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void testMcp(srv.id)}
                    className="cursor-pointer rounded-lg border border-hairline px-2 py-1 text-[11px] text-ink"
                  >
                    Test
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteMcp(srv.id)}
                    className="cursor-pointer rounded-lg p-1 text-muted hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* n8n Master Studio */}
        <N8nMasterStudio />

        {/* Browser CDP & Microsoft Automation Hub */}
        <BrowserMicrosoftHub />

        {/* Smart Software Advisor & Saved Task Playbooks */}
        <SoftwarePlaybooksPanel />

        {/* Time Machine Undo History */}
        <div className="spatial-glass rounded-2xl p-5">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <RotateCcw className="h-4 w-4 text-accent" />
              <h2 className="text-sm font-semibold text-ink">
                Time Machine Undo History
              </h2>
            </div>
            {undoEntries.some((u) => !u.restored) && (
              <button
                type="button"
                onClick={() => void handleUndo()}
                className="cursor-pointer rounded-xl bg-accent/15 px-3 py-1 text-xs font-medium text-accent"
              >
                Undo Latest
              </button>
            )}
          </div>
          {undoEntries.length === 0 ? (
            <p className="text-xs text-muted">
              No file mutations recorded yet. Pre-overwrite snapshots appear here automatically.
            </p>
          ) : (
            <div className="space-y-2">
              {undoEntries.slice(0, 10).map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-hairline bg-surface-muted/60 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium text-ink">{entry.filePath}</div>
                    <div className="text-[11px] text-muted">
                      {entry.action} · {new Date(entry.timestamp).toLocaleTimeString()}
                    </div>
                  </div>
                  {entry.restored ? (
                    <span className="rounded-full bg-surface px-2 py-0.5 text-[10px] text-muted">
                      Restored
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleUndo(entry.id)}
                      className="cursor-pointer rounded-lg border border-accent/40 bg-accent/12 px-2.5 py-1 text-[11px] font-medium text-accent"
                    >
                      Restore
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Skills & Audit */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="spatial-glass rounded-2xl p-5">
            <div className="mb-3 flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-accent" />
              <h2 className="text-sm font-semibold text-ink">Voice Skills ({skills.length})</h2>
            </div>
            {skills.length === 0 ? (
              <p className="text-xs text-muted">No saved voice skills yet.</p>
            ) : (
              <div className="space-y-2">
                {skills.map((s) => (
                  <div key={s.slug} className="flex items-center justify-between rounded-xl border border-hairline bg-surface-muted/60 px-3 py-2 text-xs">
                    <span className="font-medium text-ink">{s.name}</span>
                    <button
                      type="button"
                      onClick={() => void invoke("pc_robot_run_skill", { slugOrName: s.slug })}
                      className="flex cursor-pointer items-center gap-1 rounded-lg bg-accent/15 px-2 py-1 text-[11px] text-accent"
                    >
                      <Play className="h-3 w-3" />
                      Run
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="spatial-glass rounded-2xl p-5">
            <div className="mb-3 flex items-center gap-2">
              <Workflow className="h-4 w-4 text-accent" />
              <h2 className="text-sm font-semibold text-ink">Action Audit Log</h2>
            </div>
            {audit.length === 0 ? (
              <p className="text-xs text-muted">No recent automation actions logged.</p>
            ) : (
              <div className="max-h-48 space-y-1.5 overflow-y-auto">
                {audit.map((a, i) => (
                  <div key={i} className="flex justify-between rounded-lg border border-hairline bg-surface-muted/50 px-2.5 py-1.5 text-[11px]">
                    <span className="truncate text-ink">{a.action ?? "Action"}</span>
                    <span className="text-muted">{a.status ?? "ok"}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </Page>
  );
};
