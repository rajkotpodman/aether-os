import fs from "node:fs";
import path from "node:path";
import { isProtectedSystemPath } from "./agentSafety.ts";

export interface UndoEntry {
  id: string;
  timestamp: string;
  action: "write" | "overwrite" | "delete";
  filePath: string;
  snapshotPath: string | null;
  existedBefore: boolean;
  restored: boolean;
}

export function loadUndoHistory(manifestPath: string): UndoEntry[] {
  try {
    if (!fs.existsSync(manifestPath)) return [];
    const parsed = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    return Array.isArray(parsed) ? (parsed as UndoEntry[]) : [];
  } catch {
    return [];
  }
}

function saveUndoHistory(manifestPath: string, entries: UndoEntry[]): void {
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  fs.writeFileSync(manifestPath, JSON.stringify(entries.slice(0, 100), null, 2), "utf8");
}

/**
 * Saves a pre-overwrite snapshot into `.aether-undo/` and records an entry
 * in `logs/undo_history.json`. Rejects protected system paths.
 */
export function snapshotBeforeWrite(
  filePath: string,
  undoDir: string,
  manifestPath: string,
): UndoEntry {
  const resolved = path.resolve(filePath);
  if (isProtectedSystemPath(resolved)) {
    throw new Error(`Protected system path cannot be modified: ${resolved}`);
  }
  const existedBefore = fs.existsSync(resolved);
  const id = `undo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  let snapshotPath: string | null = null;

  if (existedBefore) {
    fs.mkdirSync(undoDir, { recursive: true });
    const base = path.basename(resolved).replace(/[^a-zA-Z0-9._-]/g, "_");
    snapshotPath = path.join(undoDir, `${id}-${base}`);
    fs.copyFileSync(resolved, snapshotPath);
  }

  const entry: UndoEntry = {
    id,
    timestamp: new Date().toISOString(),
    action: existedBefore ? "overwrite" : "write",
    filePath: resolved,
    snapshotPath,
    existedBefore,
    restored: false,
  };

  const history = loadUndoHistory(manifestPath);
  saveUndoHistory(manifestPath, [entry, ...history]);
  return entry;
}

/**
 * Restores the exact original file content (or deletes a newly created file)
 * for the specified undo entry (or the most recent unrestored entry).
 */
export function undoSnapshot(
  manifestPath: string,
  id?: string,
): { ok: boolean; restoredEntry?: UndoEntry; error?: string } {
  const history = loadUndoHistory(manifestPath);
  const target = id
    ? history.find((e) => e.id === id && !e.restored)
    : history.find((e) => !e.restored);

  if (!target) {
    return { ok: false, error: "No unrestored undo entry found." };
  }
  if (isProtectedSystemPath(target.filePath)) {
    return { ok: false, error: `Protected system path: ${target.filePath}` };
  }

  if (target.existedBefore && target.snapshotPath && fs.existsSync(target.snapshotPath)) {
    fs.mkdirSync(path.dirname(target.filePath), { recursive: true });
    fs.copyFileSync(target.snapshotPath, target.filePath);
  } else if (!target.existedBefore && fs.existsSync(target.filePath)) {
    fs.unlinkSync(target.filePath);
  }

  target.restored = true;
  saveUndoHistory(manifestPath, history);
  return { ok: true, restoredEntry: target };
}
