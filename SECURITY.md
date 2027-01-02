# Security Policy

## Built-In Security Architecture

- **4-Tier Safety Gate (`agentSafety.ts`):**
  - **Tier 0 (Read-Only):** Allowed automatically (directory listings, hardware telemetry, status checks).
  - **Tier 1 (Reversible Local):** Allowed with audit logging.
  - **Tier 2 (Mutating / External):** Requires explicit user approval (software installs, git clones, file writes, workflow deploys).
  - **Tier 3 (Destructive):** Hard-blocked (`format`, `diskpart`, `reg delete`, recursive system/wildcard `del /f /q *`, protected paths).
- **Secret Protection:** `.env`, `logs/`, `*.db`, and `*.jsonl` are gitignored; `redactSecrets()` scrubs `gsk_`, `hf_`, `AIza`, `sk-`, `fc-`, and Bearer tokens from logs; `.aetherpack.json` exports strip all credentials (`secretsStripped: true`).
- **Path Traversal Guard:** `/api/media/:filename` strictly resolves basenames within `logs/media/` and rejects `..` / `%2F` / `%5C` traversal attempts.
- **DNS-Rebinding Guard (`127.0.0.1:1337`):** The Local OpenAI Gateway rejects any non-localhost `Host` header with `HTTP 403 Forbidden`.
- **GGUF Malware Radar (`ggufRadar.ts`):** Inspects GGUF headers, trailing bytes, and `tokenizer.chat_template` for Jinja SSTI / command-execution payloads before activation.

## Reporting a Vulnerability

Please report security issues privately by opening a GitHub Security Advisory on `https://github.com/rajkotpodman/aether-os/security/advisories/new` rather than posting exploit details in public issues.
