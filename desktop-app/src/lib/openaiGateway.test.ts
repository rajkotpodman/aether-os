import assert from "node:assert/strict";
import test from "node:test";
import {
  buildCallLogRecord,
  formatOpenAiModelsList,
  isAllowedGatewayHost,
} from "./openaiGateway.ts";

test("Host-header DNS-rebinding guard allows localhost/127.0.0.1 and rejects external hosts", () => {
  assert.equal(isAllowedGatewayHost("127.0.0.1:1337", 1337), true);
  assert.equal(isAllowedGatewayHost("localhost:1337", 1337), true);
  assert.equal(isAllowedGatewayHost("evil.com:1337", 1337), false);
  assert.equal(isAllowedGatewayHost("192.168.1.5:1337", 1337), false);
  assert.equal(isAllowedGatewayHost(undefined, 1337), false);
});

test("/v1/models serializer formats registered models into valid OpenAI List schema", () => {
  const list = formatOpenAiModelsList([
    { id: "qwen2.5:3b", model: "qwen2.5:3b", backend: "ollama" },
    { id: "hf-cloud::Qwen/Qwen2.5-7B-Instruct", repo: "Qwen/Qwen2.5-7B-Instruct", backend: "hf_cloud" },
  ]);
  assert.equal(list.object, "list");
  assert.equal(list.data.length, 2);
  assert.equal(list.data[0]?.object, "model");
  assert.equal(list.data[0]?.id, "qwen2.5:3b");
  assert.equal(list.data[0]?.owned_by, "ollama");
  assert.equal(list.data[1]?.id, "Qwen/Qwen2.5-7B-Instruct");
});

test("Phone Bridge test-call payload builder produces valid calls.jsonl records with secret redaction", () => {
  const rec = buildCallLogRecord({
    caller: "+91 98765 43210",
    greeting: "Hello from AetherOS",
    reply: "Using key gsk_supersecret1234567890abcd",
    simulated: true,
    durationSec: 8,
  });
  assert.equal(rec.caller, "+91 98765 43210");
  assert.equal(rec.simulated, true);
  assert.equal(rec.duration_sec, 8);
  assert.ok(!rec.summary.includes("gsk_supersecret1234567890abcd"));
  assert.ok(rec.summary.includes("[REDACTED_GROQ_KEY]"));
  assert.equal(rec.transcript.length, 2);
});
