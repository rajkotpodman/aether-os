export type LiveTalkMode = "over_and_out" | "smart_vad" | "push_to_talk";
export type VoiceRecognitionEngine = "live_stream" | "whisper_chunked";
export type LanguageLock = "auto" | "en" | "hi" | "gu";
export type ResolvedLanguage = "en" | "hi" | "gu";

export interface LiveTalkPrefs {
  mode: LiveTalkMode;
  voiceEngine: VoiceRecognitionEngine;
  silenceTimeoutMs: number;
  triggerPhrases: string[];
  languageLock: LanguageLock;
}

export const DEFAULT_TRIGGER_PHRASES: string[] = [
  "over and out",
  "send it",
  "go ahead",
  "ओवर एंड आउट",
  "ઓવર એન્ડ આઉટ",
];

export const ACCENT_PROOF_TRIGGER_VARIANTS: string[] = [
  "over and out",
  "over out",
  "over & out",
  "over an out",
  "over in out",
  "over n out",
  "over end out",
  "over on out",
  "over at out",
  "over it out",
  "over and now",
  "over and our",
  "over an hour",
  "over and loud",
  "over and of",
  "overandout",
  "all over and out",
  "aur and out",
  "ओवर एंड आउट",
  "ओवर आउट",
  "ओवर एन्ड आउट",
  "ओवर इन आउट",
  "ઓવર એન્ડ આઉટ",
  "ઓવર આઉટ",
  "ઓવર અન્ડ આઉટ",
  "ઓવર ઇન આઉટ",
];

function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      if (a[i - 1] === b[j - 1]) {
        dp[j] = prev;
      } else {
        dp[j] = 1 + Math.min(prev, dp[j], dp[j - 1]);
      }
      prev = temp;
    }
  }
  return dp[n];
}

export const DEFAULT_LIVE_TALK_PREFS: LiveTalkPrefs = {
  mode: "over_and_out",
  voiceEngine: "live_stream",
  silenceTimeoutMs: 4000,
  triggerPhrases: [...DEFAULT_TRIGGER_PHRASES],
  languageLock: "auto",
};

export function mapLanguageLockToLocale(lock: LanguageLock): string {
  if (lock === "hi") return "hi-IN";
  if (lock === "gu") return "gu-IN";
  return "en-IN";
}

const STORAGE_KEY = "aether_live_talk_prefs_v1";

export function loadLiveTalkPrefs(): LiveTalkPrefs {
  if (typeof window === "undefined") return { ...DEFAULT_LIVE_TALK_PREFS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_LIVE_TALK_PREFS };
    const parsed = JSON.parse(raw) as Partial<LiveTalkPrefs>;
    const mode: LiveTalkMode =
      parsed.mode === "smart_vad" || parsed.mode === "push_to_talk"
        ? parsed.mode
        : "over_and_out";
    const voiceEngine: VoiceRecognitionEngine =
      parsed.voiceEngine === "whisper_chunked" ? "whisper_chunked" : "live_stream";
    const silenceTimeoutMs =
      typeof parsed.silenceTimeoutMs === "number" &&
      Number.isFinite(parsed.silenceTimeoutMs)
        ? Math.max(1500, Math.min(10000, Math.round(parsed.silenceTimeoutMs)))
        : DEFAULT_LIVE_TALK_PREFS.silenceTimeoutMs;
    const triggerPhrases =
      Array.isArray(parsed.triggerPhrases) && parsed.triggerPhrases.length > 0
        ? parsed.triggerPhrases
            .map((p) => (typeof p === "string" ? p.trim() : ""))
            .filter(Boolean)
        : [...DEFAULT_TRIGGER_PHRASES];
    const languageLock: LanguageLock =
      parsed.languageLock === "en" ||
      parsed.languageLock === "hi" ||
      parsed.languageLock === "gu" ||
      parsed.languageLock === "auto"
        ? parsed.languageLock
        : "auto";
    return { mode, voiceEngine, silenceTimeoutMs, triggerPhrases, languageLock };
  } catch {
    return { ...DEFAULT_LIVE_TALK_PREFS };
  }
}

