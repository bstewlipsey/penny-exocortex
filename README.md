# Penny (Exocortex V3.6)

**A local-first fractal knowledge-graph memory engine that verifies LLM reasoning in Lean 4, supports any swappable LLM provider, and stores your data tokenized-at-rest across swappable storage backends (Local JSON, SQLite, Firebase RTDB, or custom SQL HTTP).**

Instead of dumping bloated chat transcripts into a context window and hoping the model does not hallucinate, Penny organizes reasoning into bounded fractal **Rooms** with explicit `IF -> DO -> THEN` logic contracts, compiles Formal STE (Simplified Technical English) deterministically into **Lean 4** proofs (`exit_code: 0`, zero `sorry`/`admit`), and runs a blind round-trip back-translation check to catch silent spec weakening (`ERR_SPEC_WEAKENED`).

> **Zero runtime npm dependencies.** Pure Node.js (`>= 18` for core; `node:sqlite` supported on modern Node) + local **Lean 4** (`elan`) or containerized `lean-verifier/`. **No blockchain, no coins, no stranger compute network required.**

---

## Browse Live Examples (No Download Needed)

Examples are split cleanly into **`examples/md/`** (GitHub-browsable Markdown reports) and **`examples/json/`** (raw Exocortex V4 JSON graphs):

1. **[`examples/md/PENNY_SELF_MODEL.md`](examples/md/PENNY_SELF_MODEL.md)** ([JSON](examples/json/penny_self_model.json)) — Penny modeling its own codebase through **V3.7** (**30 Rooms**: 25 `VERIFIED_COLLAPSED` including Modules 12–15 for Graph-Bolt, Swappable LLM/Storage, Provenance/Polarity Guard, Search & Min-Cut Split with `THEN -> IF` causal pipes + Lean 4 proofs, plus 5 `STALE`).
2. **[`examples/md/US_CONSTITUTION_MODEL.md`](examples/md/US_CONSTITUTION_MODEL.md)** ([JSON](examples/json/us_constitution_model.json)) — Core U.S. Constitutional rules & amendments (**18 Rooms**: 12 `VERIFIED_COLLAPSED` Lean 4 proofs + 6 `STALE` repealed/amended clauses showing `SUPERSEDES` revision history in action).
3. **Terms of Service Audits** (live contradictions/loopholes caught with exact counterexamples via `ERR_STE_CONTRADICTION` / `ERR_STE_INVARIANT_VIOLATION`, plus Lean 4-verified patches):
   - **GitHub ToS:** [`examples/md/GITHUB_TOS_AUDIT.md`](examples/md/GITHUB_TOS_AUDIT.md) ([JSON](examples/json/github_tos_audit.json))
   - **Reddit User Agreement:** [`examples/md/REDDIT_TOS_AUDIT.md`](examples/md/REDDIT_TOS_AUDIT.md) ([JSON](examples/json/reddit_tos_audit.json))
   - **Zoom ToS:** [`examples/md/ZOOM_TOS_AUDIT.md`](examples/md/ZOOM_TOS_AUDIT.md) ([JSON](examples/json/zoom_tos_audit.json))
   - **Google Gemini ToS:** [`examples/md/GOOGLE_GEMINI_TOS_AUDIT.md`](examples/md/GOOGLE_GEMINI_TOS_AUDIT.md) ([JSON](examples/json/google_gemini_tos_audit.json))

---

## Why Local-First (Not Blockchain / P2P)?

Real-world profiling showed that Lean 4 compiles contract theorems on a normal laptop CPU in **~1–4 seconds** with zero GPU. Routing simple proofs through strangers on a blockchain adds latency, Sybil/bounty-gaming attack surface, and legal overhead for zero gain:

- **Your LLM** handles messy human language (drafting structured `IF -> DO -> THEN` YAML and STE).
- **Your local computer** enforces invariants (`INV_1..INV_4`), locks the Lean column (`ERR_LOCKED_LEAN_COLUMN`), compiles Lean 4 locally in ~1s, and catches drift (`ERR_SPEC_WEAKENED`).
- **Sharing verified Rooms** needs no consensus layer—just plain JSON / Git / HTTP exports where anyone can re-run `lean` locally to confirm `exit_code: 0`.

---

## Verified Benchmark Scorecard

Benchmarks below are split honestly into **Published Industry Benchmarks** (established outside suites run via Google Colab + Inspect AI) and **Custom Stress Tests** (reproducible local & live-API suites inside `benchmarks/`).

### Published Industry Benchmarks (Colab + Inspect AI, `gemini-3.5-flash-lite`)

