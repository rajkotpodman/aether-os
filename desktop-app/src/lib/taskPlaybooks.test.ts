import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  formatContinuousTaskContext,
  generateNextStepSuggestions,
} from "./taskMemory.ts";
import {
  isPlaybookSaveConfirm,
  isPlaybookSaveDecline,
  matchSavedPlaybook,
} from "./taskPlaybooks.ts";
import {
  listStandalonePlaybooks,
  loadContinuousTaskState,
  saveContinuousTaskState,
  saveStandalonePlaybook,
} from "./taskStorageNode.ts";

test("Saving two different tasks creates two distinct standalone files and redacts secrets", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "aether-playbooks-test-"));
  try {
    const pb1 = saveStandalonePlaybook(tmpDir, {
      title: "Daily YouTube Summary",
      description: "Summarize latest videos with gsk_secretkey1234567890abcd",
      triggerPhrases: ["youtube summary", "यूट्यूब समरी"],
      softwareUsed: ["n8n", "chrome"],
      parameters: ["channel"],
      steps: [
        { step: 1, toolName: "n8n_trigger_webhook", args: { token: "hf_secret1234567890abcd" } },
      ],
    });
    const pb2 = saveStandalonePlaybook(tmpDir, {
      title: "Backup Downloads to Drive",
      description: "Zip and upload downloads",
      triggerPhrases: ["backup downloads", "ડાઉનલોડ બેકઅપ"],
      softwareUsed: ["powershell"],
      parameters: [],
      steps: [{ step: 1, toolName: "run_powershell", args: { command: "Compress-Archive" } }],
    });

    assert.notEqual(pb1.slug, pb2.slug);
    assert.ok(fs.existsSync(path.join(tmpDir, `${pb1.slug}.playbook.json`)));
    assert.ok(fs.existsSync(path.join(tmpDir, `${pb1.slug}.md`)));
    assert.ok(fs.existsSync(path.join(tmpDir, `${pb2.slug}.playbook.json`)));
    assert.ok(fs.existsSync(path.join(tmpDir, `${pb2.slug}.md`)));

    const raw1 = fs.readFileSync(path.join(tmpDir, `${pb1.slug}.playbook.json`), "utf8");
    assert.ok(!raw1.includes("gsk_secretkey1234567890abcd"));
    assert.ok(!raw1.includes("hf_secret1234567890abcd"));
    assert.ok(raw1.includes("[REDACTED_GROQ_KEY]"));
    assert.ok(raw1.includes("[REDACTED_HF_TOKEN]"));

    const loaded = listStandalonePlaybooks(tmpDir);
    assert.equal(loaded.length, 2);

    // Match English, Hindi, and Gujarati triggers
    const hitEn = matchSavedPlaybook("run youtube summary please", loaded);
    assert.equal(hitEn?.playbook.slug, pb1.slug);
    const hitHi = matchSavedPlaybook("यूट्यूब समरी", loaded);
    assert.equal(hitHi?.playbook.slug, pb1.slug);
    const hitGu = matchSavedPlaybook("ડાઉનલોડ બેકઅપ", loaded);
    assert.equal(hitGu?.playbook.slug, pb2.slug);

    assert.equal(isPlaybookSaveConfirm("हाँ सेव कर दो"), true);
    assert.equal(isPlaybookSaveConfirm("હા સેવ કરી દે"), true);
    assert.equal(isPlaybookSaveDecline("ના"), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Continuous Task Memory persists active task steps across reloads and generates suggestions", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "aether-cont-test-"));
  const file = path.join(tmpDir, "continuous_tasks.json");
  try {
    saveContinuousTaskState(file, {
      activeTaskId: "t1",
      tasks: [
        {
          id: "t1",
          title: "Automate Invoices",
          goal: "Build invoice pipeline",
          status: "active",
          stepsCompleted: ["n8n_build_workflow"],
          softwareUsed: ["n8n"],
          filesAndUrlsTouched: [],
          nextSuggestedActions: generateNextStepSuggestions(
            { goal: "Build invoice pipeline", stepsCompleted: ["n8n_build_workflow"], softwareUsed: ["n8n"] },
            "en",
          ),
          updatedAt: new Date().toISOString(),
        },
      ],
    });

    const reloaded = loadContinuousTaskState(file);
    assert.equal(reloaded.activeTaskId, "t1");
    assert.equal(reloaded.tasks[0]?.stepsCompleted[0], "n8n_build_workflow");
    assert.ok(reloaded.tasks[0]!.nextSuggestedActions.length >= 2);
    const ctx = formatContinuousTaskContext(reloaded);
    assert.ok(ctx.includes("Automate Invoices"));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
