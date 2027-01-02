export interface GradioEndpointParam {
  name: string;
  type: string;
  defaultValue?: unknown;
}

export interface GradioEndpointInfo {
  name: string;
  parameters: GradioEndpointParam[];
}

/**
 * Resolves a Hugging Face Space URL/slug or direct `.hf.space` / local Gradio URL
 * into its live Gradio host URL.
 */
export function resolveGradioHost(
  input: string,
  spaceApiMeta?: { host?: string; subdomain?: string },
): string {
  if (spaceApiMeta?.host && /^https?:\/\//i.test(spaceApiMeta.host)) {
    return spaceApiMeta.host.replace(/\/+$/, "");
  }
  if (spaceApiMeta?.subdomain) {
    return `https://${spaceApiMeta.subdomain}.hf.space`;
  }
  const clean = (input ?? "").trim().replace(/\/+$/, "");
  if (!clean) return "";

  if (/^https?:\/\/[^/]+\.hf\.space/i.test(clean) || /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/i.test(clean)) {
    return clean;
  }

  const hfMatch = clean.match(/huggingface\.co\/spaces\/([^/]+)\/([^/?#]+)/i);
  if (hfMatch) {
    const owner = hfMatch[1].toLowerCase().replace(/[^a-z0-9-]/g, "-");
    const repo = hfMatch[2].toLowerCase().replace(/[^a-z0-9-]/g, "-");
    return `https://${owner}-${repo}.hf.space`;
  }

  if (/^[^/]+\/[^/]+$/.test(clean)) {
    const [ownerRaw, repoRaw] = clean.split("/");
    const owner = ownerRaw.toLowerCase().replace(/[^a-z0-9-]/g, "-");
    const repo = repoRaw.toLowerCase().replace(/[^a-z0-9-]/g, "-");
    return `https://${owner}-${repo}.hf.space`;
  }

  return clean;
}

/**
 * Parses Gradio 5+ `/gradio_api/info` or Gradio 4 `/info` responses into a
 * normalized list of callable endpoints.
 */
export function parseGradioInfo(rawInfo: unknown): GradioEndpointInfo[] {
  if (!rawInfo || typeof rawInfo !== "object") return [];
  const named = (rawInfo as { named_endpoints?: Record<string, unknown> }).named_endpoints;
  if (!named || typeof named !== "object") return [];

  const endpoints: GradioEndpointInfo[] = [];
  for (const [epName, epDef] of Object.entries(named)) {
    const paramsRaw = (epDef as { parameters?: Array<Record<string, unknown>> })?.parameters ?? [];
    const parameters: GradioEndpointParam[] = paramsRaw.map((p, idx) => ({
      name: String(p.parameter_name || p.label || `arg_${idx}`),
      type: String((p.type as { type?: string } | undefined)?.type || p.python_type || "string"),
      defaultValue: p.parameter_default ?? p.example_input,
    }));
    endpoints.push({
      name: epName.startsWith("/") ? epName : `/${epName}`,
      parameters,
    });
  }
  return endpoints;
}

/**
 * Parses Gradio SSE stream text (`event: generating`, `event: complete`, `event: error`)
 * and extracts final text or media URLs.
 */
export function parseGradioSseEvents(rawSseText: string): {
  status: "complete" | "error" | "pending";
  data: unknown[];
  textOutput: string;
  mediaUrls: string[];
  error?: string;
} {
  const blocks = (rawSseText ?? "").split(/\r?\n\r?\n/);
  let status: "complete" | "error" | "pending" = "pending";
  let finalData: unknown[] = [];
  let errorMsg: string | undefined;

  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    let evName = "";
    let dataLine = "";
    for (const line of lines) {
      if (line.startsWith("event:")) evName = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLine = line.slice(5).trim();
    }
    if (!evName) continue;
    if (evName === "error") {
      status = "error";
      errorMsg = dataLine || "Gradio Space returned an error";
    } else if (evName === "complete") {
      status = "complete";
      try {
        const parsed = JSON.parse(dataLine);
        finalData = Array.isArray(parsed) ? parsed : [parsed];
      } catch {
        finalData = [dataLine];
      }
    }
  }

  const mediaUrls: string[] = [];
  const textParts: string[] = [];
  for (const item of finalData) {
    if (typeof item === "string") {
      if (/^https?:\/\//i.test(item)) mediaUrls.push(item);
      else textParts.push(item);
    } else if (item && typeof item === "object") {
      const obj = item as { url?: string; path?: string; value?: unknown };
      if (typeof obj.url === "string" && obj.url) mediaUrls.push(obj.url);
      else if (typeof obj.value === "string") textParts.push(obj.value);
      else textParts.push(JSON.stringify(obj));
    }
  }

  return {
    status,
    data: finalData,
    textOutput: textParts.join("\n").trim(),
    mediaUrls,
    error: errorMsg,
  };
}
