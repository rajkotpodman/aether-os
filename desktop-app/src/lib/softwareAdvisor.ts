import { redactSecrets } from "./agentSafety.ts";

export type ControlRating =
  | "A+ Native CLI/API"
  | "A CDP/UIA Automatable"
  | "B Vision-Assisted GUI";

export interface SoftwareEntry {
  id: string;
  name: string;
  aliases: string[];
  categories: string[];
  wingetId?: string;
  officialUrl: string;
  freeOpenSource: boolean;
  minRamGb: number;
  controlRating: ControlRating;
  controlReason: string;
  taskFitBase: number;
}

export interface SoftwareRecommendation extends SoftwareEntry {
  taskFitScore: number;
  hardwareFitNote: string;
}

export const BLOCKED_ADWARE_DOMAINS: string[] = [
  "softonic.com",
  "cnet.com",
  "download.cnet.com",
  "filehippo.com",
  "download.com",
  "uptodown.com",
  "malavida.com",
  "filehorse.com",
  "brothersoft.com",
];

export const CURATED_SOFTWARE_REGISTRY: SoftwareEntry[] = [
  {
    id: "ffmpeg",
    name: "FFmpeg",
    aliases: ["ffmpeg", "video converter", "audio extract"],
    categories: ["video editing", "audio", "dubbing", "media", "cli"],
    wingetId: "Gyan.FFmpeg",
    officialUrl: "https://www.gyan.dev/ffmpeg/builds/",
    freeOpenSource: true,
    minRamGb: 4,
    controlRating: "A+ Native CLI/API",
    controlReason: "Deterministic L0 CLI execution with zero GUI flakiness.",
    taskFitBase: 96,
  },
  {
    id: "obs-studio",
    name: "OBS Studio",
    aliases: ["obs", "obs studio", "screen recorder"],
    categories: ["screen recording", "video editing", "streaming"],
    wingetId: "OBSProject.OBSStudio",
    officialUrl: "https://obsproject.com/download",
    freeOpenSource: true,
    minRamGb: 8,
    controlRating: "A CDP/UIA Automatable",
    controlReason: "Supports WebSocket API + clean UI Automation controls.",
    taskFitBase: 95,
  },
  {
    id: "shotcut",
    name: "Shotcut",
    aliases: ["shotcut"],
    categories: ["video editing"],
    wingetId: "Meltytech.Shotcut",
    officialUrl: "https://shotcut.org/download/",
    freeOpenSource: true,
    minRamGb: 8,
    controlRating: "B Vision-Assisted GUI",
    controlReason: "Timeline UI benefits from L4 Vision grounding.",
    taskFitBase: 88,
  },
  {
    id: "audacity",
    name: "Audacity",
    aliases: ["audacity", "audio editor"],
    categories: ["audio", "dubbing", "podcast"],
    wingetId: "Audacity.Audacity",
    officialUrl: "https://www.audacityteam.org/download/",
    freeOpenSource: true,
    minRamGb: 4,
    controlRating: "A CDP/UIA Automatable",
    controlReason: "Supports mod-script-pipe & standard Windows UIA menus.",
    taskFitBase: 92,
  },
  {
    id: "vlc",
    name: "VLC Media Player",
    aliases: ["vlc", "vlc player", "media player"],
    categories: ["media", "video", "audio"],
    wingetId: "VideoLAN.VLC",
    officialUrl: "https://www.videolan.org/vlc/",
    freeOpenSource: true,
    minRamGb: 2,
    controlRating: "A+ Native CLI/API",
    controlReason: "Full CLI flags & HTTP remote interface.",
    taskFitBase: 95,
  },
  {
    id: "blender",
    name: "Blender",
    aliases: ["blender", "3d"],
    categories: ["3d modeling", "rendering", "video editing"],
    wingetId: "BlenderFoundation.Blender",
    officialUrl: "https://www.blender.org/download/",
    freeOpenSource: true,
    minRamGb: 8,
    controlRating: "A+ Native CLI/API",
    controlReason: "Headless Python scripting (`blender -b -P script.py`) + Vision GUI.",
    taskFitBase: 94,
  },
  {
    id: "vscode",
    name: "Visual Studio Code",
    aliases: ["vscode", "vs code", "visual studio code", "code editor"],
    categories: ["coding", "development", "ide"],
    wingetId: "Microsoft.VisualStudioCode",
    officialUrl: "https://code.visualstudio.com/download",
    freeOpenSource: true,
    minRamGb: 4,
    controlRating: "A+ Native CLI/API",
    controlReason: "Full `code` CLI, workspace files, and integrated terminal.",
    taskFitBase: 97,
  },
  {
    id: "ollama",
    name: "Ollama",
    aliases: ["ollama", "local llm", "local ai"],
    categories: ["local ai", "llm", "ai"],
    wingetId: "Ollama.Ollama",
    officialUrl: "https://ollama.com/download",
    freeOpenSource: true,
    minRamGb: 8,
    controlRating: "A+ Native CLI/API",
    controlReason: "Native HTTP REST API (127.0.0.1:11434) & CLI.",
    taskFitBase: 98,
  },
  {
    id: "playwright",
    name: "Microsoft Playwright",
    aliases: ["playwright", "browser automation", "web scraping"],
    categories: ["web scraping", "browser automation", "testing"],
    officialUrl: "https://playwright.dev/",
    freeOpenSource: true,
    minRamGb: 4,
    controlRating: "A+ Native CLI/API",
    controlReason: "Deterministic CDP & DOM automation directly over port 9222.",
    taskFitBase: 98,
  },
  {
    id: "n8n",
    name: "n8n (Self-Hosted Local)",
    aliases: ["n8n", "workflow automation"],
    categories: ["workflow automation", "automation", "integrations"],
    officialUrl: "https://n8n.io/",
    freeOpenSource: true,
    minRamGb: 4,
    controlRating: "A+ Native CLI/API",
    controlReason: "Full REST API, JSON compiler, and zero-limit local CLI.",
    taskFitBase: 98,
  },
  {
    id: "pad",
    name: "Power Automate Desktop",
    aliases: ["power automate", "pad", "power automate desktop"],
    categories: ["workflow automation", "spreadsheet automation", "rpa"],
    wingetId: "Microsoft.PowerAutomateDesktop",
    officialUrl: "https://learn.microsoft.com/en-us/power-automate/desktop-flows/install",
    freeOpenSource: false,
    minRamGb: 4,
    controlRating: "A CDP/UIA Automatable",
    controlReason: "Native Robin Script generation + ms-powerautomate URI runner.",
    taskFitBase: 90,
  },
  {
    id: "libreoffice",
    name: "LibreOffice",
    aliases: ["libreoffice", "spreadsheet", "excel alternative", "pdf"],
    categories: ["spreadsheet automation", "office", "pdf merging"],
    wingetId: "TheDocumentFoundation.LibreOffice",
    officialUrl: "https://www.libreoffice.org/download/download-libreoffice/",
    freeOpenSource: true,
    minRamGb: 4,
    controlRating: "A+ Native CLI/API",
    controlReason: "Headless `soffice --headless --convert-to pdf` CLI.",
    taskFitBase: 91,
  },
  {
    id: "anydesk",
    name: "AnyDesk",
    aliases: ["anydesk", "remote desktop"],
    categories: ["remote", "support"],
    wingetId: "AnyDeskSoftwareGmbH.AnyDesk",
    officialUrl: "https://anydesk.com/en/downloads/windows",
    freeOpenSource: false,
    minRamGb: 2,
    controlRating: "A CDP/UIA Automatable",
    controlReason: "Standard Win32 UIA controls & CLI ID connection.",
    taskFitBase: 90,
  },
  {
    id: "python",
    name: "Python 3",
    aliases: ["python", "python3"],
    categories: ["coding", "web scraping", "spreadsheet automation", "pdf merging", "local ai"],
    wingetId: "Python.Python.3.12",
    officialUrl: "https://www.python.org/downloads/windows/",
    freeOpenSource: true,
    minRamGb: 2,
    controlRating: "A+ Native CLI/API",
    controlReason: "Direct script execution for PDFs, CSVs, scraping, and AI.",
    taskFitBase: 97,
  },
];

