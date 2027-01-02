const TRANSIENT_CACHE_PREFIXES = [
  "aether_chat_cache_",
  "aether_hf_cache_",
  "aether_tmp_",
];

export interface StorageLike {
  length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getDefaultStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Prevents storing huge base64 blobs (>256 KB) in localStorage.
 */
export function isOversizedForLocalStorage(rawValue: string): boolean {
  if (rawValue.length > 262_144) return true;
  if (/data:(image|audio|video)\/[^;]+;base64,[A-Za-z0-9+/=]{32768,}/i.test(rawValue)) {
    return true;
  }
  return false;
}

export function safeStorageGet(
  key: string,
  storage: StorageLike | null = getDefaultStorage(),
): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

export function safeStorageSet(
  key: string,
  value: string,
  storage: StorageLike | null = getDefaultStorage(),
): boolean {
  if (!storage) return false;
  if (isOversizedForLocalStorage(value)) {
    return false;
  }
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    // QuotaExceededError: prune transient cache keys and retry once
    try {
      const toRemove: string[] = [];
      for (let i = 0; i < storage.length; i++) {
        const k = storage.key(i);
        if (k && TRANSIENT_CACHE_PREFIXES.some((p) => k.startsWith(p))) {
          toRemove.push(k);
        }
      }
      for (const k of toRemove) {
        storage.removeItem(k);
      }
      storage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  }
}

export function safeStorageRemove(
  key: string,
  storage: StorageLike | null = getDefaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // ignore
  }
}
