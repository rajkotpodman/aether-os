import assert from "node:assert/strict";
import test from "node:test";
import { classifyToolRisk } from "./agentSafety.ts";
import {
  buildCdpLaunchArgs,
  buildPadRunUri,
  buildUiVisionUrl,
  generatePadRobinScript,
  parseExtensionManifest,
} from "./browserAutomation.ts";

test("CDP launch argument builder produces valid Chrome/Edge --remote-debugging-port=9222 args and safe profile", () => {
  const chromeArgs = buildCdpLaunchArgs("chrome", {
    port: 9222,
    profileDir: "C:\\Users\\Test\\.aether-os\\browser-profiles\\chrome",
    startUrl: "https://github.com",
  });
  assert.ok(chromeArgs.includes("--remote-debugging-port=9222"));
  assert.ok(chromeArgs.includes("--remote-allow-origins=*"));
  assert.ok(chromeArgs.some((a) => a.startsWith("--user-data-dir=") && a.includes("chrome")));
  assert.ok(chromeArgs.includes("https://github.com"));

  const edgeArgs = buildCdpLaunchArgs("edge");
  assert.ok(edgeArgs.includes("--remote-debugging-port=9222"));
  assert.ok(edgeArgs.some((a) => a.startsWith("--user-data-dir=") && a.includes("edge")));
});

test("Extension manifest parser extracts name, version, ID, popup, and detects UI.Vision RPA", () => {
  const uiVision = parseExtensionManifest(
    {
      name: "UI.Vision RPA",
      version: "9.3.1",
      action: { default_popup: "ui.vision.html" },
    },
    "gcbalfbdmfieckjlnblleoemohcganoc",
  );
  assert.equal(uiVision.id, "gcbalfbdmfieckjlnblleoemohcganoc");
  assert.equal(uiVision.name, "UI.Vision RPA");
  assert.equal(uiVision.version, "9.3.1");
  assert.equal(uiVision.isUiVision, true);
  assert.equal(
    uiVision.popupUrl,
    "chrome-extension://gcbalfbdmfieckjlnblleoemohcganoc/ui.vision.html",
  );

  const macroUrl = buildUiVisionUrl("DailyScrape", "C:\\logs\\uivision.txt");
  assert.ok(macroUrl.includes("direct=1"));
  assert.ok(macroUrl.includes("macro=DailyScrape"));
});

test("PAD Robin Script generator produces structured PAD actions and encodes ms-powerautomate URIs", () => {
  const robin = generatePadRobinScript("Open Edge and click login", "https://portal.example.com");
  assert.ok(robin.includes("WebAutomation.LaunchEdge.LaunchEdge"));
  assert.ok(robin.includes("https://portal.example.com"));
  assert.ok(robin.includes("WebAutomation.Click.Click"));
  assert.ok(robin.includes("WebAutomation.CloseWebBrowser"));

  const uri = buildPadRunUri("Daily Invoice Sync");
  assert.equal(uri, "ms-powerautomate:/console/flow/run?workflowName=Daily%20Invoice%20Sync");
});

test("Safety classifier gates browser_cdp_action read-only ops as Tier 0 and mutating/PAD/Playwright/Scheduler as Tier 2", () => {
  const dom = classifyToolRisk("browser_cdp_action", { action: "extract_dom" });
  assert.equal(dom.tier, 0);
  assert.equal(dom.requiresApproval, false);

  const evalJs = classifyToolRisk("browser_cdp_action", { action: "evaluate_js", value: "document.body.click()" });
  assert.equal(evalJs.tier, 2);
  assert.equal(evalJs.requiresApproval, true);

  assert.equal(classifyToolRisk("microsoft_pad_run", { workflowName: "Sync" }).tier, 2);
  assert.equal(classifyToolRisk("microsoft_playwright_run", { name: "test" }).tier, 2);
  assert.equal(classifyToolRisk("scheduler_create", { name: "daily" }).tier, 2);
});
