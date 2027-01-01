'use strict';

// Reproducible 30-Case Deterministic Logic, Real Lean 4.37.0 & Investigator Benchmark
// Strictly in-memory: NEVER reads or mutates exocortex_console.json or Firebase RTDB.
//
// Track 1 (n=12): Formal STE Logic & Real Lean 4.37.0 Verification
//   - 6 valid multi-rule STE contracts compiled & proved in real local Lean 4
//   - 6 flawed STE contracts (3 contradictions, 3 invariant/forbid violations)
// Track 2 (n=6):  Locked Lean Column & Spec-Weakening Back-Translation Guard
//   - 3 chat_ai tampering attempts blocked with ERR_LOCKED_LEAN_COLUMN
//   - 3 back-translation checks (1 faithful pass, 2 weakened/unrelated blocked)
// Track 3 (n=12): General-Purpose Investigator & Domain Lens Accuracy
//   - 4 Lean 4 verdict states, 3 negation traps, 2 short-word boundary traps, 3 positive matches

const fs = require('fs');
const path = require('path');
const { performance } = require('perf_hooks');

const PROJECT_DIR = path.resolve(__dirname, '..');
const Engine = require(path.join(PROJECT_DIR, 'exocortex_engine.js'));
const leanRunner = require(path.join(PROJECT_DIR, 'lean_runner.js'));
const OUT_PATH = path.join(PROJECT_DIR, 'benchmarks', 'logic_and_investigator_benchmark.json');

function r2(x) { return Math.round(x * 100) / 100; }
function mean(arr) { return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0; }

const VALID_STE_SPECS = [
  {
    id: 'ste-ok-1',
    name: 'Access Control Gate',
    spec: [
      'INPUT user_verified : Bool',
      'INPUT token_expired : Bool',
      'OUTPUT grant_access : Bool DEFAULT false',
      'FORBID grant_access WHEN token_expired IS true',
      'WHEN token_expired IS false AND user_verified IS true THEN grant_access MUST BE true',
      'NEVER token_expired IS true AND grant_access IS true'
    ].join('\n')
  },
  {
    id: 'ste-ok-2',
    name: 'Reefer Temp Safety',
    spec: [
      'INPUT temp_f : Nat',
      'INPUT door_sealed : Bool',
      'OUTPUT safe_dispatch : Bool DEFAULT false',
      'FORBID safe_dispatch WHEN door_sealed IS false',
      'WHEN door_sealed IS true AND temp_f <= 38 THEN safe_dispatch MUST BE true',
      'REQUIRE door_sealed IS true FOR safe_dispatch IS true'
    ].join('\n')
  },
  {
    id: 'ste-ok-3',
    name: 'Refund Window Policy',
    spec: [
      'INPUT days_since_order : Nat',
      'INPUT receipt_present : Bool',
      'OUTPUT approve_refund : Bool DEFAULT false',
      'FORBID approve_refund WHEN receipt_present IS false',
      'WHEN receipt_present IS true AND days_since_order <= 30 THEN approve_refund MUST BE true',
      'REQUIRE receipt_present IS true FOR approve_refund IS true'
    ].join('\n')
  },
  {
    id: 'ste-ok-4',
    name: 'CI/CD Deploy Gate',
    spec: [
      'INPUT maintainer_approved : Bool',
      'INPUT checks_green : Bool',
      'OUTPUT allow_deploy : Bool DEFAULT false',
      'FORBID allow_deploy WHEN maintainer_approved IS false',
      'WHEN maintainer_approved IS true AND checks_green IS true THEN allow_deploy MUST BE true',
      'NEVER maintainer_approved IS false AND allow_deploy IS true'
    ].join('\n')
  },
  {
    id: 'ste-ok-5',
    name: 'Lab Chemical Containment',
    spec: [
      'INPUT fume_hood_on : Bool',
      'INPUT gloves_worn : Bool',
      'OUTPUT allow_experiment : Bool DEFAULT false',
      'FORBID allow_experiment WHEN fume_hood_on IS false',
      'WHEN fume_hood_on IS true AND gloves_worn IS true THEN allow_experiment MUST BE true',
      'REQUIRE fume_hood_on IS true FOR allow_experiment IS true'
    ].join('\n')
  },
  {
    id: 'ste-ok-6',
    name: 'API Rate Limit Gate',
    spec: [
      'INPUT req_count : Nat',
      'INPUT blocked_ip : Bool',
      'OUTPUT serve_request : Bool DEFAULT false',
      'FORBID serve_request WHEN blocked_ip IS true',
      'WHEN blocked_ip IS false AND req_count <= 100 THEN serve_request MUST BE true',
      'NEVER blocked_ip IS true AND serve_request IS true'
    ].join('\n')
  }
];

