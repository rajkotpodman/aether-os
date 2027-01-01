# Changelog

All notable changes to **SpeakoFlow — AI Voice Assistant & Windows PC Robot** are documented here.

## [v0.3.0] — 2026-12-30
### Added
- **4-Stage Universal AI Providers (`STT` · `AI Cleanup` · `Assistant` · `Voice TTS`):**
  - Full support for Groq, Google Gemini, OpenAI (including `o3-mini`, `o4-mini`, `gpt-4o-transcribe`, `gpt-4o-mini-tts`), Anthropic (`claude-sonnet-4-20250514`, `claude-3-7-sonnet-latest`, `claude-3-5-haiku-latest`), Deepgram (`nova-3`, `nova-2`), ElevenLabs, Edge-TTS (Hindi/Gujarati/English), Kokoro, OpenRouter, DeepSeek, Ollama, LM Studio, Browser SAPI, and **`+ Custom Model / Custom API`** with live `/models` refresh.
- **Phone & Android Bridge UI (`PhoneConnectPage.tsx` + `/api/phone/*`):**
  - Start/stop/restart `android-bridge/pc_ws_bridge.py`, inspect ADB & Bluetooth/VB-Cable devices, launch `scrcpy`, configure AI Call Auto-Answer (`0–15s` delay + custom greeting), run test call simulations, and export/clear `logs/calls.jsonl`.
- **Global `"milkyway"` Wake Word (`MainShell.tsx`):**
  - Works across every tab in the app, keeps `"milkyway"` always locked alongside any custom wake name, and auto-switches to Assistant + Live Talk.
- **Meetings Live Browser Recording & AI Cleanup Playground:**
  - Wired `start_meeting`, `stop_meeting`, `set_meeting_paused`, `delete_meeting`, and `rename_meeting` in `mockBackend.ts` with 5s chunk transcription + AI notes, plus a Live AI Cleanup Playground in `CleanupPage.tsx`.
- **Desktop `.exe` Parity & Copyable Text:**
  - Added `select-text` in `App.tsx` and `preview/main.tsx`, 1-click Copy buttons in chat, Tauri `/api/...` → `http://127.0.0.1:3000/api/...` routing in `runtime.ts`, and CORS headers in `server.ts`.

### Fixed
- Instant voice `"stop"` / `"hey stop"` / `"ruko"` / `"bas"` with `AbortController` to cut off in-flight replies and TTS playback immediately.
- Persistent `preferredLanguage` (`en` / `hi` / `gu`) lock across tool calls.
- Newest-first `list_directory` sorting with `is_today` and fuzzy filename resolution (`resolveFuzzyFile`).
- Strict intent gate preventing unrequested YouTube/music auto-play and post-task suggestions.
- NSIS `installer.nsi` `CheckIfAppIsRunning` / `RestartManager_StartSession` build fix for Windows `.exe` bundling.
