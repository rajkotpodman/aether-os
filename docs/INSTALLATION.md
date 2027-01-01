# Windows 10/11 Installation Guide

Complete setup guide for running **SpeakoFlow (`v0.3.0`)** on Windows 10/11 x64 (including 8 GB RAM laptops).

---

## Option 1: Install Pre-Built Release (Easiest)

1. Download the latest **`.exe` (NSIS)** or **`.msi`** installer from **[v0.3.0 GitHub Release](https://github.com/rajkotpodman/ai-voice-assistant/releases/tag/v0.3.0)** ([`SpeakoFlow_0.3.0_x64-setup.exe`](https://github.com/rajkotpodman/ai-voice-assistant/releases/download/v0.3.0/SpeakoFlow_0.3.0_x64-setup.exe) · [`SpeakoFlow_0.3.0_x64_en-US.msi`](https://github.com/rajkotpodman/ai-voice-assistant/releases/download/v0.3.0/SpeakoFlow_0.3.0_x64_en-US.msi)).
2. Run the installer. *(If Windows SmartScreen shows a warning on an unsigned community release, click **More info → Run anyway**.)*
3. Open **SpeakoFlow → Models / Settings** and enter your API keys (e.g., `GROQ_API_KEY`, Gemini, OpenAI, Anthropic, or point to local **Ollama** + **Kokoro-FastAPI**).

<p align="center">
  <img src="../screenshot/Screenshot%20(87).png" alt="SpeakoFlow Home Dashboard" width="48%" />
  <img src="../screenshot/Screenshot%20(97).png" alt="SpeakoFlow Models Hub" width="48%" />
</p>

---

## Option 2: Build & Run from Source

### Prerequisites

| Tool | Recommended Version | Purpose |
| :--- | :--- | :--- |
| **Git** | Latest | Clone repository |
| **Python** | 3.11+ (64-bit) | `ai-brain` & `android-bridge` |
| **Node.js** | 20 LTS+ *(or Bun)* | Local Express server (`server.ts`) & Vite frontend |
| **Rust (MSVC)** | Stable (`rustup`) | Tauri 2 shell & `pc_robot` crate |
| **Visual Studio Build Tools** | 2022 (`Desktop development with C++`) | Compiling Rust/native dependencies |
| **WebView2 Runtime** | Pre-installed on Windows 11 (Evergreen) | Transparent overlay & HUD rendering |
| **VB-Cable** *(optional)* | Latest free driver | Clean audio routing for Android Call Mode |

### Step 1: Clone & Create `.env`

```powershell
git clone https://github.com/rajkotpodman/ai-voice-assistant.git
cd ai-voice-assistant
Copy-Item .env.example .env
notepad .env
```

Fill in your preferred keys (never commit `.env`):
```env
GROQ_API_KEY=gsk_your_key_here
WAKE_WORD_MODEL=milkyway
WAKE_WORD_THRESHOLD=0.55
WHISPER_MODE=auto
WHISPER_VOLUME=0.35
# Optional Web Search providers (configure any one in UI or .env)
TINYFISH_API_KEY=
SERPER_API_KEY=
BRAVE_API_KEY=
TAVILY_API_KEY=
EXA_API_KEY=
SERPAPI_API_KEY=
FIRECRAWL_API_KEY=
```

### Step 2: Python Environment (`ai-brain` & `android-bridge`)

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r ai-brain\requirements.txt

# Optional lightweight Wake Word + Silero VAD (~60-120 MB RAM on CPU)
.\.venv\Scripts\python.exe -m pip install openwakeword silero-vad
```

### Step 3: Run Local Dev Server (Fastest for Browser Testing)

```powershell
npm install
npm run dev
```

Open **`http://localhost:3000`** in Chrome or Edge. Verify avatar assets are ready by checking `/api/avatars/status` (all 4 values return `true`).

### Step 4: Build Standalone Windows Installer (`.exe` / `.msi`)

```powershell
cd desktop-app
npm install
npx tauri build --target x86_64-pc-windows-msvc
```

Installers will be generated inside:
- `desktop-app\src-tauri\target\x86_64-pc-windows-msvc\release\bundle\nsis\*.exe`
- `desktop-app\src-tauri\target\x86_64-pc-windows-msvc\release\bundle\msi\*.msi`

### Step 5: Dual-Service Launch

```powershell
.\start_assistant.ps1
```

---

## Optional Offline Mode (100% Local, Zero Cloud Keys)

When offline (or configured via **Models → Custom API**):

1. **Ollama (LLM):** Install [Ollama](https://ollama.com/) and pull a compact model:
   ```powershell
   ollama pull qwen2.5:3b
   ```
   Set Base URL to `http://localhost:11434/v1` in **Models → Assistant** or **AI Cleanup**.
2. **Kokoro-FastAPI (TTS):** Start locally on `http://localhost:8880` (or run `.\setup_kokoro.ps1`). If Kokoro isn't running, SpeakoFlow automatically falls back to Windows SAPI or browser speech synthesis.
3. **faster-whisper (STT):** Select `faster-whisper` (`tiny`, `base`, `small`, `medium`, `large-v3-turbo`) or point `+ Custom STT Model...` to your local `/audio/transcriptions` server.

---

## Using a Custom Wake Word

- **Default:** **`milkyway`** works immediately across all tabs (`Home`, `Meetings`, `Models`, `Phone Connect`, `Settings`, etc.).
- You can set a custom wake phrase inside **Assistant → Wake Word** while keeping `milkyway` as an active fallback.
- For Python `openwakeword` `.onnx` models, place your `.onnx` file in `models/` (gitignored) and set `WAKE_WORD_MODEL` in `.env`.
