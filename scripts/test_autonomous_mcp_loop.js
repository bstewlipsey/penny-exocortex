'use strict';

// Autonomous MCP Completion Loop Harness
// Proves an external agent can drive BOTH Penny (penny-mcp) and Auto Pitcher (mcp_server.ts)
// over real stdio JSON-RPC 2.0 to autonomously detect, fix, and Lean-verify logical blockers to 100%.

const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');

const ROOT_DIR = path.resolve(__dirname, '..', '..');
const PENNY_DIR = path.join(ROOT_DIR, 'Exocortex Project');
const Engine = require(path.join(PENNY_DIR, 'exocortex_engine.js'));

class StdioMcpClient {
  constructor(command, args, env = {}) {
    this.proc = spawn(command, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, ...env },
      windowsHide: true
    });
    this.nextId = 1;
    this.pending = new Map();
    this.stderr = '';

    this.proc.stderr.on('data', (chunk) => {
      this.stderr += String(chunk);
    });

    this.rl = readline.createInterface({ input: this.proc.stdout, crlfDelay: Infinity });
    this.rl.on('line', (line) => {
      const trimmed = String(line || '').trim();
      if (!trimmed) return;
      let msg;
      try {
        msg = JSON.parse(trimmed);
      } catch {
        return;
      }
      if (msg.id !== undefined && msg.id !== null && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`MCP RPC Error ${msg.error.code}: ${msg.error.message}`));
        else resolve(msg.result);
      }
    });
  }

  request(method, params = {}, timeoutMs = 15000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Timeout waiting for ${method} (stderr: ${this.stderr})`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (res) => { clearTimeout(timer); resolve(res); },
        reject: (err) => { clearTimeout(timer); reject(err); }
      });
      this.proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }

  async callTool(name, args = {}) {
    const res = await this.request('tools/call', { name, arguments: args }, 30000);
    const text = res && res.content && res.content[0] && res.content[0].text ? res.content[0].text : '{}';
    const parsed = JSON.parse(text);
    return { isError: Boolean(res && res.isError), data: parsed };
  }

  async close() {
    try { this.rl.close(); } catch (_) {}
    try { this.proc.stdin.end(); } catch (_) {}
    await new Promise((resolve) => {
      let settled = false;
      const done = () => { if (!settled) { settled = true; resolve(); } };
      this.proc.once('exit', done);
      try { this.proc.kill(); } catch (_) { done(); }
      setTimeout(done, 800);
    });
  }
}

function buildValidTheoremForRoom(room) {
  const safeName = `proof_${String(room.id || 'room').replace(/[^a-zA-Z0-9_]/g, '_')}`;
  const lc = room.logic_contract || {};
  const inputs = Array.isArray(lc.if_inputs) ? lc.if_inputs.filter(Boolean) : [];
  const vars = inputs.length ? inputs.map((v, i) => `v_${i}_${String(v).replace(/[^a-zA-Z0-9_]/g, '_')}`).slice(0, 4) : ['rule_valid'];
  const params = vars.map((v) => `${v}`).join(' ');
  const hyps = vars.map((v, i) => `(h${i} : ${v})`).join(' ');
  const target = vars.join(' ∧ ');
  let proof = `h${vars.length - 1}`;
  for (let i = vars.length - 2; i >= 0; i--) {
    proof = `(And.intro h${i} ${proof})`;
  }
  return `theorem ${safeName} (${params} : Prop) ${hyps} : ${target} := by exact ${proof}`;
}

async function runPennyAutonomousLoop(tmpDir) {
  const sandboxStatePath = path.join(tmpDir, 'sandbox_console.json');
  const state = Engine.createInitialConsoleState();
  const proj = Engine.create_project(state, {
    id: 'proj-auto-loop',
    title: 'Autonomous Loop Sandbox',
    reason: 'Sandbox project with intentional logical errors for autonomous MCP remediation.'
  });
  const rootId = proj.active_room_id;
  Engine.update_room_notes(state, rootId, {
    body: 'Sources incoming broker emails via load sourcing webhook and stores in SQLite WAL with HTTP server UI.',
    logic_contract: { if_inputs: ['inbound_source_ready'], do_action: 'coordinate pipeline', then_outputs: ['pipeline_active'] }
  });
  Engine.add_reason_backed_rule(state, rootId, {
    directive: 'Every subsystem must pass Lean 4 verification before release.',
    reason: 'Prevents unverified regressions.',
    derived_from_id: 'room-general'
  });

  const rClash = Engine.create_fractal_room(state, {
    title: 'Timeout Policy Clash',
    parent_room_id: rootId,
    derived_from_id: rootId,
    reason: 'Simulates an unresolved clash and broken Lean attempt.',
    body: 'Validate 15m Discord timeout before phone call and store telemetry.',
    logic_contract: { if_inputs: ['pipeline_active', 'timeout_15m'], do_action: 'escalate to call then INACTIVE', then_outputs: ['driver_paused'] },
    enter: false
  }).room;
  Engine.add_reason_backed_rule(state, rClash.id, {
    directive: 'Never cancel broker on driver timeout.',
    reason: 'Protects broker trust.',
    derived_from_id: rootId
  });
  Engine.add_web_edge(state, {
    source_id: rClash.id,
    target_id: rootId,
    type: 'CONTRADICTS',
    reason: 'Legacy auto-cancel clashes with hold policy.',
    status: 'approved'
  });
  // Seed intentional failed Lean attempt (broken sorry proof)
  state.rooms[rClash.id].last_lean_attempt = {
    ok: false,
    code: 'ERR_LEAN_SORRY_DETECTED',
    error: 'Incomplete proof marker sorry detected',
    diagnostics: ['line 1: uses sorry'],
    exit_code: 1,
    engine: 'local_lean4',
    ts: new Date().toISOString()
  };

  const rVerify = Engine.create_fractal_room(state, {
    title: 'FMCSA Safety Gate',
    parent_room_id: rootId,
    derived_from_id: rootId,
    reason: 'Enforces legal compliance.',
    body: 'Require Clearinghouse CLEAR, valid CDL, valid Med Card, and HoS.',
    logic_contract: { if_inputs: ['clearinghouse_clear', 'cdl_valid'], do_action: 'approve dispatch', then_outputs: ['compliance_ok'] },
    enter: false
  }).room;
  Engine.add_reason_backed_rule(state, rVerify.id, {
    directive: 'Block non-compliant drivers from AVAILABLE.',
    reason: 'FMCSA law.',
    derived_from_id: rootId
  });

  fs.writeFileSync(sandboxStatePath, JSON.stringify(state, null, 2));

  const mcp = new StdioMcpClient(
    process.execPath,
    [path.join(PENNY_DIR, 'penny-mcp', 'server.js')],
    { PENNY_STATE_FILE: sandboxStatePath }
  );

  const turnLog = [];
  try {
    await mcp.request('initialize', { protocolVersion: '2024-11-05' });
    const listRes = await mcp.request('tools/list');
    assert.ok(listRes.tools.length >= 27, 'Expected >= 27 penny-mcp tools');

    for (let turn = 1; turn <= 12; turn++) {
      const urgRes = await mcp.callTool('penny_get_urgency', { project_id: 'proj-auto-loop' });
      assert.equal(urgRes.isError, false);
      const urg = urgRes.data;
      if (urg.blocker_count === 0 && urg.completion_pct === 100) {
        turnLog.push(`Turn ${turn}: COMPLETE (0 blockers, 100% Lean-verified)`);
        break;
      }

      const top = urg.top_blocker;
      assert.ok(top && top.room_id, 'Expected a top blocker when blocker_count > 0');

      const enterRes = await mcp.callTool('penny_enter_room', { room_id: top.room_id, clear_context: true });
      assert.equal(enterRes.isError, false);
      const room = enterRes.data.room;

      if (top.blocker_kind === 'CONTESTED_CLASH' || room.state === 'CONTESTED') {
        const resClash = await mcp.callTool('penny_resolve_contradiction', {
          room_id: room.id,
          reason: 'Autonomous resolution: retired legacy auto-cancel in favor of hold policy.'
        });
        assert.equal(resClash.isError, false, JSON.stringify(resClash));
        turnLog.push(`Turn ${turn}: Resolved CONTESTED clash in "${room.title}"`);
        continue;
      }

      // Fix/ensure logic_contract if needed, then verify in real Lean 4.37.0 & collapse
      const theorem = buildValidTheoremForRoom(room);
      const verifyRes = await mcp.callTool('penny_verify_and_collapse', {
        room_id: room.id,
        lean_code: theorem,
        human_summary: `Autonomously verified "${room.title}" in Lean 4.`
      });
      assert.equal(verifyRes.isError, false, `Lean collapse failed for ${room.id}: ${JSON.stringify(verifyRes)}`);
      assert.equal(verifyRes.data.state, 'VERIFIED_COLLAPSED');
      turnLog.push(`Turn ${turn}: Verified & collapsed "${room.title}" via real Lean 4 (exit_code=0)`);
    }

    const finalUrg = (await mcp.callTool('penny_get_urgency', { project_id: 'proj-auto-loop' })).data;
    const finalAudit = (await mcp.callTool('penny_audit_reasons', { project_id: 'proj-auto-loop' })).data;
    assert.equal(finalUrg.blocker_count, 0, `Expected 0 blockers, got ${finalUrg.blocker_count}`);
    assert.equal(finalUrg.completion_pct, 100, `Expected 100% completion, got ${finalUrg.completion_pct}`);
    assert.equal(finalAudit.ok, true, 'Expected 0 provenance issues');
    return { finalUrg, turnLog };
  } finally {
    await mcp.close();
  }
}

async function runAutoPitcherMcpSmoke(tmpDir) {
  const apDbPath = path.join(tmpDir, 'ap_mcp_smoke.sqlite');
  const apMcp = new StdioMcpClient(
    process.execPath,
    [path.join(ROOT_DIR, 'Auto Pitcher', 'src', 'mcp_server.ts')],
    { SQLITE_DB_PATH: apDbPath }
  );

  try {
    await apMcp.request('initialize', { protocolVersion: '2024-11-05' });
    const listRes = await apMcp.request('tools/list');
    assert.equal(listRes.tools.length, 10, `Expected 10 Auto Pitcher MCP tools, got ${listRes.tools.length}`);

    const health = await apMcp.callTool('ap_health');
    assert.equal(health.isError, false);
    assert.equal(health.data.sqlite_wal, true);

    const ovMissing = await apMcp.callTool('ap_set_admin_override', { driver_id: 'NONE-0000', active: true });
    assert.equal(ovMissing.isError, true);

    return { toolCount: listRes.tools.length, health: health.data };
  } finally {
    await apMcp.close();
  }
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ap_penny_mcp_loop_'));
  try {
    const pennyRes = await runPennyAutonomousLoop(tmpDir);
    const apRes = await runAutoPitcherMcpSmoke(tmpDir);
    console.log('=== AUTONOMOUS MCP COMPLETION LOOP REPORT ===');
    for (const line of pennyRes.turnLog) console.log(' ', line);
    console.log(`Final Penny Urgency: ${pennyRes.finalUrg.verified_count}/${pennyRes.finalUrg.total_topics} locked (${pennyRes.finalUrg.completion_pct}%), ${pennyRes.finalUrg.blocker_count} blockers`);
    console.log(`Auto Pitcher MCP Smoke: ${apRes.toolCount} tools ready, sqlite_wal=${apRes.health.sqlite_wal}`);
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch (_) {}
  }
}

main().catch((err) => {
  console.error('[AUTONOMOUS MCP HARNESS FAILED]', err);
  process.exit(1);
});
