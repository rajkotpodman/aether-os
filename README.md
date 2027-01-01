<div align="center">

# AetherOS

**The Open-Source, Local-First Autonomous Windows AI Desktop OS**  
Built by **Jignesh Kariya**

[![Version](https://img.shields.io/badge/version-v1.0.0-0ea5e9?style=for-the-badge)](CHANGELOG.md)
[![Windows](https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-0078d4?style=for-the-badge&logo=windows)](docs/INSTALLATION.md)
[![Tauri 2 + Rust](https://img.shields.io/badge/Tauri%202-Rust%20%2B%20React-f97316?style=for-the-badge&logo=rust)](docs/ARCHITECTURE.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-10b981?style=for-the-badge)](LICENSE)
[![CI](https://img.shields.io/badge/CI-GitHub%20Actions-22d3ee?style=for-the-badge&logo=githubactions)](.github/workflows/ci.yml)

*Voice-first desktop command center with an always-on floating avatar, screen-share stealth mode, universal Hugging Face model store, GGUF malware radar, zero-limit local n8n architect, Chrome/Edge CDP control, and a 4-tier safety gate.*

[Quick Start](#quick-start) • [Architecture](docs/ARCHITECTURE.md) • [Installation](docs/INSTALLATION.md) • [Model Security](docs/MODEL_SECURITY.md) • [Demo Script](docs/DEMO_SCRIPT.md)

</div>

---

## Feature Showcase

| Pillar | Capabilities |
|---|---|
| **1. Spatial Glass Command Center & Avatar** | Obsidian Dark (default) & Crisp Light themes, 7-workspace collapsible rail, `Ctrl+K` Command Palette, persistent Telemetry Strip, independent always-on Floating Avatar (`HologramOrb` + chroma-key video loops + custom uploads), and Win32 Screen-Share Stealth Mode (`WDA_EXCLUDEFROMCAPTURE`). |
| **2. Live Talk 2.0 & Multilingual Lock** | Tri-mode engine (`Over & Out` continuous editable buffer, `Long Pause` Smart VAD `1.5s–10s`, `Push to Talk`), Anti-Hallucination & Silence Gate, Instant Barge-In (`stop` / `ruko` / `bas` / `રોકો`), and persistent **English · Hindi · Gujarati** Language Lock with paired TTS voices. |
| **3. Universal HF Hub & GGUF Malware Radar** | Live Hugging Face Store with pipeline tags, Hardware Simulator (`8 GB CPU` to `128 GB+ Workstation`), non-blocking Fit Badges, >100 MB Resumable `206` Downloader (`curl.exe` fallback), Import Local Model File, GGUF v2/v3 trailing-byte & `chat_template` malware radar, and 4-backend routing. |
| **4. Autonomous Windows PC Engine** | L0 deterministic tools (`manage_ollama`, `clone_and_run_repo` + OSV check, `install_software` via WinGet, `run_powershell` with secret redaction), Hybrid L0–L4 GUI loop, UIPI/UAC Elevation Guard, Least-Privilege Personas, 4-Tier Safety Gate, Time Machine Recycle-Bin Undo, and MCP Server Hub. |
| **5. Zero-Limit Local n8n Master Architect** | Goal-to-Blueprint Advisor, unlimited multi-stage workflow compiler, deterministic validator, secret-to-`$env` sanitizer, zero-overlap `[x, y]` topological layout, failed execution self-healer, and direct local CLI bridge (`n8n import:workflow`). |
| **6. Browser CDP & Microsoft Automation** | Chrome & Edge Remote Debugging (`CDP :9222`) with persistent AetherOS profiles, Extensions & UI.Vision RPA macro runner, Microsoft Power Automate Desktop (PAD) Robin Script generator & URI runner, Playwright CDP runner, and Windows Task Scheduler. |
| **7. Smart Software Advisor & Playbooks** | Dual-scored Software Advisor (`Task Fit` + `AetherOS Control Rating` `A+`/`A`/`B`), adware-free official downloader, Continuous Task Memory, and Post-Task **Ask-to-Save** standalone `.playbook.json` + `.md` files. |
| **8. Local OpenAI Gateway & Phone Bridge** | DNS-rebinding-protected OpenAI API Gateway (`127.0.0.1:1337/v1`) and Android Phone Bridge (Bluetooth HFP, ADB, Termux WebSocket, `calls.jsonl` searchable history). |

---

## Quick Start

### Option A: Windows Installer (Recommended)
1. Download `AetherOS_1.0.0_x64-setup.exe` or `.msi` from [GitHub Releases](../../releases) (built automatically by [release-windows.yml](.github/workflows/release-windows.yml)).
2. Run the installer and launch **AetherOS**.

### Option B: Run from Source
```bash
git clone <your-repo-url>
cd aether-os
cp .env.example .env
npm install
npm run build --workspace=aether-os
npx tsx server.ts
```

For full build prerequisites (Rust, Tauri 2, Node.js 22+, MSVC Build Tools), see [docs/INSTALLATION.md](docs/INSTALLATION.md).

---

## Governance & Security

- **Privacy & Local-First:** API keys are stored in the OS Keychain; command outputs and saved playbooks are scrubbed via `redactSecrets()`.
- **Security Policy:** See [SECURITY.md](SECURITY.md) and [docs/MODEL_SECURITY.md](docs/MODEL_SECURITY.md).
- **Contributing:** See [CONTRIBUTING.md](CONTRIBUTING.md) and [CHANGELOG.md](CHANGELOG.md).
- **License:** MIT — Copyright © 2027 Jignesh Kariya ([LICENSE](LICENSE)).
