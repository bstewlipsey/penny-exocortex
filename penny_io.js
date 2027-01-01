'use strict';

// Unified backend state-file & HTTP/HTTPS JSON helpers promoted from Penny's
// Lean 4-verified leaf rooms:
//   - room-exo-leaf-io-atomic-state (STE hash: a1916a256365daae)
//   - room-exo-leaf-io-http-json    (STE hash: 304d099c4efc4e0a)
// Replaces duplicated copies across server.js, penny-mcp/server.js, penny_cli.js,
// pc_worker.js, and tests/run_all.js.

const fs = require('fs');
const http = require('http');
const https = require('https');
const path = require('path');

function writeJsonAtomic(targetPath, data, opts = {}) {
  const dir = path.dirname(targetPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const suffix = (opts && opts.trailingNewline) ? '\n' : '';
  const serialized = JSON.stringify(data, null, 2) + suffix;
  const tempPath = `${targetPath}.tmp.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}`;
  try {
    const writeOpts = (opts && opts.mode) ? { encoding: 'utf8', mode: opts.mode } : 'utf8';
    fs.writeFileSync(tempPath, serialized, writeOpts);
    fs.renameSync(tempPath, targetPath);
    if (opts && opts.mode) {
      try { fs.chmodSync(targetPath, opts.mode); } catch (_) { /* ignore chmod failures on Windows */ }
    }
  } catch (err) {
    try { if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath); } catch (_) { /* ignore cleanup error */ }
    throw err;
  }
}

function readConsoleStateFile(filePath, EngineRef, opts = {}) {
  const createIfMissing = !(opts && opts.createIfMissing === false);
  const withMeta = Boolean(opts && opts.withMeta);
  try {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(filePath)) {
      const init = EngineRef.createInitialConsoleState();
      if (createIfMissing) writeJsonAtomic(filePath, init);
      return withMeta ? { exists: false, state: init, size_bytes: 0 } : init;
    }
    const rawText = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(rawText || '{}');
    const state = EngineRef.ensureConsoleState(parsed);
    return withMeta ? { exists: true, state, size_bytes: Buffer.byteLength(rawText, 'utf8') } : state;
  } catch (err) {
    if (opts && opts.throwOnParseError) throw err;
    const fallback = EngineRef.createInitialConsoleState();
    return withMeta ? { exists: false, state: fallback, size_bytes: 0 } : fallback;
  }
}

function writeConsoleStateFile(filePath, consoleState, EngineRef) {
  const normalized = EngineRef.ensureConsoleState(consoleState);
  writeJsonAtomic(filePath, normalized);
  return normalized;
}

function httpRequestRaw(urlStr, opts = {}) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(String(urlStr || ''));
    } catch (err) {
      reject(err);
      return;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      reject(new Error(`ERR_INVALID_PROTOCOL: Unsupported protocol "${parsed.protocol}" (only http: and https: allowed)`));
      return;
    }
    const mod = parsed.protocol === 'https:' ? https : http;
    const method = String(opts.method || 'GET').toUpperCase();
    const timeoutMs = Number(opts.timeoutMs) || 15000;
    const reqHeaders = Object.assign({}, opts.headers || {});
    let bodyStr = '';
    if (opts.body !== undefined && opts.body !== null && opts.body !== '') {
      if (typeof opts.body === 'string') {
        bodyStr = opts.body;
      } else {
        bodyStr = JSON.stringify(opts.body);
        if (!reqHeaders['Content-Type'] && !reqHeaders['content-type']) {
          reqHeaders['Content-Type'] = 'application/json';
        }
      }
    }
    if (bodyStr && !reqHeaders['Content-Length'] && !reqHeaders['content-length']) {
      reqHeaders['Content-Length'] = Buffer.byteLength(bodyStr, 'utf8');
    }
    const req = mod.request({
      hostname: parsed.hostname,
      port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
      path: parsed.pathname + parsed.search,
      method,
      headers: reqHeaders,
      timeout: timeoutMs
    }, (resp) => {
      let raw = '';
      resp.on('data', (chunk) => { raw += chunk.toString('utf8'); });
      resp.on('end', () => {
        let json = null;
        try { json = raw ? JSON.parse(raw) : null; } catch (_) { json = null; }
        const status = resp.statusCode || 0;
        resolve({ status, ok: status >= 200 && status < 300, raw, json });
      });
    });
    req.on('timeout', () => {
      const msg = opts.timeoutMessage || `HTTP timeout after ${timeoutMs}ms (${method} ${parsed.pathname})`;
      req.destroy(new Error(msg));
    });
    req.on('error', reject);
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

async function httpRequestJson(urlStr, methodOrOpts = 'GET', bodyOrNull = null, timeoutMs = 15000) {
  let reqOpts;
  if (methodOrOpts && typeof methodOrOpts === 'object') {
    reqOpts = {
      method: methodOrOpts.method || 'GET',
      headers: methodOrOpts.headers || {},
      body: methodOrOpts.body,
      timeoutMs: methodOrOpts.timeoutMs || 15000,
      timeoutMessage: methodOrOpts.timeoutMessage || ''
    };
  } else {
    reqOpts = {
      method: String(methodOrOpts || 'GET').toUpperCase(),
      headers: {},
      body: bodyOrNull !== null && bodyOrNull !== undefined ? bodyOrNull : undefined,
      timeoutMs: Number(timeoutMs) || 15000
    };
  }
  const resp = await httpRequestRaw(urlStr, reqOpts);
  return {
    ok: resp.ok,
    status: resp.status,
    raw: resp.raw,
    json: (resp.json && typeof resp.json === 'object') ? resp.json : {}
  };
}

async function probeHttpJson(urlStr, method = 'GET', bodyObj = null, timeoutMs = 2000) {
  try {
    const resp = await httpRequestRaw(urlStr, {
      method,
      body: bodyObj !== null && bodyObj !== undefined ? bodyObj : undefined,
      timeoutMs
    });
    return {
      ok: resp.ok,
      status: resp.status,
      json: (resp.json && typeof resp.json === 'object') ? resp.json : null,
      raw: String(resp.raw || '').slice(0, 500)
    };
  } catch (err) {
    return { ok: false, status: 0, error: err && err.message ? err.message : String(err) };
  }
}

module.exports = {
  writeJsonAtomic,
  readConsoleStateFile,
  writeConsoleStateFile,
  httpRequestRaw,
  httpRequestJson,
  probeHttpJson
};
