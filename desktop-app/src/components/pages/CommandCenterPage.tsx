import React, { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Activity,
  Clock,
  MessageSquare,
  RefreshCw,
  Terminal,
  Zap,
} from "lucide-react";
import { isRealTauri } from "@/lib/runtime";
import { AssistantPage } from "./AssistantPage";
import { ShortcutsCard } from "./home/ShortcutsCard";
import { ModelsCard } from "./home/ModelsCard";
import { RecentCard } from "./home/RecentCard";

interface AuditEntry {
  timestamp_ms?: number;
  action?: string;
  target?: string;
  status?: string;
  detail?: string;
}

type CommandTab = "live" | "timeline";

export const CommandCenterPage: React.FC = () => {
  const realTauri = isRealTauri();
  const [tab, setTab] = useState<CommandTab>("live");
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);

  const loadAudit = async () => {
    setLoadingAudit(true);
    try {
      if (realTauri) {
        const res = await invoke<AuditEntry[]>("pc_robot_read_audit_log", {
          limit: 25,
        });
        setAuditEntries(Array.isArray(res) ? res : []);
      } else {
        setAuditEntries([]);
      }
    } catch {
      setAuditEntries([]);
    } finally {
      setLoadingAudit(false);
    }
  };

  useEffect(() => {
    if (tab === "timeline") {
      void loadAudit();
    }
  }, [tab]);

  return (
    <div className="flex h-full flex-col">
      {/* Compact Spatial Sub-Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-6 py-3 sm:px-10">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-accent/30 bg-accent/12 text-accent">
            <Terminal className="h-4 w-4" />
          </div>
          <div>
            <h1 className="text-sm font-semibold tracking-tight text-ink">
              Command Center
            </h1>
            <p className="text-[11px] text-muted">
              Live Talk, AI Chat, Dictation & Mission Execution Timeline
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 rounded-xl border border-hairline bg-surface-muted p-1">
          <button
            type="button"
            onClick={() => setTab("live")}
            className={`flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              tab === "live"
                ? "bg-surface text-ink shadow-sm"
                : "text-muted hover:text-ink"
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            Live Talk & Chat
          </button>
          <button
            type="button"
            onClick={() => setTab("timeline")}
            className={`flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              tab === "timeline"
                ? "bg-surface text-ink shadow-sm"
                : "text-muted hover:text-ink"
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            Mission Timeline
          </button>
        </div>
      </div>

      {tab === "live" ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <AssistantPage />
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6 sm:px-10">
          <div className="mx-auto max-w-5xl space-y-8">
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
              <ShortcutsCard />
              <ModelsCard />
            </div>

            <div className="spatial-glass rounded-2xl p-5">
              <div className="mb-4 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Zap className="h-4 w-4 text-accent" />
                  <h2 className="text-sm font-semibold text-ink">
                    Mission Execution Timeline
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => void loadAudit()}
                  className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-hairline bg-surface-strong/60 px-2.5 py-1 text-xs text-muted transition hover:text-ink"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${loadingAudit ? "animate-spin" : ""}`}
                  />
                  Refresh
                </button>
              </div>
              {auditEntries.length === 0 ? (
                <div className="rounded-xl border border-dashed border-hairline px-4 py-8 text-center text-xs text-muted">
                  No autonomous mission events recorded yet. Trigger a voice
                  command or run a skill in Autonomous Studio to see live
                  execution steps here.
                </div>
              ) : (
                <div className="space-y-2">
                  {auditEntries.map((entry, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between gap-3 rounded-xl border border-hairline bg-surface-muted/60 px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Clock className="h-3.5 w-3.5 shrink-0 text-accent" />
                        <div className="min-w-0">
                          <div className="truncate font-medium text-ink">
                            {entry.action ?? "Action"}
                            {entry.target ? ` · ${entry.target}` : ""}
                          </div>
                          {entry.detail && (
                            <div className="truncate text-[11px] text-muted">
                              {entry.detail}
                            </div>
                          )}
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full border border-hairline bg-surface px-2 py-0.5 text-[10px] font-medium text-muted">
                        {entry.status ?? "done"}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <RecentCard />
          </div>
        </div>
      )}
    </div>
  );
};
