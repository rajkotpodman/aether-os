import fs from "node:fs";
import path from "node:path";

/**
 * Crash-safe atomic JSON write:
 * 1) Writes to `<filePath>.tmp`
 * 2) Backs up existing `<filePath>` to `<filePath>.bak`
 * 3) Atomically renames `<filePath>.tmp` -> `<filePath>`
 */
export function atomicWriteJsonWithBackup(filePath: string, data: unknown): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.tmp.${process.pid}`;
  const bakPath = `${filePath}.bak`;
  const serialized = JSON.stringify(data, null, 2);

  fs.writeFileSync(tmpPath, serialized, "utf8");
  if (fs.existsSync(filePath)) {
    try {
      fs.copyFileSync(filePath, bakPath);
    } catch {
      // ignore backup copy failure
    }
  }
  fs.renameSync(tmpPath, filePath);
}

/**
 * Reads JSON from `filePath`, automatically falling back to `filePath.bak`
 * if the primary file is missing or corrupted.
 */
export function readJsonWithBackupRecovery<T>(filePath: string, fallback: T): T {
  const tryRead = (p: string): T | null => {
    try {
      if (!fs.existsSync(p)) return null;
      const raw = fs.readFileSync(p, "utf8");
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  };

  const primary = tryRead(filePath);
  if (primary !== null) return primary;

  const backup = tryRead(`${filePath}.bak`);
  if (backup !== null) {
    try {
      atomicWriteJsonWithBackup(filePath, backup);
    } catch {
      // ignore self-heal write failure
    }
    return backup;
  }

  return fallback;
}
