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
import { FloatingMiniAvatar } from "@/components/FloatingMiniAvatar";
import { useSlotDataSync } from "./slotData";
import { useSpeechUpdateRequests } from "./speechUpdate";
import { useAutoSelectDownloadedModel } from "./useSttStatus";
import { acquireMicLock, forceReleaseMicLock, getActiveMicOwner, releaseMicLock } from "@/lib/micLock";
import { loadLiveTalkPrefs, mapLanguageLockToLocale, matchWakeWord, playWakeChime } from "@/lib/liveTalkEngine";

export type WakeStatusKind =
  | "listening_web_speech"
  | "listening_groq_vad"
  | "needs_gesture"
  | "paused"
  | "error"
  | "off";

/** Global Wake Word listener active across EVERY tab/page in the app. */
const GlobalWakeWordListener: React.FC = () => {
  const { navigateRoot } = useNavigation();
  const [wakeEnabled, setWakeEnabled] = useState(true);
  const [wakeWord, setWakeWord] = useState("milkyway");
  const [micBusy, setMicBusy] = useState(false);
  const [groqConfigured, setGroqConfigured] = useState(false);
  const [armNonce, setArmNonce] = useState(0);
  const navigateRef = useRef(navigateRoot);
  navigateRef.current = navigateRoot;
  const wakeWordRef = useRef(wakeWord);
  wakeWordRef.current = wakeWord;
  const groqConfiguredRef = useRef(groqConfigured);
  groqConfiguredRef.current = groqConfigured;

  useEffect(() => {
    void (async () => {
      try {
        const [vpResp, cfgResp] = await Promise.all([
          fetch("/api/voice/prefs"),
          fetch("/api/config/status"),
        ]);
        if (vpResp.ok) {
          const data = (await vpResp.json()) as { wakeWordEnabled?: boolean; wakeWordModel?: string };
          if (typeof data.wakeWordEnabled === "boolean") setWakeEnabled(data.wakeWordEnabled);
          if (typeof data.wakeWordModel === "string" && data.wakeWordModel.trim()) {
            setWakeWord(data.wakeWordModel.trim());
            wakeWordRef.current = data.wakeWordModel.trim();
          }
        }
        if (cfgResp.ok) {
          const cfg = (await cfgResp.json()) as { groqConfigured?: boolean };
          setGroqConfigured(Boolean(cfg.groqConfigured));
          groqConfiguredRef.current = Boolean(cfg.groqConfigured);
        }
      } catch {
        // Ignore outside preview server
      }
    })();

    const onPrefs = (e: Event) => {
      const detail = (e as CustomEvent<{ wakeWordEnabled?: boolean; wakeWordModel?: string }>).detail;
      if (typeof detail?.wakeWordEnabled === "boolean") {
        setWakeEnabled(detail.wakeWordEnabled);
        if (detail.wakeWordEnabled) setArmNonce((n) => n + 1);
      }
      if (typeof detail?.wakeWordModel === "string" && detail.wakeWordModel.trim()) {
        const nextWord = detail.wakeWordModel.trim();
        setWakeWord(nextWord);
        wakeWordRef.current = nextWord;
      }
    };
    const onBusy = (e: Event) => {
      const detail = (e as CustomEvent<{ active?: boolean; owner?: string }>).detail;
      setMicBusy(Boolean(detail?.active && detail?.owner !== "wake_word"));
    };
    const onLivePrefs = () => {
      setArmNonce((n) => n + 1);
    };
    window.addEventListener("aetheros:wake-prefs-updated", onPrefs);
    window.addEventListener("aetheros:recording-state", onBusy);
    window.addEventListener("aether:live-talk-prefs", onLivePrefs);
    return () => {
      window.removeEventListener("aetheros:wake-prefs-updated", onPrefs);
      window.removeEventListener("aetheros:recording-state", onBusy);
      window.removeEventListener("aether:live-talk-prefs", onLivePrefs);
    };
  }, []);

  useEffect(() => {
    const emitWakeStatus = (
      status: WakeStatusKind,
      opts?: { lastHeard?: string; level?: number; errorMsg?: string },
    ) => {
      window.dispatchEvent(
        new CustomEvent("aether:wake-status", {
          detail: {
            status,
            lastHeard: opts?.lastHeard,
            level: opts?.level,
            errorMsg: opts?.errorMsg,
          },
        }),
      );
    };

    if (!wakeEnabled || typeof window === "undefined") {
      emitWakeStatus("off", { level: 0 });
      return;
    }
    if (micBusy || getActiveMicOwner() === "live_talk" || getActiveMicOwner() === "voice_input") {
      emitWakeStatus("paused", { level: 0 });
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
        abort?: () => void;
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
        abort?: () => void;
      };
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;

    let active = true;
    let rec: InstanceType<NonNullable<typeof Ctor>> | null = null;
    let restartTimer: number | null = null;
    let handoffTimer: number | null = null;
    let startedAt = 0;
    let rapidErrors = 0;
    let lastErr: string | null = null;
    let vadStream: MediaStream | null = null;
    let vadCtx: AudioContext | null = null;
    let vadTimer: number | null = null;
    let vadRecorder: MediaRecorder | null = null;
    let vadInFlight = false;

    const cleanupAudio = () => {
      if (vadTimer !== null) {
        window.clearInterval(vadTimer);
        vadTimer = null;
      }
      if (vadRecorder && vadRecorder.state !== "inactive") {
        try {
          vadRecorder.stop();
        } catch {
          // ignore
        }
      }
      vadRecorder = null;
      if (vadCtx) {
        void vadCtx.close().catch(() => {});
        vadCtx = null;
      }
      if (vadStream) {
        vadStream.getTracks().forEach((t) => t.stop());
        vadStream = null;
      }
    };

    const cleanupAll = () => {
      active = false;
      if (restartTimer !== null) {
        window.clearTimeout(restartTimer);
        restartTimer = null;
      }
      if (handoffTimer !== null) {
        window.clearTimeout(handoffTimer);
        handoffTimer = null;
      }
      cleanupAudio();
      if (rec) {
        try {
          rec.abort?.() ?? rec.stop();
        } catch {
          // ignore
        }
        rec = null;
      }
    };

    const completeWakeHandoff = (matchedAlias: string | null, remainderCommand: string) => {
      active = false;
      cleanupAudio();
      forceReleaseMicLock();
      playWakeChime();

      let handedOff = false;
      const fireLiveTalk = () => {
        if (handedOff) return;
        handedOff = true;
        if (handoffTimer !== null) {
          window.clearTimeout(handoffTimer);
          handoffTimer = null;
        }
        forceReleaseMicLock();
        navigateRef.current("command");
        window.setTimeout(() => {
          window.dispatchEvent(
            new CustomEvent("aetheros:start-live-talk", {
              detail: {
                command: remainderCommand,
                matchedAlias,
              },
            }),
          );
        }, 100);
      };

      if (rec) {
        const closingRec = rec;
        rec = null;
        closingRec.onresult = null;
        closingRec.onerror = null;
        closingRec.onend = () => {
          fireLiveTalk();
        };
        try {
          closingRec.abort?.() ?? closingRec.stop();
        } catch {
          // ignore
        }
        handoffTimer = window.setTimeout(fireLiveTalk, 180);
      } else {
        fireLiveTalk();
      }
    };

    const onStopForBusy = (e: Event) => {
      const detail = (e as CustomEvent<{ active?: boolean; owner?: string }>).detail;
      if (detail?.active && detail.owner !== "wake_word") {
        cleanupAll();
        emitWakeStatus("paused", { level: 0 });
      }
    };
    window.addEventListener("aetheros:recording-state", onStopForBusy);

    const startGroqVadWakeDetector = async () => {
      if (!active) return;
      const owner = getActiveMicOwner();
      if (owner === "live_talk" || owner === "voice_input") {
        emitWakeStatus("paused", { level: 0 });
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        emitWakeStatus("error", { errorMsg: "Microphone API unavailable in this browser." });
        return;
      }
      if (!acquireMicLock("wake_word")) return;

      try {
        cleanupAudio();
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        vadStream = stream;
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctx) return;
        const ctx = new Ctx();
        vadCtx = ctx;
        if (ctx.state === "suspended") {
          void ctx.resume().catch(() => {});
        }
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        src.connect(analyser);
        const buf = new Uint8Array(analyser.fftSize);

        let noiseSum = 0;
        let noiseCount = 0;
        let noiseFloor = 0.006;
        let isCapturingBurst = false;
        let burstStart = 0;
        let silenceMs = 0;
        let chunks: Blob[] = [];
        const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
          ? "audio/webm;codecs=opus"
          : "audio/webm";

        emitWakeStatus("listening_groq_vad", { level: 0 });

        vadTimer = window.setInterval(() => {
          if (!active) return;
          analyser.getByteTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) {
            const v = (buf[i] - 128) / 128;
            sum += v * v;
          }
          const rms = Math.sqrt(sum / buf.length);
          const level = Math.min(100, Math.round(rms * 500));
          emitWakeStatus("listening_groq_vad", { level });

          if (!isCapturingBurst && noiseCount < 8) {
            noiseSum += rms;
            noiseCount += 1;
            noiseFloor = noiseSum / noiseCount;
          }
          const threshold = Math.min(0.06, Math.max(0.014, noiseFloor * 2.4));

          if (rms > threshold) {
            silenceMs = 0;
            if (!isCapturingBurst && !vadInFlight) {
              isCapturingBurst = true;
              burstStart = Date.now();
              chunks = [];
              try {
                const mr = new MediaRecorder(stream, { mimeType });
                vadRecorder = mr;
                mr.ondataavailable = (ev) => {
                  if (ev.data.size > 0) chunks.push(ev.data);
                };
                mr.onstop = async () => {
                  const dur = Date.now() - burstStart;
                  const blob = new Blob(chunks, { type: mimeType });
                  chunks = [];
                  if (!active || dur < 320 || blob.size < 800) return;
                  vadInFlight = true;
                  try {
                    const expectedWake = wakeWordRef.current || "jignesh";
                    const bias = encodeURIComponent(
                      `Wake word check. Expected wake word: ${expectedWake}`,
                    );
                    const resp = await fetch(
                      `/api/assistant/transcribe?mime=${encodeURIComponent(mimeType)}&prompt=${bias}`,
                      {
                        method: "POST",
                        headers: { "Content-Type": mimeType },
                        body: blob,
                      },
                    );
                    if (resp.ok) {
                      const data = (await resp.json()) as { text?: string };
                      const heard = (data.text ?? "").trim();
                      if (heard) {
                        emitWakeStatus("listening_groq_vad", { lastHeard: heard, level: 0 });
                        const hit = matchWakeWord(heard, wakeWordRef.current);
                        if (hit.matched && active) {
                          completeWakeHandoff(hit.matchedAlias, hit.remainderCommand);
                        }
                      }
                    }
                  } catch {
                    // ignore transient transcribe errors
                  } finally {
                    vadInFlight = false;
                  }
                };
                mr.start(150);
              } catch {
                isCapturingBurst = false;
              }
            } else if (isCapturingBurst && Date.now() - burstStart >= 2200) {
              isCapturingBurst = false;
              if (vadRecorder && vadRecorder.state === "recording") {
                vadRecorder.stop();
              }
            }
          } else if (isCapturingBurst) {
            silenceMs += 80;
            if (silenceMs >= 380) {
              isCapturingBurst = false;
              if (vadRecorder && vadRecorder.state === "recording") {
                vadRecorder.stop();
              }
            }
          }
        }, 80);
      } catch (err) {
        releaseMicLock("wake_word");
        const name =
          err && typeof err === "object" && "name" in err
            ? String((err as { name: unknown }).name)
            : "";
        if (name === "NotAllowedError" || name === "PermissionDeniedError") {
          emitWakeStatus("needs_gesture", {
            errorMsg: "Microphone permission needed — click Arm / Restart.",
          });
        } else {
          emitWakeStatus("error", {
            errorMsg: err instanceof Error ? err.message : "Could not open mic for Wake Word.",
          });
        }
      }
    };

    const startMicMeterOnly = async () => {
      if (!navigator.mediaDevices?.getUserMedia) return;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        vadStream = stream;
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctx) return;
        const ctx = new Ctx();
        vadCtx = ctx;
        if (ctx.state === "suspended") void ctx.resume().catch(() => {});
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        src.connect(analyser);
        const buf = new Uint8Array(analyser.fftSize);
        vadTimer = window.setInterval(() => {
          if (!active) return;
          analyser.getByteTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) {
            const v = (buf[i] - 128) / 128;
            sum += v * v;
          }
          const rms = Math.sqrt(sum / buf.length);
          emitWakeStatus("listening_web_speech", {
            level: Math.min(100, Math.round(rms * 500)),
          });
        }, 100);
      } catch {
        // Optional meter only
      }
    };

    const startWebSpeechListener = () => {
      if (!active) return;
      if (!Ctor) {
        if (groqConfiguredRef.current) {
          void startGroqVadWakeDetector();
        } else {
          emitWakeStatus("error", { errorMsg: "SpeechRecognition unavailable; configure Groq API key for VAD Wake." });
        }
        return;
      }
      const owner = getActiveMicOwner();
      if (owner === "live_talk" || owner === "voice_input") {
        emitWakeStatus("paused", { level: 0 });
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
          const startIdx = typeof event.resultIndex === "number" ? event.resultIndex : Math.max(0, results.length - 1);

          for (let i = startIdx; i < results.length; i++) {
            const res = results[i];
            if (!res) continue;
            const altCount = Math.min(res.length || 1, 5);
            const primary = (res[0]?.transcript ?? "").trim();
            if (primary) {
              emitWakeStatus("listening_web_speech", { lastHeard: primary });
            }

            for (let a = 0; a < altCount; a++) {
              const transcript = (res[a]?.transcript ?? "").trim();
              if (!transcript) continue;
              const wakeHit = matchWakeWord(transcript, wakeWordRef.current);
              if (wakeHit.matched) {
                completeWakeHandoff(wakeHit.matchedAlias, wakeHit.remainderCommand);
                return;
              }
            }
          }
        };

        r.onerror = (ev) => {
          lastErr = ev?.error ?? null;
          if (lastErr === "not-allowed" || lastErr === "service-not-allowed") {
            if (groqConfiguredRef.current && lastErr === "service-not-allowed") {
              rec = null;
              void startGroqVadWakeDetector();
              return;
            }
            active = false;
            releaseMicLock("wake_word");
            emitWakeStatus("needs_gesture", {
              errorMsg: "Microphone permission blocked — click Arm / Restart.",
            });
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
            lastErr === "audio-capture" ||
            lastErr === "network";
          if (isRapid) {
            rapidErrors += 1;
            if (rapidErrors >= 2 && groqConfiguredRef.current) {
              // Auto-fallback to Groq Whisper VAD Wake Detector when Web Speech stalls
              rapidErrors = 0;
              void startGroqVadWakeDetector();
              return;
            }
            if (rapidErrors >= 3) {
              releaseMicLock("wake_word");
              emitWakeStatus("needs_gesture", {
                errorMsg: `Web Speech stalled (${lastErr || "rapid end"}) — click Arm / Restart.`,
              });
              return;
            }
            const backoff = [500, 1000, 2000][rapidErrors - 1] ?? 2000;
            restartTimer = window.setTimeout(startWebSpeechListener, backoff);
            return;
          }
          rapidErrors = 0;
          restartTimer = window.setTimeout(startWebSpeechListener, 400);
        };

        rec = r;
        r.start();
        emitWakeStatus("listening_web_speech");
        if (!vadStream) {
          void startMicMeterOnly();
        }
      } catch {
        releaseMicLock("wake_word");
        emitWakeStatus("needs_gesture", { errorMsg: "Click Arm / Restart to start Wake Word." });
      }
    };

    const startPreferredWakeEngine = () => {
      if (!active) return;
      const eng = loadLiveTalkPrefs().voiceEngine;
      if (groqConfiguredRef.current && (eng === "hybrid" || eng === "whisper_chunked")) {
        void startGroqVadWakeDetector();
      } else {
        startWebSpeechListener();
      }
    };

    startPreferredWakeEngine();

    const onArm = () => {
      cleanupAll();
      active = true;
      rapidErrors = 0;
      startPreferredWakeEngine();
    };
    const onGesture = () => {
      if (active && getActiveMicOwner() !== "wake_word") {
        rapidErrors = 0;
        startPreferredWakeEngine();
      }
    };
    const onTestTranscript = (ev: Event) => {
      const transcript = (ev as CustomEvent<{ transcript?: string }>).detail?.transcript ?? "";
      if (!transcript) return;
      emitWakeStatus(
        groqConfiguredRef.current ? "listening_groq_vad" : "listening_web_speech",
        { lastHeard: transcript },
      );
      const hit = matchWakeWord(transcript, wakeWordRef.current);
      if (hit.matched) {
        completeWakeHandoff(hit.matchedAlias, hit.remainderCommand);
      }
    };

    window.addEventListener("aether:arm-wake-word", onArm);
    window.addEventListener("aether:test-wake-transcript", onTestTranscript);
    window.addEventListener("pointerdown", onGesture, { once: true });
    window.addEventListener("keydown", onGesture, { once: true });

    return () => {
      cleanupAll();
      releaseMicLock("wake_word");
      window.removeEventListener("aetheros:recording-state", onStopForBusy);
      window.removeEventListener("aether:arm-wake-word", onArm);
      window.removeEventListener("aether:test-wake-transcript", onTestTranscript);
      window.removeEventListener("pointerdown", onGesture);
      window.removeEventListener("keydown", onGesture);
    };
  }, [armNonce, groqConfigured, micBusy, wakeEnabled]);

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
      <FloatingMiniAvatar />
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
