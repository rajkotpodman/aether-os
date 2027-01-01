/**
 * Runtime detection that reliably distinguishes the real Tauri 2 desktop webview
 * from the browser preview (where `@tauri-apps/api/mocks` also populates
 * `window.__TAURI_INTERNALS__`).
 */
export function isPreviewMode(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean(
    (window as unknown as Record<string, unknown>).__SPEAKOFLOW_PREVIEW__,
  );
}

export function isRealTauri(): boolean {
  if (typeof window === "undefined") return false;
  if (isPreviewMode()) return false;
  return "__TAURI_INTERNALS__" in window;
}

// In the compiled Tauri desktop app, relative `/api/...` calls would otherwise
// hit `tauri://localhost/api/...`. Route them to the local Express backend.
if (
  typeof window !== "undefined" &&
  isRealTauri() &&
  !(window as unknown as Record<string, unknown>).__SPEAKOFLOW_FETCH_PATCHED__
) {
  (window as unknown as Record<string, unknown>).__SPEAKOFLOW_FETCH_PATCHED__ = true;
  const origFetch = window.fetch.bind(window);
  const localApiBase = "http://127.0.0.1:3000";
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    if (typeof input === "string" && input.startsWith("/api/")) {
      return origFetch(`${localApiBase}${input}`, init);
    }
    return origFetch(input, init);
  };
}