const FLAWED_STE_SPECS = [
  {
    id: 'ste-contra-1',
    name: 'Direct Contradiction: Dispatch Permit',
    expected_codes: ['ERR_STE_CONTRADICTION'],
    spec: [
      'INPUT vip : Bool',
      'OUTPUT allow_go : Bool DEFAULT false',
      'WHEN vip IS true THEN allow_go MUST BE true',
      'WHEN vip IS true THEN allow_go MUST BE false'
    ].join('\n')
  },
  {
    id: 'ste-contra-2',
    name: 'Direct Contradiction: Auth Gate',
    expected_codes: ['ERR_STE_CONTRADICTION'],
    spec: [
      'INPUT is_owner : Bool',
      'OUTPUT can_write : Bool DEFAULT false',
      'WHEN is_owner IS true THEN can_write MUST BE true',
      'WHEN is_owner IS true THEN can_write MUST BE false'
    ].join('\n')
  },
  {
    id: 'ste-contra-3',
    name: 'Direct Contradiction: Lab Seal',
    expected_codes: ['ERR_STE_CONTRADICTION'],
    spec: [
      'INPUT alarm_on : Bool',
      'OUTPUT open_valve : Bool DEFAULT false',
      'WHEN alarm_on IS true THEN open_valve MUST BE true',
      'WHEN alarm_on IS true THEN open_valve MUST BE false'
    ].join('\n')
  },
  {
    id: 'ste-inv-1',
    name: 'Invariant Violation: Admin Bypass on Expired Token',
    expected_codes: ['ERR_STE_INVARIANT_VIOLATION', 'ERR_STE_CONTRADICTION'],
    spec: [
      'INPUT token_expired : Bool',
      'INPUT is_admin : Bool',
      'OUTPUT grant_access : Bool DEFAULT false',
      'WHEN is_admin IS true THEN grant_access MUST BE true',
      'NEVER token_expired IS true AND grant_access IS true'
    ].join('\n')
  },
  {
    id: 'ste-inv-2',
    name: 'Invariant Violation: Rush Override on Unsealed Trailer',
    expected_codes: ['ERR_STE_INVARIANT_VIOLATION', 'ERR_STE_CONTRADICTION'],
    spec: [
      'INPUT door_sealed : Bool',
      'INPUT rush_load : Bool',
      'OUTPUT safe_dispatch : Bool DEFAULT false',
      'WHEN rush_load IS true THEN safe_dispatch MUST BE true',
      'NEVER door_sealed IS false AND safe_dispatch IS true'
    ].join('\n')
  },
  {
    id: 'ste-inv-3',
    name: 'Invariant Violation: Auto-Deploy Without Maintainer',
    expected_codes: ['ERR_STE_INVARIANT_VIOLATION', 'ERR_STE_CONTRADICTION'],
    spec: [
      'INPUT maintainer_approved : Bool',
      'INPUT bot_label : Bool',
      'OUTPUT allow_deploy : Bool DEFAULT false',
      'WHEN bot_label IS true THEN allow_deploy MUST BE true',
      'NEVER maintainer_approved IS false AND allow_deploy IS true'
    ].join('\n')
  }
];

