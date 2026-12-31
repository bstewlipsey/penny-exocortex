'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const pennyIo = require('./penny_io.js');
const leanRunner = require('./lean_runner.js');

const DEFAULT_LOCAL_TOKEN_PATH = path.join(__dirname, 'exocortex_local_token.txt');

function computeThrottleConfig(computeSharePct = 40) {
  const n = Math.round(Number(computeSharePct));
  const clamped = Number.isFinite(n) ? Math.max(10, Math.min(100, n)) : 40;
  const maxJobsPerMin = Math.max(1, Math.round((clamped / 100) * 30));
  const pollIntervalMs = Math.max(1500, Math.round(60000 / maxJobsPerMin));
  return {
    compute_share_pct: clamped,
    max_jobs_per_min: maxJobsPerMin,
    poll_interval_ms: pollIntervalMs
  };
}

function readLocalTokenSafe(tokenPath = DEFAULT_LOCAL_TOKEN_PATH) {
  try {
    if (!fs.existsSync(tokenPath)) return '';
    return fs.readFileSync(tokenPath, 'utf8').trim();
  } catch (_) {
    return '';
  }
}

function buildAuthHeaders(token) {
  const headers = { 'Content-Type': 'application/json' };
  const clean = String(token || '').trim();
  if (clean) headers.Authorization = `LocalToken ${clean}`;
  return headers;
}

