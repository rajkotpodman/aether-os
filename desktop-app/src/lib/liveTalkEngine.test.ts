import assert from "node:assert/strict";
import test from "node:test";
import {
  formatGroqErrorMessage,
  GROQ_DEFAULT_FAST_MODEL,
  migrateDeprecatedGroqModel,
} from "./groqModels.ts";
import {
  buildLanguageLockDirective,
  DEFAULT_TRIGGER_PHRASES,
  detectIndicOrCustomLocale,
  detectLanguageSwitch,
  getPairedTtsVoice,
  isHallucinatedOrSilentTranscript,
  isLocalStopCommand,
  mapLanguageLockToLocale,
  matchOverAndOutTrigger,
  matchWakeWord,
  mergeStreamingTranscript,
  processOverAndOutChunk,
  resolveEffectiveLanguage,
} from "./liveTalkEngine.ts";

test("Over and Out accumulates across 3 pauses without premature send and strips English/Hindi/Gujarati triggers", () => {
  let buffer = "";

  // Pause 1
  const r1 = processOverAndOutChunk(buffer, "Open Chrome and navigate to GitHub", DEFAULT_TRIGGER_PHRASES);
  assert.equal(r1.shouldDispatch, false);
  assert.equal(r1.nextBuffer, "Open Chrome and navigate to GitHub");
  buffer = r1.nextBuffer;

  // Pause 2
  const r2 = processOverAndOutChunk(buffer, "then check my open pull requests", DEFAULT_TRIGGER_PHRASES);
  assert.equal(r2.shouldDispatch, false);
  assert.equal(r2.nextBuffer, "Open Chrome and navigate to GitHub then check my open pull requests");
  buffer = r2.nextBuffer;

  // Pause 3 + English trigger
  const r3 = processOverAndOutChunk(buffer, "and summarize them, over and out.", DEFAULT_TRIGGER_PHRASES);
  assert.equal(r3.shouldDispatch, true);
  assert.equal(r3.nextBuffer, "");
  assert.equal(r3.matchedTrigger, "over and out");
  assert.equal(
    r3.dispatchedText,
    "Open Chrome and navigate to GitHub then check my open pull requests and summarize them",
  );

  // Hindi trigger
  const hi = processOverAndOutChunk("मेरा ईमेल चेक करो", "ओवर एंड आउट।", DEFAULT_TRIGGER_PHRASES);
  assert.equal(hi.shouldDispatch, true);
  assert.equal(hi.dispatchedText, "मेरा ईमेल चेक करो");

  // Gujarati trigger
  const gu = processOverAndOutChunk("મારું કેલેન્ડર બતાવો", "ઓવર એન્ડ આઉટ!", DEFAULT_TRIGGER_PHRASES);
  assert.equal(gu.shouldDispatch, true);
  assert.equal(gu.dispatchedText, "મારું કેલેન્ડર બતાવો");
});

test("Hallucination Filter rejects silence hallucinations, empty, short noise, and low RMS floor", () => {
  assert.equal(isHallucinatedOrSilentTranscript("Thank you for watching."), true);
  assert.equal(isHallucinatedOrSilentTranscript("[BLANK_AUDIO]"), true);
  assert.equal(isHallucinatedOrSilentTranscript(""), true);
  assert.equal(isHallucinatedOrSilentTranscript("   "), true);
  assert.equal(isHallucinatedOrSilentTranscript("uh"), true);
  assert.equal(isHallucinatedOrSilentTranscript("Subtitles by Amara.org"), true);
  assert.equal(isHallucinatedOrSilentTranscript("(music)"), true);
  assert.equal(isHallucinatedOrSilentTranscript("Open Notepad", 0.002), true);
  assert.equal(isHallucinatedOrSilentTranscript("Open Notepad", 0.03), false);
});

test("Local Stop-Word Intercept catches English, Hindi, and Gujarati stop commands", () => {
  assert.equal(isLocalStopCommand("stop"), true);
  assert.equal(isLocalStopCommand("Hey stop!"), true);
  assert.equal(isLocalStopCommand("ruko"), true);
  assert.equal(isLocalStopCommand("bas"), true);
  assert.equal(isLocalStopCommand("રોકો"), true);
  assert.equal(isLocalStopCommand("બસ"), true);
  assert.equal(isLocalStopCommand("Stop the timer and open Chrome"), false);
});

test("Language Lock persists across multi-turn and post-tool-call prompts without reverting to English", () => {
  assert.equal(detectLanguageSwitch("talk with me in Hindi"), "hi");
  assert.equal(detectLanguageSwitch("Hindi mein baat karo"), "hi");
  assert.equal(detectLanguageSwitch("તો તો વિટ મેં ઇન્દી"), "hi");
  assert.equal(detectLanguageSwitch("Gujarati ma vat kar"), "gu");

  // Locked to Hindi persists even on English-looking follow-ups
  const turn1 = resolveEffectiveLanguage("hi", "Open Chrome");
  const turn2 = resolveEffectiveLanguage("hi", "Check downloads");
  assert.equal(turn1, "hi");
  assert.equal(turn2, "hi");

  const directive = buildLanguageLockDirective(turn2);
  assert.match(directive, /Hindi \(hi\)/);
  assert.match(directive, /NEVER revert to English/i);

  // Locked to Gujarati pairs Gujarati TTS
  const guVoice = getPairedTtsVoice("gu");
  assert.equal(guVoice.edgeVoice, "gu-IN-DhwaniNeural");
  const hiVoice = getPairedTtsVoice("hi");
  assert.equal(hiVoice.edgeVoice, "hi-IN-SwaraNeural");
});

