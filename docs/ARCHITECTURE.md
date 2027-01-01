# Architecture Deep Dive

SpeakoFlow (`v0.3.0`) is engineered to feel like a responsive, photorealistic desktop AI companion on an **8 GB RAM Windows 10/11 PC**—without heavy 3D WebGL rigs, local 7B+ GPU requirements, or lock-in to a single AI provider.

---

## System Overview

```mermaid
flowchart TB
  subgraph UI["Tauri 2 Desktop App & Web UI (desktop-app/ + server.ts)"]
    Main["Main Dashboard (Home · History · Assistant · Meetings · AI Cleanup · Models · Phone Connect · Settings)"]
    HUD["Floating HUD (hud.html)"]
    Avatar["Avatar Overlay (avatar.html · Dual-Canvas Chroma-Key)"]
  end

  subgraph Rust["Rust Backend (src-tauri/ & crates/pc-robot/)"]
    IPC["IPC Router (Tauri 2 Commands + Raw Audio Streaming)"]
    Bridge["HTTP Bridge (127.0.0.1:9420)"]
    Guard["Kill Switch (Ctrl+Shift+X) + USER_CONTROL Halo"]
  end

  subgraph Express["Local Express Agent Server (server.ts · :3000)"]
    Router["Multi-Provider LLM & Tool Router (Groq · Gemini · OpenAI · Anthropic · Custom URL)"]
    Actions["PC / Chrome / BlueStacks / Shell / UIA Action Ladder"]
    Search["Web Search (TinyFish · Serper · Brave · Tavily · Exa · SerpAPI · Firecrawl)"]
    PhoneAPI["Phone Connect API (/api/phone/* · Bridge · scrcpy · Call Logs)"]
  end

  subgraph Brain["Python AI Brain (ai-brain/ · ws://127.0.0.1:8765)"]
    Voice["Global Wake Word (milkyway / Custom) + Silero VAD + Instant Barge-In"]
    Modes["MODE_PROMPTS (chat | pc_control | call)"]
    Tools["Lazy Tools (tools_fs.py + tools_web.py)"]
    Mem["SQLite FTS5 Memory + logs/voice_prefs.json"]
  end

  subgraph Phone["Android Bridge (android-bridge/ · ws://127.0.0.1:9455)"]
    Link["phone_link.py (Bluetooth HFP -> USB/Cable -> ADB)"]
    Call["call_handler.py (mCallState 1 -> 2 -> 0)"]
    WS["pc_ws_bridge.py (LAN WebSocket + Termux Hook)"]
  end

  Main & HUD <-->|"Tauri invoke() / HTTP"| IPC
  Main <-->|"REST / SSE"| Express
  HUD <-->|"WebSocket"| Brain
  Avatar <-->|"State Events"| Brain
  Express <--> Bridge
  Guard --> Bridge
  PhoneAPI <--> Phone
  Link --> Call <--> Brain
  Router --> Tools
  Router <--> Mem
```

---

## 1. Tauri 2 + Rust IPC Layer (`desktop-app/src-tauri/`)

The desktop shell runs a lightweight WebView2 frontend powered by Rust (`desktop-app/src-tauri/src/lib.rs`) and the dedicated `pc_robot` crate (`desktop-app/crates/pc-robot/`):

- **Composed IPC Routing:**
  - `specta_builder` (`collect_commands![...]`) registers typed core commands (dictation, meetings, reminders, models, memory, auto-learn, updates, feedback, window drag/resize).
  - `raw_body_handler` streams binary audio chunks (`assistant_play_local_tts_chunk`, `assistant_conversation_audio`) directly without JSON overhead.
  - `pc_robot_handler` routes all `pc_robot_*` commands (UIA snapshots, Browser DOM, audit replay, BYO-Key Windows Credential Manager storage, kill switch, takeover halo, skills, and avatar window controls).
- **Local HTTP Bridge (`127.0.0.1:9420`):** Exposes `/health`, `/uia`, `/dom`, `/screen`, `/action`, `/takeover`, and `/skills` to the Python `ai-brain` service.
- **Borderless Overlay Windows (`tauri.conf.json`):**
  - `floating-hud` (`hud.html`): Always-on-top compact status pill and expandable control panel.
  - `avatar` (`avatar.html`): `transparent: true`, `decorations: false`, `alwaysOnTop: true`, `skipTaskbar: true`, `resizable: true` (`280×480` default, `160×274` minimum aspect-ratio-locked).

