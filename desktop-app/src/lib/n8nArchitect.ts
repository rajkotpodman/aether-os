export interface N8nNode {
  id: string;
  name: string;
  type: string;
  typeVersion: number;
  position: [number, number];
  parameters: Record<string, unknown>;
  retryOnFail?: boolean;
  maxTries?: number;
  waitBetweenTries?: number;
  credentials?: Record<string, unknown>;
}

export interface N8nConnectionTarget {
  node: string;
  type: string;
  index: number;
}

export type N8nConnections = Record<
  string,
  {
    main?: Array<Array<N8nConnectionTarget>>;
  }
>;

export interface N8nWorkflow {
  id?: string;
  name: string;
  active?: boolean;
  nodes: N8nNode[];
  connections: N8nConnections;
  settings: {
    executionOrder: "v1";
    saveManualExecutions?: boolean;
    [key: string]: unknown;
  };
  tags?: Array<{ name: string } | string>;
}

export interface N8nValidationReport {
  valid: boolean;
  nodeCount: number;
  connectionCount: number;
  repairedDuplicates: number;
  prunedDanglingConnections: number;
  injectedIds: number;
  secretFindings: string[];
  overlappingPositions: number;
}

export interface N8nBlueprint {
  goal: string;
  recommendedTrigger: string;
  stages: Array<{
    stage: number;
    name: string;
    purpose: string;
    nodes: string[];
  }>;
  requiredCredentials: string[];
  estimatedNodeCount: number;
  bonusSuggestions: string[];
}

const SECRET_RULES: Array<{ re: RegExp; envName: string; label: string }> = [
  { re: /\bgsk_[A-Za-z0-9_-]{12,}/g, envName: "GROQ_API_KEY", label: "Groq API key" },
  { re: /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{16,}/g, envName: "OPENAI_API_KEY", label: "API key (sk-...)" },
  { re: /\bAIza[A-Za-z0-9_-]{20,}/g, envName: "GEMINI_API_KEY", label: "Google/Gemini API key" },
  { re: /\bhf_[A-Za-z0-9]{16,}/g, envName: "HF_TOKEN", label: "Hugging Face token" },
  { re: /\bfc-[A-Za-z0-9_-]{16,}/g, envName: "FIRECRAWL_API_KEY", label: "Firecrawl API key" },
  { re: /\bBearer\s+[A-Za-z0-9._-]{16,}/gi, envName: "API_BEARER_TOKEN", label: "Bearer token" },
];

function sanitizeNodeParams(
  value: unknown,
  findings: string[],
): unknown {
  if (typeof value === "string") {
    let out = value;
    for (const rule of SECRET_RULES) {
      if (rule.re.test(out)) {
        rule.re.lastIndex = 0;
        findings.push(`Replaced hardcoded ${rule.label} with $env.${rule.envName}`);
        out = out.replace(rule.re, `={{ $env.${rule.envName} }}`);
      }
    }
    return out;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeNodeParams(item, findings));
  }
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const next: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      next[k] = sanitizeNodeParams(v, findings);
    }
    return next;
  }
  return value;
}

function makeNodeId(seed: string, idx: number): string {
  const slug = seed.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 18) || "node";
  return `n8n-${slug}-${idx + 1}`;
}

/**
 * Validates, repairs, sanitizes secrets, and computes collision-free
 * left-to-right topological [x, y] canvas coordinates for any n8n workflow.
 */
