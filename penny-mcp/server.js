'use strict';

const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const https = require('https');
const os = require('os');
const path = require('path');
const readline = require('readline');

const PROJECT_DIR = path.resolve(process.env.PENNY_PROJECT_DIR || path.resolve(__dirname, '..'));
const Engine = require(path.join(PROJECT_DIR, 'exocortex_engine.js'));
const pennyIo = require(path.join(PROJECT_DIR, 'penny_io.js'));
const leanRunner = require(path.join(PROJECT_DIR, 'lean_runner.js'));
const P2pTestnet = require(path.join(PROJECT_DIR, 'p2p_testnet.js'));
const PcWorker = require(path.join(PROJECT_DIR, 'pc_worker.js'));
const ServerMod = require(path.join(PROJECT_DIR, 'server.js'));
const { runAllTests } = require(path.join(PROJECT_DIR, 'tests', 'run_all.js'));

function getConsoleStatePath() {
  return process.env.PENNY_STATE_FILE
    ? path.resolve(process.env.PENNY_STATE_FILE)
    : path.join(PROJECT_DIR, 'exocortex_console.json');
}
const MCP_DATA_DIR = process.env.PENNY_DATA_DIR ? path.resolve(process.env.PENNY_DATA_DIR) : PROJECT_DIR;
const P2P_TESTNET_PATH = process.env.PENNY_P2P_STATE_FILE
  ? path.resolve(process.env.PENNY_P2P_STATE_FILE)
  : path.join(MCP_DATA_DIR, 'exocortex_p2p_testnet.json');
const GRAPH_BOLT_SALT_PATH = process.env.PENNY_GRAPH_BOLT_SALT_FILE
  ? path.resolve(process.env.PENNY_GRAPH_BOLT_SALT_FILE)
  : path.join(MCP_DATA_DIR, '.graph_bolt_salt');
const LOCAL_TOKEN_PATH = path.join(PROJECT_DIR, 'exocortex_local_token.txt');
const DIRECT_FIREBASE_SYNC_ENABLED = /^(1|true|yes)$/i.test(String(process.env.PENNY_MCP_FIREBASE_SYNC || '').trim());
const DIRECT_FIREBASE_SYNC_TTL_MS = Math.max(1000, Number(process.env.PENNY_MCP_FIREBASE_SYNC_TTL_MS || 10000));
let _directFirebaseWorker = null;
let _lastFirebaseSyncAtMs = 0;
let _stateDirtySinceFirebaseSync = false;

function getDirectFirebaseWorker() {
  if (_directFirebaseWorker) return _directFirebaseWorker;
  const authPath = process.env.PENNY_WORKER_AUTH_FILE
    ? path.resolve(process.env.PENNY_WORKER_AUTH_FILE)
    : path.join(PROJECT_DIR, '.pc_worker_auth.json');
  _directFirebaseWorker = PcWorker.createWorker({
    readConsoleStateSafe: () => readConsoleStateSafe().state,
    writeConsoleStateSafe: (st) => pennyIo.writeConsoleStateFile(getConsoleStatePath(), st, Engine)
  }, { authPath });
  return _directFirebaseWorker;
}

async function syncDirectFirebase(force = false) {
  if (!DIRECT_FIREBASE_SYNC_ENABLED) return { enabled: false, skipped: true };
  try {
    const worker = getDirectFirebaseWorker();
    const st = worker.getStatus();
    if (!st.paired) return { enabled: true, paired: false, skipped: true };
    if (!force && (Date.now() - _lastFirebaseSyncAtMs) < DIRECT_FIREBASE_SYNC_TTL_MS) {
      return { enabled: true, paired: true, cached: true, last_sync_at: st.last_sync_at || null };
    }
    const res = await worker.syncConsoleWithCloud();
    if (res && res.ok) {
      _lastFirebaseSyncAtMs = Date.now();
      _stateDirtySinceFirebaseSync = false;
    }
    return Object.assign({ enabled: true, paired: true }, res || { ok: false });
  } catch (err) {
    return { enabled: true, paired: false, ok: false, error: err && err.message ? err.message : String(err) };
  }
}

