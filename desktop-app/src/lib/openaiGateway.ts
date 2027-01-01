import { redactSecrets } from "./agentSafety.ts";

export interface OpenAiGatewayPrefs {
  enabled: boolean;
  port: number;
  bearerToken: string;
}

const GATEWAY_KEY = "aether_openai_gateway_v1";

export function loadGatewayPrefs(): OpenAiGatewayPrefs {
  if (typeof window === "undefined") {
    return { enabled: false, port: 1337, bearerToken: "" };
  }
  try {
    const raw = window.localStorage.getItem(GATEWAY_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<OpenAiGatewayPrefs>;
      return {
        enabled: Boolean(p.enabled),
        port: typeof p.port === "number" && p.port > 0 && p.port < 65536 ? p.port : 1337,
        bearerToken: typeof p.bearerToken === "string" ? p.bearerToken : "",
      };
    }
  } catch {
    // ignore
  }
  return { enabled: false, port: 1337, bearerToken: "" };
}

export function saveGatewayPrefs(patch: Partial<OpenAiGatewayPrefs>): OpenAiGatewayPrefs {
  const next = { ...loadGatewayPrefs(), ...patch };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(GATEWAY_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }
  return next;
}

/**
 * Strict Host-header DNS-rebinding protection: accepts ONLY `127.0.0.1:<port>`
 * or `localhost:<port>` (or without port if standard).
 */
export function isAllowedGatewayHost(
  hostHeader: string | undefined,
  port: number,
): boolean {
  if (!hostHeader) return false;
  const h = hostHeader.trim().toLowerCase();
  return (
    h === `127.0.0.1:${port}` ||
    h === `localhost:${port}` ||
    h === "127.0.0.1" ||
    h === "localhost"
  );
}

export interface OpenAiModelObject {
  id: string;
  object: "model";
  created: number;
  owned_by: string;
}

export function formatOpenAiModelsList(
  registryEntries: Array<Record<string, unknown>>,
): { object: "list"; data: OpenAiModelObject[] } {
  const now = Math.floor(Date.now() / 1000);
  const seen = new Set<string>();
  const data: OpenAiModelObject[] = [];

  for (const entry of registryEntries) {
    const id = String(entry.model || entry.repo || entry.id || "").trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    data.push({
      id,
      object: "model",
      created: now,
      owned_by: String(entry.backend || "aether-os"),
    });
  }

  if (data.length === 0) {
    data.push({
      id: "aether-assistant",
      object: "model",
      created: now,
      owned_by: "aether-os",
    });
  }

  return { object: "list", data };
}

export function buildCallLogRecord(opts: {
  caller: string;
  greeting: string;
  reply: string;
  simulated?: boolean;
  durationSec?: number;
}) {
  return {
    timestamp: new Date().toISOString(),
    caller: redactSecrets(opts.caller || "Unknown Caller"),
    duration_sec: opts.durationSec ?? 5,
    simulated: Boolean(opts.simulated),
    summary: redactSecrets(opts.reply),
    transcript: [
      { role: "assistant", text: redactSecrets(opts.greeting) },
      { role: "assistant", text: redactSecrets(opts.reply) },
    ],
  };
}
