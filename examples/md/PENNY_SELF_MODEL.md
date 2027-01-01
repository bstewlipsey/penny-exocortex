# Penny (Exocortex V3.7) — Self-Model Example (`proj-exocortex-codebase`)

A sanitized, read-only export of **Penny modeling its own architecture**—now updated through **V3.7 (Modules 12–15)** with real **Lean 4** proofs, **THEN → IF causal pipes**, and **V3.7 provenance receipts** (`origin_pointer`, `origin_user_verbatim`, `Sal%`)—**no download required**.

- **Raw JSON state:** [`penny_self_model.json`](../json/penny_self_model.json) (valid Exocortex V4 state; personal projects, messages, and credentials excluded)
- **Rooms:** **30** total (**25** `VERIFIED_COLLAPSED`, **5** `STALE` retired/superseded)
- **Web Edges:** **38** typed graph links (`SUPPORTS`, `CONTRADICTS`, `SUPERSEDES`, `BRIDGES_TO`, `DERIVED_FROM`)
- **Verified V3.7 Modules with:** Lean (version 4.37.0, x86_64-w64-windows-gnu, commit 8ace68f13a4e75a6379035dc8cb6366221ca8c1d, Release) (`exit_code: 0`, zero `sorry`/`admit`)
- **Generator script:** [`scripts/build_penny_self_model_example.js`](../../scripts/build_penny_self_model_example.js)
- **Core Goal:** Enforce deterministic formal verification, Lean 4 proof conformance, Locked Lean Column integrity, Graph-Bolt tokenized-at-rest storage, swappable LLMs, V3.7 write-path provenance + polarity guard, universal topic search, and smart min-cut INV_4 splitting across Exocortex Penny.

---

## 1. All Rooms (Bounded Fractal Map + V3.7 Provenance)

| Room ID | Title | State | Sal% | Origin Pointer | STE | Lean 4 |
| --- | --- | --- | --- | --- | --- | --- |
| `room-exo-codebase-root` | Exocortex Codebase — Live Architecture & Reality Map | `VERIFIED_COLLAPSED` | 95% | `room-general · build_penny_self_model_example` | Yes | Verified |
| `room-exo-engine-invariants` | 1. Core Engine & Invariants (exocortex_engine.js) | `VERIFIED_COLLAPSED` | 96% | `room-exo-codebase-root · build_penny_self_model_example` | Yes | Verified |
| `room-exo-emotion-compass` | 10. 6-Metric Emotion Comparator, 9 Extended Metrics & 5 Emotion Lenses | `VERIFIED_COLLAPSED` | 85% | `room-exo-codebase-root · build_penny_self_model_example` | Yes | Verified |
| `room-exo-locked-lean-abduction-gates` | 11. Locked Lean Column, Peircean Abduction & Benchmark Routing Gates | `VERIFIED_COLLAPSED` | 85% | `room-exo-codebase-root · build_penny_self_model_example` | Yes | Verified |
| `room-exo-graph-bolt-storage` | 12. Graph-Bolt Tokenizer & Swappable Storage (storage_adapter.js) | `VERIFIED_COLLAPSED` | 85% | `room-exo-codebase-root @ #1 · build_penny_self_model_example` | Yes | Verified |
| `room-exo-swappable-llm` | 13. Swappable LLM Provider & Outbound Scrub Gate (llm_provider.js) | `VERIFIED_COLLAPSED` | 85% | `room-exo-graph-bolt-storage @ #2 · build_penny_self_model_example` | Yes | Verified |
| `room-exo-v37-provenance-ledger` | 14. V3.7 Write-Path Provenance, Polarity Guard & Probation Salience | `VERIFIED_COLLAPSED` | 85% | `room-exo-swappable-llm @ #3 · build_penny_self_model_example` | Yes | Verified |
| `room-exo-v37-search-mincut` | 15. Universal Node Search, Relatedness Math, Min-Cut Split & 49 MCP Tools | `VERIFIED_COLLAPSED` | 85% | `room-exo-v37-provenance-ledger @ #4 · build_penny_self_model_example` | Yes | Verified |
| `room-exo-lean-conformance` | 2. Lean 4 Pipeline, STE Back-Translation & Build Pass | `VERIFIED_COLLAPSED` | 92% | `room-exo-engine-invariants · build_penny_self_model_example` | Yes | Verified |
| `room-exo-server-auth` | 3. Node Backend Server, Auth & Static Serving (server.js) | `VERIFIED_COLLAPSED` | 90% | `room-exo-codebase-root · build_penny_self_model_example` | Yes | Verified |
| `room-exo-console-cli` | 4. Web Console UI & Terminal TUI/CLI (console.js, penny_cli.js) | `VERIFIED_COLLAPSED` | 88% | `room-exo-server-auth · build_penny_self_model_example` | Yes | Verified |
| `room-exo-cloud-worker-mcp` | 5. Cloud Mailbox Worker & Agent MCP Bridge (pc_worker.js, penny-mcp) | `VERIFIED_COLLAPSED` | 90% | `room-exo-server-auth · build_penny_self_model_example` | Yes | Verified |
| `room-exo-visual-app` | 6. Visual Exocortex App (index.html, app.js -> Console Bridge) | `VERIFIED_COLLAPSED` | 88% | `room-exo-codebase-root · build_penny_self_model_example` | Yes | Verified |
| `room-exo-qa-deploy` | 7. QA Harness, Seed Scripts & Deployment (tests/, scripts/, Firebase) | `VERIFIED_COLLAPSED` | 85% | `room-exo-engine-invariants · build_penny_self_model_example` | Yes | Verified |
| `room-exo-clash-dual-store` | 8. [RESOLVED] Friendly Visual App Bridged onto Real Brain | `VERIFIED_COLLAPSED` | 96% | `room-exo-codebase-root · build_penny_self_model_example` | Yes | Verified |
| `room-exo-clash-sync-security` | 9. [RESOLVED] Sync Races, Per-User RTDB & Zero-Egress Sandbox | `VERIFIED_COLLAPSED` | 94% | `room-exo-codebase-root · build_penny_self_model_example` | Yes | Verified |
| `room-exo-leaf-emotion-diagnostics` | Leaf: 6+9 Emotion Diagnostics, Cycle Guard & 5 Lenses | `VERIFIED_COLLAPSED` | 85% | `room-exo-emotion-compass · build_penny_self_model_example` | Yes | Verified |
| `room-exo-leaf-io-atomic-state` | Leaf: Atomic JSON & Console State I/O | `VERIFIED_COLLAPSED` | 85% | `room-exo-server-auth · build_penny_self_model_example` | Yes | Verified |
| `room-exo-leaf-benchmark-routing-gates` | Leaf: Benchmark Routing Gates (Entailment & Static-Agg STALE) | `VERIFIED_COLLAPSED` | 85% | `room-exo-locked-lean-abduction-gates · build_penny_self_model_example` | Yes | Verified |
| `room-exo-leaf-focus-compass-ui` | Leaf: Focus Compass UI & Diagnostics API Parity | `VERIFIED_COLLAPSED` | 85% | `room-exo-emotion-compass · build_penny_self_model_example` | Yes | Verified |
| `room-exo-leaf-lean-discovery-server` | Leaf: Lean 4 Async Binary Discovery | `VERIFIED_COLLAPSED` | 85% | `room-exo-lean-conformance · build_penny_self_model_example` | Yes | Verified |
| `room-exo-leaf-locked-lean-abduction` | Leaf: Locked Lean Column, Abduction & SUPERSEDES Audit | `VERIFIED_COLLAPSED` | 85% | `room-exo-locked-lean-abduction-gates · build_penny_self_model_example` | Yes | Verified |
| `room-exo-leaf-lean-cache` | Leaf: SHA-256 Lean Proof Cache (LRU) | `VERIFIED_COLLAPSED` | 85% | `room-exo-lean-conformance · build_penny_self_model_example` | Yes | Verified |
| `room-exo-leaf-io-http-json` | Leaf: Shared HTTP/HTTPS JSON & Probe Client | `VERIFIED_COLLAPSED` | 85% | `room-exo-server-auth · build_penny_self_model_example` | Yes | Verified |
| `room-exo-leaf-lean-verify-server` | Leaf: Unified Async Cached Lean Verifier | `VERIFIED_COLLAPSED` | 85% | `room-exo-lean-conformance · build_penny_self_model_example` | Yes | Verified |
| `room-exo-stale-legacy` | 10. [RETIRED] Legacy 5-Tab Panels & Client-Only Regex Lean Check | `STALE` | 0% | `room-exo-codebase-root` | — | — |
| `room-exo-leaf-io-cli-dup` | Leaf (DUP): penny_cli state/HTTP helpers | `STALE` | 0% | `room-exo-server-auth` | — | — |
| `room-exo-leaf-lean-verify-mcp-dup` | Leaf (DUP): penny-mcp blocking Lean verifier | `STALE` | 0% | `room-exo-lean-conformance` | — | — |
| `room-exo-leaf-io-mcp-dup` | Leaf (DUP): penny-mcp state/probe helpers | `STALE` | 0% | `room-exo-server-auth` | — | — |
| `room-exo-leaf-lean-discovery-tests-dup` | Leaf (DUP): tests blocking findLocalLeanBinary | `STALE` | 0% | `room-exo-lean-conformance` | — | — |

---

## 2. V3.7 Causal Relatedness Map (`THEN -> IF` Pipes & Similarity %)

| Room A | Top Related Room B | Total % | Sym% | Pipe% | TF-IDF% | Shared Causal Pipe Vars |
| --- | --- | --- | --- | --- | --- | --- |
| `room-exo-graph-bolt-storage` | `room-exo-swappable-llm` | **35%** | 13% | 70% | 26% | `vault_ready` |
| `room-exo-swappable-llm` | `room-exo-graph-bolt-storage` | **35%** | 13% | 70% | 26% | `vault_ready` |
| `room-exo-v37-provenance-ledger` | `room-exo-v37-search-mincut` | **32%** | 13% | 70% | 18% | `write_grounded_ok` |
| `room-exo-v37-search-mincut` | `room-exo-v37-provenance-ledger` | **32%** | 13% | 70% | 18% | `write_grounded_ok` |
| `room-exo-visual-app` | `room-exo-clash-dual-store` | **19%** | 0% | 0% | 48% | — |
| `room-exo-clash-dual-store` | `room-exo-visual-app` | **19%** | 0% | 0% | 48% | — |
| `room-exo-locked-lean-abduction-gates` | `room-exo-leaf-benchmark-routing-gates` | **19%** | 0% | 0% | 47% | — |
| `room-exo-leaf-benchmark-routing-gates` | `room-exo-locked-lean-abduction-gates` | **19%** | 0% | 0% | 47% | — |
| `room-exo-leaf-locked-lean-abduction` | `room-exo-locked-lean-abduction-gates` | **17%** | 0% | 0% | 42% | — |

---

## 3. Typed Web Edges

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
| `room-exo-graph-bolt-storage` | `DERIVED_FROM` | `room-exo-codebase-root` | Prevent plaintext leaks across swappable local and cloud storage backends using deterministic HMAC tokens and account-salt vault encryption. |
| `room-exo-swappable-llm` | `DERIVED_FROM` | `room-exo-graph-bolt-storage` | Decouple Penny from any single LLM vendor while protecting private names, emails, phones, and dollar amounts before prompts leave the PC. |
| `room-exo-graph-bolt-storage` | `SUPPORTS` | `room-exo-swappable-llm` | Pipes vault_ready into swappable LLM outbound privacy gate. |
| `room-exo-v37-provenance-ledger` | `DERIVED_FROM` | `room-exo-swappable-llm` | Stop hallucinated or negation-flipped AI summaries from silently inheriting high trust salience before matching raw source text or receiving human approval. |
| `room-exo-swappable-llm` | `SUPPORTS` | `room-exo-v37-provenance-ledger` | Pipes outbound_prompt_safe into V3.7 write-path provenance and polarity guard. |
| `room-exo-v37-search-mincut` | `DERIVED_FROM` | `room-exo-v37-provenance-ledger` | Keep large graphs fast and semantically coherent across engine, HTTP API, Console UI, and MCP agents without dumping raw transcripts or breaking topic boundaries. |
| `room-exo-v37-provenance-ledger` | `SUPPORTS` | `room-exo-v37-search-mincut` | Pipes write_grounded_ok into search salience boosting and min-cut relatedness ranking. |

