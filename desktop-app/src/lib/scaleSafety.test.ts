import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { atomicWriteJsonWithBackup, readJsonWithBackupRecovery } from "./atomicFile.ts";
import { upsertProfileInStore, type CustomProvidersStore } from "./customProviders.ts";
import {
  buildBudgetedCategoryContext,
  createEmptyRegistry,
  deleteCategoryCascade,
  deleteGradioCascade,
  deleteProviderCascade,
  deleteWebAiCascade,
} from "./customRegistry.ts";
import { safeStorageGet, safeStorageSet, type StorageLike } from "./safeStorage.ts";

test("550+ custom items insert in <500ms with atomic write and .bak corruption recovery", () => {
  const t0 = performance.now();
  let reg = createEmptyRegistry();
  let providers: CustomProvidersStore = { profiles: [], activeByCategory: {} };

  for (let i = 0; i < 100; i++) {
    reg.customCategories.push({
      id: `cat_${i}`,
      name: `Category ${i}`,
      shortLabel: `Cat ${i}`,
      description: `Custom category ${i}`,
      icon: "cpu",
      inputType: "text",
      outputType: "text",
    });
  }
  for (let i = 0; i < 150; i++) {
    const res = upsertProfileInStore(providers, {
      id: `prof_${i}`,
      name: `API ${i}`,
      category: `cat_${i % 100}`,
      baseUrl: "https://api.example.com/v1",
      modelId: `model-${i}`,
    });
    providers = res.store;
  }
  for (let i = 0; i < 100; i++) {
    reg.webAiConnectors.push({
      id: `web_${i}`,
      name: `Web ${i}`,
      categoryId: `cat_${i}`,
      url: "https://example.com",
      promptSelector: "textarea",
      submitSelector: "button",
      submitByEnter: true,
      resultSelector: ".out",
      timeoutMs: 30000,
      responseMode: "text",
    });
    reg.gradioSpaces.push({
      id: `gr_${i}`,
      name: `Gradio ${i}`,
      categoryId: `cat_${i}`,
      spaceUrlOrSlug: `owner/space-${i}`,
      resolvedHost: `https://owner-space-${i}.hf.space`,
      apiPrefix: "/gradio_api",
      endpointName: "/predict",
      outputType: "text",
    });
  }
  for (let i = 0; i < 50; i++) {
    reg.customLanguages.push({
      id: `lang_${i}`,
      name: `Lang ${i}`,
      sttLocale: "en-IN",
      ttsVoice: "af_heart",
      replyInstruction: "Reply",
    });
    reg.customPersonas.push({
      id: `pers_${i}`,
      name: `Persona ${i}`,
      description: "Scope",
      maxAutoTier: 1,
    });
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "aether-scale-"));
  const regFile = path.join(tmpDir, "registry.json");
  atomicWriteJsonWithBackup(regFile, reg);
  atomicWriteJsonWithBackup(regFile, { ...reg, marker: "v2" });

  const elapsed = performance.now() - t0;
  assert.ok(elapsed < 500, `Expected <500ms, got ${elapsed.toFixed(1)}ms`);

  // Corrupt primary file and verify automatic recovery from .bak
  fs.writeFileSync(regFile, "{corrupted-json", "utf8");
  const recovered = readJsonWithBackupRecovery<typeof reg>(regFile, createEmptyRegistry());
  assert.equal(recovered.customCategories.length, 100);
  assert.equal(recovered.webAiConnectors.length, 100);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("Cascade deletes clean all fallback chains and protect built-in categories", () => {
  let reg = createEmptyRegistry();
  reg.customCategories.push({
    id: "music_gen",
    name: "Music Gen",
    shortLabel: "Music",
    description: "Music",
    icon: "music",
    inputType: "text",
    outputType: "audio",
  });
  let providers: CustomProvidersStore = { profiles: [], activeByCategory: {} };
  const p = upsertProfileInStore(providers, {
    id: "p-music",
    name: "Suno API",
    category: "music_gen",
    baseUrl: "https://api.example.com/v1",
    modelId: "suno-v4",
  });
  providers = { ...p.store, activeByCategory: { music_gen: "p-music", assistant: "p-music" } };
  reg.webAiConnectors.push({
    id: "w-music",
    name: "Suno Web",
    categoryId: "music_gen",
    url: "https://suno.com",
    promptSelector: "textarea",
    submitSelector: "button",
    submitByEnter: true,
    resultSelector: "audio",
    timeoutMs: 30000,
    responseMode: "audio",
  });
  reg.gradioSpaces.push({
    id: "g-music",
    name: "MusicGen Space",
    categoryId: "music_gen",
    spaceUrlOrSlug: "facebook/MusicGen",
    resolvedHost: "https://facebook-musicgen.hf.space",
    apiPrefix: "/gradio_api",
    endpointName: "/predict",
    outputType: "audio",
  });
  reg.fallbackChains = {
    music_gen: [
      { id: "f1", kind: "custom_api", targetId: "p-music", label: "Suno API", enabled: true },
      { id: "f2", kind: "web_ai", targetId: "w-music", label: "Suno Web", enabled: true },
      { id: "f3", kind: "gradio", targetId: "g-music", label: "MusicGen", enabled: true },
    ],
    assistant: [
      { id: "f4", kind: "custom_api", targetId: "p-music", label: "Suno API", enabled: true },
    ],
  };

  // Built-in protection
  const builtinAttempt = deleteCategoryCascade(reg, providers, "assistant");
  assert.equal(builtinAttempt.deleted, false);

  // Provider cascade delete removes from BOTH music_gen and assistant fallback chains + activeByCategory
  const afterProv = deleteProviderCascade(reg, providers, "p-music");
  reg = afterProv.registry;
  providers = afterProv.providers;
  assert.equal(reg.fallbackChains.music_gen.length, 2);
  assert.equal(reg.fallbackChains.assistant.length, 0);
  assert.equal(providers.activeByCategory.music_gen, undefined);

  // Web-AI & Gradio cascade deletes leave 0 dangling entries
  reg = deleteWebAiCascade(reg, "w-music");
  reg = deleteGradioCascade(reg, "g-music");
  assert.equal(reg.fallbackChains.music_gen.length, 0);

  // Category cascade delete removes category and fallback chain key
  const afterCat = deleteCategoryCascade(reg, providers, "music_gen");
  assert.equal(afterCat.deleted, true);
  assert.equal(afterCat.registry.fallbackChains.music_gen, undefined);
});

test("LLM context builder caps injected custom categories under budget and safeStorage handles QuotaExceededError", () => {
  const reg = createEmptyRegistry();
  for (let i = 0; i < 120; i++) {
    reg.customCategories.push({
      id: `custom_cat_${i}`,
      name: i === 77 ? "Music Composition" : `Tool ${i}`,
      shortLabel: `T${i}`,
      description: i === 77 ? "Generate audio tracks and music" : "General",
      icon: "cpu",
      inputType: "text",
      outputType: "text",
    });
  }
  const ctx = buildBudgetedCategoryContext(reg, "compose a music track", 12);
  assert.equal(ctx.totalCustomCount, 120);
  assert.equal(ctx.includedCount, 20); // 8 built-ins + 12 custom max
  assert.ok(ctx.summary.includes("custom_cat_77"));

  // Simulated QuotaExceededError storage
  const map = new Map<string, string>([
    ["aether_chat_cache_old", "x".repeat(1000)],
    ["keep_me", "important"],
  ]);
  let failOnce = true;
  const mockStorage: StorageLike = {
    get length() {
      return map.size;
    },
    key(idx: number) {
      return Array.from(map.keys())[idx] ?? null;
    },
    getItem(k: string) {
      return map.get(k) ?? null;
    },
    setItem(k: string, v: string) {
      if (failOnce) {
        failOnce = false;
        throw new Error("QuotaExceededError");
      }
      map.set(k, v);
    },
    removeItem(k: string) {
      map.delete(k);
    },
  };

  const ok = safeStorageSet("user_pref", "dark", mockStorage);
  assert.equal(ok, true);
  assert.equal(safeStorageGet("user_pref", mockStorage), "dark");
  assert.equal(safeStorageGet("aether_chat_cache_old", mockStorage), null);
  assert.equal(safeStorageGet("keep_me", mockStorage), "important");

  // Rejects oversized base64 payload without throwing
  const huge = "data:image/png;base64," + "A".repeat(40000);
  assert.equal(safeStorageSet("huge_img", huge, mockStorage), false);
});
