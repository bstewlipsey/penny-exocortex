'use strict';

const crypto = require('crypto');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const PORT = Number(process.env.PORT) || 8080;
const MAX_BODY_BYTES = 64 * 1024;
const COMPILE_TIMEOUT_MS = 15000;
const NOT_FOUND_RECHECK_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 256;

const ALLOWED_ORIGINS = new Set([
  ...(process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(',').map(s => s.trim()).filter(Boolean) : []),
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  ...String(process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean)
]);

function setCorsHeaders(req, res) {
  const origin = String(req.headers.origin || '').trim();
  res.setHeader('Vary', 'Origin');
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

function sendJson(req, res, status, data) {
  setCorsHeaders(req, res);
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function stripLeanCommentsAndStrings(code) {
  return String(code || '')
    .replace(/\/-([\s\S]*?)-\//g, ' ')
    .replace(/--[^\n]*/g, ' ')
    .replace(/"(?:\\.|[^"\\])*"/g, '""');
}

function precheckLean(leanCode) {
  const code = String(leanCode || '').trim();
  if (!code) {
    return { ok: false, code: 'ERR_LEAN_MISSING_SPEC', error: 'No Lean 4 specification provided.' };
  }
  const stripped = stripLeanCommentsAndStrings(code);
  if (/\b(?:sorry|admit)\b/.test(stripped)) {
    return { ok: false, code: 'ERR_LEAN_SORRY_DETECTED', error: 'Incomplete proof marker detected: sorry/admit is rejected.' };
  }
  if (/def\s+[A-Za-z0-9_']+\s*:\s*Prop\s*:=\s*True\b/.test(stripped)) {
    return { ok: false, code: 'ERR_LEAN_STUB_SPEC', error: 'Placeholder Prop := True stub is rejected.' };
  }
  return { ok: true, code: 'OK', error: '' };
}

function leanCandidates() {
  const list = [];
  if (process.env.LEAN_BIN) list.push(process.env.LEAN_BIN);
  const homeDir = os.homedir();
  const exeName = process.platform === 'win32' ? 'lean.exe' : 'lean';
  if (homeDir) {
    const tcDir = path.join(homeDir, '.elan', 'toolchains');
    try {
      if (fs.existsSync(tcDir)) {
        const entries = fs.readdirSync(tcDir)
          .filter(n => /^leanprover--lean4---/i.test(n))
          .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
        for (const entry of entries) {
          const direct = path.join(tcDir, entry, 'bin', exeName);
          if (fs.existsSync(direct)) list.push(direct);
        }
      }
    } catch (_) { /* ignore */ }
    list.push(path.join(homeDir, '.elan', 'bin', exeName));
  }
  list.push('/usr/local/elan/bin/lean', exeName);
  return Array.from(new Set(list));
}

let cachedLeanInfo = null;
let leanProbePromise = null;
let leanProbeCheckedAt = 0;

function probeBinAsync(bin, timeoutMs = 15000) {
  return new Promise((resolve) => {
    let out = '';
    let done = false;
    let child;
    const finish = (val) => { if (done) return; done = true; clearTimeout(timer); resolve(val); };
    try {
      child = spawn(bin, ['--version'], {
        windowsHide: true,
        env: Object.assign({}, process.env, { ELAN_AUTO_INSTALL: '0' })
      });
    } catch (_) {
      resolve(null);
      return;
    }
    const timer = setTimeout(() => { try { child.kill(); } catch (_) { /* ignore */ } finish(null); }, timeoutMs);
    child.stdout.on('data', d => { out += d.toString('utf8'); });
    child.stderr.on('data', d => { out += d.toString('utf8'); });
    child.on('error', () => finish(null));
    child.on('close', code => {
      if (code === 0) {
        finish({ found: true, bin, version: out.trim().split(/\r?\n/)[0] || 'Lean 4' });
      } else {
        finish(null);
      }
    });
  });
}

function getLeanBinaryAsync(forceRefresh = false) {
  const fresh = cachedLeanInfo && !forceRefresh && (cachedLeanInfo.found || (Date.now() - leanProbeCheckedAt) <= NOT_FOUND_RECHECK_MS);
  if (fresh) return Promise.resolve(cachedLeanInfo);
  if (leanProbePromise) return leanProbePromise;
  leanProbePromise = (async () => {
    for (const bin of leanCandidates()) {
      const hit = await probeBinAsync(bin);
      if (hit) {
        cachedLeanInfo = hit;
        return hit;
      }
    }
    cachedLeanInfo = { found: false, bin: null, version: '' };
    return cachedLeanInfo;
  })().finally(() => {
    leanProbeCheckedAt = Date.now();
    leanProbePromise = null;
  });
  return leanProbePromise;
}

const proofCache = new Map();

function makeCacheKey(code, version) {
  return crypto.createHash('sha256')
    .update(`${String(version || 'lean4')}\n---\n${String(code || '').replace(/\r\n/g, '\n')}`)
    .digest('hex');
}

function getCached(key) {
  if (!proofCache.has(key)) return null;
  const hit = proofCache.get(key);
  proofCache.delete(key);
  proofCache.set(key, hit);
  return Object.assign({}, hit, { cached: true, duration_ms: 0 });
}

function setCached(key, val) {
  if (proofCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = proofCache.keys().next().value;
    if (oldest !== undefined) proofCache.delete(oldest);
  }
  proofCache.set(key, Object.assign({}, val, { cached: false }));
}

function spawnLeanFileAsync(bin, tmpFile, timeoutMs = COMPILE_TIMEOUT_MS) {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let done = false;
    let timedOut = false;
    let child;
    const finish = (v) => { if (done) return; done = true; clearTimeout(timer); resolve(v); };
    try {
      child = spawn(bin, [tmpFile], {
        windowsHide: true,
        env: Object.assign({}, process.env, { ELAN_AUTO_INSTALL: '0' })
      });
    } catch (err) {
      finish({ status: -1, stdout: '', stderr: '', error: err, timedOut: false });
      return;
    }
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill(); } catch (_) { /* ignore */ }
      finish({ status: -1, stdout, stderr, error: Object.assign(new Error('ETIMEDOUT'), { code: 'ETIMEDOUT' }), timedOut: true });
    }, timeoutMs);
    child.stdout.on('data', d => { if (stdout.length < 512 * 1024) stdout += d.toString('utf8'); });
    child.stderr.on('data', d => { if (stderr.length < 512 * 1024) stderr += d.toString('utf8'); });
    child.on('error', err => finish({ status: -1, stdout, stderr, error: err, timedOut }));
    child.on('close', code => finish({ status: Number.isFinite(code) ? code : 1, stdout, stderr, error: null, timedOut }));
  });
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let body = '';
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      body += chunk.toString('utf8');
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(body || '{}'));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

