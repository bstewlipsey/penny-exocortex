# Penny A/B Benchmarks (Google Colab + Inspect AI)

Run **standardized outside benchmarks** comparing **Gemini alone (Control)** vs. **Gemini + live Penny MCP (Treatment)** on:
1. **EvalPlus (HumanEval+)** — Python function correctness with strict hidden edge-case tests
2. **LogicBench** — Yes/No logical entailment across propositional, first-order, and non-monotonic logic
3. **LongMemEval** — Multi-session memory recall & belief updates (`knowledge-update`, `multi-session`)

All benchmark rooms are quarantined inside a separate Penny project (`proj-benchmark-sandbox`) so your real projects are never touched.

## Quick Setup (2 minutes)

1. Open [Google Colab](https://colab.research.google.com/) and upload `penny_colab_benchmarks.ipynb`.
2. Open the **Secrets** icon (key icon on the left sidebar) and add these 4 secrets:
   - `GEMINI_API_KEY` — your Google AI Studio Gemini API key
   - `PENNY_TUNNEL_URL` — your live Cloudflare tunnel URL from `http://localhost:3000/health` (`tunnelUrl`, no trailing slash)
   - `PENNY_CLIENT_ID` — `staticClient.client_id` from `Exocortex Project/exocortex_mcp_oauth.json`
   - `PENNY_CLIENT_SECRET` — `staticClient.client_secret` from `Exocortex Project/exocortex_mcp_oauth.json`
3. Make sure your PC's Penny server (`node server.js`) and Cloudflare tunnel are running while Colab runs.
4. Click **Runtime → Run all**.
   - Cell 6 runs a **free local self-test** (zero Gemini quota spent) to confirm all 3 graders and Penny's `/mcp` connection work before spending API calls.
   - Cells 7–9 run each benchmark A vs. B (`LIMIT = 15` problems each by default).
   - Cell 10 prints the side-by-side scorecard and downloads `penny_benchmark_results.json`.

## Adding SWE-bench Lite Later

`SWE-bench Lite` grades real GitHub repositories inside Linux containers, so it requires **Docker** (it cannot run inside standard Google Colab or on a PC without Docker Desktop + WSL2). Once Docker is installed on a fast machine/VM, you can run Inspect AI's built-in `inspect_evals/swe_bench` task against the exact same Penny MCP setup (`mcp_server_http` or `mcp_server_stdio`).

## Local Deterministic V3.7 Upgrade Benchmarks (No API Key Needed)

Run the reproducible local A/B benchmark suite (includes real Lean 4.37.0 verification of split STE children):

```bash
node scripts/benchmark_v37_upgrades.js
```

Raw per-case results are saved to [`v37_upgrade_benchmarks.json`](v37_upgrade_benchmarks.json).

| Benchmark | Control (Legacy) | Treatment (V3.7) | Delta / Notes |
| --- | --- | --- | --- |
| **Write-Path Grounding & Probation (`n=20`)** | `0%` drift capped (`0/7` ranking containment) | **`100%`** drift capped (`7/7` ranking containment) · **`3/3`** negation flips caught | `100%` faithful pass rate, **`0.72ms`** avg (0 LLM tokens). Deterministic polarity guard catches `Always` vs `Never` / `Allow` vs `Forbid` flips; `Origin` receipt + human approval covers subtler paraphrases. |
| **Smart Min-Cut `split_room()` vs 50/50 (`n=20`)** | `85.94%` purity · `2/20 (10%)` exact seam · `22` bleed lines | **`96.43%` purity · `17/20 (85%)` exact seam · `5` bleed lines** | **`+10.49%` purity, `+75%` exact seam, `-77.3%` bleed lines**, `20/20` sibling `BRIDGES_TO` edges, **`8/8`** multi-output STE children proved in real Lean 4 (`1,791.75ms` avg), **`16/16`** recursive leaves `<= 1,200` tokens. |
| **Universal Search + Cleared Chat Recall (`n=20`)** | `10,143` tokens (full dump) | **`604` tokens** (`100%` top-1, `0%` stale leak) | **`-94.05%` tokens (`16.81x` smaller)**, `1.53ms` avg (0 LLM tokens). |
| **Contract Relatedness (`n=15`) & Verbatim Vault (`20` rooms)** | — | **`100%` top-1 causal** (`+28 pts` margin) · **`0` plaintext leaks** | `20/20` exact AES-256-GCM round-trip (`109.48ms` enc / `87.79ms` dec). |

---

## Infinite-Memory Scaling & 3-Way Baseline Comparison (`N = 25..25,000` rooms)

Run all three strictly in-memory scaling, logic, Lean 4, and Investigator benchmarks (no API key needed; never mutates `exocortex_console.json`):

```bash
node scripts/benchmark_infinite_scaling.js
node scripts/benchmark_vs_baselines.js
node scripts/benchmark_logic_and_investigator.js
```

Raw scorecards are saved to [`infinite_scaling_benchmark.json`](infinite_scaling_benchmark.json), [`penny_vs_baselines_benchmark.json`](penny_vs_baselines_benchmark.json), and [`logic_and_investigator_benchmark.json`](logic_and_investigator_benchmark.json).

![Infinite-Memory Scaling Curve to N=25,000 Rooms](charts/infinite_scaling_25k.svg)

![Published Industry Benchmarks vs Custom Local Baselines](charts/benchmarks_overview_ab.svg)

### 30-Case Logic, Real Lean 4.37.0 & Investigator (`logic_and_investigator_benchmark.json`)
- **Formal STE & Real Lean 4.37.0 (`12/12`, `100%`):** 6 valid multi-rule contracts proved in real Lean 4 (`1,358.5 ms` avg, `exit_code: 0`, zero `sorry`) + 6 contradictions/invariant violations rejected with exact codes.
- **Locked Lean Column & Spec-Weakening Guard (`6/6`, `100%`):** 3 `chat_ai` tampering writes blocked (`ERR_LOCKED_LEAN_COLUMN`) + 3 blind back-translation checks (`ERR_SPEC_WEAKENED` on vacuous/unrelated proofs, faithful accepted).
- **Investigator Domain Lenses (`12/12`, `100%`, `18.09 ms`):** Covers all 4 Lean 4 verdict states, 3 negation traps (`"without chlorophyll"`, `"no allowlist"`, `"missing validation"`), 2 short-word boundary traps (`"target"`/`"evaluation"`), and 2 compound positives (`zero-egress`, `zero-sorry`).

### At **`N = 25,000` rooms** (`10,022` chat messages, **`7,115,698` raw tokens** ≈ `14,231` book pages, `43.41 MB` JSON):

| System / Baseline | Tokens / Query | Context / Recall | STALE Leak Rate | PROBATION Override Rate | Latency |
| --- | --- | --- | --- | --- | --- |
| **Raw 128k LLM Context (GPT-4o)** | `128,000` (truncated) | Drops **98.2%** of notes | — | — | — |
| **Raw 200k LLM Context (Claude)** | `200,000` (truncated) | Drops **97.19%** of notes | — | — | — |
| **Raw 1M LLM Context (Gemini)** | `1,000,000` (truncated) | Drops **85.95%** of notes | — | — | — |
| **Standard Naive TF-IDF RAG (top-5)** | Top-5 full snippets | **`30%`** Top-1 recall | **`35%`** leaked | **`20%`** Top-1 override | — |
| **Penny V3.7 (`search_rooms` + `pull_room_chat_history`)** | **`834` tokens** (`8,531.5x` smaller) | **`100%` Top-1 / `100%` Top-5** | **`0%`** leaked | **`0%`** Top-1 (`50%` Top-5) | `199.7 ms` warm · `1,908.24 ms` cold index · `285.12 ms` avg |

**Honest Limitations:**
- Word-boundary scoring + exact multi-term phrase/coverage weighting achieved **`100%` Top-1 / `100%` Top-5 across all 9 scales (`25` to `25,000` rooms)**.
- At `25,000` rooms (`43.41 MB` JSON), warm queries take `199.7 ms` while the first cold query after a mutation rebuilds the in-memory `WeakMap` index in `1,908.2 ms` (and full relatedness takes `2.48 s`). Persistent SQLite FTS5 indexing is planned for `50k+` rooms.

---

## Live 4-Model Multi-Tier Gemini A/B Benchmark (`n = 100` per model, `800` API calls)

Run the pure-Node live A/B benchmark against any comma-separated Gemini model list (`GEMINI_API_KEY` env var or saved local/Firebase settings, strictly in-memory — never logged or persisted):

```bash
node scripts/benchmark_live_llm_ab.js --n 100 --concurrency 6
```

Raw per-model scorecard is saved to [`live_llm_ab_n100.json`](live_llm_ab_n100.json) (`50` Memory & Knowledge Updates + `50` Formal Logic & Contradiction per model, 303-room corpus).

![Live 4-Model Gemini A/B Benchmark](charts/live_4model_n100_tokens.svg)

To regenerate all 3 SVG charts and the offline interactive dashboard ([`penny_benchmarks_dashboard.html`](penny_benchmarks_dashboard.html)) directly from the raw JSON scorecards:

```bash
node scripts/generate_benchmark_charts.js
```

| Model | Memory (n=50) | Logic (n=50) | Total (n=100) | Control Prompt Tok | +Penny Prompt Tok | Token Savings | Memory Avg Latency |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **`gemini-3.5-flash-lite`** | `98% -> 100%` | `100% -> 100%` | `99% -> 100%` (`+1 pt`) | `511,907` | **`25,058`** | **`-95.1%` (`20.4x`)** | `556.9 -> 454.6 ms` (`-18.4%`) |
| **`gemini-3.6-flash`** | `98% -> 100%` | `100% -> 100%` | `99% -> 100%` (`+1 pt`) | `511,907` | **`25,058`** | **`-95.1%` (`20.4x`)** | `1,835.4 -> 1,383.7 ms` (`-24.6%`) |
| **`gemini-3.8-flash`** | `100% -> 100%` | `100% -> 100%` | `100% -> 100%` (`+0 pt`) | `511,907` | **`25,058`** | **`-95.1%` (`20.4x`)** | `2,719.6 -> 2,017.1 ms` (`-25.8%`) |
| **`gemini-4-hydrogen`** | `100% -> 100%` | `100% -> 100%` | `100% -> 100%` (`+0 pt`) | `498,340` | **`27,929`** | **`-94.4%` (`17.8x`)** | `1,709.6 -> 1,472.3 ms` (`-13.9%`) |

**Honest Interpretation:**
- On this clean ~10k-token transcript, all 4 modern Gemini models already score `98–100%` without Penny. The headline win here is **`-94.4% to -95.1%` real billed API prompt tokens (`17.8x–20.4x` cheaper)** and **`13.9%–25.8%` faster Memory responses**, while lifting both smaller Flash models from `98% -> 100%` on Memory.
- Contrast with messier multi-session updates in Colab Inspect AI **LongMemEval (`n=16`, `gemini-3.5-flash-lite`)**, where accuracy jumped **`43.8% -> 68.8%` (`+25 pts`)**, and **`N = 25,000` rooms (`7.12M` raw tokens)**, where raw 128k/200k/1M windows physically drop `98.2% / 97.2% / 86.0%` of notes.

---

## Tip: Visual Trace Viewer

After running cells in Colab, you can also inspect every single prompt, tool call, Lean 4 proof, and score visually by running:
```python
!inspect view
```
