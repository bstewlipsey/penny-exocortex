const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const os = require('os');

const https = require('https');
const ExocortexEngine = require('./exocortex_engine.js');
const pennyIo = require('./penny_io.js');
const { evalServerAuthGate } = require('./penny_gates.js');
const leanRunner = require('./lean_runner.js');
const pcWorker = require('./pc_worker.js');
const P2pTestnet = require('./p2p_testnet.js');
const StorageAdapter = require('./storage_adapter.js');
const LlmProvider = require('./llm_provider.js');
const { createMcpHttpOauthHandler } = require('./mcp_http_oauth.js');
// Load .env files (Exocortex Project/.env or workspace root .env) without overwriting explicit env vars
for (const envPath of [path.join(__dirname, '.env'), path.resolve(__dirname, '..', '.env')]) {
  try {
    if (fs.existsSync(envPath)) {
      const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eq = trimmed.indexOf('=');
        if (eq <= 0) continue;
        const k = trimmed.slice(0, eq).trim();
        const v = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
        if (k && process.env[k] === undefined) process.env[k] = v;
      }
    }
  } catch (_) {}
}
const PORT = Number(process.env.PORT) || 3000;
const IS_DOGFOOD_TARGET = process.env.PENNY_TARGET_MODE === '1' || PORT === 3001;
const DATA_DIR = process.env.PENNY_DATA_DIR ? path.resolve(process.env.PENNY_DATA_DIR) : __dirname;
const NODES_PATH = path.join(DATA_DIR, 'exocortex_nodes.json');
const SESSIONS_PATH = path.join(DATA_DIR, 'exocortex_sessions.json');
const CONSOLE_PATH = path.join(DATA_DIR, 'exocortex_console.json');
const P2P_TESTNET_PATH = process.env.PENNY_P2P_STATE_FILE
  ? path.resolve(process.env.PENNY_P2P_STATE_FILE)
  : path.join(DATA_DIR, 'exocortex_p2p_testnet.json');
const GRAPH_BOLT_SALT_PATH = process.env.PENNY_GRAPH_BOLT_SALT_FILE
  ? path.resolve(process.env.PENNY_GRAPH_BOLT_SALT_FILE)
  : path.join(DATA_DIR, '.graph_bolt_salt');
const LOCAL_TOKEN_PATH = path.join(DATA_DIR, 'exocortex_local_token.txt');
const DEFAULT_GEMINI_KEY = '';
const mcpHttpOauth = createMcpHttpOauthHandler({
  dataDir: DATA_DIR,
  serverName: 'penny-mcp',
  mcpPath: '/mcp',
  getTools: () => require('./penny-mcp/server.js').TOOLS,
  dispatchRpcRequest: (rpc) => require('./penny-mcp/server.js').dispatchRpcRequest(rpc),
});


const ALLOWED_PROJECT_ROOTS = {
  Auto_Pitcher: {
    dir: path.resolve(__dirname, '..', 'Auto Pitcher'),
    readOnly: true,
    extensions: ['.gs', '.js', '.ts', '.md']
  },
  Penny_Self_Target: {
    dir: path.resolve(__dirname, '..', 'target_penny'),
    readOnly: false,
    dogfoodOnly: true,
    extensions: ['.js', '.html', '.css', '.json']
  },
  Sandbox_Compare_A: {
    dir: path.resolve(__dirname, '..', 'sandbox_compare_a'),
    readOnly: true,
    extensions: ['.js', '.gs', '.ts', '.json']
  },
  Sandbox_Compare_B: {
    dir: path.resolve(__dirname, '..', 'sandbox_compare_b'),
    readOnly: true,
    extensions: ['.js', '.gs', '.ts', '.json']
  }
};

const DEFAULT_SEED_NODES = [
  {
    "id": "node-a-uuid",
    "raw_parent_id": null,
    "type": "function",
    "human_layer": {
      "summary": "processOwnerOperatorOnboarding",
      "raw_notes": "Handles onboarding operations for owner-operators inside Auto Pitcher Code.gs. Performs onboarding checks, checks existing drivers, and creates network channels.",
      "spatial_pos": { "x": 100, "y": 150, "z": 0 },
      "manual_override_lock": true
    },
    "ai_layer": {
      "room_cluster": "Onboarding Module",
      "source_pointer": "Auto Pitcher/Code.gs:1220-1310",
      "status": "healthy",
      "foreground_urgency": 2,
      "helper_notes": "Main entry point for driver form submissions.",
      "edges": ["node-b-uuid"]
    }
  },
  {
    "id": "node-b-uuid",
    "raw_parent_id": "node-a-uuid",
    "type": "function",
    "human_layer": {
      "summary": "ensureDriverGuildChannel_",
      "raw_notes": "Helper function to guarantee a private thread exists under CH_DISPATCH_BOARDS, bypassing standard cold-DM or channel creation limitations.",
      "spatial_pos": { "x": 250, "y": 300, "z": 0 },
      "manual_override_lock": true
    },
    "ai_layer": {
      "room_cluster": "Discord Core",
      "source_pointer": "Auto Pitcher/Code.gs:1050-1140",
      "status": "healthy",
      "foreground_urgency": 1,
      "helper_notes": "Called during onboarding or updates to verify/provision a secure driver channel.",
      "edges": ["node-a-uuid", "node-c-uuid"]
    }
  },
  {
    "id": "node-c-uuid",
    "raw_parent_id": "node-b-uuid",
    "type": "sheet_table",
    "human_layer": {
      "summary": "Active_Drivers",
      "raw_notes": "Persistent datasheet schema representing all onboarded active drivers, tracking status, phone, CDL expirations, and private channel thread IDs.",
      "spatial_pos": { "x": 400, "y": 450, "z": 0 },
      "manual_override_lock": true
    },
    "ai_layer": {
      "room_cluster": "Persistence",
      "source_pointer": "Auto Pitcher/Code.gs:50-55",
      "status": "healthy",
      "foreground_urgency": 1,
      "helper_notes": "Critical sheet tab used for looking up Driver profiles on incoming webhook requests.",
      "edges": ["node-b-uuid"]
    }
  }
];

function ensureNodesFile() {
  if (!fs.existsSync(NODES_PATH)) {
    fs.writeFileSync(NODES_PATH, JSON.stringify(DEFAULT_SEED_NODES, null, 2), 'utf8');
    console.log('[Exocortex Server] Initialized exocortex_nodes.json with seed data.');
  }
}

function sha256(val) {
  return crypto.createHash('sha256').update(String(val || '')).digest('hex');
}

function normalizeServerNode(node) {
  if (!node || typeof node !== 'object') return node;
  const id = node.node_id || node.id;
  node.id = id;
  node.node_id = id;
  if (!node.project_id) node.project_id = IS_DOGFOOD_TARGET ? 'Penny_Self_Target' : 'Auto_Pitcher';
  if (!node.node_type) node.node_type = node.type || 'note';
  const roomName = node.room || (node.ai_layer && node.ai_layer.room_cluster) || 'General';
  node.room = roomName;
  if (!node.ai_layer || typeof node.ai_layer !== 'object') node.ai_layer = {};
  if (!node.ai_layer.room_cluster) node.ai_layer.room_cluster = roomName;
  if (!node.sync_meta || typeof node.sync_meta !== 'object') {
    node.sync_meta = { updated_at: new Date(0).toISOString(), device_id: 'pc', origin_source: 'human_node_inspector', conflict_copy: null };
  }
  if (!node.sync_meta.updated_at) node.sync_meta.updated_at = new Date(0).toISOString();
  if (!node.sync_meta.device_id) node.sync_meta.device_id = 'pc';
  if (!node.raw_immutable) {
    const rawFallback = node.raw_full_text || (node.human_layer && node.human_layer.raw_notes) || node.human_notes || '';
    node.raw_immutable = typeof rawFallback === 'string'
      ? { text: rawFallback, source_artifact: node.sync_meta.origin_source || 'seed', content_hash: sha256(rawFallback).slice(0, 16) }
      : rawFallback;
  }
  if (!node.tri_modal || typeof node.tri_modal !== 'object') {
    node.tri_modal = {
      human_text: node.human_notes || (node.human_layer && node.human_layer.raw_notes) || (node.human_layer && node.human_layer.summary) || '',
      ai_logic: node.ai_explanation || (node.ai_layer && node.ai_layer.helper_notes) || '',
      lean_code: (node.ai_layer && node.ai_layer.code_snippet) || '',
      lean_status: 'N/A'
    };
  }
  if (!node.topology || typeof node.topology !== 'object') {
    node.topology = {
      inputs_from: Array.isArray(node.inputs_from) ? node.inputs_from : [],
      outputs_to: Array.isArray(node.ai_layer.edges) ? node.ai_layer.edges : [],
      banned_pairs: Array.isArray(node.disjoint_locks) ? node.disjoint_locks : [],
      relatedness_scores: (node.connector_relatedness && typeof node.connector_relatedness === 'object') ? node.connector_relatedness : {}
    };
  }
  if (!node.verify_emotion || typeof node.verify_emotion !== 'object') {
    const urgScore = Number((node.ai_layer && node.ai_layer.foreground_urgency) || 1);
    node.verify_emotion = {
      sandbox_type: 'web_worker',
      locked_assertions: [],
      status: 'NEEDS_HUMAN',
      proof_output: '',
      retry_count: 0,
      urgency: urgScore >= 7 ? 3 : (urgScore >= 4 ? 2 : 1),
      urgency_score: urgScore,
      receipts_ledger: []
    };
  } else if (node.verify_emotion.urgency_score === undefined) {
    node.verify_emotion.urgency_score = Number((node.ai_layer && node.ai_layer.foreground_urgency) || node.verify_emotion.urgency || 1);
  }
  if (Array.isArray(node.verify_emotion.receipts_ledger)) {
    node.verify_emotion.receipts_ledger = node.verify_emotion.receipts_ledger
      .slice(-10)
      .map(r => (r && typeof r === 'object') ? { ...r, prevSnapshot: null } : r);
  }
  if (node.human_layer && node.human_layer.spatial_pos) {
    const sx = Number(node.human_layer.spatial_pos.x);
    const sy = Number(node.human_layer.spatial_pos.y);
    if (!Number.isFinite(sx) || sx < 60 || sx > 6000) node.human_layer.spatial_pos.x = 120;
    if (!Number.isFinite(sy) || sy < 60 || sy > 6000) node.human_layer.spatial_pos.y = 120;
  }
  if (node.webLayout && typeof node.webLayout === 'object') {
    if (!Number.isFinite(node.webLayout.x) || node.webLayout.x < 60 || node.webLayout.x > 6000) node.webLayout.x = 120;
    if (!Number.isFinite(node.webLayout.y) || node.webLayout.y < 60 || node.webLayout.y > 6000) node.webLayout.y = 120;
    node.webLayout.vx = 0;
    node.webLayout.vy = 0;
  }

  // V3.6 NODE_KNOWLEDGE_RECORD fields
  if (!node.human_layer || typeof node.human_layer !== 'object') node.human_layer = {};
  node.title = String(node.title || node.human_layer.summary || (node.cognitive && node.cognitive.title) || node.id);
  node.human_layer.summary = node.human_layer.summary || node.title;
  node.contents = String(node.contents !== undefined ? node.contents : (node.human_layer.raw_notes || node.human_notes || node.ai_explanation || ''));

  const usesList = Array.from(new Set([
    ...(Array.isArray(node.connectors && node.connectors.uses) ? node.connectors.uses : []),
    ...(Array.isArray(node.topology && node.topology.outputs_to) ? node.topology.outputs_to : []),
    ...(Array.isArray(node.ai_layer && node.ai_layer.edges) ? node.ai_layer.edges : [])
  ].filter(Boolean)));
  const usedByList = Array.from(new Set([
    ...(Array.isArray(node.connectors && node.connectors.used_by) ? node.connectors.used_by : []),
    ...(Array.isArray(node.topology && node.topology.inputs_from) ? node.topology.inputs_from : [])
  ].filter(Boolean)));
  const closenessMap = (node.connectors && node.connectors.closeness_scores && typeof node.connectors.closeness_scores === 'object')
    ? node.connectors.closeness_scores
    : ((node.topology && node.topology.relatedness_scores && typeof node.topology.relatedness_scores === 'object') ? node.topology.relatedness_scores : {});
  node.connectors = {
    uses: usesList,
    used_by: usedByList,
    closeness_scores: closenessMap
  };

  if (!node.story_meaning || typeof node.story_meaning !== 'object') node.story_meaning = {};
  if (!node.story_meaning.plain_meaning) {
    node.story_meaning.plain_meaning = String(node.ai_explanation || node.contents || `${node.title} handles its role inside ${node.room}.`).slice(0, 400);
  }
  if (!node.story_meaning.why_belongs) {
    node.story_meaning.why_belongs = `Belongs in "${node.room}" (${usesList.length} outgoing, ${usedByList.length} incoming links).`;
  }
  if (!node.story_meaning.logic_flow) {
    node.story_meaning.logic_flow = String(node.pseudocode || (node.tri_modal && node.tri_modal.ai_logic) || node.contents || '').slice(0, 400);
  }
  if (!Array.isArray(node.story_meaning.related_topics)) {
    node.story_meaning.related_topics = [node.room].filter(Boolean);
  }

  if (!node.ai_reasoning || typeof node.ai_reasoning !== 'object') node.ai_reasoning = {};
  if (typeof node.ai_reasoning.last_thought !== 'string') node.ai_reasoning.last_thought = '';
  if (!Array.isArray(node.ai_reasoning.planned_actions)) node.ai_reasoning.planned_actions = [];
  if (!Array.isArray(node.ai_reasoning.execution_log)) node.ai_reasoning.execution_log = [];

  return node;
}

function nodeContentSignature(node) {
  return sha256(JSON.stringify({
    summary: node.human_layer && node.human_layer.summary,
    raw_notes: node.human_layer && node.human_layer.raw_notes,
    human_notes: node.human_notes,
    cognitive: node.cognitive,
    code_snippet: node.ai_layer && node.ai_layer.code_snippet,
    locked_assertions: node.verify_emotion && node.verify_emotion.locked_assertions,
    urgencyKind: node.urgencyKind || 'preference',
    skipped: Boolean(node.skipped)
  }));
}

function mergeNodesLWW(existingNodes, incomingNodes, incomingDeviceId) {
  const byId = new Map();
  const conflicts = [];
  for (const raw of existingNodes) {
    const n = normalizeServerNode(JSON.parse(JSON.stringify(raw)));
    if (n && n.id) byId.set(n.id, n);
  }
  for (const rawIn of incomingNodes) {
    const inc = normalizeServerNode(JSON.parse(JSON.stringify(rawIn)));
    if (!inc || !inc.id) continue;
    const cur = byId.get(inc.id);
    if (!cur) { byId.set(inc.id, inc); continue; }

    const tCur = Date.parse(cur.sync_meta.updated_at || 0) || 0;
    const tInc = Date.parse(inc.sync_meta.updated_at || 0) || 0;
    const devCur = cur.sync_meta.device_id || 'pc';
    const devInc = inc.sync_meta.device_id || incomingDeviceId || 'pc';
    const sigCur = nodeContentSignature(cur);
    const sigInc = nodeContentSignature(inc);

    if (cur.verify_emotion.status === 'DEVICE_CONFLICT' && inc.verify_emotion.status !== 'DEVICE_CONFLICT' && !inc.sync_meta.conflict_copy && tInc >= tCur) {
      byId.set(inc.id, inc);
      continue;
    }

    if (devCur !== devInc && sigCur !== sigInc && tCur > 0 && tInc > 0 && Math.abs(tInc - tCur) <= 600000) {
      const winner = tInc >= tCur ? inc : cur;
      const loser = tInc >= tCur ? cur : inc;
      winner.sync_meta.conflict_copy = {
        device_id: loser.sync_meta.device_id,
        updated_at: loser.sync_meta.updated_at,
        summary: loser.human_layer && loser.human_layer.summary,
        human_notes: loser.human_notes || '',
        raw_notes: loser.human_layer && loser.human_layer.raw_notes,
        code_snippet: loser.ai_layer && loser.ai_layer.code_snippet,
        cognitive: loser.cognitive || null
      };
      winner.verify_emotion.status = 'DEVICE_CONFLICT';
      winner.verify_emotion.urgency = 3;
      winner.verify_emotion.urgency_score = 10;
      if (winner.ai_layer) winner.ai_layer.foreground_urgency = 10;
      byId.set(inc.id, winner);
      conflicts.push(inc.id);
      continue;
    }
    if (tInc >= tCur) byId.set(inc.id, inc);
  }
  return { merged: Array.from(byId.values()), conflicts };
}

function validateLocalTarget(projectId, requestedFile) {
  const pid = String(projectId || 'Auto_Pitcher').trim();
  const rawInput = `${pid} ${requestedFile || ''}`;
  if (/(?:https?|ftp|ws|wss|ssh|file):\/\//i.test(rawInput) || /\b\d{1,3}(?:\.\d{1,3}){3}\b/.test(requestedFile || '')) {
    return { ok: false, status: 403, error: 'LOCAL_ONLY_TARGET: Remote URLs and IP targets are permanently blocked.' };
  }
  if (requestedFile && (requestedFile.includes('..') || path.isAbsolute(requestedFile))) {
    return { ok: false, status: 403, error: 'LOCAL_ONLY_TARGET: Path traversal or outside-workspace paths are blocked.' };
  }
  const dogfoodGate = evalServerAuthGate({
    request_authorized: true,
    targets_live_runtime: pid === 'Penny_Self_Target' && !IS_DOGFOOD_TARGET,
    lean_binary_ready: true
  });
  if (!dogfoodGate.allow_server_mutation) {
    return { ok: false, status: 403, error: 'DOGFOOD_GUARD: Penny_Self_Target must target cloned /target_penny on port 3001, never host port 3000.' };
  }
  const entry = ALLOWED_PROJECT_ROOTS[pid];
  if (!entry) return { ok: false, status: 400, error: `Unknown project_id "${pid}".` };
  return { ok: true, projectId: pid, entry };
}

function scanAllowlistedDirectory(rootDir, extensions) {
  if (!fs.existsSync(rootDir)) return { ok: false, error: `ENV_MISSING: Local directory not found: ${rootDir}` };
  const files = [];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.name === 'node_modules' || ent.name.startsWith('.')) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (extensions.includes(path.extname(ent.name).toLowerCase())) {
        files.push({ rel: path.relative(rootDir, full).replace(/\\/g, '/'), content: fs.readFileSync(full, 'utf8') });
      }
    }
  };
  walk(rootDir);
  return { ok: true, files };
}

