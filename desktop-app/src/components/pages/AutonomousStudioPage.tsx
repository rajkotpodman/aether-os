import React, { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Bot,
  Eye,
  OctagonAlert,
  Play,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
  Workflow,
} from "lucide-react";
import { toast } from "sonner";
import { isRealTauri } from "@/lib/runtime";
import { Page, PageHeader } from "@/components/ui/Page";

interface VoiceSkill {
  slug: string;
  name: string;
  description?: string;
  run_count?: number;
  actions?: unknown[];
}

interface AuditEntry {
  timestamp_ms?: number;
  action?: string;
  target?: string;
  status?: string;
  detail?: string;
}

export const AutonomousStudioPage: React.FC = () => {
  const realTauri = isRealTauri();
  const [screenWatching, setScreenWatching] = useState(true);
  const [halted, setHalted] = useState(false);
  const [skills, setSkills] = useState<VoiceSkill[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      if (!realTauri) {
        setSkills([]);
        setAudit([]);
        return;
      }
      const [watch, ks, sk, log] = await Promise.all([
        invoke<boolean>("pc_robot_get_screen_watching").catch(() => true),
        invoke<boolean>("pc_robot_kill_switch_status").catch(() => false),
        invoke<VoiceSkill[]>("pc_robot_list_skills").catch(() => []),
        invoke<AuditEntry[]>("pc_robot_read_audit_log", { limit: 30 }).catch(() => []),
      ]);
      setScreenWatching(Boolean(watch));
      setHalted(Boolean(ks));
      setSkills(Array.isArray(sk) ? sk : []);
      setAudit(Array.isArray(log) ? log : []);
    } finally {
      setLoading(false);
    }
  }, [realTauri]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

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
    toast[next ? "warning" : "success"](
      next ? "Emergency Kill Switch active" : "Autonomous execution resumed",
    );
  };

  const runSkill = async (slug: string, name: string) => {
    if (!realTauri) {
      toast.info(`Preview: would run skill "${name}"`);
      return;
    }
    try {
      await invoke("pc_robot_run_skill", { slugOrName: slug });
      toast.success(`Executed skill "${name}"`);
      void refresh();
    } catch (e) {
      toast.error(`Skill failed: ${String(e)}`);
    }
  };

  const deleteSkill = async (slug: string, name: string) => {
    if (!realTauri) return;
    try {
      await invoke("pc_robot_delete_skill", { slugOrName: slug });
      toast.success(`Deleted skill "${name}"`);
      void refresh();
    } catch (e) {
      toast.error(`Failed to delete: ${String(e)}`);
    }
  };

  return (
    <Page>
      <PageHeader
        title="Autonomous Studio"
        description="PC-Robot agent controls, learned voice skills, workflow replay, and screen perception watchers."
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
        {/* Agent Controls Grid */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="spatial-glass rounded-2xl p-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-2 text-xs font-semibold text-ink">
                <Eye className="h-4 w-4 text-accent" />
                Screen Perception Watcher
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  screenWatching
                    ? "bg-emerald-500/15 text-emerald-400"
                    : "bg-surface-strong text-muted"
                }`}
              >
                {screenWatching ? "ACTIVE" : "PAUSED"}
              </span>
            </div>
            <p className="mb-3 text-xs text-muted">
              Tracks active window & UI deltas for context-aware agent actions.
            </p>
            <button
              type="button"
              onClick={() => void toggleScreenWatch()}
              className="w-full cursor-pointer rounded-xl border border-hairline bg-surface-strong/70 py-1.5 text-xs font-medium text-ink transition hover:border-accent/40"
            >
              {screenWatching ? "Pause Watcher" : "Resume Watcher"}
            </button>
          </div>

          <div className="spatial-glass rounded-2xl p-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-2 text-xs font-semibold text-ink">
                <ShieldAlert className="h-4 w-4 text-rose-400" />
                Emergency Kill Switch
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  halted
                    ? "bg-rose-500/20 text-rose-400"
                    : "bg-emerald-500/15 text-emerald-400"
                }`}
              >
                {halted ? "HALTED" : "ARMED"}
              </span>
            </div>
            <p className="mb-3 text-xs text-muted">
              Immediately halts all mouse, keyboard, and UI automation tasks.
            </p>
            <button
              type="button"
              onClick={() => void toggleKillSwitch()}
              className={`flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border py-1.5 text-xs font-semibold transition ${
                halted
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                  : "border-rose-500/40 bg-rose-500/15 text-rose-300"
              }`}
            >
              <OctagonAlert className="h-3.5 w-3.5" />
              {halted ? "Resume Autonomous Engine" : "Trigger Stop (Ctrl+Shift+X)"}
            </button>
          </div>

          <div className="spatial-glass rounded-2xl p-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-2 text-xs font-semibold text-ink">
                <Bot className="h-4 w-4 text-accent" />
                Learned Voice Skills
              </span>
              <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-semibold text-accent">
                {skills.length} SAVED
              </span>
            </div>
            <p className="mb-3 text-xs text-muted">
              Reusable multi-step desktop workflows compiled from voice commands.
            </p>
            <div className="rounded-xl border border-hairline bg-surface-muted/70 px-3 py-1.5 text-center text-xs text-muted">
              Say &ldquo;Save this as a skill&rdquo; in Command Center
            </div>
          </div>
        </div>

        {/* Skills & Replay */}
        <div className="spatial-glass rounded-2xl p-5">
          <div className="mb-4 flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-accent" />
            <h2 className="text-sm font-semibold text-ink">Skills Library</h2>
          </div>
          {skills.length === 0 ? (
            <div className="rounded-xl border border-dashed border-hairline px-4 py-8 text-center text-xs text-muted">
              No saved voice skills yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {skills.map((skill) => (
                <div
                  key={skill.slug}
                  className="flex items-center justify-between gap-3 rounded-xl border border-hairline bg-surface-muted/60 p-3.5"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-ink">
                      {skill.name}
                    </div>
                    <div className="truncate text-xs text-muted">
                      {skill.description || `${skill.actions?.length ?? 0} steps`}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void runSkill(skill.slug, skill.name)}
                      className="flex cursor-pointer items-center gap-1 rounded-lg bg-accent/15 px-2.5 py-1.5 text-xs font-medium text-accent transition hover:bg-accent/25"
                    >
                      <Play className="h-3 w-3" />
                      Run
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteSkill(skill.slug, skill.name)}
                      className="cursor-pointer rounded-lg p-1.5 text-muted transition hover:bg-rose-500/15 hover:text-rose-400"
                      title="Delete skill"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Execution Audit / Replay */}
        <div className="spatial-glass rounded-2xl p-5">
          <div className="mb-4 flex items-center gap-2">
            <Workflow className="h-4 w-4 text-accent" />
            <h2 className="text-sm font-semibold text-ink">
              Action Audit & Replay Log
            </h2>
          </div>
          {audit.length === 0 ? (
            <div className="rounded-xl border border-dashed border-hairline px-4 py-8 text-center text-xs text-muted">
              No recent automation actions logged.
            </div>
          ) : (
            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {audit.map((entry, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-3 rounded-xl border border-hairline bg-surface-muted/50 px-3.5 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-medium text-ink">
                      {entry.action ?? "Action"}
                    </span>
                    {entry.target && (
                      <span className="text-muted"> · {entry.target}</span>
                    )}
                    {entry.detail && (
                      <p className="truncate text-[11px] text-muted">
                        {entry.detail}
                      </p>
                    )}
                  </div>
                  <span className="shrink-0 rounded-full border border-hairline bg-surface px-2 py-0.5 text-[10px] text-muted">
                    {entry.status ?? "ok"}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Page>
  );
};
