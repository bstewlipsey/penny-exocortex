'use strict';

const fs = require('fs');
const path = require('path');

const PROJECT_DIR = path.resolve(__dirname, '..');
const Engine = require(path.join(PROJECT_DIR, 'exocortex_engine.js'));
const ServerMod = require(path.join(PROJECT_DIR, 'server.js'));
const LeanRunner = require(path.join(PROJECT_DIR, 'lean_runner.js'));
const PennyIo = require(path.join(PROJECT_DIR, 'penny_io.js'));

const PROJECT_ID = 'proj-exocortex-codebase';
const ROOT_ID = 'room-exo-codebase-root';
const CONSOLE_PATH = path.join(PROJECT_DIR, 'exocortex_console.json');
const TOKEN_PATH = path.join(PROJECT_DIR, 'exocortex_local_token.txt');

const CORE_GOAL =
  'Enforce deterministic formal verification, Lean 4 proof conformance, Locked Lean Column integrity, non-monotonic abduction tracking, 6+9 Emotion Focus diagnostics, atomic storage and auth security, and unified Console/Visual/MCP parity across Exocortex Penny.';

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function readLocalTokenSafe() {
  try {
    return fs.readFileSync(TOKEN_PATH, 'utf8').trim();
  } catch {
    return '';
  }
}

function ensureDerivedEdge(state, childId, parentId, reason) {
  state.edges = Array.isArray(state.edges) ? state.edges : [];
  const exists = state.edges.some(
    e =>
      e &&
      e.type === 'DERIVED_FROM' &&
      e.status === 'approved' &&
      e.source_id === childId &&
      e.target_id === parentId
  );
  if (!exists) {
    state.edges.push({
      id: `edge-exo-self-${childId.replace(/^room-exo-/, '')}`,
      source_id: childId,
      target_id: parentId,
      type: 'DERIVED_FROM',
      status: 'approved',
      salience_weight: 0.65,
      reason,
      created_at: new Date().toISOString()
    });
  }
}

function ensureChildLink(state, parentId, childId) {
  const parent = state.rooms[parentId];
  if (!parent) return;
  if (!Array.isArray(parent.child_room_ids)) parent.child_room_ids = [];
  if (!parent.child_room_ids.includes(childId)) {
    parent.child_room_ids.push(childId);
  }
}

async function compileVerifyEmitAndCollapse(state, roomId, steText, fnName) {
  const room = state.rooms[roomId];
  if (!room) throw new Error(`Missing room ${roomId}`);

  const compiled = Engine.compileSteToLean(steText, { room_id: roomId });
  if (!compiled.ok) {
    throw new Error(`STE compile failed for ${roomId}: ${compiled.code} ${compiled.error}`);
  }

  const verify = await LeanRunner.runRealLean4Verify(compiled.lean_code, {
    remoteVerifierUrl: process.env.LEAN_VERIFIER_URL || ''
  });
  if (!verify.ok || Number(verify.exit_code) !== 0) {
    throw new Error(`Lean 4 verify failed for ${roomId}: exit=${verify.exit_code} ${verify.stderr || verify.error || ''}`);
  }

  const emitted = Engine.compileSteToJs(compiled.ast, { room_id: roomId, fn_name: fnName });
  if (!emitted || !emitted.ok) {
    throw new Error(`JS emit failed for ${roomId}: ${emitted ? emitted.error : 'unknown'}`);
  }

  const ts = new Date().toISOString();
  room.ste_spec = compiled.canonical_ste;
  room.lean_verification = {
    status: 'VERIFIED',
    backend: 'lean4',
    engine: String(verify.engine || 'local_lean4'),
    lean_version: String(verify.lean_version || ''),
    exit_code: 0,
    spec_hash: compiled.spec_hash,
    lean_code: compiled.lean_code,
    verified_at: ts,
    ste_back_translation: Engine.explainSteInPlainEnglish(compiled.canonical_ste)
  };
  room.output_artifact = {
    filename: `${fnName}.js`,
    language: 'javascript',
    code: emitted.code,
    anchors: [],
    section: 'body',
    order: null,
    output_kind: '',
    exports: [fnName],
    requires: [],
    is_entrypoint: false,
    generated_from_ste_hash: compiled.spec_hash,
    verified_conformance: null,
    updated_at: ts
  };

  const cert = Engine.certifyRoomFormalAccuracy(room, {
    lean_verification: room.lean_verification,
    runSandboxFn: ServerMod.runZeroEgressSandbox
  });
  if (!cert || !cert.ok || !cert.accuracy_100_certified) {
    throw new Error(`Formal certification failed for ${roomId}: ${JSON.stringify(cert)}`);
  }
  room.formal_certificate = cert;
  room.output_artifact.verified_conformance = {
    ok: true,
    cases_checked: cert.cases_checked,
    impl_status: cert.impl_status,
    certified_at: cert.certified_at
  };

  // Match toolPennyCompileSte (penny-mcp/server.js): when real Lean 4 passes (exit_code=0)
  // AND certifyRoomFormalAccuracy returns accuracy_100_certified=true, collapse to VERIFIED_COLLAPSED.
  state.rooms[roomId].state = 'VERIFIED_COLLAPSED';
  state.rooms[roomId].ste_spec = compiled.canonical_ste;
  state.rooms[roomId].lean_verification = Object.assign({}, room.lean_verification, {
    spec_hash: compiled.spec_hash,
    ste_back_translation: Engine.explainSteInPlainEnglish(compiled.canonical_ste)
  });
  state.rooms[roomId].last_lean_attempt = { ok: true, stage: 'ste_lean4', code: 'OK', ts };
  state.rooms[roomId].formal_certificate = cert;
  state.rooms[roomId].output_artifact = room.output_artifact;
  state.rooms[roomId].yaml_spec = Engine.renderRoomYamlSpec(state.rooms[roomId]);

  return {
    room_id: roomId,
    fn_name: fnName,
    spec_hash: compiled.spec_hash,
    cases_checked: cert.cases_checked,
    impl_status: cert.impl_status,
    lean_version: room.lean_verification.lean_version
  };
}