function runZeroEgressSandbox(code, lockedAssertions) {
  const assertions = Array.isArray(lockedAssertions) ? lockedAssertions : [];
  // Null-prototype guest realm with ZERO host-realm functions attached and
  // dynamic code generation (eval / Function / wasm) disabled to block
  // constructor.constructor escapes.
  const sandbox = Object.create(null);
  const context = vm.createContext(sandbox, {
    codeGeneration: { strings: false, wasm: false }
  });
  const tag = crypto.randomBytes(6).toString('hex');
  const logsKey = `__pLogs_${tag}`;
  const assertsKey = `__pAsserts_${tag}`;
  const initKey = `__pInit_${tag}`;

  const bootstrap = `
    "use strict";
    const _init = globalThis[${JSON.stringify(initKey)}];
    delete globalThis[${JSON.stringify(initKey)}];
    const _logs = [];
    const _asserts = [];
    Object.defineProperty(globalThis, ${JSON.stringify(logsKey)}, { value: _logs, enumerable: false, configurable: false, writable: false });
    Object.defineProperty(globalThis, ${JSON.stringify(assertsKey)}, { value: _asserts, enumerable: false, configurable: false, writable: false });
    const _fmt = (a) => {
      if (a && typeof a === 'object') {
        try { return JSON.stringify(a); } catch (_) { return String(a); }
      }
      return String(a);
    };
    const _egress = (api) => () => {
      throw new Error('EGRESS_BLOCKED: ZERO_EGRESS_SANDBOX forbids outbound network/host call (' + api + '). Mock via locked_assertions[].');
    };
    globalThis.console = {
      log: (...args) => _logs.push(args.map(_fmt).join(' ')),
      warn: (...args) => _logs.push('[WARN] ' + args.map(String).join(' ')),
      error: (...args) => _logs.push('[ERR] ' + args.map(String).join(' '))
    };
    globalThis.Logger = {
      log: (...args) => _logs.push(args.map(_fmt).join(' '))
    };
    globalThis.assert = (cond, msg) => {
      if (!cond) throw new Error('ASSERTION_FAIL: ' + (msg || 'Assertion returned false'));
      _asserts.push('PASS: ' + (msg || 'ok'));
    };
    globalThis.LOCKED_ASSERTIONS = Array.isArray(_init) ? _init.slice() : [];
    globalThis.UrlFetchApp = { fetch: _egress('UrlFetchApp.fetch') };
    globalThis.fetch = _egress('fetch');
    globalThis.XMLHttpRequest = _egress('XMLHttpRequest');
    globalThis.WebSocket = _egress('WebSocket');
    globalThis.EventSource = _egress('EventSource');
    globalThis.require = _egress('require');
    globalThis.process = undefined;
    globalThis.global = undefined;
    globalThis.Buffer = undefined;
    globalThis.setTimeout = undefined;
    globalThis.setInterval = undefined;
    try { Object.freeze(Object.prototype); } catch (_) {}
    try { Object.freeze(Function.prototype); } catch (_) {}
  `;

  sandbox[initKey] = JSON.stringify(assertions);
  vm.runInContext(
    `globalThis[${JSON.stringify(initKey)}] = JSON.parse(globalThis[${JSON.stringify(initKey)}]);\n${bootstrap}`,
    context,
    { timeout: 500, filename: 'sandbox_bootstrap.vm.js' }
  );

  const extractState = () => {
    try {
      const raw = vm.runInContext(
        `JSON.stringify({ logs: globalThis[${JSON.stringify(logsKey)}] || [], assertionResults: globalThis[${JSON.stringify(assertsKey)}] || [] })`,
        context,
        { timeout: 300, filename: 'sandbox_extract.vm.js' }
      );
      const parsed = JSON.parse(raw || '{}');
      return {
        logs: Array.isArray(parsed.logs) ? parsed.logs : [],
        assertionResults: Array.isArray(parsed.assertionResults) ? parsed.assertionResults : []
      };
    } catch (_) {
      return { logs: [], assertionResults: [] };
    }
  };

  const start = Date.now();
  try {
    const result = vm.runInContext(`"use strict";\n${String(code || '')}`, context, { timeout: 1500, filename: 'leaf0_sandbox.vm.js' });
    for (const rule of assertions) {
      const trimmed = String(rule || '').trim();
      if (!trimmed) continue;
      if (/^assert\s*\(/i.test(trimmed)) {
        vm.runInContext(trimmed, context, { timeout: 500, filename: 'locked_assertion.vm.js' });
      } else {
        vm.runInContext(
          `globalThis[${JSON.stringify(assertsKey)}].push(${JSON.stringify(`LOCKED_RULE: ${trimmed}`)})`,
          context,
          { timeout: 300, filename: 'locked_rule.vm.js' }
        );
      }
    }
    const { logs, assertionResults } = extractState();
    const durationMs = Date.now() - start;
    return {
      ok: true,
      sandbox_type: 'node_local',
      duration_ms: durationMs,
      result: result === undefined ? 'undefined' : String(result),
      logs,
      assertion_results: assertionResults,
      proof_output: [`✅ ZERO_EGRESS_SANDBOX PASS (${durationMs}ms)`, ...assertionResults, ...logs].join('\n')
    };
  } catch (err) {
    const msg = err && err.message ? err.message : String(err);
    const { logs } = extractState();
    let error_kind = 'LOGIC_ERROR';
    if (/EGRESS_BLOCKED/i.test(msg)) error_kind = 'EGRESS_BLOCKED';
    else if (/SyntaxError/i.test((err && err.name) || msg)) error_kind = 'SYNTAX_ERROR';
    else if (/ASSERTION_FAIL/i.test(msg)) error_kind = 'ASSERTION_FAIL';
    else if (/ENOENT|ECONNREFUSED|PORT_REFUSED|ENV_MISSING/i.test(msg)) error_kind = 'ENV_BLOCKER';
    else if (/Script execution timed out/i.test(msg)) error_kind = 'TIMEOUT';
    else if (/Code generation from strings disallowed|EvalError/i.test(msg)) error_kind = 'SANDBOX_ESCAPE_BLOCKED';
    return {
      ok: false,
      sandbox_type: 'node_local',
      error_kind,
      error: msg,
      logs,
      proof_output: [`❌ ${error_kind}: ${msg}`, ...logs].join('\n')
    };
  }
}

const {
  findLocalLeanBinary,
  findLocalLeanBinaryAsync,
  runRealLean4Verify
} = leanRunner;

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Penny-User, X-Penny-Auth'
  });
  res.end(JSON.stringify(data));
}

const OWNER_FIREBASE_UID = String(process.env.PENNY_OWNER_FIREBASE_UID || '').trim();
const FIREBASE_HOSTING_URL = String(process.env.PENNY_FIREBASE_HOSTING_URL || '').trim().replace(/\/+$/, '');
const _firebaseTokenCache = new Map();
let cachedFirebaseInitJson = null;

function fetchPublicFirebaseInitJson() {
  if (cachedFirebaseInitJson) return Promise.resolve(cachedFirebaseInitJson);
  if (!FIREBASE_HOSTING_URL) return Promise.resolve(null);
  return new Promise((resolve) => {
    const req = https.get(`${FIREBASE_HOSTING_URL}/__/firebase/init.json`, { timeout: 5000 }, (resp) => {
      let raw = '';
      resp.on('data', (chunk) => { raw += chunk.toString('utf8'); });
      resp.on('end', () => {
        try {
          if (resp.statusCode >= 200 && resp.statusCode < 300) {
            const parsed = JSON.parse(raw || '{}');
            if (parsed && parsed.apiKey && parsed.projectId) {
              cachedFirebaseInitJson = parsed;
              resolve(parsed);
              return;
            }
          }
        } catch (_) {}
        resolve(null);
      });
    });
    req.on('timeout', () => {
      req.destroy();
      resolve(null);
    });
    req.on('error', () => { resolve(null); });
  });
}

function sanitizeUsername(raw) {
  const cleaned = String(raw || '').trim().replace(/[^a-zA-Z0-9 _.-]/g, '').slice(0, 32).trim();
  const displayName = cleaned || 'penny';
  return {
    userId: displayName.toLowerCase().replace(/\s+/g, '_'),
    displayName
  };
}

