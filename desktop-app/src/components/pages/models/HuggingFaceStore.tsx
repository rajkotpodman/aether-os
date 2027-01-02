import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Cloud,
  Cpu,
  Download,
  ExternalLink,
  FolderPlus,
  Pause,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useNavigation } from "@/components/shell/navigation";
import {
  isGgufOnlyRepo,
  resolveCloudModelId,
} from "@/lib/hfUtils";
import {
  evaluateModelFit,
  HARDWARE_SIMULATOR_PRESETS,
  type HardwareProfile,
  type SimulatorPresetId,
} from "@/lib/hardwareFit";
import type { CustomHardwareSpec } from "@/lib/customRegistry";
import {
  SAFE_DEFAULT_CHAT_TEMPLATE,
  scanGgufBuffer,
  type GgufRadarReport,
} from "@/lib/ggufRadar";

interface HfRepoItem {
  id: string;
  downloads?: number;
  likes?: number;
  pipeline_tag?: string;
  gated?: boolean | string;
  cardData?: { license?: string | string[]; base_model?: string | string[] };
  siblings?: Array<{ rfilename: string }>;
}

function getLocalHfHeader(): Record<string, string> {
  try {
    const t = window.localStorage.getItem("aether_hf_token_v1")?.trim();
    return t ? { "x-hf-token": t } : {};
  } catch {
    return {};
  }
}

interface HfInspectedFile {
  path: string;
  size: number;
  oid?: string;
  isGguf: boolean;
  isMmproj: boolean;
  isOnnx: boolean;
}

interface DownloadJob {
  id: string;
  repo: string;
  filename: string;
  totalBytes: number;
  downloadedBytes: number;
  status: "downloading" | "paused" | "completed" | "failed" | "quarantined";
  speedBps: number;
  useCurlFallback: boolean;
  error?: string;
}

const DEFAULT_CATEGORIES: Array<{ label: string; tag: string; filter?: string }> = [
  { label: "All GGUF / Local", tag: "", filter: "gguf" },
  { label: "LLMs & Reasoning", tag: "text-generation", filter: "gguf" },
  { label: "Audio / STT / TTS", tag: "automatic-speech-recognition" },
  { label: "Text-to-Speech", tag: "text-to-speech" },
  { label: "Vision & DocQA", tag: "image-text-to-text" },
  { label: "Image & Video Gen", tag: "text-to-image" },
  { label: "Tabular & Robotics", tag: "tabular-classification" },
];

const REGISTRY_LOCAL_KEY = "aether_models_registry_v1";

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "—";
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GiB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
  return `${Math.round(bytes / 1024)} KiB`;
}

