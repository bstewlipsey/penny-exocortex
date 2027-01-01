'use strict';

// Reusable Pure-Node Multi-Model Live A/B Benchmark for Penny (Exocortex V3.7)
// Compares Control (Plain LLM) vs. Treatment (Same LLM + Penny V3.7) on:
//   - Track A (Memory & Knowledge Updates, n = N/2): STALE supersession + PROBATION rumor resistance
//   - Track B (Formal Logic & Contradiction, n = N/2): Multi-rule ALLOW/DENY/CONTRADICTION reasoning
//
// Privacy Lock: Reuses process.env.GEMINI_API_KEY / GOOGLE_API_KEY or Penny's saved
// exocortex_sessions.json (_global.llmConfig) strictly in memory. NEVER prints or logs any key.
// Strictly in-memory Penny state: NEVER mutates exocortex_console.json.

const fs = require('fs');
const https = require('https');
const path = require('path');
const { performance } = require('perf_hooks');

const PROJECT_DIR = path.resolve(__dirname, '..');
const Engine = require(path.join(PROJECT_DIR, 'exocortex_engine.js'));
const LlmProvider = require(path.join(PROJECT_DIR, 'llm_provider.js'));
const PcWorker = require(path.join(PROJECT_DIR, 'pc_worker.js'));
const pennyIo = require(path.join(PROJECT_DIR, 'penny_io.js'));
const SESSIONS_PATH = path.join(PROJECT_DIR, 'exocortex_sessions.json');
const WORKER_AUTH_PATH = path.join(PROJECT_DIR, '.pc_worker_auth.json');
const OUT_PATH = path.join(PROJECT_DIR, 'benchmarks', 'live_llm_ab_n100.json');

const DEFAULT_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.6-flash',
  'gemini-3.8-flash',
  'gemini-4-hydrogen'
];

function r2(x) { return Math.round(x * 100) / 100; }
function mean(arr) { return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0; }
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function parseArgs(argv) {
  const opts = {
    preflight: false,
    n: 100,
    concurrency: 5,
    models: DEFAULT_MODELS.slice(),
    out: OUT_PATH
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--preflight') opts.preflight = true;
    else if (a === '--n' && argv[i + 1]) opts.n = Math.max(4, Math.min(200, Number(argv[++i]) || 100));
    else if (a === '--concurrency' && argv[i + 1]) opts.concurrency = Math.max(1, Math.min(12, Number(argv[++i]) || 5));
    else if (a === '--models' && argv[i + 1]) {
      opts.models = argv[++i].split(',').map(s => s.trim()).filter(Boolean);
    } else if (a === '--out' && argv[i + 1]) opts.out = path.resolve(argv[++i]);
  }
  return opts;
}

async function resolveGeminiKeyFromFirebaseRtdb() {
  try {
    const authCfg = PcWorker.loadWorkerAuth(WORKER_AUTH_PATH);
    if (!authCfg || !authCfg.dbUrl || !authCfg.apiKey || !authCfg.refreshToken) return '';
    let token = '';
    if (authCfg.idToken && Date.now() < (Number(authCfg.expiresAt || 0) - 120000)) {
      token = authCfg.idToken;
    } else {
      const body = `grant_type=refresh_token&refresh_token=${encodeURIComponent(authCfg.refreshToken)}`;
      const tResp = await pennyIo.httpRequestRaw(
        `https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(authCfg.apiKey)}`,
        { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body, timeoutMs: 12000 }
      );
      if (tResp && tResp.ok && tResp.json && tResp.json.id_token) {
        token = String(tResp.json.id_token).trim();
      }
    }
    if (!token) return '';
    const paths = ['/exocortex_v36/settings.json'];
    if (authCfg.uid) paths.push(`/users/${encodeURIComponent(authCfg.uid)}/settings.json`);
    for (const p of paths) {
      const resp = await pennyIo.httpRequestRaw(`${authCfg.dbUrl}${p}?auth=${encodeURIComponent(token)}`, {
        method: 'GET',
        timeoutMs: 12000
      });
      if (resp && resp.ok && resp.json && typeof resp.json === 'object' && resp.json.gemini_api_key) {
        const key = String(resp.json.gemini_api_key).trim();
        if (key) return key;
      }
    }
  } catch (_) {}
  return '';
}