---

## 4. Rooms, Contracts, Provenance & Lean 4 Proofs (Expandable)

<details>
<summary><strong>Exocortex Codebase — Live Architecture & Reality Map</strong> — <code>VERIFIED</code> (<code>room-exo-codebase-root</code>)</summary>

- **Summary:** Root map of Penny (Exocortex V3.7): invariants, Lean 4 gate, Graph-Bolt storage, swappable LLMs, write-path provenance, polarity guard, search, and min-cut splits.
- **Reason:** Use Exocortex itself as a living, reason-backed note-taking map of how the Exocortex codebase actually works.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (95%) · **Origin:** `room-general · build_penny_self_model_example`
- **Origin Verbatim Receipt:** *"Ground-truth map of Penny / Exocortex: unified Visual App (/) and /console over V4.0 Fractal Engine, Lean 4.37.0 verifier, deterministic Code Design Synthesis, 30 MCP tools, Clean Slate thinking-wi... — Use Exocortex itself as a living, reason-backed note-taking map of how the Exocortex codebase actually works."*

**Formal STE Spec:**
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

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: 40b7d6adf1cdcd19)
structure RoomExoCodebaseRootInput where
  public_parity_ok : Bool
  secrets_clean : Bool
  body_loaded : Bool
  unbound_ifs_count : Nat
deriving DecidableEq, Repr

structure RoomExoCodebaseRootOutput where
  deploy_allowed : Bool
  handshake_valid : Bool
deriving DecidableEq, Repr

def room_exo_codebase_root_eval (s : RoomExoCodebaseRootInput) : RoomExoCodebaseRootOutput :=
  {
  deploy_allowed := if ((s.public_parity_ok == false) || (s.secrets_clean == false)) then false else if ((s.public_parity_ok == true) && (s.secrets_clean == true)) then true else false,
  handshake_valid := if (s.body_loaded == true) then false else if ((s.body_loaded == false) && (s.unbound_ifs_count == 0)) then true else false
  }

theorem room_exo_codebase_root_disjoint_deploy_allowed_1_2 (s : RoomExoCodebaseRootInput) :
    (((s.public_parity_ok == false) || (s.secrets_clean == false)) && ((s.public_parity_ok == true) && (s.secrets_clean == true))) = false := by
  grind

theorem room_exo_codebase_root_disjoint_handshake_valid_1_2 (s : RoomExoCodebaseRootInput) :
    ((s.body_loaded == true) && ((s.body_loaded == false) && (s.unbound_ifs_count == 0))) = false := by
  grind

theorem room_exo_codebase_root_inv_never_1 (s : RoomExoCodebaseRootInput) :
    ((s.secrets_clean == false) && ((room_exo_codebase_root_eval s).deploy_allowed == true)) = false := by
  grind [room_exo_codebase_root_eval]

theorem room_exo_codebase_root_inv_require_2 (s : RoomExoCodebaseRootInput) :
    (room_exo_codebase_root_eval s).deploy_allowed = true -> (s.public_parity_ok == true) = true := by
  grind [room_exo_codebase_root_eval]

theorem room_exo_codebase_root_inv_never_3 (s : RoomExoCodebaseRootInput) :
    ((s.body_loaded == true) && ((room_exo_codebase_root_eval s).handshake_valid == true)) = false := by
  grind [room_exo_codebase_root_eval]

theorem room_exo_codebase_root_inv_require_4 (s : RoomExoCodebaseRootInput) :
    (room_exo_codebase_root_eval s).handshake_valid = true -> (s.unbound_ifs_count == 0) = true := by
  grind [room_exo_codebase_root_eval]
```

</details>

<details>
<summary><strong>1. Core Engine & Invariants (exocortex_engine.js)</strong> — <code>VERIFIED</code> (<code>room-exo-engine-invariants</code>)</summary>

- **Summary:** 5,668-line UMD engine (69 exports: 5 constants/objects + 64 functions) implementing Console State v4.0, INV_1-INV_4, Visibility Gradient, 3,600-token Zone budget, Clean Slate context clearing, Proj...
- **Reason:** Document the core state machine, token-budgeting gradient, invariants, and urgency math powering Penny.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (96%) · **Origin:** `room-exo-codebase-root · build_penny_self_model_example`
- **Origin Verbatim Receipt:** *"5,668-line UMD engine (69 exports: 5 constants/objects + 64 functions) implementing Console State v4.0, INV_1-INV_4, Visibility Gradient, 3,600-token Zone budget, Clean Slate context clearing, Proj... — Document the core state machine, token-budgeting gradient, invariants, and urgency math powering Penny."*
- **Contract:** IF `[single_active_zone, zero_blind_load, stale_suppressed, reason_provenance]` → DO `commit exocortex engine state transition` → THEN `[engine_invariants_hold]`

**Formal STE Spec:**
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

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: f9834aad52636662)
structure RoomExoEngineInvariantsInput where
  active_zone_count : Nat
  zero_blind_load : Bool
  stale_suppressed : Bool
  zone_tokens : Nat
  has_valid_reason : Bool
deriving DecidableEq, Repr

structure RoomExoEngineInvariantsOutput where
  engine_transition_ok : Bool
deriving DecidableEq, Repr

def room_exo_engine_invariants_eval (s : RoomExoEngineInvariantsInput) : RoomExoEngineInvariantsOutput :=
  {
  engine_transition_ok := if (s.has_valid_reason == false) then false else if (((((s.has_valid_reason == true) && (decide (s.active_zone_count <= 1))) && (s.zero_blind_load == true)) && (s.stale_suppressed == true)) && (decide (s.zone_tokens <= 3600))) then true else false
  }

theorem room_exo_engine_invariants_disjoint_engine_transition_ok_1_2 (s : RoomExoEngineInvariantsInput) :
    ((s.has_valid_reason == false) && (((((s.has_valid_reason == true) && (decide (s.active_zone_count <= 1))) && (s.zero_blind_load == true)) && (s.stale_suppressed == true)) && (decide (s.zone_tokens <= 3600)))) = false := by
  grind

theorem room_exo_engine_invariants_inv_never_1 (s : RoomExoEngineInvariantsInput) :
    ((s.has_valid_reason == false) && ((room_exo_engine_invariants_eval s).engine_transition_ok == true)) = false := by
  grind [room_exo_engine_invariants_eval]

theorem room_exo_engine_invariants_inv_require_2 (s : RoomExoEngineInvariantsInput) :
    (room_exo_engine_invariants_eval s).engine_transition_ok = true -> (decide (s.active_zone_count <= 1)) = true := by
  grind [room_exo_engine_invariants_eval]

theorem room_exo_engine_invariants_inv_require_3 (s : RoomExoEngineInvariantsInput) :
    (room_exo_engine_invariants_eval s).engine_transition_ok = true -> (decide (s.zone_tokens <= 3600)) = true := by
  grind [room_exo_engine_invariants_eval]

theorem room_exo_engine_invariants_inv_require_4 (s : RoomExoEngineInvariantsInput) :
    (room_exo_engine_invariants_eval s).engine_transition_ok = true -> ((s.zero_blind_load == true) && (s.stale_suppressed == true)) = true := by
  grind [room_exo_engine_invariants_eval]
```

</details>

<details>
<summary><strong>10. 6-Metric Emotion Comparator, 9 Extended Metrics & 5 Emotion Lenses</strong> — <code>VERIFIED</code> (<code>room-exo-emotion-compass</code>)</summary>

- **Summary:** Deterministic Emotion Pillar scoring, 2D scatter quadrants, dependency cycle guard, 5 lenses, and Focus Compass UI.
- **Reason:** Externalize attentional control deterministically across Alignment (X) vs Rigor (Y), Blast Radius, Readiness, Freshness, Human Sign-Off, Convergence, Uncertainty, Churn, Split Pressure, and Build Readiness.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (85%) · **Origin:** `room-exo-codebase-root · build_penny_self_model_example`
- **Origin Verbatim Receipt:** *"Deterministic Emotion Pillar scoring, 2D scatter quadrants, dependency cycle guard, 5 lenses, and Focus Compass UI. — Externalize attentional control deterministically across Alignment (X) vs Rigor (Y), Blast Radius, Readiness, Freshness, Human Sign-Off, Convergence, Uncertainty, Churn, Split Pressure, and Build Readiness."*
- **Contract:** IF `[room_metrics, dependency_graph, audit_history, active_lens]` → DO `filter and rank rooms deterministically without SUPPORTS ancestor back-edge cycles` → THEN `[focus_queue, scatter_quadrant, lens_counts]`

**Formal STE Spec:**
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

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: 7b7dcf106ee800d4)
inductive FocusOwner where
  | COLLAPSE_READY
  | PENNY
  | HUMAN
  | ZONE
deriving DecidableEq, Repr

structure RoomExoEmotionCompassInput where
  align_high : Bool
  rigor_high : Bool
deriving DecidableEq, Repr

structure RoomExoEmotionCompassOutput where
  owner : FocusOwner
deriving DecidableEq, Repr

def room_exo_emotion_compass_eval (s : RoomExoEmotionCompassInput) : RoomExoEmotionCompassOutput :=
  {
  owner := if ((s.align_high == true) && (s.rigor_high == true)) then FocusOwner.COLLAPSE_READY else if ((s.align_high == true) && (s.rigor_high == false)) then FocusOwner.PENNY else if ((s.align_high == false) && (s.rigor_high == true)) then FocusOwner.HUMAN else if ((s.align_high == false) && (s.rigor_high == false)) then FocusOwner.ZONE else FocusOwner.ZONE
  }

theorem room_exo_emotion_compass_disjoint_owner_1_2 (s : RoomExoEmotionCompassInput) :
    (((s.align_high == true) && (s.rigor_high == true)) && ((s.align_high == true) && (s.rigor_high == false))) = false := by
  grind

theorem room_exo_emotion_compass_disjoint_owner_1_3 (s : RoomExoEmotionCompassInput) :
    (((s.align_high == true) && (s.rigor_high == true)) && ((s.align_high == false) && (s.rigor_high == true))) = false := by
  grind

theorem room_exo_emotion_compass_disjoint_owner_1_4 (s : RoomExoEmotionCompassInput) :
    (((s.align_high == true) && (s.rigor_high == true)) && ((s.align_high == false) && (s.rigor_high == false))) = false := by
  grind

theorem room_exo_emotion_compass_disjoint_owner_2_3 (s : RoomExoEmotionCompassInput) :
    (((s.align_high == true) && (s.rigor_high == false)) && ((s.align_high == false) && (s.rigor_high == true))) = false := by
  grind

theorem room_exo_emotion_compass_disjoint_owner_2_4 (s : RoomExoEmotionCompassInput) :
    (((s.align_high == true) && (s.rigor_high == false)) && ((s.align_high == false) && (s.rigor_high == false))) = false := by
  grind

theorem room_exo_emotion_compass_disjoint_owner_3_4 (s : RoomExoEmotionCompassInput) :
    (((s.align_high == false) && (s.rigor_high == true)) && ((s.align_high == false) && (s.rigor_high == false))) = false := by
  grind

theorem room_exo_emotion_compass_rule_1 (s : RoomExoEmotionCompassInput) (h : ((s.align_high == true) && (s.rigor_high == true)) = true) :
    (room_exo_emotion_compass_eval s).owner = FocusOwner.COLLAPSE_READY := by
  grind [room_exo_emotion_compass_eval]

theorem room_exo_emotion_compass_rule_2 (s : RoomExoEmotionCompassInput) (h : ((s.align_high == true) && (s.rigor_high == false)) = true) :
    (room_exo_emotion_compass_eval s).owner = FocusOwner.PENNY := by
  grind [room_exo_emotion_compass_eval]

theorem room_exo_emotion_compass_rule_3 (s : RoomExoEmotionCompassInput) (h : ((s.align_high == false) && (s.rigor_high == true)) = true) :
    (room_exo_emotion_compass_eval s).owner = FocusOwner.HUMAN := by
  grind [room_exo_emotion_compass_eval]

theorem room_exo_emotion_compass_rule_4 (s : RoomExoEmotionCompassInput) (h : ((s.align_high == false) && (s.rigor_high == false)) = true) :
    (room_exo_emotion_compass_eval s).owner = FocusOwner.ZONE := by
  grind [room_exo_emotion_compass_eval]