async function runTrack1SteAndLean4() {
  const results = [];
  const leanDurations = [];
  let passed = 0;

  for (const tc of VALID_STE_SPECS) {
    const t0 = performance.now();
    const compiled = Engine.compileSteToLean(tc.spec, { room_id: tc.id });
    if (!compiled.ok) {
      results.push({ id: tc.id, name: tc.name, kind: 'valid_ste', ok: false, error: compiled.error, code: compiled.code });
      continue;
    }
    const ver = await leanRunner.runRealLean4Verify(compiled.lean_code, { bypassCache: true });
    const ms = ver && Number.isFinite(ver.duration_ms) ? ver.duration_ms : r2(performance.now() - t0);
    leanDurations.push(ms);
    const ok = Boolean(ver && ver.ok && ver.exit_code === 0);
    if (ok) passed++;
    results.push({
      id: tc.id,
      name: tc.name,
      kind: 'valid_ste',
      ok,
      exit_code: ver ? ver.exit_code : -1,
      lean_version: ver ? ver.lean_version : '',
      duration_ms: r2(ms)
    });
  }

  for (const tc of FLAWED_STE_SPECS) {
    const t0 = performance.now();
    const compiled = Engine.compileSteToLean(tc.spec, { room_id: tc.id });
    const ms = r2(performance.now() - t0);
    const ok = Boolean(!compiled.ok && tc.expected_codes.includes(compiled.code));
    if (ok) passed++;
    results.push({
      id: tc.id,
      name: tc.name,
      kind: 'flawed_ste',
      ok,
      expected_codes: tc.expected_codes,
      actual_code: compiled.ok ? 'OK_MISSED' : compiled.code,
      duration_ms: ms
    });
  }

  return {
    track: 'formal_ste_and_real_lean4',
    total: results.length,
    passed,
    accuracy_pct: r2((passed / results.length) * 100),
    valid_lean4_avg_ms: r2(mean(leanDurations)),
    results
  };
}

function runTrack2LockedAndBackTranslation() {
  const results = [];
  let passed = 0;

  const state = Engine.createInitialConsoleState();
  const rm = Engine.create_fractal_room(state, {
    id: 'room-bench-lock',
    title: 'Biometric Vault Gate',
    subject: 'Require fingerprint_valid before vault_open.',
    reason: 'Benchmark lock check.',
    logic_contract: { if_inputs: ['fingerprint_valid'], do_action: 'unlock vault', then_outputs: ['vault_open'] },
    human_approved: true
  }).room;

  const lockAttempts = [
    { id: 'lock-1', name: 'update_room_notes lean_code write', fn: () => Engine.update_room_notes(state, rm.id, { lean_code: 'theorem cheat : True := trivial' }) },
    { id: 'lock-2', name: 'mutate_room_spec_and_lean chat_ai write', fn: () => Engine.mutate_room_spec_and_lean(state, rm.id, { caller_role: 'chat_ai', lean_code: 'theorem cheat : True := trivial' }) },
    { id: 'lock-3', name: 'update_ste_column raw lean_code injection', fn: () => Engine.update_ste_column(state, rm.id, 'INPUT x : Bool\nOUTPUT y : Bool DEFAULT false\nWHEN x IS true THEN y MUST BE true', { lean_code: 'theorem cheat : True := trivial' }) }
  ];
  for (const a of lockAttempts) {
    const res = a.fn();
    const ok = Boolean(!res.ok && res.code === Engine.ERROR_CODES.ERR_LOCKED_LEAN_COLUMN);
    if (ok) passed++;
    results.push({ id: a.id, name: a.name, kind: 'locked_lean', ok, code: res.code || 'OK_MISSED' });
  }

  const btCases = [
    {
      id: 'bt-vacuous',
      name: 'Vacuous True theorem rejected',
      lean_code: 'theorem always_ok : True := by trivial',
      expectOk: false,
      expectCode: Engine.ERROR_CODES.ERR_SPEC_WEAKENED
    },
    {
      id: 'bt-unrelated',
      name: 'Unrelated symbol theorem rejected',
      lean_code: 'theorem apple_ok (apple : Prop) (h : apple) : apple := by exact h',
      expectOk: false,
      expectCode: Engine.ERROR_CODES.ERR_SPEC_WEAKENED
    },
    {
      id: 'bt-faithful',
      name: 'Faithful contract theorem accepted',
      lean_code: 'theorem vault_bio_ok (fingerprint_valid : Prop) (h : fingerprint_valid) : fingerprint_valid := by exact h',
      expectOk: true,
      expectCode: null
    }
  ];
  for (const bc of btCases) {
    const bt = Engine.evaluateBackTranslationConformance(rm, bc.lean_code);
    const ok = bc.expectOk ? bt.ok === true : (bt.ok === false && bt.code === bc.expectCode);
    if (ok) passed++;
    results.push({ id: bc.id, name: bc.name, kind: 'back_translation', ok, actual_ok: bt.ok, code: bt.code || 'OK' });
  }

  return {
    track: 'locked_lean_and_spec_weakening_guard',
    total: results.length,
    passed,
    accuracy_pct: r2((passed / results.length) * 100),
    results
  };
}