export function validateAndLayoutN8nWorkflow(raw: Partial<N8nWorkflow>): {
  workflow: N8nWorkflow;
  report: N8nValidationReport;
} {
  const rawNodes = Array.isArray(raw.nodes) ? raw.nodes : [];
  const usedIds = new Set<string>();
  const usedNames = new Set<string>();
  const nameRemap = new Map<string, string>();
  let repairedDuplicates = 0;
  let injectedIds = 0;
  const secretFindings: string[] = [];

  const nodes: N8nNode[] = rawNodes.map((n, idx) => {
    const origName = typeof n.name === "string" && n.name.trim() ? n.name.trim() : `Node ${idx + 1}`;
    let finalName = origName;
    if (usedNames.has(finalName)) {
      repairedDuplicates += 1;
      let suffix = 2;
      while (usedNames.has(`${origName} ${suffix}`)) suffix += 1;
      finalName = `${origName} ${suffix}`;
    } else {
      nameRemap.set(origName, finalName);
    }
    usedNames.add(finalName);

    let id = typeof n.id === "string" && n.id.trim() ? n.id.trim() : "";
    if (!id || usedIds.has(id)) {
      if (!id) injectedIds += 1;
      id = makeNodeId(finalName, idx);
      while (usedIds.has(id)) id = `${id}-${idx}`;
    }
    usedIds.add(id);

    const type =
      typeof n.type === "string" &&
      (n.type.startsWith("n8n-nodes-base.") || n.type.startsWith("@n8n/"))
        ? n.type
        : "n8n-nodes-base.noOp";

    const cleanParams = sanitizeNodeParams(
      n.parameters && typeof n.parameters === "object" ? n.parameters : {},
      secretFindings,
    ) as Record<string, unknown>;

    return {
      ...n,
      id,
      name: finalName,
      type,
      typeVersion: typeof n.typeVersion === "number" && n.typeVersion > 0 ? n.typeVersion : 1,
      position: Array.isArray(n.position) && n.position.length === 2
        ? [Number(n.position[0]) || 0, Number(n.position[1]) || 0]
        : [0, 0],
      parameters: cleanParams,
    };
  });

  const validNames = new Set(nodes.map((n) => n.name));
  const rawConnections = raw.connections && typeof raw.connections === "object" ? raw.connections : {};
  const connections: N8nConnections = {};
  let prunedDanglingConnections = 0;
  let connectionCount = 0;

  for (const [srcRaw, connObj] of Object.entries(rawConnections)) {
    const src = nameRemap.get(srcRaw) ?? srcRaw;
    if (!validNames.has(src)) {
      prunedDanglingConnections += 1;
      continue;
    }
    const mainBranches = Array.isArray(connObj?.main) ? connObj.main : [];
    const nextBranches: Array<Array<N8nConnectionTarget>> = [];
    for (const branch of mainBranches) {
      if (!Array.isArray(branch)) {
        nextBranches.push([]);
        continue;
      }
      const validTargets: N8nConnectionTarget[] = [];
      for (const target of branch) {
        const tgtName = target?.node ? (nameRemap.get(target.node) ?? target.node) : "";
        if (!tgtName || !validNames.has(tgtName)) {
          prunedDanglingConnections += 1;
          continue;
        }
        validTargets.push({
          node: tgtName,
          type: target.type || "main",
          index: typeof target.index === "number" ? target.index : 0,
        });
        connectionCount += 1;
      }
      nextBranches.push(validTargets);
    }
    if (nextBranches.some((b) => b.length > 0)) {
      connections[src] = { main: nextBranches };
    }
  }

  // Topological left-to-right layout (280px X step, 180px Y branch step)
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const n of nodes) {
    inDegree.set(n.name, 0);
    adj.set(n.name, []);
  }
  for (const [src, obj] of Object.entries(connections)) {
    for (const branch of obj.main ?? []) {
      for (const tgt of branch) {
        adj.get(src)?.push(tgt.node);
        inDegree.set(tgt.node, (inDegree.get(tgt.node) ?? 0) + 1);
      }
    }
  }

  const level = new Map<string, number>();
  const queue: string[] = [];
  for (const n of nodes) {
    if ((inDegree.get(n.name) ?? 0) === 0) {
      level.set(n.name, 0);
      queue.push(n.name);
    }
  }
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const curLvl = level.get(cur) ?? 0;
    for (const nxt of adj.get(cur) ?? []) {
      if ((level.get(nxt) ?? -1) < curLvl + 1) {
        level.set(nxt, curLvl + 1);
      }
      const nextDeg = (inDegree.get(nxt) ?? 1) - 1;
      inDegree.set(nxt, nextDeg);
      if (nextDeg <= 0) queue.push(nxt);
    }
  }

  // Assign coordinates per column (level) with zero overlap
  const colRows = new Map<number, number>();
  const occupied = new Set<string>();
  const X_STEP = 280;
  const Y_STEP = 180;
  const START_X = 240;
  const START_Y = 300;

  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i]!;
    const col = level.get(node.name) ?? i;
    let row = colRows.get(col) ?? 0;
    let x = START_X + col * X_STEP;
    let y = START_Y + row * Y_STEP;
    while (occupied.has(`${x}:${y}`)) {
      row += 1;
      y = START_Y + row * Y_STEP;
    }
    colRows.set(col, row + 1);
    occupied.add(`${x}:${y}`);
    node.position = [x, y];
  }

  const coordSet = new Set<string>();
  let overlappingPositions = 0;
  for (const n of nodes) {
    const key = `${n.position[0]}:${n.position[1]}`;
    if (coordSet.has(key)) overlappingPositions += 1;
    coordSet.add(key);
  }

  const workflow: N8nWorkflow = {
    ...(raw.id ? { id: raw.id } : {}),
    name: typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : "AetherOS Automation",
    active: Boolean(raw.active ?? false),
    nodes,
    connections,
    settings: {
      ...(raw.settings ?? {}),
      executionOrder: "v1",
      saveManualExecutions: true,
    },
    ...(Array.isArray(raw.tags) ? { tags: raw.tags } : {}),
  };

  return {
    workflow,
    report: {
      valid: nodes.length > 0 && overlappingPositions === 0,
      nodeCount: nodes.length,
      connectionCount,
      repairedDuplicates,
      prunedDanglingConnections,
      injectedIds,
      secretFindings,
      overlappingPositions,
    },
  };
}

