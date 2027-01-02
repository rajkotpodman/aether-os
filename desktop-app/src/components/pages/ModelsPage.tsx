import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Page, PageHeader } from "@/components/ui/Page";
import { Tabs } from "@/components/ui/Tabs";
import { InfoTip } from "@/components/ui/InfoTip";
import { Freeze } from "@/components/shell/Freeze";
import {
  useNavigation,
  type ModelSlot,
} from "@/components/shell/navigation";
import { useModelSlots } from "@/components/shell/useModelSlots";
import { AI_CATEGORIES } from "@/lib/customProviders";
import type { DynamicAiCategory, MediaIoType } from "@/lib/customRegistry";
import { MODEL_TABS } from "./models/ModelTabs";
import { HuggingFaceStore } from "./models/HuggingFaceStore";
import { CustomApiManagerCard } from "./models/CustomApiManagerCard";
import { WebAiGradioPanel } from "./models/WebAiGradioPanel";
import { OllamaAutoSyncBar } from "./models/OllamaAutoSyncBar";
import { USED_BY_KEYS } from "./models/usedBy";
import { RetiredSelectionPrompt } from "@/components/settings/models/RetiredSelectionPrompt";

const UsedByTip: React.FC<{ slot: ModelSlot }> = ({ slot }) => {
  const { t } = useTranslation();
  const features = USED_BY_KEYS[slot]
    .map((key) => t(`modelsHub.usedBy.${key}`))
    .join(", ");
  return (
    <p className="flex items-center gap-1 text-[0.8125rem] text-muted">
      <span>{t(`modelsHub.slots.${slot}.description`)}</span>
      <InfoTip text={t("models.usedBy", { features })} />
    </p>
  );
};

function toLegacyModelSlot(cat: string): ModelSlot | null {
  if (cat === "stt" || cat === "cleanup" || cat === "assistant") return cat;
  if (cat === "tts") return "voice";
  return null;
}

