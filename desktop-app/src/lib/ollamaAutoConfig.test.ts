import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyOllamaModel,
  ollamaProfileId,
  syncOllamaModelsWithStores,
  type OllamaRawModel,
} from "./ollamaAutoConfig.ts";
import type { CustomProvidersStore } from "./customProviders.ts";
import { createEmptyRegistry } from "./customRegistry.ts";

const SAMPLE_TAGS: OllamaRawModel[] = [
  {
    name: "qwen2.5:1.5b",
    size: 986_000_000,
    details: { family: "qwen2", parameter_size: "1.5B", quantization_level: "Q4_K_M" },
  },
  {
    name: "llama3.1:8b",
    size: 4_700_000_000,
    details: { family: "llama", parameter_size: "8.0B", quantization_level: "Q4_K_M" },
  },
  {
    name: "qwen2.5vl:7b",
    size: 5_200_000_000,
    details: {
      family: "qwen25vl",
      families: ["qwen25vl", "clip"],
      parameter_size: "7B",
      quantization_level: "Q4_K_M",
    },
  },
  {
    name: "nomic-embed-text:latest",
    size: 274_000_000,
    details: { family: "nomic-bert", parameter_size: "137M", quantization_level: "F16" },
  },
];

test("Classifies chat, smaller cleanup, vision, and embedding Ollama models accurately", () => {
  const classified = SAMPLE_TAGS.map((m) => classifyOllamaModel(m, 16));
  const small = classified.find((m) => m.name === "qwen2.5:1.5b")!;
  const chat = classified.find((m) => m.name === "llama3.1:8b")!;
  const vision = classified.find((m) => m.name === "qwen2.5vl:7b")!;
  const embed = classified.find((m) => m.name === "nomic-embed-text:latest")!;

  assert.equal(small.primaryRole, "cleanup");
  assert.deepEqual(small.categories, ["assistant", "cleanup"]);

  assert.equal(chat.primaryRole, "assistant");
  assert.deepEqual(chat.categories, ["assistant", "cleanup"]);

  assert.equal(vision.primaryRole, "vision");
  assert.deepEqual(vision.categories, ["assistant", "vision"]);

  assert.equal(embed.primaryRole, "tabular_robotics");
  assert.deepEqual(embed.categories, ["tabular_robotics"]);
});

test("Auto-configure registers without duplicates, activates offline, and appends fallback #2 when Groq exists", () => {
  const models = SAMPLE_TAGS.map((m) => classifyOllamaModel(m, 16));
  const baseProviders: CustomProvidersStore = { profiles: [], activeByCategory: {} };
  const baseReg = createEmptyRegistry();

  // Case A: No cloud provider -> activates local Ollama for assistant/cleanup/vision/tabular
  const offlineRes = syncOllamaModelsWithStores({
    models,
    providers: baseProviders,
    registry: baseReg,
    registryModels: [],
    options: { hasGroqKey: false, totalRamGb: 16 },
  });
  assert.equal(offlineRes.addedCount, 4);
  assert.equal(offlineRes.providers.activeByCategory.assistant, ollamaProfileId("llama3.1:8b"));
  assert.equal(offlineRes.providers.activeByCategory.cleanup, ollamaProfileId("qwen2.5:1.5b"));
  assert.equal(offlineRes.providers.activeByCategory.vision, ollamaProfileId("qwen2.5vl:7b"));
  assert.equal(
    offlineRes.providers.activeByCategory.tabular_robotics,
    ollamaProfileId("nomic-embed-text:latest"),
  );

  // Re-running must not create duplicates
  const secondRun = syncOllamaModelsWithStores({
    models,
    providers: offlineRes.providers,
    registry: offlineRes.registry,
    registryModels: offlineRes.registryModels,
    options: { hasGroqKey: false, totalRamGb: 16 },
  });
  assert.equal(secondRun.providers.profiles.length, 4);
  assert.equal(secondRun.addedCount, 0);

  // Case B: Existing active Groq -> keeps assistant untouched and appends Ollama as fallback #2
  const cloudRes = syncOllamaModelsWithStores({
    models,
    providers: { profiles: [], activeByCategory: {} },
    registry: createEmptyRegistry(),
    registryModels: [],
    options: { hasGroqKey: true, totalRamGb: 16 },
  });
  assert.equal(cloudRes.providers.activeByCategory.assistant, undefined);
  assert.ok(
    cloudRes.registry.fallbackChains.assistant?.some(
      (e) => e.targetId === ollamaProfileId("llama3.1:8b"),
    ),
  );
});

test("Removing a model from /api/tags prunes stale ollama_auto profile and cascade-cleans fallback chains", () => {
  const models = SAMPLE_TAGS.map((m) => classifyOllamaModel(m, 16));
  const initial = syncOllamaModelsWithStores({
    models,
    providers: { profiles: [], activeByCategory: {} },
    registry: createEmptyRegistry(),
    registryModels: [],
    options: { hasGroqKey: true, totalRamGb: 16 },
  });

  // Remove llama3.1:8b
  const remaining = models.filter((m) => m.name !== "llama3.1:8b");
  const pruned = syncOllamaModelsWithStores({
    models: remaining,
    providers: initial.providers,
    registry: initial.registry,
    registryModels: initial.registryModels,
    options: { hasGroqKey: true, totalRamGb: 16 },
  });

  assert.equal(pruned.removedCount, 1);
  assert.ok(
    !pruned.providers.profiles.some((p) => p.id === ollamaProfileId("llama3.1:8b")),
  );
  assert.ok(
    !pruned.registry.fallbackChains.assistant?.some(
      (e) => e.targetId === ollamaProfileId("llama3.1:8b"),
    ),
  );
});