function sendJsonRpc(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function sendResult(id, result) {
  sendJsonRpc({ jsonrpc: '2.0', id, result });
}

function sendError(id, code, message, data) {
  sendJsonRpc({
    jsonrpc: '2.0',
    id,
    error: data !== undefined ? { code, message, data } : { code, message }
  });
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function readConsoleStateSafe() {
  const target = getConsoleStatePath();
  if (!fs.existsSync(target)) {
    return {
      state: Engine.createInitialConsoleState(),
      exists: false,
      size: 0
    };
  }
  return pennyIo.readConsoleStateFile(target, Engine, {
    createIfMissing: false,
    withMeta: true,
    throwOnParseError: true
  });
}

function notifyLocalServer(action = 'mcp_update') {
  try {
    if (require.main !== module && ServerMod && typeof ServerMod.notifyExternalConsoleUpdate === 'function') {
      ServerMod.notifyExternalConsoleUpdate(action);
      return;
    }
    if (!fs.existsSync(LOCAL_TOKEN_PATH)) return;
    const tok = fs.readFileSync(LOCAL_TOKEN_PATH, 'utf8').trim();
    if (!tok) return;
    const port = Number(process.env.PENNY_SERVER_PORT || process.env.PORT) || 3000;
    const bodyStr = JSON.stringify({ action });
    const req = http.request(`http://127.0.0.1:${port}/api/console/notify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(bodyStr),
        'Authorization': `LocalToken ${tok}`
      },
      timeout: 500
    }, (resp) => { resp.resume(); });
    req.on('error', () => {});
    req.on('timeout', () => { try { req.destroy(); } catch (_) {} });
    req.write(bodyStr);
    req.end();
  } catch (_) {}
}

function writeConsoleStateSafe(state, action = 'mcp_update') {
  const clean = pennyIo.writeConsoleStateFile(getConsoleStatePath(), state, Engine);
  _stateDirtySinceFirebaseSync = true;
  notifyLocalServer(action);
  return clean;
}

function probeHttpJson(urlStr, method = 'GET', bodyObj = null, timeoutMs = 2000) {
  return pennyIo.probeHttpJson(urlStr, method, bodyObj, timeoutMs);
}

async function toolPennyHealth() {
  const frontendFiles = [
    'exocortex_engine.js',
    'console.html',
    'console.css',
    'console.js',
    'index.html',
    'styles.css',
    'app.js'
  ];
  const syncStatus = {};
  let allSynced = true;
  for (const f of frontendFiles) {
    const rPath = path.join(PROJECT_DIR, f);
    const pPath = path.join(PROJECT_DIR, 'public', f);
    const matched = fs.existsSync(rPath) && fs.existsSync(pPath) && sha256File(rPath) === sha256File(pPath);
    syncStatus[f] = matched;
    if (!matched) allSynced = false;
  }

  const localLean = await leanRunner.findLocalLeanBinaryAsync();
  const remoteVerifierUrl = String(process.env.LEAN_VERIFIER_URL || '').trim();
  let remoteVerifierHealth = null;
  if (remoteVerifierUrl) {
    remoteVerifierHealth = await probeHttpJson(`${remoteVerifierUrl.replace(/\/+$/, '')}/health`, 'GET', null, 2000);
  }

  // When this MCP runs inside the Penny web server (remote /mcp over HTTPS), the server is
  // obviously up — it is answering this call. Probing itself over HTTP mid-request can time out
  // and falsely report "not running", which confuses remote AI clients. Report in-process status.
  const hostServer = ServerMod && ServerMod.server;
  const runningInProcess = require.main !== module && Boolean(hostServer && hostServer.listening);
  let localServerHealth;
  if (runningInProcess) {
    const addr = hostServer.address();
    localServerHealth = {
      ok: true,
      status: 200,
      mode: 'in_process',
      port: addr && typeof addr === 'object' ? addr.port : null,
      note: 'Answering via the Penny web server itself (remote /mcp); no self-probe needed.'
    };
  } else {
    localServerHealth = await probeHttpJson('http://127.0.0.1:3000/health', 'GET', null, 4000);
    localServerHealth.mode = 'stdio_probe';
  }
  const consoleStatePath = getConsoleStatePath();
  const stateExists = fs.existsSync(consoleStatePath);
  const stateSize = stateExists ? fs.statSync(consoleStatePath).size : 0;
  const fbStatus = DIRECT_FIREBASE_SYNC_ENABLED ? getDirectFirebaseWorker().getStatus() : null;
  const directFirebaseActive = Boolean(DIRECT_FIREBASE_SYNC_ENABLED && fbStatus && fbStatus.paired);
  const localServerOptional = Boolean(directFirebaseActive && !localServerHealth.ok);

  return {
    ok: allSynced,
    project_dir: PROJECT_DIR,
    frontend_public_synced: allSynced,
    frontend_sync_files: syncStatus,
    console_state_file: {
      exists: stateExists,
      size_bytes: stateSize
    },
    direct_firebase_mcp: {
      enabled: DIRECT_FIREBASE_SYNC_ENABLED,
      paired: Boolean(fbStatus && fbStatus.paired),
      last_sync_at: (fbStatus && fbStatus.last_sync_at) || null,
      last_error: (fbStatus && fbStatus.last_error) || null,
      localhost_required: !directFirebaseActive
    },
    local_server_3000: {
      running: Boolean(localServerHealth.ok),
      status: localServerHealth.status || 0,
      mode: localServerHealth.mode,
      ...(localServerOptional ? { optional: true } : {}),
      ...(localServerHealth.port ? { port: localServerHealth.port } : {}),
      ...(localServerOptional
        ? { note: 'Direct Firebase RTDB MCP sync is active; localhost:3000 is not required.' }
        : (localServerHealth.note ? { note: localServerHealth.note } : {})),
      error: localServerHealth.error || null
    },
    lean4: {
      local_installed: localLean.found,
      local_version: localLean.version || null,
      remote_url_configured: Boolean(remoteVerifierUrl),
      remote_health: remoteVerifierHealth
    }
  };
}

async function toolPennyGetState(args = {}) {
  const { exists, state, size_bytes } = readConsoleStateSafe();
  const projectId = args && args.project_id ? String(args.project_id) : state.active_project_id;
  const stats = Engine.getGrowthStats(state, { project_id: projectId });
  const projectsInfo = Engine.list_projects(state);
  const localLean = await leanRunner.findLocalLeanBinaryAsync();
  const leanStatus = {
    available: Boolean(localLean.found || process.env.LEAN_VERIFIER_URL),
    engine: localLean.found ? 'local_lean4' : (process.env.LEAN_VERIFIER_URL ? 'cloud_run_proxy' : 'none'),
    lean_version: localLean.version || ''
  };
  return {
    ok: true,
    state_file_exists: exists,
    state_size_bytes: size_bytes,
    active_project_id: state.active_project_id || 'all',
    projects: projectsInfo.projects,
    stats,
    active_room_id: state.active_room_id,
    room_count: Object.keys(state.rooms || {}).length,
    message_count: (state.messages || []).length,
    pending_proposal_count: (state.proposals || []).filter(p => p.status === 'pending').length,
    tree_view: Engine.formatTreeView(state, { project_id: projectId }),
    room_view: Engine.formatRoomView(state),
    questions_view: Engine.formatQuestionsView(state, { project_id: projectId }),
    lean_status_view: Engine.formatLeanStatusView(state, leanStatus)
  };
}

function toolPennyGetTrace(args = {}) {
  const { state } = readConsoleStateSafe();
  const allEntries = Array.isArray(state.trace_log) ? state.trace_log : [];
  const errorsOnly = Boolean(args.errors_only);
  const limit = Math.max(1, Math.min(100, Number(args.limit) || 20));
  const filtered = errorsOnly ? allEntries.filter(e => e && e.ok === false) : allEntries;
  const sliced = filtered.slice(-limit);
  return {
    ok: true,
    total: allEntries.length,
    error_count: allEntries.filter(e => e && e.ok === false).length,
    formatted: Engine.formatTraceView(state, sliced),
    entries: sliced
  };
}

function persistMcpFormalFeedback(state, roomId, errInfo, sourceText, stage) {
  const feedback = Engine.buildFormalProofFeedback(errInfo, { source_text: sourceText, stage });
  const targetRoom = state && state.rooms && state.rooms[roomId];
  if (targetRoom) {
    targetRoom.last_lean_attempt = {
      ok: false,
      stage,
      code: String((errInfo && errInfo.code) || feedback.code || 'ERR_LEAN_COMPILE_FAIL'),
      category: feedback.category,
      error: String((errInfo && errInfo.error) || feedback.plain_english || ''),
      diagnostics: Array.isArray(errInfo && errInfo.diagnostics) ? errInfo.diagnostics.slice(0, 8) : (feedback.diagnostics || []).slice(0, 8),
      feedback,
      exit_code: (errInfo && errInfo.exit_code !== undefined) ? errInfo.exit_code : null,
      source_preview: String(sourceText || '').slice(0, 400),
      ts: new Date().toISOString()
    };
    Engine.appendTraceEntry(state, {
      kind: 'formal_verify_failed',
      ok: false,
      code: feedback.code,
      active_room_id: roomId,
      summary: `[${feedback.category}] ${feedback.plain_english.slice(0, 140)}`
    });
  }
  return feedback;
}

function toolPennyGetSteRulebook(args = {}) {
  const full = Engine.getSteLanguageRulebook();
  if (args && args.verbose === true) {
    return { ok: true, rulebook: full };
  }
  return {
    ok: true,
    rulebook: {
      room_id: full.room_id,
      title: full.title,
      compact: true,
      note: 'For pure yes/no logic or entailment puzzles, call penny_check_entailment directly. Pass verbose=true for full prose/examples.',
      syntax: [
        'ENUM <name> = A | B | C [AS "plain label"]',
        'INPUT <name> : Bool | Int | <Enum> [AS "plain label"]',
        'OUTPUT <name> : Bool | Int | <Enum> [AS "plain label"]',
        'DEFAULT <out> IS <value>',
        'WHEN <cond> THEN <out> MUST BE <value> [BECAUSE "..."]',
        'FORBID <cond> => <out> IS <value>  (or NEVER <out> IS <value> WHEN <cond>)',
        'ALWAYS <out> IS <value> WHEN <cond>',
        'REQUIRE <out> IS <value> => <cond>',
        'INVARIANT <name>: <cond>'
      ],
      notes: [
        'Outputs cannot be referenced inside WHEN conditions (only INPUTs).',
        'Bool literals are lowercase true / false; comparisons use IS / IS NOT / >= / <= / > / <.',
        'Use AND / OR / NOT inside conditions; attach AS "human meaning" for readable translations.'
      ],
      example: [
        'INPUT doc_ok : Bool AS "Documents verified"',
        'INPUT hos_hrs : Int AS "Remaining HoS hours"',
        'OUTPUT allow : Bool AS "Allow dispatch"',
        'DEFAULT allow IS false',
        'WHEN doc_ok IS true AND hos_hrs >= 11 THEN allow MUST BE true',
        'REQUIRE allow IS true => doc_ok IS true AND hos_hrs >= 11'
      ].join('\n')
    }
  };
}

// ==================== PROPOSITIONAL ENTAILMENT CHECKER (LEAN 4) ====================

const ENTAILMENT_RESERVED = new Set(['true', 'false', 'and', 'or', 'not', 'implies', 'iff']);

function tokenizeEntailmentExpr(input) {
  const s = String(input || '');
  const tokens = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === '(' || ch === ')') { tokens.push({ type: ch, value: ch }); i++; continue; }
    if (s.startsWith('<->', i) || ch === '↔') {
      tokens.push({ type: 'IFF', value: '<->' });
      i += (ch === '↔' ? 1 : 3);
      continue;
    }
    if (s.startsWith('->', i) || ch === '→') {
      tokens.push({ type: 'IMPLIES', value: '->' });
      i += (ch === '→' ? 1 : 2);
      continue;
    }
    if (s.startsWith('&&', i) || s.startsWith('/\\', i) || ch === '∧' || ch === '&') {
      tokens.push({ type: 'AND', value: '&&' });
      i += (s.startsWith('&&', i) || s.startsWith('/\\', i) ? 2 : 1);
      continue;
    }
    if (s.startsWith('||', i) || s.startsWith('\\/', i) || ch === '∨' || ch === '|') {
      tokens.push({ type: 'OR', value: '||' });
      i += (s.startsWith('||', i) || s.startsWith('\\/', i) ? 2 : 1);
      continue;
    }
    if (ch === '!' || ch === '~' || ch === '¬') {
      tokens.push({ type: 'NOT', value: '!' });
      i++;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i + 1;
      while (j < s.length && /[A-Za-z0-9_]/.test(s[j])) j++;
      const word = s.slice(i, j);
      const low = word.toLowerCase();
      if (low === 'and') tokens.push({ type: 'AND', value: '&&' });
      else if (low === 'or') tokens.push({ type: 'OR', value: '||' });
      else if (low === 'not') tokens.push({ type: 'NOT', value: '!' });
      else if (low === 'implies') tokens.push({ type: 'IMPLIES', value: '->' });
      else if (low === 'iff') tokens.push({ type: 'IFF', value: '<->' });
      else if (low === 'true') tokens.push({ type: 'BOOL', value: true });
      else if (low === 'false') tokens.push({ type: 'BOOL', value: false });
      else tokens.push({ type: 'IDENT', value: word });
      i = j;
      continue;
    }
    throw new Error(`Unexpected character "${ch}" at position ${i} in "${s}"`);
  }
  return tokens;
}

function parseEntailmentExpr(input) {
  const tokens = tokenizeEntailmentExpr(input);
  if (tokens.length === 0) throw new Error('Empty formula.');
  let pos = 0;
  const peek = () => tokens[pos] || null;
  const consume = () => tokens[pos++];

  function parseIff() {
    let left = parseImplies();
    while (peek() && peek().type === 'IFF') {
      consume();
      const right = parseImplies();
      left = { type: 'IFF', left, right };
    }
    return left;
  }
  function parseImplies() {
    const left = parseOr();
    if (peek() && peek().type === 'IMPLIES') {
      consume();
      const right = parseImplies(); // right-associative
      return { type: 'IMPLIES', left, right };
    }
    return left;
  }
  function parseOr() {
    let left = parseAnd();
    while (peek() && peek().type === 'OR') {
      consume();
      const right = parseAnd();
      left = { type: 'OR', left, right };
    }
    return left;
  }
  function parseAnd() {
    let left = parseNot();
    while (peek() && peek().type === 'AND') {
      consume();
      const right = parseNot();
      left = { type: 'AND', left, right };
    }
    return left;
  }
  function parseNot() {
    if (peek() && peek().type === 'NOT') {
      consume();
      return { type: 'NOT', operand: parseNot() };
    }
    return parseAtom();
  }
  function parseAtom() {
    const tok = peek();
    if (!tok) throw new Error(`Unexpected end of formula in "${input}"`);
    if (tok.type === '(') {
      consume();
      const inner = parseIff();
      const close = peek();
      if (!close || close.type !== ')') throw new Error(`Missing closing ")" in "${input}"`);
      consume();
      return inner;
    }
    if (tok.type === 'BOOL') { consume(); return { type: 'BOOL', value: tok.value }; }
    if (tok.type === 'IDENT') { consume(); return { type: 'IDENT', name: tok.value }; }
    throw new Error(`Unexpected token "${tok.value}" in "${input}"`);
  }

  const ast = parseIff();
  if (pos < tokens.length) {
    throw new Error(`Unexpected trailing token "${tokens[pos].value}" in "${input}"`);
  }
  return ast;
}

function collectAstAtoms(node, outSet) {
  if (!node) return;
  if (node.type === 'IDENT') outSet.add(node.name);
  else if (node.type === 'NOT') collectAstAtoms(node.operand, outSet);
  else if (node.left) {
    collectAstAtoms(node.left, outSet);
    collectAstAtoms(node.right, outSet);
  }
}

function evalEntailmentAst(node, env) {
  switch (node.type) {
    case 'BOOL': return Boolean(node.value);
    case 'IDENT': return Boolean(env[node.name]);
    case 'NOT': return !evalEntailmentAst(node.operand, env);
    case 'AND': return evalEntailmentAst(node.left, env) && evalEntailmentAst(node.right, env);
    case 'OR': return evalEntailmentAst(node.left, env) || evalEntailmentAst(node.right, env);
    case 'IMPLIES': return !evalEntailmentAst(node.left, env) || evalEntailmentAst(node.right, env);
    case 'IFF': return evalEntailmentAst(node.left, env) === evalEntailmentAst(node.right, env);
    default: throw new Error(`Unknown AST node: ${node.type}`);
  }
}

function renderEntailmentLean(node, idMap) {
  switch (node.type) {
    case 'BOOL': return node.value ? 'true' : 'false';
    case 'IDENT': return idMap[node.name];
    case 'NOT': return `(!${renderEntailmentLean(node.operand, idMap)})`;
    case 'AND': return `(${renderEntailmentLean(node.left, idMap)} && ${renderEntailmentLean(node.right, idMap)})`;
    case 'OR': return `(${renderEntailmentLean(node.left, idMap)} || ${renderEntailmentLean(node.right, idMap)})`;
    case 'IMPLIES': return `(!${renderEntailmentLean(node.left, idMap)} || ${renderEntailmentLean(node.right, idMap)})`;
    case 'IFF': return `(${renderEntailmentLean(node.left, idMap)} == ${renderEntailmentLean(node.right, idMap)})`;
    default: throw new Error(`Unknown AST node: ${node.type}`);
  }
}

async function toolPennyCheckEntailment(args = {}) {
  const rawPremises = Array.isArray(args.premises) ? args.premises : [];
  if (rawPremises.length === 0) {
    return { ok: false, code: 'ERR_ENTAILMENT_SYNTAX', error: 'premises must be a non-empty array of formulas.' };
  }
  const rawConclusion = String(args.conclusion || '').trim();
  if (!rawConclusion) {
    return { ok: false, code: 'ERR_ENTAILMENT_SYNTAX', error: 'conclusion must be a non-empty formula string.' };
  }
  let premiseAsts;
  let conclusionAst;
  try {
    premiseAsts = rawPremises.map((p) => parseEntailmentExpr(String(p || '')));
    conclusionAst = parseEntailmentExpr(rawConclusion);
  } catch (err) {
    return { ok: false, code: 'ERR_ENTAILMENT_SYNTAX', error: err.message };
  }

  // Deterministic non-monotonic / default-reasoning gate: never force defeasible rules into lossy boolean proofs
  const modeCls = Engine.classifyEntailmentReasoningMode({
    premises: rawPremises,
    conclusion: rawConclusion,
    atoms: args.atoms,
    source_text: args.source_text,
    reasoning_mode: args.reasoning_mode
  });
  if (!modeCls.allow_classical_entailment && args.force_classical !== true) {
    return {
      ok: true,
      gated_out: true,
      code: Engine.ERROR_CODES.ERR_NON_MONOTONIC_DEFERRED,
      route: 'non_monotonic_abduction',
      entailed: null,
      answer: 'DEFER_NON_MONOTONIC',
      cues: modeCls.cues,
      reason: modeCls.reason,
      lean_verified: false
    };
  }

  const atomSet = new Set();
  if (Array.isArray(args.atoms)) {
    for (const a of args.atoms) {
      const name = String(a || '').trim();
      if (name && !ENTAILMENT_RESERVED.has(name.toLowerCase())) atomSet.add(name);
    }
  }
  for (const ast of premiseAsts) collectAstAtoms(ast, atomSet);
  collectAstAtoms(conclusionAst, atomSet);
  const atoms = Array.from(atomSet);
  if (atoms.length > 12) {
    return { ok: false, code: 'ERR_ENTAILMENT_TOO_MANY_ATOMS', error: `At most 12 boolean atoms supported (got ${atoms.length}).` };
  }

  const total = 1 << atoms.length;
  let premiseModels = 0;
  let counterexample = null;
  for (let mask = 0; mask < total; mask++) {
    const env = {};
    for (let k = 0; k < atoms.length; k++) {
      env[atoms[k]] = Boolean((mask >> k) & 1);
    }
    const allPrem = premiseAsts.every((ast) => evalEntailmentAst(ast, env));
    if (allPrem) {
      premiseModels++;
      if (counterexample === null && !evalEntailmentAst(conclusionAst, env)) {
        counterexample = env;
      }
    }
  }
  const entailed = counterexample === null;
  const premisesConsistent = premiseModels > 0;

  const idMap = {};
  const leanVars = [];
  atoms.forEach((a, idx) => {
    const vName = `v${idx}`;
    idMap[a] = vName;
    leanVars.push(vName);
  });
  const premLean = premiseAsts.length === 1
    ? renderEntailmentLean(premiseAsts[0], idMap)
    : premiseAsts.map((ast) => renderEntailmentLean(ast, idMap)).reduce((acc, cur) => `(${acc} && ${cur})`);
  const conclLean = renderEntailmentLean(conclusionAst, idMap);

  let leanCode;
  if (entailed) {
    const expr = `(!(${premLean}) || (${conclLean})) = true`;
    leanCode = leanVars.length > 0
      ? `theorem penny_entailment : ∀ (${leanVars.join(' ')} : Bool), ${expr} := by decide`
      : `theorem penny_entailment : ${expr} := by decide`;
  } else {
    const bindings = atoms.map((a, idx) => `let v${idx} : Bool := ${counterexample[a] ? 'true' : 'false'}`);
    leanCode = [
      'theorem penny_entailment_counterexample :',
      ...bindings.map((b) => `  ${b}`),
      `  (${premLean} = true ∧ ${conclLean} = false) := by decide`
    ].join('\n');
  }

  let leanRes = null;
  if (args.verify_lean !== false) {
    leanRes = await leanRunner.runRealLean4Verify(leanCode, {
      remoteVerifierUrl: args.verifier_url || process.env.LEAN_VERIFIER_URL || ''
    });
  }

  return {
    ok: true,
    entailed,
    answer: entailed ? 'YES' : 'NO',
    premises_consistent: premisesConsistent,
    counterexample,
    atoms,
    lean_verified: Boolean(leanRes && leanRes.ok),
    lean_engine: leanRes ? String(leanRes.engine || '') : 'skipped'
  };
}

// ==================== STATIC PYTHON CONTRACT CHECKER (ZERO EXECUTION) ====================

function stripPythonStringsAndComments(code) {
  const s = String(code || '');
  let out = '';
  const stack = [];
  let line = 1;
  let i = 0;
  const issues = [];
  while (i < s.length) {
    const ch = s[i];
    if (ch === '\n') { line++; out += '\n'; i++; continue; }
    if (ch === '#') {
      while (i < s.length && s[i] !== '\n') i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const triple = s.slice(i, i + 3) === ch.repeat(3);
      const delim = triple ? ch.repeat(3) : ch;
      const startLine = line;
      i += delim.length;
      let closed = false;
      while (i < s.length) {
        if (s[i] === '\\' && !triple) { i += 2; continue; }
        if (s[i] === '\\' && triple) {
          if (s[i + 1] === '\n') line++;
          i += 2;
          continue;
        }
        if (s[i] === '\n') {
          if (!triple) break;
          line++;
          out += '\n';
          i++;
          continue;
        }
        if (s.startsWith(delim, i)) {
          i += delim.length;
          closed = true;
          break;
        }
        i++;
      }
      if (!closed) {
        issues.push(`Unclosed ${triple ? 'triple-' : ''}quoted string starting on line ${startLine}.`);
      }
      out += ' ';
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') {
      stack.push({ ch, line });
    } else if (ch === ')' || ch === ']' || ch === '}') {
      const expected = ch === ')' ? '(' : (ch === ']' ? '[' : '{');
      const top = stack.pop();
      if (!top) {
        issues.push(`Unexpected closing "${ch}" on line ${line}.`);
      } else if (top.ch !== expected) {
        issues.push(`Mismatched "${top.ch}" (line ${top.line}) closed by "${ch}" (line ${line}).`);
      }
    }
    out += ch;
    i++;
  }
  while (stack.length > 0) {
    const unclosed = stack.pop();
    issues.push(`Unclosed "${unclosed.ch}" opened on line ${unclosed.line}.`);
  }
  return { stripped: out, syntaxIssues: issues };
}

const PY_COMMON_MODULES = {
  np: 'numpy', pd: 'pandas', plt: 'matplotlib.pyplot', sns: 'seaborn',
  re: 're', os: 'os', sys: 'sys', json: 'json', math: 'math', csv: 'csv',
  datetime: 'datetime', itertools: 'itertools', collections: 'collections',
  random: 'random', statistics: 'statistics', scipy: 'scipy', sklearn: 'sklearn',
  requests: 'requests', shutil: 'shutil', tempfile: 'tempfile', hashlib: 'hashlib',
  base64: 'base64', sqlite3: 'sqlite3', io: 'io', pathlib: 'pathlib',
  urllib: 'urllib', time: 'time', string: 'string', heapq: 'heapq',
  bisect: 'bisect', copy: 'copy', glob: 'glob', zipfile: 'zipfile',
  gzip: 'gzip', subprocess: 'subprocess', logging: 'logging', warnings: 'warnings',
  functools: 'functools', operator: 'operator', decimal: 'decimal',
  fractions: 'fractions', unittest: 'unittest', struct: 'struct', socket: 'socket',
  html: 'html', xml: 'xml', email: 'email', http: 'http', stats: 'scipy.stats'
};

const PY_COMMON_SYMBOLS = {
  Path: 'pathlib', Counter: 'collections', defaultdict: 'collections',
  deque: 'collections', BeautifulSoup: 'bs4', Image: 'PIL',
  DataFrame: 'pandas', Series: 'pandas'
};

function toolPennyCheckPythonContract(args = {}) {
  const code = String(args.code || '');
  if (!code.trim()) {
    return { ok: false, code: 'ERR_INVALID_ARGS', issue_count: 1, issues: ['code must be a non-empty Python string.'] };
  }
  const entryPoint = String(args.entry_point || '').trim();
  const mustReturn = args.must_return !== false;
  const requiredImports = Array.isArray(args.required_imports) ? args.required_imports.map((x) => String(x || '').trim()).filter(Boolean) : [];
  const issues = [];

  if (/```/.test(code)) {
    issues.push('Code contains markdown fence markers (```); remove fences so it is pure runnable Python.');
  }

  const { stripped, syntaxIssues } = stripPythonStringsAndComments(code);
  for (const si of syntaxIssues) issues.push(si);

  // Extract imports & local defs/params
  const importedNames = new Set();
  const importedModules = new Set();
  for (const line of stripped.split(/\r?\n/)) {
    const mImp = line.match(/^\s*import\s+(.+)$/);
    if (mImp) {
      for (const part of mImp[1].split(',')) {
        const p = part.trim();
        const mAs = p.match(/^([A-Za-z_][A-Za-z0-9_.]*)\s+as\s+([A-Za-z_][A-Za-z0-9_]*)$/);
        if (mAs) {
          importedModules.add(mAs[1]);
          importedModules.add(mAs[1].split('.')[0]);
          importedNames.add(mAs[2]);
        } else if (/^[A-Za-z_][A-Za-z0-9_.]*$/.test(p)) {
          importedModules.add(p);
          importedModules.add(p.split('.')[0]);
          importedNames.add(p.split('.')[0]);
        }
      }
      continue;
    }
    const mFrom = line.match(/^\s*from\s+([A-Za-z0-9_.]+)\s+import\s+(.+)$/);
    if (mFrom) {
      const mod = mFrom[1].trim();
      importedModules.add(mod);
      importedModules.add(mod.split('.')[0]);
      const rhs = mFrom[2].replace(/[()]/g, '');
      for (const part of rhs.split(',')) {
        const p = part.trim();
        if (!p || p === '*') continue;
        const mAs = p.match(/^([A-Za-z_][A-Za-z0-9_]*)\s+as\s+([A-Za-z_][A-Za-z0-9_]*)$/);
        if (mAs) importedNames.add(mAs[2]);
        else if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(p)) importedNames.add(p);
      }
    }
  }

  // Collect locally defined functions, classes, and assigned/parameter names
  const localNames = new Set();
  for (const m of stripped.matchAll(/^\s*(?:async\s+)?(?:def|class)\s+([A-Za-z_][A-Za-z0-9_]*)/gm)) {
    localNames.add(m[1]);
  }
  for (const m of stripped.matchAll(/^\s*(?:async\s+)?def\s+[A-Za-z_][A-Za-z0-9_]*\s*\(([^)]*)\)/gm)) {
    for (const p of m[1].split(',')) {
      const clean = p.replace(/[*=:\s].*$/, '').trim();
      if (clean) localNames.add(clean);
    }
  }
  for (const m of stripped.matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/gm)) {
    localNames.add(m[1]);
  }

  // Check missing imports for referenced common module prefixes (e.g. np., pd., re., os.)
  const missingImports = new Set();
  for (const m of stripped.matchAll(/(?<![A-Za-z0-9_.])([A-Za-z_][A-Za-z0-9_]*)\s*\./g)) {
    const ident = m[1];
    if (PY_COMMON_MODULES[ident] && !importedNames.has(ident) && !localNames.has(ident)) {
      missingImports.add(`"${ident}" (expected import for ${PY_COMMON_MODULES[ident]})`);
    }
  }
  for (const [sym, mod] of Object.entries(PY_COMMON_SYMBOLS)) {
    const rx = new RegExp(`(?<![A-Za-z0-9_.])${sym}\\s*[(. ]`);
    if (rx.test(stripped) && !importedNames.has(sym) && !localNames.has(sym)) {
      missingImports.add(`"${sym}" (expected: from ${mod} import ${sym})`);
    }
  }
  for (const reqImp of requiredImports) {
    const base = reqImp.split('.')[0];
    if (!importedModules.has(reqImp) && !importedModules.has(base) && !importedNames.has(reqImp)) {
      missingImports.add(`required import "${reqImp}"`);
    }
  }
  for (const mi of missingImports) {
    issues.push(`Missing import: ${mi}.`);
  }

  // Entry point, stub, and return contract check
  let entryPointFound = true;
  let hasReturn = /\b(?:return|yield)\b/.test(stripped);
  if (entryPoint) {
    const escaped = entryPoint.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const defRx = new RegExp(`^([ \\t]*)(?:async\\s+)?def\\s+${escaped}\\s*\\(`, 'm');
    const dm = defRx.exec(stripped);
    entryPointFound = Boolean(dm);
    if (!entryPointFound) {
      issues.push(`Missing required entry point function: def ${entryPoint}(...).`);
    } else {
      const baseIndent = dm[1].length;
      const after = stripped.slice(dm.index).split(/\r?\n/);
      const bodyLines = [];
      for (let li = 1; li < after.length; li++) {
        const ln = after[li];
        if (!ln.trim()) continue;
        const ind = ln.match(/^[ \t]*/)[0].length;
        if (ind <= baseIndent) break;
        bodyLines.push(ln.trim());
      }
      const joinedBody = bodyLines.join('\n');
      if (bodyLines.length === 0 || /^(?:pass|\.\.\.|raise\s+NotImplementedError\b.*)$/.test(joinedBody.trim())) {
        issues.push(`Entry point "${entryPoint}" has an empty or stub body.`);
      }
      hasReturn = /\b(?:return|yield)\b/.test(joinedBody);
      if (mustReturn && !hasReturn) {
        issues.push(`Entry point "${entryPoint}" has no return/yield statement.`);
      }
    }
  }

  if (/\braise\s+NotImplementedError\b/.test(stripped)) {
    issues.push('Code contains "raise NotImplementedError" placeholder.');
  }

  return {
    ok: issues.length === 0,
    issue_count: issues.length,
    issues: issues.slice(0, 12),
    entry_point_found: entryPointFound,
    has_return: hasReturn,
    imports_found: Array.from(importedModules).slice(0, 20)
  };
}