function isLoopbackRequest(req) {
  const ip = String((req && req.socket && req.socket.remoteAddress) || '').trim();
  const host = String((req && req.headers && req.headers.host) || '').toLowerCase();
  const forwarded = Boolean(req && req.headers && (req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for']));
  if (forwarded) return false;
  return (ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1') && (host.startsWith('localhost') || host.startsWith('127.0.0.1'));
}

function getAllowedFirebaseUids(sessionsMap = null) {
  const map = sessionsMap || loadSessionsMap();
  const rawList = (map && map._global && Array.isArray(map._global.allowedFirebaseUids))
    ? map._global.allowedFirebaseUids
    : [];
  const envList = String(process.env.PENNY_ALLOWED_UIDS || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  const set = new Set([OWNER_FIREBASE_UID, ...rawList.map(s => String(s || '').trim()).filter(Boolean), ...envList]);
  return Array.from(set);
}

function getStoredFirebaseWebApiKey(sessionsMap = null) {
  const map = sessionsMap || loadSessionsMap();
  return String((map && map._global && map._global.firebaseWebApiKey) || process.env.FIREBASE_WEB_API_KEY || '').trim();
}

function httpsPostJson(urlStr, payloadObj) {
  return pennyIo.httpRequestJson(urlStr, 'POST', payloadObj || {}, 8000)
    .then(r => ({ status: r.status, json: r.json }));
}

async function verifyFirebaseIdTokenServer(idToken, apiKey) {
  const token = String(idToken || '').trim();
  const key = String(apiKey || '').trim();
  if (!token || !key) return { ok: false, reason: 'missing_token_or_key' };

  const cached = _firebaseTokenCache.get(token);
  if (cached && cached.expiresAt > Date.now()) {
    return { ok: true, user: cached.user };
  }

  try {
    const resp = await httpsPostJson(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(key)}`,
      { idToken: token }
    );
    const user = resp && resp.status === 200 && resp.json && Array.isArray(resp.json.users)
      ? resp.json.users[0]
      : null;
    if (!user || !user.localId || user.disabled) {
      _firebaseTokenCache.delete(token);
      return { ok: false, reason: 'invalid_token' };
    }
    const cleanUser = {
      uid: String(user.localId),
      email: String(user.email || ''),
      displayName: String(user.displayName || (user.email ? user.email.split('@')[0] : user.localId.slice(0, 8)))
    };
    _firebaseTokenCache.set(token, { user: cleanUser, expiresAt: Date.now() + 5 * 60 * 1000 });
    if (_firebaseTokenCache.size > 200) {
      const firstKey = _firebaseTokenCache.keys().next().value;
      if (firstKey) _firebaseTokenCache.delete(firstKey);
    }
    return { ok: true, user: cleanUser };
  } catch (err) {
    return { ok: false, reason: 'verify_network_error' };
  }
}

function ensureLocalCliToken() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(LOCAL_TOKEN_PATH)) {
      const existing = fs.readFileSync(LOCAL_TOKEN_PATH, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    const token = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(LOCAL_TOKEN_PATH, token + '\n', { encoding: 'utf8', mode: 0o600 });
    return token;
  } catch (_) {
    return '';
  }
}

function timingSafeMatch(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (!bufA.length || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

async function isAuthorizedRequest(req, parsedUrl = null) {
  if (process.env.PENNY_AUTH_DISABLED === '1') {
    const u = sanitizeUsername(req.headers['x-penny-user'] || 'penny');
    req.authUser = u.userId;
    req.authDisplayName = u.displayName;
    req.isOwner = true;
    return true;
  }
  const rawAuth = String(req.headers.authorization || '');
  if (rawAuth.startsWith('LocalToken ') && isLoopbackRequest(req)) {
    const provided = rawAuth.slice(11).trim();
    const expected = ensureLocalCliToken();
    if (expected && timingSafeMatch(provided, expected)) {
      const u = sanitizeUsername(req.headers['x-penny-user'] || 'local-cli');
      req.authUser = OWNER_FIREBASE_UID;
      req.authDisplayName = u.displayName || 'Local CLI';
      req.isOwner = true;
      return true;
    }
  }
  let token = rawAuth.startsWith('Bearer ') ? rawAuth.slice(7).trim() : '';
  if (!token && parsedUrl && parsedUrl.searchParams) {
    token = String(parsedUrl.searchParams.get('token') || '').trim();
  }
  const sessionsMap = loadSessionsMap();
  const apiKey = getStoredFirebaseWebApiKey(sessionsMap);
  if (!token || !apiKey) return false;

  const check = await verifyFirebaseIdTokenServer(token, apiKey);
  if (!check.ok || !check.user) return false;

  const allowedUids = getAllowedFirebaseUids(sessionsMap);
  if (allowedUids.length && !allowedUids.includes(check.user.uid)) {
    return false;
  }

  const u = sanitizeUsername(check.user.displayName || check.user.email || check.user.uid);
  req.authUser = check.user.uid;
  req.authDisplayName = u.displayName;
  req.authEmail = check.user.email;
  req.isOwner = check.user.uid === OWNER_FIREBASE_UID;
  return true;
}

const VALID_MOBILE_VIEWS = new Set(['zone', 'web', 'rooms', 'emotion', 'split']);

function ensureSessionsFile() {
  if (!fs.existsSync(SESSIONS_PATH)) {
    fs.writeFileSync(SESSIONS_PATH, JSON.stringify({}, null, 2), 'utf8');
  }
}

function loadSessionsMap() {
  ensureSessionsFile();
  try {
    const parsed = JSON.parse(fs.readFileSync(SESSIONS_PATH, 'utf8'));
    return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
  } catch (e) {
    return {};
  }
}

function writeJsonAtomic(targetPath, data) {
  pennyIo.writeJsonAtomic(targetPath, data);
}

function saveSessionsMap(map) {
  writeJsonAtomic(SESSIONS_PATH, map || {});
}

function getOrCreateUserSession(userId, displayName, defaults = {}) {
  const sessions = loadSessionsMap();
  const key = userId || 'penny';
  if (!sessions[key]) {
    sessions[key] = {
      userId: key,
      displayName: displayName || key,
      projectId: defaults.projectId || (IS_DOGFOOD_TARGET ? 'Penny_Self_Target' : 'Auto_Pitcher'),
      activeView: VALID_MOBILE_VIEWS.has(defaults.activeView) ? defaults.activeView : 'zone',
      activeFocusNodeId: defaults.activeFocusNodeId || null,
      deviceId: defaults.deviceId || 'mobile',
      syncMeta: {
        updatedAt: new Date().toISOString(),
        deviceId: defaults.deviceId || 'mobile',
        userId: key,
        originSource: 'session_init'
      }
    };
    saveSessionsMap(sessions);
  }
  return sessions[key];
}

function updateUserSession(userId, displayName, patch = {}, opts = {}) {
  const sessions = loadSessionsMap();
  const key = userId || 'penny';
  const prev = sessions[key] || getOrCreateUserSession(key, displayName);
  const nextView = VALID_MOBILE_VIEWS.has(patch.activeView) ? patch.activeView : prev.activeView;
  const nextDevice = patch.deviceId || prev.deviceId || 'mobile';
  const incomingMeta = (patch.syncMeta && typeof patch.syncMeta === 'object') ? patch.syncMeta : {};
  const nextSession = {
    userId: key,
    displayName: displayName || prev.displayName || key,
    projectId: patch.projectId || prev.projectId || 'Auto_Pitcher',
    activeView: nextView,
    activeFocusNodeId: patch.activeFocusNodeId !== undefined ? patch.activeFocusNodeId : prev.activeFocusNodeId,
    deviceId: nextDevice,
    syncMeta: {
      updatedAt: incomingMeta.updatedAt || patch.updatedAt || new Date().toISOString(),
      deviceId: incomingMeta.deviceId || nextDevice,
      userId: key,
      originSource: incomingMeta.originSource || patch.originSource || 'mobile_view_switch'
    }
  };
  const allowGlobal = opts && opts.isOwner === true;
  if (allowGlobal) {
    if (patch.firebaseDbUrl !== undefined) {
      sessions._global = sessions._global || {};
      sessions._global.firebaseDbUrl = String(patch.firebaseDbUrl || '').trim();
    }
    if (patch.firebaseWebApiKey !== undefined) {
      sessions._global = sessions._global || {};
      sessions._global.firebaseWebApiKey = String(patch.firebaseWebApiKey || '').trim();
    }
    if (patch.allowedFirebaseUids !== undefined) {
      const incoming = Array.isArray(patch.allowedFirebaseUids)
        ? patch.allowedFirebaseUids
        : String(patch.allowedFirebaseUids || '').split(/[\s,]+/);
      const cleanSet = new Set([OWNER_FIREBASE_UID, ...incoming.map(s => String(s || '').trim()).filter(Boolean)]);
      sessions._global = sessions._global || {};
      sessions._global.allowedFirebaseUids = Array.from(cleanSet);
    }
  }
  sessions[key] = nextSession;
  saveSessionsMap(sessions);
  return nextSession;
}

function readNodesSafe() {
  ensureNodesFile();
  try {
    const data = JSON.parse(fs.readFileSync(NODES_PATH, 'utf8'));
    return Array.isArray(data) ? data : [];
  } catch (e) {
    return [];
  }
}

function writeNodesSafe(nodes) {
  writeJsonAtomic(NODES_PATH, nodes);
}

function readConsoleStateSafe() {
  return pennyIo.readConsoleStateFile(CONSOLE_PATH, ExocortexEngine, { createIfMissing: true });
}

function writeConsoleStateSafe(consoleState) {
  return pennyIo.writeConsoleStateFile(CONSOLE_PATH, consoleState, ExocortexEngine);
}

function callGeminiConsoleSingle(apiKey, model, combinedPrompt) {
  return new Promise((resolve, reject) => {
    const cleanKey = String(apiKey || '').trim();
    if (!cleanKey) {
      const e = new Error('NO_API_KEY');
      e.errorCode = ExocortexEngine.ERROR_CODES.ERR_LLM_NO_API_KEY;
      reject(e);
      return;
    }
    const modelName = String(model || 'gemini-flash-latest').replace(/^models\//, '').replace(/[^a-zA-Z0-9._-]/g, '');
    const started = Date.now();
    const payload = JSON.stringify({
      contents: [{ parts: [{ text: combinedPrompt }] }],
      generationConfig: { temperature: 0.3 }
    });
    const req = https.request({
      hostname: 'generativelanguage.googleapis.com',
      path: `/v1beta/models/${modelName}:generateContent`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-goog-api-key': cleanKey,
        'Content-Length': Buffer.byteLength(payload)
      },
      timeout: 25000
    }, (resp) => {
      let raw = '';
      resp.on('data', chunk => { raw += chunk.toString(); });
      resp.on('end', () => {
        const latencyMs = Date.now() - started;
        if (resp.statusCode < 200 || resp.statusCode >= 300) {
          let errMsg = `GEMINI_HTTP_${resp.statusCode}`;
          let apiStatus = '';
          try {
            const parsedErr = JSON.parse(raw);
            if (parsedErr && parsedErr.error) {
              if (parsedErr.error.message) errMsg = parsedErr.error.message;
              if (parsedErr.error.status) apiStatus = String(parsedErr.error.status);
            }
          } catch (_) {}
          const err = new Error(errMsg);
          err.statusCode = resp.statusCode;
          err.apiStatus = apiStatus;
          err.errorCode = resp.statusCode === 404
            ? ExocortexEngine.ERROR_CODES.ERR_LLM_MODEL_404
            : ExocortexEngine.ERROR_CODES.ERR_LLM_HTTP_ERROR;
          err.latencyMs = latencyMs;
          reject(err);
          return;
        }
        try {
          const outer = JSON.parse(raw);
          const candidate = outer && outer.candidates && outer.candidates[0];
          const finishReason = candidate && candidate.finishReason ? String(candidate.finishReason) : '';
          const rawText = candidate && candidate.content && candidate.content.parts && candidate.content.parts[0] && candidate.content.parts[0].text;
          const text = String(rawText || '').trim();
          const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
          let jsonParsed = false;
          let jsonParseError = '';
          if (cleaned.startsWith('{') && cleaned.endsWith('}')) {
            try {
              const parsed = JSON.parse(cleaned);
              if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                jsonParsed = true;
                parsed._meta = {
                  model_used: modelName,
                  http_status: resp.statusCode,
                  latency_ms: latencyMs,
                  finish_reason: finishReason,
                  json_parsed: true
                };
                resolve(parsed);
                return;
              }
            } catch (je) {
              jsonParseError = je.message;
            }
          }
          resolve({
            reply: text || 'Logged.',
            _meta: {
              model_used: modelName,
              http_status: resp.statusCode,
              latency_ms: latencyMs,
              finish_reason: finishReason,
              json_parsed: jsonParsed,
              json_parse_error: jsonParseError
            }
          });
        } catch (err) {
          err.errorCode = ExocortexEngine.ERROR_CODES.ERR_LLM_JSON_PARSE;
          err.statusCode = resp.statusCode;
          reject(err);
        }
      });
    });
    req.on('timeout', () => {
      const e = new Error('GEMINI_TIMEOUT');
      e.errorCode = ExocortexEngine.ERROR_CODES.ERR_LLM_HTTP_ERROR;
      req.destroy(e);
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

async function callGeminiConsole(apiKey, model, systemInstruction, prompt) {
  const combinedPrompt = systemInstruction ? `${systemInstruction}\n\n${prompt}` : prompt;
  const candidates = Array.from(new Set([
    String(model || '').replace(/^models\//, '').trim(),
    'gemini-flash-latest',
    'gemini-2.5-flash',
    'gemini-2.0-flash'
  ].filter(Boolean)));
  const modelsTried = [];
  let lastErr = new Error('GEMINI_UNAVAILABLE');
  for (const m of candidates) {
    modelsTried.push(m);
    try {
      const res = await callGeminiConsoleSingle(apiKey, m, combinedPrompt);
      if (res && res._meta) res._meta.models_tried = modelsTried.slice();
      return res;
    } catch (err) {
      lastErr = err;
      err.modelsTried = modelsTried.slice();
      if (err && err.statusCode === 404) continue;
      throw err;
    }
  }
  throw lastErr;
}

async function runBlindSteBackTranslation(leanCode, apiKey) {
  const cleanKey = String(apiKey || '').trim();
  const code = String(leanCode || '').trim();
  if (!cleanKey || !code) return null;
  const sys = 'You are an isolated Lean 4 to ASD-STE100 Plain English translator. You see ONLY the Lean 4 theorem below (never assume unstated context). Return JSON only: {"ste_if":[...],"ste_do":"...","ste_then":"...","ste_sentence":"IF ... THEN ...","is_vacuous":false}. Set is_vacuous:true if the theorem only proves a trivial tautology like 1=1 or True.';
  try {
    const parsed = await callGeminiConsole(cleanKey, 'gemini-flash-latest', sys, `Translate this Lean 4 code into plain STE:\n\n${code}`);
    if (parsed && typeof parsed === 'object') {
      return {
        ste_if: Array.isArray(parsed.ste_if) ? parsed.ste_if : [],
        ste_do: String(parsed.ste_do || ''),
        ste_then: String(parsed.ste_then || ''),
        ste_sentence: String(parsed.ste_sentence || ''),
        is_vacuous: Boolean(parsed.is_vacuous)
      };
    }
  } catch (_) {}
  return null;
}

async function draftLeanProofForRoom(room, apiKey = '') {
  const cleanKey = String(apiKey || '').trim();
  const r = (room && typeof room === 'object') ? room : {};
  if (String(r.ste_spec || '').trim()) {
    const compiled = ExocortexEngine.compileSteToLean(r.ste_spec, { room_id: r.id });
    if (compiled && compiled.ok && compiled.lean_code) {
      return { ok: true, lean_code: compiled.lean_code, source: 'ste_compiler', spec_hash: compiled.spec_hash, room_id: r.id || null };
    }
  }
  if (cleanKey) {
    const rulesTxt = Array.isArray(r.rules) ? r.rules.filter(x => x && x.status !== 'retired').map(x => `- ${x.directive}`).join('\n') : '';
    const lcTxt = r.logic_contract ? JSON.stringify(r.logic_contract) : '';
    const sys = 'Draft a single pure Lean 4 theorem (zero sorry, zero admit, zero imports) that matches this room title, rules, and logic contract. Return JSON only: {"lean_code":"theorem ..."}';
    const userP = `Title: ${r.title || ''}\nSubject: ${r.subject || ''}\nRules:\n${rulesTxt || '(none)'}\nContract: ${lcTxt || '(none)'}`;
    try {
      const parsed = await callGeminiConsole(cleanKey, 'gemini-flash-latest', sys, userP);
      let cand = String((parsed && (parsed.lean_code || parsed.reply)) || '').replace(/^```(?:lean4?|)\s*/i, '').replace(/\s*```$/i, '').trim();
      if (cand.startsWith('{') && cand.endsWith('}')) {
        try {
          const inner = JSON.parse(cand);
          if (inner && typeof inner.lean_code === 'string') cand = inner.lean_code.trim();
        } catch (_) {}
      }
      if (cand && !cand.startsWith('{')) {
        const pre = ExocortexEngine.precheckLeanContract(cand);
        const conf = pre.ok ? ExocortexEngine.evaluateBackTranslationConformance(r, cand) : { ok: false };
        if (pre.ok && conf.ok) {
          return { ok: true, lean_code: cand, source: 'gemini+conformance', room_id: r.id || null };
        }
      }
    } catch (_) {}
  }
  return {
    ok: true,
    lean_code: ExocortexEngine.draftLeanProofStubFromRoom(r),
    source: 'deterministic_stub',
    room_id: r.id || null
  };
}

async function generateRoomCodeForBuild(room, apiKey = '') {
  const cleanKey = String(apiKey || '').trim();
  const r = (room && typeof room === 'object') ? room : {};
  if (!cleanKey) return '';
  const rulesTxt = Array.isArray(r.rules) ? r.rules.filter(x => x && x.status !== 'retired').map(x => `- ${x.directive}`).join('\n') : '';
  const lcTxt = r.logic_contract ? JSON.stringify(r.logic_contract) : '';
  const sys = 'Generate clean, pure JavaScript implementing this room specification. No fs, no fetch, no eval, no global mutation, and no empty catch blocks. Return JSON only: {"code":"...","filename":"penny_build.js"}';
  const userP = `Title: ${r.title || ''}\nSubject: ${r.subject || ''}\nBody: ${String(r.body || '').slice(0, 1200)}\nRules:\n${rulesTxt || '(none)'}\nContract: ${lcTxt || '(none)'}`;
  try {
    const parsed = await callGeminiConsole(cleanKey, 'gemini-flash-latest', sys, userP);
    const raw = String((parsed && (parsed.code || parsed.reply)) || '').replace(/^```(?:javascript|js)?\s*/i, '').replace(/\s*```$/i, '').trim();
    return raw;
  } catch (_) {
    return '';
  }
}

function readJsonBody(req, maxBytes = 5 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let body = '';
    let size = 0;
    let tooLarge = false;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > maxBytes) {
        tooLarge = true;
        req.destroy();
        reject(new Error('PAYLOAD_TOO_LARGE'));
        return;
      }
      body += chunk.toString();
    });
    req.on('end', () => {
      if (tooLarge) return;
      try {
        resolve(JSON.parse(body || '{}'));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

const sseClients = new Set();
let consoleMutationQueue = Promise.resolve();

let p2pMutationQueue = Promise.resolve();
function withP2pLock(fn) {
  const next = p2pMutationQueue.then(fn, fn);
  p2pMutationQueue = next.catch(() => {});
  return next;
}

function readP2pTestnetSafe() {
  return P2pTestnet.readTestnetState(P2P_TESTNET_PATH);
}

function writeP2pTestnetSafe(state) {
  return P2pTestnet.writeTestnetState(P2P_TESTNET_PATH, state);
}

function withConsoleLock(fn) {
  const next = consoleMutationQueue.then(fn, fn);
  consoleMutationQueue = next.catch(() => {});
  return next;
}

function computeServerStateHash(projectId = null) {
  try {
    const nodes = readNodesSafe().filter(n => !projectId || (n && (n.project_id || 'Auto_Pitcher') === projectId));
    const sessions = loadSessionsMap();
    const cState = readConsoleStateSafe();
    const consoleSig = [
      cState.updated_at || '',
      cState.active_project_id || 'all',
      cState.active_room_id || '',
      Array.isArray(cState.messages) ? cState.messages.length : 0,
      cState.rooms ? Object.keys(cState.rooms).length : 0,
      Array.isArray(cState.proposals) ? cState.proposals.filter(p => p && p.status === 'pending').length : 0
    ].join(':');
    const sig = nodes.map(n => `${n.id || n.node_id}:${n.sync_meta?.updated_at || ''}:${n.resolved ? 1 : 0}:${n.lean_check?.status || ''}`).join('|')
      + '||' + JSON.stringify(sessions)
      + '||' + consoleSig;
    return crypto.createHash('sha1').update(sig).digest('hex').slice(0, 16);
  } catch (_) {
    return Date.now().toString(36);
  }
}

function broadcastServerStateEvent(eventType = 'state_update', details = {}) {
  const projectId = details.projectId || null;
  const payload = JSON.stringify({
    type: eventType,
    projectId,
    stateHash: computeServerStateHash(projectId),
    globalHash: computeServerStateHash(null),
    ts: Date.now(),
    ...details
  });
  for (const client of sseClients) {
    try {
      client.write(`event: state_update\ndata: ${payload}\n\n`);
    } catch (_) {
      sseClients.delete(client);
    }
  }
}

function notifyExternalConsoleUpdate(action = 'mcp_update') {
  try {
    const cState = readConsoleStateSafe();
    broadcastServerStateEvent('console_update', {
      action: String(action || 'mcp_update'),
      activeRoomId: cState.active_room_id,
      activeProjectId: cState.active_project_id
    });
    if (
      process.env.PENNY_DISABLE_CLOUD_WORKER !== '1' &&
      !process.env.PENNY_DATA_DIR &&
      !IS_DOGFOOD_TARGET &&
      pcWorker.hasWorkerAuth()
    ) {
      pcWorkerInstance.syncConsoleWithCloud().catch(() => {});
    }
  } catch (_) {}
}

const pcWorkerInstance = pcWorker.createWorker({
  findLocalLeanBinary,
  runRealLean4Verify,
  readConsoleStateSafe,
  writeConsoleStateSafe,
  broadcastServerStateEvent,
  runZeroEgressSandbox,
  draftLeanProofForRoom,
  generateRoomCodeForBuild,
  withConsoleLock
});

function callGeminiServerSide(apiKey, model, prompt) {
  return new Promise((resolve, reject) => {
    const cleanKey = String(apiKey || '').trim();
    if (!cleanKey) { reject(new Error('NO_API_KEY')); return; }
    const modelName = String(model || 'gemini-2.5-flash').replace(/[^a-zA-Z0-9._-]/g, '');
    const payload = JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.25, responseMimeType: 'application/json' }
    });
    const req = https.request({
      hostname: 'generativelanguage.googleapis.com',
      path: `/v1beta/models/${modelName}:generateContent`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-goog-api-key': cleanKey,
        'Content-Length': Buffer.byteLength(payload)
      },
      timeout: 15000
    }, (resp) => {
      let raw = '';
      resp.on('data', chunk => { raw += chunk.toString(); });
      resp.on('end', () => {
        if (resp.statusCode < 200 || resp.statusCode >= 300) {
          reject(new Error(`GEMINI_HTTP_${resp.statusCode}`));
          return;
        }
        try {
          const outer = JSON.parse(raw);
          const text = outer.candidates && outer.candidates[0] && outer.candidates[0].content && outer.candidates[0].content.parts && outer.candidates[0].content.parts[0] && outer.candidates[0].content.parts[0].text;
          resolve(JSON.parse(text || '{}'));
        } catch (err) {
          reject(err);
        }
      });
    });
    req.on('timeout', () => { req.destroy(new Error('GEMINI_TIMEOUT')); });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

function getActiveCloudflareTunnelUrl() {
  if (process.env.PENNY_TUNNEL_URL) return process.env.PENNY_TUNNEL_URL.trim();
  const tunnelLog = path.join(os.tmpdir(), 'penny_tunnel.log');
  try {
    if (fs.existsSync(tunnelLog)) {
      const content = fs.readFileSync(tunnelLog, 'utf8');
      const matches = content.match(/https:\/\/[a-zA-Z0-9-]+\.trycloudflare\.com/g);
      if (matches && matches.length) {
        return matches[matches.length - 1];
      }
    }
  } catch (_) {}
  return '';
}

async function generateScopedMobileReply(focusNode, neighbors, recentThread, message, authDisplayName, activeView, deviceId, apiKey, model, jargonLevel = 'plain_english') {
  let aiReply = '';
  let pseudocode = '';
  let stagedFix = '';
  let nextQuestion = '';
  let kbActions = [];
  let aiThought = '';
  let plannedActions = [];
  let usedGemini = false;
  if (apiKey) {
    const neighborSummary = neighbors.slice(0, 10).map(nb =>
      `- [${nb.id}] ${(nb.human_layer && nb.human_layer.summary) || nb.id} (${(nb.ai_layer && nb.ai_layer.room_cluster) || 'General'}): ${String(nb.ai_explanation || (nb.human_layer && nb.human_layer.raw_notes) || '').slice(0, 140)}`
    ).join('\n') || 'None';
    const jargonRule = jargonLevel === 'tech_talk'
      ? 'Use full technical details where helpful.'
      : (jargonLevel === 'balanced'
        ? 'Use plain English first, with key names in parentheses only when useful.'
        : 'Use simple everyday Plain English with zero unexplained technical jargon or acronyms.');
    const storyPlain = (focusNode.story_meaning && focusNode.story_meaning.plain_meaning) || '';
    const prompt = `You are Penny Zone AI, an engineering companion helping ${authDisplayName} on mobile (${activeView} view).
${jargonRule}
AGENCY RULE: YOU (Penny) own all graph/system operations (linking nodes, mapping downstream nodes, assigning rooms, querying goals, setting constraints). NEVER instruct the human to perform graph mechanics (never say "Start by linking...", "map downstream execution nodes", or "assign this to a room"). Instead, execute kb_actions yourself when unambiguous, OR ask the human ONLY the plain-English domain question/decision YOU need so YOU can wire the graph for them.
Reason about the Active Focus Node's goal, story meaning, and 1-hop neighbors. Keep reply concise (1-3 sentences).
Active Focus: [${focusNode.id}] ${(focusNode.human_layer && focusNode.human_layer.summary) || focusNode.id}
Story Meaning: ${storyPlain}
Notes: ${focusNode.human_notes || (focusNode.human_layer && focusNode.human_layer.raw_notes) || ''}
1-Hop Neighbors:\n${neighborSummary}
Recent Thread:\n${recentThread}
User (${authDisplayName}): ${message}
Return strict JSON: {"reply":"...","pseudocode":"","staged_fix":"","next_question":"","ai_thought":"1-sentence diagnostic reasoning","planned_actions":["UPDATE_NODE"],"kb_actions":[{"type":"UPDATE_NODE|LINK_NODES|SPLIT_IDEA|MARK_RESOLVED","status":"applied|staged","title":"","contents":"","target_node_id":"","reason":""}]}`;
    try {
      const parsed = await callGeminiServerSide(apiKey, model || 'gemini-2.5-flash', prompt);
      if (parsed && typeof parsed.reply === 'string' && parsed.reply.trim()) {
        aiReply = parsed.reply.trim();
        pseudocode = String(parsed.pseudocode || '').trim();
        stagedFix = String(parsed.staged_fix || '').trim();
        nextQuestion = String(parsed.next_question || '').trim();
        aiThought = String(parsed.ai_thought || '').trim();
        plannedActions = Array.isArray(parsed.planned_actions) ? parsed.planned_actions : [];
        kbActions = Array.isArray(parsed.kb_actions) ? parsed.kb_actions : [];
        usedGemini = true;
      }
    } catch (err) {
      console.warn('[Mobile Chat Gemini Fallback]', err.message);
    }
  }
  if (!aiReply) {
    const title = (focusNode.human_layer && focusNode.human_layer.summary) || focusNode.id;
    const neighborNames = neighbors.slice(0, 4).map(n => (n.human_layer && n.human_layer.summary) || n.id);
    const scopeText = neighborNames.length
      ? `Scoped to "${title}" + ${neighbors.length} 1-hop connector(s) (${neighborNames.join(', ')}).`
      : `Scoped to "${title}" (0 1-hop connectors).`;
    const ruleHit = /\b(fix|add|update|change|bug|todo|must|need)\b/i.test(message);
    if (ruleHit) stagedFix = message;
    aiReply = `${scopeText} Logged note from ${authDisplayName} on ${deviceId}. ${ruleHit ? 'Staged as proposed update for approval.' : 'Thread synced to server.'}`;
    aiThought = `Scoped to "${title}" with ${neighbors.length} 1-hop neighbor(s).`;
    plannedActions = ruleHit ? ['UPDATE_NODE'] : [];
  }
  return { aiReply, pseudocode, stagedFix, nextQuestion, kbActions, aiThought, plannedActions, usedGemini };
}
async function handleMobileChatRequest(payload, authUser, authDisplayName) {
  const projectId = String(payload.projectId || (IS_DOGFOOD_TARGET ? 'Penny_Self_Target' : 'Auto_Pitcher'));
  const mobileDogfoodGate = evalServerAuthGate({
    request_authorized: true,
    targets_live_runtime: projectId === 'Penny_Self_Target' && !IS_DOGFOOD_TARGET,
    lean_binary_ready: true
  });
  if (!mobileDogfoodGate.allow_server_mutation) {
    return { status: 403, body: { ok: false, error: 'DOGFOOD_GUARD: Refusing to mutate Penny_Self_Target on host port 3000.' } };
  }
  const message = String(payload.message || '').trim();
  if (!message) {
    return { status: 400, body: { ok: false, error: 'message is required.' } };
  }
  const deviceId = payload.deviceId === 'pc' ? 'pc' : 'mobile';
  const activeView = VALID_MOBILE_VIEWS.has(payload.activeView) ? payload.activeView : 'zone';
  const updatedAt = payload.updatedAt || new Date().toISOString();
  const focusNodeId = payload.focusNodeId ? String(payload.focusNodeId) : null;
  const neighborhoodIds = Array.isArray(payload.neighborhoodIds) ? payload.neighborhoodIds.map(String) : [];

  const existingNodes = readNodesSafe();
  const projNodes = existingNodes.filter(n => n && (n.project_id || 'Auto_Pitcher') === projectId);
  let focusNode = focusNodeId ? projNodes.find(n => (n.id === focusNodeId || n.node_id === focusNodeId)) : null;
  let isNewMobileNode = false;
  let prevSnapshot = null;

  if (!focusNode) {
    isNewMobileNode = true;
    const newId = focusNodeId || `mobile-note-${Date.now().toString(36)}`;
    focusNode = normalizeServerNode({
      id: newId,
      node_id: newId,
      project_id: projectId,
      node_type: 'note',
      raw_parent_id: null,
      type: 'task',
      human_layer: { summary: message.slice(0, 64), raw_notes: message, spatial_pos: { x: 240, y: 240, z: 0 }, manual_override_lock: false },
      ai_layer: { room_cluster: 'Mobile Field Notes', source_pointer: `Mobile:${authDisplayName}`, status: 'healthy', foreground_urgency: 2, helper_notes: 'Created from mobile Penny chat.', edges: [] },
      chat_history: []
    });
    existingNodes.push(focusNode);
  } else {
    prevSnapshot = JSON.parse(JSON.stringify(focusNode));
    if (prevSnapshot.verify_emotion) prevSnapshot.verify_emotion.receipts_ledger = [];
    focusNode = normalizeServerNode(JSON.parse(JSON.stringify(focusNode)));
  }

  const edgeSet = new Set([...(Array.isArray(focusNode.ai_layer && focusNode.ai_layer.edges) ? focusNode.ai_layer.edges : []), ...neighborhoodIds]);
  const neighbors = projNodes.filter(n => n.id !== focusNode.id && edgeSet.has(n.id));
  if (!Array.isArray(focusNode.chat_history)) focusNode.chat_history = [];
  const recentThread = focusNode.chat_history.slice(-6).map(m => `${String(m.role || 'user').toUpperCase()}: ${m.text || ''}`).join('\n');
  const apiKey = String(payload.apiKey || process.env.GEMINI_API_KEY || DEFAULT_GEMINI_KEY).trim();
  const rawJargon = String(payload.jargonLevel || '').trim().toLowerCase();
  const jargonLevel = (rawJargon === 'tech' || rawJargon === 'tech_talk')
    ? 'tech_talk'
    : (rawJargon === 'balanced' ? 'balanced' : 'plain_english');
  const gen = await generateScopedMobileReply(focusNode, neighbors, recentThread, message, authDisplayName, activeView, deviceId, apiKey, payload.model, jargonLevel);

  focusNode.chat_history.push({ role: 'user', text: message, userId: authUser, displayName: authDisplayName, deviceId, ts: updatedAt, images: [], files: [] });
  focusNode.chat_history.push({ role: 'ai', text: gen.aiReply, pseudocode: gen.pseudocode, staged_fix: gen.stagedFix, userId: authUser, deviceId: 'server', ts: new Date().toISOString() });
  if (gen.stagedFix) focusNode.suggested_fix = gen.stagedFix;
  if (gen.pseudocode) focusNode.pseudocode = gen.pseudocode;
  if (gen.nextQuestion) {
    focusNode.question = gen.nextQuestion;
    focusNode.question_answered = false;
    if (focusNode.cognitive) focusNode.cognitive.active_question = gen.nextQuestion;
  } else if (gen.usedGemini) {
    focusNode.question = '';
    focusNode.active_question = '';
    focusNode.question_answered = true;
    if (focusNode.cognitive) focusNode.cognitive.active_question = '';
  }
  if (focusNode.tri_modal && (gen.pseudocode || gen.aiReply)) {
    const logicParts = [gen.pseudocode ? `Logic: ${gen.pseudocode}` : '', gen.aiReply ? gen.aiReply.slice(0, 240) : ''].filter(Boolean);
    if (logicParts.length) focusNode.tri_modal.ai_logic = logicParts.join(' || ');
  }
  if (!focusNode.ai_reasoning || typeof focusNode.ai_reasoning !== 'object') {
    focusNode.ai_reasoning = { last_thought: '', planned_actions: [], execution_log: [] };
  }
  if (gen.aiThought) focusNode.ai_reasoning.last_thought = gen.aiThought;
  if (Array.isArray(gen.plannedActions) && gen.plannedActions.length) {
    focusNode.ai_reasoning.planned_actions = gen.plannedActions.slice(0, 6);
  }
  if (Array.isArray(gen.kbActions)) {
    gen.kbActions.forEach(act => {
      if (!act || !act.type) return;
      const actType = String(act.type).toUpperCase();
      const actStatus = act.status === 'staged' ? 'staged' : 'applied';
      if (actStatus === 'applied') {
        if (actType === 'UPDATE_NODE') {
          if (act.title && String(act.title).trim()) {
            focusNode.title = String(act.title).trim();
            if (focusNode.human_layer) focusNode.human_layer.summary = focusNode.title;
          }
          if (act.contents && String(act.contents).trim()) {
            focusNode.contents = String(act.contents).trim();
            focusNode.human_notes = focusNode.human_notes ? `${focusNode.human_notes}\n• ${focusNode.contents}` : `• ${focusNode.contents}`;
          }
        } else if (actType === 'MARK_RESOLVED') {
          focusNode.resolved = true;
          focusNode.question_answered = true;
          focusNode.question = '';
          focusNode.active_question = '';
          if (focusNode.verify_emotion) {
            focusNode.verify_emotion.status = 'PASS';
            focusNode.verify_emotion.urgency_score = 1.0;
          }
        } else if (actType === 'LINK_NODES' && act.target_node_id) {
          const tid = String(act.target_node_id).trim();
          if (tid && tid !== focusNode.id) {
            if (!focusNode.connectors) focusNode.connectors = { uses: [], used_by: [], closeness_scores: {} };
            if (!focusNode.connectors.uses.includes(tid)) focusNode.connectors.uses.push(tid);
            if (!focusNode.ai_layer.edges.includes(tid)) focusNode.ai_layer.edges.push(tid);
          }
        }
      }
      focusNode.ai_reasoning.execution_log.push({
        ts: new Date().toISOString(),
        action: `${actType}${act.reason ? ': ' + act.reason : ''}`,
        status: actStatus
      });
    });
    focusNode.ai_reasoning.execution_log = focusNode.ai_reasoning.execution_log.slice(-25);
  }
  focusNode.last_focused_at = Date.now();
  focusNode.sync_meta = {
    updated_at: updatedAt,
    device_id: deviceId,
    user_id: authUser,
    origin_source: 'mobile_chat',
    conflict_copy: (focusNode.sync_meta && focusNode.sync_meta.conflict_copy) || null
  };
  if (!focusNode.verify_emotion || typeof focusNode.verify_emotion !== 'object') focusNode.verify_emotion = {};
  if (!Array.isArray(focusNode.verify_emotion.receipts_ledger)) focusNode.verify_emotion.receipts_ledger = [];
  focusNode.verify_emotion.receipts_ledger.push({
    receiptId: 'rcpt-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6),
    ts: updatedAt,
    userId: authUser,
    displayName: authDisplayName,
    action: isNewMobileNode ? 'create' : 'update',
    summary: `Mobile chat on "${(focusNode.human_layer && focusNode.human_layer.summary) || focusNode.id}": ${message.slice(0, 60)}`,
    nodeId: focusNode.id,
    nodeTitle: (focusNode.human_layer && focusNode.human_layer.summary) || focusNode.id,
    prevSnapshot
  });
  if (focusNode.verify_emotion.receipts_ledger.length > 20) focusNode.verify_emotion.receipts_ledger.shift();

  const { merged, conflicts } = mergeNodesLWW(existingNodes, [focusNode], deviceId);
  writeNodesSafe(merged);
  const updatedFocusNode = merged.find(n => n.id === focusNode.id) || focusNode;
  const session = updateUserSession(authUser, authDisplayName, {
    projectId,
    activeView,
    activeFocusNodeId: updatedFocusNode.id,
    deviceId,
    syncMeta: { updatedAt, deviceId, userId: authUser, originSource: 'mobile_chat' }
  });

  return {
    status: 200,
    body: {
      ok: true,
      userId: authUser,
      displayName: authDisplayName,
      usedGemini: gen.usedGemini,
      reply: gen.aiReply,
      pseudocode: gen.pseudocode,
      staged_fix: gen.stagedFix,
      next_question: gen.nextQuestion,
      node: updatedFocusNode,
      nodes: merged.filter(n => (n.project_id || 'Auto_Pitcher') === projectId),
      conflicts,
      session
    }
  };
}



const server = http.createServer(async (req, res) => {
  ensureNodesFile();
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Penny-User, X-Penny-Auth, Mcp-Session-Id, MCP-Protocol-Version'
    });
    res.end();
    return;
  }

  const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost:' + PORT}`);
  const pathname = parsedUrl.pathname;
  if (await mcpHttpOauth.tryHandle(req, res, parsedUrl)) return;

  // Public shell routes (zero Chrome Basic Auth popup; Firebase login handles access inside Penny)
  if (req.method === 'GET') {
    if (pathname === '/' || pathname === '/index.html') { serveStaticFile('index.html', 'text/html', res); return; }
    if (pathname === '/console' || pathname === '/console.html') { serveStaticFile('console.html', 'text/html', res); return; }
    if (pathname === '/console.css') { serveStaticFile('console.css', 'text/css', res); return; }
    if (pathname === '/console.js') { serveStaticFile('console.js', 'text/javascript', res); return; }
    if (pathname === '/exocortex_engine.js') { serveStaticFile('exocortex_engine.js', 'text/javascript', res); return; }
    if (pathname === '/styles.css') { serveStaticFile('styles.css', 'text/css', res); return; }
    if (pathname === '/app.js') { serveStaticFile('app.js', 'text/javascript', res); return; }
    if (pathname === '/__/firebase/init.json') {
      const cfg = await fetchPublicFirebaseInitJson();
      if (!cfg) {
        sendJson(res, 502, { ok: false, error: 'FIREBASE_INIT_UNAVAILABLE' });
        return;
      }
      const sessions = loadSessionsMap();
      sessions._global = sessions._global || {};
      let changed = false;
      if (cfg.apiKey && !sessions._global.firebaseWebApiKey) {
        sessions._global.firebaseWebApiKey = String(cfg.apiKey).trim();
        changed = true;
      }
      if (cfg.databaseURL && !sessions._global.firebaseDbUrl) {
        sessions._global.firebaseDbUrl = String(cfg.databaseURL).trim().replace(/\/+$/, '');
        changed = true;
      }
      if (changed) saveSessionsMap(sessions);
      sendJson(res, 200, cfg);
      return;
    }
    if (pathname === '/health') {
      const authed = await isAuthorizedRequest(req, parsedUrl);
      const tunnelUrl = getActiveCloudflareTunnelUrl();
      const sessionsMap = loadSessionsMap();
      const projParam = parsedUrl.searchParams.get('project_id') || null;
      const allowedUids = getAllowedFirebaseUids(sessionsMap);
      sendJson(res, 200, {
        ok: true,
        port: PORT,
        mode: IS_DOGFOOD_TARGET ? 'target_penny' : 'host',
        authMode: 'firebase',
        authRequired: process.env.PENNY_AUTH_DISABLED !== '1',
        authenticated: Boolean(authed),
        userId: authed ? req.authUser : null,
        displayName: authed ? req.authDisplayName : null,
        isOwner: Boolean(authed && req.isOwner),
        tunnelUrl,
        stateHash: authed ? computeServerStateHash(projParam) : null,
        globalHash: authed ? computeServerStateHash(null) : null,
        firebaseDbUrl: (sessionsMap._global && sessionsMap._global.firebaseDbUrl) || '',
        firebaseWebApiKey: getStoredFirebaseWebApiKey(sessionsMap),
        allowedFirebaseUids: (authed && req.isOwner) ? allowedUids : undefined
      });
      return;
    }
    if (pathname === '/api/ste/rulebook') {
      sendJson(res, 200, { ok: true, rulebook: ExocortexEngine.getSteLanguageRulebook() });
      return;
    }
    if (pathname === '/api/lean/status') {
      const localLean = findLocalLeanBinary();
      const remoteUrl = String(process.env.LEAN_VERIFIER_URL || '').trim();
      const leanRouteGate = evalServerAuthGate({
        request_authorized: true,
        targets_live_runtime: false,
        lean_binary_ready: Boolean(localLean.found || remoteUrl)
      });
      sendJson(res, 200, {
        ok: true,
        available: leanRouteGate.lean_route_ready,
        engine: localLean.found ? 'local_lean4' : (remoteUrl ? 'cloud_run_proxy' : 'none'),
        lean_version: localLean.version || '',
        remote_url_configured: Boolean(remoteUrl)
      });
      return;
    }
    if (pathname === '/api/worker/status') {
      const authed = isLoopbackRequest(req) || await isAuthorizedRequest(req, parsedUrl);
      if (!authed) {
        sendJson(res, 401, { ok: false, error: 'FIREBASE_AUTH_REQUIRED' });
        return;
      }
      const localLean = findLocalLeanBinary();
      const st = pcWorkerInstance.getStatus();
      sendJson(res, 200, {
        ok: true,
        paired: st.paired,
        running: st.running,
        lean_installed: Boolean(localLean.found),
        lean_version: localLean.version || '',
        worker_status: st
      });
      return;
    }
  }

  if (req.method === 'POST' && pathname === '/api/worker/pair') {
    if (!isLoopbackRequest(req)) {
      sendJson(res, 403, { ok: false, error: 'LOOPBACK_ONLY' });
      return;
    }
    try {
      const payload = await readJsonBody(req, 64 * 1024);
      const refreshToken = String(payload.refreshToken || '').trim();
      const apiKey = String(payload.apiKey || '').trim();
      const dbUrl = String(payload.dbUrl || '').trim();
      const email = String(payload.email || '').trim();
      if (!refreshToken || !apiKey) {
        sendJson(res, 400, { ok: false, error: 'refreshToken and apiKey are required.' });
        return;
      }
      let authed = await isAuthorizedRequest(req, parsedUrl);
      let isOwner = Boolean(authed && req.isOwner);
      if (!isOwner && process.env.PENNY_AUTH_DISABLED !== '1') {
        const rawAuth = String(req.headers.authorization || '');
        const bearer = rawAuth.startsWith('Bearer ') ? rawAuth.slice(7).trim() : '';
        if (bearer) {
          const check = await verifyFirebaseIdTokenServer(bearer, apiKey);
          if (check.ok && check.user && check.user.uid === OWNER_FIREBASE_UID) {
            isOwner = true;
            authed = true;
          }
        }
      }
      if (!authed || !isOwner) {
        sendJson(res, 401, { ok: false, error: 'FIREBASE_OWNER_AUTH_REQUIRED' });
        return;
      }
      const sessions = loadSessionsMap();
      sessions._global = sessions._global || {};
      if (!sessions._global.firebaseWebApiKey) sessions._global.firebaseWebApiKey = apiKey;
      if (dbUrl && !sessions._global.firebaseDbUrl) sessions._global.firebaseDbUrl = dbUrl;
      saveSessionsMap(sessions);

      const startRes = await pcWorkerInstance.start({
        email,
        uid: OWNER_FIREBASE_UID,
        apiKey,
        dbUrl: dbUrl || sessions._global.firebaseDbUrl || '',
        refreshToken
      });
      if (!startRes || !startRes.ok) {
        sendJson(res, 500, { ok: false, error: (startRes && startRes.error) || 'Failed to start worker.' });
        return;
      }
      const localLean = findLocalLeanBinary();
      sendJson(res, 200, {
        ok: true,
        paired: true,
        running: true,
        lean_installed: Boolean(localLean.found),
        lean_version: localLean.version || ''
      });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: 'Worker pair failed: ' + err.message });
    }
    return;
  }

  // Allow one-time Firebase Web API Key bootstrap from localhost or verified owner Firebase token
  if (req.method === 'POST' && pathname === '/api/firebase-config') {
    try {
      const payload = await readJsonBody(req, 64 * 1024);
      const authed = await isAuthorizedRequest(req, parsedUrl);
      const sessionsMap = loadSessionsMap();
      const hasKeyAlready = Boolean(getStoredFirebaseWebApiKey(sessionsMap));
      let ownerBootstrapped = false;
      if (!authed && !hasKeyAlready && payload.firebaseWebApiKey) {
        const rawAuth = String(req.headers.authorization || '');
        const bearer = rawAuth.startsWith('Bearer ') ? rawAuth.slice(7).trim() : '';
        if (bearer) {
          const check = await verifyFirebaseIdTokenServer(bearer, String(payload.firebaseWebApiKey).trim());
          if (check.ok && check.user && check.user.uid === OWNER_FIREBASE_UID) {
            ownerBootstrapped = true;
          }
        }
      }
      const canBootstrap = (isLoopbackRequest(req) && !hasKeyAlready) || ownerBootstrapped;
      if (!canBootstrap && !(authed && req.isOwner)) {
        sendJson(res, 401, { ok: false, error: 'FIREBASE_AUTH_REQUIRED' });
        return;
      }
      const sessions = loadSessionsMap();
      sessions._global = sessions._global || {};
      if (payload.firebaseWebApiKey !== undefined) {
        sessions._global.firebaseWebApiKey = String(payload.firebaseWebApiKey || '').trim();
      }
      if (payload.firebaseDbUrl !== undefined) {
        sessions._global.firebaseDbUrl = String(payload.firebaseDbUrl || '').trim();
      }
      if (payload.allowedFirebaseUids !== undefined && ((authed && req.isOwner) || ownerBootstrapped)) {
        const incoming = Array.isArray(payload.allowedFirebaseUids)
          ? payload.allowedFirebaseUids
          : String(payload.allowedFirebaseUids || '').split(/[\s,]+/);
        sessions._global.allowedFirebaseUids = Array.from(new Set([OWNER_FIREBASE_UID, ...incoming.map(s => String(s || '').trim()).filter(Boolean)]));
      }
      saveSessionsMap(sessions);
      sendJson(res, 200, {
        ok: true,
        firebaseWebApiKey: getStoredFirebaseWebApiKey(sessions),
        firebaseDbUrl: sessions._global.firebaseDbUrl || '',
        allowedFirebaseUids: getAllowedFirebaseUids(sessions)
      });
    } catch (err) {
      const status = err && err.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400;
      sendJson(res, status, { ok: false, error: 'Invalid firebase-config payload: ' + err.message });
    }
    return;
  }

  const authOk = await isAuthorizedRequest(req, parsedUrl);
  const authGate = evalServerAuthGate({
    request_authorized: Boolean(authOk),
    targets_live_runtime: false,
    lean_binary_ready: true
  });
  if (!authGate.allow_server_mutation) {
    sendJson(res, 401, { ok: false, error: 'FIREBASE_AUTH_REQUIRED', message: 'Sign in with Firebase inside Penny.' });
    return;
  }

  console.log(`[HTTP:${PORT}] [${req.authDisplayName}] ${req.method} ${pathname}`);

  if (req.method === 'GET') {
    if (pathname === '/api/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'Access-Control-Allow-Origin': '*'
      });
      const initPayload = JSON.stringify({
        type: 'connected',
        stateHash: computeServerStateHash(parsedUrl.searchParams.get('project_id') || null),
        globalHash: computeServerStateHash(null),
        ts: Date.now()
      });
      res.write(`event: state_update\ndata: ${initPayload}\n\n`);
      sseClients.add(res);
      const keepAlive = setInterval(() => {
        try {
          res.write(`: keepalive ${Date.now()}\n\n`);
        } catch (_) {
          clearInterval(keepAlive);
          sseClients.delete(res);
        }
      }, 15000);
      req.on('close', () => {
        clearInterval(keepAlive);
        sseClients.delete(res);
      });
    } else if (pathname === '/api/session') {
      const session = getOrCreateUserSession(req.authUser, req.authDisplayName);
      sendJson(res, 200, { ok: true, userId: req.authUser, displayName: req.authDisplayName, session });
    }
    else if (pathname === '/api/console/diagnostics') {
      const cState = readConsoleStateSafe();
      const q = parsedUrl.searchParams;
      const roomId = q.get('room_id');
      if (roomId) {
        const diag = ExocortexEngine.computeRoomDiagnostics(cState, roomId);
        if (!diag) {
          sendJson(res, 404, { ok: false, code: ExocortexEngine.ERROR_CODES.ERR_ROOM_NOT_FOUND, error: `Room "${roomId}" not found.` });
          return;
        }
        sendJson(res, 200, { ok: true, room: diag });
        return;
      }
      const resDiag = ExocortexEngine.filterAndArrangeFocus(cState, {
        project_id: q.get('project_id') || undefined,
        quadrant: q.get('quadrant') || undefined,
        owner: q.get('owner') || undefined,
        lens: q.get('lens') || undefined,
        min_entropy: q.get('min_entropy') !== null && q.get('min_entropy') !== '' ? Number(q.get('min_entropy')) : undefined,
        include_stale: q.get('include_stale') === 'true',
        search: q.get('search') || undefined,
        sort_by: q.get('sort_by') || undefined
      });
      sendJson(res, 200, resDiag);
    }
    else if (pathname === '/api/console/chat-history') {
      const cState = readConsoleStateSafe();
      const q = parsedUrl.searchParams;
      const histRes = ExocortexEngine.pull_room_chat_history(cState, {
        room_id: q.get('room_id') || undefined,
        include_cleared: q.get('include_cleared') === 'false' ? false : true,
        only_cleared: q.get('only_cleared') === 'true',
        around_seq: q.get('around_seq') !== null && q.get('around_seq') !== '' ? Number(q.get('around_seq')) : undefined,
        window: q.get('window') !== null && q.get('window') !== '' ? Number(q.get('window')) : undefined,
        role: q.get('role') || undefined,
        search: q.get('search') || undefined,
        limit: q.get('limit') !== null && q.get('limit') !== '' ? Number(q.get('limit')) : undefined
      });
      sendJson(res, histRes.ok ? 200 : 404, histRes);
    }
    else if (pathname === '/api/console/search') {
      const cState = readConsoleStateSafe();
      const q = parsedUrl.searchParams;
      const searchRes = ExocortexEngine.search_rooms(cState, {
        query: q.get('q') || q.get('query') || '',
        project_id: q.get('project_id') || undefined,
        states: q.get('states') || undefined,
        include_stale: q.get('include_stale') === 'true',
        include_chat: q.get('include_chat') === 'false' ? false : true,
        grounding_status: q.get('grounding_status') || undefined,
        visibility: q.get('visibility') || undefined,
        limit: q.get('limit') !== null && q.get('limit') !== '' ? Number(q.get('limit')) : undefined
      });
      sendJson(res, 200, searchRes);
    }
    else if (pathname === '/api/console/related') {
      const cState = readConsoleStateSafe();
      const q = parsedUrl.searchParams;
      const relRes = ExocortexEngine.compute_room_relatedness(cState, q.get('room_id') || cState.active_room_id, {
        project_id: q.get('project_id') || undefined,
        include_stale: q.get('include_stale') === 'true',
        limit: q.get('limit') !== null && q.get('limit') !== '' ? Number(q.get('limit')) : undefined
      });
      sendJson(res, relRes.ok ? 200 : 404, relRes);
    }
    else if (pathname === '/api/console/investigate') {
      const cState = readConsoleStateSafe();
      const q = parsedUrl.searchParams;
      const topParam = q.get('top') !== null && q.get('top') !== '' ? q.get('top') : q.get('limit');
      const invRes = ExocortexEngine.investigate_rooms(cState, {
        lens: q.get('lens') || undefined,
        project_id: q.get('project_id') || q.get('project') || undefined,
        top: topParam !== null && topParam !== '' ? Number(topParam) : undefined,
        include_stale: q.get('include_stale') === 'true',
        include_bridges: q.get('include_bridges') === 'false' ? false : true,
        bridge_limit: q.get('bridge_limit') !== null && q.get('bridge_limit') !== '' ? Number(q.get('bridge_limit')) : undefined,
        list_lenses: q.get('list_lenses') === 'true'
      });
      sendJson(res, invRes && invRes.ok ? 200 : 400, invRes);
    }
    else if (pathname === '/api/console/state') {
      const cState = readConsoleStateSafe();
      const sinceSeq = Number(parsedUrl.searchParams.get('since_seq') || 0);
      const outState = sinceSeq > 0
        ? { ...cState, messages: cState.messages.filter(m => m.seq > sinceSeq) }
        : cState;
      sendJson(res, 200, {
        ok: true,
        state: outState,
        stats: {
          message_count: cState.messages.length,
          room_count: Object.keys(cState.rooms || {}).length,
          pending_proposals: (cState.proposals || []).filter(p => p.status === 'pending').length,
          active_room_id: cState.active_room_id
        }
      });
    }
    else if (pathname === '/exocortex_nodes.json' || pathname === '/nodes') {
      ensureNodesFile();
      fs.readFile(NODES_PATH, (err, data) => {
        if (err) {
          res.writeHead(404, { 'Content-Type': 'text/plain' });
          res.end('Nodes file not found');
        } else {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
          res.end(data);
        }
      });
    }
    else if (pathname === '/api/p2p/status') {
      const tState = readP2pTestnetSafe();
      sendJson(res, 200, P2pTestnet.getTestnetStatusSummary(tState));
    }
    else if (pathname === '/api/llm/config') {
      const sessionsMap = loadSessionsMap();
      const rawCfg = (sessionsMap._global && sessionsMap._global.llmConfig) || {};
      sendJson(res, 200, Object.assign({ ok: true }, LlmProvider.maskLlmConfigForClient(rawCfg)));
    }
    else if (pathname === '/api/storage/config') {
      const sessionsMap = loadSessionsMap();
      const rawCfg = (sessionsMap._global && sessionsMap._global.storageConfig) || {};
      const norm = StorageAdapter.normalizeStorageConfig(rawCfg);
      const salt = P2pTestnet.loadOrCreateLocalGraphBoltSalt(GRAPH_BOLT_SALT_PATH);
      sendJson(res, 200, Object.assign({
        ok: true,
        salt_fingerprint: StorageAdapter.deriveSaltFingerprint(salt),
        valid_backends: StorageAdapter.VALID_STORAGE_BACKENDS
      }, norm));
    }
    else if (pathname === '/api/p2p/graph') {
      const tState = readP2pTestnetSafe();
      const q = parsedUrl.searchParams;
      sendJson(res, 200, P2pTestnet.querySharedGraph(tState, {
        query: q.get('query') || '',
        cid: q.get('cid') || '',
        author_peer_id: q.get('author_peer_id') || '',
        include_superseded: q.get('include_superseded') === '1' || q.get('include_superseded') === 'true'
      }));
    }
    else if (pathname === '/api/nodes') {
      const nodes = readNodesSafe().map(normalizeServerNode);
      res.setHeader('X-Penny-Deprecated', 'Use /api/console/state');
      sendJson(res, 200, nodes);
    }
    else if (pathname === '/scan-autopitcher' || pathname === '/scan-project') {
      const projectId = pathname === '/scan-autopitcher' ? 'Auto_Pitcher' : (parsedUrl.searchParams.get('project_id') || 'Auto_Pitcher');
      const requestedFile = parsedUrl.searchParams.get('file') || '';
      const check = validateLocalTarget(projectId, requestedFile);
      if (!check.ok) { sendJson(res, check.status, { error: check.error }); return; }
      try {
        if (projectId === 'Auto_Pitcher') {
          const codePath = path.join(check.entry.dir, 'Code.gs');
          if (!fs.existsSync(codePath)) { sendJson(res, 404, { error: `ENV_MISSING: ${codePath} not found` }); return; }
          const code = fs.readFileSync(codePath, 'utf8');
          sendJson(res, 200, { project_id: projectId, readOnly: true, code, files: [{ rel: 'Code.gs', content: code }] });
          return;
        }
        const scan = scanAllowlistedDirectory(check.entry.dir, check.entry.extensions);
        if (!scan.ok) { sendJson(res, 404, { error: scan.error }); return; }
        const code = scan.files.map(f => `// === FILE: ${f.rel} ===\n${f.content}`).join('\n\n');
        sendJson(res, 200, { project_id: projectId, readOnly: check.entry.readOnly, files: scan.files, code });
      } catch (err) {
        sendJson(res, 500, { error: 'Scan failed: ' + err.message });
      }
    } else {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not Found');
    }
  } else if (req.method === 'POST' && pathname === '/api/session') {
    try {
      const payload = await readJsonBody(req, 64 * 1024);
      const session = updateUserSession(req.authUser, req.authDisplayName, payload, { isOwner: Boolean(req.isOwner) });
      broadcastServerStateEvent('session_updated', { projectId: session.projectId, userId: req.authUser });
      sendJson(res, 200, { ok: true, userId: req.authUser, displayName: req.authDisplayName, session });
    } catch (err) {
      const status = err && err.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400;
      sendJson(res, status, { ok: false, error: 'Invalid session payload: ' + err.message });
    }
  } else if (req.method === 'POST' && pathname === '/api/mobile-chat') {
    try {
      const payload = await readJsonBody(req, 1024 * 1024);
      const out = await handleMobileChatRequest(payload, req.authUser, req.authDisplayName);
      if (out && out.status === 200) {
        broadcastServerStateEvent('mobile_chat', { projectId: payload.projectId || null, userId: req.authUser });
      }
      sendJson(res, out.status, out.body);
    } catch (err) {
      console.error('[Mobile Chat Error]', err);
      const status = err && err.message === 'PAYLOAD_TOO_LARGE' ? 413 : 500;
      sendJson(res, status, { ok: false, error: 'Mobile chat failed: ' + err.message });
    }
  } else if (req.method === 'POST' && (pathname === '/sync' || pathname === '/api/nodes')) {
    try {
      const rawParsed = await readJsonBody(req, 5 * 1024 * 1024);
      const payload = Array.isArray(rawParsed) ? { nodes: rawParsed } : rawParsed;
      if (!payload || !Array.isArray(payload.nodes)) { sendJson(res, 400, { error: 'Invalid payload: nodes array required.' }); return; }
      const hasSelfTarget = payload.project_id === 'Penny_Self_Target' || payload.nodes.some(n => n && n.project_id === 'Penny_Self_Target');
      const syncDogfoodGate = evalServerAuthGate({
        request_authorized: true,
        targets_live_runtime: hasSelfTarget && !IS_DOGFOOD_TARGET,
        lean_binary_ready: true
      });
      if (!syncDogfoodGate.allow_server_mutation) {
        sendJson(res, 403, { error: 'DOGFOOD_GUARD: Refusing to write Penny_Self_Target nodes to host port 3000. Use /target_penny on port 3001.' });
        return;
      }
      const existing = readNodesSafe();
      const taggedIncoming = payload.nodes.map(n => {
        if (n && typeof n === 'object') {
          if (!n.sync_meta || typeof n.sync_meta !== 'object') n.sync_meta = {};
          if (!n.sync_meta.user_id) n.sync_meta.user_id = req.authUser;
        }
        return n;
      });
      if (payload.replace_project === true && payload.project_id) {
        const keptOther = existing.filter(n => n && n.project_id !== payload.project_id);
        const nextProj = taggedIncoming.filter(n => n && n.project_id === payload.project_id);
        const merged = [...keptOther, ...nextProj];
        writeNodesSafe(merged);
        broadcastServerStateEvent('nodes_replaced', { projectId: payload.project_id, userId: req.authUser });
        sendJson(res, 200, { ok: true, userId: req.authUser, nodes: merged, stateHash: computeServerStateHash(payload.project_id), conflicts: [] });
        return;
      }
      const { merged, conflicts } = mergeNodesLWW(existing, taggedIncoming, payload.device_id || 'pc');
      writeNodesSafe(merged);
      broadcastServerStateEvent('nodes_synced', { projectId: payload.project_id || null, userId: req.authUser });
      sendJson(res, 200, { ok: true, userId: req.authUser, nodes: merged, stateHash: computeServerStateHash(payload.project_id || null), conflicts });
    } catch (err) {
      console.error('[Sync Error]', err);
      const status = err && err.message === 'PAYLOAD_TOO_LARGE' ? 413 : 500;
      sendJson(res, status, { error: status === 413 ? 'Payload too large.' : 'Server failed to write nodes config.' });
    }
  } else if (req.method === 'POST' && pathname === '/api/run-test') {
    try {
      const payload = await readJsonBody(req, 512 * 1024);
      const code = typeof payload.code === 'string' ? payload.code : '';
      if (!code.trim()) { sendJson(res, 400, { ok: false, error: 'No code provided' }); return; }
      const sb = runZeroEgressSandbox(code, Array.isArray(payload.locked_assertions) ? payload.locked_assertions : []);
      sendJson(res, 200, {
        ok: Boolean(sb.ok),
        sandbox_type: sb.sandbox_type,
        duration_ms: sb.duration_ms,
        exitCode: sb.ok ? 0 : 1,
        stdout: (sb.logs || []).join('\n') || (sb.ok && sb.result !== 'undefined' ? String(sb.result) : ''),
        stderr: sb.ok ? '' : (sb.error || 'Sandbox execution failed'),
        error_kind: sb.error_kind || null,
        error: sb.ok ? undefined : sb.error,
        proof_output: sb.proof_output
      });
    } catch (err) {
      const status = err && err.message === 'PAYLOAD_TOO_LARGE' ? 413 : 500;
      sendJson(res, status, { ok: false, error: err.message });
    }
  } else if (req.method === 'POST' && pathname === '/api/console/chat') {
    try {
      const payload = await readJsonBody(req);
      const messageText = String(payload.message || '').trim();
      if (!messageText) {
        sendJson(res, 400, { ok: false, error: 'message is required.' });
        return;
      }
      await withConsoleLock(async () => {
      const cState = readConsoleStateSafe();
      if (payload.active_room_id && cState.rooms[payload.active_room_id]) {
        ExocortexEngine.enter_room(cState, payload.active_room_id);
      }
      const viewportSeqs = Array.isArray(payload.viewport_message_seqs) ? payload.viewport_message_seqs : [];
      const pinnedSeqs = Array.isArray(payload.pinned_seqs) ? payload.pinned_seqs : cState.pinned_seqs;
      const deviceId = payload.device_id === 'mobile' ? 'mobile' : (payload.device_id === 'cli' ? 'cli' : 'pc');

      // Compute Visibility Gradient BEFORE appending current message so viewport/tail split is exact
      const assembled = ExocortexEngine.assembleZonePromptPayload(cState, {
        userMessage: messageText,
        viewportMessageSeqs: viewportSeqs,
        pinnedSeqs,
        activeRoomId: cState.active_room_id
      });

      const userMessage = ExocortexEngine.appendMessage(cState, {
        role: 'user',
        text: messageText,
        device_id: deviceId,
        room_id: cState.active_room_id,
        viewport_snapshot: viewportSeqs
      });

      const sessionsMapForLlm = loadSessionsMap();
      const savedLlmCfg = LlmProvider.normalizeLlmConfig((sessionsMapForLlm._global && sessionsMapForLlm._global.llmConfig) || {});
      const incomingLlmCfg = (payload.llm_config && typeof payload.llm_config === 'object') ? payload.llm_config : null;
      const effectiveProvider = incomingLlmCfg && incomingLlmCfg.provider
        ? String(incomingLlmCfg.provider).trim().toLowerCase()
        : savedLlmCfg.provider;
      const effectiveModel = (incomingLlmCfg && incomingLlmCfg.model) || payload.model || savedLlmCfg.model || 'gemini-flash-latest';
      const effectiveBaseUrl = (incomingLlmCfg && incomingLlmCfg.base_url) || savedLlmCfg.base_url;
      const effectiveTokenize = incomingLlmCfg && incomingLlmCfg.tokenize_before_llm !== undefined
        ? Boolean(incomingLlmCfg.tokenize_before_llm)
        : savedLlmCfg.tokenize_before_llm;
      const explicitKey = String(payload.apiKey || (incomingLlmCfg && incomingLlmCfg.api_key) || '').trim();
      const apiKey = payload.offline
        ? ''
        : (explicitKey || savedLlmCfg.api_key || (effectiveProvider === 'gemini' ? String(process.env.GEMINI_API_KEY || DEFAULT_GEMINI_KEY).trim() : ''));
      let llmMeta = {};
      let replyText = '';
      let usedGemini = false;
      let geminiError = '';
      let geminiErrorCode = '';
      let geminiHttpStatus = null;
      let tokenizedOutbound = false;

      const canCallLlm = !payload.offline && (effectiveProvider === 'ollama' || Boolean(apiKey) || (effectiveProvider === 'openai_compatible' && Boolean(effectiveBaseUrl)));
      if (canCallLlm) {
        const hostSalt = effectiveTokenize ? P2pTestnet.loadOrCreateLocalGraphBoltSalt(GRAPH_BOLT_SALT_PATH) : '';
        const llmRes = await LlmProvider.callSwappableLlm({
          provider: effectiveProvider,
          model: effectiveModel,
          baseUrl: effectiveBaseUrl,
          apiKey,
          systemInstruction: assembled.systemInstruction,
          prompt: assembled.prompt,
          tokenizeBeforeLlm: effectiveTokenize,
          accountSalt: hostSalt,
          callGeminiFallback: callGeminiConsole
        });
        if (llmRes && llmRes.ok && llmRes.reply && llmRes.reply.trim()) {
          replyText = llmRes.reply.trim();
          llmMeta = llmRes.parsed || { reply: replyText };
          usedGemini = true;
          tokenizedOutbound = Boolean(llmRes.tokenized_outbound);
        } else if (llmRes && !llmRes.ok) {
          geminiError = llmRes.error || 'LLM_ERROR';
          geminiErrorCode = llmRes.code || ExocortexEngine.ERROR_CODES.ERR_LLM_HTTP_ERROR;
          geminiHttpStatus = llmRes.http_status || null;
          console.warn('[Console LLM Error]', effectiveProvider, geminiErrorCode, geminiHttpStatus || '', geminiError);
        }
      } else if (!payload.offline) {
        geminiError = 'NO_API_KEY';
        geminiErrorCode = ExocortexEngine.ERROR_CODES.ERR_LLM_NO_API_KEY;
      }

      if (!replyText && !payload.offline) {
        ExocortexEngine.appendTraceEntry(cState, {
          kind: 'chat_turn',
          ok: false,
          code: geminiErrorCode || ExocortexEngine.ERROR_CODES.ERR_LLM_HTTP_ERROR,
          summary: `Gemini error on "${messageText.slice(0, 48)}"`,
          active_room_id: cState.active_room_id,
          details: {
            http_status: geminiHttpStatus,
            zone_tokens_est: assembled.receipt.zone_tokens_est,
            error_detail: geminiError
          }
        });
        writeConsoleStateSafe(cState);
        sendJson(res, 502, {
          ok: false,
          usedGemini: false,
          error_code: geminiErrorCode || ExocortexEngine.ERROR_CODES.ERR_LLM_HTTP_ERROR,
          http_status: geminiHttpStatus,
          error: geminiError || 'Could not reach Gemini.'
        });
        return;
      }

      if (!replyText) {
        const activeRoom = cState.rooms[cState.active_room_id];
        const pulledNote = assembled.receipt.viewport_boosted_seqs.length
          ? ` Pulled scrolled-up messages #${assembled.receipt.viewport_boosted_seqs.join(', #')} into Zone.`
          : '';
        replyText = `[Offline Gatekeeper · ${activeRoom ? activeRoom.title : cState.active_room_id}] Saved to background.${pulledNote} (${assembled.receipt.zone_tokens_est} Zone tokens / ${assembled.receipt.faded_message_count} older msgs faded).`;
      }

      const assistantMessage = ExocortexEngine.appendMessage(cState, {
        role: 'assistant',
        text: replyText,
        device_id: 'server',
        room_id: cState.active_room_id,
        context_receipt: { ...assembled.receipt, usedGemini }
      });

      const gate = ExocortexEngine.runBackgroundGatekeeper(cState, userMessage, assistantMessage, llmMeta);
      const llmCallMeta = (llmMeta && llmMeta._meta) ? llmMeta._meta : {};
      ExocortexEngine.appendTraceEntry(cState, {
        kind: 'chat_turn',
        ok: true,
        code: 'OK',
        summary: `Turn #${userMessage.seq} -> ${gate.active_room_id}`,
        active_room_id: gate.active_room_id,
        details: {
          model_used: llmCallMeta.model_used || null,
          http_status: llmCallMeta.http_status || null,
          latency_ms: llmCallMeta.latency_ms || null,
          json_parsed: llmCallMeta.json_parsed,
          zone_tokens_est: assembled.receipt.zone_tokens_est,
          gatekeeper: {
            room_switched: gate.room_switched,
            moved_seqs: gate.moved_seqs,
            split_eval: gate.split_eval
          }
        }
      });
      const saved = writeConsoleStateSafe(cState);
      broadcastServerStateEvent('console_update', { activeRoomId: saved.active_room_id, userId: req.authUser });

      sendJson(res, 200, {
        ok: true,
        usedGemini,
        userMessage,
        assistantMessage,
        receipt: assembled.receipt,
        gradient: assembled.gradient,
        proposals: gate.pending_proposals,
        gatekeeper_trace: gate,
        active_room_id: saved.active_room_id,
        state: saved
      });
      });
    } catch (err) {
      console.error('[Console Chat Error]', err);
      sendJson(res, 500, { ok: false, error: 'Console chat failed: ' + err.message });
    }
  } else if (req.method === 'POST' && pathname === '/api/console/controller') {
    try {
      const payload = await readJsonBody(req);
      const action = String(payload.action || '').trim();
      await withConsoleLock(async () => {
      const cState = readConsoleStateSafe();
      let result = { ok: false, error: `Unknown controller action "${action}".` };

      if (action === 'reset_console') {
        const fresh = ExocortexEngine.createInitialConsoleState();
        const saved = writeConsoleStateSafe(fresh);
        broadcastServerStateEvent('console_update', { action: 'reset_console', activeRoomId: saved.active_room_id, userId: req.authUser });
        sendJson(res, 200, { ok: true, action, result: { reset: true }, state: saved });
        return;
      } else if (action === 'enter_room') {
        result = ExocortexEngine.enter_room(cState, payload.room_id, payload || {});
      } else if (action === 'clear_context') {
        result = ExocortexEngine.clear_context_window(cState, payload || {});
      } else if (action === 'pull_chat_history') {
        result = ExocortexEngine.pull_room_chat_history(cState, payload || {});
      } else if (action === 'ground_room') {
        result = ExocortexEngine.ground_room_provenance(cState, payload.room_id, payload || {});
      } else if (action === 'search_rooms') {
        result = ExocortexEngine.search_rooms(cState, payload || {});
      } else if (action === 'compute_relatedness') {
        result = ExocortexEngine.compute_room_relatedness(cState, payload.room_id, payload || {});
      } else if (action === 'pull_next_urgent') {
        result = ExocortexEngine.pull_next_urgent(cState, { skip_room_id: payload.skip_room_id || null });
      } else if (action === 'peek_subrooms') {
        result = ExocortexEngine.peek_subrooms(cState, payload.room_id);
      } else if (action === 'inspect_room_lean') {
        result = ExocortexEngine.inspect_room_lean(cState, payload.room_id);
      } else if (action === 'pull_via_web') {
        result = ExocortexEngine.pull_via_web(cState, payload.edge_id, payload.query_constraint || '');
      } else if (action === 'split_room') {
        result = ExocortexEngine.split_room(cState, payload.room_id, payload.schema_partition || null, {
          recursive: Boolean(payload.recursive),
          max_depth: payload.max_depth
        });
      } else if (action === 'verify_and_collapse') {
        result = ExocortexEngine.verify_and_collapse(cState, payload.room_id, payload.proof_payload || {});
      } else if (action === 'set_room_output') {
        result = ExocortexEngine.set_room_output(cState, payload.room_id, payload.artifact || {});
      } else if (action === 'resolve_proposal') {
        result = ExocortexEngine.resolveProposal(cState, payload.proposal_id, payload.decision || 'declined');
      } else if (action === 'pin_seq') {
        const seq = Number(payload.seq);
        if (Number.isFinite(seq) && seq > 0) {
          if (!cState.pinned_seqs.includes(seq)) cState.pinned_seqs.push(seq);
          result = { ok: true, pinned_seqs: cState.pinned_seqs };
        } else {
          result = { ok: false, error: 'Valid seq is required.' };
        }
      } else if (action === 'unpin_seq') {
        const hasSeq = payload.seq !== undefined && payload.seq !== null && String(payload.seq).trim() !== '';
        const seq = hasSeq ? Number(payload.seq) : NaN;
        cState.pinned_seqs = Number.isFinite(seq) ? cState.pinned_seqs.filter(s => s !== seq) : [];
        result = { ok: true, pinned_seqs: cState.pinned_seqs };
      } else if (action === 'preview_gradient') {
        const assembled = ExocortexEngine.assembleZonePromptPayload(cState, {
          userMessage: payload.message || '',
          viewportMessageSeqs: payload.viewport_message_seqs || [],
          pinnedSeqs: payload.pinned_seqs || cState.pinned_seqs,
          activeRoomId: cState.active_room_id,
          project_id: payload.project_id
        });
        result = { ok: true, gradient: assembled.gradient, receipt: assembled.receipt };
      } else if (action === 'list_projects') {
        result = ExocortexEngine.list_projects(cState);
      } else if (action === 'create_project') {
        result = ExocortexEngine.create_project(cState, payload);
      } else if (action === 'switch_project') {
        result = ExocortexEngine.switch_project(cState, payload.project_id);
      } else if (action === 'add_edge') {
        result = ExocortexEngine.add_web_edge(cState, payload);
      } else if (action === 'negotiate_contract') {
        result = ExocortexEngine.negotiateBoundaryContract(cState, payload.source_id, payload.target_id, payload || {});
      } else if (action === 'update_room') {
        result = ExocortexEngine.update_room_notes(cState, payload.room_id, payload.patch || payload);
      } else if (action === 'mark_stale') {
        result = ExocortexEngine.mark_room_stale(cState, payload.room_id, payload);
      } else if (action === 'resolve_contradiction') {
        result = ExocortexEngine.resolve_contradiction(cState, payload);
      } else if (action === 'get_urgency') {
        result = { ok: true, urgency: ExocortexEngine.computeCompletionPull(cState, { project_id: payload.project_id }) };
      } else if (action === 'check_completeness') {
        result = { ok: true, completeness: ExocortexEngine.analyzeOperationalCompleteness(cState, { project_id: payload.project_id }) };
      } else if (action === 'update_core_goal') {
        result = ExocortexEngine.update_core_goal(cState, payload.project_id, payload.core_goal, { modified_by: payload.modified_by || 'human' });
      } else if (action === 'update_node_goal') {
        result = ExocortexEngine.update_node_goal(cState, payload.room_id, payload.node_goal, { modified_by: payload.modified_by || 'human' });
      } else if (action === 'update_intention_column') {
        result = ExocortexEngine.update_intention_column(cState, payload.room_id, payload.intention, {
          belief: payload.belief,
          founding_contradiction: payload.founding_contradiction,
          modified_by: payload.modified_by || 'human'
        });
      } else if (action === 'record_abduction') {
        result = ExocortexEngine.record_abductive_hypothesis(cState, payload.room_id, payload);
      } else if (action === 'supersede_hypothesis') {
        result = ExocortexEngine.supersede_hypothesis(cState, payload.room_id, payload.hypothesis_id, payload);
      }

      if (!result.ok) {
        sendJson(res, 400, result);
        return;
      }
      const READ_ONLY_ACTIONS = new Set(['peek_subrooms', 'inspect_room_lean', 'pull_via_web', 'preview_gradient', 'list_projects', 'get_urgency', 'check_completeness']);
      if (READ_ONLY_ACTIONS.has(action)) {
        sendJson(res, 200, { ok: true, action, result, state: cState });
        return;
      }
      const saved = writeConsoleStateSafe(cState);
      broadcastServerStateEvent('console_update', {
        action,
        activeRoomId: saved.active_room_id,
        activeProjectId: saved.active_project_id,
        userId: req.authUser
      });
      sendJson(res, 200, { ok: true, action, result, state: saved });
      });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: 'Controller failed: ' + err.message });
    }
  } else if (req.method === 'POST' && pathname === '/api/console/ingest') {
    try {
      const payload = await readJsonBody(req, 5 * 1024 * 1024);
      if (!payload || !Array.isArray(payload.files)) {
        sendJson(res, 400, { ok: false, error: 'files array is required.' });
        return;
      }
      await withConsoleLock(async () => {
        const cState = readConsoleStateSafe();
        const deviceId = payload.device_id === 'mobile' ? 'mobile' : (payload.device_id === 'cli' ? 'cli' : 'pc');
        const ingest = ExocortexEngine.ingestDocuments(cState, payload.files, {
          projectTitle: payload.projectTitle || '',
          device_id: deviceId
        });
        if (!ingest.ok) {
          sendJson(res, 400, ingest);
          return;
        }
        const saved = writeConsoleStateSafe(cState);
        broadcastServerStateEvent('console_update', { action: 'ingest', activeRoomId: saved.active_room_id, userId: req.authUser });
        sendJson(res, 200, { ok: true, ingest, state: saved });
      });
    } catch (err) {
      const status = err && err.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400;
      sendJson(res, status, { ok: false, error: 'Ingest failed: ' + err.message });
    }
  } else if (req.method === 'POST' && pathname === '/api/console/sync') {
    try {
      const payload = await readJsonBody(req);
      await withConsoleLock(async () => {
        const local = readConsoleStateSafe();
        const merged = ExocortexEngine.mergeConsoleStateLWW(local, payload.state || payload);
        const saved = writeConsoleStateSafe(merged);
        broadcastServerStateEvent('console_update', { action: 'sync', activeRoomId: saved.active_room_id, activeProjectId: saved.active_project_id, userId: req.authUser });
        sendJson(res, 200, { ok: true, state: saved });
      });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: 'Console sync failed: ' + err.message });
    }
  } else if (req.method === 'POST' && pathname === '/api/console/notify') {
    try {
      const payload = await readJsonBody(req);
      const cState = readConsoleStateSafe();
      broadcastServerStateEvent('console_update', {
        action: String(payload.action || 'mcp_update'),
        activeRoomId: cState.active_room_id,
        activeProjectId: cState.active_project_id,
        userId: req.authUser
      });
      if (
        process.env.PENNY_DISABLE_CLOUD_WORKER !== '1' &&
        !process.env.PENNY_DATA_DIR &&
        !IS_DOGFOOD_TARGET &&
        pcWorker.hasWorkerAuth()
      ) {
        pcWorkerInstance.syncConsoleWithCloud().catch(() => {});
      }
      sendJson(res, 200, {
        ok: true,
        notified: true,
        active_room_id: cState.active_room_id,
        active_project_id: cState.active_project_id
      });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: 'Notify failed: ' + err.message });
    }
  } else if (req.method === 'POST' && pathname === '/api/lean/verify') {
    try {
      const payload = await readJsonBody(req, 512 * 1024);
      const leanCode = String(payload.lean_code || '');
      const roomId = payload.room_id ? String(payload.room_id) : null;
      const collapseOnPass = Boolean(payload.collapse_on_pass);
      const verification = await runRealLean4Verify(leanCode, {
        remoteVerifierUrl: payload.remote_verifier_url || ''
      });
      const blindBackPre = (collapseOnPass && verification.ok)
        ? (payload.back_translation || (payload.apiKey ? await runBlindSteBackTranslation(leanCode, payload.apiKey) : null))
        : null;

      await withConsoleLock(async () => {
      const cState = readConsoleStateSafe();
      const targetId = roomId || cState.active_room_id;
      const targetRoom = cState.rooms && cState.rooms[targetId];
      let feedback = null;
      let collapseResult = null;
      if (targetRoom) {
        if (!verification.ok) {
          feedback = ExocortexEngine.buildFormalProofFeedback(verification, { source_text: leanCode, stage: 'lean4' });
          targetRoom.last_lean_attempt = {
            ok: false,
            stage: 'lean4',
            code: verification.code || 'ERR_LEAN_COMPILE_FAIL',
            category: feedback.category,
            error: String(verification.error || ''),
            diagnostics: Array.isArray(verification.diagnostics) ? verification.diagnostics.slice(0, 8) : [],
            feedback,
            exit_code: verification.exit_code ?? null,
            engine: verification.engine || 'lean4',
            lean_code_preview: leanCode.slice(0, 400),
            ts: new Date().toISOString()
          };
        } else {
          targetRoom.last_lean_attempt = {
            ok: true,
            stage: 'lean4',
            code: 'OK',
            error: '',
            diagnostics: [],
            exit_code: 0,
            engine: verification.engine || 'lean4',
            lean_code_preview: leanCode.slice(0, 400),
            ts: new Date().toISOString()
          };
        }
      }
      if (collapseOnPass && verification.ok) {
        const blindBack = blindBackPre;
        collapseResult = ExocortexEngine.verify_and_collapse(cState, targetId, {
          lean_code: leanCode,
          lean_verification: verification,
          back_translation: blindBack,
          summary: payload.summary || '',
          verified_rule: payload.verified_rule || ''
        });
        if (collapseResult && !collapseResult.ok) {
          feedback = ExocortexEngine.buildFormalProofFeedback(collapseResult, { source_text: leanCode, stage: 'verify_and_collapse' });
          if (targetRoom) {
            targetRoom.last_lean_attempt = {
              ok: false,
              stage: 'verify_and_collapse',
              code: collapseResult.code || 'ERR_SPEC_WEAKENED',
              category: feedback.category,
              error: String(collapseResult.error || ''),
              diagnostics: feedback.diagnostics || [],
              feedback,
              exit_code: verification.exit_code ?? null,
              engine: verification.engine || 'lean4',
              lean_code_preview: leanCode.slice(0, 400),
              ts: new Date().toISOString()
            };
          }
        }
      }
      ExocortexEngine.appendTraceEntry(cState, {
        kind: 'lean_verify',
        ok: Boolean(verification.ok),
        code: verification.code || (verification.ok ? 'OK' : 'ERR_LEAN_COMPILE_FAIL'),
        summary: verification.ok
          ? `Lean 4 verified (${verification.engine || 'lean4'}, ${verification.duration_ms}ms)`
          : `Lean 4 rejected: ${verification.error || verification.code}`,
        active_room_id: roomId || cState.active_room_id,
        details: {
          engine: verification.engine,
          exit_code: verification.exit_code,
          latency_ms: verification.duration_ms,
          collapse_on_pass: collapseOnPass,
          collapsed: Boolean(collapseResult && collapseResult.ok),
          error_detail: verification.error || ''
        }
      });
      const saved = writeConsoleStateSafe(cState);
      if (collapseResult && collapseResult.ok) {
        broadcastServerStateEvent('console_update', { action: 'lean_verify_collapse', activeRoomId: saved.active_room_id, userId: req.authUser });
      }
      sendJson(res, 200, {
        ok: Boolean(verification.ok && (!collapseResult || collapseResult.ok)),
        code: !verification.ok ? (verification.code || 'ERR_LEAN_COMPILE_FAIL') : ((collapseResult && !collapseResult.ok) ? collapseResult.code : 'OK'),
        verification,
        feedback,
        collapse_result: collapseResult,
        state: saved
      });
      });
    } catch (err) {
      sendJson(res, 400, {
        ok: false,
        code: ExocortexEngine.ERROR_CODES.ERR_SERVER_HTTP,
        error: 'Lean verification request failed: ' + err.message
      });
    }
  } else if (req.method === 'POST' && pathname === '/api/console/ground-room') {
    try {
      const payload = await readJsonBody(req);
      await withConsoleLock(async () => {
        const cState = readConsoleStateSafe();
        const resGround = ExocortexEngine.ground_room_provenance(cState, payload.room_id, payload || {});
        if (!resGround || !resGround.ok) {
          sendJson(res, 400, resGround || { ok: false, error: 'Failed to ground room provenance.' });
          return;
        }
        const saved = writeConsoleStateSafe(cState);
        broadcastServerStateEvent('console_update', { action: 'ground_room', room_id: resGround.room_id, userId: req.authUser });
        sendJson(res, 200, Object.assign({}, resGround, { state: saved }));
      });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: 'Ground room failed: ' + err.message });
    }
  } else if (req.method === 'POST' && pathname === '/api/console/investigate') {
    try {
      const payload = await readJsonBody(req);
      const cState = readConsoleStateSafe();
      const invRes = ExocortexEngine.investigate_rooms(cState, payload || {});
      sendJson(res, invRes && invRes.ok ? 200 : 400, invRes);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: 'Investigate failed: ' + err.message });
    }
  } else if (req.method === 'POST' && pathname === '/api/console/node-columns') {
    try {
      const payload = await readJsonBody(req, 512 * 1024);
      if (payload && (payload.lean_code !== undefined || payload.lean_verification !== undefined)) {
        sendJson(res, 400, {
          ok: false,
          code: ExocortexEngine.ERROR_CODES.ERR_LOCKED_LEAN_COLUMN,
          error: 'Locked Lean Column: Chat AI cannot edit Lean directly; update core_goal, node_goal, intention, belief, or ste_spec instead.'
        });
        return;
      }
      await withConsoleLock(async () => {
        const cState = readConsoleStateSafe();
        const roomId = String(payload.room_id || cState.active_room_id || 'room-general');
        const actor = String(payload.modified_by || 'human').trim() || 'human';
        const updates = {};

        if (payload.core_goal !== undefined) {
          const pid = String(payload.project_id || cState.active_project_id || '').trim();
          const cgRes = ExocortexEngine.update_core_goal(cState, pid, payload.core_goal, { modified_by: actor });
          if (!cgRes.ok) { sendJson(res, 400, cgRes); return; }
          updates.core_goal = cgRes;
        }
        if (payload.node_goal !== undefined) {
          const ngRes = ExocortexEngine.update_node_goal(cState, roomId, payload.node_goal, { modified_by: actor });
          if (!ngRes.ok) { sendJson(res, 400, ngRes); return; }
          updates.node_goal = ngRes;
        }
        if (payload.intention !== undefined || payload.belief !== undefined || payload.founding_contradiction !== undefined) {
          const intRes = ExocortexEngine.update_intention_column(cState, roomId, payload.intention, {
            belief: payload.belief,
            founding_contradiction: payload.founding_contradiction,
            modified_by: actor
          });
          if (!intRes.ok) { sendJson(res, 400, intRes); return; }
          updates.intention = intRes;
        }
        if (payload.ste_spec !== undefined) {
          const steRes = ExocortexEngine.update_ste_column(cState, roomId, payload.ste_spec, { modified_by: actor });
          if (!steRes.ok) { sendJson(res, 400, steRes); return; }
          if (payload.verify_lean === true && steRes.lean_code) {
            const lv = await runRealLean4Verify(steRes.lean_code, { remoteVerifierUrl: payload.remote_verifier_url || '' });
            if (lv && lv.ok && lv.backend === 'lean4' && Number(lv.exit_code) === 0 && cState.rooms[roomId]) {
              cState.rooms[roomId].lean_verification = {
                status: 'VERIFIED',
                backend: 'lean4',
                engine: String(lv.engine || 'lean4'),
                lean_version: String(lv.lean_version || ''),
                exit_code: 0,
                verified_at: new Date().toISOString(),
                lean_code: steRes.lean_code,
                spec_hash: steRes.spec_hash,
                diagnostics: []
              };
            }
            steRes.lean_verification = lv;
          }
          updates.ste = steRes;
        }

        const saved = writeConsoleStateSafe(cState);
        broadcastServerStateEvent('console_update', { action: 'node_columns', activeRoomId: saved.active_room_id, userId: req.authUser });
        sendJson(res, 200, {
          ok: true,
          room_id: roomId,
          updates,
          diagnostics: ExocortexEngine.computeRoomDiagnostics(saved, roomId)
        });
      });
    } catch (err) {
      sendJson(res, 400, { ok: false, code: ExocortexEngine.ERROR_CODES.ERR_SERVER_HTTP, error: 'Node columns update failed: ' + err.message });
    }
  } else if (req.method === 'POST' && pathname === '/api/console/abduction') {
    try {
      const payload = await readJsonBody(req, 256 * 1024);
      await withConsoleLock(async () => {
        const cState = readConsoleStateSafe();
        const roomId = String(payload.room_id || cState.active_room_id || 'room-general');
        const action = String(payload.action || 'add').trim().toLowerCase();
        const actor = String(payload.modified_by || 'human').trim() || 'human';
        let resAbd;
        if (action === 'supersede') {
          resAbd = ExocortexEngine.supersede_hypothesis(cState, roomId, payload.hypothesis_id, {
            new_hypothesis: payload.new_hypothesis || payload.hypothesis,
            weight: payload.weight,
            reason: payload.reason,
            modified_by: actor
          });
        } else if (action === 'confirm') {
          const room = cState.rooms && cState.rooms[roomId];
          if (!room) { sendJson(res, 404, { ok: false, code: ExocortexEngine.ERROR_CODES.ERR_ROOM_NOT_FOUND, error: `Room "${roomId}" not found.` }); return; }
          const hyp = (room.abductive_hypotheses || []).find(h => h && h.id === String(payload.hypothesis_id || '').trim());
          if (!hyp) { sendJson(res, 400, { ok: false, code: ExocortexEngine.ERROR_CODES.ERR_INVALID_ACTION, error: `Hypothesis "${payload.hypothesis_id}" not found.` }); return; }
          const ts = new Date().toISOString();
          hyp.status = 'CONFIRMED';
          hyp.weight = 1;
          hyp.modified_at = ts;
          hyp.modified_by = actor;
          if (payload.reason) hyp.reason = String(payload.reason).trim();
          ExocortexEngine.appendRoomAudit(room, {
            modified_by: actor,
            action: 'confirm_abduction',
            field: 'abductive_hypotheses',
            summary: `Confirmed hypothesis ${hyp.id}`,
            ts
          });
          room.updated_at = ts;
          resAbd = { ok: true, room_id: roomId, hypothesis: hyp, hypotheses: room.abductive_hypotheses };
        } else {
          resAbd = ExocortexEngine.record_abductive_hypothesis(cState, roomId, {
            id: payload.id,
            hypothesis: payload.hypothesis,
            weight: payload.weight,
            reason: payload.reason,
            modified_by: actor
          });
        }
        if (!resAbd || !resAbd.ok) {
          sendJson(res, 400, resAbd || { ok: false, error: 'Abduction operation failed.' });
          return;
        }
        const saved = writeConsoleStateSafe(cState);
        broadcastServerStateEvent('console_update', { action: 'abduction', activeRoomId: saved.active_room_id, userId: req.authUser });
        sendJson(res, 200, Object.assign({}, resAbd, {
          diagnostics: ExocortexEngine.computeRoomDiagnostics(saved, roomId)
        }));
      });
    } catch (err) {
      sendJson(res, 400, { ok: false, code: ExocortexEngine.ERROR_CODES.ERR_SERVER_HTTP, error: 'Abduction update failed: ' + err.message });
    }
  } else if (req.method === 'POST' && pathname === '/api/console/mutate-spec') {
    try {
      const payload = await readJsonBody(req, 512 * 1024);
      await withConsoleLock(async () => {
      const cState = readConsoleStateSafe();
      const targetId = payload.room_id || cState.active_room_id;
      const targetRoom = cState.rooms && cState.rooms[targetId];
      if (!targetRoom) {
        sendJson(res, 404, { ok: false, code: ExocortexEngine.ERROR_CODES.ERR_ROOM_NOT_FOUND, error: `Room "${targetId}" not found.` });
        return;
      }
      if (payload.caller_role === 'chat_ai' && payload.lean_code !== undefined) {
        sendJson(res, 400, {
          ok: false,
          code: ExocortexEngine.ERROR_CODES.ERR_LOCKED_LEAN_COLUMN,
          error: 'Locked Lean Column: chat_ai cannot write lean_code directly; supply ste_spec for isolated deterministic compilation instead.'
        });
        return;
      }
      const steInput = payload.ste_spec !== undefined
        ? payload.ste_spec
        : (payload.yaml_patch && payload.yaml_patch.ste_spec !== undefined ? payload.yaml_patch.ste_spec : undefined);
      let compiledSte = null;
      if (steInput !== undefined && String(steInput || '').trim() && payload.lean_code === undefined) {
        compiledSte = ExocortexEngine.compileSteToLean(String(steInput), { room_id: targetId });
        if (!compiledSte.ok) {
          const fb = ExocortexEngine.buildFormalProofFeedback(compiledSte, { source_text: String(steInput), stage: 'ste_tier0' });
          targetRoom.last_lean_attempt = {
            ok: false, stage: 'ste_tier0', code: compiledSte.code, category: fb.category,
            error: String(compiledSte.error || ''), diagnostics: fb.diagnostics || [], feedback: fb,
            source_preview: String(steInput).slice(0, 400), ts: new Date().toISOString()
          };
          writeConsoleStateSafe(cState);
          sendJson(res, 200, { ok: false, stage: 'ste_tier0', code: compiledSte.code, error: compiledSte.error, feedback: fb, compiled: compiledSte });
          return;
        }
      }
      const hasExplicitLean = payload.lean_code !== undefined || Boolean(compiledSte && compiledSte.ok);
      const existingLean = String((targetRoom.lean_verification && targetRoom.lean_verification.lean_code) || '');
      const effectiveLean = payload.lean_code !== undefined
        ? String(payload.lean_code || '')
        : (compiledSte ? compiledSte.lean_code : existingLean);
      let leanVerification = null;
      if (hasExplicitLean || (effectiveLean.trim() && payload.yaml_patch)) {
        leanVerification = await runRealLean4Verify(effectiveLean, { remoteVerifierUrl: payload.remote_verifier_url || '' });
      }
      const resMut = ExocortexEngine.mutate_room_spec_and_lean(cState, targetId, {
        yaml_patch: payload.yaml_patch || null,
        ste_spec: steInput,
        emit_verified_js: Boolean(payload.emit_verified_js),
        fn_name: payload.fn_name,
        lean_code: payload.lean_code !== undefined ? payload.lean_code : (compiledSte ? compiledSte.lean_code : undefined),
        lean_verification: leanVerification,
        caller_role: payload.caller_role || 'system',
        modified_by: payload.modified_by || payload.caller_role || 'system',
        back_translation: payload.back_translation || null,
        auto_collapse: Boolean(payload.auto_collapse),
        runSandboxFn: runZeroEgressSandbox
      });
      if (!resMut.ok) {
        const fb = ExocortexEngine.buildFormalProofFeedback(resMut, { source_text: effectiveLean || String(steInput || ''), stage: 'mutate_spec_lean' });
        targetRoom.last_lean_attempt = {
          ok: false, stage: 'mutate_spec_lean', code: resMut.code, category: fb.category,
          error: String(resMut.error || ''), diagnostics: fb.diagnostics || [], feedback: fb,
          source_preview: String(effectiveLean || steInput || '').slice(0, 400), ts: new Date().toISOString()
        };
        writeConsoleStateSafe(cState);
        sendJson(res, 200, { ok: false, code: resMut.code, error: resMut.error, feedback: fb, result: resMut });
        return;
      }
      if (cState.rooms[targetId]) {
        cState.rooms[targetId].last_lean_attempt = { ok: true, stage: 'mutate_spec_lean', code: 'OK', ts: new Date().toISOString() };
      }
      const saved = writeConsoleStateSafe(cState);
      broadcastServerStateEvent('console_update', { action: 'mutate_spec_lean', activeRoomId: saved.active_room_id, userId: req.authUser });
      sendJson(res, 200, {
        ok: true,
        code: 'OK',
        yaml_spec: resMut.yaml_spec,
        lean_verification: resMut.lean_verification,
        formal_certificate: saved.rooms[targetId] ? saved.rooms[targetId].formal_certificate : null,
        human_translation: saved.rooms[targetId] && saved.rooms[targetId].ste_spec ? ExocortexEngine.explainSteInPlainEnglish(saved.rooms[targetId].ste_spec) : null,
        state: saved
      });
      });
    } catch (err) {
      sendJson(res, 400, { ok: false, code: ExocortexEngine.ERROR_CODES.ERR_SERVER_HTTP, error: 'Mutate spec failed: ' + err.message });
    }
  } else if (req.method === 'POST' && pathname === '/api/ste/compile-verify') {
    try {
      const payload = await readJsonBody(req, 512 * 1024);
      await withConsoleLock(async () => {
      const cState = readConsoleStateSafe();
      const targetId = payload.room_id || cState.active_room_id;
      const targetRoom = cState.rooms && cState.rooms[targetId];
      if (!targetRoom) {
        sendJson(res, 404, { ok: false, code: ExocortexEngine.ERROR_CODES.ERR_ROOM_NOT_FOUND, error: `Room "${targetId}" not found.` });
        return;
      }
      if (payload.caller_role === 'chat_ai' && payload.lean_code !== undefined) {
        sendJson(res, 400, {
          ok: false,
          code: ExocortexEngine.ERROR_CODES.ERR_LOCKED_LEAN_COLUMN,
          error: 'Locked Lean Column: chat_ai cannot write lean_code directly; supply ste_spec for isolated deterministic compilation instead.'
        });
        return;
      }
      const steText = payload.ste_spec !== undefined ? String(payload.ste_spec || '') : String(targetRoom.ste_spec || '');
      const compiled = ExocortexEngine.compileSteToLean(steText, { room_id: targetId });
      if (!compiled.ok) {
        const fb = ExocortexEngine.buildFormalProofFeedback(compiled, { source_text: steText, stage: 'ste_tier0' });
        if (payload.save_to_room !== false) {
          targetRoom.last_lean_attempt = {
            ok: false, stage: 'ste_tier0', code: compiled.code, category: fb.category,
            error: String(compiled.error || ''), diagnostics: fb.diagnostics || [], feedback: fb,
            source_preview: steText.slice(0, 400), ts: new Date().toISOString()
          };
          ExocortexEngine.appendTraceEntry(cState, {
            kind: 'ste_compile_verify', ok: false, code: compiled.code, active_room_id: targetId,
            summary: `[${fb.category}] ${fb.plain_english.slice(0, 140)}`
          });
          writeConsoleStateSafe(cState);
        }
        sendJson(res, 200, {
          ok: false,
          stage: 'ste_tier0',
          code: compiled.code,
          error: compiled.error,
          feedback: fb,
          compiled
        });
        return;
      }
      const verification = await runRealLean4Verify(compiled.lean_code, {
        remoteVerifierUrl: payload.remote_verifier_url || '',
        bypassCache: Boolean(payload.bypass_cache)
      });
      let emittedJs = null;
      if (verification.ok && payload.emit_verified_js === true) {
        emittedJs = ExocortexEngine.compileSteToJs(compiled.ast, { room_id: targetId, fn_name: payload.fn_name });
      }
      const candidateRoom = Object.assign({}, targetRoom, {
        ste_spec: compiled.canonical_ste,
        lean_verification: verification.ok ? {
          status: 'VERIFIED',
          backend: 'lean4',
          engine: String(verification.engine || 'local_lean4'),
          lean_version: String(verification.lean_version || ''),
          exit_code: 0,
          verified_at: new Date().toISOString(),
          lean_code: compiled.lean_code,
          spec_hash: compiled.spec_hash,
          diagnostics: []
        } : null,
        output_artifact: emittedJs && emittedJs.ok ? {
          filename: emittedJs.filename,
          language: 'javascript',
          code: emittedJs.code,
          anchors: (targetRoom.output_artifact && Array.isArray(targetRoom.output_artifact.anchors)) ? targetRoom.output_artifact.anchors : [],
          generated_from_ste_hash: emittedJs.spec_hash,
          verified_conformance: null,
          updated_at: new Date().toISOString()
        } : targetRoom.output_artifact
      });
      const codeToCheck = payload.verify_output_code !== undefined
        ? String(payload.verify_output_code || '')
        : (candidateRoom.output_artifact ? candidateRoom.output_artifact.code : '');
      const formalCertificate = ExocortexEngine.certifyRoomFormalAccuracy(candidateRoom, {
        code: payload.verify_output_code !== undefined ? codeToCheck : undefined,
        fn_name: payload.fn_name,
        runSandboxFn: runZeroEgressSandbox
      });
      let feedback = null;
      if (!verification.ok) {
        feedback = ExocortexEngine.buildFormalProofFeedback(verification, { source_text: compiled.lean_code, stage: 'lean4' });
      } else if (formalCertificate.impl_status === 'FAILED') {
        feedback = ExocortexEngine.buildFormalProofFeedback(formalCertificate, { source_text: codeToCheck, stage: 'impl_conformance' });
      }
      let saved = null;
      const shouldSave = payload.save_to_room !== false && verification.ok && formalCertificate.impl_status !== 'FAILED';
      if (shouldSave) {
        targetRoom.ste_spec = compiled.canonical_ste;
        targetRoom.lean_verification = candidateRoom.lean_verification;
        targetRoom.last_lean_attempt = { ok: true, stage: 'ste_lean4', code: 'OK', ts: new Date().toISOString() };
        if (emittedJs && emittedJs.ok) targetRoom.output_artifact = candidateRoom.output_artifact;
        if (payload.auto_collapse === true) targetRoom.state = 'VERIFIED_COLLAPSED';
        targetRoom.formal_certificate = formalCertificate;
        targetRoom.updated_at = new Date().toISOString();
        targetRoom.yaml_spec = ExocortexEngine.renderRoomYamlSpec(targetRoom);
        ExocortexEngine.appendTraceEntry(cState, {
          kind: 'ste_compile_verify',
          ok: true,
          code: 'OK',
          active_room_id: targetId,
          summary: `STE compiled & Lean 4 verified "${targetRoom.title}" (${verification.cached ? 'cached' : verification.duration_ms + 'ms'}, certified=${formalCertificate.accuracy_100_certified})`
        });
        saved = writeConsoleStateSafe(cState);
        broadcastServerStateEvent('console_update', { action: 'ste_compile_verify', activeRoomId: saved.active_room_id, userId: req.authUser });
      } else if (payload.save_to_room !== false && feedback) {
        targetRoom.last_lean_attempt = {
          ok: false, stage: feedback.stage, code: feedback.code, category: feedback.category,
          error: feedback.plain_english, diagnostics: feedback.diagnostics || [], feedback,
          source_preview: String(steText || '').slice(0, 400), ts: new Date().toISOString()
        };
        ExocortexEngine.appendTraceEntry(cState, {
          kind: 'ste_compile_verify', ok: false, code: feedback.code, active_room_id: targetId,
          summary: `[${feedback.category}] ${feedback.plain_english.slice(0, 140)}`
        });
        saved = writeConsoleStateSafe(cState);
      }
      sendJson(res, 200, {
        ok: Boolean(verification.ok && formalCertificate.impl_status !== 'FAILED'),
        code: !verification.ok ? (verification.code || 'ERR_LEAN_COMPILE_FAIL') : formalCertificate.code,
        compiled,
        verification,
        emitted_js: emittedJs,
        formal_certificate: formalCertificate,
        human_translation: ExocortexEngine.explainSteInPlainEnglish(compiled.canonical_ste),
        feedback,
        state: saved
      });
      });
    } catch (err) {
      sendJson(res, 400, { ok: false, code: ExocortexEngine.ERROR_CODES.ERR_SERVER_HTTP, error: 'STE compile/verify failed: ' + err.message });
    }
  } else if (req.method === 'POST' && pathname === '/api/ste/certify-project') {
    try {
      const payload = await readJsonBody(req, 256 * 1024);
      const cState = readConsoleStateSafe();
      const projectId = payload.project_id !== undefined ? payload.project_id : cState.active_project_id;
      const cross = ExocortexEngine.checkCrossRoomSteConsistency(cState, projectId);
      const bundle = ExocortexEngine.compileProjectSteBundleToLean(cState, projectId);
      let batchLean = null;
      if (payload.verify_lean !== false && bundle.ok && bundle.compiled_rooms.length > 0) {
        batchLean = await runRealLean4Verify(bundle.lean_code, {
          remoteVerifierUrl: payload.remote_verifier_url || '',
          bypassCache: Boolean(payload.bypass_cache)
        });
      }
      const roomCertificates = [];
      for (const cr of bundle.compiled_rooms) {
        const room = cState.rooms && cState.rooms[cr.room_id];
        if (!room) continue;
        const lvForCert = (batchLean && batchLean.ok) ? {
          status: 'VERIFIED',
          backend: 'lean4',
          engine: String(batchLean.engine || 'local_lean4'),
          lean_version: String(batchLean.lean_version || ''),
          exit_code: 0,
          spec_hash: cr.spec_hash
        } : room.lean_verification;
        const rc = ExocortexEngine.certifyRoomFormalAccuracy(room, {
          lean_verification: lvForCert,
          runSandboxFn: runZeroEgressSandbox
        });
        roomCertificates.push(rc);
      }
      const allCertified = Boolean(
        cross.ok &&
        bundle.ok &&
        roomCertificates.length > 0 &&
        (!batchLean || batchLean.ok) &&
        roomCertificates.every(rc => rc.accuracy_100_certified)
      );
      const report = {
        ok: Boolean(cross.ok && bundle.ok && (!batchLean || batchLean.ok)),
        project_id: cross.project_id,
        cross_room_consistency: cross,
        batch_lean_verification: batchLean,
        room_certificates: roomCertificates,
        accuracy_100_certified: allCertified,
        summary: allCertified
          ? `100% formally certified across ${roomCertificates.length} STE room(s).`
          : `Not yet 100% certified (${roomCertificates.filter(r => r.accuracy_100_certified).length}/${roomCertificates.length} certified, ${cross.conflicts.length} cross-room conflict(s)).`
      };
      sendJson(res, 200, report);
    } catch (err) {
      sendJson(res, 400, { ok: false, code: ExocortexEngine.ERROR_CODES.ERR_SERVER_HTTP, error: 'Project certification failed: ' + err.message });
    }
  } else if (req.method === 'POST' && pathname === '/api/console/output-blueprint') {
    try {
      const payload = await readJsonBody(req, 128 * 1024);
      await withConsoleLock(async () => {
        const cState = readConsoleStateSafe();
        const projectId = payload.project_id !== undefined ? payload.project_id : cState.active_project_id;
        const bpRes = ExocortexEngine.set_project_output_blueprint(cState, projectId, payload.blueprint || payload);
        if (!bpRes.ok) {
          sendJson(res, 200, bpRes);
          return;
        }
        const saved = writeConsoleStateSafe(cState);
        broadcastServerStateEvent('console_update', { action: 'set_output_blueprint', activeRoomId: saved.active_room_id, userId: req.authUser });
        sendJson(res, 200, Object.assign({}, bpRes, { state: saved }));
      });
    } catch (err) {
      sendJson(res, 400, { ok: false, code: ExocortexEngine.ERROR_CODES.ERR_SERVER_HTTP, error: 'Output blueprint update failed: ' + err.message });
    }
  } else if (req.method === 'POST' && pathname === '/api/console/generate-program') {
    try {
      const payload = await readJsonBody(req, 256 * 1024);
      const cState = readConsoleStateSafe();
      const out = ExocortexEngine.generate_program(cState, {
        project_id: payload.project_id,
        room_id: payload.room_id,
        mode: payload.mode || 'step',
        step_index: payload.step_index,
        verified_only: Boolean(payload.verified_only),
        allow_contested: Boolean(payload.allow_contested),
        auto_emit_ste: payload.auto_emit_ste !== false,
        runSandboxFn: runZeroEgressSandbox
      });
      const writtenPaths = [];
      if (out.ok && out.mode === 'assemble_all' && payload.write_to_disk === true) {
        const slug = String(payload.project_slug || out.project_id || 'latest').replace(/[^a-zA-Z0-9_-]/g, '') || 'latest';
        const outDir = path.resolve(DATA_DIR, 'builds', slug);
        fs.mkdirSync(outDir, { recursive: true });
        for (const f of (out.files || [])) {
          const rel = String(f.filename || 'output.txt').replace(/\\/g, '/').replace(/^\/+/, '');
          const dest = path.resolve(outDir, rel);
          if (!dest.startsWith(outDir + path.sep)) continue;
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.writeFileSync(dest, String(f.content || ''), 'utf8');
          writtenPaths.push(dest);
        }
      }
      sendJson(res, 200, Object.assign({}, out, { written_paths: writtenPaths }));
    } catch (err) {
      sendJson(res, 400, { ok: false, code: ExocortexEngine.ERROR_CODES.ERR_SERVER_HTTP, error: 'generate_program failed: ' + err.message });
    }
  } else if (req.method === 'POST' && pathname === '/api/console/audit-architecture') {
    try {
      const payload = await readJsonBody(req, 64 * 1024);
      const cState = readConsoleStateSafe();
      const projectId = payload.project_id !== undefined ? payload.project_id : cState.active_project_id;
      const audit = ExocortexEngine.auditArchitectureToLeafConsistency(cState, projectId);
      sendJson(res, 200, audit);
    } catch (err) {
      sendJson(res, 400, { ok: false, code: ExocortexEngine.ERROR_CODES.ERR_SERVER_HTTP, error: 'Architecture audit failed: ' + err.message });
    }
  } else if (req.method === 'POST' && pathname === '/api/lean/draft') {
    try {
      const payload = await readJsonBody(req, 128 * 1024);
      const cState = readConsoleStateSafe();
      const targetId = payload.room_id || cState.active_room_id;
      const room = (cState.rooms && cState.rooms[targetId]) ? cState.rooms[targetId] : null;
      if (!room) {
        sendJson(res, 404, { ok: false, code: ExocortexEngine.ERROR_CODES.ERR_ROOM_NOT_FOUND, error: `Room "${targetId}" not found.` });
        return;
      }
      const apiKey = payload.offline ? '' : String(payload.apiKey || process.env.GEMINI_API_KEY || '').trim();
      const drafted = await draftLeanProofForRoom(room, apiKey);
      sendJson(res, 200, drafted);
    } catch (err) {
      sendJson(res, 400, { ok: false, code: ExocortexEngine.ERROR_CODES.ERR_SERVER_HTTP, error: 'Lean draft failed: ' + err.message });
    }
  } else if (req.method === 'POST' && pathname === '/api/console/build') {
    try {
      const payload = await readJsonBody(req, 512 * 1024);
      await withConsoleLock(async () => {
      const cState = readConsoleStateSafe();
      const apiKey = payload.offline ? '' : String(payload.apiKey || process.env.GEMINI_API_KEY || '').trim();
      if (payload.auto_generate && apiKey) {
        const targetRoom = cState.rooms && cState.rooms[payload.room_id || cState.active_room_id];
        if (targetRoom && (!targetRoom.output_artifact || !String(targetRoom.output_artifact.code || '').trim())) {
          const genCode = await generateRoomCodeForBuild(targetRoom, apiKey);
          if (genCode) {
            ExocortexEngine.set_room_output(cState, targetRoom.id, { code: genCode, filename: 'penny_build.js', language: 'javascript' });
          }
        }
      }
      const build = ExocortexEngine.assembleProjectBuild(cState, {
        project_id: payload.project_id,
        verifiedOnly: Boolean(payload.verified_only),
        runSandboxFn: runZeroEgressSandbox
      });
      const writtenPaths = [];
      if (build.ok && payload.write_to_disk) {
        const slug = String(payload.project_slug || 'latest').replace(/[^a-zA-Z0-9_-]/g, '') || 'latest';
        const outDir = path.join(DATA_DIR, 'builds', slug);
        fs.mkdirSync(outDir, { recursive: true });
        for (const f of build.files) {
          const safeName = path.basename(String(f.filename || 'penny_build.js').replace(/[^a-zA-Z0-9._-]/g, '_')) || 'penny_build.js';
          const fullOut = path.join(outDir, safeName);
          fs.writeFileSync(fullOut, f.content, 'utf8');
          writtenPaths.push(fullOut);
        }
      }
      const saved = writeConsoleStateSafe(cState);
      if (!build.ok) {
        sendJson(res, 200, { ok: false, code: build.code, error: build.error, build, state: saved });
        return;
      }
      sendJson(res, 200, { ok: true, code: 'OK', build, written_paths: writtenPaths, state: saved });
      });
    } catch (err) {
      sendJson(res, 400, { ok: false, code: ExocortexEngine.ERROR_CODES.ERR_SERVER_HTTP, error: 'Build failed: ' + err.message });
    }
  } else if (req.method === 'POST' && pathname === '/api/llm/config') {
    try {
      const payload = await readJsonBody(req, 64 * 1024);
      const rawProv = String(payload.provider || 'gemini').trim().toLowerCase();
      if (!LlmProvider.VALID_LLM_PROVIDERS.includes(rawProv)) {
        sendJson(res, 400, {
          ok: false,
          code: ExocortexEngine.ERROR_CODES.ERR_LLM_PROVIDER_UNSUPPORTED,
          error: `Unsupported LLM provider "${rawProv}".`
        });
        return;
      }
      const sessions = loadSessionsMap();
      sessions._global = sessions._global || {};
      const prev = LlmProvider.normalizeLlmConfig(sessions._global.llmConfig || {});
      const nextKey = payload.clear_api_key
        ? ''
        : (payload.api_key !== undefined && String(payload.api_key).trim() !== ''
            ? String(payload.api_key).trim()
            : prev.api_key);
      const next = LlmProvider.normalizeLlmConfig(Object.assign({}, prev, payload, { provider: rawProv, api_key: nextKey }));
      sessions._global.llmConfig = next;
      saveSessionsMap(sessions);
      sendJson(res, 200, Object.assign({ ok: true }, LlmProvider.maskLlmConfigForClient(next)));
    } catch (err) {
      sendJson(res, 400, { ok: false, code: ExocortexEngine.ERROR_CODES.ERR_SERVER_HTTP, error: 'LLM config save failed: ' + err.message });
    }
  } else if (req.method === 'POST' && pathname === '/api/storage/config') {
    try {
      const payload = await readJsonBody(req, 64 * 1024);
      const rawBackend = String(payload.backend || 'local_json').trim().toLowerCase();
      if (!StorageAdapter.VALID_STORAGE_BACKENDS.includes(rawBackend)) {
        sendJson(res, 400, {
          ok: false,
          code: ExocortexEngine.ERROR_CODES.ERR_STORAGE_INVALID_BACKEND,
          error: `Unsupported storage backend "${rawBackend}".`
        });
        return;
      }
      const sessions = loadSessionsMap();
      sessions._global = sessions._global || {};
      const prev = StorageAdapter.normalizeStorageConfig(sessions._global.storageConfig || {});
      const next = StorageAdapter.normalizeStorageConfig(Object.assign({}, prev, payload, { backend: rawBackend }));
      sessions._global.storageConfig = next;
      saveSessionsMap(sessions);
      const salt = P2pTestnet.loadOrCreateLocalGraphBoltSalt(GRAPH_BOLT_SALT_PATH);
      sendJson(res, 200, Object.assign({
        ok: true,
        salt_fingerprint: StorageAdapter.deriveSaltFingerprint(salt),
        valid_backends: StorageAdapter.VALID_STORAGE_BACKENDS
      }, next));
    } catch (err) {
      sendJson(res, 400, { ok: false, code: ExocortexEngine.ERROR_CODES.ERR_SERVER_HTTP, error: 'Storage config save failed: ' + err.message });
    }
  } else if (req.method === 'POST' && pathname === '/api/storage/sync') {
    try {
      const payload = await readJsonBody(req, 512 * 1024);
      const sessions = loadSessionsMap();
      const savedCfg = StorageAdapter.normalizeStorageConfig((sessions._global && sessions._global.storageConfig) || {});
      const backend = String(payload.backend || savedCfg.backend || 'local_json').trim().toLowerCase();
      if (!StorageAdapter.VALID_STORAGE_BACKENDS.includes(backend)) {
        sendJson(res, 400, { ok: false, code: ExocortexEngine.ERROR_CODES.ERR_STORAGE_INVALID_BACKEND, error: `Unsupported storage backend "${backend}".` });
        return;
      }
      const action = String(payload.action || 'verify_roundtrip').trim().toLowerCase();
      const tokenizeAtRest = payload.tokenize_at_rest !== undefined ? Boolean(payload.tokenize_at_rest) : savedCfg.tokenize_at_rest;
      const salt = payload.account_salt
        ? String(payload.account_salt)
        : P2pTestnet.loadOrCreateLocalGraphBoltSalt(GRAPH_BOLT_SALT_PATH);
      const sqlitePath = payload.sqlite_path || savedCfg.sqlite_path || path.join(DATA_DIR, 'exocortex_state.sqlite');
      const filePath = payload.file_path || path.join(DATA_DIR, 'exocortex_state.tokenized.json');
      const adapter = StorageAdapter.createStorageAdapter({
        backend,
        filePath,
        sqlitePath,
        firebaseDbUrl: payload.firebase_db_url || savedCfg.firebase_db_url || '',
        firebaseIdToken: payload.firebase_id_token || '',
        sqlHttpUrl: payload.sql_http_url || savedCfg.sql_http_url || '',
        tokenizeAtRest,
        accountSalt: salt
      });

      if (action === 'save') {
        const cState = readConsoleStateSafe();
        const saveRes = await adapter.saveState(cState);
        sendJson(res, saveRes.ok ? 200 : 400, saveRes);
        return;
      }
      if (action === 'load') {
        const loadRes = await adapter.loadState({ accountSalt: salt });
        if (!loadRes.ok) { sendJson(res, 400, loadRes); return; }
        sendJson(res, 200, {
          ok: true,
          backend: loadRes.backend,
          exists: loadRes.exists,
          locked: loadRes.locked,
          was_tokenized: loadRes.was_tokenized,
          unlocked_entries: loadRes.unlocked_entries,
          rooms_count: Object.keys((loadRes.state && loadRes.state.rooms) || {}).length
        });
        return;
      }
      // verify_roundtrip: save -> load -> verify rooms count & vault unlock
      const cState = readConsoleStateSafe();
      const saveRes = await adapter.saveState(cState);
      if (!saveRes.ok) { sendJson(res, 400, saveRes); return; }
      const loadRes = await adapter.loadState({ accountSalt: salt });
      if (!loadRes.ok) { sendJson(res, 400, loadRes); return; }
      sendJson(res, 200, {
        ok: true,
        backend,
        tokenized_at_rest: saveRes.tokenized_at_rest,
        stats: saveRes.stats,
        unlocked_entries: loadRes.unlocked_entries,
        rooms_count: Object.keys((loadRes.state && loadRes.state.rooms) || {}).length,
        breach_check_clean: Boolean(saveRes.tokenized_at_rest && !loadRes.locked)
      });
    } catch (err) {
      sendJson(res, 400, { ok: false, code: ExocortexEngine.ERROR_CODES.ERR_SERVER_HTTP, error: 'Storage sync failed: ' + err.message });
    }
  } else if (req.method === 'POST' && pathname === '/api/tokenizer/preview') {
    try {
      const payload = await readJsonBody(req, 512 * 1024);
      const salt = payload.salt
        ? String(payload.salt)
        : P2pTestnet.loadOrCreateLocalGraphBoltSalt(GRAPH_BOLT_SALT_PATH);
      const customTerms = Array.isArray(payload.custom_terms) ? payload.custom_terms : [];
      const usePresidio = Boolean(payload.use_presidio || payload.presidio_url || process.env.PENNY_PRESIDIO_URL);
      const presidioUrl = payload.presidio_url || process.env.PENNY_PRESIDIO_URL || '';

      if (payload.room_id) {
        const cState = readConsoleStateSafe();
        const room = cState.rooms && cState.rooms[String(payload.room_id)];
        if (!room) {
          sendJson(res, 404, { ok: false, code: ExocortexEngine.ERROR_CODES.ERR_ROOM_NOT_FOUND, error: `Room "${payload.room_id}" not found.` });
          return;
        }
        let extraEntities = [];
        let presidioMeta = { used: false, fallback: false };
        if (usePresidio && presidioUrl) {
          const sample = [room.title, room.subject, room.body, room.ste_spec].filter(Boolean).join('\n');
          const pRes = await P2pTestnet.detectEntitiesWithOptionalPresidio(sample, presidioUrl);
          extraEntities = pRes.entities || [];
          presidioMeta = { used: Boolean(pRes.used), fallback: Boolean(pRes.fallback), warning: pRes.warning || null };
        }
        const tokRes = ExocortexEngine.tokenizeRoomPayloadForNetwork(room, {
          salt,
          custom_terms: customTerms,
          extra_entities: extraEntities,
          force_tokenize: Boolean(payload.force_tokenize)
        });
        if (!tokRes.ok) {
          sendJson(res, 400, tokRes);
          return;
        }
        let roundtripExact = true;
        if (payload.verify_roundtrip !== false && tokRes.tokenized) {
          const unlocked = ExocortexEngine.detokenizeNetworkResult(tokRes.payload, tokRes.reverse_map);
          roundtripExact = (
            unlocked.body === String(room.body || '') &&
            unlocked.title === String(room.title || '') &&
            unlocked.ste_spec === String(room.ste_spec || '')
          );
        }
        sendJson(res, 200, {
          ok: true,
          room_id: room.id,
          visibility: tokRes.visibility,
          tokenized: tokRes.tokenized,
          detections_count: tokRes.detections_count,
          categories: tokRes.categories,
          salt_fingerprint: tokRes.salt_fingerprint,
          roundtrip_exact: roundtripExact,
          presidio: presidioMeta,
          outbound_payload: tokRes.payload
        });
        return;
      }

      const rawText = String(payload.text || '');
      let extraEntities = [];
      let presidioMeta = { used: false, fallback: false };
      if (usePresidio && presidioUrl) {
        const pRes = await P2pTestnet.detectEntitiesWithOptionalPresidio(rawText, presidioUrl);
        extraEntities = pRes.entities || [];
        presidioMeta = { used: Boolean(pRes.used), fallback: Boolean(pRes.fallback), warning: pRes.warning || null };
      }
      const tokRes = ExocortexEngine.tokenizeTextGraphBolt(rawText, {
        salt,
        custom_terms: customTerms,
        extra_entities: extraEntities
      });
      if (!tokRes.ok) {
        sendJson(res, 400, tokRes);
        return;
      }
      const unlocked = ExocortexEngine.detokenizeTextGraphBolt(tokRes.tokenized_text, tokRes.reverse_map);
      sendJson(res, 200, {
        ok: true,
        tokenized: true,
        tokenized_text: tokRes.tokenized_text,
        detections_count: tokRes.detections_count,
        categories: tokRes.categories,
        salt_fingerprint: tokRes.salt_fingerprint,
        roundtrip_exact: unlocked === rawText,
        presidio: presidioMeta
      });
    } catch (err) {
      sendJson(res, 400, { ok: false, code: ExocortexEngine.ERROR_CODES.ERR_SERVER_HTTP, error: 'Tokenizer preview failed: ' + err.message });
    }
  } else if (req.method === 'POST' && pathname === '/api/p2p/peers/register') {
    try {
      const payload = await readJsonBody(req, 64 * 1024);
      await withP2pLock(async () => {
        const tState = readP2pTestnetSafe();
        const out = P2pTestnet.registerPeer(tState, payload);
        if (out.ok) writeP2pTestnetSafe(tState);
        sendJson(res, out.ok ? 200 : 400, out);
      });
    } catch (err) {
      sendJson(res, 400, { ok: false, code: ExocortexEngine.ERROR_CODES.ERR_SERVER_HTTP, error: 'Peer registration failed: ' + err.message });
    }
  } else if (req.method === 'POST' && pathname === '/api/p2p/jobs') {
    try {
      const payload = await readJsonBody(req, 512 * 1024);
      await withP2pLock(async () => {
        let jobOpts = Object.assign({}, payload);
        let localReverseMap = null;
        if (payload.room_id) {
          const cState = readConsoleStateSafe();
          const room = cState.rooms && cState.rooms[String(payload.room_id)];
          if (!room) {
            sendJson(res, 404, { ok: false, code: ExocortexEngine.ERROR_CODES.ERR_ROOM_NOT_FOUND, error: `Room "${payload.room_id}" not found.` });
            return;
          }
          const salt = P2pTestnet.loadOrCreateLocalGraphBoltSalt(GRAPH_BOLT_SALT_PATH);
          const tokRes = ExocortexEngine.tokenizeRoomPayloadForNetwork(room, {
            salt,
            custom_terms: Array.isArray(payload.custom_terms) ? payload.custom_terms : [],
            ste_spec: payload.ste_spec !== undefined ? payload.ste_spec : room.ste_spec,
            lean_code: payload.lean_code !== undefined ? payload.lean_code : ((room.lean_verification && room.lean_verification.lean_code) || '')
          });
          if (!tokRes.ok) {
            sendJson(res, 400, tokRes);
            return;
          }
          jobOpts = Object.assign({}, jobOpts, {
            visibility: tokRes.visibility,
            tokenized: tokRes.tokenized,
            room_title: tokRes.payload.title,
            subject: tokRes.payload.subject,
            ste_spec: tokRes.payload.ste_spec,
            lean_code: tokRes.payload.lean_code,
            logic_contract: tokRes.payload.logic_contract
          });
          if (tokRes.tokenized) localReverseMap = tokRes.reverse_map;
        }
        const tState = readP2pTestnetSafe();
        const out = P2pTestnet.postProofJob(tState, jobOpts);
        if (out.ok) writeP2pTestnetSafe(tState);
        if (out.ok && localReverseMap) out.local_reverse_map_entries = Object.keys(localReverseMap).length;
        sendJson(res, out.ok ? 200 : 400, out);
      });
    } catch (err) {
      sendJson(res, 400, { ok: false, code: ExocortexEngine.ERROR_CODES.ERR_SERVER_HTTP, error: 'Post P2P job failed: ' + err.message });
    }
  } else if (req.method === 'POST' && pathname === '/api/p2p/jobs/submit') {
    try {
      const payload = await readJsonBody(req, 512 * 1024);
      await withP2pLock(async () => {
        const tState = readP2pTestnetSafe();
        const out = P2pTestnet.submitJobSolution(tState, payload);
        if (out.ok) writeP2pTestnetSafe(tState);
        sendJson(res, out.ok ? 200 : 400, out);
      });
    } catch (err) {
      sendJson(res, 400, { ok: false, code: ExocortexEngine.ERROR_CODES.ERR_SERVER_HTTP, error: 'Submit P2P solution failed: ' + err.message });
    }
  } else if (req.method === 'POST' && pathname === '/api/p2p/jobs/validate') {
    try {
      const payload = await readJsonBody(req, 512 * 1024);
      await withP2pLock(async () => {
        const tState = readP2pTestnetSafe();
        if (payload.action === 'honeypot_create') {
          const out = P2pTestnet.createHoneypotChallenge(tState, payload);
          if (out.ok) writeP2pTestnetSafe(tState);
          sendJson(res, out.ok ? 200 : 400, out);
          return;
        }
        if (payload.action === 'honeypot_submit') {
          const out = P2pTestnet.submitHoneypotVerdict(tState, payload);
          writeP2pTestnetSafe(tState);
          sendJson(res, 200, out);
          return;
        }
        const out = await P2pTestnet.validateAndSettleJob(tState, payload, { runRealLean4Verify });
        writeP2pTestnetSafe(tState);
        sendJson(res, 200, out);
      });
    } catch (err) {
      sendJson(res, 400, { ok: false, code: ExocortexEngine.ERROR_CODES.ERR_SERVER_HTTP, error: 'Validate P2P job failed: ' + err.message });
    }
  } else if (req.method === 'POST' && pathname === '/api/p2p/graph/publish') {
    try {
      const payload = await readJsonBody(req, 512 * 1024);
      await withP2pLock(async () => {
        const tState = readP2pTestnetSafe();
        const out = await P2pTestnet.publishVerifiedPublicRoom(tState, payload, { runRealLean4Verify });
        if (out.ok) writeP2pTestnetSafe(tState);
        sendJson(res, out.ok ? 200 : 400, out);
      });
    } catch (err) {
      sendJson(res, 400, { ok: false, code: ExocortexEngine.ERROR_CODES.ERR_SERVER_HTTP, error: 'Publish public room failed: ' + err.message });
    }
  } else if (req.method === 'POST' && pathname === '/api/conformance/check') {
    try {
      const payload = await readJsonBody(req, 512 * 1024);
      const code = String(payload.code || '');
      const logicContract = (payload.logic_contract && typeof payload.logic_contract === 'object') ? payload.logic_contract : {};
      const out = ExocortexEngine.verifyOutputConformance(code, logicContract, runZeroEgressSandbox);
      sendJson(res, 200, out);
    } catch (err) {
      sendJson(res, 400, {
        ok: false,
        code: ExocortexEngine.ERROR_CODES.ERR_SERVER_HTTP,
        error: 'Conformance check failed: ' + err.message
      });
    }
  } else if (req.method === 'POST' && pathname === '/sandbox-exec') {
    try {
      const payload = await readJsonBody(req, 512 * 1024);
      sendJson(res, 200, runZeroEgressSandbox(payload.code || '', payload.locked_assertions || []));
    } catch (err) {
      const status = err && err.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400;
      sendJson(res, status, { ok: false, error_kind: 'INVALID_REQUEST', error: err.message });
    }
  } else {
    res.writeHead(405, { 'Content-Type': 'text/plain' });
    res.end('Method Not Allowed');
  }
});

