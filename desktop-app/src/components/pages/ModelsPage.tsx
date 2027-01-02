import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Page, PageHeader } from "@/components/ui/Page";
import { Tabs } from "@/components/ui/Tabs";
import { InfoTip } from "@/components/ui/InfoTip";
import { Freeze } from "@/components/shell/Freeze";
import {
  useNavigation,
  type ModelSlot,
} from "@/components/shell/navigation";
import { useModelSlots } from "@/components/shell/useModelSlots";
import { AI_CATEGORIES, type AiCategoryId } from "@/lib/customProviders";
import { MODEL_TABS } from "./models/ModelTabs";
import { HuggingFaceStore } from "./models/HuggingFaceStore";
import { CustomApiManagerCard } from "./models/CustomApiManagerCard";
import { USED_BY_KEYS } from "./models/usedBy";
import { RetiredSelectionPrompt } from "@/components/settings/models/RetiredSelectionPrompt";

/** "Used by dictation, the assistant and meetings." — behind the tab's (i). */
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

function toLegacyModelSlot(cat: AiCategoryId): ModelSlot | null {
  if (cat === "stt" || cat === "cleanup" || cat === "assistant") return cat;
  if (cat === "tts") return "voice";
  return null;
}

export const ModelsPage: React.FC = () => {
  const { t } = useTranslation();
  const { modelSlot, setModelTab } = useNavigation();
  const slots = useModelSlots();
  const initialCat: AiCategoryId =
    modelSlot === "voice" ? "tts" : (modelSlot ?? "stt");
  const [activeCat, setActiveCat] = useState<AiCategoryId>(initialCat);
  const [visited, setVisited] = useState<AiCategoryId[]>([initialCat]);
  const [hubView, setHubView] = useState<"hf" | "custom" | "slots">("hf");
  const topRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (modelSlot) {
      const mapped: AiCategoryId = modelSlot === "voice" ? "tts" : modelSlot;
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

  const handleSelectCategory = (cat: AiCategoryId) => {
    setActiveCat(cat);
    const legacy = toLegacyModelSlot(cat);
    if (legacy) setModelTab(legacy);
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
              onClick={() => setHubView("slots")}
              className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                hubView === "slots"
                  ? "bg-surface text-ink shadow-sm"
                  : "text-muted hover:text-ink"
              }`}
            >
              Pipeline Slots (8)
            </button>
          </div>
        }
      />

      {hubView === "hf" ? (
        <HuggingFaceStore />
      ) : hubView === "custom" ? (
        <CustomApiManagerCard />
      ) : (
        <>
          <Tabs
            label={t("nav.models")}
            value={activeCat}
            onChange={(v) => handleSelectCategory(v as AiCategoryId)}
            items={AI_CATEGORIES.map((cat) => {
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

          <div className="mt-6">
            {visited.map((catId) => {
              const catMeta = AI_CATEGORIES.find((c) => c.id === catId)!;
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
                  <div className="mb-2">
                    {legacy ? (
                      <UsedByTip slot={legacy} />
                    ) : (
                      <p className="text-[0.8125rem] text-muted">{catMeta.description}</p>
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
