async function bootstrap() {
  // Only load the browser preview mock backend when running outside real Tauri.
  // In the compiled Tauri 2 desktop app, window.__TAURI_INTERNALS__ is native
  // and non-writable, so loading mockBackend would throw before React mounts.
  if (typeof window !== "undefined" && !("__TAURI_INTERNALS__" in window)) {
    await import("./preview/mockBackend");
  }
  await import("./appEntry");
}

bootstrap().catch((err) => {
  const root = document.getElementById("root");
  if (root) {
    root.innerHTML = `<div style="padding:24px;font-family:system-ui,sans-serif;color:#111;background:#fff;height:100vh"><h2 style="margin:0 0 8px">SpeakoFlow failed to start</h2><pre style="white-space:pre-wrap;font-size:13px;color:#b91c1c">${String(
      err instanceof Error ? err.stack || err.message : err,
    )}</pre></div>`;
  }
});
