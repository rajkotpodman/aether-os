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
import { loadLiveTalkPrefs, mapLanguageLockToLocale, matchWakeWord, playWakeChime } from "@/lib/liveTalkEngine";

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
    const emitWakeStatus = (
      status: "listening" | "needs_gesture" | "paused" | "off",
      lastHeard?: string,
    ) => {
      window.dispatchEvent(
        new CustomEvent("aether:wake-status", {
          detail: { status, lastHeard },
        }),
      );
    };

    if (!wakeEnabled || typeof window === "undefined") {
      emitWakeStatus("off");
      return;
    }
    if (micBusy || getActiveMicOwner() === "live_talk" || getActiveMicOwner() === "voice_input") {
      emitWakeStatus("paused");
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        maxAlternatives: number;
        lang: string;
        onresult: ((ev: { resultIndex?: number; results?: ArrayLike<{ isFinal?: boolean; length: number; [k: number]: { transcript?: string } }> }) => void) | null;
        onerror: ((ev: { error?: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        maxAlternatives: number;
        lang: string;
        onresult: ((ev: { resultIndex?: number; results?: ArrayLike<{ isFinal?: boolean; length: number; [k: number]: { transcript?: string } }> }) => void) | null;
        onerror: ((ev: { error?: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) {
      emitWakeStatus("off");
      return;
    }

    let active = true;
    let rec: InstanceType<typeof Ctor> | null = null;
    let restartTimer: number | null = null;
    let startedAt = 0;
    let rapidErrors = 0;
    let lastErr: string | null = null;

    const onStopForBusy = (e: Event) => {
      const detail = (e as CustomEvent<{ active?: boolean }>).detail;
      if (detail?.active) {
        active = false;
        if (restartTimer !== null) {
          window.clearTimeout(restartTimer);
          restartTimer = null;
        }
        releaseMicLock("wake_word");
        emitWakeStatus("paused");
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

    const startListener = () => {
      if (!active) return;
      const owner = getActiveMicOwner();
      if (owner === "live_talk" || owner === "voice_input") {
        emitWakeStatus("paused");
        return;
      }
      if (!acquireMicLock("wake_word")) return;
      if (restartTimer !== null) {
        window.clearTimeout(restartTimer);
        restartTimer = null;
      }
      try {
        const r = new Ctor();
        r.continuous = true;
        r.interimResults = true;
        r.maxAlternatives = 5;
        r.lang = mapLanguageLockToLocale(loadLiveTalkPrefs().languageLock);
        startedAt = Date.now();
        lastErr = null;

        r.onresult = (event) => {
          if (!active) return;
          rapidErrors = 0;
          const results = event.results;
          if (!results || results.length === 0) return;
          const last = results[results.length - 1];
          if (!last) return;

          const altCount = Math.min(last.length || 1, 5);
          const primary = (last[0]?.transcript ?? "").trim();
          if (primary) {
            emitWakeStatus("listening", primary);
          }

          for (let a = 0; a < altCount; a++) {
            const transcript = (last[a]?.transcript ?? "").trim();
            if (!transcript) continue;
            const wakeHit = matchWakeWord(transcript, wakeWord);
            if (wakeHit.matched) {
              active = false;
              releaseMicLock("wake_word");
              playWakeChime();
              try {
                r.stop();
              } catch {
                // ignore
              }
              navigateRef.current("assistant");
              window.setTimeout(() => {
                window.dispatchEvent(
                  new CustomEvent("speakoflow:start-live-talk", {
                    detail: {
                      command: wakeHit.remainderCommand,
                      matchedAlias: wakeHit.matchedAlias,
                    },
                  }),
                );
              }, 80);
              return;
            }
          }
        };

        r.onerror = (ev) => {
          lastErr = ev?.error ?? null;
          if (lastErr === "not-allowed" || lastErr === "service-not-allowed") {
            active = false;
            releaseMicLock("wake_word");
            emitWakeStatus("needs_gesture");
          }
        };

        r.onend = () => {
          rec = null;
          const curOwner = getActiveMicOwner();
          if (!active || curOwner === "live_talk" || curOwner === "voice_input") {
            releaseMicLock("wake_word");
            return;
          }
          const elapsed = Date.now() - startedAt;
          const isRapid =
            elapsed < 400 ||
            lastErr === "aborted" ||
            lastErr === "audio-capture";
          if (isRapid) {
            rapidErrors += 1;
            if (rapidErrors >= 3) {
              releaseMicLock("wake_word");
              emitWakeStatus("needs_gesture");
              return;
            }
            const backoff = [500, 1000, 2000][rapidErrors - 1] ?? 2000;
            restartTimer = window.setTimeout(startListener, backoff);
            return;
          }
          rapidErrors = 0;
          restartTimer = window.setTimeout(startListener, 400);
        };

        rec = r;
        r.start();
        emitWakeStatus("listening");
      } catch {
        releaseMicLock("wake_word");
        emitWakeStatus("needs_gesture");
      }
    };

    startListener();
    const onArm = () => {
      active = true;
      rapidErrors = 0;
      startListener();
    };
    const onGesture = () => {
      if (active && getActiveMicOwner() !== "wake_word") {
        startListener();
      }
    };
    window.addEventListener("aether:arm-wake-word", onArm);
    window.addEventListener("pointerdown", onGesture, { once: true });

    return () => {
      active = false;
      if (restartTimer !== null) window.clearTimeout(restartTimer);
      releaseMicLock("wake_word");
      window.removeEventListener("speakoflow:recording-state", onStopForBusy);
      window.removeEventListener("aether:arm-wake-word", onArm);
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