export function saveLiveTalkPrefs(
  patch: Partial<LiveTalkPrefs>,
): LiveTalkPrefs {
  const next: LiveTalkPrefs = { ...loadLiveTalkPrefs(), ...patch };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
    window.dispatchEvent(
      new CustomEvent("aether:live-talk-prefs", { detail: next }),
    );
    void fetch("/api/voice/prefs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        liveTalkMode: next.mode,
        silenceTimeoutMs: next.silenceTimeoutMs,
        triggerPhrases: next.triggerPhrases,
        languageLock: next.languageLock,
        preferredLanguage:
          next.languageLock === "auto" ? undefined : next.languageLock,
      }),
    }).catch(() => {});
  }
  return next;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Normalizes text for accent-proof and punctuation-proof trigger matching.
 */
export function normalizeForTriggerMatch(text: string): string {
  return (text ?? "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[.,!?;:\-–—।~"'`()[\]{}]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Merges an incoming streaming transcript segment onto a committed buffer
 * while deduplicating any overlapping boundary words across restarts.
 */
export function mergeStreamingTranscript(
  committed: string,
  incoming: string,
): string {
  const base = (committed ?? "").trim();
  const next = (incoming ?? "").trim();
  if (!base) return next;
  if (!next) return base;

  const baseWords = base.split(/\s+/);
  const nextWords = next.split(/\s+/);
  const maxOverlap = Math.min(6, baseWords.length, nextWords.length);

  for (let k = maxOverlap; k >= 1; k--) {
    const tail = baseWords
      .slice(-k)
      .map((w) => normalizeForTriggerMatch(w))
      .join(" ");
    const head = nextWords
      .slice(0, k)
      .map((w) => normalizeForTriggerMatch(w))
      .join(" ");
    if (tail && tail === head) {
      const remaining = nextWords.slice(k).join(" ").trim();
      return remaining ? `${base} ${remaining}` : base;
    }
  }
  return `${base} ${next}`;
}

/**
 * Checks whether `text` ends with any configured or accent-variant trigger phrase.
 * Returns the cleaned command text (with the trigger stripped) and the matched trigger.
 */
export function matchOverAndOutTrigger(
  text: string,
  triggerPhrases: string[] = DEFAULT_TRIGGER_PHRASES,
): { matched: boolean; strippedText: string; matchedTrigger: string | null } {
  const raw = (text ?? "").trim();
  if (!raw) {
    return { matched: false, strippedText: "", matchedTrigger: null };
  }

  const allCandidates = Array.from(
    new Set([
      ...triggerPhrases.map((p) => p.trim()).filter(Boolean),
      ...ACCENT_PROOF_TRIGGER_VARIANTS,
    ]),
  ).sort((a, b) => b.length - a.length);

  const normalizedFull = normalizeForTriggerMatch(raw);

  for (const phrase of allCandidates) {
    const normPhrase = normalizeForTriggerMatch(phrase);
    if (!normPhrase) continue;

    // Check if normalized full text ends with the normalized trigger phrase
    if (
      normalizedFull === normPhrase ||
      normalizedFull.endsWith(` ${normPhrase}`)
    ) {
      // Strip matching trailing words/tokens from raw text
      const phraseTokens = normPhrase.split(" ");
      // Build a flexible regex matching those tokens separated by punctuation/whitespace/&
      const tokenPattern = phraseTokens
        .map((tok) =>
          tok === "and" ? "(?:and|&|an|in|n|end|on)" : escapeRegex(tok),
        )
        .join("[\\s.,!?;:\\-–—।\"'`]*");
      const tailRe = new RegExp(
        `(?:^|[\\s.,!?;:\\-–—।~"'()\\[\\]{}]+)(?:${tokenPattern})[\\s.,!?;:\\-–—।~"'()\\[\\]{}]*$`,
        "i",
      );
      const m = raw.match(tailRe);
      if (m) {
        const idx = raw.length - m[0].length;
        const stripped = raw
          .slice(0, idx)
          .replace(/[\s.,!?;:\-–—।~"'`]+$/, "")
          .trim();
        return {
          matched: stripped.length > 0,
          strippedText: stripped,
          matchedTrigger: phrase,
        };
      }
      // Fallback: strip by word count if punctuation was unusual
      const rawWords = raw.split(/\s+/);
      if (rawWords.length > phraseTokens.length) {
        const stripped = rawWords
          .slice(0, rawWords.length - phraseTokens.length)
          .join(" ")
          .replace(/[\s.,!?;:\-–—।~"'`]+$/, "")
          .trim();
        return {
          matched: stripped.length > 0,
          strippedText: stripped,
          matchedTrigger: phrase,
        };
      }
      return { matched: false, strippedText: "", matchedTrigger: phrase };
    }
  }

  // Lightweight Levenshtein fuzzy check (edit distance <= 2) on trailing 2-4 words
  // against "over and out" or "over out" for fast/slurred speech
  const normWords = normalizedFull.split(" ").filter(Boolean);
  for (const wordCount of [4, 3, 2]) {
    if (normWords.length < wordCount) continue;
    const tail = normWords.slice(-wordCount).join(" ");
    if (tail.length < 7) continue;
    const targets = wordCount >= 3 ? ["over and out"] : ["over out", "over and out"];
    for (const target of targets) {
      if (levenshteinDistance(tail, target) <= 2) {
        const rawWords = raw.split(/\s+/);
        if (rawWords.length > wordCount) {
          const stripped = rawWords
            .slice(0, rawWords.length - wordCount)
            .join(" ")
            .replace(/[\s.,!?;:\-–—।~"'`]+$/, "")
            .trim();
          if (stripped.length > 0) {
            return {
              matched: true,
              strippedText: stripped,
              matchedTrigger: target,
            };
          }
        }
      }
    }
  }

  return { matched: false, strippedText: raw, matchedTrigger: null };
}

/**
 * Accumulates spoken chunks in `Over and Out` mode and only dispatches when
 * trailing speech ends with a configured or accent-variant commit trigger phrase.
 */
export function processOverAndOutChunk(
  currentBuffer: string,
  incomingChunk: string,
  triggerPhrases: string[] = DEFAULT_TRIGGER_PHRASES,
): {
  shouldDispatch: boolean;
  nextBuffer: string;
  dispatchedText: string;
  matchedTrigger: string | null;
} {
  const combined = mergeStreamingTranscript(currentBuffer, incomingChunk);
  if (!combined) {
    return {
      shouldDispatch: false,
      nextBuffer: "",
      dispatchedText: "",
      matchedTrigger: null,
    };
  }

  const res = matchOverAndOutTrigger(combined, triggerPhrases);
  if (res.matched) {
    return {
      shouldDispatch: true,
      nextBuffer: "",
      dispatchedText: res.strippedText,
      matchedTrigger: res.matchedTrigger,
    };
  }

  return {
    shouldDispatch: false,
    nextBuffer: combined,
    dispatchedText: "",
    matchedTrigger: null,
  };
}

const HALLUCINATION_EXACT_RE =
  /^(thank you(?:\s+for\s+watching)?|thanks(?:\s+for\s+watching)?|subtitles\s+by.*|captions\s+by.*|you|bye|goodbye|\[blank_audio\]|\(blank_audio\)|\[music\]|\(music\)|\[applause\]|\(applause\)|\[silence\]|\(silence\)|♪+|\.+|uh+|um+|ah+|hmm+|eh+|oh+)$/i;

const REPEATED_FILLER_RE =
  /^(uh|um|ah|hmm|eh|oh|mhm)(?:[\s,.-]+(uh|um|ah|hmm|eh|oh|mhm))+$/i;

/**
 * Anti-Hallucination & Silence Gate: returns true if a transcript should be
 * silently discarded instead of sent to the Assistant/LLM.
 */
export function isHallucinatedOrSilentTranscript(
  rawText: string,
  rmsPeak?: number,
  rmsFloor = 0.006,
): boolean {
  if (typeof rmsPeak === "number" && Number.isFinite(rmsPeak) && rmsPeak < rmsFloor) {
    return true;
  }
  const trimmed = (rawText ?? "").trim();
  if (!trimmed) return true;
  const stripped = trimmed.replace(/[\s.!?।,;:~"'`]+/g, " ").trim();
  if (stripped.length < 3) return true;
  if (HALLUCINATION_EXACT_RE.test(stripped)) return true;
  if (REPEATED_FILLER_RE.test(stripped)) return true;
  return false;
}

const LOCAL_STOP_RE =
  /^(?:hey\s+)?(stop|ruko|ruk\s+jao|bas|band\s+karo|રોકો|બસ|रुको|बस)[\s.!?।,]*$/i;

/**
 * Instant Barge-In & Local Stop-Word Intercept: returns true when the user
 * speaks a local stop command that must halt LLM/TTS immediately without routing.
 */
export function isLocalStopCommand(rawText: string): boolean {
  const trimmed = (rawText ?? "").trim();
  if (!trimmed) return false;
  return LOCAL_STOP_RE.test(trimmed);
}

/**
 * Detects spoken language-switch requests across English, Hindi, and Gujarati,
 * including noisy STT transcriptions.
 */
export function detectLanguageSwitch(prompt: string): ResolvedLanguage | null {
  const p = prompt.toLowerCase();
  if (
    (/\b(hindi|hindee|hinde)\b/.test(p) &&
      /\b(talk|speak|reply|chat|baat|bol|bolo|in hindi|hindi mein|hindi me|with me)\b/.test(
        p,
      )) ||
    /तो\s*तो\s*विट\s*में\s*इन्दी|विट\s*में\s*इन्दी|हिंदी\s*में|हिन्दी\s*में|\b(hindi mein baat|hindi me baat)\b/i.test(
      prompt,
    ) ||
    /તો\s*તો\s*વિટ\s*મેં\s*ઇન્દી/i.test(prompt)
  ) {
    return "hi";
  }
  if (
    (/\b(gujarati|gujrati)\b/.test(p) &&
      /\b(talk|speak|reply|chat|baat|vat|bol|bolo|in gujarati|gujarati ma|gujarati mein|with me)\b/.test(
        p,
      )) ||
    /ગુજરાતી\s*માં|\b(gujarati ma vat|gujarati ma baat)\b/i.test(prompt)
  ) {
    return "gu";
  }
  if (
    /\b(english)\b/.test(p) &&
    /\b(talk|speak|reply|chat|in english|switch to english|english please)\b/.test(
      p,
    )
  ) {
    return "en";
  }
  return null;
}

export function resolveEffectiveLanguage(
  lock: LanguageLock,
  prompt?: string,
  fallback: ResolvedLanguage = "en",
): ResolvedLanguage {
  if (prompt) {
    const switched = detectLanguageSwitch(prompt);
    if (switched) return switched;
  }
  if (lock === "en" || lock === "hi" || lock === "gu") {
    return lock;
  }
  if (prompt) {
    if (/[\u0A80-\u0AFF]/.test(prompt)) return "gu";
    if (/[\u0900-\u097F]/.test(prompt)) return "hi";
  }
  return fallback;
}

export function buildLanguageLockDirective(lang: ResolvedLanguage): string {
  const label =
    lang === "hi" ? "Hindi" : lang === "gu" ? "Gujarati" : "English";
  return (
    `LANGUAGE LOCK: You MUST reply strictly in ${label} (${lang}). ` +
    `NEVER say "I'm sorry, I can only respond in English" and NEVER revert to English after executing tools. ` +
    `End completed tasks with one crisp, direct confirmation sentence in ${label} without repetitive boilerplate offers.`
  );
}

export function getPairedTtsVoice(lang: ResolvedLanguage): {
  kokoroVoice: string;
  edgeVoice: string;
  speechLang: string;
} {
  if (lang === "hi") {
    return {
      kokoroVoice: "hf_alpha",
      edgeVoice: "hi-IN-SwaraNeural",
      speechLang: "hi-IN",
    };
  }
  if (lang === "gu") {
    return {
      kokoroVoice: "af_heart",
      edgeVoice: "gu-IN-DhwaniNeural",
      speechLang: "gu-IN",
    };
  }
  return {
    kokoroVoice: "af_heart",
    edgeVoice: "en-US-AriaNeural",
    speechLang: "en-US",
  };
}
