# Penny (Exocortex V3.7) — Self-Model Example (`proj-exocortex-codebase`)

A sanitized, read-only export of **Penny modeling its own architecture**—updated through **V3.7 Final Self-Audit** (50 MCP tools, Direct-Firebase MCP `PENNY_MCP_FIREBASE_SYNC=1`, `WeakMap` search index verified to `N = 25,000`, `ERR_INVALID_PROTOCOL` guard in `penny_io.js`, Mobile Focus Diagnostics stacked cards, and Lean 4-verified Module 12 Investigator) with real **Lean 4** proofs and **V3.7 provenance receipts** (`origin_pointer`, `Sal%`)—**no download required**.

- **Raw JSON state:** [`penny_self_model.json`](../json/penny_self_model.json) (valid Exocortex V4 state; personal projects, messages, and credentials excluded)
- **Rooms:** **32** total (**27** `VERIFIED_COLLAPSED`, **5** `STALE` retired/superseded)
- **Web Edges:** **47** typed graph links (`SUPPORTS`, `CONTRADICTS`, `SUPERSEDES`, `BRIDGES_TO`, `DERIVED_FROM`)
- **Verified with:** Lean (version 4.37.0, x86_64-w64-windows-gnu, commit 8ace68f13a4e75a6379035dc8cb6366221ca8c1d, Release) (`exit_code: 0`, zero `sorry`/`admit`)
- **Final Investigator Self-Audit (`code-architecture`):** `0` contradictions, `0` gaps, `16` verified supports
- **Final Investigator Self-Audit (`security-4-slot`):** `0` contradictions, `3` gaps, `3` verified supports
- **Core Goal:** Enforce deterministic formal verification, Lean 4 proof conformance, Locked Lean Column integrity, non-monotonic abduction tracking, 6+9 Emotion Focus diagnostics, atomic storage and auth security, and unified Console/Visual/MCP parity across Exocortex Penny.

---

## 1. All Rooms (Bounded Fractal Map + V3.7 Provenance)

| Room ID | Title | State | Sal% | STE | Lean 4 |
| --- | --- | --- | --- | --- | --- |
| `room-exo-engine-invariants` | 1. Core Engine & Invariants (exocortex_engine.js) | `VERIFIED_COLLAPSED` | 96% | Yes | Verified |
| `room-exo-emotion-compass` | 10. 6-Metric Emotion Comparator, 9 Extended Metrics & 5 Emotion Lenses | `VERIFIED_COLLAPSED` | 72% | Yes | Verified |
| `room-exo-locked-lean-abduction-gates` | 11. Locked Lean Column, Peircean Abduction & Benchmark Routing Gates | `VERIFIED_COLLAPSED` | 72% | Yes | Verified |
| `room-12-general-purpose-investigator-domain-l` | 12. General-Purpose Investigator & Domain Lens Engine | `VERIFIED_COLLAPSED` | 85% | Yes | Verified |
| `room-exo-graph-bolt-storage` | 12. Graph-Bolt Tokenizer & Swappable Storage (storage_adapter.js) | `VERIFIED_COLLAPSED` | 85% | Yes | Verified |
| `room-exo-swappable-llm` | 13. Swappable LLM Provider & Outbound Scrub Gate (llm_provider.js) | `VERIFIED_COLLAPSED` | 85% | Yes | Verified |
| `room-exo-v37-provenance-ledger` | 14. V3.7 Write-Path Provenance, Polarity Guard & Probation Salience | `VERIFIED_COLLAPSED` | 85% | Yes | Verified |
| `room-exo-v37-search-mincut` | 15. Universal Node Search, Relatedness Math, Min-Cut Split & 50 MCP Tools | `VERIFIED_COLLAPSED` | 85% | Yes | Verified |
| `room-exo-lean-conformance` | 2. Lean 4 Pipeline, STE Back-Translation & Build Pass | `VERIFIED_COLLAPSED` | 92% | Yes | Verified |
| `room-exo-server-auth` | 3. Node Backend Server, Auth & Static Serving (server.js) | `VERIFIED_COLLAPSED` | 90% | Yes | Verified |
| `room-exo-console-cli` | 4. Web Console UI & Terminal TUI/CLI (console.js, penny_cli.js) | `VERIFIED_COLLAPSED` | 88% | Yes | Verified |
| `room-exo-cloud-worker-mcp` | 5. Cloud Mailbox Worker & Agent MCP Bridge (pc_worker.js, penny-mcp) | `VERIFIED_COLLAPSED` | 90% | Yes | Verified |
| `room-exo-visual-app` | 6. Visual Exocortex App (index.html, app.js -> Console Bridge) | `VERIFIED_COLLAPSED` | 88% | Yes | Verified |
| `room-exo-qa-deploy` | 7. QA Harness, Seed Scripts & Deployment (tests/, scripts/, Firebase) | `VERIFIED_COLLAPSED` | 85% | Yes | Verified |
| `room-exo-clash-dual-store` | 8. [RESOLVED] Friendly Visual App Bridged onto Real Brain | `VERIFIED_COLLAPSED` | 96% | Yes | Verified |
| `room-exo-clash-sync-security` | 9. [RESOLVED] Sync Races, Per-User RTDB & Zero-Egress Sandbox | `VERIFIED_COLLAPSED` | 94% | Yes | Verified |
| `room-exo-codebase-root` | Exocortex Codebase — Live Architecture & Reality Map | `VERIFIED_COLLAPSED` | 95% | Yes | Verified |
| `room-exo-leaf-emotion-diagnostics` | Leaf: 6+9 Emotion Diagnostics, Cycle Guard & 5 Lenses | `VERIFIED_COLLAPSED` | 72% | Yes | Verified |
| `room-leaf-anchor-requirement-contradiction-in` | Leaf: Anchor-Requirement-Contradiction Investigator Gate | `VERIFIED_COLLAPSED` | 85% | Yes | Verified |
| `room-exo-leaf-io-atomic-state` | Leaf: Atomic JSON & Console State I/O | `VERIFIED_COLLAPSED` | 72% | Yes | Verified |
| `room-exo-leaf-benchmark-routing-gates` | Leaf: Benchmark Routing Gates (Entailment & Static-Agg STALE) | `VERIFIED_COLLAPSED` | 72% | Yes | Verified |
| `room-exo-leaf-focus-compass-ui` | Leaf: Focus Compass UI & Diagnostics API Parity | `VERIFIED_COLLAPSED` | 72% | Yes | Verified |
| `room-exo-leaf-lean-discovery-server` | Leaf: Lean 4 Async Binary Discovery | `VERIFIED_COLLAPSED` | 72% | Yes | Verified |
| `room-exo-leaf-locked-lean-abduction` | Leaf: Locked Lean Column, Abduction & SUPERSEDES Audit | `VERIFIED_COLLAPSED` | 72% | Yes | Verified |
| `room-exo-leaf-lean-cache` | Leaf: SHA-256 Lean Proof Cache (LRU) | `VERIFIED_COLLAPSED` | 72% | Yes | Verified |
| `room-exo-leaf-io-http-json` | Leaf: Shared HTTP/HTTPS JSON & Probe Client | `VERIFIED_COLLAPSED` | 72% | Yes | Verified |
| `room-exo-leaf-lean-verify-server` | Leaf: Unified Async Cached Lean Verifier | `VERIFIED_COLLAPSED` | 72% | Yes | Verified |
| `room-exo-stale-legacy` | 10. [RETIRED] Legacy 5-Tab Panels & Client-Only Regex Lean Check | `STALE` | 0% | — | — |
| `room-exo-leaf-io-cli-dup` | Leaf (DUP): penny_cli state/HTTP helpers | `STALE` | 0% | — | — |
| `room-exo-leaf-lean-verify-mcp-dup` | Leaf (DUP): penny-mcp blocking Lean verifier | `STALE` | 0% | — | — |
| `room-exo-leaf-io-mcp-dup` | Leaf (DUP): penny-mcp state/probe helpers | `STALE` | 0% | — | — |
| `room-exo-leaf-lean-discovery-tests-dup` | Leaf (DUP): tests blocking findLocalLeanBinary | `STALE` | 0% | — | — |

---

## 2. Typed Web Edges