async function toolPennyVerifyLean(args = {}) {
  const leanCode = String(args.lean_code || '');
  const attachFeedback = (res) => {
    if (res && res.ok === false) {
      const fb = Engine.buildFormalProofFeedback(res, { source_text: leanCode, stage: 'lean4' });
      res.feedback = fb;
      if (args.room_id) {
        const { state } = readConsoleStateSafe();
        const targetRoom = state.rooms && state.rooms[String(args.room_id)];
        if (targetRoom) {
          persistMcpFormalFeedback(state, String(args.room_id), res, leanCode, 'lean4');
          writeConsoleStateSafe(state, 'lean_verify_failed');
        }
      }
    }
    return res;
  };
  const res = await leanRunner.runRealLean4Verify(leanCode, {
    remoteVerifierUrl: args.verifier_url || process.env.LEAN_VERIFIER_URL || ''
  });
  return attachFeedback(Object.assign({}, res));
}

function toolPennyTestTurn(args = {}) {
  const userMessage = String(args.user_message || '').trim();
  if (!userMessage) {
    return { ok: false, code: 'ERR_INVALID_ARGS', error: 'user_message is required.' };
  }
  const { state } = readConsoleStateSafe();
  const dryState = Engine.ensureConsoleState(JSON.parse(JSON.stringify(state)));
  const viewportSeqs = Array.isArray(args.viewport_seqs) ? args.viewport_seqs.map(Number).filter(Number.isFinite) : [];
  const llmMeta = (args.simulated_llm_meta && typeof args.simulated_llm_meta === 'object') ? args.simulated_llm_meta : {};

  const assembled = Engine.assembleZonePromptPayload(dryState, {
    userMessage,
    viewportMessageSeqs: viewportSeqs,
    pinnedSeqs: dryState.pinned_seqs,
    activeRoomId: dryState.active_room_id
  });
  const u = Engine.appendMessage(dryState, {
    role: 'user',
    text: userMessage,
    room_id: dryState.active_room_id,
    viewport_snapshot: viewportSeqs
  });
  const a = Engine.appendMessage(dryState, {
    role: 'assistant',
    text: String(llmMeta.reply || '[Dry-Run Simulated Reply]'),
    room_id: dryState.active_room_id,
    context_receipt: assembled.receipt
  });
  const gateTrace = Engine.runBackgroundGatekeeper(dryState, u, a, llmMeta);

  return {
    ok: true,
    dry_run: true,
    receipt: assembled.receipt,
    gradient_summary: assembled.gradient ? assembled.gradient.rooms : {},
    gatekeeper_trace: gateTrace,
    prompt_preview: assembled.prompt.slice(0, 3000),
    resulting_stats: Engine.getGrowthStats(dryState)
  };
}

// ==================== BIDIRECTIONAL CONTROLLER & FRACTAL ROOM BUILDER TOOLS ====================

function toolPennyEnterRoom(args = {}) {
  const roomId = String(args.room_id || '').trim();
  if (!roomId) return { ok: false, code: 'ERR_INVALID_ARGS', error: 'room_id is required.' };
  const { state } = readConsoleStateSafe();
  const res = Engine.enter_room(state, roomId, { clear_context: args.clear_context !== false });
  if (res && res.ok) writeConsoleStateSafe(state, 'enter_room');
  return res;
}

function toolPennyClearContext(args = {}) {
  const { state } = readConsoleStateSafe();
  const res = Engine.clear_context_window(state, { keep_pinned: Boolean(args.keep_pinned) });
  if (res && res.ok) writeConsoleStateSafe(state, 'clear_context');
  return res;
}

function toolPennyPeekSubrooms(args = {}) {
  const { state } = readConsoleStateSafe();
  return Engine.peek_subrooms(state, args.room_id ? String(args.room_id) : undefined);
}

function toolPennyPullViaWeb(args = {}) {
  const edgeId = String(args.edge_id || '').trim();
  if (!edgeId) return { ok: false, code: 'ERR_INVALID_ARGS', error: 'edge_id is required.' };
  const { state } = readConsoleStateSafe();
  return Engine.pull_via_web(state, edgeId, String(args.query_constraint || ''));
}

function toolPennyCreateRoom(args = {}) {
  const { state } = readConsoleStateSafe();
  if (args.stage_only === true) {
    const staged = Engine.stage_builder_proposal(state, {
      kind: 'create_room',
      room_id: args.parent_room_id || state.active_room_id,
      title: `Create Fractal Room: ${String(args.title || '').trim()}`,
      reason: String(args.reason || '').trim(),
      payload: args
    });
    if (staged && staged.ok) writeConsoleStateSafe(state);
    return staged;
  }
  const res = Engine.create_fractal_room(state, Object.assign({}, args, {
    origin_tool_name: args.origin_tool_name || 'penny_create_room'
  }));
  if (res && res.ok) writeConsoleStateSafe(state);
  return res;
}

function toolPennyAddRule(args = {}) {
  const { state } = readConsoleStateSafe();
  const roomId = String(args.room_id || state.active_room_id || 'room-general');
  if (args.stage_only === true) {
    const staged = Engine.stage_builder_proposal(state, {
      kind: 'add_rule',
      room_id: roomId,
      title: `Add Rule to ${roomId}: ${String(args.directive || '').slice(0, 60)}`,
      reason: String(args.reason || '').trim(),
      payload: Object.assign({}, args, { room_id: roomId })
    });
    if (staged && staged.ok) writeConsoleStateSafe(state);
    return staged;
  }
  const res = Engine.add_reason_backed_rule(state, roomId, args);
  if (res && res.ok) writeConsoleStateSafe(state);
  return res;
}

function toolPennySplitRoom(args = {}) {
  const { state } = readConsoleStateSafe();
  const roomId = String(args.room_id || state.active_room_id || 'room-general');
  const res = Engine.split_room(state, roomId, args.schema_partition || null, {
    recursive: Boolean(args.recursive),
    max_depth: args.max_depth
  });
  if (res && res.ok) writeConsoleStateSafe(state);
  return res;
}

function toolPennyAuditReasons(args = {}) {
  const { state } = readConsoleStateSafe();
  const autoRetire = Boolean(args.auto_retire_superseded);
  const projectId = args && args.project_id ? String(args.project_id) : state.active_project_id;
  const audit = Engine.audit_reason_provenance(state, {
    autoRetireSuperseded: autoRetire,
    project_id: projectId
  });
  if (autoRetire && ((audit.orphaned_rules && audit.orphaned_rules.length) || (audit.superseded_rules && audit.superseded_rules.length))) {
    writeConsoleStateSafe(state, 'audit_reasons');
  }
  return Object.assign({}, audit, {
    formatted: Engine.formatReasonAuditView(audit)
  });
}

function toolPennyResolveProposal(args = {}) {
  const proposalId = String(args.proposal_id || '').trim();
  if (!proposalId) return { ok: false, code: 'ERR_INVALID_ARGS', error: 'proposal_id is required.' };
  const rawDecision = String(args.decision || '').trim().toLowerCase();
  if (!['approve', 'approved', 'decline', 'declined'].includes(rawDecision)) {
    return { ok: false, code: 'ERR_INVALID_ARGS', error: 'decision must be "approve" or "decline".' };
  }
  const normalizedDecision = (rawDecision === 'approve' || rawDecision === 'approved') ? 'approved' : 'declined';
  const { state } = readConsoleStateSafe();
  const res = Engine.resolveProposal(state, proposalId, normalizedDecision);
  if (res && res.ok) writeConsoleStateSafe(state);
  return res;
}

async function toolPennyVerifyAndCollapse(args = {}) {
  const { state } = readConsoleStateSafe();
  const roomId = String(args.room_id || state.active_room_id || 'room-general');
  const leanCode = String(args.lean_code || '').trim();
  const targetProjectId = (state.rooms && state.rooms[roomId] && state.rooms[roomId].project_id) || 'all';
  const audit = Engine.audit_reason_provenance(state, { project_id: targetProjectId });
  const roomHasOrphan = (audit.orphaned_rooms || []).some(o => o.room_id === roomId)
    || (audit.orphaned_rules || []).some(o => o.room_id === roomId)
    || (audit.superseded_rules || []).some(o => o.room_id === roomId);
  if (roomHasOrphan) {
    return {
      ok: false,
      code: Engine.ERROR_CODES.ERR_ORPHAN_PROVENANCE,
      error: `Room "${roomId}" has orphaned or superseded reason provenance. Fix via penny_audit_reasons first.`,
      audit
    };
  }
  const leanVerification = leanCode
    ? await toolPennyVerifyLean({ lean_code: leanCode, verifier_url: args.verifier_url })
    : null;
  const res = Engine.verify_and_collapse(state, roomId, {
    lean_code: leanCode,
    lean_verification: leanVerification,
    summary: args.human_summary ? String(args.human_summary) : undefined
  });
  if (res && res.ok) {
    if (state.rooms && state.rooms[roomId]) {
      state.rooms[roomId].last_lean_attempt = { ok: true, stage: 'verify_and_collapse', code: 'OK', ts: new Date().toISOString() };
    }
    writeConsoleStateSafe(state);
  } else if (res && res.ok === false) {
    res.feedback = persistMcpFormalFeedback(state, roomId, res, leanCode, 'verify_and_collapse');
    writeConsoleStateSafe(state, 'verify_and_collapse_failed');
  }
  return res;
}

function toolPennyInspectLean(args = {}) {
  const { state } = readConsoleStateSafe();
  return Engine.inspect_room_lean(state, args.room_id || state.active_room_id);
}

async function toolPennyMutateSpecAndLean(args = {}) {
  const { state } = readConsoleStateSafe();
  const roomId = String(args.room_id || state.active_room_id || 'room-general');
  const targetRoom = state.rooms && state.rooms[roomId];
  if (!targetRoom) {
    return { ok: false, code: Engine.ERROR_CODES.ERR_ROOM_NOT_FOUND, error: `Room "${roomId}" not found.` };
  }
  const steInput = args.ste_spec !== undefined
    ? args.ste_spec
    : (args.yaml_patch && args.yaml_patch.ste_spec !== undefined ? args.yaml_patch.ste_spec : undefined);
  let compiledSte = null;
  if (steInput !== undefined && String(steInput || '').trim() && args.lean_code === undefined) {
    compiledSte = Engine.compileSteToLean(String(steInput), { room_id: roomId });
    if (!compiledSte.ok) {
      const fb = persistMcpFormalFeedback(state, roomId, compiledSte, String(steInput), 'ste_tier0');
      writeConsoleStateSafe(state, 'mutate_spec_ste_failed');
      return Object.assign({ stage: 'ste_tier0', feedback: fb }, compiledSte);
    }
  }
  const hasExplicitLean = args.lean_code !== undefined || Boolean(compiledSte && compiledSte.ok);
  const existingLean = String((targetRoom.lean_verification && targetRoom.lean_verification.lean_code) || '');
  const effectiveLean = args.lean_code !== undefined
    ? String(args.lean_code || '')
    : (compiledSte ? compiledSte.lean_code : existingLean);
  let leanVerification = null;
  if (hasExplicitLean || (effectiveLean.trim() && args.yaml_patch)) {
    leanVerification = await toolPennyVerifyLean({ lean_code: effectiveLean, verifier_url: args.verifier_url });
  }
  const res = Engine.mutate_room_spec_and_lean(state, roomId, {
    yaml_patch: args.yaml_patch || null,
    ste_spec: steInput,
    emit_verified_js: Boolean(args.emit_verified_js),
    fn_name: args.fn_name,
    lean_code: args.lean_code !== undefined ? args.lean_code : (compiledSte ? compiledSte.lean_code : undefined),
    lean_verification: leanVerification,
    caller_role: args.caller_role || 'system',
    modified_by: args.modified_by || args.caller_role || 'system',
    auto_collapse: Boolean(args.auto_collapse),
    runSandboxFn: ServerMod.runZeroEgressSandbox
  });
  if (res && res.ok) {
    if (state.rooms[roomId]) {
      state.rooms[roomId].last_lean_attempt = { ok: true, stage: 'mutate_spec_lean', code: 'OK', ts: new Date().toISOString() };
    }
    writeConsoleStateSafe(state, 'mutate_spec_and_lean');
  } else if (res && res.ok === false) {
    res.feedback = persistMcpFormalFeedback(state, roomId, res, effectiveLean || String(steInput || ''), 'mutate_spec_lean');
    writeConsoleStateSafe(state, 'mutate_spec_failed');
  }
  return res;
}