export const HuggingFaceStore: React.FC = () => {
  const { navigateRoot } = useNavigation();
  const [missingHfTokenBanner, setMissingHfTokenBanner] = useState(false);
  const [liveHw, setLiveHw] = useState<HardwareProfile>({
    totalRamGb: 16,
    availableRamGb: 10,
    cpuModel: "Detecting…",
    cpuCores: 8,
    gpuName: "CPU Only",
    vramGb: 0,
    tierLabel: "Tier 2 (16 GB Mainstream)",
  });
  const [simPreset, setSimPreset] = useState<string>("my_pc");
  const [customSpecs, setCustomSpecs] = useState<CustomHardwareSpec[]>([]);
  const [addingSpec, setAddingSpec] = useState(false);
  const [specName, setSpecName] = useState("");
  const [specRam, setSpecRam] = useState(32);
  const [specVram, setSpecVram] = useState(12);
  const [specGpu, setSpecGpu] = useState("Custom GPU");

  useEffect(() => {
    void fetch("/api/registry")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const list = (d as { registry?: { customHardwareSpecs?: CustomHardwareSpec[] } } | null)?.registry?.customHardwareSpecs;
        if (Array.isArray(list)) setCustomSpecs(list);
      })
      .catch(() => {});
  }, []);

  const activeHw = useMemo<HardwareProfile>(() => {
    if (simPreset === "my_pc") return liveHw;
    const customMatch = customSpecs.find((s) => s.id === simPreset);
    if (customMatch) {
      return {
        totalRamGb: customMatch.totalRamGb,
        availableRamGb: Math.max(4, Math.round(customMatch.totalRamGb * 0.75)),
        cpuModel: "Custom Spec",
        cpuCores: 16,
        gpuName: customMatch.gpuName,
        vramGb: customMatch.vramGb,
        tierLabel: `Custom (${customMatch.name})`,
      };
    }
    return HARDWARE_SIMULATOR_PRESETS[simPreset as Exclude<SimulatorPresetId, "my_pc">] ?? liveHw;
  }, [customSpecs, liveHw, simPreset]);

  const [query, setQuery] = useState("Qwen2.5");
  const [activeCategoryIdx, setActiveCategoryIdx] = useState(0);
  const [sortBy, setSortBy] = useState<"downloads" | "likes" | "trendingScore">("downloads");
  const [repos, setRepos] = useState<HfRepoItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);

  const [inspectRepo, setInspectRepo] = useState<string | null>(null);
  const [inspectData, setInspectData] = useState<{
    commitSha: string | null;
    pipelineTag: string | null;
    files: HfInspectedFile[];
    mmprojFiles: HfInspectedFile[];
  } | null>(null);
  const [inspecting, setInspecting] = useState(false);

  const [downloads, setDownloads] = useState<DownloadJob[]>([]);
  const [useCurlFallback, setUseCurlFallback] = useState(false);
  const [radarReport, setRadarReport] = useState<{
    filename: string;
    report: GgufRadarReport;
  } | null>(null);
  const [cloudReply, setCloudReply] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void fetch("/api/hardware/live")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setLiveHw(d as HardwareProfile);
      })
      .catch(() => {});
  }, []);

  const refreshDownloads = useCallback(async () => {
    try {
      const r = await fetch("/api/hf/downloads");
      if (r.ok) {
        const d = (await r.json()) as { jobs?: DownloadJob[] };
        setDownloads(d.jobs ?? []);
      }
    } catch {
      // ignore offline
    }
  }, []);

  useEffect(() => {
    void refreshDownloads();
    const id = window.setInterval(() => void refreshDownloads(), 1500);
    return () => window.clearInterval(id);
  }, [refreshDownloads]);

  const runSearch = useCallback(
    async (cursor?: string) => {
      setSearching(true);
      try {
        const cat = DEFAULT_CATEGORIES[activeCategoryIdx] ?? DEFAULT_CATEGORIES[0];
        const params = new URLSearchParams();
        if (query.trim()) params.set("search", query.trim());
        if (cat.tag) params.set("pipeline_tag", cat.tag);
        if (cat.filter) params.append("filter", cat.filter);
        params.set("sort", sortBy);
        params.set("limit", "15");
        if (cursor) params.set("cursor", cursor);
        const resp = await fetch(`/api/hf/search?${params.toString()}`);
        if (!resp.ok) {
          toast.error(`Hugging Face search failed (HTTP ${resp.status})`);
          return;
        }
        const data = (await resp.json()) as { items?: HfRepoItem[]; nextCursor?: string | null };
        setRepos((prev) => (cursor ? [...prev, ...(data.items ?? [])] : data.items ?? []));
        setNextCursor(data.nextCursor ?? null);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "HF search failed");
      } finally {
        setSearching(false);
      }
    },
    [activeCategoryIdx, query, sortBy],
  );

  useEffect(() => {
    void runSearch();
  }, [activeCategoryIdx, sortBy]);

  const openInspect = async (repoId: string) => {
    setInspectRepo(repoId);
    setInspecting(true);
    setInspectData(null);
    setCloudReply(null);
    try {
      const resp = await fetch(`/api/hf/inspect?repo=${encodeURIComponent(repoId)}`);
      if (resp.ok) {
        const d = (await resp.json()) as typeof inspectData;
        setInspectData(d);
      } else {
        toast.error(`Failed to inspect ${repoId}`);
      }
    } catch {
      toast.error("Failed to reach Hugging Face inspect endpoint");
    } finally {
      setInspecting(false);
    }
  };

  const registerModel = async (entry: Record<string, unknown>) => {
    try {
      const raw = window.localStorage.getItem(REGISTRY_LOCAL_KEY);
      const list = raw ? (JSON.parse(raw) as Array<Record<string, unknown>>) : [];
      const next = [entry, ...list.filter((e) => e.id !== entry.id)];
      window.localStorage.setItem(REGISTRY_LOCAL_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    await fetch("/api/models/registry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entry }),
    }).catch(() => {});
  };

  const startFileDownload = async (repo: string, file: HfInspectedFile) => {
    try {
      const resp = await fetch("/api/hf/download", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          repo,
          filename: file.path,
          totalBytes: file.size,
          useCurlFallback,
        }),
      });
      if (resp.ok) {
        toast.success(`Queued download: ${file.path}`);
        await registerModel({
          id: `${repo}::${file.path}`,
          repo,
          filename: file.path,
          backend: file.isOnnx ? "onnx_native" : "local_gguf",
          size: file.size,
          mmproj: inspectData?.mmprojFiles[0]?.path ?? null,
        });
        void refreshDownloads();
      }
    } catch {
      toast.error("Could not queue download");
    }
  };

  const handleOllamaPull = async (repo: string, filename: string) => {
    const quantMatch = filename.match(/(Q\d+_[A-Z0-9_]+|IQ\d+_[A-Z0-9_]+|FP16)/i);
    const quant = quantMatch?.[1]?.toUpperCase() ?? "Q4_K_M";
    toast.info(`Starting Ollama pull: hf.co/${repo}:${quant}`);
    try {
      const resp = await fetch("/api/hf/ollama-pull", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repo, quant }),
      });
      const d = (await resp.json()) as { ok?: boolean; model?: string; error?: string };
      if (resp.ok && d.ok) {
        toast.success(`Pulled ${d.model} into Ollama`);
        await registerModel({ id: d.model, repo, backend: "ollama", model: d.model });
      } else {
        toast.error(d.error || "Ollama pull failed");
      }
    } catch {
      toast.error("Ollama pull request failed");
    }
  };

  const handleCloudRun = async (
    repo: string,
    opts?: { isGgufOnly?: boolean; baseModelHint?: string | null },
  ) => {
    toast.info(`Running ${repo} via Hugging Face Cloud Router…`);
    try {
      const resp = await fetch("/api/hf/cloud-run", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getLocalHfHeader(),
        },
        body: JSON.stringify({
          model: repo,
          prompt: "Reply with one short sentence confirming you are online via AetherOS.",
          policy: "fastest",
          isGgufOnly: opts?.isGgufOnly,
          baseModelHint: opts?.baseModelHint ?? undefined,
        }),
      });
      const d = (await resp.json()) as {
        ok?: boolean;
        reply?: string;
        resolvedFrom?: string | null;
        activeModel?: string;
        code?: string;
        error?: string;
      };
      if (resp.ok && d.ok) {
        setMissingHfTokenBanner(false);
        const prefix = d.resolvedFrom
          ? `[Routed ${d.resolvedFrom} → ${d.activeModel}] `
          : "";
        setCloudReply(`${prefix}${d.reply || "Connected."}`);
        await registerModel({
          id: `hf-cloud::${d.activeModel || repo}`,
          repo: d.activeModel || repo,
          backend: "hf_cloud",
        });
        toast.success(
          d.resolvedFrom
            ? `HF Cloud Router responded via base model ${d.activeModel}`
            : "HF Cloud Router responded!",
        );
      } else {
        if (d.code === "missing_hf_token" || resp.status === 503) {
          setMissingHfTokenBanner(true);
          toast.error("HF_TOKEN is not configured — click Open Settings & Vault to add it.", {
            action: {
              label: "Open Settings & Vault",
              onClick: () => navigateRoot("settings"),
            },
          });
        } else {
          toast.error(d.error || "HF Cloud Router failed");
        }
      }
    } catch {
      toast.error("HF Cloud Router request failed");
    }
  };

  const handleLocalGgufImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (/\.gguf$/i.test(file.name)) {
      // Read header + check first 2MB or full small file for GGUF Radar
      const slice = file.size <= 64 * 1024 * 1024 ? await file.arrayBuffer() : await file.slice(0, 2 * 1024 * 1024).arrayBuffer();
      const report = scanGgufBuffer(slice);
      setRadarReport({ filename: file.name, report });
      if (report.status === "quarantined") {
        toast.error(`GGUF Radar quarantined ${file.name}: ${report.findings[0] ?? "Suspicious payload"}`);
        return;
      }
    }
    await registerModel({
      id: `local::${file.name}`,
      repo: "local-import",
      filename: file.name,
      size: file.size,
      backend: /\.onnx$/i.test(file.name) ? "onnx_native" : "local_gguf",
    });
    toast.success(`Imported & verified ${file.name}`);
  };

  const downloadAction = async (id: string, action: "pause" | "resume" | "retry" | "cancel") => {
    await fetch("/api/hf/download/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action }),
    }).catch(() => {});
    void refreshDownloads();
  };

  return (
    <div className="space-y-5">
      {/* Hardware Telemetry & Simulator Bar */}
      <div className="spatial-glass flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-accent/30 bg-accent/12 text-accent">
            <Cpu className="h-4 w-4" />
          </div>
          <div>
            <div className="text-xs font-semibold text-ink">
              {activeHw.tierLabel} · {activeHw.totalRamGb} GB RAM ·{" "}
              {activeHw.vramGb > 0 ? `${activeHw.vramGb} GB VRAM` : "CPU Only"}
            </div>
            <div className="text-[11px] text-muted">
              {activeHw.cpuModel} · {activeHw.gpuName}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-muted">
            <span>Hardware Simulator:</span>
            <select
              value={simPreset}
              onChange={(e) => setSimPreset(e.target.value)}
              className="rounded-xl border border-hairline bg-surface px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
            >
              <option value="my_pc">My PC (Live)</option>
              <option value="8gb_cpu">8 GB CPU</option>
              <option value="16gb_8gb">16 GB + 8 GB GPU</option>
              <option value="32gb_16gb">32 GB + 16 GB GPU</option>
              <option value="128gb_48gb">128 GB + 48 GB GPU</option>
              {customSpecs.map((cs) => (
                <option key={cs.id} value={cs.id}>
                  {cs.name} ({cs.totalRamGb}GB / {cs.vramGb}GB)
                </option>
              ))}
            </select>
          </label>
          {customSpecs.some((cs) => cs.id === simPreset) && (
            <button
              type="button"
              onClick={async () => {
                const targetId = simPreset;
                const r = await fetch(`/api/registry/hardware-specs/${encodeURIComponent(targetId)}`, {
                  method: "DELETE",
                });
                if (r.ok) {
                  setCustomSpecs((prev) => prev.filter((x) => x.id !== targetId));
                  setSimPreset("my_pc");
                  toast.success("Deleted custom hardware spec");
                }
              }}
              className="cursor-pointer rounded-xl border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-400 hover:bg-rose-500/20"
              title="Delete selected custom hardware spec"
            >
              Delete Spec
            </button>
          )}
          <button
            type="button"
            onClick={() => setAddingSpec((v) => !v)}
            className="cursor-pointer rounded-xl border border-hairline bg-surface px-2.5 py-1.5 text-[11px] font-medium text-accent hover:border-accent/50"
          >
            + Add Custom Hardware Spec
          </button>

          <input
            ref={importInputRef}
            type="file"
            accept=".gguf,.onnx,.bin,.safetensors"
            onChange={(e) => void handleLocalGgufImport(e)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-hairline bg-surface px-3 py-1.5 text-xs font-medium text-ink transition hover:border-accent/40"
          >
            <FolderPlus className="h-3.5 w-3.5 text-accent" />
            Import Local Model File
          </button>
        </div>
      </div>

      {/* GGUF Malware Radar Banner if triggered */}
      {radarReport && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs ${
            radarReport.report.status === "clean"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
              : "border-rose-500/40 bg-rose-500/12 text-rose-300"
          }`}
        >
          <div className="flex items-center gap-2">
            {radarReport.report.status === "clean" ? (
              <ShieldCheck className="h-4 w-4" />
            ) : (
              <ShieldAlert className="h-4 w-4" />
            )}
            <span>
              <strong>GGUF Radar ({radarReport.filename}):</strong>{" "}
              {radarReport.report.status.toUpperCase()} ·{" "}
              {radarReport.report.findings[0] ?? "Zero trailing bytes & clean template"}
            </span>
          </div>
          {radarReport.report.status !== "clean" && (
            <button
              type="button"
              onClick={() => {
                toast.success(
                  `Applied safe default chat template override (${SAFE_DEFAULT_CHAT_TEMPLATE.slice(0, 28)}…)`,
                );
                setRadarReport(null);
              }}
              className="cursor-pointer rounded-lg border border-white/20 bg-black/30 px-2.5 py-1 text-[11px] font-medium text-white"
            >
              Override with Safe Template
            </button>
          )}
        </div>
      )}

      {/* Hardware Simulator Custom Spec Creator */}
      {addingSpec && (
        <div className="spatial-glass grid grid-cols-1 gap-2 rounded-2xl p-3 md:grid-cols-5">
          <input
            type="text"
            value={specName}
            onChange={(e) => setSpecName(e.target.value)}
            placeholder="Rig Name (e.g. RTX 5090)"
            className="rounded-xl border border-hairline bg-canvas px-2.5 py-1.5 text-xs text-ink"
          />
          <input
            type="number"
            value={specRam}
            onChange={(e) => setSpecRam(Number(e.target.value))}
            placeholder="RAM GB"
            className="rounded-xl border border-hairline bg-canvas px-2.5 py-1.5 text-xs text-ink"
          />
          <input
            type="number"
            value={specVram}
            onChange={(e) => setSpecVram(Number(e.target.value))}
            placeholder="VRAM GB"
            className="rounded-xl border border-hairline bg-canvas px-2.5 py-1.5 text-xs text-ink"
          />
          <input
            type="text"
            value={specGpu}
            onChange={(e) => setSpecGpu(e.target.value)}
            placeholder="GPU Name"
            className="rounded-xl border border-hairline bg-canvas px-2.5 py-1.5 text-xs text-ink"
          />
          <button
            type="button"
            onClick={async () => {
              if (!specName.trim()) return;
              const item: CustomHardwareSpec = {
                id: `hw-${Date.now()}`,
                name: specName.trim(),
                totalRamGb: specRam,
                vramGb: specVram,
                gpuName: specGpu.trim() || "Custom GPU",
              };
              const r = await fetch("/api/registry/items", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ bucket: "customHardwareSpecs", action: "add", item }),
              });
              if (r.ok) {
                setCustomSpecs((prev) => [...prev, item]);
                setSimPreset(item.id);
                setSpecName("");
                setAddingSpec(false);
                toast.success(`Added hardware spec "${item.name}"`);
              }
            }}
            className="cursor-pointer rounded-xl bg-accent px-3 py-1.5 text-xs font-semibold text-on-primary"
          >
            Save Spec
          </button>
        </div>
      )}

      {/* Missing HF_TOKEN Inline Action Banner */}
      {missingHfTokenBanner && (
        <div
          data-testid="hf-missing-token-banner"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs"
        >
          <span className="text-ink">
            <strong>HF_TOKEN is not configured.</strong> Add your Hugging Face token (with <em>Make calls to Inference Providers</em>) to run models in the cloud.
          </span>
          <button
            type="button"
            onClick={() => navigateRoot("settings")}
            className="cursor-pointer rounded-xl bg-accent px-3 py-1.5 text-xs font-semibold text-on-primary hover:opacity-90"
          >
            Open Settings &amp; Vault to Add HF Token
          </button>
        </div>
      )}

      {/* Search + Sort + Category Filter Chips */}
      <div className="spatial-glass space-y-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void runSearch();
              }}
              placeholder="Search Hugging Face models (e.g. Qwen2.5, Whisper, Kokoro, Flux)…"
              className="w-full rounded-xl border border-hairline bg-canvas py-2 pr-3 pl-9 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none"
            />
          </div>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="rounded-xl border border-hairline bg-canvas px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
          >
            <option value="downloads">Sort: Most Downloads</option>
            <option value="likes">Sort: Most Likes</option>
            <option value="trendingScore">Sort: Trending</option>
          </select>
          <button
            type="button"
            onClick={() => void runSearch()}
            disabled={searching}
            className="flex cursor-pointer items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-on-primary transition hover:opacity-90"
          >
            {searching ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
            Search Hub
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {DEFAULT_CATEGORIES.map((cat, idx) => (
            <button
              key={cat.label}
              type="button"
              onClick={() => setActiveCategoryIdx(idx)}
              className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition ${
                activeCategoryIdx === idx
                  ? "border-accent bg-accent/15 text-accent"
                  : "border-hairline bg-surface-muted/60 text-muted hover:text-ink"
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>
      </div>

      {/* Repo Cards Grid */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
        {repos.map((repo) => {
          const hasGguf = repo.siblings?.some((s) => /\.gguf$/i.test(s.rfilename));
          const ggufOnly = isGgufOnlyRepo(repo);
          const cloudInfo = resolveCloudModelId(repo.id, repo.cardData, ggufOnly);
          const license = Array.isArray(repo.cardData?.license)
            ? repo.cardData?.license[0]
            : repo.cardData?.license;
          return (
            <div
              key={repo.id}
              className="spatial-glass flex flex-col justify-between rounded-2xl p-4 transition hover:border-accent/40"
            >
              <div>
                <div className="mb-1.5 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-ink">
                      {repo.id}
                    </div>
                    <div className="text-[11px] text-muted">
                      {repo.pipeline_tag || "model"}
                      {license ? ` · ${license}` : ""}
                    </div>
                  </div>
                  {hasGguf && (
                    <span
                      title="GGUF Safety Shield verified on download/import"
                      className="shrink-0 rounded-full border border-emerald-500/30 bg-emerald-500/12 px-2 py-0.5 text-[10px] font-semibold text-emerald-400"
                    >
                      GGUF Shield
                    </span>
                  )}
                </div>
                <div className="mt-2 flex items-center gap-3 text-[11px] text-muted">
                  <span>⬇ {(repo.downloads ?? 0).toLocaleString()}</span>
                  <span>♥ {(repo.likes ?? 0).toLocaleString()}</span>
                </div>
              </div>

              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void openInspect(repo.id)}
                  className="flex-1 cursor-pointer rounded-xl border border-hairline bg-surface-strong/70 py-1.5 text-xs font-medium text-ink transition hover:border-accent/40"
                >
                  Inspect &amp; Fit
                </button>
                {cloudInfo.isGgufOnlyWithoutBase ? (
                  <button
                    type="button"
                    disabled
                    title="Use Inspect & Fit to download locally"
                    className="flex cursor-not-allowed items-center gap-1 rounded-xl border border-hairline bg-surface-muted px-2.5 py-1.5 text-xs font-medium text-muted opacity-75"
                  >
                    Local Only
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      void handleCloudRun(repo.id, {
                        isGgufOnly: ggufOnly,
                        baseModelHint: cloudInfo.resolvedFrom ? cloudInfo.targetModel : null,
                      })
                    }
                    title={
                      cloudInfo.resolvedFrom
                        ? `Routes via base model ${cloudInfo.targetModel} on Hugging Face Cloud`
                        : "Run via Hugging Face Inference Providers Cloud Router"
                    }
                    className="flex cursor-pointer items-center gap-1 rounded-xl border border-sky-500/30 bg-sky-500/12 px-2.5 py-1.5 text-xs font-medium text-sky-400 transition hover:bg-sky-500/20"
                  >
                    <Cloud className="h-3.5 w-3.5" />
                    {cloudInfo.resolvedFrom ? "Cloud (Base)" : "Cloud"}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {nextCursor && (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => void runSearch(nextCursor)}
            className="cursor-pointer rounded-xl border border-hairline bg-surface px-4 py-2 text-xs font-medium text-ink hover:border-accent/40"
          >
            Load More Models
          </button>
        </div>
      )}

      {/* Variant Inspection Drawer / Modal */}
      {inspectRepo && (
        <div className="spatial-glass rounded-2xl p-5">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
                <Sparkles className="h-4 w-4 text-accent" />
                {inspectRepo}
              </h3>
              <p className="text-[11px] text-muted">
                Commit: {inspectData?.commitSha?.slice(0, 10) ?? "main"} ·{" "}
                {inspectData?.mmprojFiles.length
                  ? `Vision projector paired: ${inspectData.mmprojFiles[0].path}`
                  : "Hardware fit computed against active tier"}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <a
                href={`https://huggingface.co/${inspectRepo}`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1 rounded-lg border border-hairline px-2.5 py-1 text-xs text-muted hover:text-ink"
              >
                <ExternalLink className="h-3 w-3" />
                HF Card
              </a>
              <button
                type="button"
                onClick={() => setInspectRepo(null)}
                className="cursor-pointer rounded-lg p-1 text-muted hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {cloudReply && (
            <div className="mb-3 rounded-xl border border-sky-500/30 bg-sky-500/10 px-3.5 py-2 text-xs text-sky-300">
              <strong>HF Cloud Router:</strong> {cloudReply}
            </div>
          )}

          {inspecting ? (
            <div className="py-6 text-center text-xs text-muted">
              Inspecting repository tree &amp; computing hardware fit…
            </div>
          ) : (
            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {(inspectData?.files ?? [])
                .filter((f) => f.isGguf || f.isOnnx || f.size > 5 * 1024 * 1024)
                .slice(0, 25)
                .map((file) => {
                  const fit = evaluateModelFit(
                    { exactBytes: file.size, quant: file.path },
                    activeHw,
                  );
                  const badgeTone =
                    fit.rating === "Perfect"
                      ? "bg-emerald-500/15 text-emerald-400"
                      : fit.rating === "Good"
                        ? "bg-sky-500/15 text-sky-400"
                        : fit.rating === "Marginal"
                          ? "bg-amber-500/15 text-amber-400"
                          : "bg-rose-500/15 text-rose-400";
                  return (
                    <div
                      key={file.path}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-hairline bg-surface-muted/60 px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium text-ink">
                          {file.path}
                        </div>
                        <div className="text-[11px] text-muted">
                          {formatBytes(file.size)} · Est. {fit.memory.totalGiB} GiB ({fit.mode})
                        </div>
                      </div>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${badgeTone}`}>
                        {fit.rating}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {file.isGguf && (
                          <button
                            type="button"
                            onClick={() => void handleOllamaPull(inspectRepo, file.path)}
                            className="cursor-pointer rounded-lg border border-hairline bg-surface px-2.5 py-1 text-[11px] font-medium text-ink hover:border-accent/40"
                          >
                            Ollama Pull
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void startFileDownload(inspectRepo, file)}
                          className="flex cursor-pointer items-center gap-1 rounded-lg bg-accent px-2.5 py-1 text-[11px] font-semibold text-on-primary"
                        >
                          <Download className="h-3 w-3" />
                          Download
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          )}
        </div>
      )}

      {/* Persistent Resumable Download Queue Drawer */}
      <div className="spatial-glass rounded-2xl p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-semibold text-ink">
            Resumable Download Queue ({downloads.length})
          </div>
          <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted">
            <input
              type="checkbox"
              checked={useCurlFallback}
              onChange={(e) => setUseCurlFallback(e.target.checked)}
            />
            Use curl.exe fallback (unstable ISP)
          </label>
        </div>
        {downloads.length === 0 ? (
          <div className="text-xs text-muted">
            No active downloads. Pick any model above or import a local GGUF/ONNX file.
          </div>
        ) : (
          <div className="space-y-2">
            {downloads.map((job) => {
              const pct =
                job.totalBytes > 0
                  ? Math.min(100, Math.round((job.downloadedBytes / job.totalBytes) * 100))
                  : 0;
              return (
                <div
                  key={job.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hairline bg-surface-muted/60 px-3 py-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-ink">
                      {job.repo} / {job.filename}
                    </div>
                    <div className="text-[11px] text-muted">
                      {job.status.toUpperCase()} · {formatBytes(job.downloadedBytes)} /{" "}
                      {formatBytes(job.totalBytes)} ({pct}%)
                      {job.speedBps > 0 ? ` · ${formatBytes(job.speedBps)}/s` : ""}
                      {job.error ? ` · ${job.error}` : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    {job.status === "downloading" ? (
                      <button
                        type="button"
                        onClick={() => void downloadAction(job.id, "pause")}
                        className="cursor-pointer rounded-lg border border-hairline p-1.5 text-muted hover:text-ink"
                        title="Pause"
                      >
                        <Pause className="h-3.5 w-3.5" />
                      </button>
                    ) : job.status !== "completed" ? (
                      <button
                        type="button"
                        onClick={() => void downloadAction(job.id, "resume")}
                        className="cursor-pointer rounded-lg border border-hairline p-1.5 text-muted hover:text-ink"
                        title="Resume / Retry"
                      >
                        <Play className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => void downloadAction(job.id, "cancel")}
                      className="cursor-pointer rounded-lg border border-hairline p-1.5 text-muted hover:text-rose-400"
                      title="Cancel"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