| Benchmark | Control | + Penny MCP | Delta |
| --- | --- | --- | --- |
| **LogicBench (`n=50`)** | 88.0% (44/50) | **96.0% (48/50)** | **+8.0%**, 0 regressions (default reasoning `9/10 -> 10/10`) |
| **LongMemEval (`n=16`)** | 43.8% (7/16) | **68.8% (11/16)** | **+25.0%** with **42.9% fewer tokens** (`1.75M -> 1.00M`) |
| **Emotion Focus Triage (`n=12`)** | 31,830 tokens | **6,505 tokens** | **4.9x fewer tokens (-79.6%)** across 5 deterministic lenses |

### Custom Local & Live-API Stress Tests

| Benchmark | Control | + Penny V3.7 | Delta |
| --- | --- | --- | --- |
| **Live 4-Model Gemini A/B (`n=100` each, `800` API calls)** | `99%–100%` (`498k–512k` prompt tok) | **`100%` on all 4 models** (`25k–28k` prompt tok) | **`-94.4% to -95.1%` real billed tokens (`17.8x–20.4x`)**, `-14% to -26%` Memory latency ([full table](benchmarks/README.md)) |
| **Infinite-Memory Scaling & Naive RAG Baseline (`N=25,000` rooms / `7.12M` tok)** | 128k drops 98.2% · 200k drops 97.19% · 1M drops 85.95% · Naive RAG: 30% Top-1, 35% STALE leaks | **834 tokens** (`8,531.5x` smaller), **100% Top-1 / 100% Top-5**, **0% STALE leaks** | `0%` PROBATION Top-1 override, `199.7ms` warm / `1,908.2ms` cold ([full details](benchmarks/README.md)) |
| **30-Case Logic, Real Lean 4.37.0 & Investigator (`n=30`)** | — | **30/30 (100%)** | STE+Lean 4 `12/12` (`1.36s` avg), Lock+Spec Guard `6/6`, Investigator Lenses `12/12` (`18.1ms`) |
| **Automated QA Suite (`npm test`)** | — | **100 passed, 0 failed** | Real Lean 4 proofs, 7/7 `public/` parity, zero-leak vault checks, V3.7 polarity guard, search, min-cut split & Investigator Domain Lens |

*(The single expected local warning when Python is absent is `WARN_PYTHON_MISSING`. Open [`benchmarks/penny_benchmarks_dashboard.html`](benchmarks/penny_benchmarks_dashboard.html) locally for an offline interactive view.)*

### Benchmark Graphs

![Live 4-Model Gemini A/B Benchmark](benchmarks/charts/live_4model_n100_tokens.svg)

![Infinite-Memory Scaling Curve to N=25,000 Rooms](benchmarks/charts/infinite_scaling_25k.svg)

![Published Industry Benchmarks vs Custom Local Baselines](benchmarks/charts/benchmarks_overview_ab.svg)

> **Defensive Security Methodology:** See [`docs/SECURITY_AUDIT_METHODOLOGY.md`](docs/SECURITY_AUDIT_METHODOLOGY.md) for Penny's generic read-only static CI/CD & 4-slot security auditing workflow.

---

## Architecture Overview

```text
  [ Swappable LLM: Gemini / OpenAI-Compatible / Local Ollama / Any MCP AI ]
                       ^   |
                       |   v   (Optional Graph-Bolt outbound PII scrub)
        +--------------+---+----------------+
        |       exocortex_engine.js         |
        |  • Fractal Rooms (INV_1..INV_4)   |
        |  • Locked Lean Column             |
        |  • 6+9 Emotion Metrics & Lenses   |
        |  • Peircean Abduction (SUPERSEDES)|
        |  • Graph-Bolt Tokenizer (UMD)     |
        +--------+-----------------+--------+
                 |                 |
                 v                 v
  [ Local Lean 4 Gate ]     [ Swappable Tokenized-at-Rest Storage ]
  • precheckLeanContract()  • local_json | sqlite | firebase_rtdb | sql_http
  • STE -> Lean 4 (~1-4s)   • Private rooms/messages/trace_log/proposals
  • Back-translation check    tokenized before write; AES-256-GCM reverse-map
    (ERR_SPEC_WEAKENED)       vault unlocked ONLY with your local account salt
```

### Key Modules

