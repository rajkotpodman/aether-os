# Android Bridge & Phone Connect Guide

SpeakoFlow (`v0.3.0`) includes a built-in **Phone Connect** dashboard in the sidebar (`Screenshot (93).png` & `Screenshot (94).png`) wired directly to `server.ts` and `android-bridge/` so you can manage your PC WebSocket bridge, Bluetooth/USB/ADB devices, `scrcpy` screen mirroring, and AI Call Auto-Answer without running scripts manually.

<p align="center">
  <img src="../screenshot/Screenshot%20(93).png" alt="Phone Connect Bridge and Device Detection" width="48%" />
  <img src="../screenshot/Screenshot%20(94).png" alt="AI Call Auto-Answer and Transcripts" width="48%" />
</p>

---

## Connection Priority & Auto-Detection (`phone_link.py`)

| Priority | Transport | Requirements | How It Works |
| :---: | :--- | :--- | :--- |
| **1 (Default)** | **Bluetooth HFP** | Windows Bluetooth + paired Android phone | Monitors Windows *Hands-Free AG Audio* endpoints. Automatically selects your phone when paired and restores normal PC audio on disconnect. |
| **2 (Fallback)** | **USB / Cable / ADB** | USB data cable + optional ADB | Detects USB Android devices via `adb devices` or USB/VB-Cable audio endpoints. |
| **3 (LAN / Termux)** | **WebSocket Bridge** | Same Wi-Fi / USB tether (`ws://192.168.x.x:<port>`) | `pc_ws_bridge.py` streams PC screen/audio and forwards phone voice commands without internet. |
| **Optional** | **`scrcpy` Mirror** | `scrcpy` installed (`useScrcpy: false` default) | Toggle directly from **Phone Connect → Open Phone Screen / Disconnect**. |

---

## Using the Phone Connect UI (`http://localhost:3000` / Desktop App)

### 1. Live Connection & Bridge Status
- Auto-refreshes every **3–5 seconds** via `GET /api/phone/status`.
- Start, Stop, or Restart `android-bridge/pc_ws_bridge.py` with one click (`POST /api/phone/bridge`).
- View live **Bluetooth HFP**, **USB / VB-Cable**, and **`adb devices`** detection with **Refresh Devices**.

### 2. Phone Link & Audio Preferences
- Toggle **`autoConnectPhone`** (`On` / `Off`).
- Choose **`preferredPhoneMode`**: `bluetooth` | `cable` | `ask`.
- Select input/output audio devices (Bluetooth HFP, VB-Cable `CABLE Input` / `CABLE Output`, PC Mic/Speakers) and click **Save Preferences** (persisted to `logs/voice_prefs.json`).

### 3. AI Call Auto-Answer & Greeting (`call_handler.py`)
- Toggle **AI Call Auto-Answer** (`On` / `Off`).
- Adjust **`autoAnswerDelaySec`** (`0` to `15` seconds, default `2s`).
- Edit your **Custom Auto-Answer Greeting** (e.g., *"Hello, this is Jignesh's AI assistant. How can I help you?"*) and click **Test Greeting (TTS)**.
- Optionally pick a call-specific Hindi/Gujarati/English voice and toggle whether the AI can inspect PC screen/files during calls.
- Click **Test Incoming Call Simulation** (`POST /api/phone/test-call`) to verify greeting + logging without waiting for a real call.

### 4. Termux / Root Hook & Call Transcripts (`logs/calls.jsonl`)
- Copy your **PC LAN WebSocket URL** (`ws://192.168.x.x:<port>`) and the **Termux Install Command** (`install_termux_bridge.sh` / `termux_root_call_hook.py`) directly from the UI.
- Inspect recent calls, durations, summaries, and expandable full transcripts in **Call Transcripts & Summaries** (`GET /api/phone/calls`), or export/clear logs.

---

## Echo-Prevention Tips

- Use **VB-Cable** or headphones on the PC so TTS output does not loop back into the microphone and trigger false barge-in.
- Keep Windows Bluetooth Hands-Free volume around `70–85%` to avoid clipping on caller audio.
- If using `scrcpy`, pass `--no-audio` when Bluetooth HFP is already carrying call audio to avoid duplicate audio paths.
