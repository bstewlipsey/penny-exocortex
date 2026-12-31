'use strict';

const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const https = require('https');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const ExocortexEngine = require('./exocortex_engine.js');

let cachedLeanBinaryInfo = null;
let leanProbeInFlight = null;
let leanProbeCheckedAt = 0;
const LEAN_NOT_FOUND_RECHECK_MS = 10 * 60 * 1000;
const MAX_LEAN_VERIFY_CACHE = 256;
const leanVerifyCache = new Map();

function leanBinaryCandidates() {
  const candidates = [];
  if (process.env.LEAN_BIN) candidates.push(process.env.LEAN_BIN);
  const homeDir = os.homedir();
  const exeName = process.platform === 'win32' ? 'lean.exe' : 'lean';
  if (homeDir) {
    // Prefer direct toolchain binary over elan shim (~3x faster on Windows)
    const toolchainsDir = path.join(homeDir, '.elan', 'toolchains');
    try {
      if (fs.existsSync(toolchainsDir)) {
        const entries = fs.readdirSync(toolchainsDir)
          .filter(name => /^leanprover--lean4---/i.test(name))
          .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
        for (const entry of entries) {
          const directBin = path.join(toolchainsDir, entry, 'bin', exeName);
          if (fs.existsSync(directBin)) candidates.push(directBin);
        }
      }
    } catch (_) {
      // ignore inaccessible toolchains directory
    }
    candidates.push(path.join(homeDir, '.elan', 'bin', exeName));
  }
  candidates.push(exeName);
  return Array.from(new Set(candidates));
}

function probeLeanCandidateAsync(bin, timeoutMs = 20000) {
  return new Promise((resolve) => {
    let out = '';
    let done = false;
    let child;
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(result);
    };
    try {
      child = spawn(bin, ['--version'], {
        windowsHide: true,
        env: Object.assign({}, process.env, { ELAN_AUTO_INSTALL: '0' })
      });
    } catch (_) {
      resolve(null);
      return;
    }
    const timer = setTimeout(() => {
      try { child.kill(); } catch (_) { /* ignore */ }
      finish(null);
    }, timeoutMs);
    child.stdout.on('data', (d) => { out += d.toString(); });
    child.stderr.on('data', (d) => { out += d.toString(); });
    child.on('error', () => finish(null));
    child.on('close', (code) => {
      if (code === 0) {
        finish({ found: true, binPath: bin, version: out.trim().split(/\r?\n/)[0] || 'Lean 4' });
      } else {
        finish(null);
      }
    });
  });
}

function findLocalLeanBinaryAsync(forceRefresh = false) {
  const fresh = cachedLeanBinaryInfo &&
    !forceRefresh &&
    (cachedLeanBinaryInfo.found || (Date.now() - leanProbeCheckedAt) <= LEAN_NOT_FOUND_RECHECK_MS);
  if (fresh) return Promise.resolve(cachedLeanBinaryInfo);
  if (leanProbeInFlight) return leanProbeInFlight;
  leanProbeInFlight = (async () => {
    for (const bin of leanBinaryCandidates()) {
      const hit = await probeLeanCandidateAsync(bin);
      if (hit) {
        cachedLeanBinaryInfo = hit;
        return hit;
      }
    }
    cachedLeanBinaryInfo = { found: false, binPath: null, version: '' };
    return cachedLeanBinaryInfo;
  })().finally(() => {
    leanProbeCheckedAt = Date.now();
    leanProbeInFlight = null;
  });
  return leanProbeInFlight;
}

function findLocalLeanBinary(forceRefresh = false) {
  const stale = !cachedLeanBinaryInfo ||
    forceRefresh ||
    (!cachedLeanBinaryInfo.found && Date.now() - leanProbeCheckedAt > LEAN_NOT_FOUND_RECHECK_MS);
  if (stale) findLocalLeanBinaryAsync(forceRefresh);
  return cachedLeanBinaryInfo || { found: false, binPath: null, version: '', checking: true };
}

function getLeanCacheKey(leanCode, leanVersion) {
  return crypto.createHash('sha256')
    .update(`${String(leanVersion || 'lean4')}\n---\n${String(leanCode || '').replace(/\r\n/g, '\n')}`)
    .digest('hex');
}

