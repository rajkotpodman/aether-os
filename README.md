<div align="center">

# AetherOS

### Local-First Autonomous Windows AI Desktop OS — Built for Real 8 GB RAM PCs

[![GitHub Release](https://img.shields.io/github/v/release/rajkotpodman/aether-os?style=for-the-badge&color=0ea5e9)](https://github.com/rajkotpodman/aether-os/releases)
[![CI Status](https://img.shields.io/github/actions/workflow/status/rajkotpodman/aether-os/ci.yml?branch=master&style=for-the-badge&label=CI)](https://github.com/rajkotpodman/aether-os/actions)
[![License: MIT](https://img.shields.io/badge/License-MIT-emerald?style=for-the-badge)](./LICENSE)
[![Tests: 58/58 Passing](https://img.shields.io/badge/Tests-58%2F58%20Passing-22c55e?style=for-the-badge)](#quick-start)
[![Platform: Windows 10/11](https://img.shields.io/badge/Platform-Windows%2010%2F11-6366f1?style=for-the-badge)](https://github.com/rajkotpodman/aether-os/releases)
[![GitHub Stars](https://img.shields.io/github/stars/rajkotpodman/aether-os?style=for-the-badge&color=f59e0b)](https://github.com/rajkotpodman/aether-os/stargazers)
[![PRs Welcome](https://img.shields.io/badge/PRs-Welcome-ec4899?style=for-the-badge)](./CONTRIBUTING.md)

<br />

<img src="docs/screenshots/01-command-center-light.png" alt="AetherOS Spatial Glass Command Center (Crisp Light)" width="92%" />

</div>

---

## Screenshot Showcase

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/02-command-center-dark.png" alt="Command Center Obsidian Dark" />
      <br /><sub><b>Command Center (Obsidian Dark)</b> — Live Talk 2.0, Wake Word & Multilingual Lock</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/03-model-hub-custom-apis.png" alt="Model Hub Custom APIs" />
      <br /><sub><b>Zero-Fixed-Limits Model Hub</b> — 1-Click Presets, Async Polling & Custom Categories</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/04-web-ai-gradio.png" alt="No-API Web-AI and Gradio" />
      <br /><sub><b>No-API Web-AI & Gradio</b> — Chrome CDP (:9222), Teach Once & Zero-Key Spaces</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/05-autonomous-studio.png" alt="Autonomous Studio" />
      <br /><sub><b>Autonomous Studio</b> — 4-Tier Safety, Local n8n Architect, PAD & Playbooks</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/06-avatar-stage.png" alt="Avatar Stage" />
      <br /><sub><b>Avatar Stage</b> — Real-Time Green-Screen Chroma-Key & Stealth Mode</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/01-command-center-light.png" alt="Command Center Crisp Light" />
      <br /><sub><b>Spatial Glass UI (Crisp Light)</b> — Global <code>Ctrl+K</code> Palette & Hardware Telemetry</sub>
    </td>
  </tr>
</table>

---

## Why AetherOS?

| Capability | Typical AI Desktop Wrappers | **AetherOS** |
| :--- | :--- | :--- |
| **8 GB RAM Footprint** | Heavy Electron + forced local models | **Rust/Tauri 2 + lightweight Node router + non-blocking 8–128 GB+ Fit Engine** |
| **Custom Online APIs** | 3–4 hardcoded providers | **Unlimited providers, unlimited custom categories & `custom_async_rest` polling** |
| **No-API Web-AI & Gradio** | Not supported | **Chrome CDP (`:9222`) Connectors + 3-Click "Teach Once" + Zero-Key Gradio Spaces** |
| **Safety & Undo** | Blind shell execution | **4-Tier Safety Gate, UIPI Elevation Guard & Time Machine Disk Snapshot Undo** |
| **GGUF Supply-Chain Security** | Blind model loading | **GGUF Malware Radar (trailing-byte & Jinja SSTI `chat_template` quarantine)** |
| **Local OpenAI Gateway** | None | **Toggleable `127.0.0.1:1337/v1` gateway with strict DNS-rebinding protection** |
| **Voice & Multilingual** | Premature VAD cutoffs, English-only | **Live Talk 2.0 (`Over and Out` buffer), Wake Word & Auto/EN/HI/GU + Custom Languages** |
| **Ownership** | Closed SaaS / telemetry | **100% Open Source (MIT), Local-First & Gitignored Vault** |

---

## Core Capabilities

- **Live Talk 2.0 & Multilingual Voice:** Tri-mode engine (**Over and Out** continuous buffer, **Long Pause Smart VAD**, **Push to Talk**), anti-hallucination silence gate, instant barge-in stop words, Wake Word (`jignesh` + custom aliases via Web Speech or Groq Whisper VAD), persistent **Auto / English / Hindi / Gujarati + Unlimited Custom Languages** lock synced with the top Telemetry Strip, and smart Indic/Custom TTS auto-fallback.
- **Zero-Fixed-Limits Model Hub:** Live 52-tag **Hugging Face Store** with >100 MB resumable `206` downloader, **GGUF Malware Radar**, **Hardware Fit Engine** (`8 GB` to `128 GB+`), **Zero-Click Ollama Auto-Discovery** (optional), **Universal Custom Online APIs** (`OpenAI`, `Gemini`, `Anthropic`, `Groq`, `OpenRouter`, `fal.ai`, `Replicate`, `custom_async_rest`), and **Priority Auto-Fallback Chains** (`#1 -> #2 -> #3`).
- **No-API Web-AI & Gradio Spaces:** Automate ChatGPT, Claude, Gemini Web, Perplexity, NotebookLM, Suno, or Kling via **Chrome CDP (`:9222`)**, record any new site in 3 clicks with **Teach Once**, and connect zero-key **Hugging Face Gradio Spaces** (`/gradio_api/info` + SSE).
- **Autonomous Windows Control (`pc-robot`):** Deterministic L0–L4 ladder (PowerShell, Ollama, Git + OSV check, WinGet, Windows UIA, Browser DOM, Unicode clipboard, on-demand Vision), **4-Tier Safety Gate**, **UIPI Elevation Guard**, **Time Machine Disk Undo**, and **Emergency Kill-Switch (`Ctrl+Shift+X`)**.
- **Automation Hub:** **Local n8n Master Architect** (goal advisor, multi-stage workflow compiler, auto-layout, secret guard, failed execution auto-debugger), **Microsoft Power Automate Desktop (Robin)** + **Playwright CDP Hub**, **Smart Software Advisor** (`A+`/`A`/`B` Control Ratings), and **Saved Task Playbooks**.
- **Avatar Stage, Phone Bridge & OpenAI Gateway:** Real-time `<canvas>` green-screen **Chroma-Key** avatar + browser **Floating Mini-Avatar** + Windows `WDA_EXCLUDEFROMCAPTURE` **Stealth Mode**, **Phone Bridge** (Bluetooth HFP / ADB / Termux WebSocket), **Local OpenAI Gateway (`127.0.0.1:1337/v1`)**, and secret-stripped `.aetherpack.json` config packs.

---

## System Architecture

```mermaid
flowchart LR
  UI["React + Vite / Tauri 2 Spatial Glass UI"] <-->|REST / SSE / IPC| SRV["server.ts Orchestrator (:3000)"]
  SRV <-->|Chat / Vision / STT| CLOUD["Groq · Gemini · OpenAI · HF · Custom REST"]
  SRV <-->|Optional Auto-Sync| OLLAMA["Local Ollama (:11434)"]
  SRV <-->|CDP :9222| CDP["Chrome / Edge Web-AI & Teach Once"]
  SRV <-->|/gradio_api| GRADIO["Hugging Face Gradio Spaces"]
  SRV <-->|4-Tier Safety + Undo| PC["pc-robot Rust Engine & Windows UIA"]
  SRV <-->|REST API| N8N["Local n8n / Microsoft PAD / Playwright"]
  SRV <-->|Atomic .bak JSON| DISK["logs/ Gitignored Vault & Media"]
  EXT["External SDKs / Tools"] <-->|Host-Guarded :1337| GW["Local OpenAI Gateway"] <--> SRV
```

---

## Quick Start

### Option A: Windows Installer / Portable Bundle (Recommended)
1. Download the latest **`AetherOS` `.exe` / `.msi` installer** or **`AetherOS-v1.0.0-Windows-Portable.zip`** from **[GitHub Releases](https://github.com/rajkotpodman/aether-os/releases)**.
2. Launch **AetherOS** and add your free API keys (e.g., Groq, Gemini, Hugging Face) in **Settings & Vault**.

### Option B: Run from Source (60 Seconds)
```bash
git clone https://github.com/rajkotpodman/aether-os.git
cd aether-os
npm install
npx tsx server.ts
```
Open **`http://localhost:3000`** in Chrome or Edge.

Run all verification suites:
```bash
npm run build --workspace=aether-os
node --test desktop-app/src/lib/*.test.ts
cd desktop-app/crates/pc-robot && cargo test
```

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl + K` | Open Global Command Palette |
| `Ctrl + Shift + X` | Emergency Kill-Switch (halts autonomous actions & TTS) |
| `Enter` | Dispatch prompt in Command Center |

---

## Security & Privacy Guarantees

- **Zero Secrets in Git:** `.env`, `logs/`, `*.db`, and `*.jsonl` are strictly gitignored; all runtime logs pass through `redactSecrets()`.
- **Safe `.aetherpack.json` Exports:** Strips all API keys/tokens automatically (`secretsStripped: true`) and merges imports without overwriting local keys.
- **Hardened Boundaries:** `/api/media/:filename` blocks path traversal, `:1337` blocks DNS-rebinding (`403` on non-localhost `Host`), GGUF Radar quarantines tampered weights/templates, and Tier 3 destructive commands are hard-blocked.

---

## Roadmap (`v1.1`)
- Built-in voice-cloning profile manager & Piper/Kokoro multi-speaker packs
- Cross-device encrypted `.aetherpack` sync
- Visual n8n live node execution stream inside Autonomous Studio

---

## License & Author

Released under the **[MIT License](./LICENSE)**.  
Created by **Jignesh Kariya** ([@rajkotpodman](https://github.com/rajkotpodman)).
