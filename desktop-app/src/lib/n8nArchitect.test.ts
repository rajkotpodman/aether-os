import assert from "node:assert/strict";
import test from "node:test";
import {
  stitchWorkflowStages,
  validateAndLayoutN8nWorkflow,
  type N8nConnections,
  type N8nNode,
  type WorkflowStageInput,
} from "./n8nArchitect.ts";

test("26-node multi-branch n8n workflow validates with executionOrder v1 and zero overlapping coordinates", () => {
  const nodes: N8nNode[] = [];
  const connections: N8nConnections = {};

  for (let i = 0; i < 26; i += 1) {
    const name =
      i === 0
        ? "Webhook Trigger"
        : i === 1
          ? "Split In Batches"
          : i === 24
            ? "Merge Results"
            : i === 25
              ? "Error Trigger"
              : `Stage Node ${i}`;
    nodes.push({
      id: `n-${i}`,
      name,
      type:
        i === 0
          ? "n8n-nodes-base.webhook"
          : i === 1
            ? "n8n-nodes-base.splitInBatches"
            : i === 24
              ? "n8n-nodes-base.merge"
              : i === 25
                ? "n8n-nodes-base.errorTrigger"
                : "n8n-nodes-base.httpRequest",
      typeVersion: 1,
      position: [0, 0],
      parameters: {},
    });
  }

  connections["Webhook Trigger"] = { main: [[{ node: "Split In Batches", type: "main", index: 0 }]] };
  // Fan out from SplitInBatches into 2 parallel branches of 11 nodes each, then merge
  connections["Split In Batches"] = {
    main: [
      [{ node: "Stage Node 2", type: "main", index: 0 }],
      [{ node: "Stage Node 13", type: "main", index: 0 }],
    ],
  };
  for (let i = 2; i < 12; i += 1) {
    connections[`Stage Node ${i}`] = { main: [[{ node: `Stage Node ${i + 1}`, type: "main", index: 0 }]] };
  }
  connections["Stage Node 12"] = { main: [[{ node: "Merge Results", type: "main", index: 0 }]] };
  for (let i = 13; i < 23; i += 1) {
    connections[`Stage Node ${i}`] = { main: [[{ node: `Stage Node ${i + 1}`, type: "main", index: 0 }]] };
  }
  connections["Stage Node 23"] = { main: [[{ node: "Merge Results", type: "main", index: 0 }]] };

  const { workflow, report } = validateAndLayoutN8nWorkflow({
    name: "26-Node Production Pipeline",
    nodes,
    connections,
  });

  assert.equal(report.valid, true);
  assert.equal(report.nodeCount, 26);
  assert.equal(report.overlappingPositions, 0);
  assert.equal(workflow.settings.executionOrder, "v1");

  const coords = new Set(workflow.nodes.map((n) => `${n.position[0]}:${n.position[1]}`));
  assert.equal(coords.size, 26);
});

test("Auto-repair fixes duplicate node names, prunes dangling connections, and injects missing IDs", () => {
  const { workflow, report } = validateAndLayoutN8nWorkflow({
    name: "Broken Workflow",
    nodes: [
      { id: "", name: "HTTP Step", type: "n8n-nodes-base.httpRequest", typeVersion: 1, position: [0, 0], parameters: {} },
      { id: "", name: "HTTP Step", type: "n8n-nodes-base.httpRequest", typeVersion: 1, position: [0, 0], parameters: {} },
    ],
    connections: {
      "HTTP Step": {
        main: [[
          { node: "HTTP Step 2", type: "main", index: 0 },
          { node: "Ghost Missing Node", type: "main", index: 0 },
        ]],
      },
      "Ghost Source": { main: [[{ node: "HTTP Step", type: "main", index: 0 }]] },
    },
  });

  assert.equal(report.repairedDuplicates, 1);
  assert.equal(report.injectedIds, 2);
  assert.equal(report.prunedDanglingConnections, 2);
  assert.equal(workflow.nodes[0]!.id.length > 0, true);
  assert.equal(workflow.nodes[1]!.name, "HTTP Step 2");
  assert.equal(workflow.connections["Ghost Source"], undefined);
});

test("Secret scanner detects and sanitizes hardcoded API keys into $env placeholders", () => {
  const { workflow, report } = validateAndLayoutN8nWorkflow({
    name: "Secret Scan Test",
    nodes: [
      {
        id: "n1",
        name: "Groq Call",
        type: "n8n-nodes-base.httpRequest",
        typeVersion: 4,
        position: [0, 0],
        parameters: {
          auth: "gsk_supersecretkey1234567890",
          nested: { hf: "hf_mysecrettoken1234567890" },
        },
      },
    ],
    connections: {},
  });

  assert.equal(report.secretFindings.length, 2);
  assert.equal(workflow.nodes[0]!.parameters.auth, "={{ $env.GROQ_API_KEY }}");
  assert.equal(
    (workflow.nodes[0]!.parameters.nested as Record<string, unknown>).hf,
    "={{ $env.HF_TOKEN }}",
  );
});

test("Multi-stage stitching merges Stage 1 + Stage 2 + Stage 3 into one continuous workflow", () => {
  const s1: WorkflowStageInput = {
    stageName: "Ingestion",
    nodes: [{ id: "s1", name: "Trigger", type: "n8n-nodes-base.webhook", typeVersion: 1, position: [0, 0], parameters: {} }],
    connections: {},
    entryNodeName: "Trigger",
    exitNodeNames: ["Trigger"],
  };
  const s2: WorkflowStageInput = {
    stageName: "AI",
    nodes: [{ id: "s2", name: "AI Node", type: "n8n-nodes-base.httpRequest", typeVersion: 1, position: [0, 0], parameters: {} }],
    connections: {},
    entryNodeName: "AI Node",
    exitNodeNames: ["AI Node"],
  };
  const s3: WorkflowStageInput = {
    stageName: "Notify",
    nodes: [{ id: "s3", name: "Slack", type: "n8n-nodes-base.slack", typeVersion: 1, position: [0, 0], parameters: {} }],
    connections: {},
    entryNodeName: "Slack",
    exitNodeNames: ["Slack"],
  };

  const { workflow, report } = stitchWorkflowStages("3-Stage Stitched", [s1, s2, s3]);
  assert.equal(report.nodeCount, 3);
  assert.equal(report.connectionCount, 2);
  assert.equal(workflow.connections["Trigger"]?.main?.[0]?.[0]?.node, "AI Node");
  assert.equal(workflow.connections["AI Node"]?.main?.[0]?.[0]?.node, "Slack");
  assert.equal(report.overlappingPositions, 0);
});
