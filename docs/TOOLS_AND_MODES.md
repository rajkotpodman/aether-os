# Tools, Providers & Runtime Modes

SpeakoFlow (`v0.3.0`) keeps RAM usage low on 8 GB Windows laptops by avoiding heavy permanent child processes and attaching only the tools, prompts, and providers needed for the current task.

---

## 1. Runtime Modes (`MODE_PROMPTS`)

Defined inside `ai-brain/ai_brain/server.py` as a lightweight dictionary. `select_mode_prompt()` picks **strictly one** prompt per turn:

| Mode | Activated When | Behavior |
| :--- | :--- | :--- |
| **`call`** *(Highest priority)* | An Android call is active (`call_mode == True`) | Answers on behalf of the user in 1–2 short, polite spoken sentences. Zero markdown, bullet points, or emojis. |
| **`pc_control`** | Request targets Windows apps, Chrome, BlueStacks, desktop automation, shortcuts, or editing software | Inspects **UIA text or Browser DOM first**, uses the L0–L4 Action Ladder, and verifies completion before finishing. |
| **`chat`** *(Default fallback)* | Normal conversation and Q&A | Concise, direct replies locked to `preferredLanguage` (English, Hindi, or Gujarati). |

---

## 2. Windows 10/11 PC & App Control (`server.ts` + `pc_robot`)

- **5-Level Action Ladder (`pc_robot`):**
  - **L0:** Direct OS / PowerShell / Start Menu launcher (`Get-StartApps` fuzzy matching for apps like Chrome, BlueStacks, Notepad, etc.) with destructive command guardrails (`format`, `rmdir /s`, `del /s /q` blocked).
  - **L1:** Windows UI Automation (UIA) semantic click by element name and window title.
  - **L2:** Keyboard shortcuts (`Ctrl`, `Alt`, `Shift`, `Win`, `Enter`, `Tab`, `Esc`).
  - **L3:** Unicode clipboard paste (cleanly supports English, Hindi, and Gujarati text).
  - **L4:** Raw `SendInput` coordinate fallback only when UIA cannot see a custom/canvas element.
- **Safety:** Global hardware Kill Switch (`Ctrl+Shift+X`) halts all AI mouse/keyboard/command execution immediately. Every action is logged to `logs/actions.jsonl` for **Replay & Audit**.

---

## 3. Local Filesystem Tool (`ai-brain/ai_brain/tools_fs.py` & `server.ts`)

Zero-background-load file helpers (`pathlib`, `os.scandir`) with fuzzy matching and cached session paths so referring to a listed file in `Downloads`, `Desktop`, or `Documents` resolves cleanly even with voice-to-text typos.

| Function | Description | Built-In Safety Limits |
| :--- | :--- | :--- |
| `fs_search(query, folder=None, max_results=10)` | Fast file search by name, substring, extension (`.pdf`), or glob (`*.md`). | Depth cap `6`, max `5,000` scanned entries, skips `node_modules` / `.git` / `__pycache__`. |
| `fs_read_text(path, max_chars=4000)` | Reads small text, code, log, or Markdown files safely. | Max file size `2 MB`, binary detection, output capped. |
| `fs_move(src, dst, overwrite=False)` | Moves or renames a regular file within allowed roots. | Requires explicit confirmation before overwriting. |

Blocked system directories: `C:\Windows`, `C:\Program Files`, `C:\Program Files (x86)`, `C:\ProgramData`, `/etc`, `/proc`, `/sys`, `/usr`, `/bin`, `/sbin`.

---

## 4. Multi-Provider Web Search (`Assistant → Screen Vision & Search`)

Instead of relying on a single web search backend, SpeakoFlow `v0.3.0` lets you enable and configure any of the following providers directly in the **Assistant** tab:

- **TinyFish**
- **Serper**
- **Brave Search**
- **Tavily**
- **Exa**
- **SerpAPI**
- **Firecrawl** (`ai-brain/ai_brain/tools_web.py` with SSRF/private-IP blocking)

<p align="center">
  <img src="../screenshot/Screenshot%20(90).png" alt="Screen Vision and Multi-Provider Web Search" width="85%" />
</p>

---

## 5. On-Demand Live Screenshot Vision (`capture_screen`)

Normal text and voice chats **never** attach screenshots unless requested or needed for visual UI tasks. When UIA text or Browser DOM cannot inspect a canvas/editor:
1. Captures a resized JPEG frame (max **`960×540`**) with dirty-region diffing.
2. Attaches the frame for that turn only and falls back cleanly to text/UIA if the active model does not support vision.

---

## 6. Universal 4-Stage Custom AI Configuration (`Models` Hub)

Inside **Models** (`Screenshot (97).png` & `Screenshot (98).png`), every stage supports **built-in presets + `+ Custom Model / Custom API`** (`Base URL`, optional `API Key`, `Model ID`, `Refresh Models`):
1. **Speech to Text (STT)**
2. **AI Cleanup**
3. **Assistant**
4. **Voice (TTS)**