```

</details>

<details>
<summary><strong>11. Locked Lean Column, Peircean Abduction & Benchmark Routing Gates</strong> — <code>VERIFIED</code> (<code>room-exo-locked-lean-abduction-gates</code>)</summary>

- **Summary:** ERR_LOCKED_LEAN_COLUMN, non-monotonic abduction/SUPERSEDES audit trail, and deterministic entailment/STALE gates.
- **Reason:** Prevent proof-cheating by Chat AI, support non-destructive hypothesis retraction with audit custody, and block lossy boolean or false-STALE passes.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (85%) · **Origin:** `room-exo-codebase-root · build_penny_self_model_example`
- **Origin Verbatim Receipt:** *"ERR_LOCKED_LEAN_COLUMN, non-monotonic abduction/SUPERSEDES audit trail, and deterministic entailment/STALE gates. — Prevent proof-cheating by Chat AI, support non-destructive hypothesis retraction with audit custody, and block lossy boolean or false-STALE passes."*
- **Contract:** IF `[is_chat_ai, is_non_monotonic, is_static_agg]` → DO `enforce Locked Lean Column, non-monotonic entailment gate, and static-aggregation STALE guard` → THEN `[allow_direct_lean, allow_classical_entailment, allow_stale_overlay]`

**Formal STE Spec:**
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

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: 6d51c0f07afc1eb1)
structure RoomExoLockedLeanAbductionGInput where
  is_chat_ai : Bool
  is_non_monotonic : Bool
  is_static_agg : Bool
deriving DecidableEq, Repr

structure RoomExoLockedLeanAbductionGOutput where
  allow_direct_lean : Bool
  allow_classical_entailment : Bool
  allow_stale_overlay : Bool
deriving DecidableEq, Repr

def room_exo_locked_lean_abduction_g_eval (s : RoomExoLockedLeanAbductionGInput) : RoomExoLockedLeanAbductionGOutput :=
  {
  allow_direct_lean := if (s.is_chat_ai == true) then false else true,
  allow_classical_entailment := if (s.is_non_monotonic == true) then false else true,
  allow_stale_overlay := if (s.is_static_agg == true) then false else true
  }

theorem room_exo_locked_lean_abduction_g_rule_1 (s : RoomExoLockedLeanAbductionGInput) (h : (s.is_chat_ai == true) = true) :
    (room_exo_locked_lean_abduction_g_eval s).allow_direct_lean = false := by
  grind [room_exo_locked_lean_abduction_g_eval]

theorem room_exo_locked_lean_abduction_g_rule_2 (s : RoomExoLockedLeanAbductionGInput) (h : (s.is_non_monotonic == true) = true) :
    (room_exo_locked_lean_abduction_g_eval s).allow_classical_entailment = false := by
  grind [room_exo_locked_lean_abduction_g_eval]

theorem room_exo_locked_lean_abduction_g_rule_3 (s : RoomExoLockedLeanAbductionGInput) (h : (s.is_static_agg == true) = true) :
    (room_exo_locked_lean_abduction_g_eval s).allow_stale_overlay = false := by
  grind [room_exo_locked_lean_abduction_g_eval]
```

</details>

<details>
<summary><strong>12. Graph-Bolt Tokenizer & Swappable Storage (storage_adapter.js)</strong> — <code>VERIFIED</code> (<code>room-exo-graph-bolt-storage</code>)</summary>

- **Summary:** Tokenizes private rooms, verbatim chat receipts, edges, proposals, and logs at rest across local JSON, SQLite, Firebase RTDB, or SQL HTTP with an AES-256-GCM encrypted vault.
- **Reason:** Prevent plaintext leaks across swappable local and cloud storage backends using deterministic HMAC tokens and account-salt vault encryption.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (85%) · **Origin:** `room-exo-codebase-root @ #1 · build_penny_self_model_example`
- **Origin Verbatim Receipt:** *"Save private rooms, messages, edges, proposals, and verbatim receipts tokenized-at-rest across swappable storage backends with an AES-256-GCM reverse-map vault unlocked only by the user account salt."*
- **Contract:** IF `[salt_present, leak_check_clean, is_public_shared]` → DO `Gate storage writes so private records remain tokenized with zero plaintext leaks before committing vault_ready.` → THEN `[vault_ready]`
- **Limitations:** Optional Microsoft Presidio HTTP detector sidecar is opt-in via PENNY_PRESIDIO_URL.

**Formal STE Spec:**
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

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: ef3d77612b7ae6a8)
structure RoomExoGraphBoltStorageInput where
  salt_present : Bool
  leak_check_clean : Bool
  is_public_shared : Bool
deriving DecidableEq, Repr

structure RoomExoGraphBoltStorageOutput where
  vault_ready : Bool
deriving DecidableEq, Repr

def room_exo_graph_bolt_storage_eval (s : RoomExoGraphBoltStorageInput) : RoomExoGraphBoltStorageOutput :=
  {
  vault_ready := if ((s.is_public_shared == false) && (s.salt_present == false)) then false else if ((s.is_public_shared == false) && (s.leak_check_clean == false)) then false else if (((s.is_public_shared == false) && (s.salt_present == true)) && (s.leak_check_clean == true)) then true else if (s.is_public_shared == true) then true else false
  }

theorem room_exo_graph_bolt_storage_disjoint_vault_ready_1_3 (s : RoomExoGraphBoltStorageInput) :
    (((s.is_public_shared == false) && (s.salt_present == false)) && (((s.is_public_shared == false) && (s.salt_present == true)) && (s.leak_check_clean == true))) = false := by
  grind

theorem room_exo_graph_bolt_storage_disjoint_vault_ready_1_4 (s : RoomExoGraphBoltStorageInput) :
    (((s.is_public_shared == false) && (s.salt_present == false)) && (s.is_public_shared == true)) = false := by
  grind

theorem room_exo_graph_bolt_storage_disjoint_vault_ready_2_3 (s : RoomExoGraphBoltStorageInput) :
    (((s.is_public_shared == false) && (s.leak_check_clean == false)) && (((s.is_public_shared == false) && (s.salt_present == true)) && (s.leak_check_clean == true))) = false := by
  grind

theorem room_exo_graph_bolt_storage_disjoint_vault_ready_2_4 (s : RoomExoGraphBoltStorageInput) :
    (((s.is_public_shared == false) && (s.leak_check_clean == false)) && (s.is_public_shared == true)) = false := by
  grind

theorem room_exo_graph_bolt_storage_inv_never_1 (s : RoomExoGraphBoltStorageInput) :
    (((s.is_public_shared == false) && (s.leak_check_clean == false)) && ((room_exo_graph_bolt_storage_eval s).vault_ready == true)) = false := by
  grind [room_exo_graph_bolt_storage_eval]
```

</details>

<details>
<summary><strong>13. Swappable LLM Provider & Outbound Scrub Gate (llm_provider.js)</strong> — <code>VERIFIED</code> (<code>room-exo-swappable-llm</code>)</summary>

- **Summary:** Routes inference across Gemini, OpenAI-compatible APIs, or offline local Ollama with optional Graph-Bolt outbound prompt scrubbing and local token unlock.
- **Reason:** Decouple Penny from any single LLM vendor while protecting private names, emails, phones, and dollar amounts before prompts leave the PC.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (85%) · **Origin:** `room-exo-graph-bolt-storage @ #2 · build_penny_self_model_example`
- **Origin Verbatim Receipt:** *"Support swappable LLM providers (Gemini, OpenAI-compatible, local Ollama) with optional Graph-Bolt outbound prompt scrubbing before cloud calls and local unlock on replies."*
- **Contract:** IF `[vault_ready, provider_configured, scrub_enabled, is_local_ollama]` → DO `Approve outbound prompt execution only when vault_ready holds and cloud calls are scrubbed or running locally on Ollama.` → THEN `[outbound_prompt_safe]`
- **Limitations:** Does not validate upstream model response factual accuracy; handled by downstream write-path and Lean 4 gates.

**Formal STE Spec:**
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

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: 9712ef0b0894393c)
structure RoomExoSwappableLlmInput where
  vault_ready : Bool
  provider_configured : Bool
  scrub_enabled : Bool
  is_local_ollama : Bool
deriving DecidableEq, Repr

structure RoomExoSwappableLlmOutput where
  outbound_prompt_safe : Bool
deriving DecidableEq, Repr

def room_exo_swappable_llm_eval (s : RoomExoSwappableLlmInput) : RoomExoSwappableLlmOutput :=
  {
  outbound_prompt_safe := if ((s.vault_ready == false) || (s.provider_configured == false)) then false else if ((s.is_local_ollama == false) && (s.scrub_enabled == false)) then false else if (((s.vault_ready == true) && (s.provider_configured == true)) && (s.is_local_ollama == true)) then true else if ((((s.vault_ready == true) && (s.provider_configured == true)) && (s.is_local_ollama == false)) && (s.scrub_enabled == true)) then true else false
  }

theorem room_exo_swappable_llm_disjoint_outbound_prompt_safe_1_3 (s : RoomExoSwappableLlmInput) :
    (((s.vault_ready == false) || (s.provider_configured == false)) && (((s.vault_ready == true) && (s.provider_configured == true)) && (s.is_local_ollama == true))) = false := by
  grind

theorem room_exo_swappable_llm_disjoint_outbound_prompt_safe_1_4 (s : RoomExoSwappableLlmInput) :
    (((s.vault_ready == false) || (s.provider_configured == false)) && ((((s.vault_ready == true) && (s.provider_configured == true)) && (s.is_local_ollama == false)) && (s.scrub_enabled == true))) = false := by
  grind

theorem room_exo_swappable_llm_disjoint_outbound_prompt_safe_2_3 (s : RoomExoSwappableLlmInput) :
    (((s.is_local_ollama == false) && (s.scrub_enabled == false)) && (((s.vault_ready == true) && (s.provider_configured == true)) && (s.is_local_ollama == true))) = false := by
  grind

theorem room_exo_swappable_llm_disjoint_outbound_prompt_safe_2_4 (s : RoomExoSwappableLlmInput) :
    (((s.is_local_ollama == false) && (s.scrub_enabled == false)) && ((((s.vault_ready == true) && (s.provider_configured == true)) && (s.is_local_ollama == false)) && (s.scrub_enabled == true))) = false := by
  grind

theorem room_exo_swappable_llm_inv_never_1 (s : RoomExoSwappableLlmInput) :
    (((s.is_local_ollama == false) && (s.scrub_enabled == false)) && ((room_exo_swappable_llm_eval s).outbound_prompt_safe == true)) = false := by
  grind [room_exo_swappable_llm_eval]
```

</details>

<details>
<summary><strong>14. V3.7 Write-Path Provenance, Polarity Guard & Probation Salience</strong> — <code>VERIFIED</code> (<code>room-exo-v37-provenance-ledger</code>)</summary>

- **Summary:** Records origin_pointer (node @ #seq + tool), verbatim user/AI receipts, room-filterable cleared chat history, deterministic polarity/negation checks, and 0.45 probation salience cap.
- **Reason:** Stop hallucinated or negation-flipped AI summaries from silently inheriting high trust salience before matching raw source text or receiving human approval.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (85%) · **Origin:** `room-exo-swappable-llm @ #3 · build_penny_self_model_example`
- **Origin Verbatim Receipt:** *"Keep every Room tied to its origin_pointer and verbatim user/AI receipt, preserve cleared chat history by room_id, catch polarity flips (Always vs Never), and cap ungrounded AI drafts at 0.45 salience until grounded or approved."*
- **Contract:** IF `[outbound_prompt_safe, keyword_overlap_ok, polarity_mismatch, human_approved]` → DO `Gate promotion from PROBATION (0.45) to GROUNDED (0.72+) using keyword overlap, negation polarity guard, or human approval.` → THEN `[write_grounded_ok]`
- **Limitations:** Subtle semantic paraphrases beyond explicit negation keywords still benefit from human approval or optional 2nd-model checks.

**Formal STE Spec:**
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

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: 79cd5ab609453737)
structure RoomExoV37ProvenanceLedgerInput where
  outbound_prompt_safe : Bool
  keyword_overlap_ok : Bool
  polarity_mismatch : Bool
  human_approved : Bool
deriving DecidableEq, Repr

structure RoomExoV37ProvenanceLedgerOutput where
  write_grounded_ok : Bool
deriving DecidableEq, Repr

