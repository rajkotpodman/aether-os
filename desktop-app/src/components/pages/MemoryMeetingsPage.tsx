import React, { useState } from "react";
import { BookA, ChartColumn, History, Users, Wand2 } from "lucide-react";
import { MeetingsPage } from "./MeetingsPage";
import { HistoryPage } from "./HistoryPage";
import { CleanupPage } from "./CleanupPage";
import { DictionaryPage } from "./DictionaryPage";
import { InsightsPage } from "./InsightsPage";

export type MemorySubTab =
  | "meetings"
  | "history"
  | "cleanup"
  | "dictionary"
  | "insights";

const SUB_TABS: Array<{
  id: MemorySubTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "meetings", label: "Meetings", icon: Users },
  { id: "history", label: "History & Dictation", icon: History },
  { id: "cleanup", label: "AI Cleanup", icon: Wand2 },
  { id: "dictionary", label: "Dictionary", icon: BookA },
  { id: "insights", label: "Insights", icon: ChartColumn },
];

export const MemoryMeetingsPage: React.FC<{ initialTab?: MemorySubTab }> = ({
  initialTab = "meetings",
}) => {
  const [tab, setTab] = useState<MemorySubTab>(initialTab);

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-6 py-3 sm:px-10">
        <div>
          <h1 className="text-sm font-semibold text-ink">Memory & Meetings</h1>
          <p className="text-[11px] text-muted">
            Meeting notes, dictation history, AI text cleanup, custom dictionary & insights
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-xl border border-hairline bg-surface-muted p-1">
          {SUB_TABS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                  active
                    ? "bg-surface text-ink shadow-sm"
                    : "text-muted hover:text-ink"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === "meetings" && <MeetingsPage />}
        {tab === "history" && <HistoryPage />}
        {tab === "cleanup" && <CleanupPage />}
        {tab === "dictionary" && <DictionaryPage />}
        {tab === "insights" && <InsightsPage />}
      </div>
    </div>
  );
};