async function toolPennyCompileSte(args = {}) {
  const { state } = readConsoleStateSafe();
  const roomId = String(args.room_id || state.active_room_id || 'room-general');
  const targetRoom = state.rooms && state.rooms[roomId];
  if (!targetRoom) {
    return { ok: false, code: Engine.ERROR_CODES.ERR_ROOM_NOT_FOUND, error: `Room "${roomId}" not found.` };
  }
  const steText = args.ste_spec !== undefined ? String(args.ste_spec || '') : String(targetRoom.ste_spec || '');
  const compiled = Engine.compileSteToLean(steText, { room_id: roomId });
  if (!compiled.ok) {
    const fb = args.save_to_room !== false
      ? persistMcpFormalFeedback(state, roomId, compiled, steText, 'ste_tier0')
      : Engine.buildFormalProofFeedback(compiled, { source_text: steText, stage: 'ste_tier0' });
    if (args.save_to_room !== false) writeConsoleStateSafe(state, 'compile_ste_failed');
    if (args.verbose === true) {
      return { ok: false, stage: 'ste_tier0', code: compiled.code, error: compiled.error, feedback: fb, compiled };
    }
    return { ok: false, stage: 'ste_tier0', code: compiled.code, error: compiled.error, feedback: fb };
  }
  const verification = await toolPennyVerifyLean({
    lean_code: compiled.lean_code,
    verifier_url: args.verifier_url
  });
  let emittedJs = null;
  if (verification.ok && args.emit_verified_js === true) {
    emittedJs = Engine.compileSteToJs(compiled.ast, { room_id: roomId, fn_name: args.fn_name });
  }
  const ts = new Date().toISOString();
  const candidateRoom = Object.assign({}, targetRoom, {
    ste_spec: compiled.canonical_ste,
    lean_verification: verification.ok ? {
      status: 'VERIFIED',
      backend: 'lean4',
      engine: String(verification.engine || 'local_lean4'),
      lean_version: String(verification.lean_version || ''),
      exit_code: 0,
      verified_at: ts,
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
      updated_at: ts
    } : targetRoom.output_artifact
  });
  const formalCertificate = Engine.certifyRoomFormalAccuracy(candidateRoom, {
    code: args.verify_output_code !== undefined ? String(args.verify_output_code || '') : undefined,
    fn_name: args.fn_name,
    runSandboxFn: ServerMod.runZeroEgressSandbox
  });
  let feedback = null;
  if (!verification.ok) {
    feedback = verification.feedback || Engine.buildFormalProofFeedback(verification, { source_text: compiled.lean_code, stage: 'lean4' });
  } else if (formalCertificate.impl_status === 'FAILED') {
    feedback = Engine.buildFormalProofFeedback(formalCertificate, { source_text: String(args.verify_output_code || (candidateRoom.output_artifact && candidateRoom.output_artifact.code) || ''), stage: 'impl_conformance' });
  }
  const shouldSave = args.save_to_room !== false && verification.ok && formalCertificate.impl_status !== 'FAILED';
  if (shouldSave) {
    targetRoom.ste_spec = compiled.canonical_ste;
    targetRoom.lean_verification = candidateRoom.lean_verification;
    targetRoom.last_lean_attempt = { ok: true, stage: 'ste_lean4', code: 'OK', ts };
    if (emittedJs && emittedJs.ok) targetRoom.output_artifact = candidateRoom.output_artifact;
    if (args.auto_collapse === true) targetRoom.state = 'VERIFIED_COLLAPSED';
    targetRoom.formal_certificate = formalCertificate;
    targetRoom.updated_at = ts;
    targetRoom.yaml_spec = Engine.renderRoomYamlSpec(targetRoom);
    Engine.appendTraceEntry(state, {
      kind: 'penny_compile_ste',
      ok: true,
      code: 'OK',
      active_room_id: roomId,
      summary: `Compiled Formal STE -> Lean 4 for "${targetRoom.title}" (certified=${formalCertificate.accuracy_100_certified})`
    });
    writeConsoleStateSafe(state, 'compile_ste');
  } else if (args.save_to_room !== false && feedback) {
    persistMcpFormalFeedback(state, roomId, { code: feedback.code, error: feedback.plain_english, diagnostics: feedback.diagnostics }, steText, feedback.stage);
    writeConsoleStateSafe(state, 'compile_ste_failed');
  }
  const okResult = Boolean(verification.ok && formalCertificate.impl_status !== 'FAILED');
  const codeResult = !verification.ok ? (verification.code || 'ERR_LEAN_COMPILE_FAIL') : formalCertificate.code;
  const humanInfo = Engine.explainSteInPlainEnglish(compiled.canonical_ste);
  if (args.verbose === true) {
    return {
      ok: okResult,
      code: codeResult,
      room_id: roomId,
      saved: shouldSave,
      compiled,
      verification,
      emitted_js: emittedJs,
      formal_certificate: formalCertificate,
      human_translation: humanInfo,
      feedback
    };
  }
  return {
    ok: okResult,
    code: codeResult,
    room_id: roomId,
    saved: shouldSave,
    spec_hash: compiled.spec_hash,
    lean_verified: Boolean(verification.ok),
    lean_engine: String(verification.engine || ''),
    accuracy_100_certified: Boolean(formalCertificate && formalCertificate.accuracy_100_certified),
    impl_status: formalCertificate ? formalCertificate.impl_status : null,
    human_summary: String((humanInfo && humanInfo.summary_text) || '').slice(0, 600),
    feedback: feedback || null
  };
}

