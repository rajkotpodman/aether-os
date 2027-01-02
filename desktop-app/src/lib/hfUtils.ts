export interface HfTokenSources {
  fileToken?: string | null;
  headerToken?: string | null;
  envToken?: string | null;
}

/**
 * Resolves HF_TOKEN dynamically in priority order:
 * 1) logs/provider_config.json
 * 2) x-hf-token request header (from localStorage fallback)
 * 3) process.env.HF_TOKEN
 */
export function resolveHfToken(sources: HfTokenSources): string {
  const candidates = [sources.fileToken, sources.headerToken, sources.envToken];
  for (const c of candidates) {
    const trimmed = typeof c === "string" ? c.trim() : "";
    if (trimmed) return trimmed;
  }
  return "";
}

export interface HfRepoSummary {
  id: string;
  siblings?: Array<{ rfilename: string }>;
  cardData?: {
    base_model?: string | string[];
  };
}

export function extractBaseModelFromCardData(
  cardData?: { base_model?: string | string[] },
): string | null {
  const bm = cardData?.base_model;
  if (typeof bm === "string") {
    const clean = bm.trim();
    return clean.includes("/") ? clean : null;
  }
  if (Array.isArray(bm)) {
    for (const item of bm) {
      if (typeof item === "string" && item.trim().includes("/")) {
        return item.trim();
      }
    }
  }
  return null;
}

export function isGgufOnlyRepo(repo: HfRepoSummary): boolean {
  const idLower = (repo.id ?? "").toLowerCase();
  const siblings = repo.siblings ?? [];
  const hasGgufFile = siblings.some((s) => /\.gguf$/i.test(s.rfilename));
  const hasSafetensors = siblings.some((s) => /\.safetensors$/i.test(s.rfilename));
  if (hasGgufFile && !hasSafetensors) return true;
  if (/[-_]gguf$/i.test(idLower) && !hasSafetensors) return true;
  return false;
}

export function resolveCloudModelId(
  repoId: string,
  cardData?: { base_model?: string | string[] },
  ggufOnly?: boolean,
): {
  targetModel: string;
  resolvedFrom: string | null;
  isGgufOnlyWithoutBase: boolean;
} {
  const isGguf = ggufOnly ?? /[-_]gguf$/i.test(repoId.trim());
  const baseModel = extractBaseModelFromCardData(cardData);
  if (isGguf) {
    if (baseModel && !/[-_]gguf$/i.test(baseModel)) {
      return {
        targetModel: baseModel,
        resolvedFrom: repoId,
        isGgufOnlyWithoutBase: false,
      };
    }
    return {
      targetModel: repoId,
      resolvedFrom: null,
      isGgufOnlyWithoutBase: true,
    };
  }
  return {
    targetModel: repoId,
    resolvedFrom: null,
    isGgufOnlyWithoutBase: false,
  };
}