def room_exo_v37_provenance_ledger_eval (s : RoomExoV37ProvenanceLedgerInput) : RoomExoV37ProvenanceLedgerOutput :=
  {
  write_grounded_ok := if (s.outbound_prompt_safe == false) then false else if ((s.polarity_mismatch == true) && (s.human_approved == false)) then false else if ((s.keyword_overlap_ok == false) && (s.human_approved == false)) then false else if ((s.outbound_prompt_safe == true) && (s.human_approved == true)) then true else if ((((s.outbound_prompt_safe == true) && (s.keyword_overlap_ok == true)) && (s.polarity_mismatch == false)) && (s.human_approved == false)) then true else false
  }

theorem room_exo_v37_provenance_ledger_disjoint_write_grounded_ok_1_4 (s : RoomExoV37ProvenanceLedgerInput) :
    ((s.outbound_prompt_safe == false) && ((s.outbound_prompt_safe == true) && (s.human_approved == true))) = false := by
  grind

theorem room_exo_v37_provenance_ledger_disjoint_write_grounded_ok_1_5 (s : RoomExoV37ProvenanceLedgerInput) :
    ((s.outbound_prompt_safe == false) && ((((s.outbound_prompt_safe == true) && (s.keyword_overlap_ok == true)) && (s.polarity_mismatch == false)) && (s.human_approved == false))) = false := by
  grind

theorem room_exo_v37_provenance_ledger_disjoint_write_grounded_ok_2_4 (s : RoomExoV37ProvenanceLedgerInput) :
    (((s.polarity_mismatch == true) && (s.human_approved == false)) && ((s.outbound_prompt_safe == true) && (s.human_approved == true))) = false := by
  grind

theorem room_exo_v37_provenance_ledger_disjoint_write_grounded_ok_2_5 (s : RoomExoV37ProvenanceLedgerInput) :
    (((s.polarity_mismatch == true) && (s.human_approved == false)) && ((((s.outbound_prompt_safe == true) && (s.keyword_overlap_ok == true)) && (s.polarity_mismatch == false)) && (s.human_approved == false))) = false := by
  grind

theorem room_exo_v37_provenance_ledger_disjoint_write_grounded_ok_3_4 (s : RoomExoV37ProvenanceLedgerInput) :
    (((s.keyword_overlap_ok == false) && (s.human_approved == false)) && ((s.outbound_prompt_safe == true) && (s.human_approved == true))) = false := by
  grind

theorem room_exo_v37_provenance_ledger_disjoint_write_grounded_ok_3_5 (s : RoomExoV37ProvenanceLedgerInput) :
    (((s.keyword_overlap_ok == false) && (s.human_approved == false)) && ((((s.outbound_prompt_safe == true) && (s.keyword_overlap_ok == true)) && (s.polarity_mismatch == false)) && (s.human_approved == false))) = false := by
  grind

theorem room_exo_v37_provenance_ledger_inv_never_1 (s : RoomExoV37ProvenanceLedgerInput) :
    (((s.polarity_mismatch == true) && (s.human_approved == false)) && ((room_exo_v37_provenance_ledger_eval s).write_grounded_ok == true)) = false := by
  grind [room_exo_v37_provenance_ledger_eval]
```

</details>

<details>
<summary><strong>15. Universal Node Search, Relatedness Math, Min-Cut Split & 49 MCP Tools</strong> — <code>VERIFIED</code> (<code>room-exo-v37-search-mincut</code>)</summary>

- **Summary:** Provides weighted topic search (INV_2 snippet-only, INV_3 STALE hidden), 0-100% contract relatedness ranking, smart min-cut INV_4 splitting with sibling BRIDGES_TO edges, and 49 MCP tools.
- **Reason:** Keep large graphs fast and semantically coherent across engine, HTTP API, Console UI, and MCP agents without dumping raw transcripts or breaking topic boundaries.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (85%) · **Origin:** `room-exo-v37-provenance-ledger @ #4 · build_penny_self_model_example`
- **Origin Verbatim Receipt:** *"Allow any entity to search nodes and cleared chat by topic, compute 0-100% contract relatedness across nodes, cleave oversized rooms on semantic min-cut seams with sibling BRIDGES_TO edges, and expose penny_pull_chat_history, penny_search_rooms, and penny_get_related_rooms via MCP."*
- **Contract:** IF `[write_grounded_ok, is_stale_room, include_stale_requested]` → DO `Boost grounded matches in search ranking while suppressing STALE rooms unless explicitly requested.` → THEN `[search_rank_boosted]`
- **Limitations:** Pure-JS TF-IDF cosine runs offline; dense embedding_vector cosine is opt-in when external embeddings are attached.

**Formal STE Spec:**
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

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: 9acddb88ecc82348)
structure RoomExoV37SearchMincutInput where
  write_grounded_ok : Bool
  is_stale_room : Bool
  include_stale_requested : Bool
deriving DecidableEq, Repr

structure RoomExoV37SearchMincutOutput where
  search_rank_boosted : Bool
deriving DecidableEq, Repr

def room_exo_v37_search_mincut_eval (s : RoomExoV37SearchMincutInput) : RoomExoV37SearchMincutOutput :=
  {
  search_rank_boosted := if ((s.is_stale_room == true) && (s.include_stale_requested == false)) then false else if (s.write_grounded_ok == false) then false else if ((s.write_grounded_ok == true) && (s.is_stale_room == false)) then true else if (((s.write_grounded_ok == true) && (s.is_stale_room == true)) && (s.include_stale_requested == true)) then true else false
  }

theorem room_exo_v37_search_mincut_disjoint_search_rank_boosted_1_3 (s : RoomExoV37SearchMincutInput) :
    (((s.is_stale_room == true) && (s.include_stale_requested == false)) && ((s.write_grounded_ok == true) && (s.is_stale_room == false))) = false := by
  grind

theorem room_exo_v37_search_mincut_disjoint_search_rank_boosted_1_4 (s : RoomExoV37SearchMincutInput) :
    (((s.is_stale_room == true) && (s.include_stale_requested == false)) && (((s.write_grounded_ok == true) && (s.is_stale_room == true)) && (s.include_stale_requested == true))) = false := by
  grind

theorem room_exo_v37_search_mincut_disjoint_search_rank_boosted_2_3 (s : RoomExoV37SearchMincutInput) :
    ((s.write_grounded_ok == false) && ((s.write_grounded_ok == true) && (s.is_stale_room == false))) = false := by
  grind

theorem room_exo_v37_search_mincut_disjoint_search_rank_boosted_2_4 (s : RoomExoV37SearchMincutInput) :
    ((s.write_grounded_ok == false) && (((s.write_grounded_ok == true) && (s.is_stale_room == true)) && (s.include_stale_requested == true))) = false := by
  grind

theorem room_exo_v37_search_mincut_inv_never_1 (s : RoomExoV37SearchMincutInput) :
    (((s.is_stale_room == true) && (s.include_stale_requested == false)) && ((room_exo_v37_search_mincut_eval s).search_rank_boosted == true)) = false := by
  grind [room_exo_v37_search_mincut_eval]
```

</details>

<details>
<summary><strong>2. Lean 4 Pipeline, STE Back-Translation & Build Pass</strong> — <code>VERIFIED</code> (<code>room-exo-lean-conformance</code>)</summary>

- **Summary:** Formal STE -> Lean 4.37.0 compiler, room-method-ste-rulebook, proof-failure feedback, STE back-translation, zero-egress JS conformance, and honest 100% accuracy certification.
- **Reason:** Capture the exact multi-gate verification, conformance, and code-design chain that separates real Lean proofs from vacuous or drifting specs.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (92%) · **Origin:** `room-exo-engine-invariants · build_penny_self_model_example`
- **Origin Verbatim Receipt:** *"Formal STE -> Lean 4.37.0 compiler, room-method-ste-rulebook, proof-failure feedback, STE back-translation, zero-egress JS conformance, and honest 100% accuracy certification. — Capture the exact multi-gate verification, conformance, and code-design chain that separates real Lean proofs from vacuous or drifting specs."*

**Formal STE Spec:**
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

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: a27309720046352e)
inductive ImplStatus where
  | UNVERIFIED
  | FAILED
  | BOUNDARY_VERIFIED
  | EXHAUSTIVELY_VERIFIED
  | VERIFIED_BY_CONSTRUCTION
deriving DecidableEq, Repr

structure RoomExoLeanConformanceInput where
  tier0_ok : Bool
  lean_exit_code : Nat
  spec_hash_matches : Bool
  zero_egress_ok : Bool
  impl_status : ImplStatus
deriving DecidableEq, Repr

structure RoomExoLeanConformanceOutput where
  accuracy_100_certified : Bool
deriving DecidableEq, Repr

def room_exo_lean_conformance_eval (s : RoomExoLeanConformanceInput) : RoomExoLeanConformanceOutput :=
  {
  accuracy_100_certified := if ((s.tier0_ok == false) || (s.zero_egress_ok == false)) then false else if (((((s.tier0_ok == true) && (s.lean_exit_code == 0)) && (s.spec_hash_matches == true)) && (s.zero_egress_ok == true)) && ((s.impl_status == ImplStatus.VERIFIED_BY_CONSTRUCTION) || (s.impl_status == ImplStatus.EXHAUSTIVELY_VERIFIED))) then true else false
  }

theorem room_exo_lean_conformance_disjoint_accuracy_100_certified_1_2 (s : RoomExoLeanConformanceInput) :
    (((s.tier0_ok == false) || (s.zero_egress_ok == false)) && (((((s.tier0_ok == true) && (s.lean_exit_code == 0)) && (s.spec_hash_matches == true)) && (s.zero_egress_ok == true)) && ((s.impl_status == ImplStatus.VERIFIED_BY_CONSTRUCTION) || (s.impl_status == ImplStatus.EXHAUSTIVELY_VERIFIED)))) = false := by
  grind

theorem room_exo_lean_conformance_inv_never_1 (s : RoomExoLeanConformanceInput) :
    ((s.zero_egress_ok == false) && ((room_exo_lean_conformance_eval s).accuracy_100_certified == true)) = false := by
  grind [room_exo_lean_conformance_eval]

theorem room_exo_lean_conformance_inv_require_2 (s : RoomExoLeanConformanceInput) :
    (room_exo_lean_conformance_eval s).accuracy_100_certified = true -> (s.lean_exit_code == 0) = true := by
  grind [room_exo_lean_conformance_eval]

theorem room_exo_lean_conformance_inv_require_3 (s : RoomExoLeanConformanceInput) :
    (room_exo_lean_conformance_eval s).accuracy_100_certified = true -> (s.spec_hash_matches == true) = true := by
  grind [room_exo_lean_conformance_eval]

theorem room_exo_lean_conformance_no_fake_cert_on_failed_impl (s : RoomExoLeanConformanceInput) :
    ((! ((s.impl_status == ImplStatus.FAILED))) || (((room_exo_lean_conformance_eval s).accuracy_100_certified == false))) = true := by
  grind [room_exo_lean_conformance_eval]
```

</details>

<details>
<summary><strong>3. Node Backend Server, Auth & Static Serving (server.js)</strong> — <code>VERIFIED</code> (<code>room-exo-server-auth</code>)</summary>

- **Summary:** 2,478-line zero-dep Node HTTP server hosting both UIs, 3-tier auth, Gemini 404-cascade proxy, SSE /api/events, zero-egress /api/run-test sandbox, and PID-scoped atomic JSON writes.
- **Reason:** Document how HTTP routing, authentication, LLM proxying, and file persistence actually behave in server.js.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (90%) · **Origin:** `room-exo-codebase-root · build_penny_self_model_example`
- **Origin Verbatim Receipt:** *"2,478-line zero-dep Node HTTP server hosting both UIs, 3-tier auth, Gemini 404-cascade proxy, SSE /api/events, zero-egress /api/run-test sandbox, and PID-scoped atomic JSON writes. — Document how HTTP routing, authentication, LLM proxying, and file persistence actually behave in server.js."*

**Formal STE Spec:**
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

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: ee923c412880838f)
structure RoomExoServerAuthInput where
  request_authorized : Bool
  targets_live_runtime : Bool
  lean_binary_ready : Bool
deriving DecidableEq, Repr

structure RoomExoServerAuthOutput where
  allow_server_mutation : Bool
  lean_route_ready : Bool
deriving DecidableEq, Repr

