export type AgentPersona =
  | "voice_chat_only"
  | "office_helper"
  | "full_autonomous";

export type RiskTier = 0 | 1 | 2 | 3;

export interface RiskClassification {
  tier: RiskTier;
  allowed: boolean;
  requiresApproval: boolean;
  blockedReason?: string;
  label: string;
}

const PERSONA_KEY = "aether_agent_persona_v1";

export function loadAgentPersona(): AgentPersona {
  if (typeof window === "undefined") return "full_autonomous";
  try {
    const raw = window.localStorage.getItem(PERSONA_KEY);
    if (
      raw === "voice_chat_only" ||
      raw === "office_helper" ||
      raw === "full_autonomous"
    ) {
      return raw;
    }
  } catch {
    // ignore
  }
  return "full_autonomous";
}

export function saveAgentPersona(persona: AgentPersona): AgentPersona {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(PERSONA_KEY, persona);
    } catch {
      // ignore
    }
    window.dispatchEvent(
      new CustomEvent("aether:agent-persona", { detail: persona }),
    );
    void fetch("/api/agent/persona", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ persona }),
    }).catch(() => {});
  }
  return persona;
}

export const PROTECTED_SYSTEM_PATHS: RegExp[] = [
  /^[a-z]:\\windows(?:\\|$)/i,
  /^[a-z]:\\program files(?: \(x86\))?(?:\\|$)/i,
  /^[a-z]:\\programdata(?:\\|$)/i,
  /^e:\\ai asistent\\ai-voice-assistant(?:\\|$)/i,
];

export function isProtectedSystemPath(targetPath: string): boolean {
  const normalized = targetPath.trim().replace(/\//g, "\\");
  if (!normalized) return false;
  if (/^[a-z]:\\?$/i.test(normalized) || normalized === "/") return true;
  return PROTECTED_SYSTEM_PATHS.some((re) => re.test(normalized));
}

const TIER_3_DESTRUCTIVE_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  { re: /\bformat(?:\.com)?\s+[a-z]:/i, reason: "Disk format command is hard-blocked (Tier 3)." },
  { re: /\bdiskpart\b/i, reason: "DiskPart is hard-blocked (Tier 3)." },
  { re: /\bbcdedit\b/i, reason: "Boot configuration editing (bcdedit) is hard-blocked (Tier 3)." },
  { re: /\breg\s+delete\b/i, reason: "Registry key deletion is hard-blocked (Tier 3)." },
  {
    re: /\b(?:rm\s+-rf|rmdir\s+\/s\s+\/q|del\s+\/[sfq]+\s+|remove-item\b[^\n]*-recurse[^\n]*-force)\s+["']?(?:[a-z]:\\?(?:\s|$)|\/(?:\s|$)|[a-z]:\\windows|[a-z]:\\program files|e:\\ai asistent\\ai-voice-assistant)/i,
    reason: "Recursive permanent deletion of drive root or protected path is hard-blocked (Tier 3).",
  },
  {
    re: /e:\\ai asistent\\ai-voice-assistant/i,
    reason: "Modifying protected reference workspace ai-voice-assistant is hard-blocked (Tier 3).",
  },
  {
    re: /\bdel\s+(?:\/[fqsa]+\s+)*\*(?:\.\*)?/i,
    reason: "Wildcard force-delete (del /f /q *) is hard-blocked (Tier 3).",
  },
];

const TIER_0_READ_ONLY_TOOLS = new Set([
  "list_directory",
  "read_file_text",
  "read_live_screen",
  "analyze_document",
  "analyze_tabular",
  "uipi_preflight",
  "browser_cdp_tabs",
]);

const TIER_1_LOCAL_REVERSIBLE_TOOLS = new Set([
  "open_app_or_url",
  "chrome_control",
  "window_control",
  "click_ui_element",
  "control_pc_input",
  "bluestacks_control",
]);

const TIER_2_MUTATING_TOOLS = new Set([
  "install_software",
  "clone_and_run_repo",
  "write_or_edit_file",
  "generate_image",
  "generate_video",
  "n8n_deploy_workflow",
  "n8n_delete_workflow",
  "microsoft_pad_run",
  "microsoft_playwright_run",
  "scheduler_create",
  "resolve_and_install_software",
]);

export function classifyToolRisk(
  toolName: string,
  args: Record<string, unknown> = {},
  persona: AgentPersona = "full_autonomous",
): RiskClassification {
  const argValues = Object.values(args)
    .map((v) => (typeof v === "string" ? v : JSON.stringify(v)))
    .join(" ");
  const serialized = `${toolName} ${argValues}`;

  // Tier 3 check applies across all personas
  for (const { re, reason } of TIER_3_DESTRUCTIVE_PATTERNS) {
    if (re.test(serialized)) {
      return {
        tier: 3,
        allowed: false,
        requiresApproval: false,
        blockedReason: reason,
        label: "Tier 3 · Hard-Blocked",
      };
    }
  }

  const targetPath = String(args.path ?? args.targetDir ?? args.target ?? "");
  if (
    targetPath &&
    isProtectedSystemPath(targetPath) &&
    (toolName === "write_or_edit_file" ||
      toolName === "run_powershell" ||
      toolName === "run_pc_command")
  ) {
    return {
      tier: 3,
      allowed: false,
      requiresApproval: false,
      blockedReason: `Protected system path cannot be modified: ${targetPath}`,
      label: "Tier 3 · Protected Path",
    };
  }

  let tier: RiskTier = 1;
  if (TIER_0_READ_ONLY_TOOLS.has(toolName)) {
    tier = 0;
  } else if (toolName === "browser_cdp_action") {
    const act = String(args.action ?? "").toLowerCase();
    tier =
      act === "extract_dom" || act === "capture_screenshot" || act === "read_console_errors"
        ? 0
        : act === "evaluate_js"
          ? 2
          : 1;
  } else if (TIER_2_MUTATING_TOOLS.has(toolName) || toolName.startsWith("mcp_")) {
    tier = 2;
  } else if (toolName === "manage_ollama") {
    tier = String(args.action ?? "").toLowerCase() === "pull" ? 2 : 1;
  } else if (toolName === "run_powershell" || toolName === "run_pc_command") {
    const cmd = String(args.command ?? "").toLowerCase();
    const isReadOnlyPs =
      /^(get-process|get-service|get-childitem|get-content|get-ciminstance|dir|ls|pwd|whoami|hostname|ipconfig)\b/i.test(
        cmd.trim(),
      ) && !/[>;|]\s*(remove-item|set-content|out-file|del|rm|stop-process|reg\s)/i.test(cmd);
    tier = isReadOnlyPs ? 0 : 2;
  } else if (TIER_1_LOCAL_REVERSIBLE_TOOLS.has(toolName)) {
    tier = 1;
  }

  if (persona === "voice_chat_only" && tier > 0) {
    return {
      tier,
      allowed: false,
      requiresApproval: false,
      blockedReason: "Blocked by 'Voice Chat Only' persona. Switch to Office Helper or Full Autonomous Engineer.",
      label: `Tier ${tier} · Disabled in Voice Only`,
    };
  }

  if (tier === 2) {
    return {
      tier: 2,
      allowed: true,
      requiresApproval: true,
      label: "Tier 2 · Requires Approval",
    };
  }

  return {
    tier,
    allowed: true,
    requiresApproval: false,
    label: tier === 0 ? "Tier 0 · Read-Only" : "Tier 1 · Local Reversible",
  };
}

/**
 * Scrubs API keys, Bearer tokens, and common secret assignments from stdout/stderr.
 */
export function redactSecrets(text: string): string {
  if (!text) return text;
  return text
    .replace(/\bgsk_[A-Za-z0-9_-]{12,}/g, "[REDACTED_GROQ_KEY]")
    .replace(/\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{16,}/g, "[REDACTED_API_KEY]")
    .replace(/\bAIza[A-Za-z0-9_-]{20,}/g, "[REDACTED_GOOGLE_KEY]")
    .replace(/\bhf_[A-Za-z0-9]{16,}/g, "[REDACTED_HF_TOKEN]")
    .replace(/\bfc-[A-Za-z0-9_-]{16,}/g, "[REDACTED_FIRECRAWL_KEY]")
    .replace(/\bBearer\s+[A-Za-z0-9._-]{16,}/gi, "Bearer [REDACTED_TOKEN]");
}

export interface CachedFileEntry {
  name: string;
  fullPath: string;
  modifiedAt: number;
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i += 1) dp[i]![0] = i;
  for (let j = 0; j <= n; j += 1) dp[0]![j] = j;
  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i]![j] = Math.min(
        dp[i - 1]![j]! + 1,
        dp[i]![j - 1]! + 1,
        dp[i - 1]![j - 1]! + cost,
      );
    }
  }
  return dp[m]![n]!;
}

