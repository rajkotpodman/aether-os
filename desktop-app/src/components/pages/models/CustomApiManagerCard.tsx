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
  type AiCategoryId,
  type AuthHeaderStyle,
  type CustomProviderProfile,
  type ProviderProtocol,
} from "@/lib/customProviders";

const LOCAL_MIRROR_KEY = "aether_custom_providers_v1";

interface CustomApiManagerCardProps {
  defaultCategory?: AiCategoryId;
  filterByCategory?: boolean;
  title?: string;
}

export const CustomApiManagerCard: React.FC<CustomApiManagerCardProps> = ({
  defaultCategory = "assistant",
  filterByCategory = false,
  title = "+ Add Custom API / Online Model (Any Provider · Any Category)",
}) => {
  const [profiles, setProfiles] = useState<CustomProviderProfile[]>([]);
  const [activeByCategory, setActiveByCategory] = useState<Partial<Record<AiCategoryId, string>>>({});
  const [editingId, setEditingId] = useState<string | null>(null);

  const [presetId, setPresetId] = useState("openai");
  const [name, setName] = useState("");
  const [category, setCategory] = useState<AiCategoryId>(defaultCategory);
  const [protocol, setProtocol] = useState<ProviderProtocol>("openai_compatible");
  const [baseUrl, setBaseUrl] = useState("https://api.openai.com/v1");
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [modelId, setModelId] = useState("gpt-4.1-mini");
  const [customEndpointPath, setCustomEndpointPath] = useState("");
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

  const loadProfiles = useCallback(async () => {
    try {
      const resp = await fetch("/api/providers/custom");
      if (resp.ok) {
        const d = (await resp.json()) as {
          profiles?: CustomProviderProfile[];
          activeByCategory?: Partial<Record<AiCategoryId, string>>;
        };
        if (Array.isArray(d.profiles)) {
          setProfiles(d.profiles);
          setActiveByCategory(d.activeByCategory ?? {});
          try {
            window.localStorage.setItem(
              LOCAL_MIRROR_KEY,
              JSON.stringify({ profiles: d.profiles, activeByCategory: d.activeByCategory ?? {} }),
            );
          } catch {
            // ignore
          }
          return;
        }
      }
    } catch {
      // fallback to localStorage
    }
    try {
      const raw = window.localStorage.getItem(LOCAL_MIRROR_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          profiles?: CustomProviderProfile[];
          activeByCategory?: Partial<Record<AiCategoryId, string>>;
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

  const handleActivate = async (cat: AiCategoryId, profileId: string | null) => {
    try {
      const resp = await fetch("/api/providers/custom/activate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: cat, profileId }),
      });
      if (resp.ok) {
        const d = (await resp.json()) as { activeByCategory?: Partial<Record<AiCategoryId, string>> };
        setActiveByCategory(d.activeByCategory ?? {});
        toast.success(profileId ? `Activated for ${cat}` : `Cleared active custom profile for ${cat}`);
      }
    } catch {
      toast.error("Could not activate profile");
    }
  };

  const handleDelete = async (id: string) => {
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

  const visibleProfiles = filterByCategory
    ? profiles.filter((p) => p.category === defaultCategory || p.categories?.includes(defaultCategory))
    : profiles;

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
          <span>Category (8-Slot Pipeline)</span>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as AiCategoryId)}
            className="w-full rounded-xl border border-hairline bg-canvas px-3 py-2 text-xs text-ink"
          >
            {AI_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1 text-[11px] text-muted">
          <span>Protocol</span>
          <select
            value={protocol}
            onChange={(e) => setProtocol(e.target.value as ProviderProtocol)}
            className="w-full rounded-xl border border-hairline bg-canvas px-3 py-2 text-xs text-ink"
          >
            <option value="openai_compatible">OpenAI-Compatible (/v1)</option>
            <option value="anthropic">Anthropic (/messages)</option>
            <option value="fal">fal.ai REST</option>
            <option value="replicate">Replicate REST</option>
            <option value="custom_rest">Generic Custom REST</option>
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

      {/* Saved Profiles List */}
      {visibleProfiles.length > 0 && (
        <div className="space-y-2 border-t border-hairline pt-3">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-muted">
            Saved Custom API Profiles ({visibleProfiles.length})
          </div>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {visibleProfiles.map((p) => {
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
        </div>
      )}
    </div>
  );
};