function getCachedLeanResult(cacheKey) {
  if (!leanVerifyCache.has(cacheKey)) return null;
  const hit = leanVerifyCache.get(cacheKey);
  leanVerifyCache.delete(cacheKey);
  leanVerifyCache.set(cacheKey, hit);
  return Object.assign({}, hit, { cached: true, duration_ms: 0 });
}

function setCachedLeanResult(cacheKey, result) {
  if (leanVerifyCache.size >= MAX_LEAN_VERIFY_CACHE) {
    const oldestKey = leanVerifyCache.keys().next().value;
    if (oldestKey !== undefined) leanVerifyCache.delete(oldestKey);
  }
  leanVerifyCache.set(cacheKey, Object.assign({}, result, { cached: false }));
}

function spawnLeanFileAsync(binPath, filePath, timeoutMs = 30000) {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let done = false;
    let timedOut = false;
    let child;
    const finish = (payload) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(payload);
    };
    try {
      child = spawn(binPath, [filePath], {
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
    child.stdout.on('data', (chunk) => {
      if (stdout.length < 512 * 1024) stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      if (stderr.length < 512 * 1024) stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => {
      finish({ status: -1, stdout, stderr, error: err, timedOut });
    });
    child.on('close', (code) => {
      finish({ status: Number.isFinite(code) ? code : 1, stdout, stderr, error: null, timedOut });
    });
  });
}

function proxyRemoteLeanVerify(remoteUrl, leanCode, timeoutMs = 15000) {
  return new Promise((resolve) => {
    try {
      const base = String(remoteUrl || '').trim().replace(/\/+$/, '');
      if (!/^https?:\/\//i.test(base)) {
        resolve({
          ok: false,
          backend: 'none',
          code: ExocortexEngine.ERROR_CODES.ERR_LEAN_RUNNER_UNAVAILABLE,
          error: 'Invalid remote Lean verifier URL.'
        });
        return;
      }
      const targetUrl = new URL(`${base}/verify`);
      const transport = targetUrl.protocol === 'https:' ? https : http;
      const payload = JSON.stringify({ lean_code: String(leanCode || '') });
      const req = transport.request(targetUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload)
        },
        timeout: timeoutMs
      }, (resp) => {
        let raw = '';
        resp.on('data', chunk => { raw += chunk.toString(); });
        resp.on('end', () => {
          try {
            const parsed = JSON.parse(raw || '{}');
            if (resp.statusCode >= 200 && resp.statusCode < 500 && typeof parsed.ok === 'boolean') {
              resolve(parsed);
            } else {
              resolve({
                ok: false,
                backend: 'cloud_run',
                code: ExocortexEngine.ERROR_CODES.ERR_SERVER_HTTP,
                error: parsed.error || `Remote Lean verifier returned HTTP ${resp.statusCode}`
              });
            }
          } catch (err) {
            resolve({
              ok: false,
              backend: 'cloud_run',
              code: ExocortexEngine.ERROR_CODES.ERR_SERVER_HTTP,
              error: `Invalid JSON from remote Lean verifier: ${err.message}`
            });
          }
        });
      });
      req.on('timeout', () => {
        req.destroy();
        resolve({
          ok: false,
          backend: 'cloud_run',
          code: ExocortexEngine.ERROR_CODES.ERR_LEAN_RUNNER_TIMEOUT,
          error: `Remote Lean verifier timed out after ${timeoutMs}ms.`
        });
      });
      req.on('error', (err) => {
        resolve({
          ok: false,
          backend: 'cloud_run',
          code: ExocortexEngine.ERROR_CODES.ERR_LEAN_RUNNER_UNAVAILABLE,
          error: `Remote Lean verifier unreachable: ${err.message}`
        });
      });
      req.write(payload);
      req.end();
    } catch (err) {
      resolve({
        ok: false,
        backend: 'none',
        code: ExocortexEngine.ERROR_CODES.ERR_LEAN_RUNNER_UNAVAILABLE,
        error: err.message
      });
    }
  });
}