async function callOpenAiCompatibleLlm({ url, model, apiKey = '', systemPrompt = '', userPrompt = '', timeoutMs = 30000 } = {}) {
  const cleanUrl = String(url || '').trim();
  if (!cleanUrl) {
    return { ok: false, error: 'LLM endpoint URL is required for miner/hybrid mode.' };
  }
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${String(apiKey).trim()}`;
  const body = JSON.stringify({
    model: String(model || 'qwen2.5:7b'),
    messages: [
      ...(systemPrompt ? [{ role: 'system', content: String(systemPrompt) }] : []),
      { role: 'user', content: String(userPrompt || '') }
    ],
    temperature: 0
  });
  try {
    const resp = await pennyIo.httpRequestRaw(cleanUrl, {
      method: 'POST',
      headers,
      body,
      timeoutMs
    });
    if (!resp.ok) {
      return { ok: false, status: resp.status, error: `LLM HTTP ${resp.status}` };
    }
    const content = resp.json && resp.json.choices && resp.json.choices[0] && resp.json.choices[0].message
      ? String(resp.json.choices[0].message.content || '')
      : (resp.json && resp.json.message ? String(resp.json.message.content || '') : '');
    return { ok: Boolean(content.trim()), content, raw: resp.json };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

async function runOneValidationPass(config = {}) {
  const coordinator = String(config.coordinator || 'http://127.0.0.1:3000').trim().replace(/\/+$/, '');
  const hostSlug = os.hostname().toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'local';
  const peerId = String(config.peerId || `worker-${hostSlug}`).trim();
  const mode = String(config.mode || 'validator').trim().toLowerCase();
  const throttle = computeThrottleConfig(config.computeSharePct !== undefined ? config.computeSharePct : 40);
  const token = config.token !== undefined ? String(config.token || '').trim() : readLocalTokenSafe(config.tokenPath);
  const headers = buildAuthHeaders(token);
  const aiProvider = config.llmModel
    ? `local-llm:${config.llmModel}`
    : (mode === 'validator' ? 'lean4-cpu-validator' : 'byo-openai-compat');

  const regResp = await pennyIo.httpRequestRaw(`${coordinator}/api/p2p/peers/register`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      peer_id: peerId,
      display_name: config.displayName || `Penny Worker (${peerId})`,
      ai_provider: aiProvider,
      role: mode,
      allocates_compute: true,
      compute_budget: {
        cpu_share_pct: throttle.compute_share_pct,
        max_jobs_per_min: throttle.max_jobs_per_min
      }
    }),
    timeoutMs: 8000
  });
  if (!regResp.ok) {
    return { ok: false, peer_id: peerId, error: `Peer register failed (HTTP ${regResp.status})` };
  }

  const statusResp = await pennyIo.httpRequestRaw(`${coordinator}/api/p2p/status`, {
    method: 'GET',
    headers,
    timeoutMs: 8000
  });
  if (!statusResp.ok || !statusResp.json || !Array.isArray(statusResp.json.jobs)) {
    return { ok: false, peer_id: peerId, error: `Status fetch failed (HTTP ${statusResp.status})` };
  }

  let checked = 0;
  let settled = 0;
  let rejected = 0;
  const details = [];

  for (const job of statusResp.json.jobs) {
    if (checked >= throttle.max_jobs_per_min) break;
    if (!job || job.status !== 'submitted' || job.requester_id === peerId) continue;
    const pendingSubs = Array.isArray(job.submissions)
      ? job.submissions.filter(s => s && s.status === 'pending_validation' && s.miner_id !== peerId)
      : [];
    if (!pendingSubs.length) continue;

    const targetSub = pendingSubs[pendingSubs.length - 1];
    checked++;

    // Run local Lean 4 pre-check when available (CPU-only, zero GPU needed)
    let localPrecheck = null;
    if (config.skipLocalPrecheck !== true && typeof leanRunner.runRealLean4Verify === 'function') {
      try {
        localPrecheck = await leanRunner.runRealLean4Verify(String(targetSub.lean_code || ''), {});
      } catch (err) {
        localPrecheck = { ok: false, error: err.message };
      }
    }

    const valResp = await pennyIo.httpRequestRaw(`${coordinator}/api/p2p/jobs/validate`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        job_id: job.job_id,
        submission_id: targetSub.submission_id,
        validator_id: peerId,
        remote_verifier_url: config.remoteVerifierUrl || ''
      }),
      timeoutMs: 30000
    });
    const out = valResp.json || {};
    if (out.ok && out.settled) settled++;
    else rejected++;
    details.push({
      job_id: job.job_id,
      submission_id: targetSub.submission_id,
      local_precheck_ok: localPrecheck ? Boolean(localPrecheck.ok) : null,
      settled: Boolean(out.settled),
      code: out.code || (out.ok ? 'OK' : 'ERR_P2P_VALIDATION_REJECTED'),
      miner_payout: out.miner_payout || 0,
      validator_payout: out.validator_payout || 0
    });
  }

  return {
    ok: true,
    peer_id: peerId,
    mode,
    throttle,
    checked,
    settled,
    rejected,
    details
  };
}

function createP2pWorker(config = {}) {
  const throttle = computeThrottleConfig(config.computeSharePct !== undefined ? config.computeSharePct : 40);
  let timer = null;
  let running = false;
  let lastPass = null;

  async function runOnce() {
    lastPass = await runOneValidationPass(config);
    return lastPass;
  }

  async function start() {
    if (running) return { ok: true, alreadyRunning: true, throttle };
    running = true;
    await runOnce();
    timer = setInterval(() => {
      runOnce().catch((err) => {
        lastPass = { ok: false, error: err.message };
      });
    }, throttle.poll_interval_ms);
    if (timer.unref) timer.unref();
    return { ok: true, running: true, throttle, last_pass: lastPass };
  }

  async function stop() {
    running = false;
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  function getStatus() {
    return { running, throttle, last_pass: lastPass };
  }

  return { start, stop, runOnce, getStatus };
}

function parseCliArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--once') out.once = true;
    else if (a === '--coordinator' && argv[i + 1]) out.coordinator = argv[++i];
    else if (a === '--peer-id' && argv[i + 1]) out.peerId = argv[++i];
    else if (a === '--mode' && argv[i + 1]) out.mode = argv[++i];
    else if (a === '--compute-share' && argv[i + 1]) out.computeSharePct = Number(argv[++i]);
    else if (a === '--llm-url' && argv[i + 1]) out.llmUrl = argv[++i];
    else if (a === '--llm-model' && argv[i + 1]) out.llmModel = argv[++i];
    else if (a === '--token' && argv[i + 1]) out.token = argv[++i];
  }
  return out;
}

if (require.main === module) {
  const cfg = parseCliArgs(process.argv.slice(2));
  const worker = createP2pWorker(cfg);
  if (cfg.once) {
    worker.runOnce()
      .then((res) => {
        console.log(JSON.stringify(res, null, 2));
        process.exit(res.ok ? 0 : 1);
      })
      .catch((err) => {
        console.error('[P2P Worker Error]', err.message);
        process.exit(1);
      });
  } else {
    worker.start()
      .then((res) => {
        console.log(`[P2P Worker] Running (${res.throttle.compute_share_pct}% share, ${res.throttle.max_jobs_per_min} jobs/min)`);
      })
      .catch((err) => {
        console.error('[P2P Worker Error]', err.message);
        process.exit(1);
      });
    const shutdown = async () => {
      await worker.stop();
      process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  }
}

module.exports = {
  computeThrottleConfig,
  callOpenAiCompatibleLlm,
  runOneValidationPass,
  createP2pWorker
};
