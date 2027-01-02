import assert from "node:assert/strict";
import test from "node:test";
import { PROVIDER_PRESETS } from "./customProviders.ts";
import {
  createEmptyRegistry,
  evaluatePollStep,
  executeFallbackChain,
  exportConfigPack,
  extractByDotPath,
  getAllCategories,
  importConfigPack,
  renderJsonTemplate,
} from "./customRegistry.ts";

test("Creating unlimited custom categories & verifying Preset-to-Protocol auto-sync", () => {
  const reg = createEmptyRegistry();
  reg.customCategories.push(
    {
      id: "music_gen",
      name: "Music Generation",
      shortLabel: "Music Gen",
      description: "AI Music",
      icon: "music",
      inputType: "text",
      outputType: "audio",
    },
    {
      id: "3d_gen",
      name: "3D Generation",
      shortLabel: "3D Gen",
      description: "AI 3D",
      icon: "box",
      inputType: "text",
      outputType: "file",
    },
  );
  const all = getAllCategories(reg);
  assert.equal(all.length, 10);
  assert.ok(all.some((c) => c.id === "music_gen"));
  assert.ok(all.some((c) => c.id === "3d_gen"));

  const openai = PROVIDER_PRESETS.find((p) => p.id === "openai")!;
  const anthropic = PROVIDER_PRESETS.find((p) => p.id === "anthropic")!;
  assert.equal(openai.protocol, "openai_compatible");
  assert.equal(anthropic.protocol, "anthropic");
});

test("JSON template substitution, dot-path extraction, and async polling state machine", () => {
  const rendered = renderJsonTemplate(
    '{"model":"{{model}}","prompt":"{{prompt}}","lang":"{{language}}"}',
    { model: "runway-gen3", prompt: 'A "cyber" city', language: "en" },
  ) as { model: string; prompt: string; lang: string };
  assert.equal(rendered.model, "runway-gen3");
  assert.equal(rendered.prompt, 'A "cyber" city');
  assert.equal(rendered.lang, "en");

  const sampleResp = { data: [{ url: "https://cdn.example.com/out.mp4" }], status: "completed" };
  assert.equal(extractByDotPath(sampleResp, "data.0.url"), "https://cdn.example.com/out.mp4");

  const pollCfg = {
    statusPath: "status",
    doneValues: ["succeeded", "completed"],
    failValues: ["failed", "error"],
  };
  assert.equal(evaluatePollStep({ status: "pending" }, pollCfg), "pending");
  assert.equal(evaluatePollStep({ status: "running" }, pollCfg), "pending");
  assert.equal(evaluatePollStep({ status: "succeeded" }, pollCfg), "done");
  assert.equal(evaluatePollStep({ status: "failed" }, pollCfg), "failed");
});

test("Priority Fallback Chain fails over from #1 (429) to #2 (success)", async () => {
  const chain = [
    { id: "e1", kind: "custom_api" as const, targetId: "p1", label: "Primary 429", enabled: true },
    { id: "e2", kind: "gradio" as const, targetId: "g1", label: "Backup Gradio", enabled: true },
  ];
  const res = await executeFallbackChain(chain, async (entry) => {
    if (entry.id === "e1") return { ok: false, status: 429, error: "Rate limited" };
    return { ok: true, status: 200, data: "Fallback succeeded" };
  });
  assert.equal(res.ok, true);
  assert.equal(res.providerUsed?.id, "e2");
  assert.equal(res.data, "Fallback succeeded");
  assert.equal(res.fallbackAttempts.length, 2);
  assert.equal(res.fallbackAttempts[0].status, 429);
});

test("Safe .aetherpack.json Export strips all secrets and Import merges without overwriting keys", () => {
  const reg = createEmptyRegistry();
  reg.customCategories.push({
    id: "lip_sync",
    name: "Lip Sync",
    shortLabel: "Lip Sync",
    description: "Sync video",
    icon: "video",
    inputType: "video",
    outputType: "video",
  });

  const providers = {
    profiles: [
      {
        id: "prof-1",
        name: "My Gemini",
        presetId: "gemini",
        category: "assistant",
        categories: ["assistant"],
        protocol: "openai_compatible" as const,
        baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
        apiKey: "AIzaSySuperSecretToken1234567890",
        modelId: "gemini-2.5-flash",
        authHeaderStyle: "bearer" as const,
        extraHeaders: { Authorization: "Bearer secret-token", "X-Custom": "safe" },
        updatedAt: new Date().toISOString(),
      },
    ],
    activeByCategory: { assistant: "prof-1" },
  };

  const pack = exportConfigPack(reg, providers);
  assert.equal(pack.secretsStripped, true);
  const serialized = JSON.stringify(pack);
  assert.ok(!serialized.includes("AIzaSySuperSecretToken1234567890"));
  assert.ok(!serialized.includes("secret-token"));
  assert.equal(pack.customProfiles[0].apiKey, "");

  // Import into existing store that already has prof-1 with a local key -> must NOT overwrite existing key
  const imported = importConfigPack(createEmptyRegistry(), providers, pack);
  assert.equal(imported.providers.profiles[0].apiKey, "AIzaSySuperSecretToken1234567890");
  assert.equal(imported.registry.customCategories.length, 1);
});