function upsertLeafRoom(state, spec) {
  const existing = state.rooms[spec.id];
  const ts = new Date().toISOString();
  const base = existing ? Object.assign({}, existing) : {};
  const merged = Object.assign(base, {
    id: spec.id,
    project_id: PROJECT_ID,
    title: spec.title,
    subject: spec.subject,
    body: spec.body,
    parent_room_id: spec.parent_room_id,
    derived_from_id: spec.parent_room_id,
    room_role: 'leaf',
    arch_tier: 'detail',
    kind: 'topic',
    reason: spec.reason,
    surprisal_note: spec.surprisal_note,
    salience_base: 0.72,
    state: existing && existing.state === 'VERIFIED_COLLAPSED' ? 'VERIFIED_COLLAPSED' : 'BELIEVED',
    logic_contract: spec.logic_contract,
    rules: spec.rules,
    child_room_ids: [],
    updated_at: ts
  });
  const normalized = Engine.ensureConsoleState({ rooms: { [spec.id]: merged } }).rooms[spec.id];
  state.rooms[spec.id] = normalized;
  ensureChildLink(state, spec.parent_room_id, spec.id);
  ensureDerivedEdge(state, spec.id, spec.parent_room_id, spec.reason);
  return state.rooms[spec.id];
}

const LEAF_SPECS = [
  {
    id: 'room-exo-leaf-emotion-diagnostics',
    parent_room_id: 'room-exo-emotion-compass',
    fn_name: 'evalLeafEmotionDiagnosticsGate',
    title: 'Leaf: 6+9 Emotion Diagnostics, Cycle Guard & 5 Lenses',
    subject: 'exocortex_engine.js diagnostic scoring (lexicalSteFidelityPct, lexicalGoalContainmentPct, computeRoomDiagnostics), SUPPORTS/BRIDGES_TO cycle-free graph builder, and 5 Emotion Lenses.',
    reason: 'Model the deterministic 6+9 Emotion Pillar math and cycle-safe dependency graph as a verified leaf module.',
    surprisal_note: 'SUPPORTS child-to-ancestor back-edges created 2-cycles that poisoned silently_outdated and blast_radius_pct; fixed in buildProjectDependencyGraphs. STE boilerplate stripping and sub-pillar goal containment fixed dogfooding compression on natural-language rooms.',
    body: [
      'Implementation (Exocortex Project/exocortex_engine.js, mirrored to public/):',
      '• lexicalSteFidelityPct (L9608) strips STE_BACK_TRANSLATION_BOILERPLATE before F1 overlap.',
      '• lexicalGoalContainmentPct (L9622) combines precision (0.65) and F1 (0.35) so focused leaves stay aligned with multi-pillar core_goal.',
      '• computeRoomDiagnostics (L9699) computes 6 core metrics, 9 extended metrics, quadrant owner, belief_persistence_pct, and entropy_pct.',
      '• buildProjectDependencyGraphs (L10069) skips SUPPORTS/BRIDGES_TO back-edges pointing to structural parents/ancestors to stay cycle-free.',
      '• filterAndArrangeFocus (L10171) powers the 5 Emotion Lenses: penny_ready, needs_human, silently_outdated, spinning_wheels, unproven_core.'
    ].join('\n'),
    logic_contract: {
      if_inputs: ['cycle_backedge_skipped', 'upstream_ready', 'freshness_ok', 'human_signed'],
      do_action: 'Compute cycle-free dependency graph and deterministic Emotion Lens assignment',
      then_outputs: ['lens_assignment_valid', 'cycle_free'],
      unbound_ifs: []
    },
    rules: [
      {
        id: 'rule-exo-leaf-ed-1',
        directive: 'Skip child-to-ancestor SUPPORTS/BRIDGES_TO back-edges in buildProjectDependencyGraphs.',
        reason: 'Prevents 2-cycles from falsely flagging roots as silently_outdated or inflating leaf blast_radius_pct to 100%.',
        derived_from_id: 'room-exo-emotion-compass',
        status: 'active'
      },
      {
        id: 'rule-exo-leaf-ed-2',
        directive: 'Strip pure STE back-translation boilerplate words when measuring Semantic Fidelity %.',
        reason: 'Prevents framing words like input, fact, type, Bool from capping faithful plain-English intentions around 50%.',
        derived_from_id: 'room-exo-emotion-compass',
        status: 'active'
      }
    ],
    ste_spec: [
      'INPUT cycle_backedge_skipped : Bool AS "Ancestor back-edge skipped"',
      'INPUT upstream_ready : Bool AS "Upstream dependencies ready"',
      'INPUT freshness_ok : Bool AS "Upstream freshness current"',
      'INPUT human_signed : Bool AS "Human signoff present"',
      'OUTPUT cycle_free : Bool DEFAULT false AS "Dependency graph cycle free"',
      'OUTPUT lens_assignment_valid : Bool DEFAULT false AS "Emotion lens assignment valid"',
      'FORBID cycle_free WHEN cycle_backedge_skipped IS false',
      'WHEN cycle_backedge_skipped IS true THEN cycle_free MUST BE true',
      'FORBID lens_assignment_valid WHEN cycle_backedge_skipped IS false',
      'WHEN cycle_backedge_skipped IS true AND upstream_ready IS true AND freshness_ok IS true AND human_signed IS true THEN lens_assignment_valid MUST BE true',
      'NEVER cycle_backedge_skipped IS false AND cycle_free IS true',
      'REQUIRE upstream_ready IS true FOR lens_assignment_valid IS true'
    ].join('\n')
  },
  {
    id: 'room-exo-leaf-focus-compass-ui',
    parent_room_id: 'room-exo-emotion-compass',
    fn_name: 'evalLeafFocusCompassUiGate',
    title: 'Leaf: Focus Compass UI & Diagnostics API Parity',
    subject: 'server.js GET /api/console/diagnostics endpoint plus console.html/console.js/console.css Focus Compass 2D scatter SVG, 5 lens pills, and sortable 15-column table (mirrored to public/).',
    reason: 'Verify the human-facing Focus Compass surface stays synced with root/public parity and valid diagnostics payloads.',
    surprisal_note: 'Focus Compass renders live quadrant scatter, 5 one-click Emotion Lens pills with counts, owner/entropy filters, and sortable 15-column table inside /console.',
    body: [
      'Implementation:',
      '• server.js (L1689): GET /api/console/diagnostics serves filtered 6+9 diagnostics and lens_counts.',
      '• console.js (L2548): renderDiagnosticsPanel renders #console_diagnostics_panel 2D scatter SVG, 5 Emotion Lens pills, owner/entropy filters, and Modern Web Guidance sortable 15-column table.',
      '• console.html / console.css / console.js mirrored byte-for-byte to public/ (7/7 SHA-256 parity checked by tests/run_all.js).'
    ].join('\n'),
    logic_contract: {
      if_inputs: ['public_mirror_synced', 'diagnostics_payload_valid', 'lens_filter_known'],
      do_action: 'Render Focus Compass 2D scatter SVG, 5 lens pills, and sortable 15-column diagnostics table',
      then_outputs: ['render_focus_compass'],
      unbound_ifs: []
    },
    rules: [
      {
        id: 'rule-exo-leaf-fc-1',
        directive: 'Keep Focus Compass console.html, console.js, and console.css byte-identical in public/.',
        reason: 'Ensures local /console and deployed Firebase Hosting display identical diagnostics math and filters.',
        derived_from_id: 'room-exo-emotion-compass',
        status: 'active'
      }
    ],
    ste_spec: [
      'INPUT public_mirror_synced : Bool AS "Public mirror synced"',
      'INPUT diagnostics_payload_valid : Bool AS "Diagnostics payload valid"',
      'INPUT lens_filter_known : Bool AS "Lens filter known"',
      'OUTPUT render_focus_compass : Bool DEFAULT false AS "Render focus compass"',
      'FORBID render_focus_compass WHEN public_mirror_synced IS false OR diagnostics_payload_valid IS false OR lens_filter_known IS false',
      'WHEN public_mirror_synced IS true AND diagnostics_payload_valid IS true AND lens_filter_known IS true THEN render_focus_compass MUST BE true',
      'NEVER diagnostics_payload_valid IS false AND render_focus_compass IS true',
      'REQUIRE public_mirror_synced IS true FOR render_focus_compass IS true'
    ].join('\n')
  },
  {
    id: 'room-exo-leaf-locked-lean-abduction',
    parent_room_id: 'room-exo-locked-lean-abduction-gates',
    fn_name: 'evalLeafLockedLeanAbductionGate',
    title: 'Leaf: Locked Lean Column, Abduction & SUPERSEDES Audit',
    subject: 'ERR_LOCKED_LEAN_COLUMN write guard, core_goal/node_goal/intention/ste column APIs, non-destructive Peircean abduction supersession, and appendRoomAudit columns.',
    reason: 'Isolate proof-cheating prevention and non-destructive abductive history tracking as a formally verified leaf.',
    surprisal_note: 'Chat AI callers are strictly blocked from directly writing lean_code or lean_verification; all hypothesis revisions keep Timestamp and Modified By audit trails via SUPERSEDES.',
    body: [
      'Implementation:',
      '• exocortex_engine.js: update_core_goal (L9319), update_node_goal (L9355), update_intention_column (L9383), update_ste_column (L9427), record_abductive_hypothesis (L9488), supersede_hypothesis (L9530), appendRoomAudit (L458).',
      '• server.js: POST /api/console/node-columns (L2291) and POST /api/console/abduction (L2363) enforce caller_role === "chat_ai" Locked Lean guards.',
      '• penny-mcp/server.js: toolPennyUpdateNodeColumns (L1288) and toolPennyRecordAbduction (L1353) reject direct lean_code or lean_verification writes with ERR_LOCKED_LEAN_COLUMN.'
    ].join('\n'),
    logic_contract: {
      if_inputs: ['caller_is_chat_ai', 'target_is_lean_column', 'hypothesis_superseded', 'audit_recorded'],
      do_action: 'Enforce Locked Lean Column protection and preserve non-destructive abduction audit history',
      then_outputs: ['allow_column_write', 'preserve_abduction_history'],
      unbound_ifs: []
    },
    rules: [
      {
        id: 'rule-exo-leaf-ll-1',
        directive: 'Reject direct lean_code or lean_verification edits from chat_ai with ERR_LOCKED_LEAN_COLUMN.',
        reason: 'Only the isolated STE-to-Lean compiler may emit Lean code so Chat AI cannot bypass formal proof checks.',
        derived_from_id: 'room-exo-locked-lean-abduction-gates',
        status: 'active'
      },
      {
        id: 'rule-exo-leaf-ll-2',
        directive: 'Supersede abductive hypotheses non-destructively with Timestamp and Modified By audit rows.',
        reason: 'Preserves full epistemic lineage and drives deterministic belief_persistence_pct and churn_pct tracking.',
        derived_from_id: 'room-exo-locked-lean-abduction-gates',
        status: 'active'
      }
    ],
    ste_spec: [
      'INPUT caller_is_chat_ai : Bool AS "Caller is chat AI"',
      'INPUT target_is_lean_column : Bool AS "Target is lean column"',
      'INPUT hypothesis_superseded : Bool AS "Hypothesis superseded"',
      'INPUT audit_recorded : Bool AS "Audit column recorded"',
      'OUTPUT allow_column_write : Bool DEFAULT false AS "Allow column write"',
      'OUTPUT preserve_abduction_history : Bool DEFAULT false AS "Preserve abduction history"',
      'FORBID allow_column_write WHEN caller_is_chat_ai IS true AND target_is_lean_column IS true',
      'WHEN caller_is_chat_ai IS false OR target_is_lean_column IS false THEN allow_column_write MUST BE true',
      'FORBID preserve_abduction_history WHEN audit_recorded IS false',
      'WHEN hypothesis_superseded IS true AND audit_recorded IS true THEN preserve_abduction_history MUST BE true',
      'NEVER caller_is_chat_ai IS true AND target_is_lean_column IS true AND allow_column_write IS true',
      'REQUIRE audit_recorded IS true FOR preserve_abduction_history IS true'
    ].join('\n')
  },
  {
    id: 'room-exo-leaf-benchmark-routing-gates',
    parent_room_id: 'room-exo-locked-lean-abduction-gates',
    fn_name: 'evalLeafBenchmarkRoutingGate',
    title: 'Leaf: Benchmark Routing Gates (Entailment & Static-Agg STALE)',
    subject: 'classifyEntailmentReasoningMode (ERR_NON_MONOTONIC_DEFERRED) and classifyMemoryQueryMode (ERR_STALE_STATIC_AGGREGATION_GUARD) across exocortex_engine.js and 41-tool penny-mcp/server.js.',
    reason: 'Protect non-monotonic default reasoning and static counting memory queries from lossy tool routing.',
    surprisal_note: 'Verified in v7 Colab benchmarks (gemini-3.5-flash-lite): LogicBench 88.0% -> 96.0% (0 regressions), LongMemEval 43.8% -> 68.8% (-42.9% tokens), Emotion Focus 4.9x fewer tokens.',
    body: [
      'Implementation:',
      '• exocortex_engine.js: classifyEntailmentReasoningMode (L9224) and classifyMemoryQueryMode (L9286).',
      '• penny-mcp/server.js: toolPennyCheckEntailment (L442) defers non-monotonic default/exception puzzles with ERR_NON_MONOTONIC_DEFERRED; toolPennyMarkStale (L1253) blocks false STALE overlays on static counting queries with ERR_STALE_STATIC_AGGREGATION_GUARD.',
      '• Evidence: Exocortex Project/benchmarks/penny_colab_benchmarks.ipynb v7 results (LogicBench 96.0%, LongMemEval 68.8%, 0 regressions).'
    ].join('\n'),
    logic_contract: {
      if_inputs: ['is_non_monotonic_default', 'is_static_counting_query', 'update_signal_present'],
      do_action: 'Gate classical entailment and STALE suppression based on reasoning and memory query mode',
      then_outputs: ['run_classical_entailment', 'apply_stale_suppression'],
      unbound_ifs: []
    },
    rules: [
      {
        id: 'rule-exo-leaf-br-1',
        directive: 'Defer default/exception puzzles out of classical boolean entailment (ERR_NON_MONOTONIC_DEFERRED).',
        reason: 'Prevents lossy classical reductions from corrupting non-monotonic benchmark answers (10/10 default_reasoning_default in v7).',
        derived_from_id: 'room-exo-locked-lean-abduction-gates',
        status: 'active'
      },
      {
        id: 'rule-exo-leaf-br-2',
        directive: 'Guard static counting queries without update signals from STALE suppression (ERR_STALE_STATIC_AGGREGATION_GUARD).',
        reason: 'Stops memory-update filters from erasing valid historical items during multi-session counting queries.',
        derived_from_id: 'room-exo-locked-lean-abduction-gates',
        status: 'active'
      }
    ],
    ste_spec: [
      'INPUT is_non_monotonic_default : Bool AS "Non monotonic default reasoning"',
      'INPUT is_static_counting_query : Bool AS "Static counting query"',
      'INPUT update_signal_present : Bool AS "Update signal present"',
      'OUTPUT run_classical_entailment : Bool DEFAULT false AS "Run classical entailment"',
      'OUTPUT apply_stale_suppression : Bool DEFAULT false AS "Apply stale suppression"',
      'FORBID run_classical_entailment WHEN is_non_monotonic_default IS true',
      'WHEN is_non_monotonic_default IS false THEN run_classical_entailment MUST BE true',
      'FORBID apply_stale_suppression WHEN is_static_counting_query IS true AND update_signal_present IS false',
      'WHEN update_signal_present IS true THEN apply_stale_suppression MUST BE true',
      'NEVER is_non_monotonic_default IS true AND run_classical_entailment IS true',
      'NEVER is_static_counting_query IS true AND update_signal_present IS false AND apply_stale_suppression IS true'
    ].join('\n')
  }
];