def room_exo_server_auth_eval (s : RoomExoServerAuthInput) : RoomExoServerAuthOutput :=
  {
  allow_server_mutation := if ((s.request_authorized == false) || (s.targets_live_runtime == true)) then false else if ((s.request_authorized == true) && (s.targets_live_runtime == false)) then true else false,
  lean_route_ready := if (s.lean_binary_ready == true) then true else false
  }

theorem room_exo_server_auth_disjoint_allow_server_mutation_1_2 (s : RoomExoServerAuthInput) :
    (((s.request_authorized == false) || (s.targets_live_runtime == true)) && ((s.request_authorized == true) && (s.targets_live_runtime == false))) = false := by
  grind

theorem room_exo_server_auth_inv_never_1 (s : RoomExoServerAuthInput) :
    ((s.request_authorized == false) && ((room_exo_server_auth_eval s).allow_server_mutation == true)) = false := by
  grind [room_exo_server_auth_eval]

theorem room_exo_server_auth_inv_never_2 (s : RoomExoServerAuthInput) :
    ((s.targets_live_runtime == true) && ((room_exo_server_auth_eval s).allow_server_mutation == true)) = false := by
  grind [room_exo_server_auth_eval]

theorem room_exo_server_auth_inv_require_3 (s : RoomExoServerAuthInput) :
    (room_exo_server_auth_eval s).lean_route_ready = true -> (s.lean_binary_ready == true) = true := by
  grind [room_exo_server_auth_eval]
```

</details>

<details>
<summary><strong>4. Web Console UI & Terminal TUI/CLI (console.js, penny_cli.js)</strong> — <code>VERIFIED</code> (<code>room-exo-console-cli</code>)</summary>

- **Summary:** Dual client surfaces over exocortex_engine.js: browser /console (dual local/Firebase transport with per-user /users/$uid isolation, Clean Slate UI, 16 slash commands + 10 aliases) and ANSI TUI penn...
- **Reason:** Record exact capabilities and feature asymmetries between the browser /console and terminal CLI.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (88%) · **Origin:** `room-exo-server-auth · build_penny_self_model_example`
- **Origin Verbatim Receipt:** *"Dual client surfaces over exocortex_engine.js: browser /console (dual local/Firebase transport with per-user /users/$uid isolation, Clean Slate UI, 16 slash commands + 10 aliases) and ANSI TUI penn... — Record exact capabilities and feature asymmetries between the browser /console and terminal CLI."*

**Formal STE Spec:**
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

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: 15d33ea8845d1237)
inductive NavAction where
  | SCROLL_VIEWPORT
  | ENTER_ROOM
  | PIN_MESSAGE
deriving DecidableEq, Repr

structure RoomExoConsoleCliInput where
  nav_action : NavAction
  structural_change : Bool
deriving DecidableEq, Repr

structure RoomExoConsoleCliOutput where
  mutate_pinned_seqs : Bool
  recalculate_urgency_shift : Bool
deriving DecidableEq, Repr

def room_exo_console_cli_eval (s : RoomExoConsoleCliInput) : RoomExoConsoleCliOutput :=
  {
  mutate_pinned_seqs := if (s.nav_action == NavAction.PIN_MESSAGE) then true else if (s.nav_action == NavAction.SCROLL_VIEWPORT) then false else false,
  recalculate_urgency_shift := if (s.structural_change == true) then true else if ((s.nav_action == NavAction.ENTER_ROOM) && (s.structural_change == false)) then false else false
  }

theorem room_exo_console_cli_disjoint_mutate_pinned_seqs_1_2 (s : RoomExoConsoleCliInput) :
    ((s.nav_action == NavAction.PIN_MESSAGE) && (s.nav_action == NavAction.SCROLL_VIEWPORT)) = false := by
  grind

theorem room_exo_console_cli_disjoint_recalculate_urgency_shift_1_2 (s : RoomExoConsoleCliInput) :
    ((s.structural_change == true) && ((s.nav_action == NavAction.ENTER_ROOM) && (s.structural_change == false))) = false := by
  grind

theorem room_exo_console_cli_inv_never_1 (s : RoomExoConsoleCliInput) :
    ((s.nav_action == NavAction.SCROLL_VIEWPORT) && ((room_exo_console_cli_eval s).mutate_pinned_seqs == true)) = false := by
  grind [room_exo_console_cli_eval]

theorem room_exo_console_cli_inv_never_2 (s : RoomExoConsoleCliInput) :
    (((s.nav_action == NavAction.ENTER_ROOM) && (s.structural_change == false)) && ((room_exo_console_cli_eval s).recalculate_urgency_shift == true)) = false := by
  grind [room_exo_console_cli_eval]
```

</details>

<details>
<summary><strong>5. Cloud Mailbox Worker & Agent MCP Bridge (pc_worker.js, penny-mcp)</strong> — <code>VERIFIED</code> (<code>room-exo-cloud-worker-mcp</code>)</summary>

- **Summary:** pc_worker.js bridges Firebase RTDB cloud jobs & 15s console LWW sync to local PC; penny-mcp/server.js exposes 30 stdio JSON-RPC tools with live /api/console/notify SSE/RTDB push.
- **Reason:** Document how remote cloud actions and AI-agent MCP calls reach local state and Lean 4.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (90%) · **Origin:** `room-exo-server-auth · build_penny_self_model_example`
- **Origin Verbatim Receipt:** *"pc_worker.js bridges Firebase RTDB cloud jobs & 15s console LWW sync to local PC; penny-mcp/server.js exposes 30 stdio JSON-RPC tools with live /api/console/notify SSE/RTDB push. — Document how remote cloud actions and AI-agent MCP calls reach local state and Lean 4."*

**Formal STE Spec:**
```text
INPUT embedded_worker_running : Bool
INPUT worker_auth_present : Bool
OUTPUT allow_standalone_worker : Bool DEFAULT false
FORBID allow_standalone_worker WHEN embedded_worker_running IS true
WHEN embedded_worker_running IS false AND worker_auth_present IS true THEN allow_standalone_worker MUST BE true
NEVER embedded_worker_running IS true AND allow_standalone_worker IS true
REQUIRE worker_auth_present IS true FOR allow_standalone_worker IS true
```

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: c0e04369efd0da5a)
structure RoomExoCloudWorkerMcpInput where
  embedded_worker_running : Bool
  worker_auth_present : Bool
deriving DecidableEq, Repr

structure RoomExoCloudWorkerMcpOutput where
  allow_standalone_worker : Bool
deriving DecidableEq, Repr

def room_exo_cloud_worker_mcp_eval (s : RoomExoCloudWorkerMcpInput) : RoomExoCloudWorkerMcpOutput :=
  {
  allow_standalone_worker := if (s.embedded_worker_running == true) then false else if ((s.embedded_worker_running == false) && (s.worker_auth_present == true)) then true else false
  }

theorem room_exo_cloud_worker_mcp_disjoint_allow_standalone_worker_1_2 (s : RoomExoCloudWorkerMcpInput) :
    ((s.embedded_worker_running == true) && ((s.embedded_worker_running == false) && (s.worker_auth_present == true))) = false := by
  grind

theorem room_exo_cloud_worker_mcp_inv_never_1 (s : RoomExoCloudWorkerMcpInput) :
    ((s.embedded_worker_running == true) && ((room_exo_cloud_worker_mcp_eval s).allow_standalone_worker == true)) = false := by
  grind [room_exo_cloud_worker_mcp_eval]

theorem room_exo_cloud_worker_mcp_inv_require_2 (s : RoomExoCloudWorkerMcpInput) :
    (room_exo_cloud_worker_mcp_eval s).allow_standalone_worker = true -> (s.worker_auth_present == true) = true := by
  grind [room_exo_cloud_worker_mcp_eval]
```

</details>

<details>
<summary><strong>6. Visual Exocortex App (index.html, app.js -> Console Bridge)</strong> — <code>VERIFIED</code> (<code>room-exo-visual-app</code>)</summary>

- **Summary:** 3-Window Visual App (index.html 428 lines + app.js 19,712 lines) bridged onto exocortex_engine.js, /api/console/*, real /api/lean/verify + STE back-translation, and per-user /users/$uid RTDB isolat...
- **Reason:** Explain how the 3-window visual app bridges onto exocortex_console.json, real Lean 4, and per-user cloud sync.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (88%) · **Origin:** `room-exo-codebase-root · build_penny_self_model_example`
- **Origin Verbatim Receipt:** *"3-Window Visual App (index.html 428 lines + app.js 19,712 lines) bridged onto exocortex_engine.js, /api/console/*, real /api/lean/verify + STE back-translation, and per-user /users/$uid RTDB isolat... — Explain how the 3-window visual app bridges onto exocortex_console.json, real Lean 4, and per-user cloud sync."*

**Formal STE Spec:**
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

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: b5feefd50b0b17eb)
structure RoomExoVisualAppInput where
  focus_snapshotted : Bool
  focus_restored : Bool
  user_clicked_new_room : Bool
deriving DecidableEq, Repr

structure RoomExoVisualAppOutput where
  ingest_focus_safe : Bool
deriving DecidableEq, Repr

def room_exo_visual_app_eval (s : RoomExoVisualAppInput) : RoomExoVisualAppOutput :=
  {
  ingest_focus_safe := if ((s.focus_snapshotted == false) || (s.focus_restored == false)) then false else if ((s.focus_snapshotted == true) && (s.focus_restored == true)) then true else false
  }

theorem room_exo_visual_app_disjoint_ingest_focus_safe_1_2 (s : RoomExoVisualAppInput) :
    (((s.focus_snapshotted == false) || (s.focus_restored == false)) && ((s.focus_snapshotted == true) && (s.focus_restored == true))) = false := by
  grind

theorem room_exo_visual_app_inv_never_1 (s : RoomExoVisualAppInput) :
    ((s.focus_snapshotted == false) && ((room_exo_visual_app_eval s).ingest_focus_safe == true)) = false := by
  grind [room_exo_visual_app_eval]

theorem room_exo_visual_app_inv_require_2 (s : RoomExoVisualAppInput) :
    (room_exo_visual_app_eval s).ingest_focus_safe = true -> (s.focus_restored == true) = true := by
  grind [room_exo_visual_app_eval]

theorem room_exo_visual_app_click_does_not_bypass_snapshot (s : RoomExoVisualAppInput) :
    ((! (((s.user_clicked_new_room == true) && (s.focus_snapshotted == false)))) || (((room_exo_visual_app_eval s).ingest_focus_safe == false))) = true := by
  grind [room_exo_visual_app_eval]
```

</details>

<details>
<summary><strong>7. QA Harness, Seed Scripts & Deployment (tests/, scripts/, Firebase)</strong> — <code>VERIFIED</code> (<code>room-exo-qa-deploy</code>)</summary>

- **Summary:** 13-suite automated QA harness (tests/run_all.js, 1,895 lines, 48 checks), Vault showcase, idempotent seed scripts, and Firebase Hosting + per-user RTDB rules.
- **Reason:** Document how automated verification, fuzzing, seed scripts, and Firebase deployment operate.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (85%) · **Origin:** `room-exo-engine-invariants · build_penny_self_model_example`
- **Origin Verbatim Receipt:** *"13-suite automated QA harness (tests/run_all.js, 1,895 lines, 48 checks), Vault showcase, idempotent seed scripts, and Firebase Hosting + per-user RTDB rules. — Document how automated verification, fuzzing, seed scripts, and Firebase deployment operate."*

**Formal STE Spec:**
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

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: 6a7eba08bc638589)
structure RoomExoQaDeployInput where
  qa_failed_count : Nat
  orphan_count : Nat
  public_synced : Bool
deriving DecidableEq, Repr

structure RoomExoQaDeployOutput where
  release_ready : Bool
deriving DecidableEq, Repr

def room_exo_qa_deploy_eval (s : RoomExoQaDeployInput) : RoomExoQaDeployOutput :=
  {
  release_ready := if (s.public_synced == false) then false else if (((s.public_synced == true) && (s.qa_failed_count == 0)) && (s.orphan_count == 0)) then true else false
  }

theorem room_exo_qa_deploy_disjoint_release_ready_1_2 (s : RoomExoQaDeployInput) :
    ((s.public_synced == false) && (((s.public_synced == true) && (s.qa_failed_count == 0)) && (s.orphan_count == 0))) = false := by
  grind

theorem room_exo_qa_deploy_inv_require_1 (s : RoomExoQaDeployInput) :
    (room_exo_qa_deploy_eval s).release_ready = true -> (s.qa_failed_count == 0) = true := by
  grind [room_exo_qa_deploy_eval]

