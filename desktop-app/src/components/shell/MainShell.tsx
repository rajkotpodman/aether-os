import React, { useEffect, useRef, useState } from "react";
import AccessibilityPermissions from "@/components/AccessibilityPermissions";
import { Sidebar } from "@/components/Sidebar";
import UpdateChecker from "@/components/update-checker";
import { FeedbackHost } from "@/components/feedback/FeedbackDialog";
import { SettingsDialog } from "@/components/settings-dialog/SettingsDialog";
import { RetiredSelectionDialog } from "@/components/settings/models/RetiredSelectionPrompt";
import {
  INITIAL_NAVIGATION,
  NavigationProvider,
  useNavigation,
  type NavigationState,
} from "./navigation";
import { PageStack } from "./PageStack";
import { TelemetryStrip } from "./TelemetryStrip";
import { CommandPalette } from "./CommandPalette";
import { useSlotDataSync } from "./slotData";
import { useSpeechUpdateRequests } from "./speechUpdate";
import { useAutoSelectDownloadedModel } from "./useSttStatus";
import { acquireMicLock, getActiveMicOwner, releaseMicLock } from "@/lib/micLock";

/** Global Wake Word listener active across EVERY tab/page in the app. */
const GlobalWakeWordListener: React.FC = () => {
  const { navigateRoot } = useNavigation();
  const [wakeEnabled, setWakeEnabled] = useState(true);
  const [wakeWord, setWakeWord] = useState("milkyway");
  const [micBusy, setMicBusy] = useState(false);
  const navigateRef = useRef(navigateRoot);
  navigateRef.current = navigateRoot;

  useEffect(() => {
    void (async () => {
      try {
        const resp = await fetch("/api/voice/prefs");
        if (!resp.ok) return;
        const data = (await resp.json()) as { wakeWordEnabled?: boolean; wakeWordModel?: string };
        if (typeof data.wakeWordEnabled === "boolean") setWakeEnabled(data.wakeWordEnabled);
        if (typeof data.wakeWordModel === "string" && data.wakeWordModel.trim()) {
          setWakeWord(data.wakeWordModel.trim());
        }
      } catch {
        // Ignore outside preview server
      }
    })();

    const onPrefs = (e: Event) => {
      const detail = (e as CustomEvent<{ wakeWordEnabled?: boolean; wakeWordModel?: string }>).detail;
      if (typeof detail?.wakeWordEnabled === "boolean") setWakeEnabled(detail.wakeWordEnabled);
      if (typeof detail?.wakeWordModel === "string" && detail.wakeWordModel.trim()) {
        setWakeWord(detail.wakeWordModel.trim());
      }
    };
    const onBusy = (e: Event) => {
      const detail = (e as CustomEvent<{ active?: boolean }>).detail;
      setMicBusy(Boolean(detail?.active));
    };
    window.addEventListener("speakoflow:wake-prefs-updated", onPrefs);
    window.addEventListener("speakoflow:recording-state", onBusy);
    return () => {
      window.removeEventListener("speakoflow:wake-prefs-updated", onPrefs);
      window.removeEventListener("speakoflow:recording-state", onBusy);
    };
  }, []);

  useEffect(() => {
    if (!wakeEnabled || micBusy || typeof window === "undefined") return;
    if (getActiveMicOwner() === "live_talk" || getActiveMicOwner() === "voice_input") return;
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: ((ev: { results?: ArrayLike<{ isFinal?: boolean; 0?: { transcript?: string } }> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: ((ev: { results?: ArrayLike<{ isFinal?: boolean; 0?: { transcript?: string } }> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) return;

    let active = true;
    let rec: InstanceType<typeof Ctor> | null = null;
    const onStopForBusy = (e: Event) => {
      const detail = (e as CustomEvent<{ active?: boolean }>).detail;
      if (detail?.active) {
        active = false;
        releaseMicLock("wake_word");
        if (rec) {
          try {
            rec.stop();
          } catch {
            // ignore
          }
          rec = null;
        }
      }
    };
    window.addEventListener("speakoflow:recording-state", onStopForBusy);
    const customPhrase = (wakeWord || "milkyway")
      .replace(/_/g, " ")
      .trim()
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      .replace(/\s+/g, "\\s+");
    // Always lock "milkyway" ("milky way" / "milkey way") alongside any custom wake word
    const wakeRe = new RegExp(
      `\\b(?:milky\\s*way|milkey\\s*way|${customPhrase})\\b[\\s,.:-]*(.*)`,
      "i",
    );

    const startListener = () => {
      if (!active) return;
      const owner = getActiveMicOwner();
      if (owner === "live_talk" || owner === "voice_input") return;
      if (!acquireMicLock("wake_word")) return;
      try {
        const r = new Ctor();
        r.continuous = true;
        r.interimResults = true;
        r.lang = "en-US";
        r.onresult = (event) => {
          if (!active) return;
          const results = event.results;
          if (!results || results.length === 0) return;
          const last = results[results.length - 1];
          const transcript = (last?.[0]?.transcript ?? "").trim();
          if (!transcript) return;
          const m = transcript.match(wakeRe);
          if (m) {
            const trailingCmd = (m[1] ?? "").trim();
            active = false;
            releaseMicLock("wake_word");
            try {
              r.stop();
            } catch {
              // ignore
            }
            navigateRef.current("assistant");
            window.setTimeout(() => {
              window.dispatchEvent(
                new CustomEvent("speakoflow:start-live-talk", {
                  detail: { command: last?.isFinal ? trailingCmd : "" },
                }),
              );
            }, 90);
          }
        };
        r.onerror = () => {
          // Ignore transient errors before user gesture
        };
        r.onend = () => {
          const curOwner = getActiveMicOwner();
          if (active && curOwner !== "live_talk" && curOwner !== "voice_input") {
            window.setTimeout(startListener, 350);
          } else {
            releaseMicLock("wake_word");
          }
        };
        rec = r;
        r.start();
      } catch {
        releaseMicLock("wake_word");
        // Browser may require a click before SpeechRecognition.start()
      }
    };

    startListener();
    const onGesture = () => {
      startListener();
      window.removeEventListener("pointerdown", onGesture);
    };
    window.addEventListener("pointerdown", onGesture, { once: true });

    return () => {
      active = false;
      releaseMicLock("wake_word");
      window.removeEventListener("speakoflow:recording-state", onStopForBusy);
      window.removeEventListener("pointerdown", onGesture);
      if (rec) {
        try {
          rec.stop();
        } catch {
          // ignore
        }
      }
    };
  }, [micBusy, wakeEnabled, wakeWord]);

  return null;
};

/** Shell-wide effects that must run exactly once. */
const ShellEffects: React.FC = () => {
  useSlotDataSync();
  // Downloading a speech model switches to it once the file is on disk.
  useAutoSelectDownloadedModel(true);
  // A dictation refused because its model is retired opens the update prompt.
  useSpeechUpdateRequests();
  return <GlobalWakeWordListener />;
};

/**
 * The main window after onboarding: sidebar, the page stack, and the Settings
 * dialog. Split out of `App` so the browser preview (`src/preview`) renders the
 * exact same tree against a mocked backend.
 */
export const MainShell: React.FC<{ initialNavigation?: NavigationState }> = ({
  initialNavigation = INITIAL_NAVIGATION,
}) => {
  const [navigation, setNavigation] =
    useState<NavigationState>(initialNavigation);
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <NavigationProvider state={navigation} setState={setNavigation}>
      <ShellEffects />
      {/* The row carries the chrome colour; the content column is a spatial
          glass pane inset into it. */}
      <div className="flex flex-1 overflow-hidden bg-canvas-soft">
        <Sidebar />
        <main className="spatial-pane relative flex flex-1 flex-col overflow-hidden rounded-ss-[1.25rem] border-s border-t border-hairline elev-pane">
          <TelemetryStrip onOpenCommandPalette={() => setPaletteOpen(true)} />
          <div className="mx-auto w-full max-w-5xl px-6 pt-3 empty:hidden sm:px-10">
            <AccessibilityPermissions />
          </div>
          <PageStack />
        </main>
      </div>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <SettingsDialog />
      <FeedbackHost />
      {/* After an update that retired the selected speech model. */}
      <RetiredSelectionDialog />
      {/* Background update checks and the tray's "Check for updates…". What
          they find is shown by the sidebar's UpdatePill and Settings → About. */}
      <UpdateChecker />
    </NavigationProvider>
  );
};