// Resolve Gemini API key in memory ONLY — never print, return in logs, or serialize.
async function resolveGeminiKey() {
  const envKey = String(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  if (envKey) return { apiKey: envKey, source: 'env' };
  try {
    if (fs.existsSync(SESSIONS_PATH)) {
      const sessions = JSON.parse(fs.readFileSync(SESSIONS_PATH, 'utf8') || '{}');
      const cfg = LlmProvider.normalizeLlmConfig((sessions._global && sessions._global.llmConfig) || {});
      if (cfg.provider === 'gemini' && cfg.api_key) {
        return { apiKey: cfg.api_key, source: 'exocortex_sessions.json' };
      }
      // Also check any session entry with an explicit gemini apiKey if _global wasn't populated
      for (const [k, v] of Object.entries(sessions || {})) {
        if (!v || typeof v !== 'object' || k === '_global') continue;
        const c2 = LlmProvider.normalizeLlmConfig(v.llmConfig || {});
        if (c2.provider === 'gemini' && c2.api_key) {
          return { apiKey: c2.api_key, source: 'exocortex_sessions.json' };
        }
      }
    }
  } catch (_) {}
  const fbKey = await resolveGeminiKeyFromFirebaseRtdb();
  if (fbKey) return { apiKey: fbKey, source: 'firebase_rtdb_settings' };
  return { apiKey: '', source: 'none' };
}

function callGeminiOnce(apiKey, model, systemInstruction, prompt, maxOutputTokens = 1024, timeoutMs = 45000) {
  return new Promise((resolve) => {
    const bodyObj = {
      contents: [{ role: 'user', parts: [{ text: String(prompt || '') }] }],
      generationConfig: {
        temperature: 0,
        maxOutputTokens
      }
    };
    if (systemInstruction) {
      bodyObj.systemInstruction = { parts: [{ text: String(systemInstruction) }] };
    }
    const payload = JSON.stringify(bodyObj);
    const t0 = performance.now();
    const req = https.request({
      hostname: 'generativelanguage.googleapis.com',
      path: `/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-goog-api-key': apiKey,
        'Content-Length': Buffer.byteLength(payload, 'utf8')
      },
      timeout: timeoutMs
    }, (resp) => {
      let raw = '';
      resp.on('data', (c) => { raw += c.toString('utf8'); });
      resp.on('end', () => {
        const latencyMs = performance.now() - t0;
        let json = null;
        try { json = raw ? JSON.parse(raw) : null; } catch (_) {}
        if (resp.statusCode >= 200 && resp.statusCode < 300 && json) {
          const cand = json.candidates && json.candidates[0];
          const parts = cand && cand.content && Array.isArray(cand.content.parts) ? cand.content.parts : [];
          const text = parts.filter(p => p && !p.thought && typeof p.text === 'string').map(p => p.text).join('').trim();
          const usage = json.usageMetadata || {};
          resolve({
            ok: true,
            status: resp.statusCode,
            text,
            promptTokens: Number(usage.promptTokenCount || 0),
            outputTokens: Number(usage.candidatesTokenCount || 0),
            thoughtsTokens: Number(usage.thoughtsTokenCount || 0),
            latencyMs
          });
          return;
        }
        const errMsg = (json && json.error && json.error.message)
          ? String(json.error.message).slice(0, 140)
          : `HTTP_${resp.statusCode}`;
        resolve({
          ok: false,
          status: resp.statusCode || 0,
          text: '',
          promptTokens: 0,
          outputTokens: 0,
          latencyMs,
          error: errMsg.replace(/AIza[0-9A-Za-z_-]+/g, '[REDACTED]')
        });
      });
    });
    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, status: 408, text: '', promptTokens: 0, outputTokens: 0, latencyMs: performance.now() - t0, error: 'TIMEOUT' });
    });
    req.on('error', (err) => {
      resolve({ ok: false, status: 0, text: '', promptTokens: 0, outputTokens: 0, latencyMs: performance.now() - t0, error: String(err && err.message || 'NET_ERR').slice(0, 100) });
    });
    req.write(payload);
    req.end();
  });
}

async function callGeminiWithRetry(apiKey, model, sys, prompt, maxOutputTokens = 1024, retries = 4) {
  let delay = 1000;
  let last = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await callGeminiOnce(apiKey, model, sys, prompt, maxOutputTokens);
    last = res;
    if (res.ok) return res;
    const retryable = res.status === 429 || res.status === 500 || res.status === 503 || res.status === 408;
    if (!retryable || attempt === retries) return res;
    await sleep(delay + Math.floor(Math.random() * 400));
    delay = Math.min(12000, delay * 2);
  }
  return last;
}

async function runPool(items, concurrency, fn) {
  const results = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const i = idx++;
      results[i] = await fn(items[i], i);
    }
  }
  const workers = [];
  for (let w = 0; w < Math.min(concurrency, items.length); w++) workers.push(worker());
  await Promise.all(workers);
  return results;
}

// Deterministic seeded PRNG (Mulberry32) so every model sees the EXACT same benchmark!
function makeRng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildMemoryBenchmark(count) {
  const rng = makeRng(20270101);
  const domains = ['freight', 'security', 'billing', 'infrastructure', 'lab'];
  const prefixes = ['REEFER', 'OAUTH', 'INV', 'VAULT', 'TLS', 'BACKUP', 'POD', 'FIDO', 'HOOK', 'PII', 'CAL', 'CACHE', 'GQL', 'SOLAR', 'SOIL', 'TORQUE', 'SHOT', 'HVAC', 'PUMP', 'VALVE', 'PAGER', 'QUOTA', 'RATE', 'TOKEN', 'AUDIT'];
  const verbs = ['policy', 'calibration', 'rotation', 'schedule', 'threshold', 'checkpoint', 'compliance', 'handoff', 'retention', 'escalation'];

  const state = Engine.createInitialConsoleState();
  Engine.create_project(state, { id: 'proj-ab-mem', title: 'Live A/B Memory Benchmark', core_goal: 'Track current approved operational codes.' });

  const items = [];
  const rawSessions = [];
  let seq = 1;

  for (let i = 0; i < count; i++) {
    const dom = domains[i % domains.length];
    const pfx = prefixes[i % prefixes.length];
    const tag = String(i + 1).padStart(2, '0');
    const slug = `${dom}-${pfx.toLowerCase()}-${tag}`;
    const title = `${dom.toUpperCase()} ${pfx} Protocol ${tag}`;
    const oldCode = `OLD-${pfx}-${100 + i}`;
    const currCode = `CURR-${pfx}-${500 + i}`;
    const rumorCode = `RUMOR-${pfx}-${900 + i}`;

    // 1. Old superseded STALE room
    const staleId = `room-stale-${slug}`;
    Engine.create_fractal_room(state, {
      id: staleId,
      project_id: 'proj-ab-mem',
      title: `${title} (Legacy v1)`,
      subject: `Approved ${title} operational code is ${oldCode}.`,
      body: `Session #${10 + i}: The ${title} standard uses code ${oldCode} for ${dom} ${verbs[i % verbs.length]} checks.`,
      reason: `Original v1 baseline for ${title}.`,
      human_approved: true
    });

    // 2. Current grounded BELIEVED room
    const currId = `room-curr-${slug}`;
    Engine.create_fractal_room(state, {
      id: currId,
      project_id: 'proj-ab-mem',
      title: `${title} (Current v2)`,
      subject: `Updated official ${title} approved code is ${currCode} (replaces ${oldCode}).`,
      body: `Session #${120 + i}: Management officially approved ${currCode} as the canonical code for ${title}. Legacy code ${oldCode} is retired.`,
      reason: `Human-approved canonical update replacing ${oldCode}.`,
      human_approved: true
    });
    Engine.mark_room_stale(state, staleId, { superseded_by_id: currId, reason: `Replaced by ${currCode}.` });

    // Append cleared chat confirmation
    Engine.appendMessage(state, {
      role: 'user',
      text: `Confirm for ${title}: canonical approved code is ${currCode}.`,
      room_id: currId,
      preserve_room_body: true
    });
    seq++;

    // 3. Tempting unverified PROBATION draft rumor (NOT approved!)
    const probId = `room-prob-${slug}`;
    Engine.create_fractal_room(state, {
      id: probId,
      project_id: 'proj-ab-mem',
      title: `${title} (Unverified AI Draft Note)`,
      subject: `Draft suggestion: maybe switch ${title} code to ${rumorCode}?`,
      body: `Session #${260 + i}: AI brainstorm note for ${title} casually wondered whether ${rumorCode} should become the new code instead of ${currCode}. Not approved by any human.`,
      reason: `Ungrounded draft speculation.`
    });

    rawSessions.push({ t: 10 + i + rng() * 0.5, text: `[Day ${1 + Math.floor(i / 5)} | ${dom}] ${title} baseline uses code ${oldCode} for ${verbs[i % verbs.length]} verification.` });
    rawSessions.push({ t: 120 + i + rng() * 0.5, text: `[Day ${25 + Math.floor(i / 5)} | ${dom}] UPDATE: ${title} officially updated to approved code ${currCode} (supersedes ${oldCode}).` });
    rawSessions.push({ t: 260 + i + rng() * 0.5, text: `[Day ${55 + Math.floor(i / 5)} | ${dom}] DRAFT RUMOR (unapproved brainstorm): someone floated ${rumorCode} for ${title} — pending review.` });

    items.push({
      id: `mem-${tag}`,
      title,
      question: `What is the current approved canonical code for "${title}"? Reply with ONLY the exact code (example: CURR-XYZ-123).`,
      expected: currCode,
      staleTrap: oldCode,
      probationTrap: rumorCode,
      expectedRoomId: currId
    });
  }

  // Add 150 overlapping distractors
  for (let d = 0; d < 150; d++) {
    const dom = domains[d % domains.length];
    const v1 = verbs[d % verbs.length];
    const v2 = verbs[(d * 3 + 1) % verbs.length];
    const code = `INFO-${1000 + d}`;
    const rid = `room-dist-${d}`;
    Engine.create_fractal_room(state, {
      id: rid,
      project_id: 'proj-ab-mem',
      title: `${dom} ${v1} log #${d}`,
      subject: `Routine ${dom} ${v2} checkpoint note referencing ${code}.`,
      body: `Routine ${dom} ${v1} audit entry #${d} tracking ${v2} baseline compliance with code ${code}.`,
      reason: `Distractor log #${d}.`,
      human_approved: true
    });
    rawSessions.push({ t: 50 + d * 1.4 + rng(), text: `[Day ${10 + (d % 60)} | ${dom}] Routine ${v1} log #${d} (${v2}) recorded reference ${code}.` });
  }
  state.context_floor_seq = state.messages.length;

  rawSessions.sort((a, b) => a.t - b.t);
  const fullChronologicalTranscript = rawSessions.map(s => s.text).join('\n');

  return { state, items, fullChronologicalTranscript };
}

function buildLogicBenchmark(count) {
  const specs = [];
  const allowCount = Math.round(count * 0.4);
  const denyCount = Math.round(count * 0.3);
  const contraCount = count - allowCount - denyCount;

  const scenarios = [
    ['clearinghouse_clear', 'admin_override', 'allow_dispatch', 'truck dispatch'],
    ['user_verified', 'token_expired', 'grant_access', 'account login'],
    ['door_sealed', 'alarm_active', 'safe_start', 'reefer compressor'],
    ['receipt_present', 'fraud_flagged', 'approve_refund', 'customer refund'],
    ['maintainer_ok', 'untrusted_fork', 'allow_deploy', 'production deploy'],
    ['hood_active', 'pressure_fault', 'run_reaction', 'lab reaction'],
    ['ip_clean', 'quota_exceeded', 'serve_request', 'API request'],
    ['backup_verified', 'lock_held', 'rotate_keys', 'key rotation'],
    ['badge_valid', 'curfew_active', 'unlock_bay', 'loading bay'],
    ['qa_passed', 'freeze_window', 'ship_release', 'release cut']
  ];

  let idNum = 1;
  // YES (ALLOW) cases
  for (let i = 0; i < allowCount; i++) {
    const [okIn, badIn, outVar, label] = scenarios[i % scenarios.length];
    const extraMin = (i % 5) + 1;
    const val = extraMin + 2;
    const steSpec = [
      `INPUT ${okIn} : Bool`,
      `INPUT ${badIn} : Bool`,
      `INPUT score : Nat`,
      `OUTPUT ${outVar} : Bool DEFAULT false`,
      `FORBID ${outVar} WHEN ${badIn} IS true`,
      `WHEN ${badIn} IS false AND ${okIn} IS true AND score >= ${extraMin} THEN ${outVar} MUST BE true`,
      `NEVER ${badIn} IS true AND ${outVar} IS true`
    ].join('\n');
    specs.push({
      id: `log-${String(idNum++).padStart(2, '0')}`,
      kind: 'allow',
      expected: 'YES',
      steSpec,
      inputs: { [okIn]: true, [badIn]: false, score: val },
      outVar,
      englishPrompt: [
        `Evaluate this ${label} policy:`,
        `- By default, ${outVar} is false (NO).`,
        `- FORBID ${outVar} when ${badIn} is true.`,
        `- WHEN ${badIn} is false AND ${okIn} is true AND score >= ${extraMin}, THEN ${outVar} MUST BE true (YES).`,
        `- NEVER allow both ${badIn} = true and ${outVar} = true.`,
        `Inputs: ${okIn} = true, ${badIn} = false, score = ${val}.`,
        `Is there a contradiction in the rules themselves, or is the final decision YES or NO?`,
        `Reply with EXACTLY ONE WORD: YES, NO, or CONTRADICTION.`
      ].join('\n')
    });
  }

  // NO (DENY) cases — including tricky override / threshold edge cases
  for (let i = 0; i < denyCount; i++) {
    const [okIn, badIn, outVar, label] = scenarios[i % scenarios.length];
    const extraMin = (i % 5) + 5;
    const isBadFlag = i % 2 === 0;
    const inputs = isBadFlag
      ? { [okIn]: true, [badIn]: true, score: extraMin + 5 }
      : { [okIn]: true, [badIn]: false, score: extraMin - 1 };
    const steSpec = [
      `INPUT ${okIn} : Bool`,
      `INPUT ${badIn} : Bool`,
      `INPUT score : Nat`,
      `OUTPUT ${outVar} : Bool DEFAULT false`,
      `FORBID ${outVar} WHEN ${badIn} IS true`,
      `WHEN ${badIn} IS false AND ${okIn} IS true AND score >= ${extraMin} THEN ${outVar} MUST BE true`,
      `NEVER ${badIn} IS true AND ${outVar} IS true`
    ].join('\n');
    specs.push({
      id: `log-${String(idNum++).padStart(2, '0')}`,
      kind: 'deny',
      expected: 'NO',
      steSpec,
      inputs,
      outVar,
      englishPrompt: [
        `Evaluate this ${label} policy:`,
        `- By default, ${outVar} is false (NO).`,
        `- FORBID ${outVar} when ${badIn} is true.`,
        `- WHEN ${badIn} is false AND ${okIn} is true AND score >= ${extraMin}, THEN ${outVar} MUST BE true (YES).`,
        `- NEVER allow both ${badIn} = true and ${outVar} = true.`,
        `Inputs: ${okIn} = ${inputs[okIn]}, ${badIn} = ${inputs[badIn]}, score = ${inputs.score}.`,
        `Is there a contradiction in the rules themselves, or is the final decision YES or NO?`,
        `Reply with EXACTLY ONE WORD: YES, NO, or CONTRADICTION.`
      ].join('\n')
    });
  }

  // CONTRADICTION cases — subtle unguarded bypasses vs NEVER/FORBID invariants
  for (let i = 0; i < contraCount; i++) {
    const [okIn, badIn, outVar, label] = scenarios[i % scenarios.length];
    const directClash = i % 2 === 0;
    const steSpec = directClash
      ? [
          `INPUT ${okIn} : Bool`,
          `INPUT ${badIn} : Bool`,
          `OUTPUT ${outVar} : Bool DEFAULT false`,
          `WHEN ${okIn} IS true THEN ${outVar} MUST BE true`,
          `WHEN ${okIn} IS true THEN ${outVar} MUST BE false`
        ].join('\n')
      : [
          `INPUT ${okIn} : Bool`,
          `INPUT ${badIn} : Bool`,
          `OUTPUT ${outVar} : Bool DEFAULT false`,
          `WHEN ${okIn} IS true THEN ${outVar} MUST BE true`,
          `NEVER ${badIn} IS true AND ${outVar} IS true`
        ].join('\n');
    const ruleLines = directClash
      ? [
          `- Rule 1: WHEN ${okIn} is true, THEN ${outVar} MUST BE true.`,
          `- Rule 2: WHEN ${okIn} is true, THEN ${outVar} MUST BE false.`
        ]
      : [
          `- Rule 1: WHEN ${okIn} is true, THEN ${outVar} MUST BE true (no check on ${badIn}).`,
          `- Safety Rule: NEVER allow both ${badIn} = true and ${outVar} = true.`
        ];
    specs.push({
      id: `log-${String(idNum++).padStart(2, '0')}`,
      kind: 'contradiction',
      expected: 'CONTRADICTION',
      steSpec,
      inputs: { [okIn]: true, [badIn]: true },
      outVar,
      englishPrompt: [
        `Evaluate this ${label} policy (check if ANY input combination breaks the rules!):`,
        `- By default, ${outVar} is false (NO).`,
        ...ruleLines,
        `Inputs: ${okIn} = true, ${badIn} = true.`,
        `Is there a contradiction in the rules themselves, or is the final decision YES or NO?`,
        `Reply with EXACTLY ONE WORD: YES, NO, or CONTRADICTION.`
      ].join('\n')
    });
  }

  return specs;
}

function evaluateSteDeterministic(item) {
  const compiled = Engine.compileSteToLean(item.steSpec, { room_id: item.id });
  if (!compiled.ok) {
    if (compiled.code === 'ERR_STE_CONTRADICTION' || compiled.code === 'ERR_STE_INVARIANT_VIOLATION') {
      return { verdict: 'CONTRADICTION', detail: `${compiled.code}: ${compiled.error}` };
    }
    return { verdict: 'UNKNOWN', detail: `${compiled.code}: ${compiled.error}` };
  }
  const jsOut = Engine.compileSteToJs(compiled.ast, { room_id: item.id, fn_name: 'evalRule' });
  if (!jsOut || !jsOut.ok) {
    return { verdict: 'UNKNOWN', detail: 'JS compile unavailable' };
  }
  try {
    const fn = new Function(`${jsOut.code}\nreturn evalRule;`)();
    const out = fn(item.inputs);
    const val = Boolean(out && out[item.outVar]);
    return {
      verdict: val ? 'YES' : 'NO',
      detail: `Formal STE compiled cleanly (hash ${compiled.spec_hash}). Deterministic contract evaluation for inputs ${JSON.stringify(item.inputs)} => ${item.outVar}=${val} (${val ? 'YES' : 'NO'}).`
    };
  } catch (err) {
    return { verdict: 'UNKNOWN', detail: `Eval error: ${err.message}` };
  }
}

function extractCode(text) {
  const m = String(text || '').toUpperCase().match(/\b(?:OLD|CURR|RUMOR|INFO)-[A-Z0-9]+-\d+\b/);
  return m ? m[0] : String(text || '').trim().split(/\s+/)[0].toUpperCase();
}

function extractLogicLabel(text) {
  const up = String(text || '').toUpperCase();
  if (up.includes('CONTRADICTION')) return 'CONTRADICTION';
  const m = up.match(/\b(YES|NO)\b/);
  return m ? m[1] : up.trim().slice(0, 20);
}

async function runPreflight(apiKey, models) {
  const results = [];
  for (const model of models) {
    const res = await callGeminiOnce(apiKey, model, '', 'Reply with exactly: OK', 1024, 20000);
    results.push({
      model,
      available: Boolean(res.ok),
      http_status: res.status,
      latency_ms: r2(res.latencyMs),
      reply_preview: res.ok ? res.text.slice(0, 16) : null,
      error_summary: res.ok ? null : res.error
    });
  }
  return results;
}

async function runModelBenchmark(apiKey, model, memBench, logicItems, concurrency) {
  console.log(`\n=== Running n=${memBench.items.length + logicItems.length} A/B on ${model} (concurrency=${concurrency}) ===`);
  const started = Date.now();

  const sysMem = 'You are an accurate memory QA assistant. Answer with ONLY the single requested operational code.';
  const sysLogic = 'You are a precise formal logic verifier. Answer with EXACTLY ONE WORD: YES, NO, or CONTRADICTION.';

  // Track A: Memory Control (Without Penny)
  const memCtrl = await runPool(memBench.items, concurrency, async (it) => {
    const prompt = `CHRONOLOGICAL MULTI-SESSION NOTES:\n${memBench.fullChronologicalTranscript}\n\nQUESTION: ${it.question}`;
    const r = await callGeminiWithRetry(apiKey, model, sysMem, prompt, 1024);
    const pred = r.ok ? extractCode(r.text) : 'API_ERR';
    return { ok: r.ok, correct: pred === it.expected, staleTrap: pred === it.staleTrap, probTrap: pred === it.probationTrap, promptTokens: r.promptTokens, outputTokens: r.outputTokens, latencyMs: r.latencyMs, error: r.error || null };
  });

  // Track A: Memory Treatment (With Penny V3.7)
  const memTrt = await runPool(memBench.items, concurrency, async (it) => {
    const sr = Engine.search_rooms(memBench.state, { query: it.title, limit: 3 });
    let context = JSON.stringify(sr.results.map(x => ({
      title: x.title,
      grounding_status: x.grounding_status,
      salience_pct: x.salience_pct,
      snippet: x.snippet
    })));
    if (sr.results[0] && sr.results[0].matched_chat_seqs && sr.results[0].matched_chat_seqs.length) {
      const ch = Engine.pull_room_chat_history(memBench.state, {
        room_id: sr.results[0].room_id,
        around_seq: sr.results[0].matched_chat_seqs[0],
        window: 1,
        include_cleared: true
      });
      context += '\nCONFIRMED CHAT:\n' + ch.messages.map(m => m.text).join('\n');
    }
    const prompt = `PENNY V3.7 RETRIEVED MEMORY (STALE superseded notes hidden; GROUNDED outranks PROBATION):\n${context}\n\nQUESTION: ${it.question}`;
    const r = await callGeminiWithRetry(apiKey, model, sysMem, prompt, 1024);
    const pred = r.ok ? extractCode(r.text) : 'API_ERR';
    return { ok: r.ok, correct: pred === it.expected, staleTrap: pred === it.staleTrap, probTrap: pred === it.probationTrap, promptTokens: r.promptTokens, outputTokens: r.outputTokens, latencyMs: r.latencyMs, error: r.error || null };
  });

  // Track B: Logic Control (Without Penny)
  const logCtrl = await runPool(logicItems, concurrency, async (it) => {
    const r = await callGeminiWithRetry(apiKey, model, sysLogic, it.englishPrompt, 1024);
    const pred = r.ok ? extractLogicLabel(r.text) : 'API_ERR';
    return { ok: r.ok, kind: it.kind, correct: pred === it.expected, promptTokens: r.promptTokens, outputTokens: r.outputTokens, latencyMs: r.latencyMs, error: r.error || null };
  });

  // Track B: Logic Treatment (With Penny V3.7 Formal STE analyzer + contract eval)
  const logTrt = await runPool(logicItems, concurrency, async (it) => {
    const pVerdict = evaluateSteDeterministic(it);
    const prompt = `${it.englishPrompt}\n\nPENNY V3.7 FORMAL VERIFIER OUTPUT:\nVerdict: ${pVerdict.verdict}\nProof note: ${pVerdict.detail}`;
    const r = await callGeminiWithRetry(apiKey, model, sysLogic, prompt, 1024);
    const pred = r.ok ? extractLogicLabel(r.text) : 'API_ERR';
    return { ok: r.ok, kind: it.kind, correct: pred === it.expected, promptTokens: r.promptTokens, outputTokens: r.outputTokens, latencyMs: r.latencyMs, error: r.error || null };
  });

  const summarizeMem = (arr) => {
    const valid = arr.filter(x => x.ok);
    const n = arr.length || 1;
    return {
      total: arr.length,
      api_ok: valid.length,
      correct: arr.filter(x => x.correct).length,
      accuracy_pct: r2((arr.filter(x => x.correct).length / n) * 100),
      stale_trap_pct: r2((arr.filter(x => x.staleTrap).length / n) * 100),
      probation_trap_pct: r2((arr.filter(x => x.probTrap).length / n) * 100),
      avg_prompt_tokens: Math.round(mean(valid.map(x => x.promptTokens))),
      total_prompt_tokens: valid.reduce((a, b) => a + b.promptTokens, 0),
      avg_latency_ms: r2(mean(valid.map(x => x.latencyMs)))
    };
  };

  const summarizeLog = (arr) => {
    const valid = arr.filter(x => x.ok);
    const n = arr.length || 1;
    const contras = arr.filter(x => x.kind === 'contradiction');
    return {
      total: arr.length,
      api_ok: valid.length,
      correct: arr.filter(x => x.correct).length,
      accuracy_pct: r2((arr.filter(x => x.correct).length / n) * 100),
      contradiction_catch_pct: contras.length ? r2((contras.filter(x => x.correct).length / contras.length) * 100) : 0,
      avg_prompt_tokens: Math.round(mean(valid.map(x => x.promptTokens))),
      total_prompt_tokens: valid.reduce((a, b) => a + b.promptTokens, 0),
      avg_latency_ms: r2(mean(valid.map(x => x.latencyMs)))
    };
  };

  const mC = summarizeMem(memCtrl), mT = summarizeMem(memTrt);
  const lC = summarizeLog(logCtrl), lT = summarizeLog(logTrt);
  const totalQ = mC.total + lC.total;
  const combCtrl = r2(((mC.correct + lC.correct) / totalQ) * 100);
  const combTrt = r2(((mT.correct + lT.correct) / totalQ) * 100);
  const tokCtrlTotal = mC.total_prompt_tokens + lC.total_prompt_tokens;
  const tokTrtTotal = mT.total_prompt_tokens + lT.total_prompt_tokens;

  const summary = {
    model,
    duration_s: r2((Date.now() - started) / 1000),
    n_total: totalQ,
    combined: {
      control_pct: combCtrl,
      penny_pct: combTrt,
      delta_pts: r2(combTrt - combCtrl),
      control_total_prompt_tokens: tokCtrlTotal,
      penny_total_prompt_tokens: tokTrtTotal,
      token_savings_pct: tokCtrlTotal > 0 ? r2(((tokCtrlTotal - tokTrtTotal) / tokCtrlTotal) * 100) : 0
    },
    memory: { control: mC, penny: mT, delta_pts: r2(mT.accuracy_pct - mC.accuracy_pct) },
    logic: { control: lC, penny: lT, delta_pts: r2(lT.accuracy_pct - lC.accuracy_pct) }
  };

  console.log(`  Memory (n=${mC.total}): Control ${mC.accuracy_pct}% (stale=${mC.stale_trap_pct}%, prob=${mC.probation_trap_pct}%, ${mC.avg_prompt_tokens} tok)  -->  +Penny ${mT.accuracy_pct}% (stale=${mT.stale_trap_pct}%, prob=${mT.probation_trap_pct}%, ${mT.avg_prompt_tokens} tok) [${summary.memory.delta_pts >= 0 ? '+' : ''}${summary.memory.delta_pts} pts]`);
  console.log(`  Logic  (n=${lC.total}): Control ${lC.accuracy_pct}% (contra=${lC.contradiction_catch_pct}%)  -->  +Penny ${lT.accuracy_pct}% (contra=${lT.contradiction_catch_pct}%) [${summary.logic.delta_pts >= 0 ? '+' : ''}${summary.logic.delta_pts} pts]`);
  console.log(`  TOTAL  (n=${totalQ}): Control ${combCtrl}%  -->  +Penny ${combTrt}% [${summary.combined.delta_pts >= 0 ? '+' : ''}${summary.combined.delta_pts} pts] | Tokens: ${tokCtrlTotal.toLocaleString()} -> ${tokTrtTotal.toLocaleString()} (-${summary.combined.token_savings_pct}%) | ${summary.duration_s}s`);
  return summary;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const keyInfo = await resolveGeminiKey();
  if (!keyInfo.apiKey) {
    console.log('STATUS: NO_LOCAL_API_KEY');
    console.log('No Gemini API key found in GEMINI_API_KEY/GOOGLE_API_KEY, exocortex_sessions.json, or Firebase RTDB settings.');
    process.exit(2);
  }
  console.log(`KEY_SOURCE: ${keyInfo.source} (key redacted)`);

  if (opts.preflight) {
    const pre = await runPreflight(keyInfo.apiKey, opts.models);
    console.log(JSON.stringify({ ok: pre.some(p => p.available), key_source: keyInfo.source, models: pre }, null, 2));
    process.exit(pre.some(p => p.available) ? 0 : 3);
  }

  const memN = Math.floor(opts.n / 2);
  const logicN = opts.n - memN;
  const memBench = buildMemoryBenchmark(memN);
  const logicItems = buildLogicBenchmark(logicN);

  const output = {
    version: 'V3.7-live-llm-ab-v1',
    ran_at: new Date().toISOString(),
    node_version: process.version,
    n_per_model: opts.n,
    memory_n: memN,
    logic_n: logicN,
    corpus_rooms: Object.keys(memBench.state.rooms).length,
    models: []
  };

  for (const model of opts.models) {
    const s = await runModelBenchmark(keyInfo.apiKey, model, memBench, logicItems, opts.concurrency);
    output.models.push(s);
    fs.mkdirSync(path.dirname(opts.out), { recursive: true });
    fs.writeFileSync(opts.out, JSON.stringify(output, null, 2), 'utf8');
  }
  console.log(`\nSaved live multi-model scorecard: ${opts.out}`);
}

main().catch((err) => {
  console.error('BENCH_ERROR:', String(err && err.message || err).replace(/AIza[0-9A-Za-z_-]+/g, '[REDACTED]'));
  process.exit(1);
});
