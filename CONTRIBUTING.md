# Contributing to SpeakoFlow

Thank you for contributing to **SpeakoFlow**!

## Development Setup
1. Clone the repository:
   ```bash
   git clone https://github.com/rajkotpodman/ai-voice-assistant.git
   cd ai-voice-assistant
   ```
2. Install dependencies:
   ```bash
   npm install
   cd desktop-app && npm install && cd ..
   ```
3. Build & run locally:
   ```bash
   cd desktop-app && npm run build && cd ..
   npm run dev
   ```

## Guidelines
- **Never commit secrets:** Keep `.env`, API keys, `logs/`, `*.jsonl`, and `models/` out of Git.
- **Verify TypeScript builds:** Run `cd desktop-app && npm run build` (`tsc && vite build`) before opening a PR.
- **Keep tool safety intact:** Do not bypass `BLOCKED_CMD_PATTERNS` or `BLOCKED_PATH_SEGMENTS` in `server.ts`.