export const ModelsPage: React.FC = () => {
  const { t } = useTranslation();
  const { modelSlot, setModelTab } = useNavigation();
  const slots = useModelSlots();
  const initialCat = modelSlot === "voice" ? "tts" : (modelSlot ?? "stt");
  const [activeCat, setActiveCat] = useState<string>(initialCat);
  const [visited, setVisited] = useState<string[]>([initialCat]);
  const [hubView, setHubView] = useState<"hf" | "custom" | "webai_gradio" | "slots">("hf");
  const [allCategories, setAllCategories] = useState<DynamicAiCategory[]>(() =>
    AI_CATEGORIES.map((c) => ({
      id: c.id,
      name: c.label,
      shortLabel: c.shortLabel,
      description: c.description,
      icon: "cpu",
      inputType: c.id === "stt" ? "audio" : c.id === "vision" ? "image" : "text",
      outputType: c.id === "tts" ? "audio" : c.id === "image_gen" ? "image" : c.id === "video_gen" ? "video" : "text",
      builtin: true,
    })),
  );
  const [creatingCat, setCreatingCat] = useState(false);
  const [newCatName, setNewCatName] = useState("");
  const [newCatDesc, setNewCatDesc] = useState("");
  const [newCatIn, setNewCatIn] = useState<MediaIoType>("text");
  const [newCatOut, setNewCatOut] = useState<MediaIoType>("audio");
  const topRef = useRef<HTMLDivElement>(null);

  const loadCategories = async () => {
    try {
      const r = await fetch("/api/registry");
      if (r.ok) {
        const d = (await r.json()) as { allCategories?: DynamicAiCategory[] };
        if (Array.isArray(d.allCategories) && d.allCategories.length > 0) {
          setAllCategories(d.allCategories);
        }
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadCategories();
  }, []);

  useEffect(() => {
    if (modelSlot) {
      const mapped = modelSlot === "voice" ? "tts" : modelSlot;
      setActiveCat(mapped);
    }
  }, [modelSlot]);

  if (!visited.includes(activeCat)) setVisited([...visited, activeCat]);

  const previousTab = useRef(activeCat);
  useEffect(() => {
    if (previousTab.current === activeCat) return;
    previousTab.current = activeCat;
    const layer = topRef.current?.closest("[data-page]");
    if (layer && layer.scrollTop > (topRef.current?.offsetTop ?? 0)) {
      layer.scrollTo({ top: 0 });
    }
  }, [activeCat]);

  const handleSelectCategory = (cat: string) => {
    setActiveCat(cat);
    const legacy = toLegacyModelSlot(cat);
    if (legacy) setModelTab(legacy);
  };

  const handleCreateCategory = async () => {
    if (!newCatName.trim()) {
      toast.error("Enter a category name (e.g. Music Gen, 3D Gen)");
      return;
    }
    const r = await fetch("/api/registry/categories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newCatName.trim(),
        description: newCatDesc.trim() || undefined,
        inputType: newCatIn,
        outputType: newCatOut,
      }),
    });
    const d = (await r.json()) as { ok?: boolean; category?: DynamicAiCategory; allCategories?: DynamicAiCategory[]; error?: string };
    if (!r.ok || !d.ok) {
      toast.error(d.error || "Could not create category");
      return;
    }
    if (d.allCategories) setAllCategories(d.allCategories);
    if (d.category) setActiveCat(d.category.id);
    setNewCatName("");
    setNewCatDesc("");
    setCreatingCat(false);
    toast.success(`Created custom category "${d.category?.name}"`);
  };

  return (
    <Page>
      <div ref={topRef} />
      <PageHeader
        title="Model Hub"
        description={t("modelsHub.privacyNote")}
        actions={
          <div className="flex flex-wrap items-center gap-1 rounded-xl border border-hairline bg-surface-muted p-1">
            <button
              type="button"
              onClick={() => setHubView("hf")}
              className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                hubView === "hf"
                  ? "bg-surface text-ink shadow-sm"
                  : "text-muted hover:text-ink"
              }`}
            >
              Hugging Face Store
            </button>
            <button
              type="button"
              onClick={() => setHubView("custom")}
              className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                hubView === "custom"
                  ? "bg-surface text-ink shadow-sm"
                  : "text-muted hover:text-ink"
              }`}
            >
              Custom Online APIs
            </button>
            <button
              type="button"
              onClick={() => setHubView("webai_gradio")}
              className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                hubView === "webai_gradio"
                  ? "bg-surface text-ink shadow-sm"
                  : "text-muted hover:text-ink"
              }`}
            >
              No-API Web-AI &amp; Gradio
            </button>
            <button
              type="button"
              onClick={() => setHubView("slots")}
              className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                hubView === "slots"
                  ? "bg-surface text-ink shadow-sm"
                  : "text-muted hover:text-ink"
              }`}
            >
              Pipeline Slots ({allCategories.length})
            </button>
          </div>
        }
      />

      <OllamaAutoSyncBar />

      {hubView === "hf" ? (
        <HuggingFaceStore />
      ) : hubView === "custom" ? (
        <CustomApiManagerCard categories={allCategories} />
      ) : hubView === "webai_gradio" ? (
        <WebAiGradioPanel categories={allCategories} />
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <Tabs
              label={t("nav.models")}
              value={activeCat}
              onChange={handleSelectCategory}
              items={allCategories.map((cat) => {
                const legacy = toLegacyModelSlot(cat.id);
                return {
                  id: cat.id,
                  label: cat.shortLabel,
                  badge:
                    legacy && slots[legacy].active && !slots[legacy].ready ? (
                      <span
                        className="h-1.5 w-1.5 rounded-full bg-warning"
                        aria-label={t("modelsHub.needsSetup")}
                      />
                    ) : undefined,
                };
              })}
            />
            <button
              type="button"
              data-testid="create-custom-category-btn"
              onClick={() => setCreatingCat((v) => !v)}
              className="flex cursor-pointer items-center gap-1 rounded-xl border border-accent/40 bg-accent/15 px-3 py-1.5 text-xs font-semibold text-accent hover:bg-accent/25"
            >
              <Plus className="h-3.5 w-3.5" />
              Create Custom Category
            </button>
          </div>

          {creatingCat && (
            <div className="spatial-glass mb-4 grid grid-cols-1 gap-2.5 rounded-2xl p-4 md:grid-cols-5">
              <input
                type="text"
                data-testid="new-category-name-input"
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="Category Name (e.g. Music Gen)"
                className="rounded-xl border border-hairline bg-canvas px-3 py-2 text-xs text-ink"
              />
              <input
                type="text"
                value={newCatDesc}
                onChange={(e) => setNewCatDesc(e.target.value)}
                placeholder="Description (optional)"
                className="rounded-xl border border-hairline bg-canvas px-3 py-2 text-xs text-ink md:col-span-2"
              />
              <div className="flex gap-1.5">
                <select
                  value={newCatIn}
                  onChange={(e) => setNewCatIn(e.target.value as MediaIoType)}
                  className="w-1/2 rounded-xl border border-hairline bg-canvas px-2 py-2 text-xs text-ink"
                >
                  <option value="text">In: text</option>
                  <option value="image">In: image</option>
                  <option value="audio">In: audio</option>
                  <option value="video">In: video</option>
                  <option value="file">In: file</option>
                </select>
                <select
                  value={newCatOut}
                  onChange={(e) => setNewCatOut(e.target.value as MediaIoType)}
                  className="w-1/2 rounded-xl border border-hairline bg-canvas px-2 py-2 text-xs text-ink"
                >
                  <option value="text">Out: text</option>
                  <option value="image">Out: image</option>
                  <option value="audio">Out: audio</option>
                  <option value="video">Out: video</option>
                  <option value="file">Out: file</option>
                </select>
              </div>
              <button
                type="button"
                data-testid="save-custom-category-btn"
                onClick={() => void handleCreateCategory()}
                className="cursor-pointer rounded-xl bg-accent px-3 py-2 text-xs font-semibold text-on-primary"
              >
                Save Category
              </button>
            </div>
          )}

          <div className="mt-4">
            {visited.map((catId) => {
              const catMeta = allCategories.find((c) => c.id === catId) ?? allCategories[0];
              const legacy = toLegacyModelSlot(catId);
              const Content = legacy ? MODEL_TABS[legacy] : null;
              const active = catId === activeCat;
              return (
                <div
                  key={catId}
                  role="tabpanel"
                  hidden={!active}
                  className={active ? "tab-reveal space-y-6" : undefined}
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    {legacy ? (
                      <UsedByTip slot={legacy} />
                    ) : (
                      <p className="text-[0.8125rem] text-muted">{catMeta.description}</p>
                    )}
                    {!catMeta.builtin && (
                      <button
                        type="button"
                        data-testid={`delete-category-${catMeta.id}`}
                        onClick={async () => {
                          if (!window.confirm(`Delete custom category "${catMeta.name}" and its fallback chain?`)) {
                            return;
                          }
                          const r = await fetch(`/api/registry/categories/${encodeURIComponent(catMeta.id)}`, {
                            method: "DELETE",
                          });
                          if (r.ok) {
                            const d = (await r.json()) as { allCategories?: DynamicAiCategory[] };
                            if (d.allCategories) setAllCategories(d.allCategories);
                            setActiveCat("stt");
                            toast.success(`Deleted custom category "${catMeta.name}"`);
                          }
                        }}
                        className="flex cursor-pointer items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1 text-[11px] font-medium text-rose-400 hover:bg-rose-500/20"
                      >
                        <Trash2 className="h-3 w-3" />
                        Delete Category
                      </button>
                    )}
                  </div>
                  {catId === "stt" && (
                    <RetiredSelectionPrompt placement="models" className="mb-6" />
                  )}
                  <Freeze freeze={!active}>
                    {Content && <Content />}
                    <div className={Content ? "mt-6" : ""}>
                      <CustomApiManagerCard
                        defaultCategory={catId}
                        filterByCategory
                        categories={allCategories}
                        title={`+ Add Custom API / Online Model (${catMeta.shortLabel})`}
                      />
                    </div>
                  </Freeze>
                </div>
              );
            })}
          </div>
        </>
      )}
    </Page>
  );
};