| Source | Edge Type | Target | Reason |
| --- | --- | --- | --- |
| `room-exo-clash-dual-store` | `BRIDGES_TO` | `room-exo-visual-app` | Decided: bridge the friendly Visual App UI (/) onto exocortex_console.json and real Lean 4 verification for friend access. |
| `room-exo-clash-sync-security` | `CONTRADICTS` | `room-exo-server-auth` | POST /api/run-test bypasses zero-egress sandbox, MCP/server writes race on fixed .tmp paths, and RTDB rules conflict with allowedFirebaseUids. |
| `room-exo-lean-conformance` | `SUPERSEDES` | `room-exo-stale-legacy` | Real Lean 4.37.0 + Section 10 STE back-translation and V3.7 3-window / V4.0 Console supersede legacy hidden tabs and regex-only Lean checks. |
| `room-exo-engine-invariants` | `SUPPORTS` | `room-exo-lean-conformance` | exocortex_engine.js enforces precheck, STE back-translation, and verify_and_collapse over Lean 4. |
| `room-exo-server-auth` | `BRIDGES_TO` | `room-exo-engine-invariants` | server.js runs ExocortexEngine for /api/console/* endpoints and atomic persistence. |
| `room-exo-console-cli` | `BRIDGES_TO` | `room-exo-server-auth` | console.js and penny_cli.js communicate with server.js over HTTP/SSE or fall back locally. |
| `room-exo-cloud-worker-mcp` | `BRIDGES_TO` | `room-exo-server-auth` | pc_worker.js embeds into server.js for RTDB sync; penny-mcp shares exocortex_console.json on disk. |
| `room-exo-visual-app` | `BRIDGES_TO` | `room-exo-server-auth` | app.js uses server.js for /api/nodes, /api/session, SSE /api/events, and /api/mobile-chat. |
| `room-exo-qa-deploy` | `SUPPORTS` | `room-exo-engine-invariants` | tests/run_all.js and scenario_edge_cases.js verify invariants, STE conformance, fuzzing, and DST. |
| `room-exo-clash-dual-store` | `CONTRADICTS` | `room-exo-visual-app` | Visual App marks 337 nodes VERIFIED via client regex without calling real Lean 4 or syncing with exocortex_console.json. |
| `room-exo-console-cli` | `SUPPORTS` | `room-exo-codebase-root` | Prevent room urgency badge/score and top blocker tie-ordering from shifting simply when clicking/entering a room (no mutation of updated_at or state clobber on navigation). Verified by regression test in tests/run_all.js (51/51 pass). |
| `room-exo-server-auth` | `SUPPORTS` | `room-exo-codebase-root` | Eliminate false ERR_LEAN_RUNNER_UNAVAILABLE on cold start and restore pc_cloud_worker + yaml_vision_and_atomic_mutation real Lean 4.37.0 verification tests (51/51 pass). |
| `room-exo-leaf-lean-discovery-server` | `DERIVED_FROM` | `room-exo-lean-conformance` | Single source of truth for discovering local Lean 4 toolchain async. |
| `room-exo-leaf-lean-verify-server` | `DERIVED_FROM` | `room-exo-lean-conformance` | Unified non-blocking Lean 4 compiler runner with precheck, cache, and Cloud Run fallback. |
| `room-exo-leaf-lean-verify-mcp-dup` | `DERIVED_FROM` | `room-exo-lean-conformance` | Ingested live duplicate from penny-mcp/server.js L275-375 for dedup check. |
| `room-exo-leaf-lean-discovery-tests-dup` | `DERIVED_FROM` | `room-exo-lean-conformance` | Ingested live duplicate from tests/run_all.js L21-63 for dedup check. |
| `room-exo-leaf-lean-verify-server` | `SUPERSEDES` | `room-exo-leaf-lean-verify-mcp-dup` | Duplicate blocking spawnSync verifier superseded by unified async cached runRealLean4Verify. |
| `room-exo-leaf-lean-discovery-server` | `SUPERSEDES` | `room-exo-leaf-lean-discovery-tests-dup` | Duplicate blocking findLocalLeanBinary superseded by unified async findLocalLeanBinaryAsync. |
| `room-exo-leaf-lean-cache` | `DERIVED_FROM` | `room-exo-lean-conformance` | Avoid recompiling identical Lean 4 proofs (returns in ~0ms on cache hit). |
| `room-exo-leaf-io-atomic-state` | `DERIVED_FROM` | `room-exo-server-auth` | Single canonical atomic temp-write + renameSync state-file helper replacing 4 duplicated copies. |
| `room-exo-leaf-io-http-json` | `DERIVED_FROM` | `room-exo-server-auth` | Single canonical HTTP/HTTPS request, JSON wrapper, and non-throwing probe replacing 4 duplicated copies. |
| `room-exo-leaf-io-mcp-dup` | `DERIVED_FROM` | `room-exo-server-auth` | Represents duplicated readConsoleStateSafe/writeConsoleStateSafe/probeHttpJson in penny-mcp/server.js. |
| `room-exo-leaf-io-cli-dup` | `DERIVED_FROM` | `room-exo-server-auth` | Represents duplicated readLocalConsoleState/writeLocalConsoleState/httpRequestJson in penny_cli.js. |
| `room-exo-leaf-io-atomic-state` | `SUPERSEDES` | `room-exo-leaf-io-mcp-dup` | Replaced by unified penny_io.js (writeJsonAtomic, readConsoleStateFile, writeConsoleStateFile, probeHttpJson). |
| `room-exo-leaf-io-http-json` | `SUPERSEDES` | `room-exo-leaf-io-cli-dup` | Replaced by unified penny_io.js (httpRequestRaw, httpRequestJson, probeHttpJson). |
| `room-exo-emotion-compass` | `DERIVED_FROM` | `room-exo-codebase-root` | Externalize attentional control deterministically across Alignment (X) vs Rigor (Y), Blast Radius, Readiness, Freshness, Human Sign-Off, Convergence, Uncertainty, Churn, Split Pressure, and Build Readiness. |
| `room-exo-locked-lean-abduction-gates` | `DERIVED_FROM` | `room-exo-codebase-root` | Prevent proof-cheating by Chat AI, support non-destructive hypothesis retraction with audit custody, and block lossy boolean or false-STALE passes. |
| `room-exo-leaf-emotion-diagnostics` | `DERIVED_FROM` | `room-exo-emotion-compass` | Model the deterministic 6+9 Emotion Pillar math and cycle-safe dependency graph as a verified leaf module. |
| `room-exo-leaf-focus-compass-ui` | `DERIVED_FROM` | `room-exo-emotion-compass` | Verify the human-facing Focus Compass surface stays synced with root/public parity and valid diagnostics payloads. |
| `room-exo-leaf-locked-lean-abduction` | `DERIVED_FROM` | `room-exo-locked-lean-abduction-gates` | Isolate proof-cheating prevention and non-destructive abductive history tracking as a formally verified leaf. |
| `room-exo-leaf-benchmark-routing-gates` | `DERIVED_FROM` | `room-exo-locked-lean-abduction-gates` | Protect non-monotonic default reasoning and static counting memory queries from lossy tool routing. |
| `room-12-general-purpose-investigator-domain-l` | `DERIVED_FROM` | `room-exo-codebase-root` | Extend Penny from project memory into a domain-agnostic investigator (code architecture, security, science/lab reports) without sacrificing formal rigor. |
| `room-12-general-purpose-investigator-domain-l` | `SUPPORTS` | `room-exo-codebase-root` | Prevents Lean from vacuously proving bugs in ingested code. |
| `room-leaf-anchor-requirement-contradiction-in` | `DERIVED_FROM` | `room-12-general-purpose-investigator-domain-l` | Mathematically lock the Investigator's verdict logic across all Domain Lenses with zero sorry. |
| `room-12-general-purpose-investigator-domain-l` | `SUPPORTS` | `room-exo-engine-invariants` | General-Purpose Investigator reuses Engine.compute_room_relatedness and CONTRADICTS edges from core engine invariants. |
| `room-12-general-purpose-investigator-domain-l` | `SUPPORTS` | `room-exo-lean-conformance` | General-Purpose Investigator compiles Domain Lenses and contradiction gates onto Penny's real Lean 4 verification pipeline. |
| `room-exo-graph-bolt-storage` | `DERIVED_FROM` | `room-exo-codebase-root` | Prevent plaintext leaks across swappable local and cloud storage backends using deterministic HMAC tokens and account-salt vault encryption. |
| `room-exo-swappable-llm` | `DERIVED_FROM` | `room-exo-graph-bolt-storage` | Decouple Penny from any single LLM vendor while protecting private names, emails, phones, and dollar amounts before prompts leave the PC. |
| `room-exo-graph-bolt-storage` | `SUPPORTS` | `room-exo-swappable-llm` | Pipes vault_ready into swappable LLM outbound privacy gate. |
| `room-exo-v37-provenance-ledger` | `DERIVED_FROM` | `room-exo-swappable-llm` | Stop hallucinated or negation-flipped AI summaries from silently inheriting high trust salience before matching raw source text or receiving human approval. |
| `room-exo-swappable-llm` | `SUPPORTS` | `room-exo-v37-provenance-ledger` | Pipes outbound_prompt_safe into V3.7 write-path provenance and polarity guard. |
| `room-exo-v37-search-mincut` | `DERIVED_FROM` | `room-exo-v37-provenance-ledger` | Keep large graphs fast and semantically coherent across engine, HTTP API, Console UI, and MCP agents without dumping raw transcripts or breaking topic boundaries. |
| `room-exo-v37-provenance-ledger` | `SUPPORTS` | `room-exo-v37-search-mincut` | Pipes write_grounded_ok into search salience boosting and min-cut relatedness ranking. |
| `room-exo-graph-bolt-storage` | `SUPPORTS` | `room-exo-codebase-root` | V3.7 core subsystem supporting Exocortex architecture. |
| `room-exo-swappable-llm` | `SUPPORTS` | `room-exo-codebase-root` | V3.7 core subsystem supporting Exocortex architecture. |
| `room-exo-v37-provenance-ledger` | `SUPPORTS` | `room-exo-codebase-root` | V3.7 core subsystem supporting Exocortex architecture. |
| `room-exo-v37-search-mincut` | `SUPPORTS` | `room-exo-codebase-root` | V3.7 core subsystem supporting Exocortex architecture. |

---

## 3. Room Summaries & Formal STE Specifications

### `room-exo-engine-invariants` — 1. Core Engine & Invariants (exocortex_engine.js)

- **State:** `VERIFIED_COLLAPSED` · **Human Approved:** `false`
- **Subject:** 5,668-line UMD engine (69 exports: 5 constants/objects + 64 functions) implementing Console State v4.0, INV_1-INV_4, Visibility Gradient, 3,600-token Zone budget, Clean Slate context clearing, Proj...

Core Engine Constants & Schemas (exocortex_engine.js L10-502):
• Constants: ROOM_SPLIT_TOKEN_THRESHOLD=1200, MAX_ZONE_TOKENS=3600, RECENT_TAIL_COUNT=8, MAX_STATE_TRACE_ENTRIES=40.
• 6 Room States: DORMANT, ACTIVE_ZONE, BELIEVED, CONTESTED, STALE, VERIFIED_COLLAPSED; 4 arch_tiers (auto, foundation, subsystem, detail).
• 5 Edge Types: SUPPORTS, CONTRADICTS, SUPERSEDES, BRIDGES_TO, DERIVED_FROM; 37 frozen ERROR_CODES.
• Project Isolation (L504-706) & Invariants (L708-734): active_project_id & projects namespaces scope rooms, edges, proposals, Zone gradient, provenance audits, urgency, and completeness.

Visibility Gradient, Zone Budget & Clean Slate (L784-1208):
• computeVisibilityGradient (L784-935) assigns FULL (1.0 / 0.95 / 0.85), DIM (0.45-0.70), RUNE (0.10), or FADED (0.0 for STALE).
• clear_context_window (L1182) + formatCleanSlateBrief (L1123) reset the active thinking window on room/project switches without deleting saved rooms.
• assembleZonePromptPayload (L937-1119) packs Priority 1-6 sections (respecting context_floor_seq), [COMPLETION PULL — TOP BLOCKERS], and [WHAT'S NEXT / MISSING DETAILS].

Gatekeeper, LWW, Urgency & Completeness (L3700-5563):
• detectPolarityContradiction (L3700), runBackgroundGatekeeper (L3759), and resolveProposal (L3963) manage clash & split proposals.
• mergeConsoleStateLWW (L4096) merges rooms/edges/proposals/messages across devices; ingestDocuments (L4306) populates non-empty reason, derived_from_id, and project_id.
• assessRoomFoundationAndBlastRadius (L4862), computeRoomUrgency (L4965), computeCompletionPull (L5190), and analyzeOperationalCompleteness (L5383) score 10 (Active Clash), 9 (Broken Reason/Proof or Critical Blast-Radius), 8 (Needs Approval), 7 (Unverified Rules), 6 (Local Clash demoted below foundation), 5 (Needs Split), 4 (Deduped Clash Partner), 3 (Open), 1 (Empty), 0 (Verified/Stale).
[2026-12-29 Sync] Added Dec 28-29 engine features: 6 core + 9 extended Emotion metrics, 5 Emotion Lenses, buildProjectDependencyGraphs cycle guard (skips child->parent SUPPORTS back-edges), Locked Lean Column (ERR_LOCKED_LEAN_COLUMN), Peircean abduction + SUPERSEDES audit columns, classifyEntailmentReasoningMode (ERR_NON_MONOTONIC_DEFERRED), classifyMemoryQueryMode (ERR_STALE_STATIC_AGGREGATION_GUARD), and Zone prompt Focus Filter block.

```text
INPUT active_zone_count : Nat
INPUT zero_blind_load : Bool
INPUT stale_suppressed : Bool
INPUT zone_tokens : Nat
INPUT has_valid_reason : Bool
OUTPUT engine_transition_ok : Bool DEFAULT false
FORBID engine_transition_ok WHEN has_valid_reason IS false
WHEN has_valid_reason IS true AND active_zone_count <= 1 AND zero_blind_load IS true AND stale_suppressed IS true AND zone_tokens <= 3600 THEN engine_transition_ok MUST BE true
NEVER has_valid_reason IS false AND engine_transition_ok IS true
REQUIRE active_zone_count <= 1 FOR engine_transition_ok IS true
REQUIRE zone_tokens <= 3600 FOR engine_transition_ok IS true
REQUIRE zero_blind_load IS true AND stale_suppressed IS true FOR engine_transition_ok IS true
```

### `room-exo-emotion-compass` — 10. 6-Metric Emotion Comparator, 9 Extended Metrics & 5 Emotion Lenses

- **State:** `VERIFIED_COLLAPSED` · **Human Approved:** `false`
- **Subject:** Deterministic Emotion Pillar scoring, 2D scatter quadrants, dependency cycle guard, 5 lenses, and Focus Compass UI.

Implemented 2026-12-29 across exocortex_engine.js, penny-mcp/server.js, server.js, console.html/js/css (mirrored to public/, 7/7 SHA-256 parity).
6 Core Metrics: semantic_fidelity_pct, formal_proof_health_pct, input_binding_pct, output_conformance_pct, constraint_grounding_pct, goal_gravity_pct -> (X, Y) scatter quadrants (TOP_RIGHT=COLLAPSE_READY, BOTTOM_RIGHT=PENNY, TOP_LEFT=HUMAN, BOTTOM_LEFT=ZONE) + belief_persistence_pct + entropy_pct.
9 Extended Metrics: blast_radius_pct, upstream_readiness_pct, upstream_freshness_pct, human_signoff_pct, convergence_pct, abductive_uncertainty_pct, churn_pct, split_pressure_pct, build_readiness_pct.
Cycle Guard: buildProjectDependencyGraphs skips child -> structural ancestor SUPPORTS/BRIDGES_TO back-edges created by add_reason_backed_rule so parents are never falsely marked silently_outdated and leaves never inherit 100% blast radius.
5 Deterministic Emotion Lenses: penny_ready, needs_human, silently_outdated, spinning_wheels, unproven_core.
Console Focus Compass UI: toggleable #console_diagnostics_panel, 2D scatter SVG with 70% crosshairs, aria-pressed filter/lens pills, and Modern Web Guidance sortable table (commandfor/--sort + click fallback, moveBefore/append, view transitions, single role=status announcer).
v7 Colab Benchmark (n=12, google/gemini-3.5-flash-lite): 4.9x fewer tokens (31,830 -> 6,505, -79.6%), penny_ready 3/3 (vs 2/3), silently_outdated 2/2 (fixed from 0/2 in v6), spinning_wheels 2/2, unproven_core 2/2; needs_human flagged mismatched ok/pass STE stub on root (Sem=0%, Lean=100%, Conv=0%, Blast=100%).

```text
ENUM FocusOwner : COLLAPSE_READY, PENNY, HUMAN, ZONE
INPUT align_high : Bool AS "Human and goal alignment meets threshold"
INPUT rigor_high : Bool AS "Formal proof and IO rigor meets threshold"
OUTPUT owner : FocusOwner DEFAULT ZONE
WHEN align_high = true AND rigor_high = true THEN owner MUST BE COLLAPSE_READY
WHEN align_high = true AND rigor_high = false THEN owner MUST BE PENNY
WHEN align_high = false AND rigor_high = true THEN owner MUST BE HUMAN
WHEN align_high = false AND rigor_high = false THEN owner MUST BE ZONE
```

### `room-exo-locked-lean-abduction-gates` — 11. Locked Lean Column, Peircean Abduction & Benchmark Routing Gates

- **State:** `VERIFIED_COLLAPSED` · **Human Approved:** `false`
- **Subject:** ERR_LOCKED_LEAN_COLUMN, non-monotonic abduction/SUPERSEDES audit trail, and deterministic entailment/STALE gates.

Locked Lean Column (ERR_LOCKED_LEAN_COLUMN): update_room_notes, mutate_room_spec_and_lean (when caller_role=chat_ai), update_ste_column, penny_update_node_columns, and HTTP /api/console/node-columns reject direct lean_code edits. Chat AI edits core_goal, node_goal, intention, belief, and ste_spec only; isolated deterministic STE-to-Lean compiler owns Lean.
Non-Monotonic Peircean Abduction & Audit Columns: rooms track abductive_hypotheses (ACTIVE/SUPERSEDED/CONFIRMED; SUPERSEDED sets weight=0 while preserving immutable history), modified_at (Timestamp), modified_by (Modified By), and audit_history (max 30 entries including SUPERSEDES overrides).
Deterministic Non-Monotonic Entailment Gate (ERR_NON_MONOTONIC_DEFERRED): classifyEntailmentReasoningMode routes default/defeasible cues (usually, typically, unless, exception, etc.) away from classical boolean Lean proofs. v7 LogicBench (n=50): 88.0% -> 96.0% (+8.0%, 4 gains, 0 regressions; default_reasoning_default 9/10 -> 10/10 with 0 entailment calls!).
Deterministic Static-Aggregation STALE Guard (ERR_STALE_STATIC_AGGREGATION_GUARD): classifyMemoryQueryMode restricts STALE overlays to knowledge_update queries only, preventing false-STALE flags on static multi-session counting. v7 LongMemEval (n=16, balanced 8 KU + 8 MS): 43.8% -> 68.8% (+25.0% on both types, 1,753,943 -> 1,002,354 tokens, -42.9%!).

```text
INPUT is_chat_ai : Bool AS "Caller is chat AI"
INPUT is_non_monotonic : Bool AS "Puzzle uses default or exception reasoning"
INPUT is_static_agg : Bool AS "Memory query is static counting without updates"
OUTPUT allow_direct_lean : Bool DEFAULT true
OUTPUT allow_classical_entailment : Bool DEFAULT true
OUTPUT allow_stale_overlay : Bool DEFAULT true
FORBID allow_direct_lean WHEN is_chat_ai = true
FORBID allow_classical_entailment WHEN is_non_monotonic = true
FORBID allow_stale_overlay WHEN is_static_agg = true
```

### `room-12-general-purpose-investigator-domain-l` — 12. General-Purpose Investigator & Domain Lens Engine

- **State:** `VERIFIED_COLLAPSED` · **Human Approved:** `true`
- **Subject:** Two-layer Reality-vs-Law architecture with reusable Domain Lenses, Anchor-first salience-cluster walks, Lean 4 contradiction gates, and Lab Report synthesis.

General-Purpose Investigator & Domain Lens Architecture

1. Two-Layer Separation (Solving "Trash In, Trash Out"):
- Room A — Observed Reality ("What IS"): Lossless ingestion of raw code, configs, papers, or lab measurements (bugs and anomalies preserved verbatim).
- Room B — Domain Law ("What MUST BE"): Reusable, researched STE/Lean 4 rules defining ALWAYS / NEVER invariants for a specific subject (Code Architecture, Cybersecurity, Chemistry, Medicine, Financial Compliance).
- Clash Detection: Bugs and scientific anomalies emerge automatically when Observed Reality violates Domain Law via formal CONTRADICTS edges — instead of Lean vacuously proving flawed code against itself.

2. Anchor -> Requirement -> Contradiction Periodic Table:
- Every Domain Lens rule has two halves:
  * Anchor (what IS present): e.g. "external trigger + write power", "database query in a loop", "chemical reaction".
  * Requirement (what MUST accompany it): e.g. "code-level auth check", "bounded iteration", "control group".
- Rule: Cluster Penny's salience/relatedness graph on the Anchor so rooms that *forgot* a safeguard are still discovered instead of missed by keyword search.

3. Salience-Cluster Walk:
- Probe Penny's V3.7 relatedness engine (Engine.compute_room_relatedness) using an Anchor probe room.
- Walk the highest-salience rooms in descending relatedness order, checking each room against the Requirement and any active CONTRADICTS edges.
- Produce a structured Lab Report with verdicts: contradictionAnomaly, missingElementGap, verifiedSupports, or notApplicable.

4. Cross-Domain Structural Discovery:
- Run cross-project relatedness probes (project_id: 'all') to surface BRIDGES_TO candidates between rooms in different domains sharing similar abstract contract shapes.

5. Microscope vs. Scientist Separation:
- Use specialized external tools (AST parsers, real YAML parsers, zizmor/Semgrep/CodeQL, statistical scripts) as the faithful input Microscope.
- Let Penny serve as the Scientist reading the microscope: Periodic-Table completeness checks, Lean 4 formal invariants, provenance graphs, and human-readable Lab Reports.

Verified Implementation (V3.7 Final):
- Engine.investigate_rooms() + evalInvestigatorLens() in exocortex_engine.js (read-only).
- Negation-aware requirement matching (INVESTIGATOR_NEGATION_PREFIX_RE, preserving zero-egress / zero-sorry).
- Short-word boundary matching (<= 4 chars use \bterm\b so tar != target and eval != evaluation).
- Exposed via CLI (scripts/penny_investigator.js), HTTP (GET/POST /api/console/investigate), and 50th MCP tool (penny_investigate).
- Verified 12/12 (100%) in benchmarks/logic_and_investigator_benchmark.json.

```text
INPUT anchor_hit : Bool
INPUT req_hit : Bool
INPUT contra_hit : Bool
OUTPUT flag_contradiction : Bool DEFAULT false
OUTPUT flag_gap : Bool DEFAULT false
WHEN anchor_hit IS true AND contra_hit IS true THEN flag_contradiction MUST BE true
WHEN anchor_hit IS true AND contra_hit IS false AND req_hit IS false THEN flag_gap MUST BE true
NEVER anchor_hit IS false AND flag_contradiction IS true
NEVER anchor_hit IS false AND flag_gap IS true
```

### `room-exo-graph-bolt-storage` — 12. Graph-Bolt Tokenizer & Swappable Storage (storage_adapter.js)

- **State:** `VERIFIED_COLLAPSED` · **Human Approved:** `true`
- **Subject:** Tokenizes private rooms, verbatim chat receipts, edges, proposals, and logs at rest across local JSON, SQLite, Firebase RTDB, or SQL HTTP with an AES-256-GCM encrypted vault.

```text
INPUT salt_present : Bool
INPUT leak_check_clean : Bool
INPUT is_public_shared : Bool
OUTPUT vault_ready : Bool DEFAULT false
FORBID vault_ready WHEN is_public_shared IS false AND salt_present IS false
FORBID vault_ready WHEN is_public_shared IS false AND leak_check_clean IS false
WHEN is_public_shared IS false AND salt_present IS true AND leak_check_clean IS true THEN vault_ready MUST BE true
WHEN is_public_shared IS true THEN vault_ready MUST BE true
NEVER is_public_shared IS false AND leak_check_clean IS false AND vault_ready IS true
```

### `room-exo-swappable-llm` — 13. Swappable LLM Provider & Outbound Scrub Gate (llm_provider.js)

- **State:** `VERIFIED_COLLAPSED` · **Human Approved:** `true`
- **Subject:** Routes inference across Gemini, OpenAI-compatible APIs, or offline local Ollama with optional Graph-Bolt outbound prompt scrubbing and local token unlock.

```text
INPUT vault_ready : Bool
INPUT provider_configured : Bool
INPUT scrub_enabled : Bool
INPUT is_local_ollama : Bool
OUTPUT outbound_prompt_safe : Bool DEFAULT false
FORBID outbound_prompt_safe WHEN vault_ready IS false OR provider_configured IS false
FORBID outbound_prompt_safe WHEN is_local_ollama IS false AND scrub_enabled IS false
WHEN vault_ready IS true AND provider_configured IS true AND is_local_ollama IS true THEN outbound_prompt_safe MUST BE true
WHEN vault_ready IS true AND provider_configured IS true AND is_local_ollama IS false AND scrub_enabled IS true THEN outbound_prompt_safe MUST BE true
NEVER is_local_ollama IS false AND scrub_enabled IS false AND outbound_prompt_safe IS true
```

### `room-exo-v37-provenance-ledger` — 14. V3.7 Write-Path Provenance, Polarity Guard & Probation Salience

- **State:** `VERIFIED_COLLAPSED` · **Human Approved:** `true`
- **Subject:** Records origin_pointer (node @ #seq + tool), verbatim user/AI receipts, room-filterable cleared chat history, deterministic polarity/negation checks, and 0.45 probation salience cap.

```text
INPUT outbound_prompt_safe : Bool
INPUT keyword_overlap_ok : Bool
INPUT polarity_mismatch : Bool
INPUT human_approved : Bool
OUTPUT write_grounded_ok : Bool DEFAULT false
FORBID write_grounded_ok WHEN outbound_prompt_safe IS false
FORBID write_grounded_ok WHEN polarity_mismatch IS true AND human_approved IS false
FORBID write_grounded_ok WHEN keyword_overlap_ok IS false AND human_approved IS false
WHEN outbound_prompt_safe IS true AND human_approved IS true THEN write_grounded_ok MUST BE true
WHEN outbound_prompt_safe IS true AND keyword_overlap_ok IS true AND polarity_mismatch IS false AND human_approved IS false THEN write_grounded_ok MUST BE true
NEVER polarity_mismatch IS true AND human_approved IS false AND write_grounded_ok IS true
```

### `room-exo-v37-search-mincut` — 15. Universal Node Search, Relatedness Math, Min-Cut Split & 50 MCP Tools

- **State:** `VERIFIED_COLLAPSED` · **Human Approved:** `true`
- **Subject:** WeakMap inverted search index verified to N=25,000 (834 tok, 100% Top-1/Top-5, 0% STALE), contract relatedness, min-cut split, 50 MCP tools (incl. penny_investigate), and PENNY_MCP_FIREBASE_SYNC=1 Direct-Firebase MCP.

Final V3.7 Updates:
- 50th MCP tool: penny_investigate (read-only General-Purpose Investigator & Domain Lens walk).
- WeakMap inverted token index + word-boundary & coverage weighting in search_rooms (100% Top-1 / Top-5 across N=25..25,000 rooms; 834 tok vs 7.12M raw tok, 199.7 ms warm / 1,908.2 ms cold).
- Direct-Firebase MCP sync enabled via PENNY_MCP_FIREBASE_SYNC=1 (no localhost:3000 server required).
- Live 4-model n=100 Gemini A/B benchmark confirmed -94.4% to -95.1% real billed prompt tokens and 14–26% faster Memory latency across 3.5-flash-lite, 3.6-flash, 3.8-flash, and 4-hydrogen.

```text
INPUT write_grounded_ok : Bool
INPUT is_stale_room : Bool
INPUT include_stale_requested : Bool
OUTPUT search_rank_boosted : Bool DEFAULT false
FORBID search_rank_boosted WHEN is_stale_room IS true AND include_stale_requested IS false
FORBID search_rank_boosted WHEN write_grounded_ok IS false
WHEN write_grounded_ok IS true AND is_stale_room IS false THEN search_rank_boosted MUST BE true
WHEN write_grounded_ok IS true AND is_stale_room IS true AND include_stale_requested IS true THEN search_rank_boosted MUST BE true
NEVER is_stale_room IS true AND include_stale_requested IS false AND search_rank_boosted IS true
```

### `room-exo-lean-conformance` — 2. Lean 4 Pipeline, STE Back-Translation & Build Pass

- **State:** `VERIFIED_COLLAPSED` · **Human Approved:** `false`
- **Subject:** Formal STE -> Lean 4.37.0 compiler, room-method-ste-rulebook, proof-failure feedback, STE back-translation, zero-egress JS conformance, and honest 100% accuracy certification.

Verification & Conformance Pipeline:
• precheckLeanContract (L1344): Rejects empty code, placeholder proofs (ERR_LEAN_SORRY_DETECTED), Prop := True stubs, unbalanced delimiters, and missing :=.
• Local & Remote Compilers: ServerMod.runRealLean4Verify (server.js L533) checks local lean binary (30s timeout) then falls back to Cloud Run lean-verifier/server.js (244 lines, port 8080, 64KB limit, 15s timeout).
• Section 10 STE Back-Translation: translateLeanToSteDeterministic (L1482) + evaluateBackTranslationConformance (L1578) block vacuous proofs (1=1, True conclusions, dropped if_inputs, zero domain overlap) with ERR_SPEC_WEAKENED.
• Output Conformance, Build & Code Design: verifyOutputConformance (L1864) runs scanSideEffectsAndDrift, scanSilentCatches (ERR_SILENT_CATCH_DETECTED), validateBoundarySchema, and runZeroEgressSandbox. set_room_output (L1966), mutate_room_spec_and_lean (L2013), project-scoped assembleProjectBuild (L2155), synthesizeRoomCodeDesign (L2480), and designProjectCode (L2646) compile rooms into ordered JS/TS/Python files.

```text
ENUM ImplStatus : UNVERIFIED, FAILED, BOUNDARY_VERIFIED, EXHAUSTIVELY_VERIFIED, VERIFIED_BY_CONSTRUCTION
INPUT tier0_ok : Bool
INPUT lean_exit_code : Nat
INPUT spec_hash_matches : Bool
INPUT zero_egress_ok : Bool
INPUT impl_status : ImplStatus
OUTPUT accuracy_100_certified : Bool DEFAULT false
FORBID accuracy_100_certified WHEN tier0_ok IS false OR zero_egress_ok IS false
WHEN tier0_ok IS true AND lean_exit_code = 0 AND spec_hash_matches IS true AND zero_egress_ok IS true AND (impl_status IS VERIFIED_BY_CONSTRUCTION OR impl_status IS EXHAUSTIVELY_VERIFIED) THEN accuracy_100_certified MUST BE true
NEVER zero_egress_ok IS false AND accuracy_100_certified IS true
REQUIRE lean_exit_code = 0 FOR accuracy_100_certified IS true
REQUIRE spec_hash_matches IS true FOR accuracy_100_certified IS true
INVARIANT no_fake_cert_on_failed_impl : impl_status IS FAILED IMPLIES accuracy_100_certified IS false
```

### `room-exo-server-auth` — 3. Node Backend Server, Auth & Static Serving (server.js)

- **State:** `VERIFIED_COLLAPSED` · **Human Approved:** `false`
- **Subject:** 2,478-line zero-dep Node HTTP server hosting both UIs, 3-tier auth, Gemini 404-cascade proxy, SSE /api/events, zero-egress /api/run-test sandbox, and PID-scoped atomic JSON writes.

Server Runtime & Static Serving (server.js, 2,478 lines):
• Zero-dependency Node server on port 3000 (dogfood target on :3001 via target_penny/server.js with PENNY_TARGET_MODE=1).
• serveStaticFile (L2426) reads directly from root __dirname, NOT public/ (public/ is strictly for Firebase Hosting).
• 3-Tier Auth (isAuthorizedRequest L808): (1) PENNY_AUTH_DISABLED=1 (QA), (2) loopback-only LocalToken from exocortex_local_token.txt via timingSafeEqual, (3) Firebase ID Token verified via accounts:lookup (5m cache).
• Key APIs: /api/console/{state,chat,controller,ingest,sync,notify,mutate-spec,build}, /api/lean/{status,verify,draft}, /api/conformance/check, /api/worker/{status,pair}, /api/firebase-config, /api/session, /api/nodes (X-Penny-Deprecated), /api/mobile-chat, /api/events (SSE), /api/run-test, /sandbox-exec, /scan-project.
• Gemini Proxy (callGeminiConsole L1094): 25s timeout, temperature 0.3, automatic HTTP-404 cascade across [requested, gemini-flash-latest, gemini-2.5-flash, gemini-2.0-flash].
[2026-12-29 Sync] Added GET /api/console/diagnostics (with ?lens=), POST /api/console/node-columns (Locked Lean enforced), POST /api/console/abduction, 5 new controller actions, and caller_role=chat_ai Locked Lean guards on /api/console/mutate-spec and /api/ste/compile-verify.

```text
INPUT request_authorized : Bool
INPUT targets_live_runtime : Bool
INPUT lean_binary_ready : Bool
OUTPUT allow_server_mutation : Bool DEFAULT false
OUTPUT lean_route_ready : Bool DEFAULT false
FORBID allow_server_mutation WHEN request_authorized IS false OR targets_live_runtime IS true
WHEN request_authorized IS true AND targets_live_runtime IS false THEN allow_server_mutation MUST BE true
WHEN lean_binary_ready IS true THEN lean_route_ready MUST BE true
NEVER request_authorized IS false AND allow_server_mutation IS true
NEVER targets_live_runtime IS true AND allow_server_mutation IS true
REQUIRE lean_binary_ready IS true FOR lean_route_ready IS true
```

### `room-exo-console-cli` — 4. Web Console UI & Terminal TUI/CLI (console.js, penny_cli.js)

- **State:** `VERIFIED_COLLAPSED` · **Human Approved:** `false`
- **Subject:** Dual client surfaces over exocortex_engine.js: browser /console (dual local/Firebase transport with per-user /users/$uid isolation, Clean Slate UI, 16 slash commands + 10 aliases) and ANSI TUI penn...

Web /console (console.html 184 lines + console.js 2,558 lines):
• Dual Transport: Local server.js + SSE /api/events when self-hosted; falls back to direct browser Gemini + Firebase RTDB (/exocortex_v36 for owner, /users/$uid for friends via getRtdbNamespace()) when on Firebase Hosting.
• Clean Slate & Viewport Attention: Header/drawer Clean Slate buttons invoke clear_context; IntersectionObserver tracks visible non-tail messages (seq < total - 7) when scrolled up.
• 16 Slash Commands (/tree, /room, /yaml, /lean-code, /next, /clear, /fresh, /urgent, /missing, /questions, /focus, /build, /lean, /trace, /export, /help) + 10 aliases + DecompressionStream .docx ingestion.

Terminal TUI/CLI (penny_cli.js 1,020 lines + root & project penny.cmd):
• Alternate-screen raw ANSI TUI with SGR mouse wheel scroll tracking, --upload, one-shot --ask, --offline, and --plain REPL.
• 23 Slash Commands (/quit, /help, /tree, /room, /rooms, /enter, /peek, /focus, /zone, /project, /urgent, /next, /missing, /upload, /split, /collapse, /look, /pin, /unpin, /questions, /approve, /decline, /resolve-clash) + 8 aliases, PID-scoped atomic writes, and real Lean 4 /collapse.
[2026-12-29 Sync] Added Focus Compass panel (#console_diagnostics_panel) with 2D scatter SVG, 5 one-click Emotion Lens pills with live counts, aria-pressed filter toggles, and Modern Web Guidance sortable 15-column table (commandfor/--sort + click fallback, moveBefore/append, view transitions, single role=status announcer); mirrored 7/7 SHA-256 to public/.

```text
ENUM NavAction : SCROLL_VIEWPORT, ENTER_ROOM, PIN_MESSAGE
INPUT nav_action : NavAction
INPUT structural_change : Bool
OUTPUT mutate_pinned_seqs : Bool DEFAULT false
OUTPUT recalculate_urgency_shift : Bool DEFAULT false
WHEN nav_action IS PIN_MESSAGE THEN mutate_pinned_seqs MUST BE true
FORBID mutate_pinned_seqs WHEN nav_action IS SCROLL_VIEWPORT
WHEN structural_change IS true THEN recalculate_urgency_shift MUST BE true
FORBID recalculate_urgency_shift WHEN nav_action IS ENTER_ROOM AND structural_change IS false
NEVER nav_action IS SCROLL_VIEWPORT AND mutate_pinned_seqs IS true
NEVER nav_action IS ENTER_ROOM AND structural_change IS false AND recalculate_urgency_shift IS true
```

### `room-exo-cloud-worker-mcp` — 5. Cloud Mailbox Worker & Agent MCP Bridge (pc_worker.js, penny-mcp)

- **State:** `VERIFIED_COLLAPSED` · **Human Approved:** `false`
- **Subject:** pc_worker.js bridges Firebase RTDB cloud jobs & 15s console LWW sync to local PC; penny-mcp/server.js exposes 30 stdio JSON-RPC tools with live /api/console/notify SSE/RTDB push.

pc_worker.js (833 lines, .pc_worker_auth.json):
• Embedded inside server.js (auto-started when paired) or runnable standalone via node pc_worker.js.
��� RTDB SSE stream on /exocortex_v36/jobs.json + 5s sweep, 20s heartbeat (/worker_status.json, 60s TTL), and 15s LWW /console.json sync.
• Executes 8 cloud job kinds: verify_lean, verify_and_collapse, sync_console, mutate_room_spec, draft_lean_proof, build_project (project_id-scoped), check_conformance, run_suite.

penny-mcp/server.js (1,281 lines, 30 stdio JSON-RPC tools, wired in .agents/plugins/penny-qa/mcp_config.json):
• Core QA & Rooms (18): penny_health, penny_get_state, penny_get_trace, penny_verify_lean, penny_run_suite, penny_test_turn, penny_enter_room, penny_clear_context, penny_peek_subrooms, penny_pull_via_web, penny_create_room, penny_add_rule, penny_split_room, penny_audit_reasons, penny_resolve_proposal, penny_verify_and_collapse, penny_inspect_lean, penny_mutate_spec_and_lean.
• Projects, Graph & Governance (9): penny_list_projects, penny_create_project, penny_switch_project, penny_add_edge, penny_update_room, penny_mark_stale, penny_get_urgency, penny_check_completeness, penny_resolve_contradiction.
• Code Design & Build (3): penny_design_code, penny_set_room_output, penny_build_project. Sets isError: true on failure (L1258) and pushes /api/console/notify SSE + RTDB updates (L53-83).
[2026-12-29 Sync] MCP server expanded to 41 tools (added penny_get_diagnostics with lens & 7 extended sorts, penny_update_node_columns with Locked Lean enforcement, penny_record_abduction), plus tightened penny_check_entailment (non-monotonic gate) and penny_mark_stale (static-aggregation guard).

[V3.7 Final Update] penny-mcp/server.js exposes 50 MCP tools (including penny_investigate) and supports Direct-Firebase sync (PENNY_MCP_FIREBASE_SYNC=1) via PcWorker.syncConsoleWithCloud() so MCP works with localhost:3000 stopped.

```text
INPUT embedded_worker_running : Bool
INPUT worker_auth_present : Bool
OUTPUT allow_standalone_worker : Bool DEFAULT false
FORBID allow_standalone_worker WHEN embedded_worker_running IS true
WHEN embedded_worker_running IS false AND worker_auth_present IS true THEN allow_standalone_worker MUST BE true
NEVER embedded_worker_running IS true AND allow_standalone_worker IS true
REQUIRE worker_auth_present IS true FOR allow_standalone_worker IS true
```

### `room-exo-visual-app` — 6. Visual Exocortex App (index.html, app.js -> Console Bridge)

- **State:** `VERIFIED_COLLAPSED` · **Human Approved:** `false`
- **Subject:** 3-Window Visual App (index.html 428 lines + app.js 19,712 lines) bridged onto exocortex_engine.js, /api/console/*, real /api/lean/verify + STE back-translation, and per-user /users/$uid RTDB isolat...

V3.7 3-Window Visual App Bridged onto Console Brain (index.html 428 lines + app.js 19,712 lines):
• Layout: #win_folders (Console project switcher + Goal-Room tree + Emotion & What's Next completeness rollup), #win_body (Body / Web Map via computeSpaceChartCoords2D L8514), #win_ai_chat (docked Zone chat).
• Console Brain Bridge: index.html (L425-426) loads exocortex_engine.js before app.js; projectConsoleStateToVisualNodes (L109) projects Console rooms, edges, messages, urgency, and proposals into the 3-window UI while /api/console/* powers load/sync, project switch/create, proposals, SSE, and Zone chat.
• Real Proofs & STE: runStrictLeanCheck (L7880) delegates to ExocortexEngine.precheckLeanContract and returns PRECHECK_ONLY without a real lean4 receipt; verifyLeanNodeCode (L15949) calls /api/lean/verify and computes STE back-translation.
• Friend Cloud Safety & Legacy Backup: DEFAULT_GEMINI_KEY is empty; RTDB sync routes through getRtdbNamespace() (L67: /exocortex_v36 for owner, /users/$uid for friends); legacy 16.16 MB exocortex_nodes.json (779 nodes; anchor-flgnkf3 = 2.65 MB) remains read-only.

```text
INPUT focus_snapshotted : Bool
INPUT focus_restored : Bool
INPUT user_clicked_new_room : Bool
OUTPUT ingest_focus_safe : Bool DEFAULT false
FORBID ingest_focus_safe WHEN focus_snapshotted IS false OR focus_restored IS false
WHEN focus_snapshotted IS true AND focus_restored IS true THEN ingest_focus_safe MUST BE true
NEVER focus_snapshotted IS false AND ingest_focus_safe IS true
REQUIRE focus_restored IS true FOR ingest_focus_safe IS true
INVARIANT click_does_not_bypass_snapshot : user_clicked_new_room IS true AND focus_snapshotted IS false IMPLIES ingest_focus_safe IS false
```

### `room-exo-qa-deploy` — 7. QA Harness, Seed Scripts & Deployment (tests/, scripts/, Firebase)

- **State:** `VERIFIED_COLLAPSED` · **Human Approved:** `false`
- **Subject:** 13-suite automated QA harness (tests/run_all.js, 1,895 lines, 48 checks), Vault showcase, idempotent seed scripts, and Firebase Hosting + per-user RTDB rules.

QA Test Harness, Security Rules & Deployment:
• tests/run_all.js (13 suites, 48 checks, 1,895 lines): Runs in isolated temp dirs + random localhost ports with PENNY_AUTH_DISABLED=1 covering engine invariants (incl. Clean Slate), 7/7 public/ SHA-256 parity, Lean 4.37.0, HTTP/sandbox probes, 30 MCP tools, pc_worker, triangle conformance, urgency/foundation priority, project-scoped build + deterministic designProjectCode, 120-step fuzzing (0x51A7BEEF), 6-permutation 3-actor DST, YAML vision, project isolation, and P1-P3 hardening.
• tests/scenario_edge_cases.js (570 lines): 10-scenario Vault Game walkthrough documenting that offline polarity matching misses implicit semantic clashes without AI/Lean.
• Seeders & Security Rules: scripts/seed_verification_showcase.js, seed_autopitcher_tracker.js, and seed_exocortex_codebase_notes.js seed exocortex_console.json; database.rules.json locks /exocortex_v36 to owner UID and isolates friends under /users/$uid.
• Deploy & Launchers: deploy_firebase.bat mirrors 7 files to public/ and deploys hosting + RTDB rules (your-firebase-project.web.app); workspace-root ../Start_Penny.bat launches :3000 + :3001 dogfood server.
[2026-12-29 Sync] QA suite at 75/75 PASS (0 failed; 1 WARN_PYTHON_MISSING stub on PC) including dec28_diagnostics_locked_lean_and_gating (4/4) and SUPPORTS back-edge cycle guard test. v7 Colab A/B (google/gemini-3.5-flash-lite, 41 live MCP tools): LogicBench n=50 88.0%->96.0% (+8.0%, 0 regressions), LongMemEval n=16 (8 KU+8 MS) 43.8%->68.8% (+25.0%, -42.9% tokens), Emotion Focus n=12 -79.6% tokens (4.9x fewer, 4/5 lenses 100%, needs_human caught ok/pass STE stub drift).

```text
INPUT qa_failed_count : Nat
INPUT orphan_count : Nat
INPUT public_synced : Bool
OUTPUT release_ready : Bool DEFAULT false
FORBID release_ready WHEN public_synced IS false
WHEN public_synced IS true AND qa_failed_count = 0 AND orphan_count = 0 THEN release_ready MUST BE true
REQUIRE qa_failed_count = 0 FOR release_ready IS true
REQUIRE orphan_count = 0 FOR release_ready IS true
NEVER public_synced IS false AND release_ready IS true
```

### `room-exo-clash-dual-store` — 8. [RESOLVED] Friendly Visual App Bridged onto Real Brain

- **State:** `VERIFIED_COLLAPSED` · **Human Approved:** `false`
- **Subject:** Resolved (2026-12-15): Visual App (index.html + app.js) bridged onto exocortex_engine.js, /api/console/*, real /api/lean/verify + STE back-translation, and per-user /users/$uid RTDB isolation.

Resolved Clash #1 — Visual App Connected to Real Console Brain:
• Bridged: index.html loads exocortex_engine.js before app.js; loadNodes, syncState, switchProject, createNewProject, approve/decline proposals, SSE console_update, and Zone chat route through /api/console/* & ExocortexEngine.
• Honest Lean 4: Client-only regex checks return PRECHECK_ONLY; verifyLeanNodeCode calls /api/lean/verify and computes STE back-translation.
• Friend Isolation & Dual-Write Retirement: RTDB sync uses getRtdbNamespace() (/exocortex_v36 for owner, /users/$uid for friends); /api/nodes writes are deprecated; follow-up UI bridge fixes are tracked in Room 6.

```text
INPUT real_lean_receipt : Bool
INPUT regex_only_check : Bool
INPUT per_user_rtdb_isolated : Bool
OUTPUT show_verified_badge : Bool DEFAULT false
OUTPUT allow_friend_cloud_sync : Bool DEFAULT false
FORBID show_verified_badge WHEN regex_only_check IS true OR real_lean_receipt IS false
WHEN real_lean_receipt IS true AND regex_only_check IS false THEN show_verified_badge MUST BE true
WHEN per_user_rtdb_isolated IS true THEN allow_friend_cloud_sync MUST BE true
NEVER regex_only_check IS true AND show_verified_badge IS true
REQUIRE real_lean_receipt IS true FOR show_verified_badge IS true
REQUIRE per_user_rtdb_isolated IS true FOR allow_friend_cloud_sync IS true
```

### `room-exo-clash-sync-security` — 9. [RESOLVED] Sync Races, Per-User RTDB & Zero-Egress Sandbox

- **State:** `VERIFIED_COLLAPSED` · **Human Approved:** `false`
- **Subject:** Resolved (2026-12-15): POST /api/run-test sandboxed via runZeroEgressSandbox, PID/timestamp atomic writes added, hardcoded keys scrubbed, per-user /users/$uid RTDB isolation added, and clash edge r...

Resolved Clash #2 — Security & Sync Hardening Shipped (2026-12-15):
• Sandbox: POST /api/run-test runs through runZeroEgressSandbox (blocks require/fetch/egress with EGRESS_BLOCKED).
• Atomic Writes: server.js writeJsonAtomic() and penny_cli.js writeLocalConsoleState() use PID/timestamp/random temp filenames.
• Keys Scrubbed: DEFAULT_GEMINI_KEY set to empty string in server.js, penny_cli.js, console.js, and app.js.
• Friend Isolation: database.rules.json keeps /exocortex_v36 owner-only and isolates friends under /users/$uid via getRtdbNamespace().

```text
INPUT sandbox_zero_egress : Bool
INPUT atomic_pid_write : Bool
INPUT hardcoded_key_present : Bool
OUTPUT security_hardening_ok : Bool DEFAULT false
FORBID security_hardening_ok WHEN hardcoded_key_present IS true
WHEN sandbox_zero_egress IS true AND atomic_pid_write IS true AND hardcoded_key_present IS false THEN security_hardening_ok MUST BE true
NEVER hardcoded_key_present IS true AND security_hardening_ok IS true
REQUIRE sandbox_zero_egress IS true AND atomic_pid_write IS true FOR security_hardening_ok IS true
```

### `room-exo-codebase-root` — Exocortex Codebase — Live Architecture & Reality Map

- **State:** `VERIFIED_COLLAPSED` · **Human Approved:** `false`
- **Subject:** Ground-truth map of Penny / Exocortex: unified Visual App (/) and /console over V4.0 Fractal Engine, Lean 4.37.0 verifier, deterministic Code Design Synthesis, 30 MCP tools, Clean Slate thinking-wi...

Exocortex Codebase Reality Map (Four Pillars Self-Model):
• Zone (Foreground): /console web UI (console.html + console.js with Clean Slate controls), Terminal TUI (penny_cli.js), and Visual App right chat (#win_ai_chat) capped by MAX_ZONE_TOKENS = 3600.
• Rooms (Background): Unified exocortex_console.json (V4.0 Fractal Rooms with strict project_id KB isolation across proj-exocortex-codebase, proj-example, proj-showcase, proj-legacy-v36). Legacy 16.16 MB exocortex_nodes.json is retained only as a read-only backup.
• Web (Bridges): server.js HTTP/SSE (:3000, dogfood :3001), pc_worker.js Firebase RTDB Cloud Mailbox (/exocortex_v36/* + per-user /users/$uid isolation), and penny-mcp/server.js (30 stdio JSON-RPC tools + live /api/console/notify push).
• Emotion (Salience/Urgency): Foundation-First Completion Pull (computeRoomUrgency 0–10 with blast-radius discernment & clash deduplication) + What's Next / Missing Details operational completeness detector (analyzeOperationalCompleteness).
• Code Synthesis & Build: synthesizeRoomCodeDesign, designProjectCode, and project-scoped assembleProjectBuild compile verified rooms into JS/TS/Python artifacts.

Workspace Directory Map:
• Exocortex Project/ — Core engine, Node server, Visual App + Console UIs, CLI, MCP, Lean verifier, 13-suite (48-check) QA harness, and seed scripts.
• other projects/ — Portable Node.js + TypeScript + SQLite WAL freight dispatch app (10/10 automated tests).
• K9-HQ/ — Separate backend workspace tracked in Master Brain W12.
• target_penny/ — Dogfood wrapper running server.js on :3001 (PENNY_TARGET_MODE=1, PENNY_DATA_DIR=target_penny).
• .agents/plugins/penny-qa/ — Agent plugin wiring penny-qa-mcp and penny-testing skill.
• Workspace Root — Start_Penny.bat, penny.cmd, legacy other projects index.ts, Code.backup.gs, implementation_plan.md, .clinerules, .claspignore, and sandbox_compare_a/b.

Explore with: /tree, /yaml, /lean-code, /urgent, /next, /missing, /project, /resolve-clash, /trace
[#61 User] V3.6/ s/last_sync: 2026-12-30 20:04 EST/last_sync: 2026-12-30 20:50 EST/ s/Live on :3000 and https:\/\/your-firebase-project.web.app. Public sanitized export. inside its isolated project workspace or test friend login on the live site./Phase 1 & 2 shipped locally (p2p_testnet.js, p2p_worker.js, pure-JS Graph-Bolt tokenizer + optional Presidio sidecar, BYO-AI zero-compute Shared Verified Graph, 46 MCP tools, QA 80\/80 PASS w\/ Lean 4.37.0). Next: extract standalone public Exocortex repo + README and prepare r\/LocalLLaMA launch post./
[#62 User] V3.6/ s/last_sync: 2026-12-30 20:04 EST/last_sync: 2026-12-30 20:50 EST/ s/Live on :3000 and https:\/\/your-firebase-project.web.app. Public sanitized export. inside its isolated project workspace or test friend login on the live site./Phase 1 & 2 shipped locally (p2p_testnet.js, p2p_worker.js, pure-JS Graph-Bolt tokenizer + optional Presidio sidecar, BYO-AI zero-compute Shared Verified Graph, 46 MCP tools, QA 80\/80 PASS w\/ Lean 4.37.0). Next: extract standalone public Exocortex repo + README and prepare r\/LocalLLaMA launch post./
[#63 Penny] [Offline Gatekeeper · Exocortex Codebase — Live Architecture & Reality Map] Saved. (3584 Zone tok / 60 faded).

[V3.7 Final Self-Audit] 50 MCP tools (incl. penny_investigate), Direct-Firebase MCP (PENNY_MCP_FIREBASE_SYNC=1, localhost optional), WeakMap search index verified to N=25,000 (834 tok, 100% Top-1/Top-5, 0% STALE), ERR_INVALID_PROTOCOL allowlist guard in penny_io.js, mobile Focus Diagnostics stacked cards (@container + @media max-width: 640px), live 4-model n=100 Gemini A/B (-94.4% to -95.1% billed tokens), and Module 12 Investigator Lean 4.37.0 verified (0 unverified active rooms).

```text
INPUT public_parity_ok : Bool
INPUT secrets_clean : Bool
INPUT body_loaded : Bool
INPUT unbound_ifs_count : Nat
OUTPUT deploy_allowed : Bool DEFAULT false
OUTPUT handshake_valid : Bool DEFAULT false
FORBID deploy_allowed WHEN public_parity_ok IS false OR secrets_clean IS false
WHEN public_parity_ok IS true AND secrets_clean IS true THEN deploy_allowed MUST BE true
FORBID handshake_valid WHEN body_loaded IS true
WHEN body_loaded IS false AND unbound_ifs_count = 0 THEN handshake_valid MUST BE true
NEVER secrets_clean IS false AND deploy_allowed IS true
REQUIRE public_parity_ok IS true FOR deploy_allowed IS true
NEVER body_loaded IS true AND handshake_valid IS true
REQUIRE unbound_ifs_count = 0 FOR handshake_valid IS true
```

### `room-exo-leaf-emotion-diagnostics` — Leaf: 6+9 Emotion Diagnostics, Cycle Guard & 5 Lenses

- **State:** `VERIFIED_COLLAPSED` · **Human Approved:** `false`
- **Subject:** exocortex_engine.js diagnostic scoring (lexicalSteFidelityPct, lexicalGoalContainmentPct, computeRoomDiagnostics), SUPPORTS/BRIDGES_TO cycle-free graph builder, and 5 Emotion Lenses.

Implementation (Exocortex Project/exocortex_engine.js, mirrored to public/):
• lexicalSteFidelityPct (L9608) strips STE_BACK_TRANSLATION_BOILERPLATE before F1 overlap.
• lexicalGoalContainmentPct (L9622) combines precision (0.65) and F1 (0.35) so focused leaves stay aligned with multi-pillar core_goal.
• computeRoomDiagnostics (L9699) computes 6 core metrics, 9 extended metrics, quadrant owner, belief_persistence_pct, and entropy_pct.
• buildProjectDependencyGraphs (L10069) skips SUPPORTS/BRIDGES_TO back-edges pointing to structural parents/ancestors to stay cycle-free.
• filterAndArrangeFocus (L10171) powers the 5 Emotion Lenses: penny_ready, needs_human, silently_outdated, spinning_wheels, unproven_core.

```text
INPUT cycle_backedge_skipped : Bool AS "Ancestor back-edge skipped"
INPUT upstream_ready : Bool AS "Upstream dependencies ready"
INPUT freshness_ok : Bool AS "Upstream freshness current"
INPUT human_signed : Bool AS "Human signoff present"
OUTPUT cycle_free : Bool DEFAULT false AS "Dependency graph cycle free"
OUTPUT lens_assignment_valid : Bool DEFAULT false AS "Emotion lens assignment valid"
FORBID cycle_free WHEN cycle_backedge_skipped IS false
WHEN cycle_backedge_skipped IS true THEN cycle_free MUST BE true
FORBID lens_assignment_valid WHEN cycle_backedge_skipped IS false
WHEN cycle_backedge_skipped IS true AND upstream_ready IS true AND freshness_ok IS true AND human_signed IS true THEN lens_assignment_valid MUST BE true
NEVER cycle_backedge_skipped IS false AND cycle_free IS true
REQUIRE upstream_ready IS true FOR lens_assignment_valid IS true
```

### `room-leaf-anchor-requirement-contradiction-in` — Leaf: Anchor-Requirement-Contradiction Investigator Gate

- **State:** `VERIFIED_COLLAPSED` · **Human Approved:** `true`
- **Subject:** Deterministic 4-state Investigator gate (contradictionAnomaly, missingElementGap, verifiedSupports, notApplicable) with negation guard and <=4-char word-boundary matching.

Implements evalInvestigatorLens() in exocortex_engine.js:
- anchor_hit = false -> notApplicable (never fires false gap or contradiction).
- anchor_hit = true & contra_hit = true -> contradictionAnomaly.
- anchor_hit = true & contra_hit = false & req_hit = false -> missingElementGap.
- anchor_hit = true & contra_hit = false & req_hit = true -> verifiedSupports.
- Uses negation-prefix rejection on requirement terms and strict word boundaries on terms <= 4 chars.

```text
INPUT anchor_hit : Bool
INPUT req_hit : Bool
INPUT contra_hit : Bool
OUTPUT flag_contradiction : Bool DEFAULT false
OUTPUT flag_gap : Bool DEFAULT false
WHEN anchor_hit IS true AND contra_hit IS true THEN flag_contradiction MUST BE true
WHEN anchor_hit IS true AND contra_hit IS false AND req_hit IS false THEN flag_gap MUST BE true
NEVER anchor_hit IS false AND flag_contradiction IS true
NEVER anchor_hit IS false AND flag_gap IS true
```

### `room-exo-leaf-io-atomic-state` — Leaf: Atomic JSON & Console State I/O

- **State:** `VERIFIED_COLLAPSED` · **Human Approved:** `false`
- **Subject:** Consolidates writeJsonAtomic, readConsoleStateSafe, writeConsoleStateSafe, readLocalConsoleState, writeLocalConsoleState.

Consolidates writeJsonAtomic, readConsoleStateSafe, writeConsoleStateSafe, readLocalConsoleState, writeLocalConsoleState.

```text
INPUT temp_write_ok : Bool
INPUT rename_ok : Bool
OUTPUT commit_state : Bool DEFAULT false
OUTPUT cleanup_temp : Bool DEFAULT false
FORBID commit_state WHEN temp_write_ok IS false
FORBID commit_state WHEN rename_ok IS false
WHEN temp_write_ok IS true AND rename_ok IS true THEN commit_state MUST BE true
WHEN temp_write_ok IS false OR rename_ok IS false THEN cleanup_temp MUST BE true
INVARIANT atomic_commit_safe : commit_state IS true IMPLIES temp_write_ok IS true
```

### `room-exo-leaf-benchmark-routing-gates` — Leaf: Benchmark Routing Gates (Entailment & Static-Agg STALE)

- **State:** `VERIFIED_COLLAPSED` · **Human Approved:** `false`
- **Subject:** classifyEntailmentReasoningMode (ERR_NON_MONOTONIC_DEFERRED) and classifyMemoryQueryMode (ERR_STALE_STATIC_AGGREGATION_GUARD) across exocortex_engine.js and 41-tool penny-mcp/server.js.

Implementation:
• exocortex_engine.js: classifyEntailmentReasoningMode (L9224) and classifyMemoryQueryMode (L9286).
• penny-mcp/server.js: toolPennyCheckEntailment (L442) defers non-monotonic default/exception puzzles with ERR_NON_MONOTONIC_DEFERRED; toolPennyMarkStale (L1253) blocks false STALE overlays on static counting queries with ERR_STALE_STATIC_AGGREGATION_GUARD.
• Evidence: Exocortex Project/benchmarks/penny_colab_benchmarks.ipynb v7 results (LogicBench 96.0%, LongMemEval 68.8%, 0 regressions).

```text
INPUT is_non_monotonic_default : Bool AS "Non monotonic default reasoning"
INPUT is_static_counting_query : Bool AS "Static counting query"
INPUT update_signal_present : Bool AS "Update signal present"
OUTPUT run_classical_entailment : Bool DEFAULT false AS "Run classical entailment"
OUTPUT apply_stale_suppression : Bool DEFAULT false AS "Apply stale suppression"
FORBID run_classical_entailment WHEN is_non_monotonic_default IS true
WHEN is_non_monotonic_default IS false THEN run_classical_entailment MUST BE true
FORBID apply_stale_suppression WHEN is_static_counting_query IS true AND update_signal_present IS false
WHEN update_signal_present IS true THEN apply_stale_suppression MUST BE true
NEVER is_non_monotonic_default IS true AND run_classical_entailment IS true
NEVER is_static_counting_query IS true AND update_signal_present IS false AND apply_stale_suppression IS true
```

### `room-exo-leaf-focus-compass-ui` — Leaf: Focus Compass UI & Diagnostics API Parity

- **State:** `VERIFIED_COLLAPSED` · **Human Approved:** `false`
- **Subject:** server.js GET /api/console/diagnostics endpoint plus console.html/console.js/console.css Focus Compass 2D scatter SVG, 5 lens pills, and sortable 15-column table (mirrored to public/).

Implementation:
• server.js (L1689): GET /api/console/diagnostics serves filtered 6+9 diagnostics and lens_counts.
• console.js (L2548): renderDiagnosticsPanel renders #console_diagnostics_panel 2D scatter SVG, 5 Emotion Lens pills, owner/entropy filters, and Modern Web Guidance sortable 15-column table.
• console.html / console.css / console.js mirrored byte-for-byte to public/ (7/7 SHA-256 parity checked by tests/run_all.js).

[V3.7 Final Update] Mobile Focus Diagnostics redesigned with plain-English filter guide, single-row swipeable pills, progressive disclosure for Search/Sort & 2D Map, and stacked mobile cards backed by both @container diagtable (inline-size < 640px) and @media (max-width: 640px) with align-self: stretch clipping fix deployed to Firebase Hosting.

```text
INPUT public_mirror_synced : Bool AS "Public mirror synced"
INPUT diagnostics_payload_valid : Bool AS "Diagnostics payload valid"
INPUT lens_filter_known : Bool AS "Lens filter known"
OUTPUT render_focus_compass : Bool DEFAULT false AS "Render focus compass"
FORBID render_focus_compass WHEN public_mirror_synced IS false OR diagnostics_payload_valid IS false OR lens_filter_known IS false
WHEN public_mirror_synced IS true AND diagnostics_payload_valid IS true AND lens_filter_known IS true THEN render_focus_compass MUST BE true
NEVER diagnostics_payload_valid IS false AND render_focus_compass IS true
REQUIRE public_mirror_synced IS true FOR render_focus_compass IS true
```

### `room-exo-leaf-lean-discovery-server` — Leaf: Lean 4 Async Binary Discovery

- **State:** `VERIFIED_COLLAPSED` · **Human Approved:** `false`
- **Subject:** Single source of truth for discovering local Lean 4 toolchain async.

```text
INPUT has_direct_toolchain : Bool AS "Direct installed Lean 4 toolchain exists"
INPUT has_elan_shim : Bool AS "Fallback elan shim exists"
OUTPUT runner_found : Bool DEFAULT false AS "Lean 4 binary located"
WHEN has_direct_toolchain IS true OR has_elan_shim IS true THEN runner_found MUST BE true
NEVER has_direct_toolchain IS false AND has_elan_shim IS false AND runner_found IS true
```

### `room-exo-leaf-locked-lean-abduction` — Leaf: Locked Lean Column, Abduction & SUPERSEDES Audit

- **State:** `VERIFIED_COLLAPSED` · **Human Approved:** `false`
- **Subject:** ERR_LOCKED_LEAN_COLUMN write guard, core_goal/node_goal/intention/ste column APIs, non-destructive Peircean abduction supersession, and appendRoomAudit columns.

Implementation:
• exocortex_engine.js: update_core_goal (L9319), update_node_goal (L9355), update_intention_column (L9383), update_ste_column (L9427), record_abductive_hypothesis (L9488), supersede_hypothesis (L9530), appendRoomAudit (L458).
• server.js: POST /api/console/node-columns (L2291) and POST /api/console/abduction (L2363) enforce caller_role === "chat_ai" Locked Lean guards.
• penny-mcp/server.js: toolPennyUpdateNodeColumns (L1288) and toolPennyRecordAbduction (L1353) reject direct lean_code or lean_verification writes with ERR_LOCKED_LEAN_COLUMN.

```text
INPUT caller_is_chat_ai : Bool AS "Caller is chat AI"
INPUT target_is_lean_column : Bool AS "Target is lean column"
INPUT hypothesis_superseded : Bool AS "Hypothesis superseded"
INPUT audit_recorded : Bool AS "Audit column recorded"
OUTPUT allow_column_write : Bool DEFAULT false AS "Allow column write"
OUTPUT preserve_abduction_history : Bool DEFAULT false AS "Preserve abduction history"
FORBID allow_column_write WHEN caller_is_chat_ai IS true AND target_is_lean_column IS true
WHEN caller_is_chat_ai IS false OR target_is_lean_column IS false THEN allow_column_write MUST BE true
FORBID preserve_abduction_history WHEN audit_recorded IS false
WHEN hypothesis_superseded IS true AND audit_recorded IS true THEN preserve_abduction_history MUST BE true
NEVER caller_is_chat_ai IS true AND target_is_lean_column IS true AND allow_column_write IS true
REQUIRE audit_recorded IS true FOR preserve_abduction_history IS true
```

### `room-exo-leaf-lean-cache` — Leaf: SHA-256 Lean Proof Cache (LRU)

- **State:** `VERIFIED_COLLAPSED` · **Human Approved:** `false`
- **Subject:** Avoid recompiling identical Lean 4 proofs (returns in ~0ms on cache hit).

Implemented in lean_runner.js (getLeanCacheKey, getCachedLeanResult, setCachedLeanResult).
Verification & Integrity Guarantees:
- LRU cache keyed deterministically on SHA-256 hash of the exact Lean 4 source code.
- Only caches proofs that actually passed precheckLeanContract() and compiled with exit_code: 0 and zero sorry/admit.
- Returns in ~0ms on cache hit while honoring bypass_cache: true whenever a fresh Lean 4.37.0 kernel compile is requested.

```text
INPUT cache_hit : Bool AS "Identical proof already compiled and passed"
INPUT bypass_cache : Bool AS "Caller forced a fresh compile"
OUTPUT reuse_cached_result : Bool DEFAULT false AS "Skip Lean process and reuse cached pass"
FORBID reuse_cached_result WHEN bypass_cache IS true OR cache_hit IS false
WHEN cache_hit IS true AND bypass_cache IS false THEN reuse_cached_result MUST BE true
NEVER bypass_cache IS true AND reuse_cached_result IS true
```

### `room-exo-leaf-io-http-json` — Leaf: Shared HTTP/HTTPS JSON & Probe Client

- **State:** `VERIFIED_COLLAPSED` · **Human Approved:** `false`
- **Subject:** Consolidates httpsPostJson (server.js), probeHttpJson (penny-mcp), httpsRequestRaw (pc_worker.js), httpRequestJson (penny_cli.js & tests/run_all.js).

Consolidates httpsPostJson (server.js), probeHttpJson (penny-mcp), httpsRequestRaw (pc_worker.js), and httpRequestJson (penny_cli.js & tests/run_all.js) in penny_io.js.
Security & Validation Guardrails:
- ERR_INVALID_PROTOCOL allowlist check enforces ONLY http: and https: protocols (rejects file:, ftp:, javascript:, etc. before opening any socket).
- Default 15000ms request timeout with clean request destruction and explicit error reporting.
- Local loopback http://127.0.0.1 is intentionally allowed for local Ollama inference (offline mode) and local MCP notify hooks.
- Zero secret or Authorization header echoing in returned errors or probe results; raw errors truncated cleanly.

```text
ENUM HttpOutcome : OK_JSON, HTTP_ERROR, NETWORK_ERROR
INPUT request_failed : Bool
INPUT status_ok : Bool
OUTPUT outcome : HttpOutcome DEFAULT NETWORK_ERROR
OUTPUT probe_ok : Bool DEFAULT false
WHEN request_failed IS true THEN outcome MUST BE NETWORK_ERROR
WHEN request_failed IS false AND status_ok IS true THEN outcome MUST BE OK_JSON
WHEN request_failed IS false AND status_ok IS false THEN outcome MUST BE HTTP_ERROR
WHEN request_failed IS false AND status_ok IS true THEN probe_ok MUST BE true
INVARIANT probe_requires_no_failure : probe_ok IS true IMPLIES request_failed IS false
```

### `room-exo-leaf-lean-verify-server` — Leaf: Unified Async Cached Lean Verifier

- **State:** `VERIFIED_COLLAPSED` · **Human Approved:** `false`
- **Subject:** Unified non-blocking Lean 4 compiler runner with precheck, cache, and Cloud Run fallback.

Implemented in lean_runner.js (runRealLean4Verify) & penny_gates.js.
Verification Pipeline Guarantees:
- Unified async non-blocking Lean 4.37.0 compiler runner with local binary discovery and optional remote verifier proxy.
- Runs precheckLeanContract() first to reject sorry, admit, axiom, or empty stubs before spawning Lean.
- Requires exit_code: 0 and zero sorry/admit before emitting VERIFIED.
- Pairs with blind round-trip back-translation check (ERR_SPEC_WEAKENED) and Locked Lean Column (ERR_LOCKED_LEAN_COLUMN) so chat AI cannot weaken verified theorems.

```text
INPUT precheck_passed : Bool AS "Proof has no sorry, admit, or empty stub"
INPUT uses_blocking_sync : Bool AS "Uses blocking synchronous process call"
OUTPUT run_async_kernel : Bool DEFAULT false AS "Allowed to invoke async Lean 4 kernel"
FORBID run_async_kernel WHEN precheck_passed IS false OR uses_blocking_sync IS true
WHEN precheck_passed IS true AND uses_blocking_sync IS false THEN run_async_kernel MUST BE true
NEVER uses_blocking_sync IS true AND run_async_kernel IS true
REQUIRE precheck_passed IS true FOR run_async_kernel IS true
```

### `room-exo-stale-legacy` — 10. [RETIRED] Legacy 5-Tab Panels & Client-Only Regex Lean Check

- **State:** `STALE` · **Human Approved:** `false`
- **Subject:** Superseded V3.5/V3.6 dead DOM (#emotion_panel, #wiki_logic_panel) and client-only regex Lean checks, kept as STALE history under INV_3.

Retired Legacy Patterns (kept STALE under INV_3):
• 5-Tab DOM Views: zone, emotion, wiki/logic alias back to rooms in switchExocortexView (app.js L788-830), though renderAll() (L5618) still renders into hidden #emotion_panel and #wiki_logic_panel containers.
• Client-Only Regex Lean Check: runStrictLeanCheck (app.js L7880-7969) now delegates to Engine.precheckLeanContract returning PRECHECK_ONLY, while synthesizeLeanDraftForNode (L8042) still emits legacy exact h_inv boilerplate.

### `room-exo-leaf-io-cli-dup` — Leaf (DUP): penny_cli state/HTTP helpers

- **State:** `STALE` · **Human Approved:** `false`
- **Subject:** Represents duplicated readLocalConsoleState/writeLocalConsoleState/httpRequestJson in penny_cli.js.

### `room-exo-leaf-lean-verify-mcp-dup` — Leaf (DUP): penny-mcp blocking Lean verifier

- **State:** `STALE` · **Human Approved:** `false`
- **Subject:** Ingested live duplicate from penny-mcp/server.js L275-375 for dedup check.

### `room-exo-leaf-io-mcp-dup` — Leaf (DUP): penny-mcp state/probe helpers

- **State:** `STALE` · **Human Approved:** `false`
- **Subject:** Represents duplicated readConsoleStateSafe/writeConsoleStateSafe/probeHttpJson in penny-mcp/server.js.

### `room-exo-leaf-lean-discovery-tests-dup` — Leaf (DUP): tests blocking findLocalLeanBinary

- **State:** `STALE` · **Human Approved:** `false`
- **Subject:** Ingested live duplicate from tests/run_all.js L21-63 for dedup check.