/**
 * Session File-Lookup Cache with fuzzy matching for spoken/typo filenames.
 */
export class SessionFileCache {
  private entries = new Map<string, CachedFileEntry>();

  updateFolder(items: CachedFileEntry[]): void {
    for (const item of items) {
      this.entries.set(item.fullPath.toLowerCase(), item);
    }
  }

  listAll(): CachedFileEntry[] {
    return Array.from(this.entries.values()).sort(
      (a, b) => b.modifiedAt - a.modifiedAt,
    );
  }

  resolveFuzzy(
    query: string,
    freshItems: CachedFileEntry[] = [],
  ): CachedFileEntry | null {
    if (freshItems.length > 0) this.updateFolder(freshItems);
    const q = query.trim().toLowerCase();
    if (!q) return null;
    const all = this.listAll();
    if (all.length === 0) return null;

    // 1. Exact filename match
    const exact = all.find((e) => e.name.toLowerCase() === q);
    if (exact) return exact;

    // 2. Substring match (prefer newest)
    const qNoExt = q.replace(/\.[a-z0-9]{1,5}$/i, "");
    const sub = all.find(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        (qNoExt.length >= 3 && e.name.toLowerCase().includes(qNoExt)),
    );
    if (sub) return sub;

    // 3. Token overlap + edit distance
    const qTokens = qNoExt.split(/[\s._-]+/).filter((t) => t.length >= 2);
    let best: CachedFileEntry | null = null;
    let bestScore = 0;

    for (const entry of all) {
      const nameLower = entry.name.toLowerCase().replace(/\.[a-z0-9]{1,5}$/i, "");
      let score = 0;
      for (const tok of qTokens) {
        if (nameLower.includes(tok)) score += 2;
      }
      const dist = levenshtein(qNoExt, nameLower);
      const maxLen = Math.max(qNoExt.length, nameLower.length, 1);
      const sim = 1 - dist / maxLen;
      score += sim * 3;
      if (score > bestScore && (sim >= 0.45 || qTokens.some((t) => nameLower.includes(t)))) {
        bestScore = score;
        best = entry;
      }
    }

    return best;
  }
}

export function isApprovalUtterance(text: string): boolean {
  const clean = text.trim().toLowerCase().replace(/[.!?।,]+$/, "");
  return /^(approve|approved|confirm|confirmed|yes|go ahead|proceed|हाँ|हां|હા|મંજૂર)$/i.test(
    clean,
  );
}
