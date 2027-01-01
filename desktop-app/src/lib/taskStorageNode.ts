import fs from "node:fs";
import path from "node:path";
import type { ContinuousTaskState } from "./taskMemory.ts";
import {
  renderPlaybookMarkdown,
  sanitizePlaybook,
  slugifyPlaybookTitle,
  type TaskPlaybook,
} from "./taskPlaybooks.ts";

export function loadContinuousTaskState(filePath: string): ContinuousTaskState {
  try {
    if (!fs.existsSync(filePath)) return { activeTaskId: null, tasks: [] };
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as ContinuousTaskState;
    return {
      activeTaskId: parsed.activeTaskId ?? null,
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
    };
  } catch {
    return { activeTaskId: null, tasks: [] };
  }
}

export function saveContinuousTaskState(filePath: string, state: ContinuousTaskState): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(state, null, 2), "utf8");
}

export function saveStandalonePlaybook(
  playbooksDir: string,
  input: Omit<TaskPlaybook, "id" | "slug" | "filePath" | "createdAt" | "lastRunAt" | "runCount"> & {
    slug?: string;
  },
): TaskPlaybook {
  fs.mkdirSync(playbooksDir, { recursive: true });
  const slug = slugifyPlaybookTitle(input.slug || input.title);
  const jsonPath = path.join(playbooksDir, `${slug}.playbook.json`);
  const mdPath = path.join(playbooksDir, `${slug}.md`);

  const pb = sanitizePlaybook({
    id: `pb-${slug}`,
    slug,
    filePath: jsonPath,
    title: input.title,
    description: input.description,
    triggerPhrases: input.triggerPhrases,
    softwareUsed: input.softwareUsed,
    parameters: input.parameters,
    steps: input.steps,
    createdAt: new Date().toISOString(),
    lastRunAt: null,
    runCount: 0,
  });

  fs.writeFileSync(jsonPath, JSON.stringify(pb, null, 2), "utf8");
  fs.writeFileSync(mdPath, renderPlaybookMarkdown(pb), "utf8");
  return pb;
}

export function listStandalonePlaybooks(playbooksDir: string): TaskPlaybook[] {
  if (!fs.existsSync(playbooksDir)) return [];
  const out: TaskPlaybook[] = [];
  for (const name of fs.readdirSync(playbooksDir)) {
    if (!name.endsWith(".playbook.json")) continue;
    try {
      const parsed = JSON.parse(
        fs.readFileSync(path.join(playbooksDir, name), "utf8"),
      ) as TaskPlaybook;
      out.push(parsed);
    } catch {
      // skip malformed
    }
  }
  return out;
}

export function updateStandalonePlaybookRunStats(
  playbooksDir: string,
  slug: string,
): TaskPlaybook | null {
  const jsonPath = path.join(playbooksDir, `${slug}.playbook.json`);
  if (!fs.existsSync(jsonPath)) return null;
  const pb = JSON.parse(fs.readFileSync(jsonPath, "utf8")) as TaskPlaybook;
  pb.runCount = (pb.runCount ?? 0) + 1;
  pb.lastRunAt = new Date().toISOString();
  fs.writeFileSync(jsonPath, JSON.stringify(pb, null, 2), "utf8");
  return pb;
}
