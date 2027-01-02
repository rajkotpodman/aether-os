import assert from "node:assert/strict";
import test from "node:test";
import {
  parseGradioInfo,
  parseGradioSseEvents,
  resolveGradioHost,
} from "./gradioConnector.ts";
import {
  buildTeachOnceOverlayScript,
  DEFAULT_WEB_AI_TEMPLATES,
  detectWebAiHandoff,
} from "./webAiConnector.ts";

test("Web-AI connector templates, Teach Once script, and login/captcha handoff detection", () => {
  assert.ok(DEFAULT_WEB_AI_TEMPLATES.length >= 7);
  assert.ok(DEFAULT_WEB_AI_TEMPLATES.some((t) => t.id === "webai-chatgpt"));

  const script = buildTeachOnceOverlayScript();
  assert.ok(script.includes("__aetherTeachResult"));
  assert.ok(script.includes("Prompt".toUpperCase()));

  const captcha = detectWebAiHandoff("Please verify you are human - Cloudflare Turnstile", true);
  assert.equal(captcha.handoffRequired, true);

  const missingPrompt = detectWebAiHandoff("Welcome to AI Chat", false);
  assert.equal(missingPrompt.handoffRequired, true);

  const ready = detectWebAiHandoff("How can I help you today?", true);
  assert.equal(ready.handoffRequired, false);
});

test("Gradio Space URL resolver, /gradio_api/info parser, and SSE complete parser", () => {
  assert.equal(
    resolveGradioHost("https://huggingface.co/spaces/black-forest-labs/FLUX.1-schnell"),
    "https://black-forest-labs-flux-1-schnell.hf.space",
  );
  assert.equal(
    resolveGradioHost("owner/my-space", { host: "https://custom-host.hf.space/" }),
    "https://custom-host.hf.space",
  );

  const endpoints = parseGradioInfo({
    named_endpoints: {
      "/predict": {
        parameters: [
          { parameter_name: "prompt", type: { type: "string" }, parameter_default: "" },
        ],
      },
    },
  });
  assert.equal(endpoints.length, 1);
  assert.equal(endpoints[0].name, "/predict");
  assert.equal(endpoints[0].parameters[0].name, "prompt");

  const sse = [
    "event: generating",
    'data: ["working"]',
    "",
    "event: complete",
    'data: [{"url":"https://space.hf.space/file=out.png"},"Done"]',
    "",
  ].join("\n");
  const parsed = parseGradioSseEvents(sse);
  assert.equal(parsed.status, "complete");
  assert.deepEqual(parsed.mediaUrls, ["https://space.hf.space/file=out.png"]);
  assert.equal(parsed.textOutput, "Done");
});