---

## 2. Universal Multi-Provider Routing (`server.ts` & Models Hub)

SpeakoFlow `v0.3.0` decouples all 4 AI stages so each stage can run on any cloud or local endpoint:

| Stage | Supported Built-In Providers | Custom / Offline Support |
| :--- | :--- | :--- |
| **Speech-to-Text (STT)** | Groq Whisper (`whisper-large-v3-turbo`, `whisper-large-v3`, `distil-whisper-large-v3-en`), OpenAI (`gpt-4o-transcribe`, `gpt-4o-mini-transcribe`, `whisper-1`), Deepgram (`nova-3`, `nova-2`), `faster-whisper` | `+ Custom STT Model...` (any `/audio/transcriptions` URL, optional key, custom model ID) |
| **AI Cleanup** | Groq (`openai/gpt-oss-120b`, `llama-3.3-70b-versatile`, `llama-3.1-8b-instant`, `qwen/qwen3-32b`, `gemma2-9b-it`), Gemini, OpenAI, Anthropic | `+ Custom Model...` + Custom OpenAI-Compatible API (Ollama, LM Studio, OpenRouter, vLLM) |
| **Assistant** | Groq, Google Gemini (`2.5-flash`, `2.5-pro`, `2.0-flash`), OpenAI (`4.1`, `4o`, `o3-mini`), Anthropic (`claude-sonnet-4`, `3.7-sonnet`, `3.5-haiku`) | `+ Custom Model...` + Custom OpenAI-Compatible API + `Refresh Models` (`/models`) |
| **Voice (TTS)** | Kokoro-FastAPI (local/free), Edge-TTS (`hi-IN`, `gu-IN`, `en-*`), OpenAI TTS (`gpt-4o-mini-tts`, `tts-1`), ElevenLabs, Browser SpeechSynthesis | `+ Custom TTS API...` (any `/audio/speech` URL, optional key, Model ID, Voice ID) |

All preferences and endpoint configurations persist cleanly in `logs/voice_prefs.json` and local storage, while secrets are stored in `.env` or OS keychain.

---

## 3. Global Wake Word, Meetings & Instant Barge-In

- **App-Wide Wake Word (`milkyway` + Custom):** A persistent listener remains active across all tabs (Home, History, Meetings, AI Cleanup, Dictionary, Insights, Models, Phone Connect, Settings), triggering voice capture immediately on **`milkyway`** or a user-configured phrase.
- **Instant Stop / Barge-In:** Saying **"stop"**, **"hey stop"**, **"ruko"**, **"bas"**, or **"stop talking"** aborts any active LLM `AbortController` request, halts Kokoro `<audio>` and `speechSynthesis`, and clears queued TTS chunks immediately.
- **Locked Language (`preferredLanguage`):** Switching to Hindi (`hi`), Gujarati (`gu`), or English (`en`) persists across every tool-call round so follow-up responses never snap back to English.
- **Meetings Recorder (`Meetings`):** Captures system/mic audio, chunks recordings for transcription via the selected STT engine, and runs **AI Cleanup** to produce structured summaries and action items.

---

## 4. Dual-Canvas Real-Human Video Avatar Pipeline

Located in `desktop-app/src/components/AvatarOverlay.tsx` and served via `avatar.html`:

- **Assets:** Four bundled green-screen MP4 loops mirrored in `public/avatars/` and `desktop-app/public/avatars/`:
  - `female_idle.mp4` & `female_talking.mp4`
  - `male_idle.mp4` & `male_talking.mp4`
- **Auto-Detection:** Probes `/api/avatars/status` (`{ femaleIdle, maleIdle, femaleTalking, maleTalking }`) with zero 404 console errors.
- **Chroma-Key Compositing:** Hidden `<video>` elements feed HTML5 `<canvas>` passes with configurable green-screen threshold and spill suppression, outputting transparent alpha pixels directly over the desktop with a ~280 ms cross-fade between idle and talking states.

---

## 5. Visual Reference

See **[SCREENSHOT_TOUR.md](./SCREENSHOT_TOUR.md)** for all 16 UI screenshots covering every module.