export interface WorkflowStageInput {
  stageName: string;
  nodes: N8nNode[];
  connections: N8nConnections;
  entryNodeName: string;
  exitNodeNames: string[];
}

/**
 * Stitches multiple stage sub-graphs cleanly into one continuous n8n workflow
 * without hitting LLM token truncation limits.
 */
export function stitchWorkflowStages(
  workflowName: string,
  stages: WorkflowStageInput[],
): { workflow: N8nWorkflow; report: N8nValidationReport } {
  const allNodes: N8nNode[] = [];
  const allConnections: N8nConnections = {};

  for (let i = 0; i < stages.length; i += 1) {
    const st = stages[i]!;
    allNodes.push(...st.nodes);
    for (const [k, v] of Object.entries(st.connections)) {
      allConnections[k] = v;
    }
    if (i > 0) {
      const prev = stages[i - 1]!;
      for (const exitName of prev.exitNodeNames) {
        if (!allConnections[exitName]) allConnections[exitName] = { main: [[]] };
        if (!allConnections[exitName]!.main) allConnections[exitName]!.main = [[]];
        if (!allConnections[exitName]!.main![0]) allConnections[exitName]!.main![0] = [];
        allConnections[exitName]!.main![0]!.push({
          node: st.entryNodeName,
          type: "main",
          index: 0,
        });
      }
    }
  }

  return validateAndLayoutN8nWorkflow({
    name: workflowName,
    nodes: allNodes,
    connections: allConnections,
    settings: { executionOrder: "v1", saveManualExecutions: true },
  });
}

export function buildFallbackBlueprint(goal: string): N8nBlueprint {
  const g = goal.toLowerCase();
  const recommendedTrigger = g.includes("youtube")
    ? "RSS / YouTube Poll or Schedule Trigger"
    : g.includes("whatsapp") || g.includes("telegram")
      ? "Webhook / Messaging Trigger"
      : g.includes("email") || g.includes("gmail")
        ? "Email / IMAP Trigger"
        : g.includes("sheet")
          ? "Google Sheets / Schedule Trigger"
          : "Webhook Trigger (POST)";

  const credentials = ["AetherOS / Groq or OpenAI API Key"];
  if (g.includes("sheet") || g.includes("drive")) credentials.push("Google OAuth2");
  if (g.includes("whatsapp") || g.includes("telegram")) credentials.push("Messaging Bot / Cloud API Token");
  if (g.includes("slack")) credentials.push("Slack Bot Token");

  return {
    goal,
    recommendedTrigger,
    stages: [
      {
        stage: 1,
        name: "Ingestion & Validation",
        purpose: "Receive event payload, normalize fields, and validate required inputs.",
        nodes: ["Webhook/Schedule Trigger", "Normalize Payload (Set)", "Validate Input (IF)"],
      },
      {
        stage: 2,
        name: "AI Processing & Batching",
        purpose: "Batch items safely and invoke LLM/HTTP enrichment with 3x retry-on-fail.",
        nodes: ["SplitInBatches", "AI / HTTP Enrichment (retryOnFail)", "Parse Result (Code)"],
      },
      {
        stage: 3,
        name: "Routing, Delivery & Error Guard",
        purpose: "Route by outcome, deliver to target apps, and alert on any execution error.",
        nodes: ["Route Outcome (Switch)", "Deliver Notification", "Error Trigger -> Alert"],
      },
    ],
    requiredCredentials: credentials,
    estimatedNodeCount: 10,
    bonusSuggestions: [
      "Add a daily Schedule summary digest to WhatsApp/Email summarizing all processed items.",
      "Attach an AetherOS Webhook callback so your desktop Floating Avatar announces completion.",
      "Log every run into Google Sheets or Notion for an auditable execution trail.",
    ],
  };
}