test("Accent-proof & punctuation-proof Over and Out matcher + Indian locale mapping", () => {
  assert.equal(mapLanguageLockToLocale("auto"), "en-IN");
  assert.equal(mapLanguageLockToLocale("en"), "en-IN");
  assert.equal(mapLanguageLockToLocale("hi"), "hi-IN");
  assert.equal(mapLanguageLockToLocale("gu"), "gu-IN");

  const cases: Array<[string, string]> = [
    ["open chrome and search news over and out.", "open chrome and search news"],
    ["download vlc over & out!", "download vlc"],
    ["start ollama over an out", "start ollama"],
    ["check files over in out", "check files"],
    ["run build over n out?", "run build"],
    ["open chrome over out", "open chrome"],
    ["search news over an hour", "search news"],
    ["tell me a joke over and now", "tell me a joke"],
    ["open notepad over ad out", "open notepad"],
    ["open chrome over now", "open chrome"],
    ["tell me more over and about", "tell me more"],
    ["open chrome sent it", "open chrome"],
    ["tell me news sendit", "tell me news"],
    ["search weather send that", "search weather"],
    ["સેન્ડ ઇટ", ""],
    ["આ મેસેજ મોકલો સેન્ડ ઇટ", "આ મેસેજ મોકલો"],
    ["મારું કામ કરો ઓવર આઉટ", "મારું કામ કરો"],
    ["આ કામ કરી દે ઓવર એન્ડ આઉટ", "આ કામ કરી દે"],
  ];

  for (const [input, expected] of cases) {
    if (!expected) continue;
    const res = matchOverAndOutTrigger(input, DEFAULT_TRIGGER_PHRASES);
    assert.equal(res.matched, true, `Expected trigger match for: ${input}`);
    assert.equal(res.strippedText, expected);
  }
});

test("Wake Word matcher catches jignesh phonetic variants and one-breath commands while rejecting unrelated speech", () => {
  assert.equal(matchWakeWord("jignesh", "jignesh").matched, true);
  assert.equal(matchWakeWord("hey jignes", "jignesh").matched, true);
  assert.equal(matchWakeWord("jig nesh please", "jignesh").matched, true);
  assert.equal(matchWakeWord("vignesh", "jignesh").matched, true);
  assert.equal(matchWakeWord("જિગ્નેશ", "jignesh").matched, true);

  const oneBreath = matchWakeWord("jignesh check my downloads", "jignesh");
  assert.equal(oneBreath.matched, true);
  assert.equal(oneBreath.remainderCommand, "check my downloads");

  // Dynamic wake words
  assert.equal(matchWakeWord("hello open notepad", "hello").matched, true);
  assert.equal(matchWakeWord("hello open notepad", "hello").remainderCommand, "open notepad");
  assert.equal(matchWakeWord("hey aether what time is it", "aether").matched, true);
  assert.equal(matchWakeWord("computer run build", "computer").matched, true);
  assert.equal(matchWakeWord("jarvis check status", "jarvis").matched, true);
  assert.equal(matchWakeWord("jarvis", "jarvis").matched, true);

  assert.equal(matchWakeWord("hello weather", "jignesh").matched, false);
});

test("Multi-pause streaming buffer merges across restarts without dropping or duplicating words", () => {
  let buf = "";
  buf = mergeStreamingTranscript(buf, "open chrome and search");
  buf = mergeStreamingTranscript(buf, "and search latest AI news");
  buf = mergeStreamingTranscript(buf, "in a new tab");
  assert.equal(buf, "open chrome and search latest AI news in a new tab");

  const finalRes = processOverAndOutChunk(buf, "over and out!", DEFAULT_TRIGGER_PHRASES);
  assert.equal(finalRes.shouldDispatch, true);
  assert.equal(finalRes.dispatchedText, "open chrome and search latest AI news in a new tab");
});

test("Deprecated Groq models auto-migrate to openai/gpt-oss-20b and Groq errors format cleanly", () => {
  const m1 = migrateDeprecatedGroqModel("llama-3.3-70b-versatile");
  assert.equal(m1.migrated, true);
  assert.equal(m1.model, GROQ_DEFAULT_FAST_MODEL);

  const m2 = migrateDeprecatedGroqModel("llama-3.1-8b-instant");
  assert.equal(m2.migrated, true);
  assert.equal(m2.model, GROQ_DEFAULT_FAST_MODEL);

  const m3 = migrateDeprecatedGroqModel("openai/gpt-oss-120b");
  assert.equal(m3.migrated, false);
  assert.equal(m3.model, "openai/gpt-oss-120b");

  const err400 = formatGroqErrorMessage(400, "model decommissioned", "llama-3.3-70b-versatile");
  assert.match(err400, /Groq API 400/);
  assert.match(err400, /model decommissioned/);

  const err401 = formatGroqErrorMessage(401, "Invalid API Key");
  assert.match(err401, /Groq API 401/);
  assert.match(err401, /Invalid or unauthorized API key/);
});

test("detectIndicOrCustomLocale bypasses Kokoro for Gujarati, Hindi, and custom locales", () => {
  const gu = detectIndicOrCustomLocale("સુપ્રભાત!", "auto", []);
  assert.equal(gu.skipKokoro, true);
  assert.equal(gu.locale, "gu-IN");

  const hi = detectIndicOrCustomLocale("नमस्ते!", "auto", []);
  assert.equal(hi.skipKokoro, true);
  assert.equal(hi.locale, "hi-IN");

  const ta = detectIndicOrCustomLocale("Vanakkam", "e2e_ta", [
    { id: "e2e_ta", locale: "ta-IN" },
  ]);
  assert.equal(ta.skipKokoro, true);
  assert.equal(ta.locale, "ta-IN");

  const en = detectIndicOrCustomLocale("Hello world", "en", []);
  assert.equal(en.skipKokoro, false);
});
