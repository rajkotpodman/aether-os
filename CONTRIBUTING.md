# Contributing to AetherOS

Thank you for helping improve **AetherOS**!

## Development Workflow

1. Fork the repository and create a feature branch.
2. Install dependencies: `npm install`.
3. Run all unit tests:
   ```bash
   node --test desktop-app/src/lib/*.test.ts
   ```
4. Build the frontend:
   ```bash
   npm run build --workspace=aether-os
   ```
5. Check the Rust `pc-robot` crate:
   ```bash
   cd desktop-app/crates/pc-robot && cargo check && cargo test
   ```
6. Ensure no secrets, `.env` files, or `logs/` artifacts are staged before opening a pull request.
