import assert from "node:assert/strict";
import test from "node:test";
import {
  extractBaseModelFromCardData,
  isGgufOnlyRepo,
  resolveCloudModelId,
  resolveHfToken,
} from "./hfUtils.ts";

test("resolveHfToken resolves in priority order: file -> header -> env", () => {
  assert.equal(
    resolveHfToken({
      fileToken: "hf_file_123",
      headerToken: "hf_header_456",
      envToken: "hf_env_789",
    }),
    "hf_file_123",
  );
  assert.equal(
    resolveHfToken({
      fileToken: "",
      headerToken: "hf_header_456",
      envToken: "hf_env_789",
    }),
    "hf_header_456",
  );
  assert.equal(
    resolveHfToken({
      fileToken: "",
      headerToken: "",
      envToken: "hf_env_789",
    }),
    "hf_env_789",
  );
  assert.equal(resolveHfToken({}), "");
});

test("GGUF-only repo detection and base model cloud resolution", () => {
  assert.equal(
    isGgufOnlyRepo({
      id: "bartowski/Qwen2.5-7B-Instruct-GGUF",
      siblings: [{ rfilename: "Qwen2.5-7B-Instruct-Q4_K_M.gguf" }],
    }),
    true,
  );
  assert.equal(
    isGgufOnlyRepo({
      id: "Qwen/Qwen2.5-7B-Instruct",
      siblings: [{ rfilename: "model-00001-of-00004.safetensors" }],
    }),
    false,
  );

  assert.equal(
    extractBaseModelFromCardData({ base_model: ["Qwen/Qwen2.5-7B-Instruct"] }),
    "Qwen/Qwen2.5-7B-Instruct",
  );

  const resolved = resolveCloudModelId(
    "bartowski/Qwen2.5-7B-Instruct-GGUF",
    { base_model: "Qwen/Qwen2.5-7B-Instruct" },
    true,
  );
  assert.equal(resolved.targetModel, "Qwen/Qwen2.5-7B-Instruct");
  assert.equal(resolved.resolvedFrom, "bartowski/Qwen2.5-7B-Instruct-GGUF");
  assert.equal(resolved.isGgufOnlyWithoutBase, false);

  const noBase = resolveCloudModelId("unsloth/Some-Model-GGUF", {}, true);
  assert.equal(noBase.isGgufOnlyWithoutBase, true);
});
