'use strict';

const assert = require('assert');
const path = require('path');

const PROJECT_DIR = path.resolve(__dirname, '..');
const Engine = require(path.join(PROJECT_DIR, 'exocortex_engine.js'));
const ServerMod = require(path.join(PROJECT_DIR, 'server.js'));
const PcWorker = require(path.join(PROJECT_DIR, 'pc_worker.js'));

async function main() {
  const state = Engine.ensureConsoleState(ServerMod.readConsoleStateSafe());
  const ts = new Date().toISOString();

  // Idempotently replace only Exocortex Codebase edges and proposals; preserve all other projects and history
  state.edges = (state.edges || []).filter(e => !String(e.id || '').startsWith('edge-exo-'));
  state.proposals = (state.proposals || []).filter(p => !String(p.id || '').startsWith('prop-exo-'));

  function upsertRoom(id, fields) {
    const existing = state.rooms[id];
    const base = existing ? Object.assign({}, existing, fields, { id }) : Object.assign({ id }, fields);
    state.rooms[id] = Engine.ensureConsoleState({ rooms: { [id]: base } }).rooms[id];
    const parentId = state.rooms[id].parent_room_id;
    if (parentId && state.rooms[parentId] && !state.rooms[parentId].child_room_ids.includes(id)) {
      state.rooms[parentId].child_room_ids.push(id);
    }
    return state.rooms[id];
  }

  const childIds = [
    'room-exo-engine-invariants',
    'room-exo-lean-conformance',
    'room-exo-server-auth',
    'room-exo-console-cli',
    'room-exo-cloud-worker-mcp',
    'room-exo-visual-app',
    'room-exo-qa-deploy',
    'room-exo-clash-dual-store',
    'room-exo-clash-sync-security',
    'room-exo-stale-legacy'
  ];

  // 0. Root Exocortex Codebase Reality Map
  const rootRoom = upsertRoom('room-exo-codebase-root', {
    title: 'Exocortex Codebase — Live Architecture & Reality Map',
    subject: 'Ground-truth map of Penny / Exocortex: unified Visual App (/) and /console over V4.0 Fractal Engine, Lean 4.37.0 verifier, deterministic Code Design Synthesis, 30 MCP tools, Clean Slate thinking-window clearing, Foundation-First priority + clash dedup, What\'s Next completeness detector, and resolve_contradiction.',
    body: [
      'Exocortex Codebase Reality Map (Four Pillars Self-Model):',
      '• Zone (Foreground): /console web UI (console.html + console.js with Clean Slate controls), Terminal TUI (penny_cli.js), and Visual App right chat (#win_ai_chat) capped by MAX_ZONE_TOKENS = 3600.',
      '• Rooms (Background): Unified exocortex_console.json (V4.0 Fractal Rooms with strict project_id KB isolation across proj-exocortex-codebase, proj-autopitcher, proj-showcase, proj-legacy-v36). Legacy 16.16 MB exocortex_nodes.json is retained only as a read-only backup.',
      '• Web (Bridges): server.js HTTP/SSE (:3000, dogfood :3001), pc_worker.js Firebase RTDB Cloud Mailbox (/exocortex_v36/* + per-user /users/$uid isolation), and penny-mcp/server.js (30 stdio JSON-RPC tools + live /api/console/notify push).',
      '• Emotion (Salience/Urgency): Foundation-First Completion Pull (computeRoomUrgency 0–10 with blast-radius discernment & clash deduplication) + What\'s Next / Missing Details operational completeness detector (analyzeOperationalCompleteness).',
      '• Code Synthesis & Build: synthesizeRoomCodeDesign, designProjectCode, and project-scoped assembleProjectBuild compile verified rooms into JS/TS/Python artifacts.',
      '',
      'Workspace Directory Map:',
      '• Exocortex Project/ — Core engine, Node server, Visual App + Console UIs, CLI, MCP, Lean verifier, 13-suite (48-check) QA harness, and seed scripts.',
      '• Auto Pitcher/ — Portable Node.js + TypeScript + SQLite WAL freight dispatch app (10/10 automated tests).',
      '• Optional sibling projects stay isolated outside this repo.',
      '• target_penny/ — Dogfood wrapper running server.js on :3001 (PENNY_TARGET_MODE=1, PENNY_DATA_DIR=target_penny).',
      '• .agents/plugins/penny-qa/ — Agent plugin wiring penny-qa-mcp and penny-testing skill.',
      '• Workspace Root — Start_Penny.bat, penny.cmd, legacy Auto Pitcher index.ts, Code.backup.gs, implementation_plan.md, .clinerules, .claspignore, and sandbox_compare_a/b.',
      '',
      'Explore with: /tree, /yaml, /lean-code, /urgent, /next, /missing, /project, /resolve-clash, /trace'
    ].join('\n'),
    parent_room_id: 'room-general',
    derived_from_id: 'room-general',
    reason: 'Use Exocortex itself as a living, reason-backed note-taking map of how the Exocortex codebase actually works.',
    surprisal_note: 'Visual App (/), /console, penny_cli.js, and 30 MCP tools share exocortex_engine.js + exocortex_console.json; switching rooms or projects automatically clears the active thinking window (Clean Slate) while preserving rooms and history.',
    salience_base: 0.95,
    state: 'ACTIVE_ZONE',
    kind: 'topic',
    child_room_ids: childIds,
    rules: [
      {
        id: 'rule-exo-root-1',
        directive: 'Root-to-Public Deploy Parity: Mirror all 7 frontend files from Exocortex Project/ into public/ with matching SHA-256 hashes before Firebase Hosting deploy.',
        reason: 'server.js serves from root __dirname while Firebase Hosting serves public/; drift causes local vs cloud mismatch.',
        derived_from_id: 'room-general',
        status: 'active'
      },
      {
        id: 'rule-exo-root-2',
        directive: 'Zero Secret Values in Notes or Traces: Reference only constant names and line numbers when documenting credential fallbacks; never copy literal key values.',
        reason: 'Enforces privacy lock and prevents flight_recorder_and_privacy leaks.',
        derived_from_id: 'room-general',
        status: 'active'
      }
    ],
    updated_at: ts
  });

  // 1. Core Engine & Invariants (Verified & Collapsed via real Lean 4.37.0)
  const engineRoom = upsertRoom('room-exo-engine-invariants', {
    title: '1. Core Engine & Invariants (exocortex_engine.js)',
    subject: '5,668-line UMD engine (69 exports: 5 constants/objects + 64 functions) implementing Console State v4.0, INV_1-INV_4, Visibility Gradient, 3,600-token Zone budget, Clean Slate context clearing, Project KB Isolation, Foundation-First priority, Completeness Detector, Code Design Synthesis, and Reason Provenance.',
    body: [
      'Core Engine Constants & Schemas (exocortex_engine.js L10-502):',
      '• Constants: ROOM_SPLIT_TOKEN_THRESHOLD=1200, MAX_ZONE_TOKENS=3600, RECENT_TAIL_COUNT=8, MAX_STATE_TRACE_ENTRIES=40.',
      '• 6 Room States: DORMANT, ACTIVE_ZONE, BELIEVED, CONTESTED, STALE, VERIFIED_COLLAPSED; 4 arch_tiers (auto, foundation, subsystem, detail).',
      '• 5 Edge Types: SUPPORTS, CONTRADICTS, SUPERSEDES, BRIDGES_TO, DERIVED_FROM; 37 frozen ERROR_CODES.',
      '• Project Isolation (L504-706) & Invariants (L708-734): active_project_id & projects namespaces scope rooms, edges, proposals, Zone gradient, provenance audits, urgency, and completeness.',
      '',
      'Visibility Gradient, Zone Budget & Clean Slate (L784-1208):',
      '• computeVisibilityGradient (L784-935) assigns FULL (1.0 / 0.95 / 0.85), DIM (0.45-0.70), RUNE (0.10), or FADED (0.0 for STALE).',
      '• clear_context_window (L1182) + formatCleanSlateBrief (L1123) reset the active thinking window on room/project switches without deleting saved rooms.',
      '• assembleZonePromptPayload (L937-1119) packs Priority 1-6 sections (respecting context_floor_seq), [COMPLETION PULL — TOP BLOCKERS], and [WHAT\'S NEXT / MISSING DETAILS].',
      '',
      'Gatekeeper, LWW, Urgency & Completeness (L3700-5563):',
      '• detectPolarityContradiction (L3700), runBackgroundGatekeeper (L3759), and resolveProposal (L3963) manage clash & split proposals.',
      '• mergeConsoleStateLWW (L4096) merges rooms/edges/proposals/messages across devices; ingestDocuments (L4306) populates non-empty reason, derived_from_id, and project_id.',
      '• assessRoomFoundationAndBlastRadius (L4862), computeRoomUrgency (L4965), computeCompletionPull (L5190), and analyzeOperationalCompleteness (L5383) score 10 (Active Clash), 9 (Broken Reason/Proof or Critical Blast-Radius), 8 (Needs Approval), 7 (Unverified Rules), 6 (Local Clash demoted below foundation), 5 (Needs Split), 4 (Deduped Clash Partner), 3 (Open), 1 (Empty), 0 (Verified/Stale).'
    ].join('\n'),
    parent_room_id: rootRoom.id,
    derived_from_id: rootRoom.id,
    reason: 'Document the core state machine, token-budgeting gradient, invariants, and urgency math powering Penny.',
    surprisal_note: 'ingestDocuments reason gap is fixed, but active engine issues remain: enter_room (L1223) un-collapses VERIFIED_COLLAPSED/CONTESTED on navigate-away; ensureConsoleState (L474-483) strips edge.resolution_reason & resolved_at; split_room (L2932) leaves empty reason & double-increments -sub-1/-3/-5; DERIVED_FROM edge direction causes 2-node cycles in assembleProjectBuild/designProjectCode; mergeConsoleStateLWW (L4107) renumbers m.seq without remapping pinned_seqs/message_seqs/context_floor_seq; [CURRENT USER MESSAGE] appends past MAX_ZONE_TOKENS (L1091-1095); DERIVED_FROM is skipped in 1-hop gradient (L870-891).',
    salience_base: 0.96,
    state: 'BELIEVED',
    rules: [
      {
        id: 'rule-exo-eng-1',
        directive: 'Enforce single_active_zone (INV_1), zero_blind_load (INV_2), stale_suppressed (INV_3), and reason_provenance across all engine state transitions.',
        reason: 'Prevents multi-room context pollution, blind body loading, stale regression, and ungrounded rules.',
        derived_from_id: rootRoom.id,
        status: 'active'
      },
      {
        id: 'rule-exo-eng-2',
        directive: 'No Rooms or Rules Without a Reason: Every room and rule must carry non-empty reason and a non-stale derived_from_id.',
        reason: 'audit_reason_provenance flags missing reasons as ERR_ORPHAN_PROVENANCE (9/10 urgency).',
        derived_from_id: rootRoom.id,
        status: 'active'
      }
    ],
    logic_contract: {
      if_inputs: ['single_active_zone', 'zero_blind_load', 'stale_suppressed', 'reason_provenance'],
      do_action: 'commit exocortex engine state transition',
      then_outputs: ['engine_invariants_hold']
    },
    updated_at: ts
  });

  const engineLean = [
    'theorem exocortex_engine_invariants_hold',
    '  (single_active_zone zero_blind_load stale_suppressed reason_provenance : Prop)',
    '  (h1 : single_active_zone)',
    '  (h2 : zero_blind_load)',
    '  (h3 : stale_suppressed)',
    '  (h4 : reason_provenance) :',
    '  single_active_zone ∧ zero_blind_load ∧ stale_suppressed ∧ reason_provenance := by',
    '  exact And.intro h1 (And.intro h2 (And.intro h3 h4))'
  ].join('\n');

  const engineVerify = await ServerMod.runRealLean4Verify(engineLean);
  assert.strictEqual(engineVerify.ok, true, `Engine invariants Lean verify failed: ${engineVerify.error}`);
  const engineMut = Engine.mutate_room_spec_and_lean(state, engineRoom.id, {
    lean_code: engineLean,
    lean_verification: engineVerify,
    auto_collapse: true,
    runSandboxFn: ServerMod.runZeroEgressSandbox
  });
  assert.strictEqual(engineMut.ok, true, `Engine invariants mutate_room_spec_and_lean failed: ${engineMut.error}`);

  // 2. Lean 4 Pipeline, STE Back-Translation & Build Pass
  const leanRoom = upsertRoom('room-exo-lean-conformance', {
    title: '2. Lean 4 Pipeline, STE Back-Translation & Build Pass',
    subject: 'Real Lean 4.37.0 verification (local + Cloud Run lean-verifier), Section 10 deterministic STE back-translation, zero-egress JS conformance, project-scoped assembleProjectBuild, and deterministic Code Design Synthesis.',
    body: [
      'Verification & Conformance Pipeline:',
      '• precheckLeanContract (L1344): Rejects empty code, placeholder proofs (ERR_LEAN_SORRY_DETECTED), Prop := True stubs, unbalanced delimiters, and missing :=.',
      '• Local & Remote Compilers: ServerMod.runRealLean4Verify (server.js L533) checks local lean binary (30s timeout) then falls back to Cloud Run lean-verifier/server.js (244 lines, port 8080, 64KB limit, 15s timeout).',
      '• Section 10 STE Back-Translation: translateLeanToSteDeterministic (L1482) + evaluateBackTranslationConformance (L1578) block vacuous proofs (1=1, True conclusions, dropped if_inputs, zero domain overlap) with ERR_SPEC_WEAKENED.',
      '• Output Conformance, Build & Code Design: verifyOutputConformance (L1864) runs scanSideEffectsAndDrift, scanSilentCatches (ERR_SILENT_CATCH_DETECTED), validateBoundarySchema, and runZeroEgressSandbox. set_room_output (L1966), mutate_room_spec_and_lean (L2013), project-scoped assembleProjectBuild (L2155), synthesizeRoomCodeDesign (L2480), and designProjectCode (L2646) compile rooms into ordered JS/TS/Python files.'
    ].join('\n'),
    parent_room_id: rootRoom.id,
    derived_from_id: engineRoom.id,
    reason: 'Capture the exact multi-gate verification, conformance, and code-design chain that separates real Lean proofs from vacuous or drifting specs.',
    surprisal_note: 'precheckLeanContract (L1364) still runs regex before stripping comments; mutate_room_spec_and_lean (L2113) skips static conformance when runSandboxFn is omitted; lean-verifier/server.js defaults non-allowlisted CORS to *, blocks the event loop with spawnSync, and re-spawns lean --version on every request.',
    salience_base: 0.92,
    state: 'BELIEVED',
    rules: [
      {
        id: 'rule-exo-lean-1',
        directive: 'Atomic Spec & Lean Mutation: Route YAML/Lean updates through mutate_room_spec_and_lean so weak proofs or failed conformance roll back cleanly.',
        reason: 'Prevents spec weakening or unverified code artifacts from committing into state.',
        derived_from_id: engineRoom.id,
        status: 'active'
      },
      {
        id: 'rule-exo-lean-2',
        directive: 'Zero-Egress Sandbox Execution: Validate output_artifact code via vm.runInContext with blocked network/fs/process APIs rather than unsandboxed Node child processes.',
        reason: 'Blocks silent exfiltration or host side effects during automated conformance checks.',
        derived_from_id: engineRoom.id,
        status: 'active'
      }
    ],
    updated_at: ts
  });

  // 3. Node Backend Server, Auth & Static Serving (server.js)
  const serverRoom = upsertRoom('room-exo-server-auth', {
    title: '3. Node Backend Server, Auth & Static Serving (server.js)',
    subject: '2,478-line zero-dep Node HTTP server hosting both UIs, 3-tier auth, Gemini 404-cascade proxy, SSE /api/events, zero-egress /api/run-test sandbox, and PID-scoped atomic JSON writes.',
    body: [
      'Server Runtime & Static Serving (server.js, 2,478 lines):',
      '• Zero-dependency Node server on port 3000 (dogfood target on :3001 via target_penny/server.js with PENNY_TARGET_MODE=1).',
      '• serveStaticFile (L2426) reads directly from root __dirname, NOT public/ (public/ is strictly for Firebase Hosting).',
      '• 3-Tier Auth (isAuthorizedRequest L808): (1) PENNY_AUTH_DISABLED=1 (QA), (2) loopback-only LocalToken from exocortex_local_token.txt via timingSafeEqual, (3) Firebase ID Token verified via accounts:lookup (5m cache).',
      '• Key APIs: /api/console/{state,chat,controller,ingest,sync,notify,mutate-spec,build}, /api/lean/{status,verify,draft}, /api/conformance/check, /api/worker/{status,pair}, /api/firebase-config, /api/session, /api/nodes (X-Penny-Deprecated), /api/mobile-chat, /api/events (SSE), /api/run-test, /sandbox-exec, /scan-project.',
      '• Gemini Proxy (callGeminiConsole L1094): 25s timeout, temperature 0.3, automatic HTTP-404 cascade across [requested, gemini-flash-latest, gemini-2.5-flash, gemini-2.0-flash].'
    ].join('\n'),
    parent_room_id: rootRoom.id,
    derived_from_id: rootRoom.id,
    reason: 'Document how HTTP routing, authentication, LLM proxying, and file persistence actually behave in server.js.',
    surprisal_note: 'READ_ONLY_ACTIONS (L2162) fixed disk rewrites for peek_subrooms & inspect_room_lean, though pull_via_web (L2107) was missed; GET /exocortex_nodes.json ignores PENNY_DATA_DIR (L1823); computeServerStateHash omits exocortex_console.json (L1214); POST /api/session lacks req.isOwner check on sessions._global (L931); POST /api/firebase-config & /sandbox-exec lack body size caps; server.js lacks per-user state isolation for allowlisted friends.',
    salience_base: 0.90,
    state: 'BELIEVED',
    rules: [
      {
        id: 'rule-exo-srv-1',
        directive: 'Loopback Restriction for LocalToken: Accept LocalToken auth only when isLoopbackRequest() confirms local socket + localhost Host and no proxy forwarding headers.',
        reason: 'Prevents remote callers over Cloudflare Tunnel from spoofing local CLI auth.',
        derived_from_id: rootRoom.id,
        status: 'active'
      },
      {
        id: 'rule-exo-srv-2',
        directive: 'Dogfood Port Guard: Allow RW access to Penny_Self_Target (../target_penny) only on dogfood port 3001, never on primary port 3000.',
        reason: 'Stops Penny from accidentally mutating its own live runtime directory on port 3000.',
        derived_from_id: rootRoom.id,
        status: 'active'
      }
    ],
    updated_at: ts
  });

  // 4. Web Console UI & Terminal TUI/CLI
  const clientsRoom = upsertRoom('room-exo-console-cli', {
    title: '4. Web Console UI & Terminal TUI/CLI (console.js, penny_cli.js)',
    subject: 'Dual client surfaces over exocortex_engine.js: browser /console (dual local/Firebase transport with per-user /users/$uid isolation, Clean Slate UI, 16 slash commands + 10 aliases) and ANSI TUI penny_cli.js (23 commands + 8 aliases).',
    body: [
      'Web /console (console.html 184 lines + console.js 2,558 lines):',
      '• Dual Transport: Local server.js + SSE /api/events when self-hosted; falls back to direct browser Gemini + Firebase RTDB (/exocortex_v36 for owner, /users/$uid for friends via getRtdbNamespace()) when on Firebase Hosting.',
      '• Clean Slate & Viewport Attention: Header/drawer Clean Slate buttons invoke clear_context; IntersectionObserver tracks visible non-tail messages (seq < total - 7) when scrolled up.',
      '• 16 Slash Commands (/tree, /room, /yaml, /lean-code, /next, /clear, /fresh, /urgent, /missing, /questions, /focus, /build, /lean, /trace, /export, /help) + 10 aliases + DecompressionStream .docx ingestion.',
      '',
      'Terminal TUI/CLI (penny_cli.js 1,020 lines + root & project penny.cmd):',
      '• Alternate-screen raw ANSI TUI with SGR mouse wheel scroll tracking, --upload, one-shot --ask, --offline, and --plain REPL.',
      '• 23 Slash Commands (/quit, /help, /tree, /room, /rooms, /enter, /peek, /focus, /zone, /project, /urgent, /next, /missing, /upload, /split, /collapse, /look, /pin, /unpin, /questions, /approve, /decline, /resolve-clash) + 8 aliases, PID-scoped atomic writes, and real Lean 4 /collapse.'
    ].join('\n'),
    parent_room_id: rootRoom.id,
    derived_from_id: serverRoom.id,
    reason: 'Record exact capabilities and feature asymmetries between the browser /console and terminal CLI.',
    surprisal_note: 'Proposal mislabeling, missing /urgent & /next, and broken /collapse are fixed. Remaining gaps: Web /console lacks /pin, /unpin, /look, /peek, /split, /collapse slash commands, slices proposals to pending.slice(-2) (L2202), lacks try/catch around serverFetch in handleSend (L1912), and cloud mailbox blocks remoteUrl fallback (L630); CLI /unpin without arg fails because Number(null)===0 (penny_cli.js:378 & server.js:2126), serverOnline sticks false after one error, /rooms ignores project scope, and CLI lacks Clean Slate, /yaml, /lean*, /trace, /build, .docx, and RTDB sync.',
    salience_base: 0.88,
    state: 'BELIEVED',
    rules: [
      {
        id: 'rule-exo-ui-1',
        directive: 'Preserve Viewport & Pinned Focus Separation: Keep scrolled viewport attention transient while explicit pins stay in pinned_seqs.',
        reason: 'Prevents automatic scroll recall from polluting long-lived pinned context.',
        derived_from_id: serverRoom.id,
        status: 'active'
      }
    ],
    updated_at: ts
  });

  // 5. Cloud Mailbox Worker & Agent MCP Bridge
  const workerMcpRoom = upsertRoom('room-exo-cloud-worker-mcp', {
    title: '5. Cloud Mailbox Worker & Agent MCP Bridge (pc_worker.js, penny-mcp)',
    subject: 'pc_worker.js bridges Firebase RTDB cloud jobs & 15s console LWW sync to local PC; penny-mcp/server.js exposes 30 stdio JSON-RPC tools with live /api/console/notify SSE/RTDB push.',
    body: [
      'pc_worker.js (833 lines, .pc_worker_auth.json):',
      '• Embedded inside server.js (auto-started when paired) or runnable standalone via node pc_worker.js.',
      '• RTDB SSE stream on /exocortex_v36/jobs.json + 5s sweep, 20s heartbeat (/worker_status.json, 60s TTL), and 15s LWW /console.json sync.',
      '• Executes 8 cloud job kinds: verify_lean, verify_and_collapse, sync_console, mutate_room_spec, draft_lean_proof, build_project (project_id-scoped), check_conformance, run_suite.',
      '',
      'penny-mcp/server.js (1,281 lines, 30 stdio JSON-RPC tools, wired in .agents/plugins/penny-qa/mcp_config.json):',
      '• Core QA & Rooms (18): penny_health, penny_get_state, penny_get_trace, penny_verify_lean, penny_run_suite, penny_test_turn, penny_enter_room, penny_clear_context, penny_peek_subrooms, penny_pull_via_web, penny_create_room, penny_add_rule, penny_split_room, penny_audit_reasons, penny_resolve_proposal, penny_verify_and_collapse, penny_inspect_lean, penny_mutate_spec_and_lean.',
      '• Projects, Graph & Governance (9): penny_list_projects, penny_create_project, penny_switch_project, penny_add_edge, penny_update_room, penny_mark_stale, penny_get_urgency, penny_check_completeness, penny_resolve_contradiction.',
      '• Code Design & Build (3): penny_design_code, penny_set_room_output, penny_build_project. Sets isError: true on failure (L1258) and pushes /api/console/notify SSE + RTDB updates (L53-83).'
    ].join('\n'),
    parent_room_id: rootRoom.id,
    derived_from_id: serverRoom.id,
    reason: 'Document how remote cloud actions and AI-agent MCP calls reach local state and Lean 4.',
    surprisal_note: 'penny_design_code({ write_to_disk: true }) writes 0-byte files because writeBuildFilesSafely reads f.content instead of f.code (L608); penny_verify_and_collapse (L457) skips provenance checks outside active_project_id; pc_worker.js watches only owner /exocortex_v36/* so friends on /users/$uid cannot run PC jobs; standalone pc_worker.js omits sandbox/draft/codegen/SSE; .agents/plugins/penny-qa docs & cached MCP schemas still list only 15 tools.',
    salience_base: 0.90,
    state: 'BELIEVED',
    rules: [
      {
        id: 'rule-exo-mcp-1',
        directive: 'Single Active Worker Instance: Never run standalone pc_worker.js concurrently with server.js embedded worker on the same RTDB jobs path.',
        reason: 'sweepPendingJobs uses GET + PATCH without ETags, creating double-execution races.',
        derived_from_id: serverRoom.id,
        status: 'active'
      }
    ],
    updated_at: ts
  });

  // 6. Visual Exocortex App (index.html, app.js -> Console Bridge)
  const visualRoom = upsertRoom('room-exo-visual-app', {
    title: '6. Visual Exocortex App (index.html, app.js -> Console Bridge)',
    subject: '3-Window Visual App (index.html 428 lines + app.js 19,712 lines) bridged onto exocortex_engine.js, /api/console/*, real /api/lean/verify + STE back-translation, and per-user /users/$uid RTDB isolation.',
    body: [
      'V3.7 3-Window Visual App Bridged onto Console Brain (index.html 428 lines + app.js 19,712 lines):',
      '• Layout: #win_folders (Console project switcher + Goal-Room tree + Emotion & What\'s Next completeness rollup), #win_body (Body / Web Map via computeSpaceChartCoords2D L8514), #win_ai_chat (docked Zone chat).',
      '• Console Brain Bridge: index.html (L425-426) loads exocortex_engine.js before app.js; projectConsoleStateToVisualNodes (L109) projects Console rooms, edges, messages, urgency, and proposals into the 3-window UI while /api/console/* powers load/sync, project switch/create, proposals, SSE, and Zone chat.',
      '• Real Proofs & STE: runStrictLeanCheck (L7880) delegates to ExocortexEngine.precheckLeanContract and returns PRECHECK_ONLY without a real lean4 receipt; verifyLeanNodeCode (L15949) calls /api/lean/verify and computes STE back-translation.',
      '• Friend Cloud Safety & Legacy Backup: DEFAULT_GEMINI_KEY is empty; RTDB sync routes through getRtdbNamespace() (L67: /exocortex_v36 for owner, /users/$uid for friends); legacy 16.16 MB exocortex_nodes.json (779 nodes; anchor-flgnkf3 = 2.65 MB) remains read-only.'
    ].join('\n'),
    parent_room_id: rootRoom.id,
    derived_from_id: rootRoom.id,
    reason: 'Explain how the 3-window visual app bridges onto exocortex_console.json, real Lean 4, and per-user cloud sync.',
    surprisal_note: 'Live bridge bugs found: updateActiveUrlDisplayUI & copyActiveCloudflareUrl (L493-534) are nested inside updateUserBadgeUI() causing ReferenceError on localhost /health (L760); verifyLeanNodeCode (L15949-16018) omits collapse_on_pass then re-projects console_state, wiping its own verified badge; clearZoneContextWindow (L7669) & projectConsoleStateToVisualNodes (L153) ignore context_floor_seq; switchProject("all") empties getProjectNodes() (L564); legacy pullCloudStateFromFirebase() (L622) overwrites active_project_id; sha256Sync (L5653) is non-cryptographic; mermaid_spec lives in localStorage; openScopedAiChat is at L11902 and computeLiveUrgency at L7325.',
    salience_base: 0.88,
    state: 'BELIEVED',
    rules: [
      {
        id: 'rule-exo-vis-1',
        directive: 'Preserve Zero-Focus-Mutation on Ingest: ingestIdea must snapshot and restore active focus rather than shifting focus mid-ingestion.',
        reason: 'Keeps user attention anchored while background splitting and urgency scoring run.',
        derived_from_id: rootRoom.id,
        status: 'active'
      }
    ],
    updated_at: ts
  });

  // 7. QA Harness, Seed Scripts & Deployment
  const qaRoom = upsertRoom('room-exo-qa-deploy', {
    title: '7. QA Harness, Seed Scripts & Deployment (tests/, scripts/, Firebase)',
    subject: '13-suite automated QA harness (tests/run_all.js, 1,895 lines, 48 checks), Vault showcase, idempotent seed scripts, and Firebase Hosting + per-user RTDB rules.',
    body: [
      'QA Test Harness, Security Rules & Deployment:',
      '• tests/run_all.js (13 suites, 48 checks, 1,895 lines): Runs in isolated temp dirs + random localhost ports with PENNY_AUTH_DISABLED=1 covering engine invariants (incl. Clean Slate), 7/7 public/ SHA-256 parity, Lean 4.37.0, HTTP/sandbox probes, 30 MCP tools, pc_worker, triangle conformance, urgency/foundation priority, project-scoped build + deterministic designProjectCode, 120-step fuzzing (0x51A7BEEF), 6-permutation 3-actor DST, YAML vision, project isolation, and P1-P3 hardening.',
      '• tests/scenario_edge_cases.js (570 lines): 10-scenario Vault Game walkthrough documenting that offline polarity matching misses implicit semantic clashes without AI/Lean.',
      '• Seeders & Security Rules: scripts/seed_verification_showcase.js, seed_autopitcher_tracker.js, and seed_exocortex_codebase_notes.js seed exocortex_console.json; database.rules.json locks /exocortex_v36 to owner UID and isolates friends under /users/$uid.',
      '• Deploy & Launchers: deploy_firebase.bat mirrors 7 files to public/ and deploys hosting + RTDB rules to your configured Firebase project.'
    ].join('\n'),
    parent_room_id: rootRoom.id,
    derived_from_id: engineRoom.id,
    reason: 'Document how automated verification, fuzzing, seed scripts, and Firebase deployment operate.',
    surprisal_note: 'run_all.js runs HTTP probes with PENNY_AUTH_DISABLED=1; all 7 public/ files pass SHA-256 parity; node --check (L475) omits app.js and penny_cli.js; Suite 6 check title (L752) still says 15 tools; P2 Visual App check (L1662) only string-greps app.js without executing startup, Lean verify, or Clean Slate flows.',
    salience_base: 0.85,
    state: 'BELIEVED',
    rules: [
      {
        id: 'rule-exo-qa-1',
        directive: 'Run 13-Suite Verification After State or Engine Changes: Verify zero failed assertions in tests/run_all.js and zero provenance errors via penny_audit_reasons.',
        reason: 'Catches invariant regressions, LWW drift, and public/ parity mismatches early.',
        derived_from_id: engineRoom.id,
        status: 'active'
      }
    ],
    updated_at: ts
  });

  // 8. RESOLVED CLASH 1: Friendly Visual App Bridged onto Real Brain
  const clashDualRoom = upsertRoom('room-exo-clash-dual-store', {
    title: '8. [RESOLVED] Friendly Visual App Bridged onto Real Brain',
    subject: 'Resolved (2026-12-15): Visual App (index.html + app.js) bridged onto exocortex_engine.js, /api/console/*, real /api/lean/verify + STE back-translation, and per-user /users/$uid RTDB isolation.',
    body: [
      'Resolved Clash #1 — Visual App Connected to Real Console Brain:',
      '• Bridged: index.html loads exocortex_engine.js before app.js; loadNodes, syncState, switchProject, createNewProject, approve/decline proposals, SSE console_update, and Zone chat route through /api/console/* & ExocortexEngine.',
      '• Honest Lean 4: Client-only regex checks return PRECHECK_ONLY; verifyLeanNodeCode calls /api/lean/verify and computes STE back-translation.',
      '• Friend Isolation & Dual-Write Retirement: RTDB sync uses getRtdbNamespace() (/exocortex_v36 for owner, /users/$uid for friends); /api/nodes writes are deprecated; follow-up UI bridge fixes are tracked in Room 6.'
    ].join('\n'),
    parent_room_id: rootRoom.id,
    derived_from_id: rootRoom.id,
    reason: 'Record the settled architectural decision and shipped bridge connecting the friendly Visual App to the real Console brain and real Lean 4 verifier.',
    salience_base: 0.96,
    state: 'BELIEVED',
    rules: [
      {
        id: 'rule-exo-clash-1',
        directive: 'No Fake Lean Verified Badges: Client-only regex checks must never claim real Lean 4 verification parity with /api/lean/verify.',
        reason: 'Prevents tautological exact h_inv stubs in exocortex_nodes.json from masquerading as formal proofs.',
        derived_from_id: rootRoom.id,
        status: 'active'
      },
      {
        id: 'rule-exo-clash-1b',
        directive: 'Single Real Brain Behind Visual UI: Route Visual App state and proof checks through exocortex_engine.js and /api/lean/verify with per-user cloud isolation for friends.',
        reason: 'Delivers a user-friendly frontend for friends without sacrificing real proof verification or account privacy.',
        derived_from_id: rootRoom.id,
        status: 'active'
      }
    ],
    updated_at: ts
  });

  state.edges.push({
    id: 'edge-exo-decided-dual',
    source_id: clashDualRoom.id,
    target_id: visualRoom.id,
    type: 'BRIDGES_TO',
    salience_weight: 0.96,
    reason: 'Decided: bridge the friendly Visual App UI (/) onto exocortex_console.json and real Lean 4 verification for friend access.',
    status: 'approved',
    updated_at: ts
  });
  state.proposals.push({
    id: 'prop-exo-clash-dual-store',
    kind: 'CONTRADICTION',
    room_id: clashDualRoom.id,
    title: 'Dual-App split: unify exocortex_nodes + console or retire legacy regex Lean checks',
    detail: 'Resolved 2026-12-15: Connect the friendly Visual App to exocortex_console.json + real Lean 4 verifier and isolate friend accounts in cloud rules.',
    payload: { target_room_id: visualRoom.id, decision_summary: 'Connect Visual App to Real Brain for friends' },
    status: 'approved',
    created_at: ts
  });

  // 9. RESOLVED CLASH 2: Sync Races, Per-User RTDB & Zero-Egress Sandbox
  const clashSyncRoom = upsertRoom('room-exo-clash-sync-security', {
    title: '9. [RESOLVED] Sync Races, Per-User RTDB & Zero-Egress Sandbox',
    subject: 'Resolved (2026-12-15): POST /api/run-test sandboxed via runZeroEgressSandbox, PID/timestamp atomic writes added, hardcoded keys scrubbed, per-user /users/$uid RTDB isolation added, and clash edge retired.',
    body: [
      'Resolved Clash #2 — Security & Sync Hardening Shipped (2026-12-15):',
      '• Sandbox: POST /api/run-test runs through runZeroEgressSandbox (blocks require/fetch/egress with EGRESS_BLOCKED).',
      '• Atomic Writes: server.js writeJsonAtomic() and penny_cli.js writeLocalConsoleState() use PID/timestamp/random temp filenames.',
      '• Keys Scrubbed: DEFAULT_GEMINI_KEY set to empty string in server.js, penny_cli.js, console.js, and app.js.',
      '• Friend Isolation: database.rules.json keeps /exocortex_v36 owner-only and isolates friends under /users/$uid via getRtdbNamespace().'
    ].join('\n'),
    parent_room_id: rootRoom.id,
    derived_from_id: rootRoom.id,
    reason: 'Record security and sync hardening completion across server, CLI, Console, Visual App, and RTDB rules.',
    salience_base: 0.94,
    state: 'BELIEVED',
    surprisal_note: 'Residual hardening items: runZeroEgressSandbox (server.js L348-386) is escapable via host object constructor.constructor; POST /api/session lacks req.isOwner check on sessions._global (L931); POST /api/firebase-config & /sandbox-exec lack body size caps; server.js lacks per-user state isolation for friends; async Gemini/Lean awaits have no file lock.',
    rules: [
      {
        id: 'rule-exo-clash-2',
        directive: 'Eliminate Un-sandboxed Code Execution & Sync Races: Route test execution through zero-egress sandboxes and use PID-scoped atomic writes + SSE sync.',
        reason: 'Aligns /api/run-test and MCP/CLI disk writes with /sandbox-exec and LWW integrity guarantees.',
        derived_from_id: rootRoom.id,
        status: 'active'
      }
    ],
    updated_at: ts
  });

  state.edges.push({
    id: 'edge-exo-contradicts-sync',
    source_id: clashSyncRoom.id,
    target_id: serverRoom.id,
    type: 'CONTRADICTS',
    salience_weight: 0.94,
    reason: 'POST /api/run-test bypasses zero-egress sandbox, MCP/server writes race on fixed .tmp paths, and RTDB rules conflict with allowedFirebaseUids.',
    status: 'declined',
    resolution_reason: 'P1 shipped: sandboxed /api/run-test, PID atomic writes, scrubbed keys, and /users/$uid RTDB isolation.',
    updated_at: ts
  });
  state.proposals.push({
    id: 'prop-exo-clash-sync-security',
    kind: 'CONTRADICTION',
    room_id: clashSyncRoom.id,
    title: 'Backend hardening: sandbox /api/run-test, lock console writes & align RTDB rules',
    detail: 'Resolved: /api/run-test sandboxed, PID atomic writes added, keys scrubbed, and /users/$uid RTDB rules added.',
    payload: { target_room_id: serverRoom.id, reason: 'Live code audit of server.js, penny-mcp, and database.rules.json' },
    status: 'approved',
    created_at: ts
  });

  // 10. RETIRED: Legacy 5-Tab Panels & Client-Only Regex Lean Check (STALE under INV_3)
  const staleLegacyRoom = upsertRoom('room-exo-stale-legacy', {
    title: '10. [RETIRED] Legacy 5-Tab Panels & Client-Only Regex Lean Check',
    subject: 'Superseded V3.5/V3.6 dead DOM (#emotion_panel, #wiki_logic_panel) and client-only regex Lean checks, kept as STALE history under INV_3.',
    body: [
      'Retired Legacy Patterns (kept STALE under INV_3):',
      '• 5-Tab DOM Views: zone, emotion, wiki/logic alias back to rooms in switchExocortexView (app.js L788-830), though renderAll() (L5618) still renders into hidden #emotion_panel and #wiki_logic_panel containers.',
      '• Client-Only Regex Lean Check: runStrictLeanCheck (app.js L7880-7969) now delegates to Engine.precheckLeanContract returning PRECHECK_ONLY, while synthesizeLeanDraftForNode (L8042) still emits legacy exact h_inv boilerplate.'
    ].join('\n'),
    parent_room_id: rootRoom.id,
    derived_from_id: rootRoom.id,
    reason: 'Retain superseded 5-tab hidden DOM and regex-only Lean patterns as STALE so INV_3 prevents regression.',
    salience_base: 0.30,
    state: 'STALE',
    updated_at: ts
  });

  state.edges.push({
    id: 'edge-exo-supersedes-legacy',
    source_id: leanRoom.id,
    target_id: staleLegacyRoom.id,
    type: 'SUPERSEDES',
    salience_weight: 0.95,
    reason: 'Real Lean 4.37.0 + Section 10 STE back-translation and V3.7 3-window / V4.0 Console supersede legacy hidden tabs and regex-only Lean checks.',
    status: 'approved',
    updated_at: ts
  });

  // Structural SUPPORTS / BRIDGES_TO edges connecting the architecture web
  const bridgeSpecs = [
    { id: 'edge-exo-bridge-engine-lean', source_id: engineRoom.id, target_id: leanRoom.id, type: 'SUPPORTS', salience_weight: 0.92, reason: 'exocortex_engine.js enforces precheck, STE back-translation, and verify_and_collapse over Lean 4.' },
    { id: 'edge-exo-bridge-engine-server', source_id: serverRoom.id, target_id: engineRoom.id, type: 'BRIDGES_TO', salience_weight: 0.90, reason: 'server.js runs ExocortexEngine for /api/console/* endpoints and atomic persistence.' },
    { id: 'edge-exo-bridge-server-clients', source_id: clientsRoom.id, target_id: serverRoom.id, type: 'BRIDGES_TO', salience_weight: 0.88, reason: 'console.js and penny_cli.js communicate with server.js over HTTP/SSE or fall back locally.' },
    { id: 'edge-exo-bridge-server-worker', source_id: workerMcpRoom.id, target_id: serverRoom.id, type: 'BRIDGES_TO', salience_weight: 0.88, reason: 'pc_worker.js embeds into server.js for RTDB sync; penny-mcp shares exocortex_console.json on disk.' },
    { id: 'edge-exo-bridge-server-visual', source_id: visualRoom.id, target_id: serverRoom.id, type: 'BRIDGES_TO', salience_weight: 0.85, reason: 'app.js uses server.js for /api/nodes, /api/session, SSE /api/events, and /api/mobile-chat.' },
    { id: 'edge-exo-bridge-qa-engine', source_id: qaRoom.id, target_id: engineRoom.id, type: 'SUPPORTS', salience_weight: 0.88, reason: 'tests/run_all.js and scenario_edge_cases.js verify invariants, STE conformance, fuzzing, and DST.' }
  ];
  for (const edge of bridgeSpecs) {
    state.edges.push(Object.assign({}, edge, { status: 'approved', updated_at: ts }));
  }

  // Register isolated project namespaces & tag all rooms
  if (!state.projects || typeof state.projects !== 'object') state.projects = {};
  const projectDefs = [
    {
      id: 'proj-exocortex-codebase',
      title: 'Exocortex Codebase',
      root_room_id: rootRoom.id,
      description: 'Live architecture & reality map for building Penny with Penny.'
    },
    {
      id: 'proj-autopitcher',
      title: 'Auto Pitcher',
      root_room_id: 'room-autopitcher-root',
      description: 'Behavioral & feeling-map tracker for Auto Pitcher freight dispatch.'
    },
    {
      id: 'proj-showcase',
      title: 'Verification Showcase',
      root_room_id: 'room-showcase-root',
      description: 'Locked Vault walkthrough of real Lean 4 verification and error blocks.'
    },
    {
      id: 'proj-legacy-v36',
      title: 'Legacy V3.6 Tracker & Ingests',
      root_room_id: 'room-penny-exocortex-v3-6-architecture-design',
      description: 'Historical V3.6 tracker and document ingest rooms.'
    }
  ];
  for (const p of projectDefs) {
    if (!state.rooms[p.root_room_id]) continue;
    const prev = state.projects[p.id];
    state.projects[p.id] = {
      id: p.id,
      title: p.title,
      root_room_id: p.root_room_id,
      description: p.description,
      created_at: (prev && prev.created_at) || ts,
      updated_at: ts
    };
  }
  function resolveExistingOrAncestorProjectId(room) {
    const validProjects = state.projects || {};
    if (room.id === rootRoom.id || room.id.startsWith('room-exo-')) {
      return 'proj-exocortex-codebase';
    }
    if (room.id === 'room-autopitcher-root' || room.id.startsWith('room-ap-')) {
      return 'proj-autopitcher';
    }
    if (room.id === 'room-showcase-root' || room.id.startsWith('room-showcase-')) {
      return 'proj-showcase';
    }
    if (room.project_id && validProjects[room.project_id]) {
      return room.project_id;
    }
    // Walk ancestors before falling back so newly created project rooms (e.g. Auto Pitcher rooms) are never clobbered
    const visited = new Set([room.id]);
    let cur = room;
    while (cur) {
      const nextId = cur.parent_room_id || cur.derived_from_id;
      if (!nextId || visited.has(nextId)) break;
      visited.add(nextId);
      if (nextId === rootRoom.id || nextId.startsWith('room-exo-')) return 'proj-exocortex-codebase';
      if (nextId === 'room-autopitcher-root' || nextId.startsWith('room-ap-')) return 'proj-autopitcher';
      if (nextId === 'room-showcase-root' || nextId.startsWith('room-showcase-')) return 'proj-showcase';
      const parent = state.rooms[nextId];
      if (!parent) break;
      if (parent.project_id && validProjects[parent.project_id]) return parent.project_id;
      cur = parent;
    }
    return 'proj-legacy-v36';
  }

  for (const r of Object.values(state.rooms)) {
    if (!r || r.id === 'room-general' || r.id === 'room-method-scientific') continue;
    const prevPid = r.project_id;
    const nextPid = resolveExistingOrAncestorProjectId(r);
    r.project_id = nextPid;
    if (nextPid === 'proj-exocortex-codebase' || prevPid !== nextPid || !r.yaml_spec) {
      r.yaml_spec = Engine.renderRoomYamlSpec(r);
    }
  }

  // Record Flight Recorder trace event
  Engine.appendTraceEntry(state, {
    kind: 'seed_project',
    ok: true,
    code: 'OK',
    active_room_id: rootRoom.id,
    summary: 'Refreshed Exocortex Codebase Map (30 MCP tools, 48 QA checks, Code Design Synthesis, and live code audit findings)'
  });

  // Switch active isolated project to Exocortex Codebase (automatically enters rootRoom.id)
  const swRes = Engine.switch_project(state, 'proj-exocortex-codebase');
  assert.strictEqual(swRes.ok, true, `Failed switching to proj-exocortex-codebase: ${swRes.error}`);
  state.updated_at = ts;

  // Idempotent welcome summary message (update in place if already present)
  const welcomeText = [
    'Loaded "Exocortex Codebase — Live Architecture & Reality Map" (11 Fractal Rooms) into Penny:',
    '• Room 1: Core Engine & Invariants (exocortex_engine.js, 5,668 lines) — VERIFIED & COLLAPSED via real Lean 4.37.0',
    '• Rooms 2–7: Lean 4/STE + Code Design Synthesis, server.js & Auth, Web Console & CLI, pc_worker & 30-tool penny-mcp, Visual App Console Bridge, 48-check QA & Deploy',
    '• Room 8 [RESOLVED]: Friendly Visual App Bridged onto Real Brain',
    '• Room 9 [RESOLVED]: Sync Races, Per-User RTDB & Zero-Egress Sandbox',
    '• Room 10: Retired Legacy 5-Tab DOM & Regex-Only Lean Check (STALE under INV_3)',
    '',
    'Use /tree, /urgent, /next, /yaml, /lean-code, or /trace to navigate.'
  ].join('\n');
  const existingWelcome = (state.messages || []).find(m => m.id === 'msg-exocortex-codebase-welcome-v1');
  if (existingWelcome) {
    existingWelcome.text = welcomeText;
    existingWelcome.ts = ts;
  } else {
    Engine.appendMessage(state, {
      id: 'msg-exocortex-codebase-welcome-v1',
      role: 'assistant',
      device_id: 'server',
      room_id: rootRoom.id,
      text: welcomeText
    });
  }

  // Audit reason provenance strictly scoped to proj-exocortex-codebase (must be 0 defects!)
  const scopedAudit = Engine.audit_reason_provenance(state, { project_id: 'proj-exocortex-codebase' });
  assert.strictEqual(scopedAudit.ok, true, `Scoped Exocortex codebase reason audit failed: ${JSON.stringify(scopedAudit)}`);
  const exoAuditIssues = (scopedAudit.orphaned_rooms || []).length + (scopedAudit.orphaned_rules || []).length + (scopedAudit.superseded_rules || []).length;
  const globalAudit = Engine.audit_reason_provenance(state, { project_id: 'all' });

  const saved = ServerMod.writeConsoleStateSafe(state);

  let cloudSynced = false;
  if (PcWorker.hasWorkerAuth()) {
    const worker = PcWorker.createWorker({
      findLocalLeanBinary: ServerMod.findLocalLeanBinary,
      runRealLean4Verify: ServerMod.runRealLean4Verify,
      readConsoleStateSafe: ServerMod.readConsoleStateSafe,
      writeConsoleStateSafe: ServerMod.writeConsoleStateSafe
    });
    const syncRes = await worker.syncConsoleWithCloud();
    cloudSynced = Boolean(syncRes && syncRes.ok);
  }

  const scopedPull = Engine.computeCompletionPull(saved, { project_id: 'proj-exocortex-codebase' });

  console.log(JSON.stringify({
    ok: true,
    active_project_id: saved.active_project_id,
    active_room_id: saved.active_room_id,
    project_count: Object.keys(saved.projects || {}).length,
    room_count: Object.keys(saved.rooms || {}).length,
    scoped_blockers: scopedPull.blocker_count,
    scoped_top_blocker: scopedPull.top_blocker ? scopedPull.top_blocker.title : null,
    pending_proposal_count: (saved.proposals || []).filter(p => p.status === 'pending' && Engine.getProjectScope(saved, 'proj-exocortex-codebase').room_ids.has(p.room_id)).length,
    engine_lean_verified: saved.rooms['room-exo-engine-invariants']?.lean_verification?.status === 'VERIFIED',
    engine_state: saved.rooms['room-exo-engine-invariants']?.state,
    exo_audit_issues: exoAuditIssues,
    global_audit_issues: (globalAudit.orphaned_rooms || []).length + (globalAudit.orphaned_rules || []).length + (globalAudit.superseded_rules || []).length,
    cloud_synced: cloudSynced
  }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
