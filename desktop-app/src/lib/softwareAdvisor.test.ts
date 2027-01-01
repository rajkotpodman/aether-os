import assert from "node:assert/strict";
import test from "node:test";
import {
  adviseSoftwareForTask,
  isSafeOfficialDownloadUrl,
  resolveCuratedSoftware,
} from "./softwareAdvisor.ts";

test("Software Advisor ranks tools with Task Fit and explicit AetherOS Control Rating", () => {
  const videoRecs = adviseSoftwareForTask("video editing and audio dubbing", 16);
  assert.ok(videoRecs.length >= 3);
  assert.ok(videoRecs.some((r) => r.name === "FFmpeg" && r.controlRating === "A+ Native CLI/API"));
  for (const r of videoRecs) {
    assert.ok(r.taskFitScore > 0);
    assert.ok(r.controlRating.length > 0);
    assert.ok(r.hardwareFitNote.includes("16 GB"));
  }

  const aiRecs = adviseSoftwareForTask("local ai", 16);
  assert.equal(aiRecs[0]?.name, "Ollama");
  assert.equal(aiRecs[0]?.controlRating, "A+ Native CLI/API");
});

test("Official software resolver finds WinGet IDs and rejects adware/repacker mirrors", () => {
  const obs = resolveCuratedSoftware("install obs");
  assert.equal(obs?.wingetId, "OBSProject.OBSStudio");

  const vlc = resolveCuratedSoftware("download vlc");
  assert.equal(vlc?.wingetId, "VideoLAN.VLC");

  const blender = resolveCuratedSoftware("get blender");
  assert.equal(blender?.wingetId, "BlenderFoundation.Blender");

  assert.equal(isSafeOfficialDownloadUrl("https://obsproject.com/download"), true);
  assert.equal(isSafeOfficialDownloadUrl("https://www.videolan.org/vlc/"), true);

  // Reject adware/repacker mirrors and non-HTTPS
  assert.equal(isSafeOfficialDownloadUrl("https://obs-studio.en.softonic.com/"), false);
  assert.equal(isSafeOfficialDownloadUrl("https://filehippo.com/download_vlc/"), false);
  assert.equal(isSafeOfficialDownloadUrl("https://download.cnet.com/vlc"), false);
  assert.equal(isSafeOfficialDownloadUrl("http://example.com/installer.exe"), false);
});