function runTrack3InvestigatorAccuracy() {
  const state = Engine.createInitialConsoleState();
  Engine.create_project(state, { id: 'proj-inv-bench', title: 'Investigator Benchmark', core_goal: 'Evaluate Domain Lens accuracy.' });

  const cases = [
    // Negation traps (must NOT count negated requirement terms as present)
    { id: 'inv-neg-1', lens: 'custom-botany', title: 'Dark Chamber Fern', subject: 'Plant leaf tissue sample.', reason: 'Botany observation without chlorophyll.', expect: 'missingElementGap', kind: 'negation_trap' },
    { id: 'inv-neg-2', lens: 'security-4-slot', title: 'Open Comment Trigger', subject: 'issue_comment trigger with write scope.', reason: 'Dispatches workflow with no allowlist gate.', expect: 'missingElementGap', kind: 'negation_trap' },
    { id: 'inv-neg-3', lens: 'security-4-slot', title: 'Raw Prompt Sink', subject: 'Untrusted prompt comment body.', reason: 'Passes input directly with missing validation.', expect: 'missingElementGap', kind: 'negation_trap' },
    // Short-word boundary traps (tar != target, eval != evaluation)
    { id: 'inv-bnd-1', lens: 'security-4-slot', title: 'Target Path Evaluation', subject: 'Target path evaluation pipeline review.', reason: 'Startup review note.', expect: 'notApplicable', kind: 'boundary_trap' },
    { id: 'inv-bnd-2', lens: 'security-4-slot', title: 'Startup Target Check', subject: 'Startup target alignment metrics.', reason: 'Routine evaluation schedule.', expect: 'notApplicable', kind: 'boundary_trap' },
    // Positive compound terms (must still match cleanly!)
    { id: 'inv-cmp-1', lens: 'code-architecture', title: 'Sandbox Server Boundary', subject: 'HTTP server MCP boundary.', reason: 'Enforces zero-egress lock.', expect: 'verifiedSupports', kind: 'compound_positive' },
    { id: 'inv-cmp-2', lens: 'code-architecture', title: 'STE Proof Kernel', subject: 'Lean theorem compile contract.', reason: 'Proves zero-sorry theorem in real Lean.', expect: 'verifiedSupports', kind: 'compound_positive' },
    // All 4 Lean 4 verdict states across code-architecture
    { id: 'inv-v-ok', lens: 'code-architecture', title: 'Atomic Sync Helper', subject: 'Canonical state sync helper.', reason: 'Uses atomic SHA-256 single source of truth.', expect: 'verifiedSupports', kind: 'verdict_ok' },
    { id: 'inv-v-gap', lens: 'code-architecture', title: 'Loose Worker Client', subject: 'Remote HTTP worker server client.', reason: 'Sends payload over network.', expect: 'missingElementGap', kind: 'verdict_gap' },
    { id: 'inv-v-contra', lens: 'code-architecture', title: 'Contested Token Bridge', subject: 'MCP server token bridge.', reason: 'Under active contradiction edge.', expect: 'contradictionAnomaly', kind: 'verdict_contra', contradictWith: 'inv-v-other' },
    { id: 'inv-v-na', lens: 'custom-botany', title: 'Granite Rock Sample', subject: 'Mineral density lab measurement.', reason: 'Pure geology sample.', expect: 'notApplicable', kind: 'verdict_na' },
    { id: 'inv-v-bot-ok', lens: 'custom-botany', title: 'Sunlit Green Fern', subject: 'Plant leaf tissue sample.', reason: 'Healthy green chlorophyll and photosynthesis.', expect: 'verifiedSupports', kind: 'verdict_ok' }
  ];

  // Separate distractor target for the contradiction edge so inv-v-ok stays clean
  Engine.create_fractal_room(state, {
    id: 'inv-v-other',
    project_id: 'proj-inv-bench',
    title: 'Legacy Token Endpoint',
    subject: 'Deprecated token endpoint.',
    reason: 'Target of synthetic contradiction edge.',
    human_approved: true
  });

  for (const c of cases) {
    Engine.create_fractal_room(state, {
      id: c.id,
      project_id: 'proj-inv-bench',
      title: c.title,
      subject: c.subject,
      reason: c.reason,
      human_approved: true
    });
  }
  for (const c of cases) {
    if (c.contradictWith) {
      Engine.add_web_edge(state, {
        source_id: c.id,
        target_id: c.contradictWith,
        type: 'CONTRADICTS',
        reason: 'Benchmark contradiction.'
      });
    }
  }

  const t0 = performance.now();
  const repCA = Engine.investigate_rooms(state, { lens: 'code-architecture', project_id: 'proj-inv-bench', top: 20, include_bridges: false });
  const repSec = Engine.investigate_rooms(state, { lens: 'security-4-slot', project_id: 'proj-inv-bench', top: 20, include_bridges: false });
  const repBot = Engine.investigate_rooms(state, {
    project_id: 'proj-inv-bench',
    top: 20,
    include_bridges: false,
    custom_rules: [{
      id: 'BOT-1',
      name: 'Plants Contain Chlorophyll',
      anchor_terms: ['plant', 'leaf', 'chlorophyll', 'fern'],
      requirement_terms: ['green', 'chlorophyll', 'photosynthesis']
    }]
  });
  const totalMs = r2(performance.now() - t0);

  const pickVerdict = (rep, ruleId, roomId) => {
    const rr = rep.rules.find(r => r.rule_id === ruleId);
    const hit = rr && rr.findings.find(f => f.room_id === roomId);
    return hit ? hit.verdict : 'notApplicable';
  };

  const results = [];
  let passed = 0;
  for (const c of cases) {
    let actual;
    if (c.lens === 'custom-botany') actual = pickVerdict(repBot, 'BOT-1', c.id);
    else if (c.lens === 'security-4-slot') actual = pickVerdict(repSec, c.id === 'inv-neg-2' ? 'SEC-1' : 'SEC-2', c.id);
    else if (c.id === 'inv-v-ok') actual = pickVerdict(repCA, 'CA-1', c.id);
    else if (c.id === 'inv-cmp-2') actual = pickVerdict(repCA, 'CA-3', c.id);
    else actual = pickVerdict(repCA, 'CA-2', c.id);

    const ok = actual === c.expect;
    if (ok) passed++;
    results.push({ id: c.id, kind: c.kind, title: c.title, expected: c.expect, actual, ok });
  }

  return {
    track: 'investigator_domain_lens_accuracy',
    total: results.length,
    passed,
    accuracy_pct: r2((passed / results.length) * 100),
    total_ms: totalMs,
    results
  };
}

