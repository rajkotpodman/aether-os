import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Globe,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import {
  AI_CATEGORIES,
  PROVIDER_PRESETS,
  type AuthHeaderStyle,
  type CustomProviderProfile,
  type ProviderProtocol,
} from "@/lib/customProviders";
import type { DynamicAiCategory } from "@/lib/customRegistry";
import { safeStorageGet, safeStorageSet } from "@/lib/safeStorage";

const LOCAL_MIRROR_KEY = "aether_custom_providers_v1";

interface CustomApiManagerCardProps {
  defaultCategory?: string;
  filterByCategory?: boolean;
  title?: string;
  categories?: DynamicAiCategory[];
}

export const CustomApiManagerCard: React.FC<CustomApiManagerCardProps> = ({
  defaultCategory = "assistant",
  filterByCategory = false,
  title = "+ Add Custom API / Online Model (Any Provider · Any Category)",
  categories: propCategories,
}) => {
  const [profiles, setProfiles] = useState<CustomProviderProfile[]>([]);
  const [activeByCategory, setActiveByCategory] = useState<Partial<Record<string, string>>>({});
  const [allCategories, setAllCategories] = useState<DynamicAiCategory[]>(() =>
    propCategories ??
    AI_CATEGORIES.map((c) => ({
      id: c.id,
      name: c.label,
      shortLabel: c.shortLabel,
      description: c.description,
      icon: "cpu",
      inputType: "text",
      outputType: "text",
      builtin: true,
    })),
  );
  const [editingId, setEditingId] = useState<string | null>(null);

  const [presetId, setPresetId] = useState("openai");
  const [name, setName] = useState("");
  const [category, setCategory] = useState<string>(defaultCategory);
  const [protocol, setProtocol] = useState<ProviderProtocol>("openai_compatible");
  const [baseUrl, setBaseUrl] = useState("https://api.openai.com/v1");
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [modelId, setModelId] = useState("gpt-4.1-mini");
  const [customEndpointPath, setCustomEndpointPath] = useState("");
  const [requestTemplate, setRequestTemplate] = useState('{\n  "model": "{{model}}",\n  "prompt": "{{prompt}}"\n}');
  const [responseDotPath, setResponseDotPath] = useState("data.0.url");
  const [asyncPollEnabled, setAsyncPollEnabled] = useState(false);
  const [jobIdPath, setJobIdPath] = useState("id");
  const [statusUrlTemplate, setStatusUrlTemplate] = useState("{{baseUrl}}/tasks/{{job_id}}");
  const [statusPath, setStatusPath] = useState("status");
  const [doneValues, setDoneValues] = useState("succeeded, completed, COMPLETED");
  const [failValues, setFailValues] = useState("failed, error, FAILED");
  const [pollIntervalMs, setPollIntervalMs] = useState(2500);
  const [maxWaitMs, setMaxWaitMs] = useState(180000);
  const [dryRunResult, setDryRunResult] = useState<Record<string, unknown> | null>(null);
  const [dryRunning, setDryRunning] = useState(false);
  const [profileSearch, setProfileSearch] = useState("");
  const [profileLimit, setProfileLimit] = useState(20);
  const [authHeaderStyle, setAuthHeaderStyle] = useState<AuthHeaderStyle>("bearer");
  const [authHeaderName, setAuthHeaderName] = useState("Authorization");
  const [authHeaderPrefix, setAuthHeaderPrefix] = useState("Bearer");
  const [extraHeadersText, setExtraHeadersText] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setCategory(defaultCategory);
  }, [defaultCategory]);

  useEffect(() => {
    if (propCategories) {
      setAllCategories(propCategories);
      return;
    }
    void fetch("/api/registry")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && Array.isArray((d as { allCategories?: DynamicAiCategory[] }).allCategories)) {
          setAllCategories((d as { allCategories: DynamicAiCategory[] }).allCategories);
        }
      })
      .catch(() => {});
  }, [propCategories]);

  const loadProfiles = useCallback(async () => {
    try {
      const resp = await fetch("/api/providers/custom");
      if (resp.ok) {
        const d = (await resp.json()) as {
          profiles?: CustomProviderProfile[];
          activeByCategory?: Partial<Record<string, string>>;
        };
        if (Array.isArray(d.profiles)) {
          setProfiles(d.profiles);
          setActiveByCategory(d.activeByCategory ?? {});
          safeStorageSet(
            LOCAL_MIRROR_KEY,
            JSON.stringify({ profiles: d.profiles, activeByCategory: d.activeByCategory ?? {} }),
          );
          return;
        }
      }
    } catch {
      // fallback to localStorage
    }
    try {
      const raw = safeStorageGet(LOCAL_MIRROR_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          profiles?: CustomProviderProfile[];
          activeByCategory?: Partial<Record<string, string>>;
        };
        setProfiles(parsed.profiles ?? []);
        setActiveByCategory(parsed.activeByCategory ?? {});
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadProfiles();
  }, [loadProfiles]);

  const applyPreset = (id: string) => {
    setPresetId(id);
    const p = PROVIDER_PRESETS.find((x) => x.id === id);
    if (!p) return;
    setBaseUrl(p.baseUrl);
    setProtocol(p.protocol);
    setAuthHeaderStyle(p.authHeaderStyle);
    if (p.defaultModel) setModelId(p.defaultModel);
    if (!editingId) setName(p.id === "custom" ? "My Custom API" : p.label);
    setFetchedModels([]);
    setTestResult(null);
  };

  const resetForm = () => {
    setEditingId(null);
    setName("");
    setApiKey("");
    setCustomEndpointPath("");
    setExtraHeadersText("");
    setFetchedModels([]);
    setTestResult(null);
  };

  const parseExtraHeaders = (): Record<string, string> | undefined => {
    if (!extraHeadersText.trim()) return undefined;
    try {
      const parsed = JSON.parse(extraHeadersText) as Record<string, unknown>;
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === "string") out[k] = v;
      }
      return Object.keys(out).length ? out : undefined;
    } catch {
      return undefined;
    }
  };

  const handleFetchModels = async () => {
    if (!baseUrl.trim()) {
      toast.error("Enter a Base URL first");
      return;
    }
    setFetchingModels(true);
    setTestResult(null);
    try {
      const resp = await fetch("/api/providers/custom/fetch-models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profileId: editingId ?? undefined,
          baseUrl: baseUrl.trim(),
          apiKey: apiKey.trim() || undefined,
          protocol,
          authHeaderStyle,
          authHeaderName,
          authHeaderPrefix,
          extraHeaders: parseExtraHeaders(),
        }),
      });
      const d = (await resp.json()) as { ok?: boolean; models?: string[]; error?: string };
      if (!resp.ok || !d.models) {
        setTestResult({ ok: false, message: d.error || `HTTP ${resp.status}` });
      } else {
        setFetchedModels(d.models);
        if (d.models.length > 0 && !modelId.trim()) {
          setModelId(d.models[0]);
        }
        setTestResult({ ok: true, message: `Fetched ${d.models.length} models` });
      }
    } catch (err) {
      setTestResult({ ok: false, message: err instanceof Error ? err.message : "Fetch failed" });
    } finally {
      setFetchingModels(false);
    }
  };

  const handleTestConnection = async () => {
    if (!baseUrl.trim()) {
      toast.error("Enter a Base URL first");
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const resp = await fetch("/api/providers/custom/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profileId: editingId ?? undefined,
          baseUrl: baseUrl.trim(),
          apiKey: apiKey.trim() || undefined,
          protocol,
          modelId: modelId.trim(),
          authHeaderStyle,
          authHeaderName,
          authHeaderPrefix,
          extraHeaders: parseExtraHeaders(),
        }),
      });
      const d = (await resp.json()) as { ok?: boolean; message?: string; error?: string };
      setTestResult({
        ok: Boolean(resp.ok && d.ok),
        message: d.message || d.error || `HTTP ${resp.status}`,
      });
    } catch (err) {
      setTestResult({ ok: false, message: err instanceof Error ? err.message : "Test failed" });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    if (!name.trim() || !baseUrl.trim()) {
      toast.error("Profile Name and Base URL are required");
      return;
    }
    setSaving(true);
    try {
      const resp = await fetch("/api/providers/custom", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingId ?? undefined,
          name: name.trim(),
          presetId,
          category,
          categories: [category],
          protocol,
          baseUrl: baseUrl.trim(),
          apiKey: apiKey.trim() || undefined,
          modelId: modelId.trim(),
          customEndpointPath: customEndpointPath.trim() || undefined,
          requestTemplate:
            protocol === "custom_rest" || protocol === "custom_async_rest"
              ? requestTemplate
              : undefined,
          responseDotPath:
            protocol === "custom_rest" || protocol === "custom_async_rest"
              ? responseDotPath.trim()
              : undefined,
          asyncPoll:
            protocol === "custom_async_rest" || asyncPollEnabled
              ? {
                  enabled: true,
                  jobIdPath: jobIdPath.trim() || "id",
                  statusUrlTemplate: statusUrlTemplate.trim(),
                  statusPath: statusPath.trim() || "status",
                  doneValues: doneValues.split(",").map((s) => s.trim()).filter(Boolean),
                  failValues: failValues.split(",").map((s) => s.trim()).filter(Boolean),
                  pollIntervalMs,
                  maxWaitMs,
                }
              : undefined,
          authHeaderStyle,
          authHeaderName: authHeaderName.trim() || undefined,
          authHeaderPrefix,
          extraHeaders: parseExtraHeaders(),
        }),
      });
      const d = (await resp.json()) as { ok?: boolean; error?: string };
      if (!resp.ok || !d.ok) {
        toast.error(d.error || "Could not save custom profile");
        return;
      }
      toast.success(`Saved profile "${name.trim()}"`);
      resetForm();
      await loadProfiles();
    } catch {
      toast.error("Failed to save custom profile");
    } finally {
      setSaving(false);
    }
  };

  const handleActivate = async (cat: string, profileId: string | null) => {
    try {
      const resp = await fetch("/api/providers/custom/activate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: cat, profileId }),
      });
      if (resp.ok) {
        const d = (await resp.json()) as { activeByCategory?: Partial<Record<string, string>> };
        setActiveByCategory(d.activeByCategory ?? {});
        toast.success(profileId ? `Activated for ${cat}` : `Cleared active custom profile for ${cat}`);
      }
    } catch {
      toast.error("Could not activate profile");
    }
  };

  const handleDryRun = async () => {
    if (!baseUrl.trim()) {
      toast.error("Enter a Base URL first");
      return;
    }
    setDryRunning(true);
    setDryRunResult(null);
    try {
      const resp = await fetch("/api/providers/custom/dry-run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profileId: editingId ?? undefined,
          name: name.trim() || "Dry Run",
          presetId,
          category,
          protocol,
          baseUrl: baseUrl.trim(),
          apiKey: apiKey.trim() || undefined,
          modelId: modelId.trim(),
          customEndpointPath: customEndpointPath.trim() || undefined,
          requestTemplate,
          responseDotPath: responseDotPath.trim(),
          asyncPoll:
            protocol === "custom_async_rest" || asyncPollEnabled
              ? {
                  enabled: true,
                  jobIdPath,
                  statusUrlTemplate,
                  statusPath,
                  doneValues: doneValues.split(",").map((s) => s.trim()).filter(Boolean),
                  failValues: failValues.split(",").map((s) => s.trim()).filter(Boolean),
                  pollIntervalMs,
                  maxWaitMs,
                }
              : undefined,
          authHeaderStyle,
          authHeaderName,
          authHeaderPrefix,
          extraHeaders: parseExtraHeaders(),
        }),
      });
      const d = (await resp.json()) as Record<string, unknown>;
      setDryRunResult(d);
    } catch (err) {
      setDryRunResult({ ok: false, error: err instanceof Error ? err.message : "Dry-run failed" });
    } finally {
      setDryRunning(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm("Delete this custom API profile? It will also be removed from all fallback chains.")) {
      return;
    }
    try {
      const resp = await fetch(`/api/providers/custom/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (resp.ok) {
        toast.success("Profile deleted");
        if (editingId === id) resetForm();
        await loadProfiles();
      }
    } catch {
      toast.error("Could not delete profile");
    }
  };

  const startEdit = (p: CustomProviderProfile) => {
    setEditingId(p.id);
    setPresetId(p.presetId || "custom");
    setName(p.name);
    setCategory(p.category);
    setProtocol(p.protocol);
    setBaseUrl(p.baseUrl);
    setApiKey("");
    setModelId(p.modelId);
    setCustomEndpointPath(p.customEndpointPath || "");
    setAuthHeaderStyle(p.authHeaderStyle || "bearer");
    setAuthHeaderName(p.authHeaderName || "Authorization");
    setAuthHeaderPrefix(p.authHeaderPrefix ?? "Bearer");
    setExtraHeadersText(p.extraHeaders ? JSON.stringify(p.extraHeaders) : "");
    setTestResult(null);
  };

  const categoryFiltered = filterByCategory
    ? profiles.filter((p) => p.category === defaultCategory || p.categories?.includes(defaultCategory))
    : profiles;
  const searchLower = profileSearch.trim().toLowerCase();
  const visibleProfiles = searchLower
    ? categoryFiltered.filter((p) => `${p.name} ${p.modelId} ${p.baseUrl} ${p.category}`.toLowerCase().includes(searchLower))
    : categoryFiltered;
  const pagedProfiles = visibleProfiles.slice(0, profileLimit);

  return (
    <div className="spatial-glass space-y-4 rounded-2xl p-5" data-testid="custom-api-manager">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-ink">
          <Globe className="h-4 w-4 text-accent" />
          <span>{title}</span>
        </div>
        {testResult && (
          <span
            data-testid="custom-api-test-status"
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
              testResult.ok
                ? "bg-emerald-500/15 text-emerald-400"
                : "bg-rose-500/15 text-rose-400"
            }`}
          >
            {testResult.message}
          </span>
        )}
      </div>

      {/* 1-Click Presets + Core Form */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <label className="space-y-1 text-[11px] text-muted">
          <span>1-Click Provider Preset</span>
          <select
            data-testid="custom-api-preset"
            value={presetId}
            onChange={(e) => applyPreset(e.target.value)}
            className="w-full rounded-xl border border-hairline bg-canvas px-3 py-2 text-xs text-ink"
          >
            {PROVIDER_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1 text-[11px] text-muted">
          <span>Profile Name</span>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. My Gemini Flash, fal Flux Image"
            className="w-full rounded-xl border border-hairline bg-canvas px-3 py-2 text-xs text-ink"
          />
        </label>

        <label className="space-y-1 text-[11px] text-muted">
          <span>Category (Dynamic Pipeline)</span>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full rounded-xl border border-hairline bg-canvas px-3 py-2 text-xs text-ink"
          >
            {allCategories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1 text-[11px] text-muted">
          <span>Protocol</span>
          <select
            data-testid="custom-api-protocol"
            value={protocol}
            onChange={(e) => setProtocol(e.target.value as ProviderProtocol)}
            className="w-full rounded-xl border border-hairline bg-canvas px-3 py-2 text-xs text-ink"
          >
            <option value="openai_compatible">OpenAI-Compatible (/v1)</option>
            <option value="anthropic">Anthropic (/messages)</option>
            <option value="fal">fal.ai REST</option>
            <option value="replicate">Replicate REST</option>
            <option value="custom_rest">Generic Custom REST</option>
            <option value="custom_async_rest">Custom Async JSON Polling REST</option>
          </select>
        </label>

        <label className="space-y-1 text-[11px] text-muted md:col-span-2">
          <span>Base URL</span>
          <input
            type="text"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="https://api.openai.com/v1 or http://127.0.0.1:11434/v1"
            className="w-full rounded-xl border border-hairline bg-canvas px-3 py-2 text-xs text-ink"
          />
        </label>

        <label className="space-y-1 text-[11px] text-muted">
          <span>API Key (masked &amp; gitignored)</span>
          <div className="flex items-center gap-1.5">
            <input
              type={showKey ? "text" : "password"}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={editingId ? "Leave blank to keep saved key" : "Paste API key (optional for local)"}
              className="flex-1 rounded-xl border border-hairline bg-canvas px-3 py-2 text-xs text-ink"
            />
            <button
              type="button"
              onClick={() => setShowKey((v) => !v)}
              className="cursor-pointer rounded-xl border border-hairline bg-surface p-2 text-muted hover:text-ink"
              title={showKey ? "Hide key" : "Show key"}
            >
              {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </button>
          </div>
        </label>

        <div className="space-y-1 text-[11px] text-muted md:col-span-2">
          <span>Model ID</span>
          <div className="flex flex-wrap gap-1.5">
            <input
              type="text"
              value={modelId}
              onChange={(e) => setModelId(e.target.value)}
              placeholder="e.g. gpt-4.1-mini, gemini-2.5-flash, fal-ai/flux/schnell"
              className="min-w-[180px] flex-1 rounded-xl border border-hairline bg-canvas px-3 py-2 text-xs text-ink"
            />
            {fetchedModels.length > 0 && (
              <select
                value={fetchedModels.includes(modelId) ? modelId : ""}
                onChange={(e) => {
                  if (e.target.value) setModelId(e.target.value);
                }}
                className="max-w-[220px] rounded-xl border border-hairline bg-canvas px-2.5 py-2 text-xs text-ink"
              >
                <option value="">Pick fetched model ({fetchedModels.length})…</option>
                {fetchedModels.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              data-testid="custom-api-fetch-models-btn"
              disabled={fetchingModels}
              onClick={() => void handleFetchModels()}
              className="flex cursor-pointer items-center gap-1 rounded-xl border border-hairline bg-surface px-3 py-2 text-xs font-medium text-ink hover:border-accent/50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${fetchingModels ? "animate-spin" : ""}`} />
              Fetch Models
            </button>
          </div>
        </div>
      </div>

      {/* Advanced Auth / Custom Path */}
      <div>
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="cursor-pointer text-[11px] font-medium text-accent hover:underline"
        >
          {showAdvanced ? "Hide Advanced Auth & Endpoint Options" : "Advanced: Auth Header / Custom Endpoint Path / Extra JSON Headers"}
        </button>
        {showAdvanced && (
          <div className="mt-2 grid grid-cols-1 gap-2.5 rounded-xl border border-hairline bg-surface-muted/40 p-3 md:grid-cols-4">
            <label className="space-y-1 text-[11px] text-muted">
              <span>Auth Header Style</span>
              <select
                value={authHeaderStyle}
                onChange={(e) => setAuthHeaderStyle(e.target.value as AuthHeaderStyle)}
                className="w-full rounded-lg border border-hairline bg-canvas px-2.5 py-1.5 text-xs text-ink"
              >
                <option value="bearer">Authorization: Bearer</option>
                <option value="x-api-key">x-api-key</option>
                <option value="key">Authorization: Key</option>
                <option value="custom">Custom Header</option>
                <option value="none">None (Local)</option>
              </select>
            </label>
            <label className="space-y-1 text-[11px] text-muted">
              <span>Custom Endpoint Path</span>
              <input
                type="text"
                value={customEndpointPath}
                onChange={(e) => setCustomEndpointPath(e.target.value)}
                placeholder="/chat/completions or full URL"
                className="w-full rounded-lg border border-hairline bg-canvas px-2.5 py-1.5 text-xs text-ink"
              />
            </label>
            <label className="space-y-1 text-[11px] text-muted">
              <span>Custom Header Name / Prefix</span>
              <div className="flex gap-1">
                <input
                  type="text"
                  value={authHeaderName}
                  onChange={(e) => setAuthHeaderName(e.target.value)}
                  placeholder="Authorization"
                  className="w-1/2 rounded-lg border border-hairline bg-canvas px-2 py-1.5 text-xs text-ink"
                />
                <input
                  type="text"
                  value={authHeaderPrefix}
                  onChange={(e) => setAuthHeaderPrefix(e.target.value)}
                  placeholder="Bearer"
                  className="w-1/2 rounded-lg border border-hairline bg-canvas px-2 py-1.5 text-xs text-ink"
                />
              </div>
            </label>
            <label className="space-y-1 text-[11px] text-muted">
              <span>Extra Headers (JSON)</span>
              <input
                type="text"
                value={extraHeadersText}
                onChange={(e) => setExtraHeadersText(e.target.value)}
                placeholder='{"HTTP-Referer":"https://aether"}'
                className="w-full rounded-lg border border-hairline bg-canvas px-2.5 py-1.5 text-xs text-ink"
              />
            </label>
          </div>
        )}
      </div>

      {/* Custom JSON Request Template & Async Polling (when custom_rest / custom_async_rest) */}
      {(protocol === "custom_rest" || protocol === "custom_async_rest") && (
        <div className="space-y-2.5 rounded-xl border border-hairline bg-surface-muted/40 p-3 text-[11px]">
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            <label className="space-y-1 text-muted">
              <span>Request JSON Body Template (<code>{"{{prompt}}"}</code>, <code>{"{{model}}"}</code>, <code>{"{{input_url}}"}</code>)</span>
              <textarea
                rows={3}
                value={requestTemplate}
                onChange={(e) => setRequestTemplate(e.target.value)}
                className="w-full rounded-lg border border-hairline bg-canvas px-2.5 py-1.5 font-mono text-[11px] text-ink"
              />
            </label>
            <div className="space-y-2">
              <label className="block space-y-1 text-muted">
                <span>Response Output Dot-Path (e.g. <code>data.0.url</code>, <code>output.video_url</code>)</span>
                <input
                  type="text"
                  value={responseDotPath}
                  onChange={(e) => setResponseDotPath(e.target.value)}
                  className="w-full rounded-lg border border-hairline bg-canvas px-2.5 py-1.5 text-xs text-ink"
                />
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2 text-ink">
                <input
                  type="checkbox"
                  checked={protocol === "custom_async_rest" || asyncPollEnabled}
                  onChange={(e) => setAsyncPollEnabled(e.target.checked)}
                  className="accent-accent"
                />
                <span>Enable Async Job Polling</span>
              </label>
            </div>
          </div>
          {(protocol === "custom_async_rest" || asyncPollEnabled) && (
            <div className="grid grid-cols-1 gap-2 md:grid-cols-5">
              <input
                type="text"
                value={jobIdPath}
                onChange={(e) => setJobIdPath(e.target.value)}
                placeholder="jobIdPath (id)"
                className="rounded-lg border border-hairline bg-canvas px-2 py-1 text-xs text-ink"
              />
              <input
                type="text"
                value={statusUrlTemplate}
                onChange={(e) => setStatusUrlTemplate(e.target.value)}
                placeholder="{{baseUrl}}/tasks/{{job_id}}"
                className="rounded-lg border border-hairline bg-canvas px-2 py-1 text-xs text-ink md:col-span-2"
              />
              <input
                type="text"
                value={statusPath}
                onChange={(e) => setStatusPath(e.target.value)}
                placeholder="statusPath (status)"
                className="rounded-lg border border-hairline bg-canvas px-2 py-1 text-xs text-ink"
              />
              <input
                type="text"
                value={doneValues}
                onChange={(e) => setDoneValues(e.target.value)}
                placeholder="doneValues (succeeded,completed)"
                className="rounded-lg border border-hairline bg-canvas px-2 py-1 text-xs text-ink"
              />
            </div>
          )}
        </div>
      )}

      {/* Action Buttons */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="custom-api-test-btn"
          disabled={testing}
          onClick={() => void handleTestConnection()}
          className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-hairline bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:border-accent/50 disabled:opacity-50"
        >
          <Zap className="h-3.5 w-3.5 text-accent" />
          {testing ? "Testing..." : "Test Connection"}
        </button>
        <button
          type="button"
          data-testid="custom-api-dryrun-btn"
          disabled={dryRunning}
          onClick={() => void handleDryRun()}
          className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-hairline bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:border-accent/50 disabled:opacity-50"
        >
          {dryRunning ? "Running..." : "Dry-Run & Response Inspector"}
        </button>
        <button
          type="button"
          data-testid="custom-api-save-btn"
          disabled={saving}
          onClick={() => void handleSave()}
          className="flex cursor-pointer items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-on-primary hover:opacity-90 disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" />
          {editingId ? "Update Profile" : "Save Profile"}
        </button>
        {editingId && (
          <button
            type="button"
            onClick={resetForm}
            className="cursor-pointer rounded-xl border border-hairline bg-surface px-3 py-2 text-xs text-muted hover:text-ink"
          >
            Cancel Edit
          </button>
        )}
      </div>

      {dryRunResult && (
        <pre
          data-testid="custom-api-dryrun-output"
          className="max-h-48 overflow-auto rounded-xl border border-hairline bg-black/50 p-3 font-mono text-[11px] text-slate-200"
        >
          {JSON.stringify(dryRunResult, null, 2)}
        </pre>
      )}

      {/* Saved Profiles List */}
      {categoryFiltered.length > 0 && (
        <div className="space-y-2 border-t border-hairline pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-muted">
              Saved Custom API Profiles ({visibleProfiles.length})
            </div>
            {categoryFiltered.length > 20 && (
              <input
                type="text"
                value={profileSearch}
                onChange={(e) => setProfileSearch(e.target.value)}
                placeholder="Search saved APIs..."
                className="w-48 rounded-lg border border-hairline bg-canvas px-2.5 py-1 text-xs text-ink"
              />
            )}
          </div>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {pagedProfiles.map((p) => {
              const targetCat = filterByCategory ? defaultCategory : p.category;
              const isActive = activeByCategory[targetCat] === p.id;
              return (
                <div
                  key={p.id}
                  className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs ${
                    isActive
                      ? "border-accent/60 bg-accent/10"
                      : "border-hairline bg-surface-muted/40"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-semibold text-ink">
                      <span className="truncate">{p.name}</span>
                      <span className="rounded-md border border-hairline bg-surface px-1.5 py-0.5 text-[10px] font-normal text-muted">
                        {p.category}
                      </span>
                      {p.hasApiKey && (
                        <span className="text-[10px] font-normal text-muted">
                          {p.apiKeyPreview}
                        </span>
                      )}
                    </div>
                    <div className="truncate text-[11px] text-muted">
                      {p.modelId || p.protocol} · {p.baseUrl}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handleActivate(targetCat, isActive ? null : p.id)}
                      className={`flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium ${
                        isActive
                          ? "bg-accent text-on-primary"
                          : "border border-hairline bg-surface text-ink hover:border-accent/50"
                      }`}
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      {isActive ? "Active" : `Set Active`}
                    </button>
                    <button
                      type="button"
                      onClick={() => startEdit(p)}
                      className="cursor-pointer rounded-lg border border-hairline bg-surface p-1.5 text-muted hover:text-ink"
                      title="Edit profile"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(p.id)}
                      className="cursor-pointer rounded-lg border border-hairline bg-surface p-1.5 text-muted hover:text-rose-400"
                      title="Delete profile"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          {visibleProfiles.length > profileLimit && (
            <button
              type="button"
              onClick={() => setProfileLimit((n) => n + 20)}
              className="cursor-pointer rounded-lg border border-hairline bg-surface px-3 py-1 text-xs font-medium text-accent hover:border-accent/50"
            >
              Show 20 More ({visibleProfiles.length - profileLimit} remaining)
            </button>
          )}
        </div>
      )}
    </div>
  );
};
