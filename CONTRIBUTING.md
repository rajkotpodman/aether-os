# Contributing to AetherOS

Thank you for contributing to **AetherOS**!

## Local Setup

```bash
git clone https://github.com/rajkotpodman/aether-os.git
cd aether-os
npm install
npx tsx server.ts
```

## Verification Checklist

Before opening a pull request, ensure all checks pass locally:

```bash
# 1. Frontend TypeScript & Vite build
npm run build --workspace=aether-os

# 2. All Node unit tests
node --test desktop-app/src/lib/*.test.ts

# 3. Rust pc-robot crate checks
cd desktop-app/crates/pc-robot && cargo check && cargo test
```

## Guidelines

- Never commit `.env`, `logs/`, API keys, or temporary test media.
- Keep functions small, well-typed, and covered by unit tests in `desktop-app/src/lib/`.
- Preserve 8 GB RAM compatibility (avoid mandatory heavy local model downloads).
