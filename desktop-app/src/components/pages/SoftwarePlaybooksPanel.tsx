import React, { useCallback, useEffect, useState } from "react";
import {
  BookMarked,
  Download,
  FileCode2,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  adviseSoftwareForTask,
  type SoftwareRecommendation,
} from "@/lib/softwareAdvisor";
import type { TaskPlaybook } from "@/lib/taskPlaybooks";

export const SoftwarePlaybooksPanel: React.FC = () => {
  const [goal, setGoal] = useState("video editing and audio dubbing");
  const [recommendations, setRecommendations] = useState<SoftwareRecommendation[]>(() =>
    adviseSoftwareForTask("video editing and audio dubbing"),
  );
  const [installName, setInstallName] = useState("");
  const [playbooks, setPlaybooks] = useState<TaskPlaybook[]>([]);
  const [busy, setBusy] = useState(false);
  const [addingSw, setAddingSw] = useState(false);
  const [swName, setSwName] = useState("");
  const [swCat, setSwCat] = useState("automation");
  const [swWinget, setSwWinget] = useState("");
  const [swUrl, setSwUrl] = useState("");
  const [swRating, setSwRating] = useState<"A+" | "A" | "B">("A+");

  const refreshPlaybooks = useCallback(async () => {
    try {
      const r = await fetch("/api/playbooks");
      if (r.ok) {
        const d = (await r.json()) as { playbooks?: TaskPlaybook[] };
        setPlaybooks(d.playbooks ?? []);
      }
    } catch {
      // ignore offline
    }
  }, []);

  useEffect(() => {
    void refreshPlaybooks();
  }, [refreshPlaybooks]);

  const handleAdvise = async () => {
    if (!goal.trim()) return;
    setBusy(true);
    try {
      const r = await fetch("/api/software/advise", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ goal }),
      });
      if (r.ok) {
        const d = (await r.json()) as { recommendations?: SoftwareRecommendation[] };
        if (d.recommendations) {
          setRecommendations(d.recommendations);
          return;
        }
      }
    } catch {
      // offline fallback
    } finally {
      setBusy(false);
    }
    setRecommendations(adviseSoftwareForTask(goal));
  };

  const handleAutoInstall = async (name: string) => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      const r = await fetch("/api/software/auto-install", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim() }),
      });
      const d = (await r.json()) as { ok?: boolean; error?: string; openedUrl?: string };
      if (r.ok && d.ok) {
        toast.success(
          d.openedUrl
            ? `Opened verified official download page for ${name}`
            : `WinGet install triggered for ${name}`,
        );
      } else {
        toast.error(d.error || `Could not resolve official source for ${name}`);
      }
    } catch {
      toast.error("Backend offline — start server to run WinGet/official install");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="spatial-glass space-y-5 rounded-2xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
            <Sparkles className="h-4 w-4 text-accent" />
            Smart Software Advisor &amp; Saved Task Playbooks Vault
          </h2>
          <p className="text-xs text-muted">
            Dual-scored software recommendations (Task Fit + AetherOS Control Rating), official adware-free installer, and standalone `.playbook.json` files.
          </p>
        </div>
      </div>

      {/* Software Advisor & Direct Installer */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="space-y-3 rounded-xl border border-hairline bg-surface-muted/40 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-semibold text-ink">
              1. Ask Software Advisor for Any Task
            </div>
            <button
              type="button"
              data-testid="add-custom-software-btn"
              onClick={() => setAddingSw((v) => !v)}
              className="cursor-pointer text-[11px] font-medium text-accent hover:underline"
            >
              + Add Custom Software
            </button>
          </div>
          {addingSw && (
            <div className="grid grid-cols-1 gap-1.5 rounded-lg border border-hairline bg-canvas p-2.5 md:grid-cols-2">
              <input
                type="text"
                value={swName}
                onChange={(e) => setSwName(e.target.value)}
                placeholder="Software Name"
                className="rounded border border-hairline bg-surface px-2 py-1 text-xs text-ink"
              />
              <input
                type="text"
                value={swCat}
                onChange={(e) => setSwCat(e.target.value)}
                placeholder="Category"
                className="rounded border border-hairline bg-surface px-2 py-1 text-xs text-ink"
              />
              <input
                type="text"
                value={swWinget}
                onChange={(e) => setSwWinget(e.target.value)}
                placeholder="WinGet ID (optional)"
                className="rounded border border-hairline bg-surface px-2 py-1 text-xs text-ink"
              />
              <input
                type="text"
                value={swUrl}
                onChange={(e) => setSwUrl(e.target.value)}
                placeholder="Official HTTPS URL"
                className="rounded border border-hairline bg-surface px-2 py-1 text-xs text-ink"
              />
              <select
                value={swRating}
                onChange={(e) => setSwRating(e.target.value as "A+" | "A" | "B")}
                className="rounded border border-hairline bg-surface px-2 py-1 text-xs text-ink"
              >
                <option value="A+">A+ Native CLI/API</option>
                <option value="A">A CDP/UIA Automatable</option>
                <option value="B">B Vision-Assisted GUI</option>
              </select>
              <button
                type="button"
                onClick={async () => {
                  if (!swName.trim() || !swUrl.trim()) return;
                  const item = {
                    id: `sw-${Date.now()}`,
                    name: swName.trim(),
                    category: swCat.trim(),
                    wingetId: swWinget.trim() || undefined,
                    officialUrl: swUrl.trim(),
                    controlRating: swRating,
                  };
                  const r = await fetch("/api/registry/items", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ bucket: "customSoftware", action: "add", item }),
                  });
                  if (r.ok) {
                    setSwName("");
                    setSwUrl("");
                    setAddingSw(false);
                    toast.success(`Added "${item.name}" to Software Advisor catalog`);
                  }
                }}
                className="cursor-pointer rounded bg-accent px-2.5 py-1 text-xs font-semibold text-on-primary"
              >
                Save Software
              </button>
            </div>
          )}
          <div className="flex gap-2">
            <input
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="e.g. video editing, web scraping, pdf merging…"
              className="flex-1 rounded-lg border border-hairline bg-canvas px-3 py-1.5 text-xs text-ink"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleAdvise()}
              className="flex cursor-pointer items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-on-primary"
            >
              <Search className="h-3.5 w-3.5" />
              Advise
            </button>
          </div>

          <div className="space-y-2">
            {recommendations.map((rec) => (
              <div
                key={rec.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-hairline bg-canvas/70 p-2.5 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 font-medium text-ink">
                    <span>{rec.name}</span>
                    <span className="rounded bg-accent/15 px-1.5 py-0.5 text-[10px] font-semibold text-accent">
                      {rec.controlRating}
                    </span>
                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-400">
                      Fit {rec.taskFitScore}%
                    </span>
                  </div>
                  <div className="truncate text-[11px] text-muted">
                    {rec.controlReason} · {rec.hardwareFitNote}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleAutoInstall(rec.name)}
                  className="flex cursor-pointer items-center gap-1 rounded-lg border border-hairline bg-surface px-2.5 py-1 text-[11px] font-medium text-ink hover:border-accent/40"
                >
                  <Download className="h-3 w-3" />
                  Install
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Direct Official Installer + Playbooks Vault */}
        <div className="space-y-3 rounded-xl border border-hairline bg-surface-muted/40 p-4">
          <div className="text-xs font-semibold text-ink">
            2. Direct Official Software Finder &amp; Installer
          </div>
          <div className="flex gap-2">
            <input
              value={installName}
              onChange={(e) => setInstallName(e.target.value)}
              placeholder="Say or type any software (e.g. obs, vlc, blender, audacity)…"
              className="flex-1 rounded-lg border border-hairline bg-canvas px-3 py-1.5 text-xs text-ink"
            />
            <button
              type="button"
              disabled={busy || !installName.trim()}
              onClick={() => void handleAutoInstall(installName)}
              className="flex cursor-pointer items-center gap-1 rounded-lg border border-hairline bg-surface px-3 py-1.5 text-xs font-medium text-ink"
            >
              <Download className="h-3.5 w-3.5 text-accent" />
              Official Install
            </button>
          </div>

          <div className="border-t border-hairline pt-3">
            <div className="mb-2 flex items-center justify-between text-xs font-semibold text-ink">
              <span className="flex items-center gap-1.5">
                <BookMarked className="h-4 w-4 text-accent" />
                Saved Task Playbooks ({playbooks.length})
              </span>
              <button
                type="button"
                onClick={() => void refreshPlaybooks()}
                className="cursor-pointer text-muted hover:text-ink"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
            {playbooks.length === 0 ? (
              <p className="text-xs text-muted">
                Complete any multi-step task in Command Center and click &ldquo;Save Separate Task File&rdquo; to build your reusable playbook vault.
              </p>
            ) : (
              <div className="max-h-48 space-y-1.5 overflow-y-auto">
                {playbooks.map((pb) => (
                  <div
                    key={pb.slug}
                    className="flex items-center justify-between gap-2 rounded-lg border border-hairline bg-canvas/70 px-2.5 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-medium text-ink">
                        <FileCode2 className="h-3.5 w-3.5 text-accent" />
                        <span className="truncate">{pb.title}</span>
                        <span className="rounded bg-surface px-1.5 py-0.5 text-[10px] text-muted">
                          {pb.steps.length} steps · {pb.runCount} runs
                        </span>
                      </div>
                      <div className="truncate font-mono text-[10px] text-muted">
                        {pb.slug}.playbook.json
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={async () => {
                          await fetch(`/api/playbooks/${encodeURIComponent(pb.slug)}/run`, { method: "POST" });
                          toast.success(`Loaded playbook: ${pb.title}`);
                          void refreshPlaybooks();
                        }}
                        className="flex cursor-pointer items-center gap-1 rounded bg-accent/15 px-2 py-1 text-[10px] font-medium text-accent"
                      >
                        <Play className="h-3 w-3" />
                        Run
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await fetch(`/api/playbooks/${encodeURIComponent(pb.slug)}`, { method: "DELETE" });
                          void refreshPlaybooks();
                        }}
                        className="cursor-pointer rounded p-1 text-muted hover:text-rose-400"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