theorem room_exo_qa_deploy_inv_require_2 (s : RoomExoQaDeployInput) :
    (room_exo_qa_deploy_eval s).release_ready = true -> (s.orphan_count == 0) = true := by
  grind [room_exo_qa_deploy_eval]

theorem room_exo_qa_deploy_inv_never_3 (s : RoomExoQaDeployInput) :
    ((s.public_synced == false) && ((room_exo_qa_deploy_eval s).release_ready == true)) = false := by
  grind [room_exo_qa_deploy_eval]
```

</details>

<details>
<summary><strong>8. [RESOLVED] Friendly Visual App Bridged onto Real Brain</strong> — <code>VERIFIED</code> (<code>room-exo-clash-dual-store</code>)</summary>

- **Summary:** Resolved (2026-12-15): Visual App (index.html + app.js) bridged onto exocortex_engine.js, /api/console/*, real /api/lean/verify + STE back-translation, and per-user /users/$uid RTDB isolation.
- **Reason:** Record the settled architectural decision and shipped bridge connecting the friendly Visual App to the real Console brain and real Lean 4 verifier.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (96%) · **Origin:** `room-exo-codebase-root · build_penny_self_model_example`
- **Origin Verbatim Receipt:** *"Resolved (2026-12-15): Visual App (index.html + app.js) bridged onto exocortex_engine.js, /api/console/*, real /api/lean/verify + STE back-translation, and per-user /users/$uid RTDB isolation. — Record the settled architectural decision and shipped bridge connecting the friendly Visual App to the real Console brain and real Lean 4 verifier."*

**Formal STE Spec:**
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

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: 31e33fae4afcfffc)
structure RoomExoClashDualStoreInput where
  real_lean_receipt : Bool
  regex_only_check : Bool
  per_user_rtdb_isolated : Bool
deriving DecidableEq, Repr

structure RoomExoClashDualStoreOutput where
  show_verified_badge : Bool
  allow_friend_cloud_sync : Bool
deriving DecidableEq, Repr

def room_exo_clash_dual_store_eval (s : RoomExoClashDualStoreInput) : RoomExoClashDualStoreOutput :=
  {
  show_verified_badge := if ((s.regex_only_check == true) || (s.real_lean_receipt == false)) then false else if ((s.real_lean_receipt == true) && (s.regex_only_check == false)) then true else false,
  allow_friend_cloud_sync := if (s.per_user_rtdb_isolated == true) then true else false
  }

theorem room_exo_clash_dual_store_disjoint_show_verified_badge_1_2 (s : RoomExoClashDualStoreInput) :
    (((s.regex_only_check == true) || (s.real_lean_receipt == false)) && ((s.real_lean_receipt == true) && (s.regex_only_check == false))) = false := by
  grind

theorem room_exo_clash_dual_store_inv_never_1 (s : RoomExoClashDualStoreInput) :
    ((s.regex_only_check == true) && ((room_exo_clash_dual_store_eval s).show_verified_badge == true)) = false := by
  grind [room_exo_clash_dual_store_eval]

theorem room_exo_clash_dual_store_inv_require_2 (s : RoomExoClashDualStoreInput) :
    (room_exo_clash_dual_store_eval s).show_verified_badge = true -> (s.real_lean_receipt == true) = true := by
  grind [room_exo_clash_dual_store_eval]

theorem room_exo_clash_dual_store_inv_require_3 (s : RoomExoClashDualStoreInput) :
    (room_exo_clash_dual_store_eval s).allow_friend_cloud_sync = true -> (s.per_user_rtdb_isolated == true) = true := by
  grind [room_exo_clash_dual_store_eval]
```

</details>

<details>
<summary><strong>9. [RESOLVED] Sync Races, Per-User RTDB & Zero-Egress Sandbox</strong> — <code>VERIFIED</code> (<code>room-exo-clash-sync-security</code>)</summary>

- **Summary:** Resolved (2026-12-15): POST /api/run-test sandboxed via runZeroEgressSandbox, PID/timestamp atomic writes added, hardcoded keys scrubbed, per-user /users/$uid RTDB isolation added, and clash edge r...
- **Reason:** Record security and sync hardening completion across server, CLI, Console, Visual App, and RTDB rules.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (94%) · **Origin:** `room-exo-codebase-root · build_penny_self_model_example`
- **Origin Verbatim Receipt:** *"Resolved (2026-12-15): POST /api/run-test sandboxed via runZeroEgressSandbox, PID/timestamp atomic writes added, hardcoded keys scrubbed, per-user /users/$uid RTDB isolation added, and clash edge r... — Record security and sync hardening completion across server, CLI, Console, Visual App, and RTDB rules."*

**Formal STE Spec:**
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

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: 7d217f959a0ac5a7)
structure RoomExoClashSyncSecurityInput where
  sandbox_zero_egress : Bool
  atomic_pid_write : Bool
  hardcoded_key_present : Bool
deriving DecidableEq, Repr

structure RoomExoClashSyncSecurityOutput where
  security_hardening_ok : Bool
deriving DecidableEq, Repr

def room_exo_clash_sync_security_eval (s : RoomExoClashSyncSecurityInput) : RoomExoClashSyncSecurityOutput :=
  {
  security_hardening_ok := if (s.hardcoded_key_present == true) then false else if (((s.sandbox_zero_egress == true) && (s.atomic_pid_write == true)) && (s.hardcoded_key_present == false)) then true else false
  }

theorem room_exo_clash_sync_security_disjoint_security_hardening_ok_1_2 (s : RoomExoClashSyncSecurityInput) :
    ((s.hardcoded_key_present == true) && (((s.sandbox_zero_egress == true) && (s.atomic_pid_write == true)) && (s.hardcoded_key_present == false))) = false := by
  grind

theorem room_exo_clash_sync_security_inv_never_1 (s : RoomExoClashSyncSecurityInput) :
    ((s.hardcoded_key_present == true) && ((room_exo_clash_sync_security_eval s).security_hardening_ok == true)) = false := by
  grind [room_exo_clash_sync_security_eval]

theorem room_exo_clash_sync_security_inv_require_2 (s : RoomExoClashSyncSecurityInput) :
    (room_exo_clash_sync_security_eval s).security_hardening_ok = true -> ((s.sandbox_zero_egress == true) && (s.atomic_pid_write == true)) = true := by
  grind [room_exo_clash_sync_security_eval]
```

</details>

<details>
<summary><strong>Leaf: 6+9 Emotion Diagnostics, Cycle Guard & 5 Lenses</strong> — <code>VERIFIED</code> (<code>room-exo-leaf-emotion-diagnostics</code>)</summary>

- **Summary:** exocortex_engine.js diagnostic scoring (lexicalSteFidelityPct, lexicalGoalContainmentPct, computeRoomDiagnostics), SUPPORTS/BRIDGES_TO cycle-free graph builder, and 5 Emotion Lenses.
- **Reason:** Model the deterministic 6+9 Emotion Pillar math and cycle-safe dependency graph as a verified leaf module.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (85%) · **Origin:** `room-exo-emotion-compass · build_penny_self_model_example`
- **Origin Verbatim Receipt:** *"exocortex_engine.js diagnostic scoring (lexicalSteFidelityPct, lexicalGoalContainmentPct, computeRoomDiagnostics), SUPPORTS/BRIDGES_TO cycle-free graph builder, and 5 Emotion Lenses. — Model the deterministic 6+9 Emotion Pillar math and cycle-safe dependency graph as a verified leaf module."*
- **Contract:** IF `[cycle_backedge_skipped, upstream_ready, freshness_ok, human_signed]` → DO `Compute cycle-free dependency graph and deterministic Emotion Lens assignment` → THEN `[lens_assignment_valid, cycle_free]`

**Formal STE Spec:**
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

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: 6942a07830ebdabe)
structure RoomExoLeafEmotionDiagnosticInput where
  cycle_backedge_skipped : Bool
  upstream_ready : Bool
  freshness_ok : Bool
  human_signed : Bool
deriving DecidableEq, Repr

structure RoomExoLeafEmotionDiagnosticOutput where
  cycle_free : Bool
  lens_assignment_valid : Bool
deriving DecidableEq, Repr

def room_exo_leaf_emotion_diagnostic_eval (s : RoomExoLeafEmotionDiagnosticInput) : RoomExoLeafEmotionDiagnosticOutput :=
  {
  cycle_free := if (s.cycle_backedge_skipped == false) then false else if (s.cycle_backedge_skipped == true) then true else false,
  lens_assignment_valid := if (s.cycle_backedge_skipped == false) then false else if ((((s.cycle_backedge_skipped == true) && (s.upstream_ready == true)) && (s.freshness_ok == true)) && (s.human_signed == true)) then true else false
  }

theorem room_exo_leaf_emotion_diagnostic_disjoint_cycle_free_1_2 (s : RoomExoLeafEmotionDiagnosticInput) :
    ((s.cycle_backedge_skipped == false) && (s.cycle_backedge_skipped == true)) = false := by
  grind

theorem room_exo_leaf_emotion_diagnostic_disjoint_lens_assignment_valid_ (s : RoomExoLeafEmotionDiagnosticInput) :
    ((s.cycle_backedge_skipped == false) && ((((s.cycle_backedge_skipped == true) && (s.upstream_ready == true)) && (s.freshness_ok == true)) && (s.human_signed == true))) = false := by
  grind

theorem room_exo_leaf_emotion_diagnostic_inv_never_1 (s : RoomExoLeafEmotionDiagnosticInput) :
    ((s.cycle_backedge_skipped == false) && ((room_exo_leaf_emotion_diagnostic_eval s).cycle_free == true)) = false := by
  grind [room_exo_leaf_emotion_diagnostic_eval]

theorem room_exo_leaf_emotion_diagnostic_inv_require_2 (s : RoomExoLeafEmotionDiagnosticInput) :
    (room_exo_leaf_emotion_diagnostic_eval s).lens_assignment_valid = true -> (s.upstream_ready == true) = true := by
  grind [room_exo_leaf_emotion_diagnostic_eval]
```

</details>

<details>
<summary><strong>Leaf: Atomic JSON & Console State I/O</strong> — <code>VERIFIED</code> (<code>room-exo-leaf-io-atomic-state</code>)</summary>

- **Summary:** Consolidates writeJsonAtomic, readConsoleStateSafe, writeConsoleStateSafe, readLocalConsoleState, writeLocalConsoleState.
- **Reason:** Single canonical atomic temp-write + renameSync state-file helper replacing 4 duplicated copies.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (85%) · **Origin:** `room-exo-server-auth · build_penny_self_model_example`
- **Origin Verbatim Receipt:** *"Consolidates writeJsonAtomic, readConsoleStateSafe, writeConsoleStateSafe, readLocalConsoleState, writeLocalConsoleState. — Single canonical atomic temp-write + renameSync state-file helper replacing 4 duplicated copies."*

**Formal STE Spec:**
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

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: a1916a256365daae)
structure RoomExoLeafIoAtomicStateInput where
  temp_write_ok : Bool
  rename_ok : Bool
deriving DecidableEq, Repr

structure RoomExoLeafIoAtomicStateOutput where
  commit_state : Bool
  cleanup_temp : Bool
deriving DecidableEq, Repr

def room_exo_leaf_io_atomic_state_eval (s : RoomExoLeafIoAtomicStateInput) : RoomExoLeafIoAtomicStateOutput :=
  {
  commit_state := if (s.temp_write_ok == false) then false else if (s.rename_ok == false) then false else if ((s.temp_write_ok == true) && (s.rename_ok == true)) then true else false,
  cleanup_temp := if ((s.temp_write_ok == false) || (s.rename_ok == false)) then true else false
  }

theorem room_exo_leaf_io_atomic_state_disjoint_commit_state_1_3 (s : RoomExoLeafIoAtomicStateInput) :
    ((s.temp_write_ok == false) && ((s.temp_write_ok == true) && (s.rename_ok == true))) = false := by
  grind

theorem room_exo_leaf_io_atomic_state_disjoint_commit_state_2_3 (s : RoomExoLeafIoAtomicStateInput) :
    ((s.rename_ok == false) && ((s.temp_write_ok == true) && (s.rename_ok == true))) = false := by
  grind