async function verifyLeanCodeAsync(leanCode, opts = {}) {
  const code = String(leanCode || '').trim();
  const pre = precheckLean(code);
  if (!pre.ok) {
    return {
      ok: false,
      backend: 'lean4',
      engine: 'cloud_run',
      lean_version: (cachedLeanInfo && cachedLeanInfo.version) || '',
      exit_code: -1,
      duration_ms: 0,
      stdout: '',
      stderr: pre.error,
      diagnostics: [pre.error],
      code: pre.code,
      error: pre.error,
      cached: false
    };
  }

  const lean = await getLeanBinaryAsync();
  if (!lean.found) {
    return {
      ok: false,
      backend: 'none',
      engine: 'cloud_run',
      lean_version: '',
      exit_code: -1,
      duration_ms: 0,
      stdout: '',
      stderr: 'Lean 4 binary not found in container.',
      diagnostics: [],
      code: 'ERR_LEAN_RUNNER_UNAVAILABLE',
      error: 'Lean 4 binary not found in container.',
      cached: false
    };
  }

  const cacheKey = makeCacheKey(code, lean.version);
  if (!opts || opts.bypassCache !== true) {
    const hit = getCached(cacheKey);
    if (hit) return hit;
  }

  const tmpFile = path.join(os.tmpdir(), `verify_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.lean`);
  const started = Date.now();
  try {
    fs.writeFileSync(tmpFile, code.replace(/^\uFEFF/, ''), 'utf8');
    const res = await spawnLeanFileAsync(lean.bin, tmpFile, COMPILE_TIMEOUT_MS);
    const durationMs = Date.now() - started;
    const stdout = String(res.stdout || '').trim();
    const stderr = String(res.stderr || '').trim();
    const combined = [stdout, stderr].filter(Boolean).join('\n');
    const diagnostics = combined ? combined.split(/\r?\n/).filter(Boolean).slice(0, 30) : [];

    if (res.timedOut || (res.error && res.error.code === 'ETIMEDOUT')) {
      return {
        ok: false,
        backend: 'lean4',
        engine: 'cloud_run',
        lean_version: lean.version,
        exit_code: -1,
        duration_ms: durationMs,
        stdout,
        stderr,
        diagnostics,
        code: 'ERR_LEAN_RUNNER_TIMEOUT',
        error: `Lean 4 compiler timed out after ${COMPILE_TIMEOUT_MS}ms.`,
        cached: false
      };
    }

    if (/uses 'sorry'|admit/i.test(combined)) {
      return {
        ok: false,
        backend: 'lean4',
        engine: 'cloud_run',
        lean_version: lean.version,
        exit_code: Number.isFinite(res.status) ? res.status : 1,
        duration_ms: durationMs,
        stdout,
        stderr,
        diagnostics,
        code: 'ERR_LEAN_SORRY_DETECTED',
        error: 'Lean 4 compiler reported sorry/admit warning.',
        cached: false
      };
    }

    const passed = !res.error && res.status === 0;
    const out = {
      ok: passed,
      backend: 'lean4',
      engine: 'cloud_run',
      lean_version: lean.version,
      exit_code: Number.isFinite(res.status) ? res.status : (res.error ? -1 : 1),
      duration_ms: durationMs,
      stdout,
      stderr,
      diagnostics,
      code: passed ? 'OK' : 'ERR_LEAN_COMPILE_FAIL',
      error: passed ? '' : (diagnostics[0] || (res.error && res.error.message) || 'Lean 4 compilation failed.'),
      cached: false
    };
    if (passed) setCached(cacheKey, out);
    return out;
  } finally {
    try { if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile); } catch (_) { /* ignore */ }
  }
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    setCorsHeaders(req, res);
    res.writeHead(204);
    res.end();
    return;
  }

  const urlPath = String(req.url || '/').split('?')[0];

  if (req.method === 'GET' && urlPath === '/health') {
    const lean = await getLeanBinaryAsync();
    sendJson(req, res, 200, {
      ok: lean.found,
      available: lean.found,
      backend: lean.found ? 'lean4' : 'none',
      engine: 'cloud_run',
      lean_version: lean.version
    });
    return;
  }

  if (req.method === 'POST' && urlPath === '/verify') {
    try {
      const payload = await readJsonBody(req);
      const result = await verifyLeanCodeAsync(payload.lean_code || '', {
        bypassCache: Boolean(payload.bypass_cache)
      });
      sendJson(req, res, 200, result);
    } catch (err) {
      const status = err && err.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400;
      sendJson(req, res, status, {
        ok: false,
        backend: 'lean4',
        engine: 'cloud_run',
        code: 'ERR_INVALID_REQUEST',
        error: err.message
      });
    }
    return;
  }

  sendJson(req, res, 404, { ok: false, error: 'Not Found' });
});

if (require.main === module) {
  server.listen(PORT, () => {
    getLeanBinaryAsync().then((lean) => {
      console.log(`Lean 4 verifier listening on port ${PORT} (${lean.found ? lean.version : 'lean binary missing'})`);
    });
  });
}

module.exports = { verifyLeanCodeAsync, getLeanBinaryAsync, server };
