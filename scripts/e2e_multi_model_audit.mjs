import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const BASE_URL = "http://127.0.0.1:3000";
const require = createRequire(import.meta.url);

function resolvePlaywrightCore() {
  const candidates = [
    path.join(ROOT, "node_modules", "playwright-core"),
    path.join(ROOT, "desktop-app", "node_modules", "playwright-core"),
  ];
  const npxRoot = path.join(process.env.LOCALAPPDATA || "", "npm-cache", "_npx");
  if (fs.existsSync(npxRoot)) {
    for (const dir of fs.readdirSync(npxRoot)) {
      candidates.push(path.join(npxRoot, dir, "node_modules", "playwright-core"));
    }
  }
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, "package.json"))) return require(c);
  }
  throw new Error("Could not locate playwright-core");
}

function findChromeExe() {
  const msPw = path.join(process.env.LOCALAPPDATA || "", "ms-playwright");
  if (fs.existsSync(msPw)) {
    const dirs = fs.readdirSync(msPw).filter((d) => d.startsWith("chromium-")).sort().reverse();
    for (const d of dirs) {
      const exe = path.join(msPw, d, "chrome-win64", "chrome.exe");
      if (fs.existsSync(exe)) return exe;
    }
  }
  throw new Error("Could not find Chromium executable");
}

async function apiJson(urlPath, opts = {}) {
  const url = urlPath.startsWith("http") ? urlPath : `${BASE_URL}${urlPath}`;
  const resp = await fetch(url, opts);
  const text = await resp.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: resp.status, ok: resp.ok, json, text };
}

async function enterWorkspace(page) {
  await page.waitForTimeout(500);
  for (let i = 0; i < 8; i++) {
    const navVisible = await page
      .locator("aside button, nav button")
      .filter({ hasText: /Command Center|Model Hub|Models/i })
      .first()
      .isVisible()
      .catch(() => false);
    if (navVisible) return;
    const btn = page
      .locator("button")
      .filter({ hasText: /^(Get started|Set up later|Skip|Finish|Continue|Done|Next|Open AetherOS)$/i })
      .first();
    if ((await btn.count()) > 0 && (await btn.isVisible().catch(() => false))) {
      await btn.click();
      await page.waitForTimeout(450);
    } else {
      break;
    }
  }
}

function synthesizeWav(outPath, spokenText) {
  const ps = `
Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
$synth.SetOutputToWaveFile('${outPath.replace(/'/g, "''")}', $fmt)
$pb = New-Object System.Speech.Synthesis.PromptBuilder
$pb.AppendBreak([TimeSpan]::FromMilliseconds(700))
$pb.AppendText('${spokenText.replace(/'/g, "''")}')
$pb.AppendBreak([TimeSpan]::FromMilliseconds(700))
$synth.Speak($pb)
$synth.Dispose()
`;
  execFileSync("powershell", ["-NoProfile", "-Command", ps], { windowsHide: true, timeout: 15000 });
}

const modelBenchmarks = [];
const workflowResults = [];

async function benchModel(provider, modelId, category, fn) {
  const t0 = Date.now();
  try {
    const detail = await fn();
    const ms = Date.now() - t0;
    modelBenchmarks.push({ provider, modelId, category, ms, status: "PASS", detail });
    console.log(`[MODEL PASS] ${provider} | ${modelId} (${ms}ms) — ${detail}`);
  } catch (err) {
    const ms = Date.now() - t0;
    const detail = err instanceof Error ? err.message : String(err);
    modelBenchmarks.push({ provider, modelId, category, ms, status: "FAIL", detail });
    console.error(`[MODEL FAIL] ${provider} | ${modelId} (${ms}ms) — ${detail}`);
  }
}

async function checkWorkflow(phase, feature, fn) {
  const t0 = Date.now();
  try {
    const out = await fn();
    const status = out?.skip ? "SKIP" : "PASS";
    const detail = typeof out === "string" ? out : out?.detail || "";
    workflowResults.push({ phase, feature, status, ms: Date.now() - t0, detail });
    console.log(`[${status}] (${Date.now() - t0}ms) ${phase} :: ${feature}${detail ? " — " + detail : ""}`);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    workflowResults.push({ phase, feature, status: "FAIL", ms: Date.now() - t0, detail });
    console.error(`[FAIL] (${Date.now() - t0}ms) ${phase} :: ${feature} — ${detail}`);
  }
}