/**
 * Verifies HTTPS and rejects known adware/repacker mirror domains.
 */
export function isSafeOfficialDownloadUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    return !BLOCKED_ADWARE_DOMAINS.some(
      (bad) => host === bad || host.endsWith(`.${bad}`),
    );
  } catch {
    return false;
  }
}

export function adviseSoftwareForTask(
  goal: string,
  ramGb = 16,
): SoftwareRecommendation[] {
  const g = redactSecrets(goal).toLowerCase();
  const tokens = g.split(/[\s,.;:!?]+/).filter((t) => t.length >= 2);

  const scored = CURATED_SOFTWARE_REGISTRY.map((entry) => {
    let score = 0;
    for (const cat of entry.categories) {
      if (g.includes(cat)) score += 35;
      else if (tokens.some((t) => cat.includes(t))) score += 16;
    }
    for (const alias of entry.aliases) {
      if (g.includes(alias)) score += 30;
    }
    const controlBonus =
      entry.controlRating.startsWith("A+")
        ? 12
        : entry.controlRating.startsWith("A ")
          ? 6
          : 0;
    const ramOk = ramGb >= entry.minRamGb;
    const taskFitScore = Math.min(
      99,
      Math.round((score > 0 ? entry.taskFitBase + score * 0.25 : entry.taskFitBase * 0.5) + controlBonus - (ramOk ? 0 : 20)),
    );
    return {
      ...entry,
      taskFitScore,
      hardwareFitNote: ramOk
        ? `Fits ${ramGb} GB RAM (min ${entry.minRamGb} GB)`
        : `Tight on ${ramGb} GB RAM (recommends ${entry.minRamGb} GB+)`,
      _relevance: score,
    };
  });

  scored.sort((a, b) => b._relevance - a._relevance || b.taskFitScore - a.taskFitScore);
  return scored.slice(0, 4).map(({ _relevance: _r, ...rest }) => rest);
}

export function resolveCuratedSoftware(query: string): SoftwareEntry | null {
  const q = query.trim().toLowerCase().replace(/^(install|download|get|setup)\s+/i, "").trim();
  if (!q) return null;
  for (const entry of CURATED_SOFTWARE_REGISTRY) {
    if (
      entry.name.toLowerCase() === q ||
      entry.id === q ||
      entry.aliases.some((a) => a === q)
    ) {
      return entry;
    }
  }
  for (const entry of CURATED_SOFTWARE_REGISTRY) {
    if (
      entry.name.toLowerCase().includes(q) ||
      q.includes(entry.id) ||
      entry.aliases.some((a) => a.includes(q) || q.includes(a))
    ) {
      return entry;
    }
  }
  return null;
}
