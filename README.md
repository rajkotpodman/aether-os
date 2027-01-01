<div align="center">

# SpeakoFlow — AI Voice Assistant & Windows PC Robot

**Voice-first, privacy-first Windows 10/11 AI Assistant with live screen perception, full PC/Chrome/BlueStacks control, Android Phone Bridge, Meetings transcription, and 4-stage Custom AI routing (Online + Offline).**

[![Release](https://img.shields.io/github/v/release/rajkotpodman/ai-voice-assistant?color=10b981&label=Release)](https://github.com/rajkotpodman/ai-voice-assistant/releases/tag/v0.3.0)
[![CI](https://github.com/rajkotpodman/ai-voice-assistant/actions/workflows/ci.yml/badge.svg)](https://github.com/rajkotpodman/ai-voice-assistant/actions/workflows/ci.yml)
[![Windows Installer](https://img.shields.io/github/actions/workflow/status/rajkotpodman/ai-voice-assistant/release-windows.yml?label=Windows%20Installer)](https://github.com/rajkotpodman/ai-voice-assistant/actions/workflows/release-windows.yml)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11%20x64-0078D4)](https://github.com/rajkotpodman/ai-voice-assistant/releases/tag/v0.3.0)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

**[Download v0.3.0 Release](https://github.com/rajkotpodman/ai-voice-assistant/releases/tag/v0.3.0)** · [Windows `.exe` Installer](https://github.com/rajkotpodman/ai-voice-assistant/releases/download/v0.3.0/SpeakoFlow_0.3.0_x64-setup.exe) · [Windows `.msi` Installer](https://github.com/rajkotpodman/ai-voice-assistant/releases/download/v0.3.0/SpeakoFlow_0.3.0_x64_en-US.msi) · [Screenshot Tour](docs/SCREENSHOT_TOUR.md) · [Architecture](docs/ARCHITECTURE.md) · [Installation](docs/INSTALLATION.md) · [Phone Bridge](docs/ANDROID_CALL_MODE.md)

</div>

---

## Visual Tour

| Home Dashboard & Active Models | Assistant & Voice Studio (`milkyway` Wake Word) |
| :---: | :---: |
| ![Home Dashboard](screenshot/Screenshot%20(87).png) | ![Assistant Studio](screenshot/Screenshot%20(89).png) |
| **Phone & Android Bridge (WebSocket + ADB + `scrcpy`)** | **Meetings Recorder & Live Transcription** |
| ![Phone Connect](screenshot/Screenshot%20(93).png) | ![Meetings](screenshot/Screenshot%20(95).png) |
| **AI Cleanup & Writing Styles** | **4-Stage Models Hub & `+ Custom Model / API`** |
| ![AI Cleanup](screenshot/Screenshot%20(96).png) | ![Models Hub](screenshot/Screenshot%20(98).png) |

> See all 16 app screenshots with detailed descriptions in [docs/SCREENSHOT_TOUR.md](docs/SCREENSHOT_TOUR.md).

---

## Core Capabilities

- **Global Wake Word (`milkyway` + Custom Name):** Always listens across every tab (even outside the Assistant page). Say **`"milkyway"`** (or your own custom wake word) to start Live Talk hands-free or execute trailing commands immediately.
- **Instant Voice `"Stop"` & Barge-In:** Say `"stop"`, `"hey stop"`, `"ruko"`, or `"bas"` anytime while the AI is thinking or speaking to abort in-flight requests and cut off TTS immediately.
- **4-Stage Universal AI Providers (`STT` · `AI Cleanup` · `Assistant` · `Voice TTS`):**
  - **Speech to Text:** Groq Whisper (`whisper-large-v3`, `whisper-large-v3-turbo`), OpenAI (`gpt-4o-transcribe`, `whisper-1`), Deepgram (`nova-3`, `nova-2`), Local `faster-whisper`, or **`+ Custom STT API...`**.
  - **AI Cleanup & Assistant:** Groq (`openai/gpt-oss-120b`, `llama-3.3-70b-versatile`, `qwen/qwen3-32b`), Google Gemini (`gemini-2.5-flash`, `gemini-2.5-pro`), OpenAI (`gpt-4.1`, `gpt-4o`, `o3-mini`), Anthropic (`claude-sonnet-4-20250514`, `claude-3-7-sonnet-latest`), OpenRouter, DeepSeek, Ollama, LM Studio, or **`+ Custom OpenAI-Compatible API...`** with live **Refresh Models**.
  - **Voice (TTS):** Local Kokoro-FastAPI, Edge-TTS (English, Hindi `hi-IN-SwaraNeural`, Gujarati `gu-IN-DhwaniNeural`), OpenAI TTS (`gpt-4o-mini-tts`, `tts-1`), ElevenLabs, Browser SpeechSynthesis, or **`+ Custom TTS API...`**.
- **Full Windows PC, Chrome & BlueStacks Control:**
  - Read live screen UI controls (`read_live_screen`), click buttons by name (`click_ui_element`), manage windows (`window_control`), control Chrome tabs/searches/YouTube (`chrome_control`), launch BlueStacks 5 Android games (`bluestacks_control`), inspect Downloads newest-first with fuzzy filename resolution (`list_directory` / `read_file_text`), and run safe PowerShell commands (`run_pc_command`).
  - Persistent **Language Lock** (`English` / `Hindi` / `Gujarati`) across all follow-up tool calls.
- **Phone & Android Bridge (`Phone Connect`):**
  - Manage `android-bridge/pc_ws_bridge.py` from the UI, detect ADB & Bluetooth HFP/VB-Cable devices, launch `scrcpy` screen mirroring, configure AI Call Auto-Answer (`0–15s` delay + custom TTS greeting), simulate incoming calls, and inspect/export `logs/calls.jsonl`.
- **Floating Talking Avatar & System Tray:** Minimize to an always-on-top chroma-keyed avatar (`idle` ↔ `speaking` lip-sync crossfade) with automatic Live Talk.

---

## Quick Start

### Option A: Windows 10/11 Standalone Installer (`.exe` / `.msi`)
1. Download **[`SpeakoFlow_0.3.0_x64-setup.exe`](https://github.com/rajkotpodman/ai-voice-assistant/releases/download/v0.3.0/SpeakoFlow_0.3.0_x64-setup.exe)** or **[`SpeakoFlow_0.3.0_x64_en-US.msi`](https://github.com/rajkotpodman/ai-voice-assistant/releases/download/v0.3.0/SpeakoFlow_0.3.0_x64_en-US.msi)** from the **[v0.3.0 GitHub Release](https://github.com/rajkotpodman/ai-voice-assistant/releases/tag/v0.3.0)**.
2. Run the installer and launch **SpeakoFlow**.
3. Open **Models** (or **Assistant → Configure Custom AI**) to add your local or cloud API key (keys are stored strictly locally, never committed).

### Option B: Run Full Stack Locally (Browser `localhost:3000` + Express PC Backend)
```bash
git clone https://github.com/rajkotpodman/ai-voice-assistant.git
cd ai-voice-assistant
npm install
cd desktop-app && npm install && npm run build && cd ..
```
Create a local `.env` (gitignored):
```env
GROQ_API_KEY=your_groq_key_here
```
Start the server:
```bash
npm run dev
```
Open **http://localhost:3000** in Chrome/Edge.

---

## Privacy & Security
- **Zero Hardcoded Secrets:** `.env`, `logs/`, `*.jsonl`, and `logs/custom_ai_providers.json` are strictly gitignored.
- **Hardware Kill Switch:** `Ctrl+Shift+X` in the desktop HUD halts automated PC input immediately.
- **Destructive Command Guard:** Dangerous shell commands (`format`, `diskpart`, `bcdedit`, `shutdown`, `rmdir /s`, etc.) and sensitive system paths are blocked.

---

## License & Attribution
- Licensed under the **MIT License** (`LICENSE`).
- Built on clean MIT/BSD-2 open-source foundations including [SpeakoFlow](https://github.com/AbhishekBarali/SpeakoFlow) (MIT), [Pipecat](https://github.com/pipecat-ai/pipecat) (BSD-2), and [VoxPilot](https://github.com/codeninjavik/voxpilot) (MIT).