- **[`exocortex_engine.js`](exocortex_engine.js)** (UMD, Node + Browser, zero deps)
  - Bounded fractal Rooms (`INV_1` single active zone, `INV_2` zero blind loading, `INV_3` stale suppression, `INV_4` split guards).
  - **Locked Lean Column (`ERR_LOCKED_LEAN_COLUMN`)**: Chat AI edits `core_goal`, `node_goal`, `intention`, `belief`, and `ste_spec` only—the deterministic STE-to-Lean compiler owns `lean_code`.
  - **6 Core + 9 Extended Deterministic Emotion Metrics & Focus Compass** with 5 one-click lenses (`penny_ready`, `needs_human`, `silently_outdated`, `spinning_wheels`, `unproven_core`) and non-monotonic Peircean abduction (`SUPERSEDES` sets `weight = 0` while preserving immutable history).
  - **V3.7 Write-Path Provenance, Probation Salience Cap & Room-Indexed Chat Ledger:** Every Room records an explicit **`origin_pointer`** (`source_room_id @ #seq · tool_name`), verbatim user message (`origin_user_verbatim`), and focused AI response (`origin_ai_response`). Ungrounded AI-drafted Rooms start on **probation** (`salience_base = 0.45`, shown in the Diagnostics table's new `Origin` + `Sal%` columns) until grounded against their source receipt, human-approved (`0.72`), or Lean 4-verified (`0.85`). `clear_context_window()` never deletes chat history—cleared turns stay indexed by `room_id` and `seq` (tokenized at rest), unloaded from the LLM (`INV_2`), and filterable anytime via `/history`, `GET /api/console/chat-history`, or `penny_pull_chat_history`.
  - **Deterministic Contract Relatedness (`0–100%`) & Smart Min-Cut `INV_4` Splitting:** Pure-JS similarity math (symbol Jaccard, `THEN -> IF` causal pipe coupling, TF-IDF cosine, optional dense embedding cosine) ranks every Room relative to any node (`/related`, `GET /api/console/related`, `penny_get_related_rooms`). `split_room()` clusters multi-output STE specs cleanly (preserving shared `INPUT`s), otherwise cleaves at the lowest-relatedness **semantic min-cut seam**, auto-wires sibling `BRIDGES_TO` edges, and supports `recursive: true` splits until every leaf fits under 1,200 tokens.
  - **Graph-Bolt Vaultless Tokenizer**: Pure-JS SHA-256 & HMAC-SHA256 format-preserving tokens (`ENTITY_ALPHA_*`, `VAL_USD_*`, `EMAIL_TOK_*`, etc.) with case-insensitive cross-field referential integrity, STE/Lean keyword protection, fail-closed leak self-check (`ERR_TOKENIZER_LEAK_DETECTED`), and optional Microsoft Presidio HTTP sidecar (`PENNY_PRESIDIO_URL`).
  - **Project Categorization & Sync Tombstones:** `classifyProjectCategory` groups projects cleanly into `Active Projects`, `Reference`, `Archive`, and `Benchmarks` `<optgroup>` sections in `/console` and the visual app, while `deleted_project_ids` tombstones prevent LWW sync from resurrecting archived/deleted projects.
- **[`scripts/penny_investigator.js`](scripts/penny_investigator.js)** — **General-Purpose Investigator & Domain Lens Prototype (CLI + 50th MCP tool `penny_investigate`)**
  - Thin CLI wrapper over `Engine.investigate_rooms()`, implementing the Lean 4-verified `evalInvestigatorLens` classifier (`contradictionAnomaly`, `missingElementGap`, `verifiedSupports`, `notApplicable`) and Anchor-first Salience-Cluster Walk via `compute_room_relatedness()` across three built-in lenses (`code-architecture`, `lab-report`, `security-4-slot`) or caller-supplied `custom_rules`. Strictly read-only; try it on the bundled self-model with:
    `node scripts/penny_investigator.js --input examples/json/penny_self_model.json --lens code-architecture`
- **[`storage_adapter.js`](storage_adapter.js)** — **Swappable Tokenized-at-Rest Storage**
  - Backends: `local_json`, built-in `sqlite` (`node:sqlite`, zero npm deps), `firebase_rtdb`, and custom `sql_http`.
  - Tokenizes all private Rooms (`visibility !== 'PUBLIC_SHARED'`), messages, edges, proposals, and `trace_log` summaries **before** writing to disk or cloud, storing only tokens + an **AES-256-GCM encrypted reverse-map vault** (`scrypt` key derived from your local account salt). Wrong salt fails closed with `ERR_STORAGE_VAULT_DECRYPT_FAIL`.
- **[`llm_provider.js`](llm_provider.js)** — **Swappable LLM Provider**
  - Providers: `gemini`, `openai_compatible` (OpenAI, OpenRouter, Groq, LM Studio, vLLM), and local `ollama` (offline, zero API key required).
  - Optional **Graph-Bolt outbound scrubbing** replaces private names, currencies, emails, phones, and custom terms *before* prompts leave your PC and unlocks tokens locally on the returned reply.
- **[`lean_runner.js`](lean_runner.js)**, **[`penny_gates.js`](penny_gates.js)**, & **[`lean-verifier/`](lean-verifier/)**
  - Real Lean 4 compiler runner with local binary discovery, SHA-256 cache, and optional containerized HTTP verifier (`Dockerfile` + `server.js`).
- **[`penny-mcp/server.js`](penny-mcp/server.js)** — **50 MCP Tools** over stdio JSON-RPC (or HTTP+OAuth via `mcp_http_oauth.js`), including `penny_pull_chat_history`, `penny_search_rooms`, `penny_get_related_rooms`, and `penny_investigate`.
- **[`server.js`](server.js)** & **[`console.html`](console.html)** — Local HTTP server, Focus Compass 2D UI, and settings drawer for switching both the **LLM Brain** and **Storage Provider** (with optional Firebase self-hosting via `.firebaserc.example` and `database.rules.example.json`).

---

## Quickstart

### 1. Run the Automated QA Suite (100 checks)
```bash
git clone https://github.com/bstewlipsey/penny-exocortex.git
cd penny-exocortex
npm test
```

### 2. Start the Local Server & Console UI
```bash
# Local dev without Firebase Auth:
PENNY_AUTH_DISABLED=1 npm start
# Open http://localhost:3000/console
```

*(On Windows PowerShell: `$env:PENNY_AUTH_DISABLED = "1"; npm start`)*

Open the `⋯` menu in `/console` to switch:
- **LLM Brain:** Google Gemini, any OpenAI-compatible API, or local Ollama (`http://127.0.0.1:11434/api/chat`), plus toggle Graph-Bolt prompt scrubbing.
- **Storage Provider:** Local JSON, Local SQLite (`node:sqlite`), Firebase RTDB, or custom SQL HTTP, plus toggle AES-256-GCM tokenized-at-rest vaulting and run **Sync & Verify**.

### 3. Connect Any AI via MCP (stdio — Optional Direct Firebase Sync)
```bash
node penny-mcp/server.js

# Or sync directly with Firebase RTDB without running localhost:3000:
PENNY_MCP_FIREBASE_SYNC=1 node penny-mcp/server.js
```

---

## Key HTTP Endpoints

| Endpoint | Purpose |
| --- | --- |
| `GET / POST /api/llm/config` | View/save swappable LLM provider (`gemini`, `openai_compatible`, `ollama`) and outbound Graph-Bolt scrub flag. Raw API keys are never echoed back. |
| `GET / POST /api/storage/config` | View/save swappable storage backend (`local_json`, `sqlite`, `firebase_rtdb`, `sql_http`) and `tokenize_at_rest` flag. Returns `salt_fingerprint` only. |
| `POST /api/storage/sync` | Run `save`, `load`, or `verify_roundtrip` against the active backend with Graph-Bolt + AES-256-GCM vaulting. |
| `POST /api/tokenizer/preview` | Preview Graph-Bolt tokenization + round-trip unlock (optional Presidio sidecar). |
| `POST /api/ste/compile-verify` | Compile Formal STE into Lean 4 and verify with local Lean kernel. |
| `GET /api/console/diagnostics` | Compute 6+9 Emotion Comparator metrics, quadrants, Emotion Lenses, `Origin` pointer & `Sal%` probation status. |
| `GET /api/console/related` | Deterministic `0–100%` contract/topic relatedness ranking from any Room (symbol Jaccard, `THEN -> IF` pipe, TF-IDF cosine, optional embedding cosine). |
| `GET / POST /api/console/investigate` | Read-only General-Purpose Investigator & Domain Lens walk (`code-architecture`, `lab-report`, `security-4-slot`, or `custom_rules` via POST) returning Lean 4-verified verdicts and cross-project `BRIDGES_TO` hints. |
| `GET /api/console/search` | Universal weighted topic search across nodes & saved/cleared chat (`INV_2` lightweight snippets, `INV_3` hides `STALE` by default). |
| `GET /api/console/chat-history` | Pull saved and cleared chat history filtered by `room_id`, `only_cleared`, `around_seq`, `role`, or `search` (`INV_2` preserved). |
| `POST /api/console/ground-room` | Run write-path grounding check or record human approval to lift the `0.45` probation salience cap (`0.72+`). |

---

## Optional Firebase Setup (Self-Hosting)

Local JSON and SQLite require zero cloud setup. For cross-device Firebase sync:
1. Copy `.firebaserc.example` to `.firebaserc` and `database.rules.example.json` to `database.rules.json`.
2. Fill in your own Firebase Project ID and owner UID.
3. Set `PENNY_OWNER_FIREBASE_UID` and `PENNY_FIREBASE_HOSTING_URL` when running `server.js`.

---

## Experimental / Optional Modules

`p2p_testnet.js` and `p2p_worker.js` are kept as optional experimental reference code for JSON/CID-based public Room verification and export. They are **not** required for normal local-first usage.

---

## License

[MIT](LICENSE)