theorem room_exo_leaf_io_atomic_state_atomic_commit_safe (s : RoomExoLeafIoAtomicStateInput) :
    ((! (((room_exo_leaf_io_atomic_state_eval s).commit_state == true))) || ((s.temp_write_ok == true))) = true := by
  grind [room_exo_leaf_io_atomic_state_eval]
```

</details>

<details>
<summary><strong>Leaf: Benchmark Routing Gates (Entailment & Static-Agg STALE)</strong> — <code>VERIFIED</code> (<code>room-exo-leaf-benchmark-routing-gates</code>)</summary>

- **Summary:** classifyEntailmentReasoningMode (ERR_NON_MONOTONIC_DEFERRED) and classifyMemoryQueryMode (ERR_STALE_STATIC_AGGREGATION_GUARD) across exocortex_engine.js and 41-tool penny-mcp/server.js.
- **Reason:** Protect non-monotonic default reasoning and static counting memory queries from lossy tool routing.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (85%) · **Origin:** `room-exo-locked-lean-abduction-gates · build_penny_self_model_example`
- **Origin Verbatim Receipt:** *"classifyEntailmentReasoningMode (ERR_NON_MONOTONIC_DEFERRED) and classifyMemoryQueryMode (ERR_STALE_STATIC_AGGREGATION_GUARD) across exocortex_engine.js and 41-tool penny-mcp/server.js. — Protect non-monotonic default reasoning and static counting memory queries from lossy tool routing."*
- **Contract:** IF `[is_non_monotonic_default, is_static_counting_query, update_signal_present]` → DO `Gate classical entailment and STALE suppression based on reasoning and memory query mode` → THEN `[run_classical_entailment, apply_stale_suppression]`

**Formal STE Spec:**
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

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: e4392f742428c62e)
structure RoomExoLeafBenchmarkRoutingInput where
  is_non_monotonic_default : Bool
  is_static_counting_query : Bool
  update_signal_present : Bool
deriving DecidableEq, Repr

structure RoomExoLeafBenchmarkRoutingOutput where
  run_classical_entailment : Bool
  apply_stale_suppression : Bool
deriving DecidableEq, Repr

def room_exo_leaf_benchmark_routing__eval (s : RoomExoLeafBenchmarkRoutingInput) : RoomExoLeafBenchmarkRoutingOutput :=
  {
  run_classical_entailment := if (s.is_non_monotonic_default == true) then false else if (s.is_non_monotonic_default == false) then true else false,
  apply_stale_suppression := if ((s.is_static_counting_query == true) && (s.update_signal_present == false)) then false else if (s.update_signal_present == true) then true else false
  }

theorem room_exo_leaf_benchmark_routing_disjoint_run_classical_entailmen (s : RoomExoLeafBenchmarkRoutingInput) :
    ((s.is_non_monotonic_default == true) && (s.is_non_monotonic_default == false)) = false := by
  grind

theorem room_exo_leaf_benchmark_routing_disjoint_apply_stale_suppression (s : RoomExoLeafBenchmarkRoutingInput) :
    (((s.is_static_counting_query == true) && (s.update_signal_present == false)) && (s.update_signal_present == true)) = false := by
  grind

theorem room_exo_leaf_benchmark_routing_inv_never_1 (s : RoomExoLeafBenchmarkRoutingInput) :
    ((s.is_non_monotonic_default == true) && ((room_exo_leaf_benchmark_routing__eval s).run_classical_entailment == true)) = false := by
  grind [room_exo_leaf_benchmark_routing__eval]

theorem room_exo_leaf_benchmark_routing_inv_never_2 (s : RoomExoLeafBenchmarkRoutingInput) :
    (((s.is_static_counting_query == true) && (s.update_signal_present == false)) && ((room_exo_leaf_benchmark_routing__eval s).apply_stale_suppression == true)) = false := by
  grind [room_exo_leaf_benchmark_routing__eval]
```

</details>

<details>
<summary><strong>Leaf: Focus Compass UI & Diagnostics API Parity</strong> — <code>VERIFIED</code> (<code>room-exo-leaf-focus-compass-ui</code>)</summary>

- **Summary:** server.js GET /api/console/diagnostics endpoint plus console.html/console.js/console.css Focus Compass 2D scatter SVG, 5 lens pills, and sortable 15-column table (mirrored to public/).
- **Reason:** Verify the human-facing Focus Compass surface stays synced with root/public parity and valid diagnostics payloads.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (85%) · **Origin:** `room-exo-emotion-compass · build_penny_self_model_example`
- **Origin Verbatim Receipt:** *"server.js GET /api/console/diagnostics endpoint plus console.html/console.js/console.css Focus Compass 2D scatter SVG, 5 lens pills, and sortable 15-column table (mirrored to public/). — Verify the human-facing Focus Compass surface stays synced with root/public parity and valid diagnostics payloads."*
- **Contract:** IF `[public_mirror_synced, diagnostics_payload_valid, lens_filter_known]` → DO `Render Focus Compass 2D scatter SVG, 5 lens pills, and sortable 15-column diagnostics table` → THEN `[render_focus_compass]`

**Formal STE Spec:**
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

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: 137ea034a60f38ad)
structure RoomExoLeafFocusCompassUiInput where
  public_mirror_synced : Bool
  diagnostics_payload_valid : Bool
  lens_filter_known : Bool
deriving DecidableEq, Repr

structure RoomExoLeafFocusCompassUiOutput where
  render_focus_compass : Bool
deriving DecidableEq, Repr

def room_exo_leaf_focus_compass_ui_eval (s : RoomExoLeafFocusCompassUiInput) : RoomExoLeafFocusCompassUiOutput :=
  {
  render_focus_compass := if (((s.public_mirror_synced == false) || (s.diagnostics_payload_valid == false)) || (s.lens_filter_known == false)) then false else if (((s.public_mirror_synced == true) && (s.diagnostics_payload_valid == true)) && (s.lens_filter_known == true)) then true else false
  }

theorem room_exo_leaf_focus_compass_ui_disjoint_render_focus_compass_1_2 (s : RoomExoLeafFocusCompassUiInput) :
    ((((s.public_mirror_synced == false) || (s.diagnostics_payload_valid == false)) || (s.lens_filter_known == false)) && (((s.public_mirror_synced == true) && (s.diagnostics_payload_valid == true)) && (s.lens_filter_known == true))) = false := by
  grind

theorem room_exo_leaf_focus_compass_ui_inv_never_1 (s : RoomExoLeafFocusCompassUiInput) :
    ((s.diagnostics_payload_valid == false) && ((room_exo_leaf_focus_compass_ui_eval s).render_focus_compass == true)) = false := by
  grind [room_exo_leaf_focus_compass_ui_eval]

theorem room_exo_leaf_focus_compass_ui_inv_require_2 (s : RoomExoLeafFocusCompassUiInput) :
    (room_exo_leaf_focus_compass_ui_eval s).render_focus_compass = true -> (s.public_mirror_synced == true) = true := by
  grind [room_exo_leaf_focus_compass_ui_eval]
```

</details>

<details>
<summary><strong>Leaf: Lean 4 Async Binary Discovery</strong> — <code>VERIFIED</code> (<code>room-exo-leaf-lean-discovery-server</code>)</summary>

- **Summary:** Single source of truth for discovering local Lean 4 toolchain async.
- **Reason:** Single source of truth for discovering local Lean 4 toolchain async.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (85%) · **Origin:** `room-exo-lean-conformance · build_penny_self_model_example`
- **Origin Verbatim Receipt:** *"Single source of truth for discovering local Lean 4 toolchain async. — Single source of truth for discovering local Lean 4 toolchain async."*
- **Contract:** IF `[LEAN_BIN or ~/.elan]` → DO `discover direct Lean 4 binary async` → THEN `[findLocalLeanBinaryAsync]`

**Formal STE Spec:**
```text
INPUT has_direct_toolchain : Bool AS "Direct installed Lean 4 toolchain exists"
INPUT has_elan_shim : Bool AS "Fallback elan shim exists"
OUTPUT runner_found : Bool DEFAULT false AS "Lean 4 binary located"
WHEN has_direct_toolchain IS true OR has_elan_shim IS true THEN runner_found MUST BE true
NEVER has_direct_toolchain IS false AND has_elan_shim IS false AND runner_found IS true
```

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: 6d0f8ac6207e1cfb)
structure RoomExoLeafLeanDiscoverySerInput where
  has_direct_toolchain : Bool
  has_elan_shim : Bool
deriving DecidableEq, Repr

structure RoomExoLeafLeanDiscoverySerOutput where
  runner_found : Bool
deriving DecidableEq, Repr

def room_exo_leaf_lean_discovery_ser_eval (s : RoomExoLeafLeanDiscoverySerInput) : RoomExoLeafLeanDiscoverySerOutput :=
  {
  runner_found := if ((s.has_direct_toolchain == true) || (s.has_elan_shim == true)) then true else false
  }

theorem room_exo_leaf_lean_discovery_ser_inv_never_1 (s : RoomExoLeafLeanDiscoverySerInput) :
    (((s.has_direct_toolchain == false) && (s.has_elan_shim == false)) && ((room_exo_leaf_lean_discovery_ser_eval s).runner_found == true)) = false := by
  grind [room_exo_leaf_lean_discovery_ser_eval]
```

</details>

<details>
<summary><strong>Leaf: Locked Lean Column, Abduction & SUPERSEDES Audit</strong> — <code>VERIFIED</code> (<code>room-exo-leaf-locked-lean-abduction</code>)</summary>

- **Summary:** ERR_LOCKED_LEAN_COLUMN write guard, core_goal/node_goal/intention/ste column APIs, non-destructive Peircean abduction supersession, and appendRoomAudit columns.
- **Reason:** Isolate proof-cheating prevention and non-destructive abductive history tracking as a formally verified leaf.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (85%) · **Origin:** `room-exo-locked-lean-abduction-gates · build_penny_self_model_example`
- **Origin Verbatim Receipt:** *"ERR_LOCKED_LEAN_COLUMN write guard, core_goal/node_goal/intention/ste column APIs, non-destructive Peircean abduction supersession, and appendRoomAudit columns. — Isolate proof-cheating prevention and non-destructive abductive history tracking as a formally verified leaf."*
- **Contract:** IF `[caller_is_chat_ai, target_is_lean_column, hypothesis_superseded, audit_recorded]` → DO `Enforce Locked Lean Column protection and preserve non-destructive abduction audit history` → THEN `[allow_column_write, preserve_abduction_history]`

**Formal STE Spec:**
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

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: b4f363430c2dc345)
structure RoomExoLeafLockedLeanAbductInput where
  caller_is_chat_ai : Bool
  target_is_lean_column : Bool
  hypothesis_superseded : Bool
  audit_recorded : Bool
deriving DecidableEq, Repr

structure RoomExoLeafLockedLeanAbductOutput where
  allow_column_write : Bool
  preserve_abduction_history : Bool
deriving DecidableEq, Repr

def room_exo_leaf_locked_lean_abduct_eval (s : RoomExoLeafLockedLeanAbductInput) : RoomExoLeafLockedLeanAbductOutput :=
  {
  allow_column_write := if ((s.caller_is_chat_ai == true) && (s.target_is_lean_column == true)) then false else if ((s.caller_is_chat_ai == false) || (s.target_is_lean_column == false)) then true else false,
  preserve_abduction_history := if (s.audit_recorded == false) then false else if ((s.hypothesis_superseded == true) && (s.audit_recorded == true)) then true else false
  }

theorem room_exo_leaf_locked_lean_abduct_disjoint_allow_column_write_1_2 (s : RoomExoLeafLockedLeanAbductInput) :
    (((s.caller_is_chat_ai == true) && (s.target_is_lean_column == true)) && ((s.caller_is_chat_ai == false) || (s.target_is_lean_column == false))) = false := by
  grind

theorem room_exo_leaf_locked_lean_abduct_disjoint_preserve_abduction_his (s : RoomExoLeafLockedLeanAbductInput) :
    ((s.audit_recorded == false) && ((s.hypothesis_superseded == true) && (s.audit_recorded == true))) = false := by
  grind

theorem room_exo_leaf_locked_lean_abduct_inv_never_1 (s : RoomExoLeafLockedLeanAbductInput) :
    (((s.caller_is_chat_ai == true) && (s.target_is_lean_column == true)) && ((room_exo_leaf_locked_lean_abduct_eval s).allow_column_write == true)) = false := by
  grind [room_exo_leaf_locked_lean_abduct_eval]

