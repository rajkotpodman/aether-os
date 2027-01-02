import assert from "node:assert/strict";
import test from "node:test";
import { redactSecrets } from "./agentSafety.ts";
import {
  AI_CATEGORIES,
  activateProfileInStore,
  buildProviderEndpoint,
  buildProviderHeaders,
  deleteProfileFromStore,
  maskProviderProfile,
  upsertProfileInStore,
  type CustomProvidersStore,
} from "./customProviders.ts";

test("All 8 AI categories can store, validate, and activate custom online profiles independently", () => {
  let store: CustomProvidersStore = { profiles: [], activeByCategory: {} };
  assert.equal(AI_CATEGORIES.length, 8);

  for (const cat of AI_CATEGORIES) {
    const res = upsertProfileInStore(store, {
      name: `My ${cat.shortLabel} API`,
      category: cat.id,
      baseUrl: "https://api.example.com/v1",
      apiKey: `sk-test-secret-${cat.id}-1234567890`,
      modelId: `model-${cat.id}`,
      protocol: "openai_compatible",
    });
    store = activateProfileInStore(res.store, cat.id, res.saved.id);
    assert.equal(store.activeByCategory[cat.id], res.saved.id);
  }

  assert.equal(store.profiles.length, 8);
  const firstId = store.profiles[0].id;
  const afterDelete = deleteProfileFromStore(store, firstId);
  assert.equal(afterDelete.profiles.length, 7);
});

test("Request builder generates valid headers & URLs for OpenAI, Anthropic, fal.ai, and Replicate", () => {
  const oaHeaders = buildProviderHeaders({
    protocol: "openai_compatible",
    apiKey: "AIzaSyTestGeminiKey12345",
    authHeaderStyle: "bearer",
  });
  assert.equal(oaHeaders.Authorization, "Bearer AIzaSyTestGeminiKey12345");
  assert.equal(
    buildProviderEndpoint(
      { protocol: "openai_compatible", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai/", modelId: "gemini-2.5-flash" },
      "chat",
    ),
    "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
  );

  const antHeaders = buildProviderHeaders({
    protocol: "anthropic",
    apiKey: "sk-ant-test-key",
    authHeaderStyle: "x-api-key",
  });
  assert.equal(antHeaders["x-api-key"], "sk-ant-test-key");
  assert.equal(antHeaders["anthropic-version"], "2023-06-01");
  assert.equal(
    buildProviderEndpoint(
      { protocol: "anthropic", baseUrl: "https://api.anthropic.com/v1", modelId: "claude-sonnet-4-20250514" },
      "chat",
    ),
    "https://api.anthropic.com/v1/messages",
  );

  const falHeaders = buildProviderHeaders({
    protocol: "fal",
    apiKey: "fal-secret-key",
    authHeaderStyle: "key",
  });
  assert.equal(falHeaders.Authorization, "Key fal-secret-key");
  assert.equal(
    buildProviderEndpoint(
      { protocol: "fal", baseUrl: "https://queue.fal.run", modelId: "fal-ai/flux/schnell" },
      "image",
    ),
    "https://queue.fal.run/fal-ai/flux/schnell",
  );

  const repHeaders = buildProviderHeaders({
    protocol: "replicate",
    apiKey: "r8_test_replicate_token",
    authHeaderStyle: "bearer",
  });
  assert.equal(repHeaders.Authorization, "Bearer r8_test_replicate_token");
  assert.equal(
    buildProviderEndpoint(
      { protocol: "replicate", baseUrl: "https://api.replicate.com/v1", modelId: "black-forest-labs/flux-schnell" },
      "image",
    ),
    "https://api.replicate.com/v1/predictions",
  );
});

test("Secret masking hides API keys in public list responses and redactSecrets catches custom keys", () => {
  const res = upsertProfileInStore(
    { profiles: [], activeByCategory: {} },
    {
      name: "Secret Provider",
      category: "assistant",
      baseUrl: "https://api.openai.com/v1",
      apiKey: "sk-proj-supersecretkey1234567890",
      modelId: "gpt-4.1-mini",
    },
  );
  const masked = maskProviderProfile(res.saved);
  assert.equal("apiKey" in masked, false);
  assert.equal(masked.hasApiKey, true);
  assert.equal(masked.apiKeyPreview, "sk-p...7890");

  const redacted = redactSecrets("Error with key sk-proj-supersecretkey1234567890 in log");
  assert.ok(!redacted.includes("supersecretkey1234567890"));
});