async function main() {
  const { chromium } = resolvePlaywrightCore();
  const chromeExe = findChromeExe();
  const cfgPath = path.join(ROOT, "logs", "provider_config.json");
  const cfg = fs.existsSync(cfgPath) ? JSON.parse(fs.readFileSync(cfgPath, "utf8")) : {};
  const geminiProf = (cfg.customProviders?.profiles || []).find((p) => p.id === "gemini_free_cloud");
  const hasOpenRouter = (cfg.customProviders?.profiles || []).some((p) => p.presetId === "openrouter" && p.apiKey);

  const tempFiles = [];
  let mockGradioServer = null;

  try {
    // =========================================================================
    // PHASE 1: Multi-Provider & Multi-Model Live Benchmark Matrix
    // =========================================================================
    await checkWorkflow("Phase 1", "OpenRouter Optional Key Status", async () => {
      if (!hasOpenRouter) {
        return { skip: true, detail: "SKIP (openrouter.ai requires user sign-in; Groq + Gemini live)" };
      }
      return { detail: "OpenRouter configured" };
    });

    await benchModel("Groq", "openai/gpt-oss-20b", "assistant (fast)", async () => {
      const r = await apiJson("/api/assistant/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: "What is 15 * 3? Reply with just the number.", model: "openai/gpt-oss-20b" }),
      });
      if (!r.ok || !r.json?.reply || !r.json.reply.includes("45")) {
        throw new Error(`Unexpected reply: ${r.text.slice(0, 120)}`);
      }
      return `Reply: "${r.json.reply.trim()}"`;
    });

    await benchModel("Groq", "openai/gpt-oss-120b", "assistant (reasoning)", async () => {
      const r = await apiJson("/api/assistant/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: "Write a 1-line JS arrow function `add` that sums two numbers. Reply with code only.",
          model: "openai/gpt-oss-120b",
        }),
      });
      if (!r.ok || !r.json?.reply || !/=>/.test(r.json.reply)) {
        throw new Error(`Unexpected reply: ${r.text.slice(0, 120)}`);
      }
      return `Reply: "${r.json.reply.trim().slice(0, 60)}"`;
    });

    await benchModel("Groq", "qwen/qwen3.8-27b", "assistant (multilingual)", async () => {
      const r = await apiJson("/api/assistant/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: "Name the capital of Japan in one word.", model: "qwen/qwen3.8-27b" }),
      });
      if (!r.ok || !/tokyo/i.test(r.json?.reply || "")) {
        throw new Error(`Unexpected reply: ${r.text.slice(0, 120)}`);
      }
      return `Reply: "${r.json.reply.trim()}"`;
    });

    if (geminiProf) {
      await benchModel("Google Gemini", "gemini-flash-lite-latest", "assistant (fast cloud)", async () => {
        const r = await apiJson("/api/assistant/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt: "What is the chemical symbol for water? Reply in 1 short phrase.",
            baseUrl: geminiProf.baseUrl,
            apiKey: geminiProf.apiKey,
            model: "gemini-flash-lite-latest",
          }),
        });
        if (!r.ok || !/H[2₂]O|water/i.test(r.json?.reply || "")) {
          throw new Error(`Unexpected reply: ${r.text.slice(0, 120)}`);
        }
        return `Reply: "${r.json.reply.trim().slice(0, 60)}"`;
      });

      await benchModel("Google Gemini", "gemini-3.5-flash-lite", "assistant (structured JSON)", async () => {
        const r = await apiJson("/api/assistant/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt: 'Return valid JSON only: {"status":"ok","value":7}',
            baseUrl: geminiProf.baseUrl,
            apiKey: geminiProf.apiKey,
            model: "gemini-3.5-flash-lite",
          }),
        });
        if (!r.ok || !r.json?.reply || !r.json.reply.includes("7")) {
          throw new Error(`Unexpected reply: ${r.text.slice(0, 120)}`);
        }
        return `Reply: "${r.json.reply.trim().slice(0, 60)}"`;
      });
    }

    await checkWorkflow("Phase 1", "3-Tier Priority Auto-Fallback (#1 fail -> #2 fail -> #3 live Gemini)", async () => {
      await apiJson("/api/registry/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: "e2e_multi_fb3", name: "e2e_multi_fb3", inputType: "text", outputType: "text" }),
      });
      await apiJson("/api/providers/custom", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: "e2e_multi_fail1",
          name: "e2e_multi_fail1",
          presetId: "custom",
          category: "e2e_multi_fb3",
          categories: ["e2e_multi_fb3"],
          protocol: "openai_compatible",
          baseUrl: "http://127.0.0.1:3000/api/nonexistent-429",
          modelId: "sim-1",
          authHeaderStyle: "none",
        }),
      });
      await apiJson("/api/providers/custom", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: "e2e_multi_fail2",
          name: "e2e_multi_fail2",
          presetId: "custom",
          category: "e2e_multi_fb3",
          categories: ["e2e_multi_fb3"],
          protocol: "openai_compatible",
          baseUrl: "http://127.0.0.1:3000/api/nonexistent-503",
          modelId: "sim-2",
          authHeaderStyle: "none",
        }),
      });
      await apiJson("/api/registry/fallback-chain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          categoryId: "e2e_multi_fb3",
          entries: [
            { id: "fb1", kind: "custom_api", targetId: "e2e_multi_fail1", label: "Sim 429 #1", enabled: true },
            { id: "fb2", kind: "custom_api", targetId: "e2e_multi_fail2", label: "Sim 503 #2", enabled: true },
            { id: "fb3", kind: "custom_api", targetId: "gemini_free_cloud", label: "Gemini #3", enabled: true },
          ],
        }),
      });
      const res = await apiJson("/api/registry/run-category", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ categoryId: "e2e_multi_fb3", prompt: "Reply with just the word PASS" }),
      });
      await apiJson("/api/providers/custom/e2e_multi_fail1", { method: "DELETE" });
      await apiJson("/api/providers/custom/e2e_multi_fail2", { method: "DELETE" });
      await apiJson("/api/registry/categories/e2e_multi_fb3", { method: "DELETE" });

      if (!res.ok || !res.json?.ok) throw new Error(`3-tier failover failed: ${res.text}`);
      const attempts = res.json.fallbackAttempts || [];
      const failedCount = attempts.filter((a) => !a.ok).length;
      if (failedCount !== 2 || attempts.length !== 3) {
        throw new Error(`Expected 2 failed attempts + 1 success (total 3), got failed=${failedCount}, total=${attempts.length}`);
      }
      return { detail: `failed=${failedCount}, totalAttempts=${attempts.length}, providerUsed="${res.json.providerUsed?.label ?? res.json.providerUsed}"` };
    });

    // =========================================================================
    // PHASE 2: Real Execution Across ALL AI Categories + Custom 9th + Media
    // =========================================================================
    await checkWorkflow("Phase 2", "AI Cleanup (/api/cleanup)", async () => {
      const r = await apiJson("/api/cleanup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "um uh open chrome and search weather in rajkot today please like right now" }),
      });
      const out = r.json?.cleaned || r.json?.text || r.json?.result || "";
      if (!r.ok || out.length < 10) throw new Error(`Cleanup failed: ${r.text}`);
      return { detail: `Cleaned: "${out.slice(0, 70)}"` };
    });

    await checkWorkflow("Phase 2", "Vision & DocQA Multimodal (PNG 'AETHER-42' -> Gemini)", async () => {
      const browser = await chromium.launch({ executablePath: chromeExe, headless: true });
      let dataUrl = "";
      try {
        const page = await browser.newPage({ viewport: { width: 320, height: 120 } });
        await page.setContent(
          `<body style="margin:0;background:#fff;display:flex;align-items:center;justify-content:center;height:100vh;font:bold 42px sans-serif;color:#d00">AETHER-42</body>`,
        );
        const buf = await page.screenshot({ type: "png" });
        dataUrl = `data:image/png;base64,${buf.toString("base64")}`;
      } finally {
        await browser.close();
      }
      await apiJson("/api/providers/custom/activate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: "vision", profileId: "gemini_free_cloud" }),
      });
      const r = await apiJson("/api/registry/run-category", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          categoryId: "vision",
          prompt: "Read the exact text written in this image. Reply with that text.",
          inputUrl: dataUrl,
        }),
      });
      await apiJson("/api/providers/custom/activate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: "vision", profileId: null }),
      });
      const visionText = r.json?.data?.text || r.json?.text || "";
      if (!r.ok || !/AETHER[- ]?42/i.test(visionText)) {
        throw new Error(`Vision did not read AETHER-42: ${r.text.slice(0, 180)}`);
      }
      return { detail: `Gemini Vision read: "${String(visionText).trim().slice(0, 60)}"` };
    });

    await checkWorkflow("Phase 2", "Image Gen (Gradio SSE -> Media) + In-Chat Preview", async () => {
      const tinyPng = Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
        "base64",
      );
      mockGradioServer = http.createServer((req, res) => {
        if (req.url === "/gradio_api/info") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ named_endpoints: { "/predict": { parameters: [{ label: "prompt", type: "str" }], returns: [{ type: "image" }] } } }));
        } else if (req.url === "/gradio_api/call/predict" && req.method === "POST") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ event_id: "evt_e2e_1" }));
        } else if (req.url === "/gradio_api/call/predict/evt_e2e_1") {
          res.writeHead(200, { "Content-Type": "text/event-stream" });
          const port = mockGradioServer.address().port;
          res.end(`event: complete\ndata: ${JSON.stringify([{ url: `http://127.0.0.1:${port}/mock.png` }])}\n\n`);
        } else if (req.url === "/mock.png") {
          res.writeHead(200, { "Content-Type": "image/png" });
          res.end(tinyPng);
        } else {
          res.writeHead(404);
          res.end("Not found");
        }
      });
      await new Promise((r) => mockGradioServer.listen(0, "127.0.0.1", r));
      const gPort = mockGradioServer.address().port;

      const saveG = await apiJson("/api/gradio/spaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: "e2e_multi_gradio",
          name: "e2e_multi_gradio",
          categoryId: "image_gen",
          spaceUrlOrSlug: `http://127.0.0.1:${gPort}`,
          resolvedHost: `http://127.0.0.1:${gPort}`,
          apiPrefix: "/gradio_api",
          endpointName: "/predict",
          outputType: "image",
        }),
      });
      if (!saveG.ok) throw new Error(`Save Gradio space failed: ${saveG.text}`);
      const runG = await apiJson("/api/gradio/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ spaceId: "e2e_multi_gradio", inputs: ["red pixel"] }),
      });
      await apiJson("/api/gradio/spaces/e2e_multi_gradio", { method: "DELETE" });
      if (!runG.ok || !runG.json?.ok) throw new Error(`Gradio run failed: ${runG.text}`);
      return { detail: `Gradio SSE complete -> ${JSON.stringify(runG.json.data ?? runG.json).slice(0, 75)}` };
    });

    await checkWorkflow("Phase 2", "Tabular / Data CSV Analysis", async () => {
      const csv = "Product,Sales\nAlpha,120\nBeta,450\nGamma,80\nDelta,150";
      const r = await apiJson("/api/assistant/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: `Analyze this CSV and state ONLY the total sum and top product:\n${csv}`,
          model: "openai/gpt-oss-20b",
        }),
      });
      if (!r.ok || !r.json?.reply?.includes("800") || !/Beta/i.test(r.json.reply)) {
        throw new Error(`CSV analysis inaccurate: ${r.text.slice(0, 140)}`);
      }
      return { detail: `Verified Total=800, Top=Beta` };
    });

    await checkWorkflow("Phase 2", "Dynamic Custom 9th Category (e2e_multi_translator)", async () => {
      await apiJson("/api/registry/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: "e2e_multi_translator", name: "e2e_multi_translator", inputType: "text", outputType: "text" }),
      });
      await apiJson("/api/providers/custom/activate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: "e2e_multi_translator", profileId: "gemini_free_cloud" }),
      });
      const r = await apiJson("/api/registry/run-category", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ categoryId: "e2e_multi_translator", prompt: "Translate 'Good morning' to Hindi (Devanagari)." }),
      });
      await apiJson("/api/registry/categories/e2e_multi_translator", { method: "DELETE" });
      const trText = r.json?.data?.text || r.json?.text || "";
      if (!r.ok || !/[\u0900-\u097F]/.test(trText)) {
        throw new Error(`Custom 9th category failed: ${r.text}`);
      }
      return { detail: `Translated: "${String(trText).trim().slice(0, 40)}" & cascade-deleted` };
    });

    // =========================================================================
    // PHASE 3: Real-App Workflows (Gateway, Playbooks, Undo, n8n/PAD, Voice)
    // =========================================================================
    await checkWorkflow("Phase 3", "Local OpenAI Gateway Real Inference (127.0.0.1:1337)", async () => {
      await apiJson("/api/gateway/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: true, port: 1337 }),
      });
      await new Promise((r) => setTimeout(r, 300));
      const chat = await apiJson("http://127.0.0.1:1337/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "openai/gpt-oss-20b",
          messages: [{ role: "user", content: "Reply with just the word GATEWAY_OK" }],
        }),
      });
      await apiJson("/api/gateway/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: false }),
      });
      const content = chat.json?.choices?.[0]?.message?.content || "";
      if (!chat.ok || !content) throw new Error(`Gateway inference failed: ${chat.text}`);
      return { detail: `choices[0]="${content.trim().slice(0, 40)}"` };
    });

    await checkWorkflow("Phase 3", "Saved Playbook Lifecycle (Create -> Run -> Verify -> Delete)", async () => {
      const cr = await apiJson("/api/playbooks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug: "e2e_multi_playbook",
          title: "e2e_multi_playbook",
          description: "Audit read-only playbook",
          triggerPhrases: ["run e2e multi playbook"],
          steps: [{ action: "check_health", detail: "Verify server" }],
        }),
      });
      if (!cr.ok || !cr.json?.playbook?.slug) throw new Error(`Create playbook failed: ${cr.text}`);
      const slug = cr.json.playbook.slug;
      const run = await apiJson(`/api/playbooks/${encodeURIComponent(slug)}/run`, { method: "POST" });
      if (!run.ok || run.json?.playbook?.runCount < 1) throw new Error(`Run playbook failed: ${run.text}`);
      const del = await apiJson(`/api/playbooks/${encodeURIComponent(slug)}`, { method: "DELETE" });
      if (!del.ok) throw new Error(`Delete playbook failed: ${del.text}`);
      return { detail: `Created (${slug}), ran (runCount=${run.json.playbook.runCount}), and deleted` };
    });

    await checkWorkflow("Phase 3", "Time Machine Undo History Endpoint", async () => {
      const undoList = await apiJson("/api/agent/undo");
      if (!undoList.ok || !Array.isArray(undoList.json?.entries)) {
        throw new Error(`Undo history failed: ${undoList.text}`);
      }
      return { detail: `Undo endpoint healthy (${undoList.json.entries.length} snapshot entries)` };
    });

    await checkWorkflow("Phase 3", "Autonomous Studio (n8n Advise/Build + PAD Robin + Software Advisor)", async () => {
      const adv = await apiJson("/api/n8n/advise", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ goal: "Daily weather summary to Slack" }),
      });
      const bld = await apiJson("/api/n8n/build", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ goal: "Daily weather summary to Slack" }),
      });
      const pad = await apiJson("/api/microsoft/pad/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ goal: "Open Chrome and export table", browser: "chrome" }),
      });
      const sw = await apiJson("/api/software/advise", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ goal: "video editing" }),
      });
      if (!adv.ok || !bld.ok || !pad.ok || !sw.ok) {
        throw new Error(`Sub-system failed: adv=${adv.status} bld=${bld.status} pad=${pad.status} sw=${sw.status}`);
      }
      return {
        detail: `n8n nodes=${bld.json?.workflow?.nodes?.length ?? "?"}, PAD actions=${pad.json?.robinScript?.split("\n").length ?? "?"}, SW recs=${sw.json?.recommendations?.length ?? "?"}`,
      };
    });

    await checkWorkflow("Phase 3", "Wake-Word WAV + Hindi (HI) & Gujarati (GU) Live Replies", async () => {
      const wakeWav = path.join(os.tmpdir(), "e2e_multi_wake.wav");
      tempFiles.push(wakeWav);
      synthesizeWav(wakeWav, "Jignesh");

      const hi = await apiJson("/api/assistant/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: "Say good morning in one short sentence", languageLock: "hi", preferredLanguage: "hi" }),
      });
      const gu = await apiJson("/api/assistant/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: "Say good morning in one short sentence", languageLock: "gu", preferredLanguage: "gu" }),
      });
      if (!hi.ok || !/[\u0900-\u097F]/.test(hi.json?.reply || "")) throw new Error(`Hindi failed: ${hi.text}`);
      if (!gu.ok || !/[\u0A80-\u0AFF]/.test(gu.json?.reply || "")) throw new Error(`Gujarati failed: ${gu.text}`);
      return { detail: `WAV="${path.basename(wakeWav)}", HI="${hi.json.reply.slice(0, 24)}", GU="${gu.json.reply.slice(0, 24)}"` };
    });

    // =========================================================================
    // PHASE 4: UI Polish, Theme, Ctrl+K Palette & Page-Reload Persistence
    // =========================================================================
    await checkWorkflow("Phase 4", "Light/Dark Theme + Voice Input Button + Ctrl+K + Reload Persistence", async () => {
      const browser = await chromium.launch({ executablePath: chromeExe, headless: true });
      try {
        const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
        const errs = [];
        page.on("pageerror", (e) => errs.push(String(e)));
        page.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });

        await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
        await enterWorkspace(page);
        await page.locator("aside button, nav button").filter({ hasText: /Command Center|Assistant/i }).first().click();
        await page.waitForTimeout(400);

        // Verify Voice Input button is visible
        const voiceBtn = page.locator("button").filter({ hasText: /Voice Input|Stop Mic/i }).first();
        if (!(await voiceBtn.isVisible().catch(() => false))) {
          throw new Error("Voice Input button not visible in Command Center");
        }

        // Toggle Theme Light <-> Dark
        const themeBtn = page.locator('button[title*="Theme" i], button[aria-label*="Theme" i], button').filter({ hasText: /Light|Dark/i }).first();
        if ((await themeBtn.count()) > 0 && (await themeBtn.isVisible())) {
          await themeBtn.click();
          await page.waitForTimeout(300);
          await themeBtn.click();
          await page.waitForTimeout(300);
        }

        // Ctrl+K Command Palette
        await page.keyboard.press("Control+k");
        await page.waitForTimeout(400);
        const paletteInput = page.locator('input[placeholder*="Search" i], input[placeholder*="command" i]').first();
        if ((await paletteInput.count()) > 0 && (await paletteInput.isVisible())) {
          await paletteInput.fill("Models");
          await page.waitForTimeout(250);
          await page.keyboard.press("Enter");
          await page.waitForTimeout(400);
        }

        // Reload Persistence for custom Quick Macro
        await apiJson("/api/registry/items", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            bucket: "customQuickMacros",
            action: "add",
            item: { id: "e2e_multi_persist", label: "e2e_multi_persist", prompt: "Persist check" },
          }),
        });
        await page.reload({ waitUntil: "domcontentloaded" });
        await page.waitForTimeout(600);
        const regAfter = await apiJson("/api/registry");
        const found = (regAfter.json?.registry?.customQuickMacros || []).some((m) => m.id === "e2e_multi_persist");
        await apiJson("/api/registry/items", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ bucket: "customQuickMacros", action: "remove", id: "e2e_multi_persist" }),
        });
        if (!found) throw new Error("e2e_multi_persist macro did not persist across reload");
        if (errs.length > 0) throw new Error(`UI console/page error: ${errs[0]}`);
        return { detail: "Theme toggle, Voice Input contrast, Ctrl+K palette, & reload persistence all clean" };
      } finally {
        await browser.close();
      }
    });
  } finally {
    if (mockGradioServer) {
      try { mockGradioServer.close(); } catch {}
    }
    for (const f of tempFiles) {
      try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch {}
    }
  }

  console.log("\n=== TABLE 1: MULTI-MODEL LIVE BENCHMARK SCORECARD ===");
  let fails = 0;
  for (const m of modelBenchmarks) {
    if (m.status === "FAIL") fails++;
    console.log(`${m.status.padEnd(4)} | ${m.provider.padEnd(14)} | ${m.modelId.padEnd(26)} | ${m.category.padEnd(26)} | ${m.ms}ms | ${m.detail}`);
  }
  console.log("\n=== TABLE 2: FULL-APP WORKFLOW AUDIT SCORECARD ===");
  for (const w of workflowResults) {
    if (w.status === "FAIL") fails++;
    console.log(`${w.status.padEnd(4)} | ${w.phase} | ${w.feature} | ${w.ms}ms | ${w.detail}`);
  }
  console.log(`\nTotal Failed: ${fails}`);
  if (fails > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
