import path from "node:path";

export type DebugBrowserKind = "chrome" | "edge";

export interface CdpLaunchOptions {
  port?: number;
  profileDir?: string;
  startUrl?: string;
}

export interface DetectedExtension {
  id: string;
  name: string;
  version: string;
  popupUrl?: string;
  isUiVision: boolean;
  manifestPath: string;
}

/**
 * Builds non-conflicting Chrome/Edge remote-debugging launch arguments with a
 * dedicated persistent AetherOS automation profile.
 */
export function buildCdpLaunchArgs(
  browser: DebugBrowserKind,
  opts: CdpLaunchOptions = {},
): string[] {
  const port = opts.port ?? 9222;
  const profileDir =
    opts.profileDir?.trim() ||
    path.join("aether-browser-profiles", browser);
  const args = [
    `--remote-debugging-port=${port}`,
    "--remote-allow-origins=*",
    `--user-data-dir=${profileDir}`,
    "--no-first-run",
    "--no-default-browser-check",
  ];
  if (opts.startUrl?.trim()) {
    args.push(opts.startUrl.trim());
  }
  return args;
}

const UI_VISION_KNOWN_IDS = new Set([
  "gcbalfbdmfieckjlnblleoemohcganoc", // Chrome Web Store UI.Vision RPA
  "kdopljjgfnphjdbjdbpajhflkchclgpo", // Edge Add-ons UI.Vision RPA
]);

/**
 * Safely parses a Chrome/Edge extension manifest.json object.
 */
export function parseExtensionManifest(
  rawManifest: Record<string, unknown>,
  extId: string,
  manifestPath = "",
): DetectedExtension {
  const rawName = typeof rawManifest.name === "string" ? rawManifest.name.trim() : extId;
  const name = rawName.startsWith("__MSG_") ? extId : rawName;
  const version = typeof rawManifest.version === "string" ? rawManifest.version : "0.0.0";
  const action =
    (rawManifest.action as Record<string, unknown> | undefined) ??
    (rawManifest.browser_action as Record<string, unknown> | undefined);
  const popup =
    action && typeof action.default_popup === "string"
      ? `chrome-extension://${extId}/${action.default_popup.replace(/^\/+/, "")}`
      : undefined;
  const isUiVision =
    UI_VISION_KNOWN_IDS.has(extId.toLowerCase()) ||
    /ui\.?vision/i.test(name) ||
    /kantu/i.test(name);

  return {
    id: extId,
    name,
    version,
    popupUrl: popup,
    isUiVision,
    manifestPath,
  };
}

export function buildUiVisionUrl(macroName: string, saveLogPath?: string): string {
  const params = new URLSearchParams();
  params.set("direct", "1");
  params.set("macro", macroName.trim());
  params.set("closeRPA", "0");
  if (saveLogPath?.trim()) {
    params.set("savelog", saveLogPath.trim());
  }
  return `ui.vision.html?${params.toString()}`;
}

/**
 * Generates a valid Microsoft Power Automate Desktop (PAD) Robin Script
 * for common web, Excel, and filesystem automation goals.
 */
export function generatePadRobinScript(
  goal: string,
  targetUrl = "https://example.com",
): string {
  const lower = goal.toLowerCase();
  const lines: string[] = [
    `# AetherOS Generated Power Automate Desktop (PAD) Robin Script`,
    `# Goal: ${goal.replace(/\r?\n/g, " ")}`,
    ``,
  ];

  if (lower.includes("chrome")) {
    lines.push(
      `WebAutomation.LaunchChrome.LaunchChrome Url: $'''${targetUrl}''' WindowState: WebAutomation.BrowserWindowState.Normal ClearCache: False ClearCookies: False WaitForPageToLoadTimeout: 60 Timeout: 60 BrowserInstance=> Browser`,
    );
  } else {
    lines.push(
      `WebAutomation.LaunchEdge.LaunchEdge Url: $'''${targetUrl}''' WindowState: WebAutomation.BrowserWindowState.Normal ClearCache: False ClearCookies: False WaitForPageToLoadTimeout: 60 Timeout: 60 BrowserInstance=> Browser`,
    );
  }

  if (lower.includes("excel") || lower.includes("csv")) {
    lines.push(
      `Excel.LaunchExcel.LaunchUnderExistingProcess Visible: True Instance=> ExcelInstance`,
      `Excel.ReadFromExcel.ReadAllCells Instance: ExcelInstance ReadAsText: False FirstLineIsHeader: True RangeValue=> ExcelData`,
      `LOOP FOREACH CurrentRow IN ExcelData`,
      `    WebAutomation.PopulateTextField.PopulateTextField BrowserInstance: Browser Control: appmask['InputField'] Text: CurrentRow['Value'] Mode: WebAutomation.PopulateTextMode.Replace UnfocusAfterPopulate: True WaitForPageToLoadTimeout: 60`,
      `END`,
    );
  } else {
    lines.push(
      `WebAutomation.Click.Click BrowserInstance: Browser Control: appmask['PrimaryAction'] ClickType: WebAutomation.ClickType.LeftClick MouseClickPositioning: WebAutomation.MouseClickPositioning.Center WaitForPageToLoadTimeout: 60`,
    );
  }

  if (lower.includes("file") || lower.includes("save") || lower.includes("log")) {
    lines.push(
      `File.WriteText File: $'''%USERPROFILE%\\\\Downloads\\\\aether_pad_output.txt''' TextToWrite: $'''Completed: ${goal.replace(/'/g, "''")}''' AppendNewLine: True IfFileExists: File.IfFileExists.Append Encoding: File.FileEncoding.UTF8`,
    );
  }

  lines.push(`WebAutomation.CloseWebBrowser BrowserInstance: Browser`);
  return lines.join("\n");
}

export function buildPadRunUri(workflowName: string): string {
  return `ms-powerautomate:/console/flow/run?workflowName=${encodeURIComponent(workflowName.trim())}`;
}