async function runRealLean4Verify(leanCode, opts = {}) {
  const pre = ExocortexEngine.precheckLeanContract(leanCode);
  if (!pre.ok) {
    return {
      ok: false,
      backend: 'precheck',
      engine: 'precheck',
      lean_version: '',
      exit_code: -1,
      duration_ms: 0,
      stdout: '',
      stderr: pre.error,
      diagnostics: pre.errors,
      code: pre.code,
      error: pre.error,
      cached: false
    };
  }

  let localLean = findLocalLeanBinary();
  if (!localLean.found && (localLean.checking || leanProbeInFlight)) {
    localLean = await findLocalLeanBinaryAsync();
  }
  if (localLean.found && localLean.binPath) {
    const cacheKey = getLeanCacheKey(leanCode, localLean.version);
    if (!opts || opts.bypassCache !== true) {
      const cached = getCachedLeanResult(cacheKey);
      if (cached) return cached;
    }

    const tmpFile = path.join(os.tmpdir(), `penny_lean_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.lean`);
    const started = Date.now();
    try {
      fs.writeFileSync(tmpFile, String(leanCode || '').replace(/^\uFEFF/, ''), 'utf8');
      const res = await spawnLeanFileAsync(localLean.binPath, tmpFile, Number(opts.timeoutMs) || 30000);
      const durationMs = Date.now() - started;
      const stdout = String(res.stdout || '').trim();
      const stderr = String(res.stderr || '').trim();
      const combined = [stdout, stderr].filter(Boolean).join('\n');
      const diagnostics = combined ? combined.split(/\r?\n/).filter(Boolean).slice(0, 30) : [];

      if (res.timedOut || (res.error && res.error.code === 'ETIMEDOUT')) {
        return {
          ok: false,
          backend: 'lean4',
          engine: 'local_lean4',
          lean_version: localLean.version,
          exit_code: -1,
          duration_ms: durationMs,
          stdout,
          stderr,
          diagnostics,
          code: ExocortexEngine.ERROR_CODES.ERR_LEAN_RUNNER_TIMEOUT,
          error: `Lean 4 compiler timed out after ${Number(opts.timeoutMs) || 30000}ms.`,
          cached: false
        };
      }
      if (/uses 'sorry'|admit/i.test(combined)) {
        return {
          ok: false,
          backend: 'lean4',
          engine: 'local_lean4',
          lean_version: localLean.version,
          exit_code: Number.isFinite(res.status) ? res.status : 1,
          duration_ms: durationMs,
          stdout,
          stderr,
          diagnostics,
          code: ExocortexEngine.ERROR_CODES.ERR_LEAN_SORRY_DETECTED,
          error: 'Lean 4 compiler reported sorry/admit warning.',
          cached: false
        };
      }
      const passed = !res.error && res.status === 0;
      const out = {
        ok: passed,
        backend: 'lean4',
        engine: 'local_lean4',
        lean_version: localLean.version,
        exit_code: Number.isFinite(res.status) ? res.status : (res.error ? -1 : 1),
        duration_ms: durationMs,
        stdout,
        stderr,
        diagnostics,
        code: passed ? 'OK' : ExocortexEngine.ERROR_CODES.ERR_LEAN_COMPILE_FAIL,
        error: passed ? '' : (diagnostics[0] || (res.error && res.error.message) || 'Lean 4 compilation failed.'),
        cached: false
      };
      if (passed) setCachedLeanResult(cacheKey, out);
      return out;
    } finally {
      try { if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile); } catch (_) { /* ignore */ }
    }
  }

  const remoteUrl = String((opts && opts.remoteVerifierUrl) || process.env.LEAN_VERIFIER_URL || '').trim();
  if (remoteUrl) {
    return await proxyRemoteLeanVerify(remoteUrl, leanCode, 15000);
  }

  return {
    ok: false,
    backend: 'none',
    engine: 'none',
    lean_version: '',
    exit_code: -1,
    duration_ms: 0,
    stdout: '',
    stderr: '',
    diagnostics: [],
    code: ExocortexEngine.ERROR_CODES.ERR_LEAN_RUNNER_UNAVAILABLE,
    error: 'Lean 4 compiler is not installed locally and no remote Lean verifier URL is configured.',
    install_hint: 'Install Lean 4 via elan locally or deploy lean-verifier/ to Cloud Run and paste its URL in Penny Menu.'
  };
}

module.exports = {
  leanBinaryCandidates,
  findLocalLeanBinaryAsync,
  findLocalLeanBinary,
  getLeanCacheKey,
  getCachedLeanResult,
  setCachedLeanResult,
  proxyRemoteLeanVerify,
  runRealLean4Verify
};