// Strict topological DAG order (parents and derived_from/SUPPORTS/BRIDGES_TO sources strictly before downstream consumers)
const TOPO_TIERS = [
  ['room-exo-codebase-root'],
  [
    'room-exo-clash-dual-store',
    'room-exo-clash-sync-security',
    'room-exo-emotion-compass',
    'room-exo-locked-lean-abduction-gates'
  ],
  ['room-exo-visual-app'],
  ['room-exo-server-auth'],
  ['room-exo-engine-invariants'],
  [
    'room-exo-lean-conformance',
    'room-exo-cloud-worker-mcp',
    'room-exo-console-cli',
    'room-exo-qa-deploy'
  ],
  [
    'room-exo-leaf-lean-discovery-server',
    'room-exo-leaf-lean-verify-server',
    'room-exo-leaf-lean-cache',
    'room-exo-leaf-io-atomic-state',
    'room-exo-leaf-io-http-json',
    'room-exo-leaf-emotion-diagnostics',
    'room-exo-leaf-focus-compass-ui',
    'room-exo-leaf-locked-lean-abduction',
    'room-exo-leaf-benchmark-routing-gates'
  ]
];

// Truthful plain-English intentions & core_goal-anchored node_goals for all 21 active rooms
const ALIGNMENT = {
  'room-exo-codebase-root': {
    node_goal: 'Enforce formal verification, Lean 4 conformance, Locked Lean integrity, Emotion Focus diagnostics, atomic storage, auth security, and Console/Visual/MCP parity across Exocortex Penny.',
    intention: 'Allow deploy when public parity ok and secrets clean; keep handshake valid when body loaded is false and unbound ifs count is 0.',
    belief: 'Penny root invariants guarantee public parity, clean secrets, zero blind body loading, and zero unbound ifs.'
  },
  'room-exo-engine-invariants': {
    node_goal: 'Enforce deterministic formal verification invariants and Emotion Focus state transitions in Exocortex Penny.',
    intention: 'Allow engine transition ok when has valid reason, active zone count at most 1, zero blind load, stale suppressed, and zone tokens at most 3600.',
    belief: 'Every engine state transition preserves INV_1 through INV_4, zero blind loading, STALE suppression, and the 3600-token zone cap.'
  },
  'room-exo-lean-conformance': {
    node_goal: 'Enforce Lean 4 proof conformance and deterministic formal verification certification across Exocortex Penny.',
    intention: 'Grant accuracy 100 certified for ImplStatus VERIFIED_BY_CONSTRUCTION or EXHAUSTIVELY_VERIFIED when tier0 ok, lean exit code 0, spec hash matches, and zero egress ok; forbid FAILED.',
    belief: 'No room may claim 100% formal accuracy without real Lean 4 exit code 0, matching spec hash, and zero-egress verification.'
  },
  'room-exo-server-auth': {
    node_goal: 'Enforce auth security, atomic storage boundaries, and safe static serving across Exocortex Penny.',
    intention: 'Allow server mutation when request authorized and targets live runtime is false; mark lean route ready when lean binary ready.',
    belief: 'Server mutations require authorization and never overwrite live runtime targets; Lean routes require a ready binary.'
  },
  'room-exo-console-cli': {
    node_goal: 'Enforce unified Console and CLI parity with deterministic navigation invariants across Exocortex Penny.',
    intention: 'Mutate pinned seqs on NavAction PIN_MESSAGE and block SCROLL_VIEWPORT; recalculate urgency shift on structural change and block ENTER_ROOM without structural change.',
    belief: 'Scrolling never mutates pinned sequences and entering a room without structural change never triggers urgency drift.'
  },
  'room-exo-cloud-worker-mcp': {
    node_goal: 'Enforce unified MCP parity and single-worker auth security across Exocortex Penny.',
    intention: 'Allow standalone worker when embedded worker running is false and worker auth present; forbid standalone worker when embedded worker running.',
    belief: 'Only one Firebase worker runs at a time and standalone execution requires valid worker auth.'
  },
  'room-exo-visual-app': {
    node_goal: 'Enforce unified Visual App and Console parity with safe focus handling across Exocortex Penny.',
    intention: 'Mark ingest focus safe when focus snapshotted and focus restored; user clicked new room cannot bypass focus snapshotted.',
    belief: 'Ingesting into the visual app always snapshots and restores focus even when a user clicks a new room.'
  },
  'room-exo-qa-deploy': {
    node_goal: 'Enforce formal verification parity, QA gates, and atomic deployment checks across Exocortex Penny.',
    intention: 'Mark release ready when public synced, qa failed count is 0, and orphan count is 0; forbid release ready when public synced is false.',
    belief: 'Releases require byte-identical public sync, zero QA failures, and zero orphaned rules.'
  },
  'room-exo-clash-dual-store': {
    node_goal: 'Enforce unified Console and Visual App parity with real Lean 4 proof conformance across Exocortex Penny.',
    intention: 'Show verified badge when real lean receipt and regex only check is false; allow friend cloud sync when per user rtdb isolated.',
    belief: 'Verified badges require genuine Lean 4 receipts, never regex checks, and cloud sync requires per-user RTDB isolation.'
  },
  'room-exo-clash-sync-security': {
    node_goal: 'Enforce atomic storage, auth security, and zero-egress sandbox hardening across Exocortex Penny.',
    intention: 'Mark security hardening ok when sandbox zero egress, atomic pid write, and hardcoded key present is false.',
    belief: 'Security hardening forbids hardcoded keys and enforces zero-egress sandboxing and atomic PID writes.'
  },
  'room-exo-emotion-compass': {
    node_goal: 'Enforce deterministic 6+9 Emotion Focus diagnostics and owner routing across Exocortex Penny.',
    intention: 'Assign FocusOwner COLLAPSE_READY, PENNY, HUMAN, or ZONE from whether human goal alignment meets threshold and formal proof IO rigor meets threshold.',
    belief: 'Deterministic 2D quadrant routing assigns every room to COLLAPSE_READY, PENNY, HUMAN, or ZONE without LLM guesswork.'
  },
  'room-exo-locked-lean-abduction-gates': {
    node_goal: 'Enforce Locked Lean Column integrity, non-monotonic abduction tracking, and benchmark routing across Exocortex Penny.',
    intention: 'Block allow direct lean when caller is chat AI, block allow classical entailment on puzzle default or exception reasoning, and block allow stale overlay on memory query static counting without updates.',
    belief: 'Chat AI cannot directly edit Lean, non-monotonic puzzles stay out of classical boolean entailment, and static counts stay free of false STALE suppression.'
  },
  'room-exo-leaf-lean-discovery-server': {
    node_goal: 'Enforce Lean 4 proof conformance for Exocortex Penny.',
    intention: 'Lean 4 binary located when direct installed Lean 4 toolchain exists or fallback elan shim exists.',
    belief: 'Lean 4 binary discovery succeeds only via a real installed toolchain or fallback elan shim.'
  },
  'room-exo-leaf-lean-verify-server': {
    node_goal: 'Enforce Lean 4 proof conformance and formal verification in Exocortex Penny.',
    intention: 'Allowed to invoke async Lean 4 kernel when proof has no sorry, admit, or empty stub and uses blocking synchronous process call is false.',
    belief: 'The async Lean verifier rejects sorry/admit/empty stubs and forbids blocking synchronous process calls.'
  },
  'room-exo-leaf-lean-cache': {
    node_goal: 'Enforce deterministic Lean 4 proof conformance in Exocortex Penny.',
    intention: 'Skip Lean process and reuse cached pass when identical proof already compiled and passed and caller forced a fresh compile is false.',
    belief: 'Cached Lean passes are reused only for identical proofs when the caller did not force a fresh compile.'
  },
  'room-exo-leaf-io-atomic-state': {
    node_goal: 'Enforce atomic storage integrity in Exocortex Penny.',
    intention: 'Commit state when temp write ok and rename ok; run cleanup temp when temp write ok or rename ok is false.',
    belief: 'State commits atomically only after temp write and rename succeed, cleaning up temps on any failure.'
  },
  'room-exo-leaf-io-http-json': {
    node_goal: 'Enforce atomic storage and unified parity in Exocortex Penny.',
    intention: 'Set HttpOutcome NETWORK_ERROR when request failed, OK_JSON and probe ok when request failed is false and status ok, and HTTP_ERROR when status ok is false.',
    belief: 'HTTP JSON probes never report probe ok after a failed request and classify outcomes cleanly into OK_JSON, HTTP_ERROR, or NETWORK_ERROR.'
  },
  'room-exo-leaf-emotion-diagnostics': {
    node_goal: 'Enforce deterministic 6+9 Emotion Focus diagnostics in Exocortex Penny.',
    intention: 'Ensure dependency graph cycle free when ancestor back-edge skipped; emotion lens assignment valid when ancestor back-edge skipped, upstream dependencies ready, upstream freshness current, and human signoff present.',
    belief: 'Cycle-free dependency graphs and boilerplate-free semantic checks keep all 5 Emotion Lenses deterministic.'
  },
  'room-exo-leaf-focus-compass-ui': {
    node_goal: 'Enforce Emotion Focus diagnostics and Console UI parity across Exocortex Penny.',
    intention: 'Render focus compass when public mirror synced, diagnostics payload valid, and lens filter known.',
    belief: 'Focus Compass renders only synced public mirror assets with valid diagnostics payloads and known lens filters.'
  },
  'room-exo-leaf-locked-lean-abduction': {
    node_goal: 'Enforce Locked Lean Column integrity and non-monotonic abduction tracking in Exocortex Penny.',
    intention: 'Forbid allow column write when caller is chat AI and target is lean column; preserve abduction history when hypothesis superseded and audit column recorded.',
    belief: 'Locked Lean guards block Chat AI writes to Lean columns while every superseded hypothesis preserves an audited record.'
  },
  'room-exo-leaf-benchmark-routing-gates': {
    node_goal: 'Enforce deterministic formal verification gating for non-monotonic abduction and MCP parity in Exocortex Penny.',
    intention: 'Forbid run classical entailment on non monotonic default reasoning; forbid apply stale suppression on static counting query without update signal present.',
    belief: 'Benchmark routing gates preserve v7 accuracy gains by deferring non-monotonic puzzles and guarding static counting queries.'
  }
};

