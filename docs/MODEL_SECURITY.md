# Model Security & GGUF Supply-Chain Malware Radar

AetherOS includes a built-in **GGUF Supply-Chain Malware Radar** (`desktop-app/src/lib/ggufRadar.ts`) and **Adware-Free Official Software Resolver** (`desktop-app/src/lib/softwareAdvisor.ts`).

## 1. GGUF Binary & Template Verification

Before activating any downloaded or locally imported `.gguf` file:
1. **Binary Header & Tensor Table Audit:** Parses GGUF v2/v3 magic, metadata KV pairs, and tensor descriptors to compute the exact expected end offset of the final tensor. Any `.gguf` containing unexpected trailing bytes is flagged and **quarantined**.
2. **Chat Template Payload Scan:** Inspects `tokenizer.chat_template`, `tokenizer_config.json`, and `chat_template.jinja` for hidden `[SYSTEM DIRECTIVE]` blocks, PowerShell/`Invoke-Expression`/`DeflateStream`/`curl`/`wget` payloads, and invisible Unicode bidi/zero-width characters.
3. **Safe Default Override:** Suspicious templates can be overridden in one click with `SAFE_DEFAULT_CHAT_TEMPLATE`.

## 2. OSV Pre-Install Advisory Check

Before installing npm/PyPI packages via `clone_and_run_repo` or launching MCP servers, AetherOS queries `https://api.osv.dev/v1/querybatch` (non-blocking if offline) to surface known vulnerabilities.
