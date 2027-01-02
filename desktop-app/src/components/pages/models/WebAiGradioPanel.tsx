import React, { useCallback, useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Chrome,
  Globe,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import type {
  AetherCustomRegistry,
  DynamicAiCategory,
  FallbackChainEntry,
  GradioSpaceConfig,
  WebAiConnector,
} from "@/lib/customRegistry";
import type { CustomProviderProfile } from "@/lib/customProviders";

interface WebAiGradioPanelProps {
  categories: DynamicAiCategory[];
}

export const WebAiGradioPanel: React.FC<WebAiGradioPanelProps> = ({
  categories,
}) => {
  const [connectors, setConnectors] = useState<WebAiConnector[]>([]);
  const [spaces, setSpaces] = useState<GradioSpaceConfig[]>([]);
  const [customProfiles, setCustomProfiles] = useState<CustomProviderProfile[]>([]);
  const [fallbackChains, setFallbackChains] = useState<Record<string, FallbackChainEntry[]>>({});
  const [chainCategory, setChainCategory] = useState("assistant");

  // New Web-AI form
  const [wName, setWName] = useState("");
  const [wUrl, setWUrl] = useState("https://");
  const [wCat, setWCat] = useState("assistant");
  const [wPromptSel, setWPromptSel] = useState("textarea");
  const [wSubmitSel, setWSubmitSel] = useState("button[type='submit']");
  const [wResultSel, setWResultSel] = useState(".prose");
  const [teaching, setTeaching] = useState(false);
  const [webTestOutput, setWebTestOutput] = useState<string | null>(null);

  // New Gradio Space form
  const [gName, setGName] = useState("");
  const [gSlug, setGSlug] = useState("");
  const [gCat, setGCat] = useState("assistant");
  const [gHost, setGHost] = useState("");
  const [gPrefix, setGPrefix] = useState<"/gradio_api" | "">("/gradio_api");
  const [gEndpoint, setGEndpoint] = useState("/predict");
  const [gEndpoints, setGEndpoints] = useState<Array<{ name: string }>>([]);
  const [gInspecting, setGInspecting] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [regResp, provResp] = await Promise.all([
        fetch("/api/registry"),
        fetch("/api/providers/custom"),
      ]);
      if (regResp.ok) {
        const d = (await regResp.json()) as { registry?: AetherCustomRegistry };
        if (d.registry) {
          setConnectors(d.registry.webAiConnectors ?? []);
          setSpaces(d.registry.gradioSpaces ?? []);
          setFallbackChains(d.registry.fallbackChains ?? {});
        }
      }
      if (provResp.ok) {
        const p = (await provResp.json()) as { profiles?: CustomProviderProfile[] };
        setCustomProfiles(p.profiles ?? []);
      }
    } catch {
      // offline
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Poll Teach Once while active
  useEffect(() => {
    if (!teaching) return;
    const timer = window.setInterval(async () => {
      try {
        const r = await fetch("/api/web-ai/teach/poll");
        if (!r.ok) return;
        const d = (await r.json()) as {
          done?: boolean;
          promptSelector?: string;
          submitSelector?: string;
          resultSelector?: string;
        };
        if (d.done) {
          setTeaching(false);
          if (d.promptSelector) setWPromptSel(d.promptSelector);
          if (d.submitSelector) setWSubmitSel(d.submitSelector);
          if (d.resultSelector) setWResultSel(d.resultSelector);
          toast.success("Teach Once captured all 3 selectors!");
        }
      } catch {
        // ignore
      }
    }, 1200);
    return () => window.clearInterval(timer);
  }, [teaching]);

  const handleStartTeach = async () => {
    if (!wUrl.trim() || wUrl.trim() === "https://") {
      toast.error("Enter the target Web-AI URL first");
      return;
    }
    try {
      const r = await fetch("/api/web-ai/teach/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: wUrl.trim() }),
      });
      const d = (await r.json()) as { ok?: boolean; error?: string };
      if (!r.ok || !d.ok) {
        toast.error(d.error || "Launch Chrome Debug (:9222) first");
        return;
      }
      setTeaching(true);
      toast.info("Teach Once active in Chrome Debug: click Prompt -> Send -> Result!");
    } catch {
      toast.error("Could not start Teach Once");
    }
  };

  const handleSaveConnector = async () => {
    if (!wName.trim() || !wUrl.trim()) {
      toast.error("Connector name and URL required");
      return;
    }
    const r = await fetch("/api/web-ai/connectors", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: wName.trim(),
        url: wUrl.trim(),
        categoryId: wCat,
        promptSelector: wPromptSel,
        submitSelector: wSubmitSel,
        resultSelector: wResultSel,
      }),
    });
    if (r.ok) {
      toast.success(`Saved Web-AI connector "${wName.trim()}"`);
      setWName("");
      await loadAll();
    }
  };

  const handleTestConnector = async (id: string) => {
    setWebTestOutput("Running via Chrome CDP (:9222)...");
    const r = await fetch("/api/web-ai/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ connectorId: id, prompt: "Say hello in one sentence." }),
    });
    const d = (await r.json()) as {
      ok?: boolean;
      text?: string;
      handoffRequired?: boolean;
      handoffReason?: string;
      error?: string;
    };
    if (d.handoffRequired) {
      setWebTestOutput(`HANDOFF REQUIRED: ${d.handoffReason}`);
      toast.warning(d.handoffReason || "Login or Captcha detected");
    } else if (d.ok) {
      setWebTestOutput(d.text || "Completed.");
      toast.success("Web-AI CDP responded!");
    } else {
      setWebTestOutput(`Error: ${d.error || "Failed"}`);
    }
  };

  const handleInspectGradio = async () => {
    if (!gSlug.trim()) {
      toast.error("Enter a Hugging Face Space URL or owner/repo");
      return;
    }
    setGInspecting(true);
    try {
      const r = await fetch("/api/gradio/inspect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ spaceUrlOrSlug: gSlug.trim() }),
      });
      const d = (await r.json()) as {
        ok?: boolean;
        resolvedHost?: string;
        apiPrefix?: "/gradio_api" | "";
        endpoints?: Array<{ name: string }>;
        error?: string;
      };
      if (!r.ok || !d.ok) {
        toast.error(d.error || "Could not inspect Gradio Space");
        return;
      }
      setGHost(d.resolvedHost || "");
      setGPrefix(d.apiPrefix ?? "/gradio_api");
      setGEndpoints(d.endpoints ?? []);
      if (d.endpoints?.[0]?.name) setGEndpoint(d.endpoints[0].name);
      if (!gName.trim()) setGName(gSlug.split("/").slice(-1)[0] || "Gradio Space");
      toast.success(`Discovered ${d.endpoints?.length ?? 0} Gradio endpoints`);
    } finally {
      setGInspecting(false);
    }
  };

  const handleSaveGradio = async () => {
    if (!gName.trim() || !gSlug.trim()) {
      toast.error("Space name and URL/slug required");
      return;
    }
    const r = await fetch("/api/gradio/spaces", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: gName.trim(),
        categoryId: gCat,
        spaceUrlOrSlug: gSlug.trim(),
        resolvedHost: gHost || undefined,
        apiPrefix: gPrefix,
        endpointName: gEndpoint,
      }),
    });
    if (r.ok) {
      toast.success(`Saved Gradio Space "${gName.trim()}"`);
      setGName("");
      setGSlug("");
      await loadAll();
    }
  };

  const saveChain = async (catId: string, entries: FallbackChainEntry[]) => {
    setFallbackChains((prev) => ({ ...prev, [catId]: entries }));
    await fetch("/api/registry/fallback-chain", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ categoryId: catId, entries }),
    });
  };

  const addEntryToChain = (kind: FallbackChainEntry["kind"], targetId: string, label: string) => {
    const cur = fallbackChains[chainCategory] ?? [];
    if (cur.some((e) => e.kind === kind && e.targetId === targetId)) return;
    const next: FallbackChainEntry[] = [
      ...cur,
      { id: `fb-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`, kind, targetId, label, enabled: true },
    ];
    void saveChain(chainCategory, next);
    toast.success(`Added "${label}" to ${chainCategory} fallback chain`);
  };

  const moveChainItem = (idx: number, dir: -1 | 1) => {
    const cur = [...(fallbackChains[chainCategory] ?? [])];
    const target = idx + dir;
    if (target < 0 || target >= cur.length) return;
    const [item] = cur.splice(idx, 1);
    cur.splice(target, 0, item);
    void saveChain(chainCategory, cur);
  };

  const activeChain = fallbackChains[chainCategory] ?? [];

  return (
    <div className="space-y-5" data-testid="web-ai-gradio-panel">
      {/* 1. No-API Web-AI Chrome CDP Connectors + Teach Once */}
      <div className="spatial-glass space-y-4 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-ink">
            <Chrome className="h-4 w-4 text-accent" />
            No-API Web-AI Connectors (Chrome CDP `:9222`) + &quot;Teach Once&quot; Recorder
          </div>
          <button
            type="button"
            data-testid="teach-once-btn"
            onClick={() => void handleStartTeach()}
            className="cursor-pointer rounded-xl border border-accent/40 bg-accent/15 px-3 py-1.5 text-xs font-semibold text-accent hover:bg-accent/25"
          >
            {teaching ? "Picking in Chrome… (Click Prompt → Send → Result)" : "Teach Once (Pick Elements in Chrome)"}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
          <input
            type="text"
            value={wName}
            onChange={(e) => setWName(e.target.value)}
            placeholder="Site Name (e.g. Suno Web, My AI)"
            className="rounded-xl border border-hairline bg-canvas px-3 py-2 text-xs text-ink"
          />
          <input
            type="text"
            value={wUrl}
            onChange={(e) => setWUrl(e.target.value)}
            placeholder="https://chatgpt.com/"
            className="rounded-xl border border-hairline bg-canvas px-3 py-2 text-xs text-ink"
          />
          <select
            value={wCat}
            onChange={(e) => setWCat(e.target.value)}
            className="rounded-xl border border-hairline bg-canvas px-3 py-2 text-xs text-ink"
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={wPromptSel}
            onChange={(e) => setWPromptSel(e.target.value)}
            placeholder="Prompt CSS Selector"
            className="rounded-xl border border-hairline bg-canvas px-3 py-2 text-xs text-ink"
          />
          <input
            type="text"
            value={wSubmitSel}
            onChange={(e) => setWSubmitSel(e.target.value)}
            placeholder="Submit Button Selector"
            className="rounded-xl border border-hairline bg-canvas px-3 py-2 text-xs text-ink"
          />
          <div className="flex gap-1.5">
            <input
              type="text"
              value={wResultSel}
              onChange={(e) => setWResultSel(e.target.value)}
              placeholder="Result Selector"
              className="flex-1 rounded-xl border border-hairline bg-canvas px-3 py-2 text-xs text-ink"
            />
            <button
              type="button"
              onClick={() => void handleSaveConnector()}
              className="cursor-pointer rounded-xl bg-accent px-3 py-2 text-xs font-semibold text-on-primary"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {webTestOutput && (
          <div className="rounded-xl border border-hairline bg-canvas p-2.5 text-xs text-ink">
            {webTestOutput}
          </div>
        )}

        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
          {connectors.map((c) => (
            <div
              key={c.id}
              className="flex items-center justify-between gap-2 rounded-xl border border-hairline bg-surface-muted/40 px-3 py-2 text-xs"
            >
              <div className="min-w-0">
                <div className="truncate font-semibold text-ink">
                  {c.name} <span className="text-[10px] font-normal text-muted">({c.categoryId})</span>
                </div>
                <div className="truncate text-[11px] text-muted">{c.url}</div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => void handleTestConnector(c.id)}
                  className="cursor-pointer rounded-lg border border-hairline bg-surface px-2 py-1 text-[11px] text-ink hover:border-accent/50"
                >
                  <Play className="inline h-3 w-3 me-0.5" />
                  Run
                </button>
                <button
                  type="button"
                  onClick={() => addEntryToChain("web_ai", c.id, c.name)}
                  className="cursor-pointer rounded-lg border border-hairline bg-surface px-2 py-1 text-[11px] text-accent"
                >
                  + Chain
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await fetch(`/api/web-ai/connectors/${encodeURIComponent(c.id)}`, { method: "DELETE" });
                    void loadAll();
                  }}
                  className="cursor-pointer rounded-lg border border-hairline bg-surface p-1 text-muted hover:text-rose-400"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 2. Hugging Face Gradio Space Connector (Zero API Key) */}
      <div className="spatial-glass space-y-4 rounded-2xl p-5">
        <div className="flex items-center gap-2 text-sm font-semibold text-ink">
          <Sparkles className="h-4 w-4 text-accent" />
          Hugging Face Gradio Space Connector (Zero Commercial API Key)
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            data-testid="gradio-slug-input"
            value={gSlug}
            onChange={(e) => setGSlug(e.target.value)}
            placeholder="https://huggingface.co/spaces/owner/repo or owner/repo"
            className="min-w-[240px] flex-1 rounded-xl border border-hairline bg-canvas px-3 py-2 text-xs text-ink"
          />
          <button
            type="button"
            data-testid="gradio-inspect-btn"
            disabled={gInspecting}
            onClick={() => void handleInspectGradio()}
            className="flex cursor-pointer items-center gap-1 rounded-xl border border-hairline bg-surface px-3 py-2 text-xs font-medium text-ink"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${gInspecting ? "animate-spin" : ""}`} />
            Inspect Space
          </button>
        </div>
        <div className="grid grid-cols-1 gap-2 md:grid-cols-4">
          <input
            type="text"
            value={gName}
            onChange={(e) => setGName(e.target.value)}
            placeholder="Space Name"
            className="rounded-xl border border-hairline bg-canvas px-3 py-2 text-xs text-ink"
          />
          <select
            value={gCat}
            onChange={(e) => setGCat(e.target.value)}
            className="rounded-xl border border-hairline bg-canvas px-3 py-2 text-xs text-ink"
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          {gEndpoints.length > 0 ? (
            <select
              value={gEndpoint}
              onChange={(e) => setGEndpoint(e.target.value)}
              className="rounded-xl border border-hairline bg-canvas px-3 py-2 text-xs text-ink"
            >
              {gEndpoints.map((ep) => (
                <option key={ep.name} value={ep.name}>
                  {ep.name}
                </option>
              ))}
            </select>
          ) : (
            <input
              type="text"
              value={gEndpoint}
              onChange={(e) => setGEndpoint(e.target.value)}
              placeholder="/predict"
              className="rounded-xl border border-hairline bg-canvas px-3 py-2 text-xs text-ink"
            />
          )}
          <button
            type="button"
            onClick={() => void handleSaveGradio()}
            className="cursor-pointer rounded-xl bg-accent px-3 py-2 text-xs font-semibold text-on-primary"
          >
            Save Gradio Space
          </button>
        </div>

        {spaces.length > 0 && (
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {spaces.map((sp) => (
              <div
                key={sp.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-hairline bg-surface-muted/40 px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold text-ink">
                    {sp.name} <span className="text-[10px] font-normal text-muted">({sp.categoryId} · {sp.endpointName})</span>
                  </div>
                  <div className="truncate text-[11px] text-muted">{sp.resolvedHost}</div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => addEntryToChain("gradio", sp.id, sp.name)}
                    className="cursor-pointer rounded-lg border border-hairline bg-surface px-2 py-1 text-[11px] text-accent"
                  >
                    + Chain
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await fetch(`/api/gradio/spaces/${encodeURIComponent(sp.id)}`, { method: "DELETE" });
                      void loadAll();
                    }}
                    className="cursor-pointer rounded-lg border border-hairline bg-surface p-1 text-muted hover:text-rose-400"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 3. Per-Category Ordered Priority Auto-Fallback Chain */}
      <div className="spatial-glass space-y-3 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-ink">
            <Globe className="h-4 w-4 text-accent" />
            Priority Auto-Fallback Chain (#1 → #2 → #3)
          </div>
          <select
            value={chainCategory}
            onChange={(e) => setChainCategory(e.target.value)}
            className="rounded-xl border border-hairline bg-canvas px-3 py-1.5 text-xs text-ink"
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {customProfiles.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => addEntryToChain("custom_api", p.id, p.name)}
              className="cursor-pointer rounded-lg border border-hairline bg-surface px-2.5 py-1 text-[11px] text-ink hover:border-accent/50"
            >
              + API: {p.name}
            </button>
          ))}
        </div>
        {activeChain.length === 0 ? (
          <p className="text-xs text-muted">
            No fallback entries for <strong>{chainCategory}</strong> yet. Click &quot;+ Chain&quot; on any Custom API, Web-AI Connector, or Gradio Space above.
          </p>
        ) : (
          <div className="space-y-1.5">
            {activeChain.map((item, idx) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-hairline bg-surface-muted/50 px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2">
                  <span className="rounded bg-accent/20 px-1.5 py-0.5 text-[10px] font-bold text-accent">
                    #{idx + 1}
                  </span>
                  <span className="font-medium text-ink">{item.label}</span>
                  <span className="text-[10px] text-muted">({item.kind})</span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => moveChainItem(idx, -1)}
                    className="cursor-pointer rounded border border-hairline bg-surface p-1 text-muted hover:text-ink"
                  >
                    <ArrowUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveChainItem(idx, 1)}
                    className="cursor-pointer rounded border border-hairline bg-surface p-1 text-muted hover:text-ink"
                  >
                    <ArrowDown className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = activeChain.filter((x) => x.id !== item.id);
                      void saveChain(chainCategory, next);
                    }}
                    className="cursor-pointer rounded border border-hairline bg-surface p-1 text-muted hover:text-rose-400"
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
  );
};