theorem room_exo_leaf_locked_lean_abduct_inv_require_2 (s : RoomExoLeafLockedLeanAbductInput) :
    (room_exo_leaf_locked_lean_abduct_eval s).preserve_abduction_history = true -> (s.audit_recorded == true) = true := by
  grind [room_exo_leaf_locked_lean_abduct_eval]
```

</details>

<details>
<summary><strong>Leaf: SHA-256 Lean Proof Cache (LRU)</strong> — <code>VERIFIED</code> (<code>room-exo-leaf-lean-cache</code>)</summary>

- **Summary:** Avoid recompiling identical Lean 4 proofs (returns in ~0ms on cache hit).
- **Reason:** Avoid recompiling identical Lean 4 proofs (returns in ~0ms on cache hit).
- **Grounding & Salience:** `VERIFIED_GROUNDED` (85%) · **Origin:** `room-exo-lean-conformance · build_penny_self_model_example`
- **Origin Verbatim Receipt:** *"Avoid recompiling identical Lean 4 proofs (returns in ~0ms on cache hit). — Avoid recompiling identical Lean 4 proofs (returns in ~0ms on cache hit)."*
- **Contract:** IF `[leanCode, leanVersion]` → DO `LRU cache verified Lean 4 results by SHA-256` → THEN `[getLeanCacheKey, getCachedLeanResult, setCachedLeanResult]`

**Formal STE Spec:**
```text
INPUT cache_hit : Bool AS "Identical proof already compiled and passed"
INPUT bypass_cache : Bool AS "Caller forced a fresh compile"
OUTPUT reuse_cached_result : Bool DEFAULT false AS "Skip Lean process and reuse cached pass"
FORBID reuse_cached_result WHEN bypass_cache IS true OR cache_hit IS false
WHEN cache_hit IS true AND bypass_cache IS false THEN reuse_cached_result MUST BE true
NEVER bypass_cache IS true AND reuse_cached_result IS true
```

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: 996ad84fb1536cc0)
structure RoomExoLeafLeanCacheInput where
  cache_hit : Bool
  bypass_cache : Bool
deriving DecidableEq, Repr

structure RoomExoLeafLeanCacheOutput where
  reuse_cached_result : Bool
deriving DecidableEq, Repr

def room_exo_leaf_lean_cache_eval (s : RoomExoLeafLeanCacheInput) : RoomExoLeafLeanCacheOutput :=
  {
  reuse_cached_result := if ((s.bypass_cache == true) || (s.cache_hit == false)) then false else if ((s.cache_hit == true) && (s.bypass_cache == false)) then true else false
  }

theorem room_exo_leaf_lean_cache_disjoint_reuse_cached_result_1_2 (s : RoomExoLeafLeanCacheInput) :
    (((s.bypass_cache == true) || (s.cache_hit == false)) && ((s.cache_hit == true) && (s.bypass_cache == false))) = false := by
  grind

theorem room_exo_leaf_lean_cache_inv_never_1 (s : RoomExoLeafLeanCacheInput) :
    ((s.bypass_cache == true) && ((room_exo_leaf_lean_cache_eval s).reuse_cached_result == true)) = false := by
  grind [room_exo_leaf_lean_cache_eval]
```

</details>

<details>
<summary><strong>Leaf: Shared HTTP/HTTPS JSON & Probe Client</strong> — <code>VERIFIED</code> (<code>room-exo-leaf-io-http-json</code>)</summary>

- **Summary:** Consolidates httpsPostJson (server.js), probeHttpJson (penny-mcp), httpsRequestRaw (pc_worker.js), httpRequestJson (penny_cli.js & tests/run_all.js).
- **Reason:** Single canonical HTTP/HTTPS request, JSON wrapper, and non-throwing probe replacing 4 duplicated copies.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (85%) · **Origin:** `room-exo-server-auth · build_penny_self_model_example`
- **Origin Verbatim Receipt:** *"Consolidates httpsPostJson (server.js), probeHttpJson (penny-mcp), httpsRequestRaw (pc_worker.js), httpRequestJson (penny_cli.js & tests/run_all.js). — Single canonical HTTP/HTTPS request, JSON wrapper, and non-throwing probe replacing 4 duplicated copies."*

**Formal STE Spec:**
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

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: 304d099c4efc4e0a)
inductive HttpOutcome where
  | OK_JSON
  | HTTP_ERROR
  | NETWORK_ERROR
deriving DecidableEq, Repr

structure RoomExoLeafIoHttpJsonInput where
  request_failed : Bool
  status_ok : Bool
deriving DecidableEq, Repr

structure RoomExoLeafIoHttpJsonOutput where
  outcome : HttpOutcome
  probe_ok : Bool
deriving DecidableEq, Repr

def room_exo_leaf_io_http_json_eval (s : RoomExoLeafIoHttpJsonInput) : RoomExoLeafIoHttpJsonOutput :=
  {
  outcome := if (s.request_failed == true) then HttpOutcome.NETWORK_ERROR else if ((s.request_failed == false) && (s.status_ok == true)) then HttpOutcome.OK_JSON else if ((s.request_failed == false) && (s.status_ok == false)) then HttpOutcome.HTTP_ERROR else HttpOutcome.NETWORK_ERROR,
  probe_ok := if ((s.request_failed == false) && (s.status_ok == true)) then true else false
  }

theorem room_exo_leaf_io_http_json_disjoint_outcome_1_2 (s : RoomExoLeafIoHttpJsonInput) :
    ((s.request_failed == true) && ((s.request_failed == false) && (s.status_ok == true))) = false := by
  grind

theorem room_exo_leaf_io_http_json_disjoint_outcome_1_3 (s : RoomExoLeafIoHttpJsonInput) :
    ((s.request_failed == true) && ((s.request_failed == false) && (s.status_ok == false))) = false := by
  grind

theorem room_exo_leaf_io_http_json_disjoint_outcome_2_3 (s : RoomExoLeafIoHttpJsonInput) :
    (((s.request_failed == false) && (s.status_ok == true)) && ((s.request_failed == false) && (s.status_ok == false))) = false := by
  grind

theorem room_exo_leaf_io_http_json_probe_requires_no_failure (s : RoomExoLeafIoHttpJsonInput) :
    ((! (((room_exo_leaf_io_http_json_eval s).probe_ok == true))) || ((s.request_failed == false))) = true := by
  grind [room_exo_leaf_io_http_json_eval]
```

</details>

<details>
<summary><strong>Leaf: Unified Async Cached Lean Verifier</strong> — <code>VERIFIED</code> (<code>room-exo-leaf-lean-verify-server</code>)</summary>

- **Summary:** Unified non-blocking Lean 4 compiler runner with precheck, cache, and Cloud Run fallback.
- **Reason:** Unified non-blocking Lean 4 compiler runner with precheck, cache, and Cloud Run fallback.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (85%) · **Origin:** `room-exo-lean-conformance · build_penny_self_model_example`
- **Origin Verbatim Receipt:** *"Unified non-blocking Lean 4 compiler runner with precheck, cache, and Cloud Run fallback. — Unified non-blocking Lean 4 compiler runner with precheck, cache, and Cloud Run fallback."*
- **Contract:** IF `[leanCode]` → DO `verify Lean 4 code async with cache` → THEN `[runRealLean4Verify]`

**Formal STE Spec:**
```text
INPUT precheck_passed : Bool AS "Proof has no sorry, admit, or empty stub"
INPUT uses_blocking_sync : Bool AS "Uses blocking synchronous process call"
OUTPUT run_async_kernel : Bool DEFAULT false AS "Allowed to invoke async Lean 4 kernel"
FORBID run_async_kernel WHEN precheck_passed IS false OR uses_blocking_sync IS true
WHEN precheck_passed IS true AND uses_blocking_sync IS false THEN run_async_kernel MUST BE true
NEVER uses_blocking_sync IS true AND run_async_kernel IS true
REQUIRE precheck_passed IS true FOR run_async_kernel IS true
```

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: 202df30cd7162eea)
structure RoomExoLeafLeanVerifyServerInput where
  precheck_passed : Bool
  uses_blocking_sync : Bool
deriving DecidableEq, Repr

structure RoomExoLeafLeanVerifyServerOutput where
  run_async_kernel : Bool
deriving DecidableEq, Repr

def room_exo_leaf_lean_verify_server_eval (s : RoomExoLeafLeanVerifyServerInput) : RoomExoLeafLeanVerifyServerOutput :=
  {
  run_async_kernel := if ((s.precheck_passed == false) || (s.uses_blocking_sync == true)) then false else if ((s.precheck_passed == true) && (s.uses_blocking_sync == false)) then true else false
  }

theorem room_exo_leaf_lean_verify_server_disjoint_run_async_kernel_1_2 (s : RoomExoLeafLeanVerifyServerInput) :
    (((s.precheck_passed == false) || (s.uses_blocking_sync == true)) && ((s.precheck_passed == true) && (s.uses_blocking_sync == false))) = false := by
  grind

theorem room_exo_leaf_lean_verify_server_inv_never_1 (s : RoomExoLeafLeanVerifyServerInput) :
    ((s.uses_blocking_sync == true) && ((room_exo_leaf_lean_verify_server_eval s).run_async_kernel == true)) = false := by
  grind [room_exo_leaf_lean_verify_server_eval]

theorem room_exo_leaf_lean_verify_server_inv_require_2 (s : RoomExoLeafLeanVerifyServerInput) :
    (room_exo_leaf_lean_verify_server_eval s).run_async_kernel = true -> (s.precheck_passed == true) = true := by
  grind [room_exo_leaf_lean_verify_server_eval]
```

</details>

<details>
<summary><strong>10. [RETIRED] Legacy 5-Tab Panels & Client-Only Regex Lean Check</strong> — <code>STALE</code> (<code>room-exo-stale-legacy</code>)</summary>

- **Summary:** Superseded V3.5/V3.6 dead DOM (#emotion_panel, #wiki_logic_panel) and client-only regex Lean checks, kept as STALE history under INV_3.
- **Reason:** Retain superseded 5-tab hidden DOM and regex-only Lean patterns as STALE so INV_3 prevents regression.
- **Grounding & Salience:** `PROBATION` (0%) · **Origin:** `room-exo-codebase-root`

</details>

<details>
<summary><strong>Leaf (DUP): penny_cli state/HTTP helpers</strong> — <code>STALE</code> (<code>room-exo-leaf-io-cli-dup</code>)</summary>

- **Summary:** Represents duplicated readLocalConsoleState/writeLocalConsoleState/httpRequestJson in penny_cli.js.
- **Reason:** Represents duplicated readLocalConsoleState/writeLocalConsoleState/httpRequestJson in penny_cli.js.
- **Grounding & Salience:** `PROBATION` (0%) · **Origin:** `room-exo-server-auth`

</details>

<details>
<summary><strong>Leaf (DUP): penny-mcp blocking Lean verifier</strong> — <code>STALE</code> (<code>room-exo-leaf-lean-verify-mcp-dup</code>)</summary>

- **Summary:** Ingested live duplicate from penny-mcp/server.js L275-375 for dedup check.
- **Reason:** Ingested live duplicate from penny-mcp/server.js L275-375 for dedup check.
- **Grounding & Salience:** `PROBATION` (0%) · **Origin:** `room-exo-lean-conformance`

</details>

<details>
<summary><strong>Leaf (DUP): penny-mcp state/probe helpers</strong> — <code>STALE</code> (<code>room-exo-leaf-io-mcp-dup</code>)</summary>

- **Summary:** Represents duplicated readConsoleStateSafe/writeConsoleStateSafe/probeHttpJson in penny-mcp/server.js.
- **Reason:** Represents duplicated readConsoleStateSafe/writeConsoleStateSafe/probeHttpJson in penny-mcp/server.js.
- **Grounding & Salience:** `PROBATION` (0%) · **Origin:** `room-exo-server-auth`

</details>

<details>
<summary><strong>Leaf (DUP): tests blocking findLocalLeanBinary</strong> — <code>STALE</code> (<code>room-exo-leaf-lean-discovery-tests-dup</code>)</summary>

- **Summary:** Ingested live duplicate from tests/run_all.js L21-63 for dedup check.
- **Reason:** Ingested live duplicate from tests/run_all.js L21-63 for dedup check.
- **Grounding & Salience:** `PROBATION` (0%) · **Origin:** `room-exo-lean-conformance`

</details>