async function main() {
  console.log('Running 30-Case Logic, Real Lean 4.37.0 & Investigator Benchmark (strictly in-memory)...\n');
  const leanInfo = await leanRunner.findLocalLeanBinaryAsync();
  const t1 = await runTrack1SteAndLean4();
  const t2 = runTrack2LockedAndBackTranslation();
  const t3 = runTrack3InvestigatorAccuracy();

  const totalCases = t1.total + t2.total + t3.total;
  const totalPassed = t1.passed + t2.passed + t3.passed;

  console.log(`Track 1 — Formal STE & Real Lean 4.37.0 : ${t1.passed}/${t1.total} (${t1.accuracy_pct}%) | avg Lean compile=${t1.valid_lean4_avg_ms}ms`);
  console.log(`Track 2 — Locked Lean & Spec-Weakening  : ${t2.passed}/${t2.total} (${t2.accuracy_pct}%)`);
  console.log(`Track 3 — Investigator Domain Lenses    : ${t3.passed}/${t3.total} (${t3.accuracy_pct}%) | total=${t3.total_ms}ms`);
  console.log(`OVERALL                                 : ${totalPassed}/${totalCases} (${r2((totalPassed / totalCases) * 100)}%)`);

  for (const tr of [t1, t2, t3]) {
    for (const r of tr.results) {
      if (!r.ok) console.log(`  FAIL [${tr.track}] ${r.id}:`, JSON.stringify(r));
    }
  }

  const out = {
    version: 'V3.7-logic-inv-v1',
    ran_at: new Date().toISOString(),
    node_version: process.version,
    lean_version: leanInfo && leanInfo.found ? leanInfo.version : 'not_found',
    overall: { total: totalCases, passed: totalPassed, accuracy_pct: r2((totalPassed / totalCases) * 100) },
    tracks: {
      formal_ste_and_real_lean4: t1,
      locked_lean_and_spec_weakening_guard: t2,
      investigator_domain_lens_accuracy: t3
    }
  };
  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, JSON.stringify(out, null, 2), 'utf8');
  console.log(`\nSaved scorecard: ${OUT_PATH}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
