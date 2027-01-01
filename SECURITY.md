# Security Policy

## Reporting a Vulnerability
If you discover a security vulnerability in **SpeakoFlow**, please open a private security advisory on GitHub or contact the repository maintainer directly rather than posting exploit details publicly.

## Built-In Safety Controls
- **Local-Only Credentials:** API keys and custom provider configs are stored only in local `.env`, OS keychain, or gitignored `logs/custom_ai_providers.json` and `logs/voice_prefs.json`.
- **Masked API Responses:** `/api/custom-ai/config` and `/api/config/status` never return raw API keys to the frontend.
- **Command & Path Guardrails:** `server.ts` blocks destructive PowerShell patterns (`format`, `diskpart`, `bcdedit`, `shutdown`, `rmdir /s`, etc.) and protected system/secret paths (`\windows\`, `\system32`, `.env`, `credentials.json`).
- **Hardware Kill Switch:** `Ctrl+Shift+X` immediately halts automated desktop input in the Tauri HUD.