function serveStaticFile(filename, contentType, res) {
  const filePath = path.join(__dirname, filename);
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end(`File ${filename} not found`);
    } else {
      res.writeHead(200, { 'Content-Type': contentType, 'Access-Control-Allow-Origin': '*' });
      res.end(data);
    }
  });
}

if (require.main === module) {
  ensureNodesFile();
  ensureSessionsFile();
  ensureLocalCliToken();
  readConsoleStateSafe();
  server.listen(PORT, () => {
    console.log(`[Exocortex Server] Running on http://localhost:${PORT} (mode=${IS_DOGFOOD_TARGET ? 'target_penny' : 'host'})`);
    if (
      process.env.PENNY_DISABLE_CLOUD_WORKER !== '1' &&
      !process.env.PENNY_DATA_DIR &&
      !IS_DOGFOOD_TARGET &&
      pcWorker.hasWorkerAuth()
    ) {
      pcWorkerInstance.start().then((res) => {
        if (res && res.ok) {
          console.log('[PC Processor] Connected to Firebase RTDB cloud mailbox');
        }
      }).catch(() => {});
    }
  });
}

module.exports = {
  server,
  mergeNodesLWW,
  validateLocalTarget,
  runZeroEgressSandbox,
  runRealLean4Verify,
  normalizeServerNode,
  sanitizeUsername,
  isAuthorizedRequest,
  getOrCreateUserSession,
  updateUserSession,
  handleMobileChatRequest,
  getActiveCloudflareTunnelUrl,
  findLocalLeanBinary,
  findLocalLeanBinaryAsync,
  readConsoleStateSafe,
  writeConsoleStateSafe,
  broadcastServerStateEvent,
  notifyExternalConsoleUpdate,
  withConsoleLock,
  draftLeanProofForRoom,
  generateRoomCodeForBuild
};
