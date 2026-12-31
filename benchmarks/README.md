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

## Tip: Visual Trace Viewer

After running cells in Colab, you can also inspect every single prompt, tool call, Lean 4 proof, and score visually by running:
```python
!inspect view
```