async function toolPennyCertifyProject(args = {}) {
  const { state } = readConsoleStateSafe();
  const projectId = args && args.project_id !== undefined ? args.project_id : state.active_project_id;
  const cross = Engine.checkCrossRoomSteConsistency(state, projectId);
  const bundle = Engine.compileProjectSteBundleToLean(state, projectId);
  let batchLean = null;
  if (args.verify_lean !== false && bundle.ok && bundle.compiled_rooms.length > 0) {
    batchLean = await toolPennyVerifyLean({
      lean_code: bundle.lean_code,
      verifier_url: args.verifier_url
    });
  }
  const roomCertificates = [];
  for (const cr of bundle.compiled_rooms) {
    const room = state.rooms && state.rooms[cr.room_id];
    if (!room) continue;
    const lvForCert = (batchLean && batchLean.ok) ? {
      status: 'VERIFIED',
      backend: 'lean4',
      engine: String(batchLean.engine || 'local_lean4'),
      lean_version: String(batchLean.lean_version || ''),
      exit_code: 0,
      spec_hash: cr.spec_hash
    } : room.lean_verification;
    roomCertificates.push(Engine.certifyRoomFormalAccuracy(room, {
      lean_verification: lvForCert,
      runSandboxFn: ServerMod.runZeroEgressSandbox
    }));
  }
  const allCertified = Boolean(
    cross.ok &&
    bundle.ok &&
    roomCertificates.length > 0 &&
    (!batchLean || batchLean.ok) &&
    roomCertificates.every(rc => rc.accuracy_100_certified)
  );
  return {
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
}

function toolPennyListProjects() {
  const { state } = readConsoleStateSafe();
  return Engine.list_projects(state);
}

function toolPennyCreateProject(args = {}) {
  const { state } = readConsoleStateSafe();
  const res = Engine.create_project(state, args);
  if (res && res.ok) writeConsoleStateSafe(state, 'create_project');
  return res;
}

function toolPennySwitchProject(args = {}) {
  const { state } = readConsoleStateSafe();
  const res = Engine.switch_project(state, args.project_id);
  if (res && res.ok) writeConsoleStateSafe(state, 'switch_project');
  return res;
}

function toolPennyAddEdge(args = {}) {
  const { state } = readConsoleStateSafe();
  const res = Engine.add_web_edge(state, args);
  if (res && res.ok) writeConsoleStateSafe(state, 'add_edge');
  return res;
}

function toolPennyUpdateRoom(args = {}) {
  const { state } = readConsoleStateSafe();
  const roomId = String(args.room_id || state.active_room_id || 'room-general');
  const res = Engine.update_room_notes(state, roomId, Object.assign({}, args, {
    origin_tool_name: args.origin_tool_name || 'penny_update_room'
  }));
  if (res && res.ok) writeConsoleStateSafe(state, 'update_room');
  return res;
}

function toolPennyMarkStale(args = {}) {
  const { state } = readConsoleStateSafe();
  const roomId = String(args.room_id || '').trim();
  if (!roomId) return { ok: false, code: 'ERR_INVALID_ARGS', error: 'room_id is required.' };
  // Deterministic static-aggregation guard: prevent false STALE markers on counting/static queries
  if (args.force !== true && (args.query_mode !== undefined || args.question_text !== undefined)) {
    const qCls = Engine.classifyMemoryQueryMode(args.question_text || '', { query_mode: args.query_mode });
    if (!qCls.allow_stale_overlay) {
      return {
        ok: false,
        gated_out: true,
        code: Engine.ERROR_CODES.ERR_STALE_STATIC_AGGREGATION_GUARD,
        error: 'Blocked STALE overlay on static multi-session aggregation query; STALE/SUPERSEDES applies to knowledge-update state changes only.',
        cues: qCls.cues
      };
    }
  }
  const res = Engine.mark_room_stale(state, roomId, Object.assign({}, args, {
    modified_by: args.modified_by || 'penny_ai'
  }));
  if (res && res.ok) writeConsoleStateSafe(state, 'mark_stale');
  return res;
}

function toolPennyGetDiagnostics(args = {}) {
  const { state } = readConsoleStateSafe();
  if (args.room_id) {
    const diag = Engine.computeRoomDiagnostics(state, String(args.room_id));
    if (!diag) return { ok: false, code: Engine.ERROR_CODES.ERR_ROOM_NOT_FOUND, error: `Room "${args.room_id}" not found.` };
    return { ok: true, room: diag };
  }
  const res = Engine.filterAndArrangeFocus(state, args);
  return Object.assign({}, res, { formatted: Engine.formatDiagnosticsView(state, args) });
}

async function toolPennyUpdateNodeColumns(args = {}) {
  if (args.lean_code !== undefined || args.lean_verification !== undefined) {
    return {
      ok: false,
      code: Engine.ERROR_CODES.ERR_LOCKED_LEAN_COLUMN,
      error: 'Locked Lean Column: Chat AI cannot edit Lean directly; update core_goal, node_goal, intention, belief, or ste_spec instead.'
    };
  }
  const { state } = readConsoleStateSafe();
  const roomId = String(args.room_id || state.active_room_id || 'room-general');
  const actor = String(args.modified_by || 'penny_ai').trim() || 'penny_ai';
  const results = {};

  if (args.core_goal !== undefined) {
    const pid = String(args.project_id || state.active_project_id || '').trim();
    const cgRes = Engine.update_core_goal(state, pid, args.core_goal, { modified_by: actor });
    if (!cgRes.ok) return cgRes;
    results.core_goal = cgRes;
  }
  if (args.node_goal !== undefined) {
    const ngRes = Engine.update_node_goal(state, roomId, args.node_goal, { modified_by: actor });
    if (!ngRes.ok) return ngRes;
    results.node_goal = ngRes;
  }
  if (args.intention !== undefined || args.belief !== undefined || args.founding_contradiction !== undefined) {
    const intRes = Engine.update_intention_column(state, roomId, args.intention, {
      belief: args.belief,
      founding_contradiction: args.founding_contradiction,
      modified_by: actor
    });
    if (!intRes.ok) return intRes;
    results.intention = intRes;
  }
  if (args.ste_spec !== undefined) {
    const steRes = Engine.update_ste_column(state, roomId, args.ste_spec, { modified_by: actor });
    if (!steRes.ok) return steRes;
    if (args.verify_lean === true && steRes.lean_code) {
      const lv = await toolPennyVerifyLean({ lean_code: steRes.lean_code, verifier_url: args.verifier_url });
      if (lv && lv.ok && lv.backend === 'lean4' && Number(lv.exit_code) === 0) {
        state.rooms[roomId].lean_verification = {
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
    results.ste = steRes;
  }

  writeConsoleStateSafe(state, 'update_node_columns');
  return {
    ok: true,
    room_id: roomId,
    updates: results,
    diagnostics: Engine.computeRoomDiagnostics(state, roomId)
  };
}

function toolPennyRecordAbduction(args = {}) {
  const { state } = readConsoleStateSafe();
  const roomId = String(args.room_id || state.active_room_id || 'room-general');
  const action = String(args.action || 'add').trim().toLowerCase();
  const actor = String(args.modified_by || 'penny_ai').trim() || 'penny_ai';
  let res;
  if (action === 'supersede') {
    res = Engine.supersede_hypothesis(state, roomId, args.hypothesis_id, {
      new_hypothesis: args.new_hypothesis || args.hypothesis,
      weight: args.weight,
      reason: args.reason,
      modified_by: actor
    });
  } else if (action === 'confirm') {
    const room = state.rooms && state.rooms[roomId];
    if (!room) return { ok: false, code: Engine.ERROR_CODES.ERR_ROOM_NOT_FOUND, error: `Room "${roomId}" not found.` };
    const hyp = (room.abductive_hypotheses || []).find(h => h && h.id === String(args.hypothesis_id || '').trim());
    if (!hyp) return { ok: false, code: Engine.ERROR_CODES.ERR_INVALID_ACTION, error: `Hypothesis "${args.hypothesis_id}" not found.` };
    const ts = new Date().toISOString();
    hyp.status = 'CONFIRMED';
    hyp.weight = 1;
    hyp.modified_at = ts;
    hyp.modified_by = actor;
    if (args.reason) hyp.reason = String(args.reason).trim();
    Engine.appendRoomAudit(room, {
      modified_by: actor,
      action: 'confirm_abduction',
      field: 'abductive_hypotheses',
      summary: `Confirmed hypothesis ${hyp.id}`,
      ts
    });
    room.updated_at = ts;
    res = { ok: true, room_id: roomId, hypothesis: hyp, hypotheses: room.abductive_hypotheses };
  } else {
    res = Engine.record_abductive_hypothesis(state, roomId, {
      id: args.id,
      hypothesis: args.hypothesis,
      weight: args.weight,
      reason: args.reason,
      modified_by: actor
    });
  }
  if (res && res.ok) writeConsoleStateSafe(state, 'record_abduction');
  return res;
}

function toolPennyGetUrgency(args = {}) {
  const { state } = readConsoleStateSafe();
  const projectId = args && args.project_id ? String(args.project_id) : state.active_project_id;
  const pull = Engine.computeCompletionPull(state, { project_id: projectId });
  const cleanBrief = pull.top_blocker
    ? Engine.formatCleanSlateBrief(state, pull.top_blocker.room_id, { urgencyItem: pull.top_blocker })
    : '';
  return {
    ok: true,
    project_id: pull.project_id,
    total_topics: pull.total_topics,
    verified_count: pull.verified_count,
    blocker_count: pull.blocker_count,
    foundation_blocker_count: pull.foundation_blocker_count,
    deduped_clash_count: pull.deduped_clash_count,
    completion_pct: pull.completion_pct,
    top_blocker: pull.top_blocker,
    clean_slate_brief: cleanBrief,
    ranked: pull.ranked,
    formatted: Engine.formatUrgencyView(Object.assign({}, state, { active_project_id: projectId }))
  };
}

function toolPennyCheckCompleteness(args = {}) {
  const { state } = readConsoleStateSafe();
  const projectId = args && args.project_id ? String(args.project_id) : state.active_project_id;
  const rep = Engine.analyzeOperationalCompleteness(state, { project_id: projectId });
  return Object.assign({}, rep, {
    formatted: Engine.formatCompletenessView(state, { project_id: projectId })
  });
}

function toolPennyResolveContradiction(args = {}) {
  const { state } = readConsoleStateSafe();
  const res = Engine.resolve_contradiction(state, args);
  if (res && res.ok) writeConsoleStateSafe(state, 'resolve_contradiction');
  return res;
}

function writeBuildFilesSafely(files, projectSlug = 'latest') {
  const safeSlug = String(projectSlug || 'latest').replace(/[^a-zA-Z0-9_-]/g, '') || 'latest';
  const outDir = path.resolve(PROJECT_DIR, 'builds', safeSlug);
  fs.mkdirSync(outDir, { recursive: true });
  const writtenPaths = [];
  for (const f of (Array.isArray(files) ? files : [])) {
    const rawRel = String((f && f.filename) || 'penny_build.js').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!rawRel || rawRel.includes('..') || /^[A-Za-z]:/.test(rawRel) || path.isAbsolute(rawRel)) {
      throw new Error(`Unsafe build filename rejected: "${rawRel}"`);
    }
    const fullOut = path.resolve(outDir, rawRel);
    if (!fullOut.startsWith(outDir + path.sep)) {
      throw new Error(`Build output path escaped target directory: "${rawRel}"`);
    }
    fs.mkdirSync(path.dirname(fullOut), { recursive: true });
    fs.writeFileSync(fullOut, String((f && (f.content !== undefined ? f.content : f.code)) || ''), 'utf8');
    writtenPaths.push(fullOut);
  }
  return writtenPaths;
}

function toolPennyDesignCode(args = {}) {
  const { state } = readConsoleStateSafe();
  const projectId = args && args.project_id !== undefined ? args.project_id : state.active_project_id;
  const language = args && args.language ? String(args.language).toLowerCase() : 'javascript';
  const forceScaffold = Boolean(args && args.force_scaffold);

  let out;
  if (args && args.room_id) {
    const roomId = String(args.room_id);
    const syn = Engine.synthesizeRoomCodeDesign(state, roomId, {
      project_id: projectId,
      language,
      forceScaffold
    });
    if (!syn || !syn.ok) return syn;
    const d = syn.room_design;
    const room = state.rooms && state.rooms[d.room_id];
    let conf = { ok: true, code: 'OK', skipped: d.language !== 'javascript', assertions_run: 0, error: '' };
    if (d.language === 'javascript') {
      if (d.code_source === 'attached_artifact') {
        conf = Engine.verifyOutputConformance(d.code, (room && room.logic_contract) || {}, ServerMod.runZeroEgressSandbox);
      } else {
        const sideScan = Engine.scanSideEffectsAndDrift(d.code, (room && room.logic_contract) || {});
        const catchScan = Engine.scanSilentCatches(d.code);
        if (!sideScan.ok) conf = { ok: false, code: sideScan.code, error: sideScan.error, assertions_run: 0 };
        else if (!catchScan.ok) conf = { ok: false, code: catchScan.code, error: catchScan.error, assertions_run: 0 };
      }
    }
    const commentPrefix = d.language === 'python' ? '#' : '//';
    const fileEntry = {
      filename: d.filename,
      language: d.language,
      room_ids: [d.room_id],
      code_source: d.code_source,
      fn_names: [d.fn_name],
      dependencies: d.dependencies,
      active_rules: d.active_rules,
      lean_verified: d.lean_verified,
      code: d.code + '\n',
      test_assertions: d.io_assertions,
      conformance: conf.ok ? { ok: true, code: 'OK', errors: [] } : { ok: false, code: conf.code, errors: [conf.error || conf.code] }
    };
    out = {
      ok: true,
      code: 'OK',
      project_id: projectId || 'all',
      language: d.language,
      stats: {
        room_count: 1,
        file_count: 1,
        attached_artifact_rooms: d.code_source === 'attached_artifact' ? 1 : 0,
        scaffold_rooms: d.code_source === 'deterministic_scaffold' ? 1 : 0,
        lean_verified_rooms: d.lean_verified ? 1 : 0,
        total_rules: d.active_rules.length,
        total_io_assertions: d.io_assertions.length,
        gap_count: d.gaps.length
      },
      build_order: [d.room_id],
      files: [fileEntry],
      bundle_code: `${commentPrefix} FILE: ${d.filename}\n${d.code}\n`,
      unresolved_gaps: d.gaps,
      ai_handoff_summary: `Room "${d.title}" (${d.language}): ${d.code_source}, ${d.active_rules.length} rule(s), ${d.io_assertions.length} I/O assertion(s).`,
      room_design: d
    };
  } else {
    out = Engine.designProjectCode(state, {
      project_id: projectId,
      language,
      allowContested: Boolean(args && args.allow_contested),
      forceScaffold,
      runSandboxFn: ServerMod.runZeroEgressSandbox
    });
  }

  if (out && out.ok && args && args.write_to_disk === true) {
    try {
      const slug = args.project_slug || out.project_id || 'latest';
      out.written_paths = writeBuildFilesSafely(out.files, slug);
    } catch (err) {
      return { ok: false, code: 'ERR_WRITE_BUILD_FAILED', error: err.message };
    }
  }
  return out;
}

function toolPennySetRoomOutput(args = {}) {
  const { state } = readConsoleStateSafe();
  const targetRoomId = String(args.room_id || state.active_room_id || 'room-general');
  const room = state.rooms && state.rooms[targetRoomId];
  if (!room) {
    return { ok: false, code: Engine.ERROR_CODES.ERR_ROOM_NOT_FOUND, error: `Room "${targetRoomId}" not found.` };
  }
  if (room.state === 'STALE') {
    return { ok: false, code: Engine.ERROR_CODES.ERR_INV3_STALE_ROOM, error: `INV_3: Room "${targetRoomId}" is STALE and suppressed.` };
  }
  const code = String(args.code || '');
  if (!code.trim()) {
    return { ok: false, code: Engine.ERROR_CODES.ERR_INVALID_ACTION, error: 'Artifact code is required.' };
  }
  const language = String(args.language || 'javascript').trim().toLowerCase() || 'javascript';
  const shouldVerify = args.verify_conformance !== false;
  let conf = null;
  if (shouldVerify && language === 'javascript') {
    conf = Engine.verifyOutputConformance(code, room.logic_contract || {}, ServerMod.runZeroEgressSandbox);
    if (!conf.ok) {
      return {
        ok: false,
        code: conf.code,
        error: conf.error,
        conformance: conf
      };
    }
  }
  const res = Engine.set_room_output(state, targetRoomId, {
    filename: args.filename,
    language,
    code,
    anchors: args.anchors,
    section: args.section,
    order: args.order,
    output_kind: args.output_kind,
    exports: args.exports,
    requires: args.requires,
    is_entrypoint: Boolean(args.is_entrypoint)
  });
  if (!res || !res.ok) return res;

  if (conf && conf.ok && state.rooms[targetRoomId] && state.rooms[targetRoomId].output_artifact) {
    state.rooms[targetRoomId].output_artifact.verified_conformance = {
      ok: true,
      code: 'OK',
      assertions_run: conf.assertions_run || 0,
      verified_at: new Date().toISOString()
    };
    res.output_artifact = state.rooms[targetRoomId].output_artifact;
  }
  Engine.appendTraceEntry(state, {
    kind: 'set_room_output',
    ok: true,
    code: 'OK',
    active_room_id: targetRoomId,
    summary: `Attached ${language} output to "${room.title}" (${res.output_artifact.filename})`
  });
  writeConsoleStateSafe(state, 'set_room_output');
  return Object.assign({}, res, { conformance: conf });
}

function toolPennyBuildProject(args = {}) {
  const { state } = readConsoleStateSafe();
  const projectId = args && args.project_id !== undefined ? args.project_id : state.active_project_id;
  const build = Engine.assembleProjectBuild(state, {
    project_id: projectId,
    verifiedOnly: Boolean(args && args.verified_only),
    allowContested: Boolean(args && args.allow_contested),
    runSandboxFn: ServerMod.runZeroEgressSandbox
  });
  if (!build || !build.ok) return build;

  let writtenPaths = [];
  if (args && args.write_to_disk === true) {
    try {
      writtenPaths = writeBuildFilesSafely(build.files, args.project_slug || build.project_id || 'latest');
    } catch (err) {
      return { ok: false, code: 'ERR_WRITE_BUILD_FAILED', error: err.message };
    }
  }
  Engine.appendTraceEntry(state, {
    kind: 'build_project',
    ok: true,
    code: 'OK',
    active_room_id: state.active_room_id,
    summary: `Built project "${build.project_id}" (${build.rooms_built} room(s), ${build.files.length} file(s), ${build.total_assertions} assertion(s))`
  });
  writeConsoleStateSafe(state, 'build_project');
  return Object.assign({}, build, { written_paths: writtenPaths });
}

function toolPennySetOutputBlueprint(args = {}) {
  const { state } = readConsoleStateSafe();
  const projectId = args && args.project_id !== undefined ? args.project_id : state.active_project_id;
  const res = Engine.set_project_output_blueprint(state, projectId, args);
  if (res && res.ok) writeConsoleStateSafe(state, 'set_output_blueprint');
  return res;
}

function toolPennyGenerateProgram(args = {}) {
  const { state } = readConsoleStateSafe();
  const out = Engine.generate_program(state, {
    project_id: args && args.project_id !== undefined ? args.project_id : state.active_project_id,
    room_id: args && args.room_id ? String(args.room_id) : undefined,
    mode: (args && args.mode) || 'step',
    step_index: args && args.step_index !== undefined ? Number(args.step_index) : 0,
    verified_only: Boolean(args && args.verified_only),
    allow_contested: Boolean(args && args.allow_contested),
    auto_emit_ste: !(args && args.auto_emit_ste === false),
    runSandboxFn: ServerMod.runZeroEgressSandbox
  });
  if (!out || !out.ok) return out;
  let writtenPaths = [];
  if (out.mode === 'assemble_all' && args && args.write_to_disk === true) {
    try {
      writtenPaths = writeBuildFilesSafely(out.files, args.project_slug || out.project_id || 'latest');
    } catch (err) {
      return { ok: false, code: 'ERR_WRITE_BUILD_FAILED', error: err.message };
    }
  }
  return Object.assign({}, out, { written_paths: writtenPaths });
}

function toolPennyAuditCodeArchitecture(args = {}) {
  const { state } = readConsoleStateSafe();
  const projectId = args && args.project_id !== undefined ? args.project_id : state.active_project_id;
  return Engine.auditArchitectureToLeafConsistency(state, projectId);
}

async function toolPennyTokenizeRoom(args = {}) {
  const { state } = readConsoleStateSafe();
  const targetRoomId = String((args && args.room_id) || state.active_room_id || '').trim();
  const customTerms = Array.isArray(args && args.custom_terms) ? args.custom_terms : [];
  const presidioUrl = (args && args.presidio_url) || process.env.PENNY_PRESIDIO_URL || '';
  const salt = (args && args.salt)
    ? String(args.salt)
    : P2pTestnet.loadOrCreateLocalGraphBoltSalt(GRAPH_BOLT_SALT_PATH);

  let visResult = null;
  if (args && args.visibility) {
    visResult = Engine.set_room_visibility(state, targetRoomId, args.visibility, args.modified_by || 'mcp_agent');
    if (!visResult.ok) return visResult;
    writeConsoleStateSafe(state, 'set_room_visibility');
  }

  if (args && typeof args.text === 'string' && !args.room_id) {
    let extraEntities = [];
    let presidioMeta = { used: false, fallback: false };
    if (presidioUrl && args.use_presidio !== false) {
      const pRes = await P2pTestnet.detectEntitiesWithOptionalPresidio(args.text, presidioUrl);
      extraEntities = pRes.entities || [];
      presidioMeta = { used: Boolean(pRes.used), fallback: Boolean(pRes.fallback), warning: pRes.warning || null };
    }
    const tokRes = Engine.tokenizeTextGraphBolt(args.text, { salt, custom_terms: customTerms, extra_entities: extraEntities });
    if (!tokRes.ok) return tokRes;
    const unlocked = Engine.detokenizeTextGraphBolt(tokRes.tokenized_text, tokRes.reverse_map);
    return {
      ok: true,
      tokenized: true,
      tokenized_text: tokRes.tokenized_text,
      detections_count: tokRes.detections_count,
      categories: tokRes.categories,
      salt_fingerprint: tokRes.salt_fingerprint,
      roundtrip_exact: unlocked === args.text,
      presidio: presidioMeta
    };
  }

  const room = state.rooms && state.rooms[targetRoomId];
  if (!room) {
    return { ok: false, code: Engine.ERROR_CODES.ERR_ROOM_NOT_FOUND, error: `Room "${targetRoomId}" not found.` };
  }
  let extraEntities = [];
  let presidioMeta = { used: false, fallback: false };
  if (presidioUrl && args && args.use_presidio !== false) {
    const sample = [room.title, room.subject, room.body, room.ste_spec].filter(Boolean).join('\n');
    const pRes = await P2pTestnet.detectEntitiesWithOptionalPresidio(sample, presidioUrl);
    extraEntities = pRes.entities || [];
    presidioMeta = { used: Boolean(pRes.used), fallback: Boolean(pRes.fallback), warning: pRes.warning || null };
  }
  const tokRes = Engine.tokenizeRoomPayloadForNetwork(room, {
    salt,
    custom_terms: customTerms,
    extra_entities: extraEntities,
    force_tokenize: Boolean(args && args.force_tokenize)
  });
  if (!tokRes.ok) return tokRes;
  let roundtripExact = true;
  if (tokRes.tokenized) {
    const unlocked = Engine.detokenizeNetworkResult(tokRes.payload, tokRes.reverse_map);
    roundtripExact = (
      unlocked.body === String(room.body || '') &&
      unlocked.title === String(room.title || '') &&
      unlocked.ste_spec === String(room.ste_spec || '')
    );
  }
  return {
    ok: true,
    room_id: room.id,
    visibility: tokRes.visibility,
    visibility_updated: Boolean(visResult),
    tokenized: tokRes.tokenized,
    detections_count: tokRes.detections_count,
    categories: tokRes.categories,
    salt_fingerprint: tokRes.salt_fingerprint,
    roundtrip_exact: roundtripExact,
    presidio: presidioMeta,
    outbound_payload: tokRes.payload
  };
}

function toolPennyP2pStatus() {
  const tState = P2pTestnet.readTestnetState(P2P_TESTNET_PATH);
  return P2pTestnet.getTestnetStatusSummary(tState);
}

async function toolPennyP2pSubmitJob(args = {}) {
  const action = String((args && args.action) || 'post_job').trim().toLowerCase();
  const tState = P2pTestnet.readTestnetState(P2P_TESTNET_PATH);

  if (action === 'register_peer') {
    const out = P2pTestnet.registerPeer(tState, args);
    if (out.ok) P2pTestnet.writeTestnetState(P2P_TESTNET_PATH, tState);
    return out;
  }

  if (action === 'post_job') {
    let jobOpts = Object.assign({}, args);
    if (args.room_id) {
      const { state } = readConsoleStateSafe();
      const room = state.rooms && state.rooms[String(args.room_id)];
      if (!room) {
        return { ok: false, code: Engine.ERROR_CODES.ERR_ROOM_NOT_FOUND, error: `Room "${args.room_id}" not found.` };
      }
      const salt = P2pTestnet.loadOrCreateLocalGraphBoltSalt(GRAPH_BOLT_SALT_PATH);
      const tokRes = Engine.tokenizeRoomPayloadForNetwork(room, {
        salt,
        custom_terms: Array.isArray(args.custom_terms) ? args.custom_terms : [],
        ste_spec: args.ste_spec !== undefined ? args.ste_spec : room.ste_spec,
        lean_code: args.lean_code !== undefined ? args.lean_code : ((room.lean_verification && room.lean_verification.lean_code) || '')
      });
      if (!tokRes.ok) return tokRes;
      jobOpts = Object.assign({}, jobOpts, {
        visibility: tokRes.visibility,
        tokenized: tokRes.tokenized,
        room_title: tokRes.payload.title,
        subject: tokRes.payload.subject,
        ste_spec: tokRes.payload.ste_spec,
        lean_code: tokRes.payload.lean_code,
        logic_contract: tokRes.payload.logic_contract
      });
    }
    const out = P2pTestnet.postProofJob(tState, jobOpts);
    if (out.ok) P2pTestnet.writeTestnetState(P2P_TESTNET_PATH, tState);
    return out;
  }

  if (action === 'submit_solution') {
    const out = P2pTestnet.submitJobSolution(tState, args);
    if (out.ok) P2pTestnet.writeTestnetState(P2P_TESTNET_PATH, tState);
    return out;
  }

  if (action === 'validate_settle') {
    const out = await P2pTestnet.validateAndSettleJob(tState, args, {
      runRealLean4Verify: leanRunner.runRealLean4Verify
    });
    P2pTestnet.writeTestnetState(P2P_TESTNET_PATH, tState);
    return out;
  }

  if (action === 'create_honeypot') {
    const out = P2pTestnet.createHoneypotChallenge(tState, args);
    if (out.ok) P2pTestnet.writeTestnetState(P2P_TESTNET_PATH, tState);
    return out;
  }

  if (action === 'submit_honeypot') {
    const out = P2pTestnet.submitHoneypotVerdict(tState, args);
    P2pTestnet.writeTestnetState(P2P_TESTNET_PATH, tState);
    return out;
  }

  return { ok: false, code: Engine.ERROR_CODES.ERR_INVALID_ACTION, error: `Unknown P2P action "${action}".` };
}

async function toolPennyP2pPublishPublic(args = {}) {
  const tState = P2pTestnet.readTestnetState(P2P_TESTNET_PATH);
  let pubOpts = Object.assign({}, args);
  if (args && args.room_id) {
    const { state } = readConsoleStateSafe();
    const room = state.rooms && state.rooms[String(args.room_id)];
    if (!room) {
      return { ok: false, code: Engine.ERROR_CODES.ERR_ROOM_NOT_FOUND, error: `Room "${args.room_id}" not found.` };
    }
    pubOpts = Object.assign({}, pubOpts, {
      visibility: room.visibility || 'PRIVATE_TOKENIZED',
      title: pubOpts.title || room.title,
      subject: pubOpts.subject || room.subject,
      ste_spec: pubOpts.ste_spec !== undefined ? pubOpts.ste_spec : (room.ste_spec || ''),
      lean_code: pubOpts.lean_code !== undefined ? pubOpts.lean_code : ((room.lean_verification && room.lean_verification.lean_code) || ''),
      logic_contract: pubOpts.logic_contract || room.logic_contract || {}
    });
  }
  const out = await P2pTestnet.publishVerifiedPublicRoom(tState, pubOpts, {
    runRealLean4Verify: leanRunner.runRealLean4Verify
  });
  if (out.ok) P2pTestnet.writeTestnetState(P2P_TESTNET_PATH, tState);
  return out;
}

function toolPennyP2pQueryGraph(args = {}) {
  const tState = P2pTestnet.readTestnetState(P2P_TESTNET_PATH);
  return P2pTestnet.querySharedGraph(tState, args || {});
}

function toolPennyPullChatHistory(args = {}) {
  const { state } = readConsoleStateSafe();
  return Engine.pull_room_chat_history(state, args || {});
}

function toolPennySearchRooms(args = {}) {
  const { state } = readConsoleStateSafe();
  return Engine.search_rooms(state, args || {});
}

function toolPennyGetRelatedRooms(args = {}) {
  const { state } = readConsoleStateSafe();
  return Engine.compute_room_relatedness(state, args && args.room_id, args || {});
}

function toolPennyInvestigate(args = {}) {
  const { state } = readConsoleStateSafe();
  return Engine.investigate_rooms(state, args || {});
}

const TOOLS = [
  {
    name: 'penny_health',
    description: 'Check Penny frontend/public sync parity, state file health, local server (port 3000), and Lean 4 runner availability.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'penny_get_state',
    description: 'Read exocortex_console.json and return Memory Tree, Current Topic, Open Questions, Projects, and Lean 4 status.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'Optional project ID (or "all") to scope view; defaults to active_project_id.' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'penny_get_trace',
    description: 'Read Flight Recorder entries and ERR_* error codes from exocortex_console.json.',
    inputSchema: {
      type: 'object',
      properties: {
        errors_only: { type: 'boolean', description: 'When true, return only failed/error trace events.' },
        limit: { type: 'number', description: 'Max number of recent trace entries to return (1-100, default 20).' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'penny_verify_lean',
    description: 'Run deterministic Lean 4 precheck plus real Lean 4 compilation (local binary or Cloud Run verifier_url), returning structured AI fix feedback on failure.',
    inputSchema: {
      type: 'object',
      properties: {
        lean_code: { type: 'string', description: 'Lean 4 specification/proof code to verify.' },
        room_id: { type: 'string', description: 'Optional room ID to persist last_lean_attempt failure feedback on.' },
        verifier_url: { type: 'string', description: 'Optional Cloud Run Lean 4 verifier base URL.' }
      },
      required: ['lean_code'],
      additionalProperties: false
    }
  },
  {
    name: 'penny_get_ste_rulebook',
    description: 'Read the shared AI & human Formal STE <-> Lean 4 Language Rulebook (room-method-ste-rulebook). Returns a compact cheat sheet by default; pass verbose=true for full prose and examples.',
    inputSchema: {
      type: 'object',
      properties: {
        verbose: { type: 'boolean', description: 'Return full rulebook with all prose/examples (default false: compact ~1.5KB cheat sheet).' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'penny_check_entailment',
    description: 'Single-shot propositional entailment prover backed by Lean 4. Checks whether premises logically entail conclusion across all truth-table assignments, emits & verifies a zero-sorry Lean 4 theorem (by decide), and returns a compact { entailed, answer, counterexample, lean_verified } verdict.',
    inputSchema: {
      type: 'object',
      properties: {
        premises: { type: 'array', items: { type: 'string' }, description: 'Non-empty array of propositional boolean formulas (supports NOT/!/~/¬, AND/&&/∧, OR/||/∨, IMPLIES/->/→, IFF/<->/↔, true/false, parens).' },
        conclusion: { type: 'string', description: 'Propositional boolean formula to test for entailment.' },
        atoms: { type: 'array', items: { type: 'string' }, description: 'Optional list of atom identifiers (max 12; auto-inferred if omitted).' },
        source_text: { type: 'string', description: 'Optional original problem text scanned for non-monotonic/default-reasoning cues.' },
        reasoning_mode: { type: 'string', enum: ['auto', 'deductive', 'non_monotonic', 'abductive'], description: 'Optional explicit reasoning mode override.' },
        force_classical: { type: 'boolean', description: 'Bypass the deterministic non-monotonic gate if true.' },
        verify_lean: { type: 'boolean', description: 'Verify emitted Lean 4 proof with Lean 4 binary or remote verifier (default true).' },
        verifier_url: { type: 'string', description: 'Optional remote Lean 4 verifier URL.' }
      },
      required: ['premises', 'conclusion'],
      additionalProperties: false
    }
  },
  {
    name: 'penny_check_python_contract',
    description: 'Pure static Python contract & AST-style verifier (zero code execution). Checks balanced delimiters/quotes, leftover markdown fences, required def entry_point, non-stub body, return statement, and missing standard/scientific imports. Returns compact issue list for targeted repair.',
    inputSchema: {
      type: 'object',
      properties: {
        code: { type: 'string', description: 'Complete Python source code to statically verify.' },
        entry_point: { type: 'string', description: 'Optional required function name (e.g. "task_func").' },
        required_imports: { type: 'array', items: { type: 'string' }, description: 'Optional list of module/symbol names that must be imported.' },
        must_return: { type: 'boolean', description: 'Require a return/yield inside entry_point (default true).' }
      },
      required: ['code'],
      additionalProperties: false
    }
  },
  {
    name: 'penny_run_suite',
    description: 'Execute the full 5-layer automated Penny QA suite (engine invariants, persistence/sync, Lean verification, server/API probes, Flight Recorder privacy).',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'penny_test_turn',
    description: 'Dry-run a Penny turn in-memory (no disk writes) to inspect Visibility Gradient, Zone token receipt, and Gatekeeper routing.',
    inputSchema: {
      type: 'object',
      properties: {
        user_message: { type: 'string', description: 'Simulated user message to evaluate.' },
        viewport_seqs: { type: 'array', items: { type: 'number' }, description: 'Optional scrolled-up message seq IDs.' },
        simulated_llm_meta: { type: 'object', description: 'Optional simulated Gemini JSON metadata (suggested_room_title, key_premise, etc.).' }
      },
      required: ['user_message'],
      additionalProperties: false
    }
  },
  {
    name: 'penny_enter_room',
    description: 'INV_1: Enter a Fractal Room as the single Active Zone and return its body, 1-hop headers, and clean-slate brief (auto-clears prior chat context unless clear_context is false).',
    inputSchema: {
      type: 'object',
      properties: {
        room_id: { type: 'string', description: 'Target room ID to enter.' },
        clear_context: { type: 'boolean', description: 'Whether to clear prior chat context window on switch (default true).' }
      },
      required: ['room_id'],
      additionalProperties: false
    }
  },
  {
    name: 'penny_clear_context',
    description: 'Clear Penny active chat thinking window (sets context_floor_seq) while preserving all rooms, rules, and archived messages, returning a clean-slate starting brief for the active room.',
    inputSchema: {
      type: 'object',
      properties: {
        keep_pinned: { type: 'boolean', description: 'Keep pinned_seqs instead of clearing them (default false).' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'penny_peek_subrooms',
    description: 'INV_2: Return Level-1 titles and states of child Fractal Rooms without loading their bodies.',
    inputSchema: {
      type: 'object',
      properties: {
        room_id: { type: 'string', description: 'Optional parent room ID (defaults to active room).' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'penny_pull_via_web',
    description: 'INV_3: Pull the highest-salience non-stale fragment from a linked room via a web_edge ID.',
    inputSchema: {
      type: 'object',
      properties: {
        edge_id: { type: 'string', description: 'Web edge ID connecting to the target room.' },
        query_constraint: { type: 'string', description: 'Optional query focus to score the most relevant fragment.' }
      },
      required: ['edge_id'],
      additionalProperties: false
    }
  },
  {
    name: 'penny_create_room',
    description: 'Create a nested Fractal Room inside a parent room with an explicit non-empty reason and DERIVED_FROM edge (or stage as proposal).',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Short room title (5-10 tokens).' },
        id: { type: 'string', description: 'Optional explicit room ID.' },
        subject: { type: 'string', description: 'Concise 1-2 sentence subject summary.' },
        body: { type: 'string', description: 'Optional raw payload / notes for the room.' },
        parent_room_id: { type: 'string', description: 'Parent room ID (defaults to active room).' },
        reason: { type: 'string', description: 'Mandatory reason why this Fractal Room exists.' },
        derived_from_id: { type: 'string', description: 'Optional origin room ID (defaults to parent_room_id).' },
        surprisal_note: { type: 'string', description: 'Optional note capturing what is non-obvious / improbable here.' },
        kind: { type: 'string', description: 'topic (default) or method.' },
        room_role: { type: 'string', enum: ['auto', 'architecture', 'leaf'], description: 'Role for parent-to-leaf completeness checks.' },
        forbidden_patterns: { type: 'array', description: 'Patterns forbidden in descendant leaf code (e.g. [{ pattern: "spawnSync", reason: "..." }]).' },
        logic_contract: { type: 'object', description: 'Optional { if_inputs, do_action, then_outputs, allowed_side_effects } contract.' },
        enter: { type: 'boolean', description: 'Enter the created room immediately (INV_1).' },
        stage_only: { type: 'boolean', description: 'Stage as a pending proposal instead of committing immediately.' },
        origin_relation: { type: 'string', enum: ['derived_from', 'linked_from', 'created_by'], description: 'How this room relates to its origin chat/node.' },
        origin_chat_seq: { type: 'integer', description: 'Exact chat seq position in the origin room.' },
        origin_message_id: { type: 'string', description: 'Optional message ID in the origin room.' },
        origin_tool_name: { type: 'string', description: 'Tool/function name creating or linking this room.' },
        origin_user_verbatim: { type: 'string', description: 'Exact word-for-word user message that triggered this room.' },
        origin_ai_response: { type: 'string', description: 'Exact focused AI response tied to this room.' },
        human_approved: { type: 'boolean', description: 'Approve grounding immediately to lift the probation salience cap (0.45 -> 0.72+).' }
      },
      required: ['title', 'reason'],
      additionalProperties: false
    }
  },
  {
    name: 'penny_add_rule',
    description: 'No Rules Without a Reason: add a rule/constraint inside a Fractal Room paired with an explicit reason and provenance edge (or stage as proposal).',
    inputSchema: {
      type: 'object',
      properties: {
        room_id: { type: 'string', description: 'Target room ID (defaults to active room).' },
        directive: { type: 'string', description: 'The rule or constraint directive.' },
        reason: { type: 'string', description: 'Mandatory reason / failure mode prevented.' },
        derived_from_id: { type: 'string', description: 'Origin room ID supporting this rule.' },
        stage_only: { type: 'boolean', description: 'Stage as a pending proposal instead of committing immediately.' }
      },
      required: ['directive', 'reason'],
      additionalProperties: false
    }
  },
  {
    name: 'penny_split_room',
    description: 'INV_4: Split an oversized Fractal Room into Part 1 / Part 2 child rooms and flush the active zone.',
    inputSchema: {
      type: 'object',
      properties: {
        room_id: { type: 'string', description: 'Room ID to split (defaults to active room).' },
        schema_partition: { type: 'object', description: 'Optional explicit partition schema.' },
        recursive: { type: 'boolean', description: 'Recursively split oversized children until every leaf fits under 1,200 tokens.' },
        max_depth: { type: 'integer', description: 'Maximum recursion depth when recursive=true (default 3).' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'penny_audit_reasons',
    description: 'Audit Fractal Rooms and rules for missing reasons, orphaned provenance, or superseded STALE sources (scoped to project_id when active).',
    inputSchema: {
      type: 'object',
      properties: {
        auto_retire_superseded: { type: 'boolean', description: 'When true, automatically mark rules with STALE sources as retired.' },
        project_id: { type: 'string', description: 'Optional project ID (or "all") to scope audit; defaults to active_project_id.' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'penny_resolve_proposal',
    description: 'Approve or decline a pending builder/gatekeeper proposal (supports human or Phase-2 AI approval gate).',
    inputSchema: {
      type: 'object',
      properties: {
        proposal_id: { type: 'string', description: 'Proposal ID to resolve.' },
        decision: { type: 'string', description: 'approve or decline.' }
      },
      required: ['proposal_id', 'decision'],
      additionalProperties: false
    }
  },
  {
    name: 'penny_verify_and_collapse',
    description: 'Verify reason provenance + real Lean 4 proof and collapse a Fractal Room into a VERIFIED_COLLAPSED node.',
    inputSchema: {
      type: 'object',
      properties: {
        room_id: { type: 'string', description: 'Target room ID (defaults to active room).' },
        lean_code: { type: 'string', description: 'Lean 4 theorem/specification to compile and verify.' },
        verifier_url: { type: 'string', description: 'Optional Cloud Run Lean 4 verifier URL.' },
        human_summary: { type: 'string', description: 'Optional ASD-STE100 summary for the collapsed room.' }
      },
      required: ['lean_code'],
      additionalProperties: false
    }
  },
  {
    name: 'penny_inspect_lean',
    description: 'Explicitly fetch raw Lean 4 proof code for a room on demand (hidden from passive AI vision).',
    inputSchema: {
      type: 'object',
      properties: {
        room_id: { type: 'string', description: 'Target room ID (defaults to active room).' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'penny_mutate_spec_and_lean',
    description: 'Atomically update a room YAML spec, Formal STE spec, and/or Lean 4 code and immediately verify with real Lean 4 before committing.',
    inputSchema: {
      type: 'object',
      properties: {
        room_id: { type: 'string', description: 'Target room ID (defaults to active room).' },
        yaml_patch: { type: 'object', description: 'Optional YAML fields to update (title, subject, reason, rules, logic_contract, output_artifact, ste_spec).' },
        ste_spec: { type: 'string', description: 'Optional Formal STE specification to compile deterministically into Lean 4.' },
        emit_verified_js: { type: 'boolean', description: 'Emit verified-by-construction JS artifact from ste_spec.' },
        fn_name: { type: 'string', description: 'Optional JS function name when emit_verified_js is true.' },
        lean_code: { type: 'string', description: 'Optional updated Lean 4 theorem code (forbidden when caller_role="chat_ai" — Locked Lean Column).' },
        caller_role: { type: 'string', enum: ['system', 'ste_compiler', 'human_verifier', 'chat_ai'], description: 'Caller identity for Locked Lean Column enforcement.' },
        modified_by: { type: 'string', description: 'Actor identifier stored in audit column.' },
        verifier_url: { type: 'string', description: 'Optional remote Lean 4 verifier URL.' },
        auto_collapse: { type: 'boolean', description: 'Collapse to VERIFIED_COLLAPSED on pass.' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'penny_compile_ste',
    description: 'Parse and split-second consistency-check a Formal STE spec, compile it deterministically to zero-sorry Lean 4, verify with real Lean 4 (cached), optionally emit verified-by-construction JS, and produce an honest Formal Accuracy Certificate.',
    inputSchema: {
      type: 'object',
      properties: {
        ste_spec: { type: 'string', description: 'Formal STE specification (ENUM, INPUT, OUTPUT, DEFAULT, WHEN, FORBID, NEVER, ALWAYS, REQUIRE, INVARIANT). Defaults to room.ste_spec if omitted.' },
        room_id: { type: 'string', description: 'Target room ID (defaults to active room).' },
        emit_verified_js: { type: 'boolean', description: 'Generate verified-by-construction JavaScript directly from the STE AST.' },
        verify_output_code: { type: 'string', description: 'Optional hand-written JS implementation to check against the STE formal oracle.' },
        fn_name: { type: 'string', description: 'Target JS function name for emission or oracle checking.' },
        auto_collapse: { type: 'boolean', description: 'Collapse room to VERIFIED_COLLAPSED when Lean 4 passes.' },
        save_to_room: { type: 'boolean', description: 'Persist ste_spec, Lean proof, optional artifact, and certificate to room (default true).' },
        verbose: { type: 'boolean', description: 'Include full AST, generated Lean source, and full JS in response (default false: compact verdict).' },
        verifier_url: { type: 'string', description: 'Optional remote Lean 4 verifier URL.' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'penny_certify_project',
    description: 'Run split-second cross-room Formal STE contradiction checking, single-pass batched Lean 4 verification across all STE rooms in a project, and per-room implementation conformance certification.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'Optional project ID (or "all"); defaults to active_project_id.' },
        verify_lean: { type: 'boolean', description: 'Run single-pass batched Lean 4 kernel verification (default true).' },
        verifier_url: { type: 'string', description: 'Optional remote Lean 4 verifier URL.' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'penny_list_projects',
    description: 'List all isolated project namespaces in exocortex_console.json with room, blocker, and verification counts.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'penny_create_project',
    description: 'Create an isolated project namespace with a root Fractal Room and mandatory reason.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Optional custom project ID (defaults to proj-<slug>).' },
        title: { type: 'string', description: 'Human-readable project title.' },
        reason: { type: 'string', description: 'Mandatory reason why this project exists.' },
        description: { type: 'string', description: 'Optional project description.' },
        body: { type: 'string', description: 'Optional initial body for root room.' },
        root_room_id: { type: 'string', description: 'Optional existing room ID to adopt as project root.' },
        switch_to: { type: 'boolean', description: 'Switch active project immediately (default true).' }
      },
      required: ['title', 'reason'],
      additionalProperties: false
    }
  },
  {
    name: 'penny_switch_project',
    description: 'Switch the active isolated project workspace (or "all" for global view) and enter its root room.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'Target project ID or "all".' }
      },
      required: ['project_id'],
      additionalProperties: false
    }
  },
  {
    name: 'penny_add_edge',
    description: 'Create or update a typed web edge (SUPPORTS, CONTRADICTS, SUPERSEDES, BRIDGES_TO, DERIVED_FROM) with a mandatory reason.',
    inputSchema: {
      type: 'object',
      properties: {
        source_id: { type: 'string', description: 'Source room ID.' },
        target_id: { type: 'string', description: 'Target room ID.' },
        type: { type: 'string', description: 'SUPPORTS | CONTRADICTS | SUPERSEDES | BRIDGES_TO | DERIVED_FROM.' },
        reason: { type: 'string', description: 'Mandatory reason for this edge.' },
        salience_weight: { type: 'number', description: 'Optional weight 0..1 (default 0.85).' },
        stage_only: { type: 'boolean', description: 'Stage as proposed edge instead of approved.' },
        stage_proposal: { type: 'boolean', description: 'For CONTRADICTS edges, stage a pending CONTRADICTION proposal (default true).' },
        proposal_title: { type: 'string', description: 'Optional title for staged CONTRADICTION proposal.' },
        expected_inputs: { type: 'array', items: { type: 'string' }, description: 'Optional expected IF inputs to negotiate against target L1 then_outputs (Sec 16).' }
      },
      required: ['source_id', 'target_id', 'type', 'reason'],
      additionalProperties: false
    }
  },
  {
    name: 'penny_update_room',
    description: 'Update notes, subject, body, surprisal_note, state, or logic_contract of an existing Fractal Room.',
    inputSchema: {
      type: 'object',
      properties: {
        room_id: { type: 'string', description: 'Target room ID (defaults to active room).' },
        title: { type: 'string', description: 'Optional updated title.' },
        subject: { type: 'string', description: 'Optional updated subject.' },
        body: { type: 'string', description: 'Optional replacement body.' },
        append_body: { type: 'string', description: 'Optional text to append to body.' },
        reason: { type: 'string', description: 'Optional updated reason.' },
        surprisal_note: { type: 'string', description: 'Optional updated surprisal_note.' },
        state: { type: 'string', description: 'Optional new state (DORMANT, ACTIVE_ZONE, BELIEVED, CONTESTED, STALE, VERIFIED_COLLAPSED).' },
        project_id: { type: 'string', description: 'Optional project namespace assignment.' },
        room_role: { type: 'string', enum: ['auto', 'architecture', 'leaf'], description: 'Role for parent-to-leaf completeness checks.' },
        forbidden_patterns: { type: 'array', description: 'Patterns forbidden in descendant leaf code.' },
        logic_contract: { type: 'object', description: 'Optional updated logic_contract.' },
        node_goal: { type: 'string', description: 'Optional node_goal anchoring Goal Gravity %.' },
        intention: { type: 'string', description: 'Optional human plain-language intention anchor.' },
        belief: { type: 'string', description: 'Optional founding premise / root belief.' },
        founding_contradiction: { type: 'string', description: 'Optional initial contradiction solved.' },
        modified_by: { type: 'string', description: 'Actor identifier stored in Modified By audit column.' },
        origin_relation: { type: 'string', enum: ['derived_from', 'linked_from', 'created_by'], description: 'Origin relation label.' },
        origin_chat_seq: { type: 'integer', description: 'Exact chat seq position in origin room.' },
        origin_message_id: { type: 'string', description: 'Optional message ID in origin room.' },
        origin_tool_name: { type: 'string', description: 'Tool/function name updating or linking this room.' },
        origin_user_verbatim: { type: 'string', description: 'Exact word-for-word user message backing this update.' },
        origin_ai_response: { type: 'string', description: 'Exact focused AI response backing this update.' },
        human_approved: { type: 'boolean', description: 'Approve grounding to lift the probation salience cap.' },
        lean_code: { type: 'string', description: 'Forbidden — Locked Lean Column rejects direct edits.' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'penny_mark_stale',
    description: 'INV_3: Mark a superseded room STALE via an approved SUPERSEDES edge from a valid replacement room (gated off static aggregation queries).',
    inputSchema: {
      type: 'object',
      properties: {
        room_id: { type: 'string', description: 'Room ID to mark STALE.' },
        superseded_by_id: { type: 'string', description: 'Replacement room ID (defaults to active room).' },
        reason: { type: 'string', description: 'Mandatory reason why the room is superseded.' },
        query_mode: { type: 'string', enum: ['knowledge_update', 'static_aggregation'], description: 'Optional query mode for static-aggregation gating.' },
        question_text: { type: 'string', description: 'Optional question scanned to block false STALE flags on counting queries.' },
        modified_by: { type: 'string', description: 'Actor identifier for audit column.' },
        force: { type: 'boolean', description: 'Bypass static-aggregation guard when true.' }
      },
      required: ['room_id', 'reason'],
      additionalProperties: false
    }
  },
  {
    name: 'penny_get_urgency',
    description: 'Compute ranked Completion Pull blockers and verification progress (scoped to active project or project_id).',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'Optional project ID (or "all").' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'penny_check_completeness',
    description: 'Run What\'s Next / Missing Details operational completeness check to detect unmapped lifecycle stages, unbound inputs, and open TBD/TODO gaps.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'Optional project ID (or "all").' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'penny_resolve_contradiction',
    description: 'Retire resolved CONTRADICTS edges, resolve linked pending CONTRADICTION proposals, and transition uncontested rooms from CONTESTED to BELIEVED.',
    inputSchema: {
      type: 'object',
      properties: {
        edge_id: { type: 'string', description: 'Optional specific CONTRADICTS edge ID to retire.' },
        room_id: { type: 'string', description: 'Room ID touching the resolved clash edge.' },
        target_room_id: { type: 'string', description: 'Optional second room ID for targeted edge retirement.' },
        reason: { type: 'string', description: 'Mandatory explanation of how the clash was resolved.' },
        resolution_state: { type: 'string', enum: ['BELIEVED', 'DORMANT'], description: 'Target state for uncontested rooms (default BELIEVED).' }
      },
      required: ['reason'],
      additionalProperties: false
    }
  },
  {
    name: 'penny_design_code',
    description: 'Deterministically compile a project (or single room) from its Fractal Rooms, rules, dependencies, Lean proofs, and logic contracts into ordered files, scaffolds/attached code, I/O assertions, and design gaps.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'Optional project ID (or "all"); defaults to active_project_id.' },
        room_id: { type: 'string', description: 'Optional single room ID to design instead of the whole project.' },
        language: { type: 'string', enum: ['javascript', 'typescript', 'python'], description: 'Target language for scaffolds (default javascript).' },
        allow_contested: { type: 'boolean', description: 'Allow designing even if scoped rooms are CONTESTED.' },
        force_scaffold: { type: 'boolean', description: 'Generate deterministic scaffolds even when output_artifact code is already attached.' },
        write_to_disk: { type: 'boolean', description: 'Write generated files under builds/<project_slug>/.' },
        project_slug: { type: 'string', description: 'Optional folder slug under builds/ when write_to_disk is true.' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'penny_set_room_output',
    description: 'Attach a verified code, report, article, or document payload (output_artifact) to a Fractal Room with target file/section/order/anchor placement.',
    inputSchema: {
      type: 'object',
      properties: {
        room_id: { type: 'string', description: 'Target room ID (defaults to active_room_id).' },
        filename: { type: 'string', description: 'Target relative file path (e.g. src/auth.js or report.md).' },
        language: { type: 'string', enum: ['javascript', 'typescript', 'python', 'markdown', 'text', 'html', 'json'], description: 'Content language (default javascript).' },
        code: { type: 'string', description: 'Source code or document text to attach to the room.' },
        anchors: { type: 'array', items: { type: 'string' }, description: 'Optional placement anchors (e.g. ["top", "bottom"]).' },
        section: { type: 'string', description: 'Target section inside file (e.g. executive_summary, header, body, conclusion).' },
        order: { type: 'number', description: 'Optional numeric placement order within file/section.' },
        output_kind: { type: 'string', enum: ['program', 'report', 'article', 'document', 'config'], description: 'Kind of output payload.' },
        exports: { type: 'array', items: { type: 'string' }, description: 'Exported symbol names provided by this leaf room.' },
        requires: {
          type: 'array',
          description: 'Cross-room code dependencies: [{ from_room_id, symbols }].',
          items: {
            type: 'object',
            properties: {
              from_room_id: { type: 'string' },
              symbols: { type: 'array', items: { type: 'string' } }
            },
            required: ['from_room_id']
          }
        },
        is_entrypoint: { type: 'boolean', description: 'True if this leaf room is a public entrypoint (exempt from unreferenced hint).' },
        verify_conformance: { type: 'boolean', description: 'Run zero-egress + contract I/O conformance before saving (default true for javascript).' }
      },
      required: ['code'],
      additionalProperties: false
    }
  },
  {
    name: 'penny_set_output_blueprint',
    description: 'Define the target output format (program, multi_file, report, article, document) and ordered file/section layout for a project so generate_program knows exactly where each room goes.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'Target project ID (defaults to active_project_id).' },
        output_type: { type: 'string', enum: ['program', 'multi_file', 'report', 'article', 'document'], description: 'Desired output format.' },
        title: { type: 'string', description: 'Optional title for the assembled output/document.' },
        description: { type: 'string', description: 'Optional description of desired output shape.' },
        files: {
          type: 'array',
          description: 'Ordered target files and sections.',
          items: {
            type: 'object',
            properties: {
              filename: { type: 'string' },
              sections: { type: 'array', items: { type: 'string' } }
            },
            required: ['filename']
          }
        }
      },
      required: ['output_type'],
      additionalProperties: false
    }
  },
  {
    name: 'penny_generate_program',
    description: 'Step-by-step deterministic Builder tool: fetches verified room outputs one step at a time (mode="step", step_index=0,1,2... or room_id) with exact target file/section/anchor and paste_instruction, or pastes everything in order (mode="assemble_all").',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'Target project ID (defaults to active_project_id).' },
        room_id: { type: 'string', description: 'Optional single room ID to fetch.' },
        mode: { type: 'string', enum: ['step', 'assemble_all'], description: 'Default "step" returns one room payload + next_step_index; "assemble_all" combines all files.' },
        step_index: { type: 'number', description: '0-based cursor index in step mode (default 0).' },
        verified_only: { type: 'boolean', description: 'Include only VERIFIED_COLLAPSED rooms.' },
        allow_contested: { type: 'boolean', description: 'Allow generating even if rooms are CONTESTED.' },
        auto_emit_ste: { type: 'boolean', description: 'Auto-emit JS or plain-English section for rooms with ste_spec and no output_artifact (default true).' },
        write_to_disk: { type: 'boolean', description: 'In assemble_all mode, write assembled files under builds/<project_slug>/.' },
        project_slug: { type: 'string', description: 'Optional folder slug under builds/ when write_to_disk is true.' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'penny_build_project',
    description: 'Assemble and zero-egress sandbox-verify all attached room output_artifact code in the active (or specified) project into ordered build files.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'Optional project ID (or "all"); defaults to active_project_id.' },
        verified_only: { type: 'boolean', description: 'Only include rooms in VERIFIED_COLLAPSED state.' },
        allow_contested: { type: 'boolean', description: 'Allow building when scoped rooms are CONTESTED.' },
        write_to_disk: { type: 'boolean', description: 'Write assembled files under builds/<project_slug>/.' },
        project_slug: { type: 'string', description: 'Optional folder slug under builds/ when write_to_disk is true.' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'penny_audit_code_architecture',
    description: 'Audit parent-to-leaf architecture consistency: missing/unverified leaves, parent forbidden_patterns violations, unbound cross-room requires, duplicate exports (shrink candidates), and unreferenced leaves.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'Optional project ID (or "all"); defaults to active_project_id.' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'penny_get_diagnostics',
    description: 'Compute the 6-Metric Emotion Comparator (Semantic Fidelity, Formal Proof Health, Input Binding, Output Conformance, Constraint Grounding, Goal Gravity), 2D scatter plot coordinates/quadrants, Belief Persistence %, Entropy %, and deterministic Focus Filter ordering.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'Optional project ID (or "all").' },
        room_id: { type: 'string', description: 'Optional single room ID for detailed diagnostics.' },
        quadrant: { type: 'string', enum: ['ALL', 'TOP_RIGHT', 'BOTTOM_RIGHT', 'TOP_LEFT', 'BOTTOM_LEFT'], description: 'Filter by scatter quadrant.' },
        owner: { type: 'string', enum: ['ALL', 'PENNY', 'HUMAN', 'ZONE', 'COLLAPSE_READY'], description: 'Filter by quadrant owner.' },
        lens: { type: 'string', enum: ['ALL', 'penny_ready', 'needs_human', 'silently_outdated', 'spinning_wheels', 'unproven_core'], description: 'One-click Emotion Lens preset filter.' },
        min_entropy: { type: 'number', description: 'Minimum entropy % filter.' },
        include_stale: { type: 'boolean', description: 'Include STALE rooms (default false).' },
        search: { type: 'string', description: 'Optional text filter.' },
        sort_by: { type: 'string', enum: ['focus_priority', 'entropy_desc', 'rigor_asc', 'alignment_asc', 'belief_asc', 'modified_desc', 'blast_desc', 'freshness_asc', 'human_asc', 'churn_desc', 'convergence_asc', 'uncertainty_desc', 'build_asc'], description: 'Deterministic sort order.' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'penny_update_node_columns',
    description: 'Locked Lean Column tool contract for Chat AI: updates core_goal, node_goal, intention, belief, founding_contradiction, and/or ste_spec (compiles STE -> Lean deterministically). Rejects direct lean_code edits with ERR_LOCKED_LEAN_COLUMN.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'Optional project ID when updating core_goal.' },
        room_id: { type: 'string', description: 'Target room ID (defaults to active room).' },
        core_goal: { type: 'string', description: 'Optional updated project core_goal.' },
        node_goal: { type: 'string', description: 'Optional updated room node_goal.' },
        intention: { type: 'string', description: 'Optional plain-language human intention anchor.' },
        belief: { type: 'string', description: 'Optional founding premise / root belief.' },
        founding_contradiction: { type: 'string', description: 'Optional founding contradiction solved.' },
        ste_spec: { type: 'string', description: 'Optional Formal STE spec compiled deterministically to Lean 4.' },
        verify_lean: { type: 'boolean', description: 'When true, run real Lean 4 compiler check on emitted Lean code.' },
        verifier_url: { type: 'string', description: 'Optional remote Lean 4 verifier URL.' },
        modified_by: { type: 'string', description: 'Actor identifier for Modified By audit column.' },
        lean_code: { type: 'string', description: 'Forbidden — Locked Lean Column rejects direct edits.' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'penny_record_abduction',
    description: 'Non-monotonic Peircean abduction manager: add, confirm, or supersede a hypothesis (weight 0 on SUPERSEDED, preserving immutable history and Timestamp/Modified By audit columns).',
    inputSchema: {
      type: 'object',
      properties: {
        room_id: { type: 'string', description: 'Target room ID (defaults to active room).' },
        action: { type: 'string', enum: ['add', 'supersede', 'confirm'], description: 'Operation (default add).' },
        hypothesis_id: { type: 'string', description: 'Target hypothesis ID for supersede/confirm.' },
        hypothesis: { type: 'string', description: 'Hypothesis text for add (or replacement text for supersede).' },
        new_hypothesis: { type: 'string', description: 'Optional replacement hypothesis text when action="supersede".' },
        weight: { type: 'number', description: 'Hypothesis confidence weight (0..1).' },
        reason: { type: 'string', description: 'Evidence/reason for hypothesis or retraction.' },
        modified_by: { type: 'string', description: 'Actor identifier for Modified By audit column.' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'penny_tokenize_room',
    description: 'Phase 2 Graph-Bolt local vaultless tokenizer: sets room visibility (PRIVATE_TOKENIZED | PUBLIC_SHARED) and/or runs deterministic HMAC-SHA256 format-preserving tokenization with round-trip unlock check and optional Presidio HTTP sidecar (zero Python/Docker required).',
    inputSchema: {
      type: 'object',
      properties: {
        room_id: { type: 'string', description: 'Optional room ID to tokenize/configure (defaults to active room unless text is supplied).' },
        text: { type: 'string', description: 'Optional raw text to preview Graph-Bolt tokenization without targeting a room.' },
        visibility: { type: 'string', enum: ['PRIVATE_TOKENIZED', 'PUBLIC_SHARED'], description: 'Optional new room visibility setting.' },
        custom_terms: { type: 'array', items: { type: 'string' }, description: 'Optional extra sensitive terms to tokenize deterministically.' },
        use_presidio: { type: 'boolean', description: 'When true and PENNY_PRESIDIO_URL/presidio_url is set, merge Presidio HTTP detections.' },
        presidio_url: { type: 'string', description: 'Optional Microsoft Presidio analyzer base URL.' },
        force_tokenize: { type: 'boolean', description: 'Force tokenization even on PUBLIC_SHARED rooms.' },
        modified_by: { type: 'string', description: 'Optional audit actor identifier.' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'penny_p2p_status',
    description: 'Inspect Phase 1 local P2P testnet peers, jobs, Shared Verified Graph counts, and hash-chained credit conservation audit.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'penny_p2p_submit_job',
    description: 'Model-agnostic BYO-AI P2P testnet action: register_peer, post_job (auto-tokenizes PRIVATE_TOKENIZED rooms), submit_solution, validate_settle (real Lean 4 + STE gatekeeper + 80/20 escrow split), create_honeypot, or submit_honeypot.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['register_peer', 'post_job', 'submit_solution', 'validate_settle', 'create_honeypot', 'submit_honeypot'], description: 'P2P testnet operation.' },
        peer_id: { type: 'string' },
        display_name: { type: 'string' },
        ai_provider: { type: 'string' },
        role: { type: 'string' },
        allocates_compute: { type: 'boolean' },
        compute_share_pct: { type: 'number' },
        requester_id: { type: 'string' },
        miner_id: { type: 'string' },
        validator_id: { type: 'string' },
        job_id: { type: 'string' },
        submission_id: { type: 'string' },
        room_id: { type: 'string' },
        room_title: { type: 'string' },
        subject: { type: 'string' },
        visibility: { type: 'string', enum: ['PRIVATE_TOKENIZED', 'PUBLIC_SHARED'] },
        tokenized: { type: 'boolean' },
        custom_terms: { type: 'array', items: { type: 'string' } },
        bounty_credits: { type: 'number' },
        allow_reprove_supersedes: { type: 'boolean' },
        model_label: { type: 'string' },
        ste_spec: { type: 'string' },
        lean_code: { type: 'string' },
        logic_contract: { type: 'object' },
        proposed_edge: { type: 'object' },
        remote_verifier_url: { type: 'string' },
        kind: { type: 'string', enum: ['broken_sorry', 'broken_type_mismatch', 'valid_theorem'] },
        honeypot_id: { type: 'string' },
        claimed_valid: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'penny_p2p_publish_public',
    description: 'BYO-AI zero-compute publishing: verify a PUBLIC_SHARED room contract with real Lean 4 + STE gatekeeper and publish its content-addressed CID + optional SUPPORTS/CONTRADICTS/SUPERSEDES edges to the Shared Verified Graph.',
    inputSchema: {
      type: 'object',
      properties: {
        room_id: { type: 'string', description: 'Optional local room ID (must have visibility=PUBLIC_SHARED).' },
        author_peer_id: { type: 'string' },
        ai_provider: { type: 'string' },
        visibility: { type: 'string', enum: ['PUBLIC_SHARED', 'PRIVATE_TOKENIZED'] },
        title: { type: 'string' },
        subject: { type: 'string' },
        ste_spec: { type: 'string' },
        lean_code: { type: 'string' },
        logic_contract: { type: 'object' },
        tags: { type: 'array', items: { type: 'string' } },
        edges: { type: 'array', items: { type: 'object' } },
        remote_verifier_url: { type: 'string' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'penny_p2p_query_graph',
    description: 'Query the Shared Verified Graph (content-addressed Lean 4-verified public rooms with non-destructive SUPPORTS, CONTRADICTS, and SUPERSEDES lineage).',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        cid: { type: 'string' },
        author_peer_id: { type: 'string' },
        include_superseded: { type: 'boolean' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'penny_pull_chat_history',
    description: 'Pull saved and cleared chat history filtered by room_id, seq window, role, or search query without mutating the active LLM context window (INV_2).',
    inputSchema: {
      type: 'object',
      properties: {
        room_id: { type: 'string', description: 'Room ID to filter by, or "all" (defaults to active room).' },
        include_cleared: { type: 'boolean', description: 'Include cleared/archived messages (default true).' },
        only_cleared: { type: 'boolean', description: 'Return only cleared/archived messages (default false).' },
        around_seq: { type: 'integer', description: 'Center retrieval window around this chat sequence number.' },
        window: { type: 'integer', description: 'Number of messages before/after around_seq (default 5).' },
        role: { type: 'string', description: 'Optional filter: user, assistant, or system.' },
        search: { type: 'string', description: 'Optional case-insensitive substring filter.' },
        limit: { type: 'integer', description: 'Max messages returned (1-500, default 100).' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'penny_search_rooms',
    description: 'Search Fractal Rooms and saved/cleared chat history by topic with weighted ranking and salience boost. Returns lightweight headers + snippet only (INV_2) and hides STALE rooms by default (INV_3).',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Topic or keywords to search for across nodes and saved chat.' },
        project_id: { type: 'string', description: 'Optional project scope (defaults to active project or all).' },
        states: { type: 'array', items: { type: 'string' }, description: 'Optional room state filter array.' },
        include_stale: { type: 'boolean', description: 'Include STALE superseded rooms (default false).' },
        include_chat: { type: 'boolean', description: 'Search room-linked saved & cleared chat messages (default true).' },
        grounding_status: { type: 'string', enum: ['PROBATION', 'GROUNDED', 'VERIFIED_GROUNDED'], description: 'Optional grounding status filter.' },
        visibility: { type: 'string', enum: ['PRIVATE_TOKENIZED', 'PUBLIC_SHARED'], description: 'Optional visibility filter.' },
        limit: { type: 'integer', description: 'Max results returned (1-100, default 15).' }
      },
      required: ['query'],
      additionalProperties: false
    }
  },
  {
    name: 'penny_get_related_rooms',
    description: 'Compute deterministic 0-100% contract and topic relatedness from one Room to every other Room (shared symbol Jaccard, THEN->IF causal pipe, TF-IDF cosine, optional dense embedding cosine).',
    inputSchema: {
      type: 'object',
      properties: {
        room_id: { type: 'string', description: 'Reference room ID (defaults to active room).' },
        project_id: { type: 'string', description: 'Optional project scope.' },
        include_stale: { type: 'boolean', description: 'Include STALE superseded rooms (default false).' },
        limit: { type: 'integer', description: 'Max ranked rooms returned (1-100, default 25).' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'penny_investigate',
    description: 'Run the Lean 4-verified General-Purpose Investigator & Domain Lens walk (Anchor-first salience cluster via compute_room_relatedness + evalInvestigatorLens) to surface missingElementGap, contradictionAnomaly, verifiedSupports, and cross-project BRIDGES_TO analogies. Strictly read-only. Supports built-in lenses (code-architecture, lab-report, security-4-slot) or custom_rules.',
    inputSchema: {
      type: 'object',
      properties: {
        lens: { type: 'string', description: 'Built-in Domain Lens ID (code-architecture, lab-report, security-4-slot). Default: code-architecture.' },
        project_id: { type: 'string', description: 'Optional project scope ID (or "all", default "all").' },
        top: { type: 'integer', description: 'Max salience-ranked rooms inspected per rule (1-25, default 6).' },
        include_stale: { type: 'boolean', description: 'Include STALE superseded rooms (default false).' },
        include_bridges: { type: 'boolean', description: 'Compute cross-project BRIDGES_TO analogy candidates when project_id is scoped (default true).' },
        bridge_limit: { type: 'integer', description: 'Max cross-project bridges returned (1-25, default 5).' },
        list_lenses: { type: 'boolean', description: 'Return metadata for built-in Domain Lenses without running a walk.' },
        custom_rules: {
          type: 'array',
          description: 'Optional custom Domain Lens rules to run instead of a built-in lens.',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              name: { type: 'string' },
              anchor_terms: { type: 'array', items: { type: 'string' } },
              requirement_terms: { type: 'array', items: { type: 'string' } },
              anchor_prompt: { type: 'string' }
            },
            required: ['anchor_terms'],
            additionalProperties: false
          }
        }
      },
      additionalProperties: false
    }
  }
];

async function dispatchRpcRequest(req) {
  if (!req || typeof req !== 'object' || Array.isArray(req)) {
    return { response: { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } } };
  }
  const hasId = Object.prototype.hasOwnProperty.call(req, 'id') && req.id !== undefined && req.id !== null;
  const method = String(req.method || '');
  const params = (req.params && typeof req.params === 'object') ? req.params : {};

  if (!hasId || method.startsWith('notifications/')) {
    // Notification (e.g. notifications/initialized) — no response
    return { isNotification: true };
  }

  try {
    if (method === 'initialize') {
      return {
        response: {
          jsonrpc: '2.0',
          id: req.id,
          result: {
            protocolVersion: String(params.protocolVersion || '2025-03-26'),
            capabilities: { tools: {} },
            serverInfo: { name: 'penny-mcp', version: '2.0.0' }
          }
        }
      };
    }

    if (method === 'ping') {
      return { response: { jsonrpc: '2.0', id: req.id, result: {} } };
    }

    if (method === 'tools/list') {
      return { response: { jsonrpc: '2.0', id: req.id, result: { tools: TOOLS } } };
    }

    if (method === 'tools/call') {
      const name = String(params.name || '');
      const args = (params.arguments && typeof params.arguments === 'object') ? params.arguments : {};
      if (DIRECT_FIREBASE_SYNC_ENABLED && name !== 'penny_run_suite') {
        await syncDirectFirebase(name === 'penny_health');
      }
      let out;
      if (name === 'penny_health') out = await toolPennyHealth();
      else if (name === 'penny_get_state') out = await toolPennyGetState(args);
      else if (name === 'penny_get_trace') out = toolPennyGetTrace(args);
      else if (name === 'penny_verify_lean') out = await toolPennyVerifyLean(args);
      else if (name === 'penny_get_ste_rulebook') out = toolPennyGetSteRulebook(args);
      else if (name === 'penny_check_entailment') out = await toolPennyCheckEntailment(args);
      else if (name === 'penny_check_python_contract') out = toolPennyCheckPythonContract(args);
      else if (name === 'penny_run_suite') out = await runAllTests();
      else if (name === 'penny_test_turn') out = toolPennyTestTurn(args);
      else if (name === 'penny_enter_room') out = toolPennyEnterRoom(args);
      else if (name === 'penny_clear_context') out = toolPennyClearContext(args);
      else if (name === 'penny_peek_subrooms') out = toolPennyPeekSubrooms(args);
      else if (name === 'penny_pull_via_web') out = toolPennyPullViaWeb(args);
      else if (name === 'penny_create_room') out = toolPennyCreateRoom(args);
      else if (name === 'penny_add_rule') out = toolPennyAddRule(args);
      else if (name === 'penny_split_room') out = toolPennySplitRoom(args);
      else if (name === 'penny_audit_reasons') out = toolPennyAuditReasons(args);
      else if (name === 'penny_resolve_proposal') out = toolPennyResolveProposal(args);
      else if (name === 'penny_verify_and_collapse') out = await toolPennyVerifyAndCollapse(args);
      else if (name === 'penny_inspect_lean') out = toolPennyInspectLean(args);
      else if (name === 'penny_mutate_spec_and_lean') out = await toolPennyMutateSpecAndLean(args);
      else if (name === 'penny_compile_ste') out = await toolPennyCompileSte(args);
      else if (name === 'penny_certify_project') out = await toolPennyCertifyProject(args);
      else if (name === 'penny_list_projects') out = toolPennyListProjects();
      else if (name === 'penny_create_project') out = toolPennyCreateProject(args);
      else if (name === 'penny_switch_project') out = toolPennySwitchProject(args);
      else if (name === 'penny_add_edge') out = toolPennyAddEdge(args);
      else if (name === 'penny_update_room') out = toolPennyUpdateRoom(args);
      else if (name === 'penny_mark_stale') out = toolPennyMarkStale(args);
      else if (name === 'penny_get_urgency') out = toolPennyGetUrgency(args);
      else if (name === 'penny_check_completeness') out = toolPennyCheckCompleteness(args);
      else if (name === 'penny_resolve_contradiction') out = toolPennyResolveContradiction(args);
      else if (name === 'penny_design_code') out = toolPennyDesignCode(args);
      else if (name === 'penny_set_room_output') out = toolPennySetRoomOutput(args);
      else if (name === 'penny_set_output_blueprint') out = toolPennySetOutputBlueprint(args);
      else if (name === 'penny_generate_program') out = toolPennyGenerateProgram(args);
      else if (name === 'penny_audit_code_architecture') out = toolPennyAuditCodeArchitecture(args);
      else if (name === 'penny_build_project') out = toolPennyBuildProject(args);
      else if (name === 'penny_get_diagnostics') out = toolPennyGetDiagnostics(args);
      else if (name === 'penny_update_node_columns') out = await toolPennyUpdateNodeColumns(args);
      else if (name === 'penny_record_abduction') out = toolPennyRecordAbduction(args);
      else if (name === 'penny_tokenize_room') out = await toolPennyTokenizeRoom(args);
      else if (name === 'penny_p2p_status') out = toolPennyP2pStatus();
      else if (name === 'penny_p2p_submit_job') out = await toolPennyP2pSubmitJob(args);
      else if (name === 'penny_p2p_publish_public') out = await toolPennyP2pPublishPublic(args);
      else if (name === 'penny_p2p_query_graph') out = toolPennyP2pQueryGraph(args);
      else if (name === 'penny_pull_chat_history') out = toolPennyPullChatHistory(args);
      else if (name === 'penny_search_rooms') out = toolPennySearchRooms(args);
      else if (name === 'penny_get_related_rooms') out = toolPennyGetRelatedRooms(args);
      else if (name === 'penny_investigate') out = toolPennyInvestigate(args);
      else {
        return { response: { jsonrpc: '2.0', id: req.id, error: { code: -32602, message: `Unknown tool: ${name}` } } };
      }
      if (DIRECT_FIREBASE_SYNC_ENABLED && _stateDirtySinceFirebaseSync && name !== 'penny_run_suite') {
        await syncDirectFirebase(true);
      }
      return {
        response: {
          jsonrpc: '2.0',
          id: req.id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(out, null, 2) }],
            isError: Boolean(out && out.ok === false)
          }
        }
      };
    }

    return { response: { jsonrpc: '2.0', id: req.id, error: { code: -32601, message: `Method not found: ${method}` } } };
  } catch (err) {
    console.error('[penny-mcp error]', err);
    return { response: { jsonrpc: '2.0', id: req.id, error: { code: -32603, message: err && err.message ? err.message : 'Internal server error' } } };
  }
}

async function handleRequest(req) {
  const out = await dispatchRpcRequest(req);
  if (!out || out.isNotification) return;
  if (out.response) sendJsonRpc(out.response);
}

if (require.main === module) {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  let requestQueue = Promise.resolve();
  rl.on('line', (line) => {
    const trimmed = String(line || '').trim();
    if (!trimmed) return;
    requestQueue = requestQueue.then(async () => {
      try {
        const parsed = JSON.parse(trimmed);
        await handleRequest(parsed);
      } catch (err) {
        console.error('[penny-mcp parse error]', err.message);
        sendError(null, -32700, 'Parse error');
      }
    });
  });
}

module.exports = { TOOLS, dispatchRpcRequest };
