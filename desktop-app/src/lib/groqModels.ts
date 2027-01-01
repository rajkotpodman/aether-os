export const GROQ_DEFAULT_FAST_MODEL = "openai/gpt-oss-20b";
export const GROQ_FLAGSHIP_MODEL = "openai/gpt-oss-120b";
export const GROQ_MULTILINGUAL_MODEL = "qwen/qwen3.8-27b";
export const GROQ_DEFAULT_STT_MODEL = "whisper-large-v3-turbo";

export const GROQ_ACTIVE_CHAT_MODELS: string[] = [
  GROQ_DEFAULT_FAST_MODEL,
  GROQ_FLAGSHIP_MODEL,
  GROQ_MULTILINGUAL_MODEL,
];

export const GROQ_ACTIVE_STT_MODELS: string[] = [
  GROQ_DEFAULT_STT_MODEL,
  "whisper-large-v3",
];

const DEPRECATED_EXACT = new Set([
  "llama-3.3-70b-versatile",
  "llama-3.1-8b-instant",
  "llama-3.1-70b-versatile",
  "llama3-8b-8192",
  "llama3-70b-8192",
  "qwen/qwen3-32b",
  "meta-llama/llama-4-scout-17b-16e-instruct",
  "groq/compound",
  "groq/compound-mini",
]);

const DEPRECATED_PREFIXES = ["mixtral-", "gemma2-", "gemma-"];

export function isDeprecatedGroqModel(model: string | undefined | null): boolean {
  const m = (model ?? "").trim().toLowerCase();
  if (!m) return false;
  if (DEPRECATED_EXACT.has(m)) return true;
  return DEPRECATED_PREFIXES.some((prefix) => m.startsWith(prefix));
}

export function migrateDeprecatedGroqModel(
  model: string | undefined | null,
  fallback: string = GROQ_DEFAULT_FAST_MODEL,
): { model: string; migrated: boolean } {
  const clean = (model ?? "").trim();
  if (!clean) return { model: fallback, migrated: false };
  if (isDeprecatedGroqModel(clean)) {
    return { model: fallback, migrated: true };
  }
  return { model: clean, migrated: false };
}

export function formatGroqErrorMessage(
  status: number,
  detail?: string,
  model?: string,
): string {
  const cleanDetail = (detail ?? "").trim();
  const modelTag = model ? ` (${model})` : "";
  if (status === 401 || status === 403) {
    return `Groq API ${status}: Invalid or unauthorized API key${cleanDetail ? ` — ${cleanDetail}` : ""}`;
  }
  if (status === 429) {
    return `Groq API 429: Rate limited — retry in a few seconds${cleanDetail ? ` (${cleanDetail})` : ""}`;
  }
  if (status === 400 || status === 404) {
    return `Groq API ${status}${modelTag}: ${cleanDetail || "Bad request or model decommissioned"}`;
  }
  return `Groq API ${status}${modelTag}: ${cleanDetail || "Request failed"}`;
}
