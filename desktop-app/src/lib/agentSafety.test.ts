import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  classifyToolRisk,
  isApprovalUtterance,
  redactSecrets,
  SessionFileCache,
} from "./agentSafety.ts";
import { snapshotBeforeWrite, undoSnapshot } from "./timeMachineUndo.ts";

test("4-Tier Risk Classifier hard-blocks Tier 3, flags Tier 2, and allows Tier 0", () => {
  const fmt = classifyToolRisk("run_powershell", { command: "format C: /fs:ntfs" });
  assert.equal(fmt.tier, 3);
  assert.equal(fmt.allowed, false);

  const dp = classifyToolRisk("run_powershell", { command: "diskpart" });
  assert.equal(dp.tier, 3);
  assert.equal(dp.allowed, false);

  const rmWin = classifyToolRisk("run_powershell", {
    command: "rm -rf C:\\Windows\\System32",
  });
  assert.equal(rmWin.tier, 3);
  assert.equal(rmWin.allowed, false);

  const delWild = classifyToolRisk("run_powershell", { command: "del /f /q *" });
  assert.equal(delWild.tier, 3);
  assert.equal(delWild.allowed, false);

  const wg = classifyToolRisk("install_software", { queryOrUrl: "Git.Git" });
  assert.equal(wg.tier, 2);
  assert.equal(wg.requiresApproval, true);
  assert.equal(wg.allowed, true);

  const clone = classifyToolRisk("clone_and_run_repo", {
    repoUrl: "https://github.com/example/app",
  });
  assert.equal(clone.tier, 2);
  assert.equal(clone.requiresApproval, true);

  const pull = classifyToolRisk("manage_ollama", {
    action: "pull",
    model: "qwen2.5:3b",
  });
  assert.equal(pull.tier, 2);
  assert.equal(pull.requiresApproval, true);

  const read = classifyToolRisk("list_directory", { path: "downloads" });
  assert.equal(read.tier, 0);
  assert.equal(read.allowed, true);
  assert.equal(read.requiresApproval, false);

  // Voice Chat Only disables Tier 1-2
  const voiceOnly = classifyToolRisk("open_app_or_url", { target: "notepad" }, "voice_chat_only");
  assert.equal(voiceOnly.allowed, false);

  // Spoken approval utterances
  assert.equal(isApprovalUtterance("approve"), true);
  assert.equal(isApprovalUtterance("हाँ"), true);
  assert.equal(isApprovalUtterance("હા"), true);
});

test("Secret Redactor strips gsk_, sk-, AIza, and hf_ tokens", () => {
  const raw =
    "GROQ=gsk_abc1234567890xyz OPENAI=sk-proj-secret9876543210 GEMINI=AIzaSyD1234567890abcdef12345 HF=hf_token1234567890abcd";
  const clean = redactSecrets(raw);
  assert.ok(!clean.includes("gsk_abc1234567890xyz"));
  assert.ok(!clean.includes("sk-proj-secret9876543210"));
  assert.ok(!clean.includes("AIzaSyD1234567890abcdef12345"));
  assert.ok(!clean.includes("hf_token1234567890abcd"));
  assert.ok(clean.includes("[REDACTED_GROQ_KEY]"));
  assert.ok(clean.includes("[REDACTED_API_KEY]"));
  assert.ok(clean.includes("[REDACTED_GOOGLE_KEY]"));
  assert.ok(clean.includes("[REDACTED_HF_TOKEN]"));
});

test("Time Machine Undo creates snapshot, restores exact original content, and rejects protected paths", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "aether-undo-test-"));
  const undoDir = path.join(tmpDir, ".aether-undo");
  const manifestPath = path.join(tmpDir, "undo_history.json");
  const targetFile = path.join(tmpDir, "notes.txt");

  try {
    fs.writeFileSync(targetFile, "Original AetherOS content v1", "utf8");
    const entry = snapshotBeforeWrite(targetFile, undoDir, manifestPath);
    fs.writeFileSync(targetFile, "Overwritten content v2", "utf8");
    assert.equal(fs.readFileSync(targetFile, "utf8"), "Overwritten content v2");

    const res = undoSnapshot(manifestPath, entry.id);
    assert.equal(res.ok, true);
    assert.equal(fs.readFileSync(targetFile, "utf8"), "Original AetherOS content v1");

    // Protected path rejection
    assert.throws(() => {
      snapshotBeforeWrite("C:\\Windows\\System32\\drivers\\etc\\hosts", undoDir, manifestPath);
    }, /Protected system path/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Fuzzy Downloads cache resolves partial and typo spoken filenames", () => {
  const cache = new SessionFileCache();
  cache.updateFolder([
    {
      name: "Q4_Financial_Summary_2026.pdf",
      fullPath: "C:\\Users\\Test\\Downloads\\Q4_Financial_Summary_2026.pdf",
      modifiedAt: 2000,
    },
    {
      name: "project_architecture_diagram.png",
      fullPath: "C:\\Users\\Test\\Downloads\\project_architecture_diagram.png",
      modifiedAt: 1000,
    },
  ]);

  const partial = cache.resolveFuzzy("financial summary");
  assert.equal(partial?.name, "Q4_Financial_Summary_2026.pdf");

  const typo = cache.resolveFuzzy("projct architectre diagrm");
  assert.equal(typo?.name, "project_architecture_diagram.png");
});
