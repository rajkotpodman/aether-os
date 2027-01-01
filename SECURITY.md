# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in **AetherOS**, please report it responsibly to **Jignesh Kariya** by opening a private security advisory on GitHub rather than a public issue.

## Built-In Security Architecture

- **4-Tier Safety Gate:** Tier 3 destructive commands (`format`, `diskpart`, `bcdedit`, `reg delete`, recursive root/system deletions) are hard-blocked; Tier 2 mutations require explicit user confirmation.
- **GGUF Supply-Chain Malware Radar:** Inspects GGUF v2/v3 headers for unexpected trailing bytes and scans `chat_template` for injection/payloads before loading.
- **Local OpenAI Gateway Protection:** Bound strictly to `127.0.0.1` with Host-header DNS-rebinding rejection (`HTTP 403`).
- **Secret Redaction:** `redactSecrets()` scrubs API keys (`gsk_`, `sk-`, `AIza`, `hf_`, `fc-`, `Bearer`) from logs, LLM context, and saved playbooks.
