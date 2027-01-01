import { redactSecrets } from "./agentSafety.ts";

export interface PlaybookStep {
  step: number;
  toolName: string;
  args: Record<string, unknown>;
  verifyNote?: string;
}

export interface TaskPlaybook {
  id: string;
  slug: string;
  filePath: string;
  title: string;
  description: string;
  triggerPhrases: string[];
  softwareUsed: string[];
  parameters: string[];
  steps: PlaybookStep[];
  createdAt: string;
  lastRunAt: string | null;
  runCount: number;
}

export function slugifyPlaybookTitle(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9\u0900-\u097F\u0A80-\u0AFF]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "saved-task"
  );
}

function sanitizeValue(val: unknown): unknown {
  if (typeof val === "string") return redactSecrets(val);
  if (Array.isArray(val)) return val.map(sanitizeValue);
  if (val && typeof val === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      out[k] = sanitizeValue(v);
    }
    return out;
  }
  return val;
}

export function sanitizePlaybook(pb: TaskPlaybook): TaskPlaybook {
  return {
    ...pb,
    title: redactSecrets(pb.title),
    description: redactSecrets(pb.description),
    triggerPhrases: pb.triggerPhrases.map((p) => redactSecrets(p.trim())).filter(Boolean),
    steps: pb.steps.map((s) => ({
      ...s,
      args: sanitizeValue(s.args) as Record<string, unknown>,
      verifyNote: s.verifyNote ? redactSecrets(s.verifyNote) : undefined,
    })),
  };
}

export function renderPlaybookMarkdown(pb: TaskPlaybook): string {
  const lines = [
    `# ${pb.title}`,
    ``,
    `- **Slug:** \`${pb.slug}\``,
    `- **Description:** ${pb.description}`,
    `- **Triggers:** ${pb.triggerPhrases.join(", ") || "—"}`,
    `- **Software Used:** ${pb.softwareUsed.join(", ") || "—"}`,
    `- **Parameters:** ${pb.parameters.join(", ") || "none"}`,
    `- **Run Count:** ${pb.runCount}`,
    ``,
    `## Steps`,
    ...pb.steps.map(
      (s) => `${s.step}. \`${s.toolName}\` — \`${JSON.stringify(s.args)}\`${s.verifyNote ? ` _(Verify: ${s.verifyNote})_` : ""}`,
    ),
    ``,
  ];
  return lines.join("\n");
}

function tokenOverlapScore(a: string, b: string): number {
  const ta = new Set(a.toLowerCase().split(/[\s,.;:!?_-]+/).filter((w) => w.length >= 2));
  const tb = new Set(b.toLowerCase().split(/[\s,.;:!?_-]+/).filter((w) => w.length >= 2));
  if (ta.size === 0 || tb.size === 0) return 0;
  let hits = 0;
  for (const t of ta) {
    if (tb.has(t)) hits += 1;
  }
  return hits / Math.max(Math.min(ta.size, tb.size), 1);
}

/**
 * Matches an incoming user prompt against saved standalone `.playbook.json` files.
 */
export function matchSavedPlaybook(
  prompt: string,
  playbooks: TaskPlaybook[],
  threshold = 0.55,
): { playbook: TaskPlaybook; score: number } | null {
  const clean = prompt.trim().toLowerCase();
  if (!clean || playbooks.length === 0) return null;

  let best: { playbook: TaskPlaybook; score: number } | null = null;
  for (const pb of playbooks) {
    const candidates = [pb.title, ...pb.triggerPhrases];
    let topScore = 0;
    for (const cand of candidates) {
      const c = cand.trim().toLowerCase();
      if (!c) continue;
      if (clean === c || clean.includes(c) || c.includes(clean)) {
        topScore = Math.max(topScore, 0.95);
      } else {
        topScore = Math.max(topScore, tokenOverlapScore(clean, c));
      }
    }
    if (topScore >= threshold && (!best || topScore > best.score)) {
      best = { playbook: pb, score: Number(topScore.toFixed(2)) };
    }
  }
  return best;
}

export function isPlaybookSaveConfirm(text: string): boolean {
  const clean = text.trim().toLowerCase().replace(/[.!?।,]+$/, "");
  return /^(yes|yes save it|save it|save this task|save playbook|हाँ|हाँ सेव कर दो|હા|હા સેવ કરી દે)$/i.test(
    clean,
  );
}

export function isPlaybookSaveDecline(text: string): boolean {
  const clean = text.trim().toLowerCase().replace(/[.!?।,]+$/, "");
  return /^(no|don't save|skip|nah|नहीं|ના)$/i.test(clean);
}