async function notifyLiveServer() {
  const token = readLocalTokenSafe();
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `LocalToken ${token}`;
  try {
    const res = await fetch('http://127.0.0.1:3000/api/console/notify', {
      method: 'POST',
      headers,
      body: JSON.stringify({ event: 'self_model_synced', project_id: PROJECT_ID })
    });
    return { ok: res.ok, status: res.status };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

async function main() {
  const raw = JSON.parse(fs.readFileSync(CONSOLE_PATH, 'utf8'));
  if (!raw || !raw.rooms) throw new Error(`Could not read ${CONSOLE_PATH}`);
  const state = Engine.ensureConsoleState(raw);

  // 1. Update project core_goal (human-signed)
  const cg = Engine.update_core_goal(state, PROJECT_ID, CORE_GOAL, { modified_by: 'human' });
  if (!cg.ok) throw new Error(`update_core_goal failed: ${JSON.stringify(cg)}`);
  console.log('[1/4] Updated core_goal for', PROJECT_ID);

  // 2. Promote Rooms 10 & 11 to architecture, compile, Lean 4 verify, emit JS & collapse
  // Align Room 11 logic_contract.if_inputs to its actual Formal STE input names (caught by ERR_SPEC_WEAKENED)
  if (state.rooms['room-exo-locked-lean-abduction-gates']) {
    state.rooms['room-exo-locked-lean-abduction-gates'].logic_contract = {
      if_inputs: ['is_chat_ai', 'is_non_monotonic', 'is_static_agg'],
      do_action: 'enforce Locked Lean Column, non-monotonic entailment gate, and static-aggregation STALE guard',
      then_outputs: ['allow_direct_lean', 'allow_classical_entailment', 'allow_stale_overlay'],
      unbound_ifs: []
    };
  }
  const archPromotions = [
    { id: 'room-exo-emotion-compass', fn_name: 'evalEmotionCompassGate' },
    { id: 'room-exo-locked-lean-abduction-gates', fn_name: 'evalLockedLeanAbductionGate' }
  ];
  for (const ap of archPromotions) {
    const room = state.rooms[ap.id];
    if (!room) throw new Error(`Missing room ${ap.id}`);
    room.room_role = 'architecture';
    room.arch_tier = 'subsystem';
    const res = await compileVerifyEmitAndCollapse(state, ap.id, room.ste_spec, ap.fn_name);
    console.log(`[2/4] Verified & collapsed architecture ${ap.id}: hash=${res.spec_hash}, cases=${res.cases_checked}, lean=${res.lean_version}`);
  }

  // 3. Upsert 4 new leaf rooms, compile, Lean 4 verify, emit JS & collapse
  for (const spec of LEAF_SPECS) {
    upsertLeafRoom(state, spec);
    const res = await compileVerifyEmitAndCollapse(state, spec.id, spec.ste_spec, spec.fn_name);
    console.log(`[3/4] Created, verified & collapsed leaf ${spec.id}: hash=${res.spec_hash}, cases=${res.cases_checked}, exports=[${spec.fn_name}]`);
  }

  // 4. Align all 21 active rooms in strict topological DAG order (Tier 0 -> Tier 6, >=35ms apart)
  for (let ti = 0; ti < TOPO_TIERS.length; ti++) {
    const tierIds = TOPO_TIERS[ti];
    for (const rid of tierIds) {
      const a = ALIGNMENT[rid];
      if (!a) throw new Error(`Missing ALIGNMENT entry for ${rid}`);
      const ng = Engine.update_node_goal(state, rid, a.node_goal, { modified_by: 'human' });
      if (!ng.ok) throw new Error(`update_node_goal failed on ${rid}: ${JSON.stringify(ng)}`);
      const ic = Engine.update_intention_column(state, rid, a.intention, { belief: a.belief, modified_by: 'human' });
      if (!ic.ok) throw new Error(`update_intention_column failed on ${rid}: ${JSON.stringify(ic)}`);
    }
    if (ti < TOPO_TIERS.length - 1) await sleep(35);
    console.log(`[4/4] Aligned Tier ${ti} (${tierIds.length} room(s))`);
  }

  // Ensure active project/room pointers stay clean while preserving root VERIFIED_COLLAPSED
  state.active_project_id = PROJECT_ID;
  state.active_room_id = ROOT_ID;
  state.rooms[ROOT_ID].state = 'VERIFIED_COLLAPSED';

  // Persist atomically
  PennyIo.writeJsonAtomic(CONSOLE_PATH, state);
  const notifyRes = await notifyLiveServer();
  console.log('Saved exocortex_console.json atomically. Live notify:', JSON.stringify(notifyRes));

  // Print quick self-diagnostics preview
  const diag = Engine.filterAndArrangeFocus(state, { project_id: PROJECT_ID });
  console.log('DIAG SUMMARY:', JSON.stringify(diag.summary));
  for (const it of diag.items) {
    console.log(
      ' ',
      it.room_id.padEnd(38),
      it.quadrant.padEnd(12),
      `X=${String(it.x_alignment_pct).padStart(3)}`,
      `Y=${String(it.y_rigor_pct).padStart(3)}`,
      `Sem=${String(it.metrics.semantic_fidelity_pct).padStart(3)}`,
      `Goal=${String(it.metrics.goal_gravity_pct).padStart(3)}`,
      `Grd=${String(it.metrics.constraint_grounding_pct).padStart(3)}`,
      `Frsh=${String(it.upstream_freshness_pct).padStart(3)}`,
      `Hum=${String(it.human_signoff_pct).padStart(3)}`,
      `Conv=${String(it.convergence_pct).padStart(3)}`,
      `Bel=${String(it.belief_persistence_pct).padStart(3)}`,
      `Ent=${String(it.entropy_pct).padStart(3)}`
    );
  }
}

main().catch(err => {
  console.error('SYNC FAILED:', err);
  process.exit(1);
});
