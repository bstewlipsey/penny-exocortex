# Penny A/B Benchmarks (Google Colab + Inspect AI)

Run **standardized outside benchmarks** comparing **Gemini alone (Control)** vs. **Gemini + live Penny MCP (Treatment)** on:
1. **EvalPlus (HumanEval+)** — Python function correctness with strict hidden edge-case tests
2. **LogicBench** — Yes/No logical entailment across propositional, first-order, and non-monotonic logic
3. **LongMemEval** — Multi-session memory recall & belief updates (`knowledge-update`, `multi-session`)

All benchmark rooms are quarantined inside a separate Penny project (`proj-benchmark-sandbox`) so your real projects (`Auto Pitcher`, `proj-exocortex-codebase`) are never touched.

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

## Infinite-Memory Scaling & 3-Way Baseline Comparison (`N = 25..10,000` rooms)

Run both strictly in-memory scaling benchmarks (no API key needed; never mutates `exocortex_console.json`):

```bash
node scripts/benchmark_infinite_scaling.js
node scripts/benchmark_vs_baselines.js
```

Raw per-scale JSON scorecards are saved to [`infinite_scaling_benchmark.json`](infinite_scaling_benchmark.json) and [`penny_vs_baselines_benchmark.json`](penny_vs_baselines_benchmark.json).

At **`N = 10,000` rooms** (`4,022` chat messages, **`2,837,591` raw tokens** ≈ `5,675` book pages, `17.36 MB` JSON):

| System / Baseline | Tokens / Query | Context / Recall | STALE Leak Rate | PROBATION Override Rate | Latency |
| --- | --- | --- | --- | --- | --- |
| **Raw 128k LLM Context** | `128,000` (truncated) | Drops **95.49%** of notes | — | — | — |
| **Raw 1M LLM Context** | `1,000,000` (truncated) | Drops **64.76%** of notes | — | — | — |
| **Standard Naive TF-IDF RAG (top-5)** | Top-5 full snippets | **`30%`** Top-1 recall | **`35%`** leaked | **`20%`** Top-1 override | — |
| **Penny V3.7 (`search_rooms` + `pull_room_chat_history`)** | **`833` tokens** (`3,407.9x` smaller) | **`100%` Top-1 / `100%` Top-5** | **`0%`** leaked | **`0%`** Top-1 (`50%` Top-5) | `63.25 ms` warm · `730.41 ms` cold index · `96.61 ms` avg |

At **`N = 5,000` rooms** (`1,416,538` raw tokens ≈ `2,833` book pages): **`833` tokens** (`1,701.2x` smaller), **`100%` Top-1 / `100%` Top-5**, **`0%` STALE leaks**, **`31.85 ms` warm** (`326.22 ms` cold index, `46.57 ms` avg — **2.1x faster** than the pre-index scan).

**Honest Limitations:**
- Word-boundary scoring + exact multi-term phrase/coverage weighting fixed the prior `N = 1,000+` Top-1 dip (`95% -> 100%` across all 8 scales from `25` to `10,000` rooms).
- The `WeakMap` inverted token index runs in-memory on JS objects; the **first cold query** after state mutation pays the index-build cost (`326 ms` at 5k, `730 ms` at 10k rooms). Persistent SQLite FTS5 indexing is planned for `50k+` rooms.

---

## Tip: Visual Trace Viewer

After running cells in Colab, you can also inspect every single prompt, tool call, Lean 4 proof, and score visually by running:
```python
!inspect view
```