export function buildFallbackProductionWorkflow(
  goal: string,
  name?: string,
): { workflow: N8nWorkflow; report: N8nValidationReport } {
  const wfName = name?.trim() || `AetherOS: ${goal.slice(0, 48)}`;
  const nodes: N8nNode[] = [
    {
      id: "trigger-1",
      name: "Webhook Trigger",
      type: "n8n-nodes-base.webhook",
      typeVersion: 2,
      position: [0, 0],
      parameters: { path: "aether-automation", httpMethod: "POST", responseMode: "lastNode" },
    },
    {
      id: "set-1",
      name: "Normalize Input",
      type: "n8n-nodes-base.set",
      typeVersion: 3,
      position: [0, 0],
      parameters: {
        assignments: {
          assignments: [
            { id: "a1", name: "goal", value: goal, type: "string" },
            { id: "a2", name: "payload", value: "={{ $json.body ?? $json }}", type: "object" },
          ],
        },
      },
    },
    {
      id: "if-1",
      name: "Validate Payload",
      type: "n8n-nodes-base.if",
      typeVersion: 2,
      position: [0, 0],
      parameters: {
        conditions: {
          conditions: [{ leftValue: "={{ $json.payload }}", operator: { type: "object", operation: "notEmpty" } }],
        },
      },
    },
    {
      id: "batch-1",
      name: "Split In Batches",
      type: "n8n-nodes-base.splitInBatches",
      typeVersion: 3,
      position: [0, 0],
      parameters: { batchSize: 10 },
    },
    {
      id: "http-ai",
      name: "AI Enrichment",
      type: "n8n-nodes-base.httpRequest",
      typeVersion: 4,
      position: [0, 0],
      retryOnFail: true,
      maxTries: 3,
      waitBetweenTries: 1500,
      parameters: {
        method: "POST",
        url: "https://api.groq.com/openai/v1/chat/completions",
        sendHeaders: true,
        headerParameters: {
          parameters: [{ name: "Authorization", value: "={{ 'Bearer ' + $env.GROQ_API_KEY }}" }],
        },
      },
    },
    {
      id: "merge-1",
      name: "Merge Results",
      type: "n8n-nodes-base.merge",
      typeVersion: 3,
      position: [0, 0],
      parameters: { mode: "append" },
    },
    {
      id: "respond-1",
      name: "Respond Success",
      type: "n8n-nodes-base.respondToWebhook",
      typeVersion: 1,
      position: [0, 0],
      parameters: { respondWith: "json", responseBody: "={{ { ok: true, result: $json } }}" },
    },
    {
      id: "err-trig",
      name: "Error Trigger",
      type: "n8n-nodes-base.errorTrigger",
      typeVersion: 1,
      position: [0, 0],
      parameters: {},
    },
    {
      id: "err-noop",
      name: "Error Alert Handler",
      type: "n8n-nodes-base.noOp",
      typeVersion: 1,
      position: [0, 0],
      parameters: {},
    },
  ];

  const connections: N8nConnections = {
    "Webhook Trigger": { main: [[{ node: "Normalize Input", type: "main", index: 0 }]] },
    "Normalize Input": { main: [[{ node: "Validate Payload", type: "main", index: 0 }]] },
    "Validate Payload": {
      main: [
        [{ node: "Split In Batches", type: "main", index: 0 }],
        [{ node: "Merge Results", type: "main", index: 0 }],
      ],
    },
    "Split In Batches": { main: [[{ node: "AI Enrichment", type: "main", index: 0 }]] },
    "AI Enrichment": { main: [[{ node: "Merge Results", type: "main", index: 0 }]] },
    "Merge Results": { main: [[{ node: "Respond Success", type: "main", index: 0 }]] },
    "Error Trigger": { main: [[{ node: "Error Alert Handler", type: "main", index: 0 }]] },
  };

  return validateAndLayoutN8nWorkflow({
    name: wfName,
    nodes,
    connections,
    settings: { executionOrder: "v1", saveManualExecutions: true },
  });
}
