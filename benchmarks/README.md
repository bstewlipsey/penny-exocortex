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

## Tip: Visual Trace Viewer

After running cells in Colab, you can also inspect every single prompt, tool call, Lean 4 proof, and score visually by running:
```python
!inspect view
```
