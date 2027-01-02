# AetherOS Architecture

## 1. Repository Layout

- **`desktop-app/src/`** — React 19 + TypeScript + Tailwind CSS Spatial Glass UI (`Command Center`, `Model Hub`, `Autonomous Studio`, `Avatar Stage`, `Phone Bridge`, `Memory & Meetings`, `Settings & Vault`).
- **`desktop-app/src/lib/`** — Pure TypeScript engines shared across frontend, backend, and Node unit tests (`liveTalkEngine`, `hardwareFit`, `ggufRadar`, `agentSafety`, `timeMachineUndo`, `n8nArchitect`, `browserAutomation`, `softwareAdvisor`, `taskPlaybooks`, `openaiGateway`, `customProviders`, `customRegistry`, `webAiGradio`, `scaleSafety`, `ollamaAutoConfig`, `atomicFile`).
- **`desktop-app/crates/pc-robot/`** — Lightweight Rust crate for Windows UIA/input automation, dirty-region screen capture, Unicode UTF-16 pasting, and destructive command guards.
- **`desktop-app/src-tauri/`** — Tauri 2 native Windows shell (`WDA_EXCLUDEFROMCAPTURE` stealth mode, always-on-top transparent floating avatar window, system tray, native shortcuts).
- **`server.ts`** — Unified Node/Express orchestrator (`:3000`) handling LLM routing, multi-provider fallback chains, Hugging Face Store, GGUF Radar, Chrome CDP (`:9222`), Gradio Spaces, n8n, Microsoft PAD/Playwright, Time Machine Undo, and the optional Local OpenAI Gateway (`127.0.0.1:1337`).

## 2. Persistence & Reliability

- **Atomic `.bak` JSON Storage (`atomicFile.ts`):** All runtime stores (`logs/provider_config.json`, `logs/aether_custom_registry.json`, `logs/models_registry.json`, `logs/continuous_tasks.json`) write to `.tmp`, back up the previous valid file to `.bak`, rename atomically, and auto-recover from `.bak` on parse corruption.
- **Scale & Memory Guards (`scaleSafety.ts`):** `buildBudgetedCategoryContext()` caps custom category definitions injected into LLM prompts; `safeStorage` protects browser `localStorage` from `QuotaExceededError`; uploaded media lives on disk under `logs/media/` served via `/api/media/:filename`.

## 3. Automation & Browser Protocols

- **Chrome/Edge CDP (`:9222`):** Probes `/json/version` and `/json/list`, reuses matching domain tabs, executes DOM extraction/actions, and injects the 3-click **Teach Once** selector picker overlay.
- **Gradio Spaces:** Resolves Hugging Face Space URLs, inspects `/gradio_api/info` (or `/info`), invokes `/gradio_api/call/<endpoint>`, and parses SSE `complete` events.
