(function () {
  'use strict';

  const Engine = window.ExocortexEngine;
  const CONSOLE_LOCAL_KEY = 'exocortex_console_v4';
  const FIREBASE_AUTH_STORAGE_KEY = 'exocortex_firebase_auth_v1';
  const FIREBASE_WEB_API_KEY_STORAGE = 'exocortex_firebase_web_api_key';
  const DEFAULT_FIREBASE_DB_URL = '';
  const OWNER_FIREBASE_UID = '';
  const DEFAULT_GEMINI_KEY = '';
  const ALLOWED_TEXT_EXT = /\.(txt|md|markdown|docx|js|ts|jsx|tsx|py|gs|html|css|json|csv|yaml|yml|log)$/i;
  const IGNORED_PATH_SEGMENTS = /(?:^|\/)(?:node_modules|\.git|dist|build|\.next|\.firebase|__pycache__)(?:\/|$)/i;
  const MAX_FILE_BYTES = 150 * 1024;
  const MAX_DOCX_BYTES = 512 * 1024;
  const MAX_FILES_PER_BATCH = 40;

  let consoleState = Engine.createInitialConsoleState();
  let serverOnline = false;
  let forceOfflineLocal = false;
  let visibleSeqs = new Set();
  let isScrolledUp = false;
  let scrollDebounceTimer = null;
  let msgObserver = null;
  let sseSource = null;
  let fbRefreshPromise = null;
  let isSending = false;
  let localXrayCards = [];
  let lastBuildOutput = null;
  const CONSOLE_TRACE_LOCAL_KEY = 'exocortex_console_trace_v4';
  const LEAN_VERIFIER_URL_KEY = 'exocortex_lean_verifier_url';
  const MAX_LOCAL_TRACE = 100;
  let localTraceLog = [];
  let cachedLeanStatus = null;
  let showArchivedMessages = false;
  let archiveRoomFilter = 'ALL';
  let drawerRoomSearch = '';
  let lastRenderedFeedHtml = null;
  let lastRenderedDrawerRoomsHtml = null;
  let slashMenuOpen = false;
  let slashMenuMatches = [];
  let slashMenuIndex = 0;

  const SLASH_COMMANDS = [
    { cmd: '/tree', icon: '🌳', desc: 'See all topics, notes, and open questions' },
    { cmd: '/room', icon: '📁', desc: 'Look inside the topic you are in right now' },
    { cmd: '/yaml', icon: '📄', desc: 'View active topic YAML spec (always in AI vision)' },
    { cmd: '/ste', icon: '📐', desc: 'Inspect/compile Formal STE spec & accuracy certificate' },
    { cmd: '/rulebook', icon: '📖', desc: 'Read Formal STE ↔ Lean 4 Language Rulebook (AI + Human guide)' },
    { cmd: '/certify', icon: '🏅', desc: 'Certify project-wide Formal STE consistency & Lean 4 proofs' },
    { cmd: '/lean-code', icon: '🔍', desc: 'Inspect raw Lean 4 proof for this topic' },
    { cmd: '/next', icon: '⚡', desc: 'Jump straight to your #1 blocker (clean slate)' },
    { cmd: '/clear', icon: '🧹', desc: 'Clear thinking window (keep all rooms & memory)' },
    { cmd: '/fresh', icon: '✨', desc: 'Start a clean-slate window on this room' },
    { cmd: '/urgent', icon: '🚦', desc: 'See all blockers ranked toward completion' },
    { cmd: '/missing', icon: '🧭', desc: 'Check operational completeness & missing details' },
    { cmd: '/diagnostics', icon: '📊', desc: 'Open 6-Metric Focus Compass, 2D scatter plot & filter table' },
    { cmd: '/history', icon: '🗂️', desc: 'Filter and pull saved & cleared chat history by room' },
    { cmd: '/search', icon: '🔎', desc: 'Search nodes & saved chat by topic (e.g. /search billing)' },
    { cmd: '/related', icon: '🧲', desc: 'Rank all nodes by % contract & topic relatedness to this room' },
    { cmd: '/questions', icon: '❓', desc: 'See open questions or clashes to resolve' },
    { cmd: '/focus', icon: '👁️', desc: 'See what Penny is looking at right now' },
    { cmd: '/build', icon: '🚀', desc: 'Run verified code build pass' },
    { cmd: '/generate', icon: '📦', desc: 'Assemble project output (program/report/article) via generate_program' },
    { cmd: '/lean', icon: '🧪', desc: 'Check Lean 4 verifier status' },
    { cmd: '/trace', icon: '📋', desc: 'View Flight Recorder log & error codes' },
    { cmd: '/export', icon: '⬇', desc: 'Download full Trace JSON log' },
    { cmd: '/help', icon: '❔', desc: 'Show all commands in chat' }
  ];

  function isHostedOnFirebase() {
    const h = (window.location && window.location.hostname) || '';
    return /\.(web\.app|firebaseapp\.com)$/i.test(h);
  }

  function getServerBaseUrl() {
    if (window.location.protocol === 'file:') return 'http://localhost:3000';
    return '';
  }

  function getDeviceId() {
    return window.innerWidth <= 768 ? 'mobile' : 'pc';
  }

  function getEffectiveGeminiKey() {
    return String(localStorage.getItem('exocortex_gemini_key') || DEFAULT_GEMINI_KEY || '').trim();
  }

  function getFirebaseDbUrl() {
    return String(localStorage.getItem('exocortex_firebase_db_url') || DEFAULT_FIREBASE_DB_URL || '').trim().replace(/\/+$/, '');
  }

  function getFirebaseWebApiKey() {
    return String(localStorage.getItem(FIREBASE_WEB_API_KEY_STORAGE) || '').trim();
  }

  function getFirebaseAuthState() {
    try {
      const raw = localStorage.getItem(FIREBASE_AUTH_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || (!parsed.idToken && !parsed.refreshToken)) return null;
      return parsed;
    } catch (_) {
      return null;
    }
  }

  function getRtdbNamespace() {
    const auth = getFirebaseAuthState();
    const uid = auth && auth.uid ? String(auth.uid).trim() : '';
    if (!uid || uid === OWNER_FIREBASE_UID) return '/exocortex_v36';
    return `/users/${encodeURIComponent(uid)}`;
  }

  function saveFirebaseAuthState(authObj) {
    try {
      if (!authObj) {
        localStorage.removeItem(FIREBASE_AUTH_STORAGE_KEY);
      } else {
        localStorage.setItem(FIREBASE_AUTH_STORAGE_KEY, JSON.stringify({
          email: String(authObj.email || ''),
          uid: String(authObj.uid || ''),
          idToken: String(authObj.idToken || ''),
          refreshToken: String(authObj.refreshToken || ''),
          expiresAt: Number(authObj.expiresAt || 0)
        }));
      }
    } catch (_) {}
  }

  async function bootstrapFirebaseHostingConfig() {
    try {
      const res = await fetch('/__/firebase/init.json');
      if (res && res.ok) {
        const cfg = await res.json().catch(() => null);
        if (cfg && cfg.apiKey) localStorage.setItem(FIREBASE_WEB_API_KEY_STORAGE, String(cfg.apiKey).trim());
        if (cfg && cfg.databaseURL) localStorage.setItem('exocortex_firebase_db_url', String(cfg.databaseURL).trim().replace(/\/+$/, ''));
      }
    } catch (_) {}
  }

  async function refreshFirebaseIdToken() {
    if (fbRefreshPromise) return fbRefreshPromise;
    const auth = getFirebaseAuthState();
    let apiKey = getFirebaseWebApiKey();
    if (!auth || !auth.refreshToken) return null;
    if (!apiKey) {
      await bootstrapFirebaseHostingConfig();
      apiKey = getFirebaseWebApiKey();
    }
    if (!apiKey) return null;
    fbRefreshPromise = (async () => {
      try {
        const body = `grant_type=refresh_token&refresh_token=${encodeURIComponent(auth.refreshToken)}`;
        const res = await fetch(`https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(apiKey)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.id_token) return null;
        const expiresSec = Math.max(60, Number(data.expires_in || 3600));
        saveFirebaseAuthState({
          email: auth.email,
          uid: data.user_id || auth.uid || '',
          idToken: data.id_token,
          refreshToken: data.refresh_token || auth.refreshToken,
          expiresAt: Date.now() + expiresSec * 1000
        });
        return data.id_token;
      } catch (_) {
        return null;
      } finally {
        fbRefreshPromise = null;
      }
    })();
    return fbRefreshPromise;
  }

  async function getValidFirebaseIdToken(forceRefresh = false) {
    const auth = getFirebaseAuthState();
    if (!auth) return null;
    if (!forceRefresh && auth.idToken && Date.now() < (Number(auth.expiresAt || 0) - 120000)) {
      return auth.idToken;
    }
    return await refreshFirebaseIdToken();
  }

  async function serverFetch(path, options = {}) {
    const base = getServerBaseUrl();
    const token = await getValidFirebaseIdToken();
    const headers = Object.assign({}, options.headers || {});
    if (token) headers['Authorization'] = `Bearer ${token}`;
    return fetch(`${base}${path}`, Object.assign({}, options, { headers }));
  }

  async function firebaseRtdbFetch(path, options = {}) {
    const fbUrl = getFirebaseDbUrl();
    const token = await getValidFirebaseIdToken();
    if (!fbUrl || !token) return null;
    const build = (t) => `${fbUrl}${path}?auth=${encodeURIComponent(t)}`;
    let res = await fetch(build(token), options);
    if (res.status === 401) {
      const fresh = await getValidFirebaseIdToken(true);
      if (fresh) res = await fetch(build(fresh), options);
    }
    return res;
  }

  async function pullCloudSettingsFromFirebase() {
    if (!getFirebaseAuthState()) return null;
    try {
      const res = await firebaseRtdbFetch(`${getRtdbNamespace()}/settings.json`);
      if (!res || !res.ok) return null;
      const data = await res.json();
      const curKey = String(localStorage.getItem('exocortex_gemini_key') || '').trim();
      const cloudKey = (data && typeof data === 'object' && data.gemini_api_key)
        ? String(data.gemini_api_key).trim()
        : '';
      if (cloudKey && (!curKey || curKey === DEFAULT_GEMINI_KEY)) {
        localStorage.setItem('exocortex_gemini_key', cloudKey);
        renderDrawer();
      } else if (!cloudKey && curKey && curKey !== DEFAULT_GEMINI_KEY) {
        // Backfill already-saved phone/browser key up to owner-locked Firebase settings
        await pushCloudSettingsToFirebase({ gemini_api_key: curKey });
      }
      return data;
    } catch (_) {
      return null;
    }
  }

  async function pushCloudSettingsToFirebaseDetailed(patch = {}) {
    if (!getFirebaseAuthState()) return { ok: false, reason: 'not signed in' };
    try {
      const payload = Object.assign({}, patch, { updated_at: new Date().toISOString() });
      const res = await firebaseRtdbFetch(`${getRtdbNamespace()}/settings.json`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res) return { ok: false, reason: 'auth token expired' };
      if (!res.ok) return { ok: false, status: res.status, reason: `HTTP ${res.status}` };
      return { ok: true, status: res.status };
    } catch (err) {
      return { ok: false, reason: (err && err.message) ? err.message : 'network error' };
    }
  }

  async function pushCloudSettingsToFirebase(patch = {}) {
    const r = await pushCloudSettingsToFirebaseDetailed(patch);
    return Boolean(r && r.ok);
  }

  function saveLocalConsoleState() {
    try {
      localStorage.setItem(CONSOLE_LOCAL_KEY, JSON.stringify(consoleState));
    } catch (_) {}
  }

  function loadLocalConsoleState() {
    try {
      const raw = JSON.parse(localStorage.getItem(CONSOLE_LOCAL_KEY) || 'null');
      if (raw) consoleState = Engine.ensureConsoleState(raw);
    } catch (_) {}
  }

  function loadLocalTraceLog() {
    try {
      const raw = JSON.parse(localStorage.getItem(CONSOLE_TRACE_LOCAL_KEY) || '[]');
      localTraceLog = Array.isArray(raw) ? raw.slice(-MAX_LOCAL_TRACE) : [];
    } catch (_) {
      localTraceLog = [];
    }
  }

  function saveLocalTraceLog() {
    try {
      localStorage.setItem(CONSOLE_TRACE_LOCAL_KEY, JSON.stringify(localTraceLog.slice(-MAX_LOCAL_TRACE)));
    } catch (_) {}
  }

  function clipTraceText(str, maxChars) {
    const s = String(str || '');
    if (s.length <= maxChars) return s;
    return s.slice(0, maxChars) + `\n... [truncated ${s.length - maxChars} chars]`;
  }

  function recordTrace(entry, opts = {}) {
    const ts = new Date().toISOString();
    const fullEntry = {
      id: `tr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      ts,
      kind: String((entry && entry.kind) || 'event'),
      ok: Boolean(entry && entry.ok),
      code: String((entry && entry.code) || ((entry && entry.ok) ? 'OK' : 'ERR_UNKNOWN')),
      summary: String((entry && entry.summary) || ''),
      active_room_id: (entry && entry.active_room_id) || (consoleState && consoleState.active_room_id) || 'room-general',
      details: (entry && entry.details && typeof entry.details === 'object') ? entry.details : {}
    };
    localTraceLog.push(fullEntry);
    if (localTraceLog.length > MAX_LOCAL_TRACE) {
      localTraceLog = localTraceLog.slice(-MAX_LOCAL_TRACE);
    }
    saveLocalTraceLog();

    if (!opts.skipStateAppend && consoleState && typeof Engine.appendTraceEntry === 'function') {
      const d = fullEntry.details || {};
      Engine.appendTraceEntry(consoleState, {
        id: fullEntry.id,
        ts: fullEntry.ts,
        kind: fullEntry.kind,
        ok: fullEntry.ok,
        code: fullEntry.code,
        summary: fullEntry.summary,
        active_room_id: fullEntry.active_room_id,
        details: {
          model_used: d.model_used || null,
          http_status: d.http_status || null,
          latency_ms: d.latency_ms !== undefined ? d.latency_ms : null,
          zone_tokens_est: d.zone_tokens_est,
          exit_code: d.exit_code,
          gatekeeper: d.gatekeeper || undefined,
          error_detail: d.error_detail || undefined
        }
      });
    }
    return fullEntry;
  }

  window.exportConsoleTraceJson = function () {
    const stats = Engine.getGrowthStats(consoleState);
    const errors = localTraceLog.filter(e => e && e.ok === false);
    const payload = {
      exported_at: new Date().toISOString(),
      url: window.location ? window.location.href : '',
      device_id: getDeviceId(),
      hosted_on_firebase: isHostedOnFirebase(),
      server_online: serverOnline,
      lean_status: cachedLeanStatus,
      growth_stats: stats,
      error_summary: {
        total_events: localTraceLog.length,
        total_errors: errors.length,
        error_codes: errors.map(e => ({ ts: e.ts, kind: e.kind, code: e.code, summary: e.summary }))
      },
      state_summary: {
        active_room_id: consoleState.active_room_id,
        room_count: Object.keys(consoleState.rooms || {}).length,
        message_count: (consoleState.messages || []).length,
        pending_proposals: (consoleState.proposals || []).filter(p => p.status === 'pending')
      },
      trace_log: localTraceLog
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `penny-trace-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 200);
    return payload;
  };

  function getLeanVerifierUrl() {
    return String(localStorage.getItem(LEAN_VERIFIER_URL_KEY) || '').trim().replace(/\/+$/, '');
  }

  async function refreshLeanStatus() {
    const remoteUrl = getLeanVerifierUrl();
    let statusObj = {
      ok: false,
      available: false,
      engine: 'none',
      lean_version: '',
      worker_online: false,
      host: '',
      last_seen: 0,
      remote_url: remoteUrl
    };
    if (serverOnline && !isHostedOnFirebase()) {
      try {
        const res = await serverFetch('/api/lean/status');
        if (res && res.ok) {
          const data = await res.json().catch(() => null);
          if (data) {
            statusObj = Object.assign(statusObj, data, { remote_url: remoteUrl });
          }
        }
      } catch (err) {
        recordTrace({
          kind: 'lean_status',
          ok: false,
          code: Engine.ERROR_CODES.ERR_SERVER_HTTP,
          summary: 'Local /api/lean/status check failed',
          details: { error_detail: err.message }
        });
      }
    }
    if (getFirebaseAuthState()) {
      try {
        const res = await firebaseRtdbFetch(`${getRtdbNamespace()}/worker_status.json`);
        if (res && res.ok) {
          const data = await res.json().catch(() => null);
          if (data && typeof data === 'object') {
            const lastSeen = Number(data.last_seen || 0);
            const isFresh = Boolean(data.online) && lastSeen > 0 && (Date.now() - lastSeen < 60000);
            statusObj.host = String(data.host || 'PC');
            statusObj.last_seen = lastSeen;
            statusObj.worker_online = isFresh;
            if (!statusObj.available && isFresh && data.lean_installed) {
              statusObj.ok = true;
              statusObj.available = true;
              statusObj.engine = 'pc_cloud_worker';
              statusObj.lean_version = String(data.lean_version || '');
            }
          }
        }
      } catch (_) {}
    }
    if (!statusObj.available && remoteUrl) {
      try {
        const res = await fetch(`${remoteUrl}/health`);
        if (res && res.ok) {
          const data = await res.json().catch(() => null);
          if (data && data.available) {
            statusObj = Object.assign(statusObj, {
              ok: true,
              available: true,
              engine: data.engine || 'cloud_run',
              lean_version: data.lean_version || '',
              remote_url: remoteUrl
            });
          }
        }
      } catch (err) {
        recordTrace({
          kind: 'lean_status',
          ok: false,
          code: Engine.ERROR_CODES.ERR_LEAN_RUNNER_UNAVAILABLE,
          summary: 'Remote Lean verifier /health failed',
          details: { error_detail: err.message }
        });
      }
    }
    cachedLeanStatus = statusObj;
    renderDrawer();
    return statusObj;
  }

  async function pairLocalPcWorker() {
    if (!serverOnline || isHostedOnFirebase()) return false;
    const auth = getFirebaseAuthState();
    const apiKey = getFirebaseWebApiKey();
    if (!auth || !auth.refreshToken || !apiKey) return false;
    try {
      const res = await serverFetch('/api/worker/pair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          refreshToken: auth.refreshToken,
          apiKey,
          dbUrl: getFirebaseDbUrl(),
          email: auth.email || ''
        })
      });
      return Boolean(res && res.ok);
    } catch (_) {
      return false;
    }
  }

  async function submitCloudProcessorJob(type, payload, timeoutMs = 35000) {
    if (!getFirebaseAuthState()) {
      return { ok: false, queued: false, error: 'Firebase auth required.' };
    }
    const jobId = `job-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const jobPath = `${getRtdbNamespace()}/jobs/${encodeURIComponent(jobId)}.json`;
    const body = {
      id: jobId,
      type: String(type || 'verify_lean'),
      status: 'pending',
      created_at: Date.now(),
      device_id: getDeviceId(),
      payload: payload || {}
    };
    const putRes = await firebaseRtdbFetch(jobPath, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (!putRes || !putRes.ok) {
      return { ok: false, queued: false, jobId, error: `Failed to submit cloud job (HTTP ${putRes ? putRes.status : 0})` };
    }
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 700));
      const getRes = await firebaseRtdbFetch(jobPath);
      if (getRes && getRes.ok) {
        const job = await getRes.json().catch(() => null);
        if (job && (job.status === 'done' || job.status === 'error')) {
          return { ok: true, jobId, job };
        }
      }
    }
    return { ok: false, queued: true, jobId };
  }

  window.saveDrawerLeanUrl = async function () {
    const val = String(document.getElementById('drawer_lean_url')?.value || '').trim().replace(/\/+$/, '');
    if (val) localStorage.setItem(LEAN_VERIFIER_URL_KEY, val);
    else localStorage.removeItem(LEAN_VERIFIER_URL_KEY);
    await refreshLeanStatus();
  };

  async function verifyLeanProof(leanCode, opts = {}) {
    const pre = Engine.precheckLeanContract(leanCode);
    if (!pre.ok) {
      const out = {
        ok: false,
        backend: 'precheck',
        engine: 'client_precheck',
        exit_code: -1,
        duration_ms: 0,
        diagnostics: pre.errors || [pre.error],
        code: pre.code,
        error: pre.error
      };
      recordTrace({
        kind: 'lean_verify',
        ok: false,
        code: out.code,
        summary: `Lean precheck failed: ${out.error}`,
        details: { engine: out.engine, exit_code: -1, error_detail: out.error }
      });
      return { ok: false, code: out.code, verification: out, collapse_result: null };
    }

    const remoteUrl = getLeanVerifierUrl();
    if (serverOnline && !isHostedOnFirebase()) {
      try {
        const res = await serverFetch('/api/lean/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            lean_code: leanCode,
            room_id: opts.roomId || consoleState.active_room_id,
            collapse_on_pass: Boolean(opts.collapseOnPass),
            remote_verifier_url: remoteUrl
          })
        });
        const data = await res.json().catch(() => ({}));
        if (data && data.state) {
          consoleState = Engine.ensureConsoleState(data.state);
          saveLocalConsoleState();
          pushFirebaseConsole();
          renderAll();
        }
        const v = data.verification || { ok: Boolean(data.ok), code: data.code || Engine.ERROR_CODES.ERR_SERVER_HTTP, error: data.error || `HTTP ${res.status}` };
        recordTrace({
          kind: 'lean_verify',
          ok: Boolean(v.ok),
          code: v.code || (v.ok ? 'OK' : Engine.ERROR_CODES.ERR_LEAN_COMPILE_FAIL),
          summary: v.ok ? `Lean 4 verified (${v.engine || 'local_lean4'})` : `Lean 4 rejected (${v.code})`,
          details: { engine: v.engine, exit_code: v.exit_code, latency_ms: v.duration_ms, error_detail: v.error || '' }
        }, { skipStateAppend: true });
        return { ok: Boolean(v.ok), code: v.code, verification: v, collapse_result: data.collapse_result || null };
      } catch (err) {
        const out = {
          ok: false,
          backend: 'none',
          engine: 'local_server',
          exit_code: -1,
          code: Engine.ERROR_CODES.ERR_SERVER_HTTP,
          error: err.message
        };
        recordTrace({
          kind: 'lean_verify',
          ok: false,
          code: out.code,
          summary: `Lean verify request error: ${err.message}`,
          details: { error_detail: err.message }
        });
        return { ok: false, code: out.code, verification: out, collapse_result: null };
      }
    }

    if (getFirebaseAuthState()) {
      const outEl = document.getElementById('drawer_lean_output');
      if (outEl) {
        outEl.textContent = 'Sent to cloud mailbox — waiting for PC processor...';
        outEl.className = 'lean-test-output';
      }
      const targetRoomId = opts.roomId || consoleState.active_room_id;
      const jobType = opts.collapseOnPass ? 'verify_and_collapse' : 'verify_lean';
      const jobRes = await submitCloudProcessorJob(jobType, {
        lean_code: leanCode,
        room_id: targetRoomId,
        collapse_on_pass: Boolean(opts.collapseOnPass)
      });
      if (jobRes.ok && jobRes.job && jobRes.job.status === 'done' && jobRes.job.result && jobRes.job.result.verification) {
        const v = jobRes.job.result.verification;
        const collapseResult = jobRes.job.result.collapse_result || null;
        if (opts.collapseOnPass && v.ok) {
          await pullFirebaseConsole();
          renderAll();
        }
        recordTrace({
          kind: 'lean_verify',
          ok: Boolean(v.ok),
          code: v.code || (v.ok ? 'OK' : Engine.ERROR_CODES.ERR_LEAN_COMPILE_FAIL),
          summary: v.ok ? `Lean 4 verified via PC Processor (${v.duration_ms || 0}ms)` : `Lean 4 rejected via PC Processor (${v.code || 'ERR'})`,
          details: { engine: 'pc_cloud_worker', exit_code: v.exit_code, latency_ms: v.duration_ms, error_detail: v.error || '' }
        });
        return { ok: Boolean(v.ok), code: v.code || (v.ok ? 'OK' : 'ERR_LEAN_COMPILE_FAIL'), verification: v, collapse_result: collapseResult };
      }
      if (jobRes.ok && jobRes.job && jobRes.job.status === 'error') {
        const errMsg = jobRes.job.error || 'PC worker failed to execute Lean verification.';
        const out = {
          ok: false,
          backend: 'pc_cloud_worker',
          engine: 'pc_cloud_worker',
          exit_code: -1,
          code: Engine.ERROR_CODES.ERR_SERVER_HTTP,
          error: errMsg
        };
        recordTrace({
          kind: 'lean_verify',
          ok: false,
          code: out.code,
          summary: errMsg,
          details: { engine: 'pc_cloud_worker', error_detail: errMsg }
        });
        return { ok: false, code: out.code, verification: out, collapse_result: null };
      }
      if (jobRes.queued) {
        const queuedOut = {
          ok: false,
          backend: 'pc_cloud_worker',
          engine: 'pc_cloud_worker',
          exit_code: -1,
          code: 'ERR_PC_WORKER_QUEUED',
          error: `Queued in cloud (${jobRes.jobId}) — your PC will process it when online.`
        };
        recordTrace({
          kind: 'lean_verify',
          ok: false,
          code: queuedOut.code,
          summary: queuedOut.error,
          details: { engine: 'pc_cloud_worker', job_id: jobRes.jobId }
        });
        return { ok: false, code: queuedOut.code, verification: queuedOut, collapse_result: null };
      }
    }

    if (remoteUrl) {
      try {
        const res = await fetch(`${remoteUrl}/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lean_code: leanCode })
        });
        const v = await res.json().catch(() => ({}));
        let collapseResult = null;
        if (opts.collapseOnPass && v && v.ok) {
          collapseResult = Engine.verify_and_collapse(consoleState, opts.roomId || consoleState.active_room_id, {
            lean_code: leanCode,
            lean_verification: v
          });
          saveLocalConsoleState();
          pushFirebaseConsole();
          renderAll();
        }
        recordTrace({
          kind: 'lean_verify',
          ok: Boolean(v && v.ok),
          code: (v && v.code) || (v && v.ok ? 'OK' : Engine.ERROR_CODES.ERR_LEAN_COMPILE_FAIL),
          summary: (v && v.ok) ? `Lean 4 verified (cloud_run, ${v.duration_ms}ms)` : `Lean 4 rejected (${(v && v.code) || 'ERR'})`,
          details: { engine: v && v.engine, exit_code: v && v.exit_code, latency_ms: v && v.duration_ms, error_detail: (v && v.error) || '' }
        });
        return { ok: Boolean(v && v.ok), code: (v && v.code) || 'ERR_LEAN_COMPILE_FAIL', verification: v, collapse_result: collapseResult };
      } catch (err) {
        const out = {
          ok: false,
          backend: 'cloud_run',
          engine: 'cloud_run',
          exit_code: -1,
          code: Engine.ERROR_CODES.ERR_LEAN_RUNNER_UNAVAILABLE,
          error: `Cloud Run Lean verifier unreachable: ${err.message}`
        };
        recordTrace({
          kind: 'lean_verify',
          ok: false,
          code: out.code,
          summary: out.error,
          details: { error_detail: err.message }
        });
        return { ok: false, code: out.code, verification: out, collapse_result: null };
      }
    }

    const unavail = {
      ok: false,
      backend: 'none',
      engine: 'none',
      exit_code: -1,
      diagnostics: ['Precheck passed, but no real Lean 4 compiler runner is connected.'],
      code: Engine.ERROR_CODES.ERR_LEAN_RUNNER_UNAVAILABLE,
      error: 'No Lean 4 runner connected (local server offline and no Cloud Run URL saved).'
    };
    recordTrace({
      kind: 'lean_verify',
      ok: false,
      code: unavail.code,
      summary: unavail.error,
      details: { engine: 'none', exit_code: -1, error_detail: unavail.error }
    });
    return { ok: false, code: unavail.code, verification: unavail, collapse_result: null };
  }

  function renderDrawerLeanOutput(res) {
    const outEl = document.getElementById('drawer_lean_output');
    if (!outEl) return;
    const v = (res && res.verification) || {};
    const lines = [
      `status: ${v.ok ? 'PASS' : 'REJECTED'}`,
      `code: ${v.code || (res && res.code) || 'UNKNOWN'}`,
      `engine: ${v.engine || v.backend || 'none'}${v.lean_version ? ' (' + v.lean_version + ')' : ''}`,
      `exit_code: ${v.exit_code !== undefined ? v.exit_code : -1}${Number.isFinite(Number(v.duration_ms)) ? ' | ' + v.duration_ms + 'ms' : ''}`
    ];
    if (v.error) lines.push(`error: ${v.error}`);
    if (Array.isArray(v.diagnostics) && v.diagnostics.length) {
      lines.push('diagnostics:', ...v.diagnostics.slice(0, 6).map(d => `  ${d}`));
    }
    if (res && res.collapse_result) {
      if (!res.collapse_result.ok && res.collapse_result.code === 'ERR_SPEC_WEAKENED') {
        lines.push(`meaning_check: BLOCKED (ERR_SPEC_WEAKENED) — ${res.collapse_result.error}`);
      } else {
        lines.push(`collapse: ${res.collapse_result.ok ? 'VERIFIED_COLLAPSED' : (res.collapse_result.code || res.collapse_result.error)}`);
        const ste = res.collapse_result.lean_verification && res.collapse_result.lean_verification.ste_back_translation;
        if (res.collapse_result.ok && ste && ste.ste_sentence) {
          lines.push(`meaning_check: OK (${ste.ste_sentence})`);
        }
      }
    }
    const collapseBlocked = Boolean(res && res.collapse_result && !res.collapse_result.ok && res.collapse_result.code === 'ERR_SPEC_WEAKENED');
    outEl.textContent = lines.join('\n');
    outEl.className = `lean-test-output ${(v.ok && !collapseBlocked) ? 'ok' : 'err'}`;
  }

  window.runDrawerLeanTest = async function (collapseOnPass = false) {
    const codeEl = document.getElementById('drawer_lean_code');
    const outEl = document.getElementById('drawer_lean_output');
    if (outEl) {
      outEl.textContent = 'Running Lean 4 verification...';
      outEl.className = 'lean-test-output';
    }
    const res = await verifyLeanProof(codeEl ? codeEl.value : '', { collapseOnPass: Boolean(collapseOnPass) });
    renderDrawerLeanOutput(res);
  };

  window.runDrawerLeanSorryTest = async function () {
    const codeEl = document.getElementById('drawer_lean_code');
    const sorrySample = 'theorem penny_sorry_test (p : Prop) : p := by sorry';
    if (codeEl) codeEl.value = sorrySample;
    await window.runDrawerLeanTest(false);
  };

  window.draftDrawerLeanProof = async function () {
    const codeEl = document.getElementById('drawer_lean_code');
    const outEl = document.getElementById('drawer_lean_output');
    if (outEl) {
      outEl.textContent = 'Drafting Lean 4 proof for current topic...';
      outEl.className = 'lean-test-output';
    }
    const activeId = consoleState.active_room_id;
    const activeRoom = (consoleState.rooms && consoleState.rooms[activeId]) || null;
    let drafted = null;

    if (serverOnline && !isHostedOnFirebase()) {
      try {
        const res = await serverFetch('/api/lean/draft', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ room_id: activeId, apiKey: getEffectiveGeminiKey() })
        });
        const data = await res.json().catch(() => null);
        if (res && res.ok && data && data.lean_code) drafted = data;
      } catch (_) {}
    } else if (getFirebaseAuthState()) {
      const jobRes = await submitCloudProcessorJob('draft_lean_proof', {
        room_id: activeId,
        apiKey: getEffectiveGeminiKey()
      }, 25000);
      if (jobRes.ok && jobRes.job && jobRes.job.result && jobRes.job.result.lean_code) {
        drafted = jobRes.job.result;
      }
    }

    if (!drafted && activeRoom && typeof Engine.draftLeanProofStubFromRoom === 'function') {
      drafted = {
        ok: true,
        lean_code: Engine.draftLeanProofStubFromRoom(activeRoom),
        source: 'local_stub'
      };
    }

    if (drafted && drafted.lean_code) {
      let cleanLean = String(drafted.lean_code || '').trim();
      if (cleanLean.startsWith('{') && cleanLean.endsWith('}')) {
        try {
          const inner = JSON.parse(cleanLean);
          if (inner && typeof inner.lean_code === 'string') cleanLean = inner.lean_code.trim();
        } catch (_) {}
      }
      if (codeEl) codeEl.value = cleanLean;
      if (outEl) {
        outEl.textContent = `Drafted (${drafted.source || 'ready'}). Tap "Verify Proof" or "Verify & Collapse Topic" to compile with Lean 4.`;
        outEl.className = 'lean-test-output ok';
      }
    } else if (outEl) {
      outEl.textContent = 'Could not draft proof for this topic.';
      outEl.className = 'lean-test-output err';
    }
  };

  function getConsoleSyncSignature(state) {
    const s = state || {};
    const msgs = Array.isArray(s.messages) ? s.messages : [];
    const lastMsg = msgs.length ? msgs[msgs.length - 1] : null;
    const rooms = Object.values(s.rooms || {});
    const maxRoomTs = rooms.reduce((m, r) => Math.max(m, Date.parse(r.updated_at || 0) || 0), 0);
    const pendingProps = (s.proposals || []).filter(p => p.status === 'pending').map(p => p.id).join(',');
    return [
      msgs.length,
      lastMsg ? `${lastMsg.id}:${lastMsg.ts || ''}` : '',
      s.active_project_id || 'all',
      s.active_room_id || '',
      s.updated_at || '',
      rooms.length,
      maxRoomTs,
      pendingProps
    ].join('|');
  }

  async function pullFirebaseConsole() {
    try {
      const res = await firebaseRtdbFetch(`${getRtdbNamespace()}/console.json`);
      if (!res) return false;
      if (!res.ok) {
        recordTrace({
          kind: 'sync',
          ok: false,
          code: Engine.ERROR_CODES.ERR_RTDB_SYNC_PULL,
          summary: `RTDB pull failed (HTTP ${res.status})`,
          details: { http_status: res.status }
        });
        return false;
      }
      const remote = await res.json();
      if (remote && typeof remote === 'object') {
        consoleState = Engine.mergeConsoleStateLWW(consoleState, remote);
        saveLocalConsoleState();
        return true;
      }
    } catch (err) {
      recordTrace({
        kind: 'sync',
        ok: false,
        code: Engine.ERROR_CODES.ERR_RTDB_SYNC_PULL,
        summary: `RTDB pull error: ${err.message}`,
        details: { error_detail: err.message }
      });
    }
    return false;
  }

  async function pushFirebaseConsole() {
    try {
      const res = await firebaseRtdbFetch(`${getRtdbNamespace()}/console.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(consoleState)
      });
      if (res && !res.ok) {
        recordTrace({
          kind: 'sync',
          ok: false,
          code: Engine.ERROR_CODES.ERR_RTDB_SYNC_PUSH,
          summary: `RTDB push failed (HTTP ${res.status})`,
          details: { http_status: res.status }
        });
      }
      return Boolean(res && res.ok);
    } catch (err) {
      recordTrace({
        kind: 'sync',
        ok: false,
        code: Engine.ERROR_CODES.ERR_RTDB_SYNC_PUSH,
        summary: `RTDB push error: ${err.message}`,
        details: { error_detail: err.message }
      });
      return false;
    }
  }

  function showConsoleError(message, code = '') {
    const banner = document.getElementById('console_error_banner');
    const txt = document.getElementById('console_error_text');
    if (txt) {
      const badge = code ? `<span class="error-code-badge">[${escapeHtml(code)}]</span>` : '';
      txt.innerHTML = `${badge}${escapeHtml(message)}`;
    }
    if (banner) banner.style.display = 'flex';
  }

  window.dismissConsoleError = function () {
    const banner = document.getElementById('console_error_banner');
    if (banner) banner.style.display = 'none';
  };

  window.openSettingsFromError = function () {
    window.dismissConsoleError();
    window.toggleDrawer(true);
    const inp = document.getElementById('drawer_gemini_key');
    if (inp) inp.focus();
  };

  function showLoginModal(msg = '') {
    const modal = document.getElementById('fb_login_modal');
    const st = document.getElementById('fb_login_status');
    const keyWrap = document.getElementById('fb_login_key_wrap');
    const keyInput = document.getElementById('fb_login_api_key');
    const savedKey = getFirebaseWebApiKey();
    if (keyWrap) keyWrap.style.display = savedKey ? 'none' : 'block';
    if (keyInput && savedKey) keyInput.value = savedKey;
    if (st) st.textContent = msg;
    if (modal) modal.style.display = 'flex';
  }

  function hideLoginModal() {
    const modal = document.getElementById('fb_login_modal');
    if (modal) modal.style.display = 'none';
  }

  window.continueOfflineLocal = function () {
    forceOfflineLocal = true;
    hideLoginModal();
  };

  window.submitConsoleFirebaseLogin = async function () {
    const email = String(document.getElementById('fb_login_email')?.value || '').trim();
    const password = String(document.getElementById('fb_login_password')?.value || '');
    const apiKey = String(document.getElementById('fb_login_api_key')?.value || getFirebaseWebApiKey() || '').trim();
    const st = document.getElementById('fb_login_status');
    if (!apiKey || !email || !password) {
      if (st) st.textContent = 'Enter your email, password, and setup key.';
      return;
    }
    localStorage.setItem(FIREBASE_WEB_API_KEY_STORAGE, apiKey);
    if (st) st.textContent = 'Signing in...';
    try {
      const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, returnSecureToken: true })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.idToken) {
        if (st) st.textContent = `Sign-in failed (${data.error?.message || res.status})`;
        return;
      }
      const expiresSec = Math.max(60, Number(data.expiresIn || 3600));
      saveFirebaseAuthState({
        email: data.email || email,
        uid: data.localId || '',
        idToken: data.idToken,
        refreshToken: data.refreshToken || '',
        expiresAt: Date.now() + expiresSec * 1000
      });
      hideLoginModal();
      await pullCloudSettingsFromFirebase();
      await initTransportAndSync();
      renderAll();
    } catch (err) {
      if (st) st.textContent = `Network error: ${err.message}`;
    }
  };

  window.signOutConsoleAuth = function () {
    saveFirebaseAuthState(null);
    showLoginModal('Signed out.');
    renderDrawer();
  };

  const LLM_CONFIG_STORAGE_KEY = 'exocortex_llm_config';
  const STORAGE_CONFIG_STORAGE_KEY = 'exocortex_storage_config';

  function getLocalLlmConfig() {
    try {
      const parsed = JSON.parse(localStorage.getItem(LLM_CONFIG_STORAGE_KEY) || '{}');
      return {
        provider: String(parsed.provider || 'gemini'),
        model: String(parsed.model || ''),
        base_url: String(parsed.base_url || ''),
        tokenize_before_llm: parsed.tokenize_before_llm !== undefined ? Boolean(parsed.tokenize_before_llm) : true
      };
    } catch (_) {
      return { provider: 'gemini', model: '', base_url: '', tokenize_before_llm: true };
    }
  }

  window.onDrawerLlmProviderChange = function () {
    const prov = String(document.getElementById('drawer_llm_provider')?.value || 'gemini');
    const urlEl = document.getElementById('drawer_llm_url');
    const modelEl = document.getElementById('drawer_llm_model');
    const tokEl = document.getElementById('drawer_llm_tokenize');
    if (prov === 'ollama') {
      if (urlEl && !urlEl.value) urlEl.value = 'http://127.0.0.1:11434/api/chat';
      if (modelEl && !modelEl.value) modelEl.value = 'qwen2.5:7b';
      if (tokEl) tokEl.checked = false;
    } else if (prov === 'openai_compatible') {
      if (urlEl && !urlEl.value) urlEl.value = 'https://api.openai.com/v1/chat/completions';
      if (modelEl && !modelEl.value) modelEl.value = 'gpt-4o-mini';
      if (tokEl) tokEl.checked = true;
    } else {
      if (modelEl && !modelEl.value) modelEl.value = 'gemini-flash-latest';
      if (tokEl) tokEl.checked = true;
    }
  };

  window.saveDrawerLlmConfig = async function () {
    const provider = String(document.getElementById('drawer_llm_provider')?.value || 'gemini');
    const model = String(document.getElementById('drawer_llm_model')?.value || '').trim();
    const base_url = String(document.getElementById('drawer_llm_url')?.value || '').trim();
    const api_key = String(document.getElementById('drawer_gemini_key')?.value || '').trim();
    const tokenize_before_llm = Boolean(document.getElementById('drawer_llm_tokenize')?.checked);
    const keyStatus = document.getElementById('drawer_key_status');
    localStorage.setItem(LLM_CONFIG_STORAGE_KEY, JSON.stringify({ provider, model, base_url, tokenize_before_llm }));
    let cloudSyncResult = null;
    if (provider === 'gemini' && api_key) {
      localStorage.setItem('exocortex_gemini_key', api_key);
      if (getFirebaseAuthState()) {
        if (keyStatus) {
          keyStatus.textContent = 'Syncing key to Firebase Cloud...';
          keyStatus.className = 'drawer-status';
        }
        cloudSyncResult = await pushCloudSettingsToFirebaseDetailed({ gemini_api_key: api_key });
      }
    }
    if (serverOnline && !isHostedOnFirebase()) {
      await serverFetch('/api/llm/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, model, base_url, api_key, tokenize_before_llm })
      }).catch(() => {});
    }
    window.dismissConsoleError();
    if (cloudSyncResult && !cloudSyncResult.ok) {
      renderDrawer();
      if (keyStatus) {
        keyStatus.textContent = `Saved on phone only — Cloud sync failed (${cloudSyncResult.reason || 'error'}). Try Sign Out & Sign In.`;
        keyStatus.className = 'drawer-status warn';
      }
      return;
    }
    renderDrawer();
    if (cloudSyncResult && cloudSyncResult.ok && keyStatus) {
      keyStatus.textContent = 'Connected (Synced to Firebase Cloud)';
      keyStatus.className = 'drawer-status ok';
    }
    window.toggleDrawer(false);
  };

  window.saveDrawerStorageConfig = async function () {
    const backend = String(document.getElementById('drawer_storage_backend')?.value || 'local_json');
    const target = String(document.getElementById('drawer_storage_target')?.value || '').trim();
    const tokenize_at_rest = Boolean(document.getElementById('drawer_storage_tokenize')?.checked);
    const payload = {
      backend,
      tokenize_at_rest,
      sqlite_path: backend === 'sqlite' ? target : '',
      firebase_db_url: backend === 'firebase_rtdb' ? target : '',
      sql_http_url: backend === 'sql_http' ? target : ''
    };
    localStorage.setItem(STORAGE_CONFIG_STORAGE_KEY, JSON.stringify(payload));
    const stEl = document.getElementById('drawer_storage_status');
    if (serverOnline && !isHostedOnFirebase()) {
      const res = await serverFetch('/api/storage/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }).catch(() => null);
      const data = res ? await res.json().catch(() => ({})) : {};
      if (stEl) {
        stEl.textContent = data.ok ? `Saved: ${data.backend}${data.tokenize_at_rest ? ' (Tokenized Vault)' : ''}` : `Save failed: ${data.error || 'offline'}`;
        stEl.className = data.ok ? 'drawer-status ok' : 'drawer-status warn';
      }
    } else if (stEl) {
      stEl.textContent = `Saved locally: ${backend}`;
      stEl.className = 'drawer-status ok';
    }
  };

  window.syncDrawerStorageNow = async function () {
    const stEl = document.getElementById('drawer_storage_status');
    if (!serverOnline || isHostedOnFirebase()) {
      if (stEl) { stEl.textContent = 'Connect local server to run storage vault sync.'; stEl.className = 'drawer-status warn'; }
      return;
    }
    if (stEl) stEl.textContent = 'Tokenizing & verifying round-trip...';
    const backend = String(document.getElementById('drawer_storage_backend')?.value || 'local_json');
    const tokenize_at_rest = Boolean(document.getElementById('drawer_storage_tokenize')?.checked);
    const res = await serverFetch('/api/storage/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'verify_roundtrip', backend, tokenize_at_rest })
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (stEl) {
      if (data.ok) {
        const entries = (data.stats && data.stats.vault_entries) || 0;
        stEl.textContent = `Verified ${data.backend}: ${data.rooms_count} room(s), ${entries} vault tokens`;
        stEl.className = 'drawer-status ok';
      } else {
        stEl.textContent = `Sync failed: ${data.error || 'HTTP error'}`;
        stEl.className = 'drawer-status warn';
      }
    }
  };

  window.saveDrawerGeminiKey = async function () {
    const val = String(document.getElementById('drawer_gemini_key')?.value || '').trim();
    if (!val) return;
    localStorage.setItem('exocortex_gemini_key', val);
    window.dismissConsoleError();
    await pushCloudSettingsToFirebase({ gemini_api_key: val });
    renderDrawer();
    window.toggleDrawer(false);
  };

  window.clearConsoleChat = async function () {
    if (!confirm('Clear all chat messages and start fresh?')) return;
    consoleState = Engine.createInitialConsoleState();
    localXrayCards = [];
    localTraceLog = [];
    saveLocalTraceLog();
    saveLocalConsoleState();
    if (serverOnline && !isHostedOnFirebase()) {
      await serverFetch('/api/console/controller', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reset_console' })
      }).catch(() => {});
    }
    await pushFirebaseConsole();
    window.dismissConsoleError();
    renderAll();
    window.toggleDrawer(false);
  };

  async function initTransportAndSync() {
    loadLocalConsoleState();
    loadLocalTraceLog();
    await bootstrapFirebaseHostingConfig();

    if (!isHostedOnFirebase()) {
      try {
        const healthRes = await serverFetch('/health');
        if (healthRes.ok) {
          const health = await healthRes.json();
          if (health.firebaseWebApiKey && !getFirebaseWebApiKey()) {
            localStorage.setItem(FIREBASE_WEB_API_KEY_STORAGE, health.firebaseWebApiKey);
          }
          if (health.firebaseDbUrl && !localStorage.getItem('exocortex_firebase_db_url')) {
            localStorage.setItem('exocortex_firebase_db_url', health.firebaseDbUrl);
          }
          if (health.authRequired && !health.authenticated && !getFirebaseAuthState()) {
            showLoginModal('Sign in to sync with your Penny computer.');
          } else {
            const stRes = await serverFetch('/api/console/state');
            if (stRes.ok) {
              const data = await stRes.json();
              if (data && data.state) {
                consoleState = Engine.mergeConsoleStateLWW(consoleState, data.state);
                saveLocalConsoleState();
                serverOnline = true;
                startServerSse();
              }
            } else {
              recordTrace({
                kind: 'sync',
                ok: false,
                code: Engine.ERROR_CODES.ERR_SERVER_HTTP,
                summary: `Local /api/console/state returned HTTP ${stRes.status}`,
                details: { http_status: stRes.status }
              });
            }
          }
        }
      } catch (err) {
        serverOnline = false;
        recordTrace({
          kind: 'sync',
          ok: false,
          code: Engine.ERROR_CODES.ERR_SERVER_HTTP,
          summary: 'Local server offline; running in browser-only mode',
          details: { error_detail: err.message }
        });
      }
    }

    if (getFirebaseAuthState()) {
      await pullCloudSettingsFromFirebase();
      if (serverOnline && !isHostedOnFirebase()) {
        await pairLocalPcWorker();
      }
      const pulled = await pullFirebaseConsole();
      if (pulled && serverOnline) {
        await serverFetch('/api/console/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ state: consoleState })
        }).catch(() => {});
      }
    } else if (!serverOnline && isHostedOnFirebase() && !forceOfflineLocal) {
      showLoginModal('Sign in to access your chats.');
    }

    await refreshLeanStatus();
  }

  function startServerSse() {
    if (sseSource || !serverOnline || isHostedOnFirebase()) return;
    getValidFirebaseIdToken().then(token => {
      const q = token ? `?token=${encodeURIComponent(token)}` : '';
      try {
        sseSource = new EventSource(`${getServerBaseUrl()}/api/events${q}`);
        sseSource.addEventListener('state_update', async (ev) => {
          try {
            const info = JSON.parse(ev.data || '{}');
            if (info.type === 'console_update') {
              const stRes = await serverFetch('/api/console/state');
              if (stRes.ok) {
                const data = await stRes.json();
                if (data && data.state) {
                  const wasAtBottom = !isScrolledUp;
                  consoleState = Engine.ensureConsoleState(data.state);
                  saveLocalConsoleState();
                  renderAll({ preserveScroll: !wasAtBottom });
                }
              }
            }
          } catch (_) {}
        });
      } catch (_) {}
    });
  }

  // ==================== VIEWPORT SCROLL ATTENTION ====================

  function getActiveViewportSeqs() {
    if (!isScrolledUp) return [];
    const total = consoleState.messages.length;
    const tailFloor = Math.max(1, total - Engine.RECENT_TAIL_COUNT + 1);
    return Array.from(visibleSeqs)
      .filter(seq => seq < tailFloor)
      .sort((a, b) => a - b);
  }

  function updateViewportUI() {
    const banner = document.getElementById('console_viewport_pill');
    const pulled = getActiveViewportSeqs();

    document.querySelectorAll('.msg-row').forEach(el => {
      const seq = Number(el.getAttribute('data-seq'));
      el.classList.toggle('in-viewport-zone', pulled.includes(seq));
    });

    if (banner) {
      banner.style.display = (isScrolledUp && pulled.length > 0) ? 'flex' : 'none';
    }
  }

  function setupViewportObserver() {
    const feed = document.getElementById('console_feed');
    if (!feed) return;

    const recalcScrollPosition = () => {
      const distFromBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight;
      isScrolledUp = distFromBottom > 110;
      clearTimeout(scrollDebounceTimer);
      scrollDebounceTimer = setTimeout(updateViewportUI, 110);
    };

    feed.addEventListener('scroll', recalcScrollPosition, { passive: true });

    if (typeof IntersectionObserver !== 'undefined') {
      msgObserver = new IntersectionObserver((entries) => {
        for (const ent of entries) {
          const seq = Number(ent.target.getAttribute('data-seq'));
          if (!Number.isFinite(seq)) continue;
          if (ent.isIntersecting) visibleSeqs.add(seq);
          else visibleSeqs.delete(seq);
        }
        clearTimeout(scrollDebounceTimer);
        scrollDebounceTimer = setTimeout(updateViewportUI, 110);
      }, { root: feed, threshold: 0.15 });
    }
  }

  window.scrollToLatest = function (smooth = false) {
    const feed = document.getElementById('console_feed');
    if (!feed) return;
    feed.scrollTo({ top: feed.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    isScrolledUp = false;
    updateViewportUI();
  };

  // ==================== X-RAY INSPECTOR VIEWS ====================

  window.showConsoleXray = function (kind) {
    let title = 'Memory Tree';
    let body = '';
    if (kind === 'tree') {
      title = 'Memory Tree';
      body = Engine.formatTreeView(consoleState);
    } else if (kind === 'room') {
      title = 'Current Topic';
      body = Engine.formatRoomView(consoleState);
    } else if (kind === 'yaml') {
      title = 'Room YAML Spec (Always in AI Vision)';
      body = Engine.formatYamlView(consoleState);
    } else if (kind === 'ste') {
      title = 'Formal STE Spec & Accuracy Certificate';
      body = Engine.formatSteView(consoleState);
    } else if (kind === 'rulebook') {
      title = 'Formal STE ↔ Lean 4 Language Rulebook';
      body = Engine.formatSteRulebookView();
    } else if (kind === 'lean_code') {
      title = 'Raw Lean 4 Code (On-Demand Inspection)';
      body = Engine.formatLeanInspectView(consoleState);
    } else if (kind === 'questions') {
      title = 'Open Questions & Clashes';
      body = Engine.formatQuestionsView(consoleState);
    } else if (kind === 'urgent') {
      title = 'Completion Pull & Blockers';
      body = Engine.formatUrgencyView(consoleState);
    } else if (kind === 'missing') {
      title = "What's Next / Missing Details";
      body = Engine.formatCompletenessView(consoleState);
    } else if (kind === 'focus') {
      title = 'What Penny Sees Right Now';
      body = Engine.formatFocusView(consoleState, getActiveViewportSeqs());
    } else if (kind === 'trace') {
      title = 'Flight Recorder (Trace & Error Codes)';
      body = Engine.formatTraceView(consoleState, localTraceLog);
    } else if (kind === 'lean') {
      title = 'Lean 4 Verification Status';
      body = Engine.formatLeanStatusView(consoleState, cachedLeanStatus);
    } else if (kind === 'export') {
      const exported = window.exportConsoleTraceJson();
      title = 'Trace Exported';
      body = `Downloaded penny-trace JSON (${exported.error_summary.total_events} events, ${exported.error_summary.total_errors} errors).`;
    } else if (kind === 'help') {
      title = 'Helpful Commands';
      body = SLASH_COMMANDS.map(c => `${c.cmd.padEnd(11, ' ')} — ${c.desc.charAt(0).toLowerCase() + c.desc.slice(1)}`).join('\n') +
        '\n\nYou can also tap / next to the box, or 📎 (or drag .txt, .md, .docx, or code files here).';
    }
    if (!body) return;
    localXrayCards.push({ id: `xray-${Date.now().toString(36)}`, title, body });
    if (localXrayCards.length > 8) localXrayCards.shift();
    renderFeed();
    scrollToLatest(true);
  };

  window.dismissXrayCard = function (id) {
    localXrayCards = localXrayCards.filter(c => c.id !== id);
    renderFeed({ preserveScroll: isScrolledUp });
  };

  // ==================== FILE & PROJECT INGESTION ====================

  async function extractDocxText(arrayBuffer) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('Browser DecompressionStream is required to read .docx files.');
    }
    const bytes = new Uint8Array(arrayBuffer);
    const dv = new DataView(arrayBuffer);
    let eocdOffset = -1;
    const minSearch = Math.max(0, bytes.length - 65557);
    for (let i = bytes.length - 22; i >= minSearch; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset < 0) throw new Error('Invalid .docx archive.');

    const cdCount = dv.getUint16(eocdOffset + 10, true);
    let offset = dv.getUint32(eocdOffset + 16, true);
    const decoder = new TextDecoder('utf-8');
    let xmlText = '';

    for (let idx = 0; idx < cdCount && offset + 46 <= bytes.length; idx++) {
      if (dv.getUint32(offset, true) !== 0x02014b50) break;
      const method = dv.getUint16(offset + 10, true);
      const compSize = dv.getUint32(offset + 20, true);
      const nameLen = dv.getUint16(offset + 28, true);
      const extraLen = dv.getUint16(offset + 30, true);
      const commentLen = dv.getUint16(offset + 32, true);
      const localOffset = dv.getUint32(offset + 42, true);
      const fileName = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLen));
      offset += 46 + nameLen + extraLen + commentLen;

      if (fileName === 'word/document.xml') {
        const lNameLen = dv.getUint16(localOffset + 26, true);
        const lExtraLen = dv.getUint16(localOffset + 28, true);
        const dataStart = localOffset + 30 + lNameLen + lExtraLen;
        const rawSlice = bytes.subarray(dataStart, dataStart + compSize);
        if (method === 0) {
          xmlText = decoder.decode(rawSlice);
        } else if (method === 8) {
          const ds = new DecompressionStream('deflate-raw');
          const writer = ds.writable.getWriter();
          writer.write(rawSlice);
          writer.close();
          const outBuf = await new Response(ds.readable).arrayBuffer();
          xmlText = decoder.decode(new Uint8Array(outBuf));
        } else {
          throw new Error(`Unsupported .docx compression method (${method}).`);
        }
        break;
      }
    }

    if (!xmlText) throw new Error('word/document.xml not found in .docx file.');
    return xmlText
      .replace(/<\/w:p>/g, '\n')
      .replace(/<w:tab\b[^>]*\/>/g, '\t')
      .replace(/<w:br\b[^>]*\/>/g, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  async function ingestSelectedFiles(fileList) {
    const filesArr = Array.from(fileList || []);
    if (!filesArr.length) return;

    const accepted = [];
    let skippedCount = 0;

    for (const file of filesArr) {
      const rel = String(file.webkitRelativePath || file.name || '').replace(/\\/g, '/');
      const isDocx = /\.docx$/i.test(file.name);
      const sizeLimit = isDocx ? MAX_DOCX_BYTES : MAX_FILE_BYTES;
      if (IGNORED_PATH_SEGMENTS.test(rel) || !ALLOWED_TEXT_EXT.test(file.name) || file.size > sizeLimit) {
        skippedCount++;
        continue;
      }
      if (accepted.length >= MAX_FILES_PER_BATCH) {
        skippedCount++;
        continue;
      }
      try {
        const text = isDocx
          ? await extractDocxText(await file.arrayBuffer())
          : await file.text();
        if (text && !/\u0000/.test(text.slice(0, 1024)) && text.trim().length > 0) {
          accepted.push({ name: file.name, relativePath: rel, content: text });
        } else {
          skippedCount++;
        }
      } catch (_) {
        skippedCount++;
      }
    }

    if (!accepted.length) {
      showConsoleError('No readable text, note, or code files were found in that selection (max 150 KB per file).');
      return;
    }

    window.dismissConsoleError();
    const firstRel = accepted[0].relativePath || '';
    const projectTitle = firstRel.includes('/') ? firstRel.split('/')[0] : '';

    if (serverOnline && !isHostedOnFirebase()) {
      const res = await serverFetch('/api/console/ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          files: accepted,
          projectTitle,
          device_id: getDeviceId()
        })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        consoleState = Engine.ensureConsoleState(data.state);
        recordTrace({
          kind: 'ingest',
          ok: true,
          code: 'OK',
          summary: `Ingested ${accepted.length} file(s) via server`,
          details: { files: accepted.map(f => f.relativePath || f.name), skipped_count: skippedCount }
        });
        saveLocalConsoleState();
        pushFirebaseConsole();
        renderAll();
        window.showConsoleXray('tree');
        if (skippedCount) {
          localXrayCards.push({
            id: `xray-skip-${Date.now().toString(36)}`,
            title: 'Upload Note',
            body: `Skipped ${skippedCount} binary, oversized (>150 KB), or ignored folder file(s).`
          });
          renderFeed();
          scrollToLatest(true);
        }
        return;
      }
      recordTrace({
        kind: 'ingest',
        ok: false,
        code: Engine.ERROR_CODES.ERR_SERVER_HTTP,
        summary: `Server /api/console/ingest failed (HTTP ${res.status}); using browser fallback`,
        details: { http_status: res.status, error_detail: data.error || '' }
      });
    }

    const ingestRes = Engine.ingestDocuments(consoleState, accepted, {
      projectTitle,
      device_id: getDeviceId()
    });
    if (!ingestRes.ok) {
      recordTrace({
        kind: 'ingest',
        ok: false,
        code: ingestRes.code || Engine.ERROR_CODES.ERR_INGEST_EMPTY,
        summary: ingestRes.error || 'File ingest failed',
        details: { error_detail: ingestRes.error || '' }
      });
      showConsoleError(ingestRes.error || 'Could not read those files.', ingestRes.code || '');
      return;
    }
    recordTrace({
      kind: 'ingest',
      ok: true,
      code: 'OK',
      summary: `Ingested ${ingestRes.files_ingested} file(s) -> ${ingestRes.rooms_created} topic(s) added`,
      details: {
        files: accepted.map(f => f.relativePath || f.name),
        rooms_created: ingestRes.rooms_created,
        premises_added: ingestRes.premises_added,
        contradictions_found: ingestRes.contradictions_found,
        skipped_count: skippedCount
      }
    });
    saveLocalConsoleState();
    pushFirebaseConsole();
    renderAll();
    window.showConsoleXray('tree');
    if (skippedCount) {
      localXrayCards.push({
        id: `xray-skip-${Date.now().toString(36)}`,
        title: 'Upload Note',
        body: `Skipped ${skippedCount} binary, oversized (>150 KB), or ignored folder file(s).`
      });
      renderFeed();
      scrollToLatest(true);
    }
  }

  window.onConsoleFilesPicked = async function (event) {
    const files = event && event.target && event.target.files;
    if (files && files.length) {
      await ingestSelectedFiles(files);
    }
    if (event && event.target) event.target.value = '';
  };

  function setupDragAndDrop() {
    const col = document.getElementById('feed_column');
    const hint = document.getElementById('drop_zone_hint');
    if (!col) return;
    let dragDepth = 0;

    col.addEventListener('dragenter', (e) => {
      e.preventDefault();
      dragDepth++;
      col.classList.add('drop-active');
      if (hint) hint.style.display = 'block';
    });
    col.addEventListener('dragover', (e) => {
      e.preventDefault();
    });
    col.addEventListener('dragleave', () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) {
        col.classList.remove('drop-active');
        if (hint) hint.style.display = 'none';
      }
    });
    col.addEventListener('drop', async (e) => {
      e.preventDefault();
      dragDepth = 0;
      col.classList.remove('drop-active');
      if (hint) hint.style.display = 'none';
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        await ingestSelectedFiles(e.dataTransfer.files);
      }
    });
  }

  // ==================== DIRECT BROWSER GEMINI CALL ====================

  function buildGeminiCandidateModels() {
    const saved = String(localStorage.getItem('exocortex_model_fast') || '').replace(/^models\//, '').trim();
    const list = [saved, 'gemini-flash-latest', 'gemini-2.5-flash', 'gemini-2.0-flash'].filter(Boolean);
    return Array.from(new Set(list));
  }

  function extractGeminiJsonError(rawBody, status) {
    let message = `HTTP ${status}`;
    let apiStatus = '';
    try {
      const parsed = JSON.parse(rawBody);
      if (parsed && parsed.error) {
        if (parsed.error.message) message = parsed.error.message;
        if (parsed.error.status) apiStatus = String(parsed.error.status);
      }
    } catch (_) {}
    const code = status === 404
      ? Engine.ERROR_CODES.ERR_LLM_MODEL_404
      : Engine.ERROR_CODES.ERR_LLM_HTTP_ERROR;
    return { code, httpStatus: status, apiStatus, message };
  }

  async function callGeminiDirectBrowser(systemInstruction, prompt) {
    const apiKey = getEffectiveGeminiKey();
    if (!apiKey) {
      const e = new Error('NO_API_KEY');
      e.code = Engine.ERROR_CODES.ERR_LLM_NO_API_KEY;
      throw e;
    }
    const combinedPrompt = systemInstruction ? `${systemInstruction}\n\n${prompt}` : prompt;
    const models = buildGeminiCandidateModels();
    const modelsTried = [];
    let lastError = 'Could not connect to Gemini.';
    let lastCode = Engine.ERROR_CODES.ERR_LLM_HTTP_ERROR;
    let lastStatus = null;
    let lastApiStatus = '';

    for (const model of models) {
      modelsTried.push(model);
      const started = Date.now();
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-goog-api-key': apiKey },
        body: JSON.stringify({
          contents: [{ parts: [{ text: combinedPrompt }] }],
          generationConfig: { temperature: 0.3 }
        })
      });
      const latencyMs = Date.now() - started;

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        const info = extractGeminiJsonError(errBody, res.status);
        lastError = info.message;
        lastCode = info.code;
        lastStatus = info.httpStatus;
        lastApiStatus = info.apiStatus;
        if (res.status === 404) {
          recordTrace({
            kind: 'llm_fallback',
            ok: false,
            code: Engine.ERROR_CODES.ERR_LLM_MODEL_404,
            summary: `Model ${model} returned 404; trying next candidate`,
            details: { model_used: model, http_status: 404, latency_ms: latencyMs, error_detail: info.message }
          });
          continue;
        }
        const err = new Error(info.message);
        err.code = info.code;
        err.httpStatus = info.httpStatus;
        err.apiStatus = info.apiStatus;
        err.modelsTried = modelsTried.slice();
        err.latencyMs = latencyMs;
        throw err;
      }

      const outer = await res.json();
      const candidate = outer && outer.candidates && outer.candidates[0];
      const finishReason = candidate && candidate.finishReason ? String(candidate.finishReason) : '';
      const text = String(candidate?.content?.parts?.[0]?.text || '').trim();
      if (!text) {
        lastError = `Gemini returned an empty response${finishReason ? ' (' + finishReason + ')' : ''}.`;
        lastCode = Engine.ERROR_CODES.ERR_LLM_EMPTY_RESPONSE;
        lastStatus = res.status;
        recordTrace({
          kind: 'llm_fallback',
          ok: false,
          code: Engine.ERROR_CODES.ERR_LLM_EMPTY_RESPONSE,
          summary: `Model ${model} returned empty output`,
          details: { model_used: model, http_status: res.status, latency_ms: latencyMs, finish_reason: finishReason }
        });
        continue;
      }
      const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
      let parsed = null;
      let jsonParsed = false;
      let jsonParseError = '';
      if (cleaned.startsWith('{') && cleaned.endsWith('}')) {
        try {
          const candidateJson = JSON.parse(cleaned);
          if (candidateJson && typeof candidateJson.reply === 'string') {
            parsed = candidateJson;
            jsonParsed = true;
          }
        } catch (je) {
          jsonParseError = je.message;
          recordTrace({
            kind: 'llm_parse',
            ok: false,
            code: Engine.ERROR_CODES.ERR_LLM_JSON_PARSE,
            summary: `Gemini reply JSON.parse fell back to plain text`,
            details: { model_used: model, error_detail: je.message }
          });
        }
      }
      return {
        parsed: parsed || { reply: text },
        meta: {
          models_tried: modelsTried.slice(),
          model_used: model,
          http_status: res.status,
          latency_ms: latencyMs,
          finish_reason: finishReason,
          json_parsed: jsonParsed,
          json_parse_error: jsonParseError,
          raw_text_length: text.length,
          raw_text_preview: clipTraceText(text, 4000)
        }
      };
    }

    const finalErr = new Error(lastError);
    finalErr.code = lastCode;
    finalErr.httpStatus = lastStatus;
    finalErr.apiStatus = lastApiStatus;
    finalErr.modelsTried = modelsTried.slice();
    throw finalErr;
  }

  // ==================== ACTIONS & CHAT ====================

  async function runControllerAction(action, params = {}) {
    if (serverOnline && !isHostedOnFirebase()) {
      const res = await serverFetch('/api/console/controller', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.assign({ action }, params))
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        const code = data.code || Engine.ERROR_CODES.ERR_SERVER_HTTP;
        const msg = data.error || `HTTP ${res.status}`;
        recordTrace({
          kind: 'controller',
          ok: false,
          code,
          summary: `Controller "${action}" failed`,
          details: { action, http_status: res.status, error_detail: msg }
        });
        showConsoleError(msg, code);
        return null;
      }
      consoleState = Engine.ensureConsoleState(data.state);
      recordTrace({
        kind: 'controller',
        ok: true,
        code: 'OK',
        summary: `Controller "${action}" succeeded`,
        details: { action, params }
      });
      saveLocalConsoleState();
      pushFirebaseConsole();
      renderAll();
      return data.result;
    }

    let result = { ok: false, code: Engine.ERROR_CODES.ERR_INVALID_ACTION, error: 'Action not supported.' };
    if (action === 'enter_room') result = Engine.enter_room(consoleState, params.room_id, params || {});
    else if (action === 'clear_context') result = Engine.clear_context_window(consoleState, params || {});
    else if (action === 'resolve_proposal') result = Engine.resolveProposal(consoleState, params.proposal_id, params.decision);
    else if (action === 'split_room') result = Engine.split_room(consoleState, params.room_id);
    else if (action === 'switch_project') result = Engine.switch_project(consoleState, params.project_id);
    else if (action === 'create_project') result = Engine.create_project(consoleState, params);
    else if (action === 'add_edge') result = Engine.add_web_edge(consoleState, params);
    else if (action === 'update_room') result = Engine.update_room_notes(consoleState, params.room_id, params.patch || params);
    else if (action === 'mark_stale') result = Engine.mark_room_stale(consoleState, params.room_id, params);

    if (!result.ok) {
      const code = result.code || Engine.ERROR_CODES.ERR_INVALID_ACTION;
      recordTrace({
        kind: 'controller',
        ok: false,
        code,
        summary: `Controller "${action}" rejected`,
        details: { action, params, error_detail: result.error }
      });
      showConsoleError(result.error, code);
      return null;
    }
    recordTrace({
      kind: 'controller',
      ok: true,
      code: 'OK',
      summary: `Controller "${action}" applied`,
      details: { action, params }
    });
    saveLocalConsoleState();
    pushFirebaseConsole();
    renderAll();
    return result;
  }

  window.resolveProposalUi = async function (proposalId, decision) {
    await runControllerAction('resolve_proposal', { proposal_id: proposalId, decision });
  };

  window.toggleArchivedMessages = function (show) {
    showArchivedMessages = Boolean(show);
    renderFeed({ scrollToBottom: false });
  };

  window.setArchiveRoomFilter = function (roomId) {
    archiveRoomFilter = String(roomId || 'ALL').trim() || 'ALL';
    showArchivedMessages = true;
    renderFeed({ scrollToBottom: false });
  };

  window.jumpToOriginChat = function (sourceRoomId, chatSeq) {
    archiveRoomFilter = sourceRoomId ? String(sourceRoomId) : 'ALL';
    showArchivedMessages = true;
    const panel = document.getElementById('console_diagnostics_panel');
    if (panel) panel.hidden = true;
    const btn = document.getElementById('btn_toggle_diagnostics');
    if (btn) btn.setAttribute('aria-expanded', 'false');
    renderFeed({ scrollToBottom: false });
    if (Number.isFinite(Number(chatSeq)) && Number(chatSeq) > 0) {
      setTimeout(() => {
        const el = document.querySelector(`.msg-row[data-seq="${Number(chatSeq)}"]`);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          el.style.outline = '2px solid #38bdf8';
          setTimeout(() => { el.style.outline = ''; }, 2400);
        }
      }, 60);
    }
  };

  window.approveRoomProvenanceUi = async function (roomId) {
    const rid = String(roomId || '').trim();
    if (!rid) return;
    if (serverOnline && !isHostedOnFirebase()) {
      try {
        const res = await serverFetch('/api/console/ground-room', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ room_id: rid, human_approved: true })
        });
        const data = await res.json().catch(() => null);
        if (data && data.ok && data.state) {
          consoleState = Engine.ensureConsoleState(data.state);
          renderAll({ scrollToBottom: false });
          return;
        }
      } catch (_) {}
    }
    if (typeof Engine.ground_room_provenance === 'function') {
      Engine.ground_room_provenance(consoleState, rid, { human_approved: true });
      persistLocalState();
      renderAll({ scrollToBottom: false });
    }
  };

  window.clearContextWindowUi = async function (opts = {}) {
    await runControllerAction('clear_context', opts);
    showArchivedMessages = false;
    const activeRoom = (consoleState.rooms && consoleState.rooms[consoleState.active_room_id]) || null;
    const title = activeRoom ? `Clean Slate — ${activeRoom.title}` : 'Clean Slate';
    const brief = typeof Engine.formatCleanSlateBrief === 'function'
      ? Engine.formatCleanSlateBrief(consoleState)
      : Engine.formatRoomView(consoleState);
    localXrayCards = [{
      id: `xray-clean-${Date.now().toString(36)}`,
      title,
      body: brief
    }];
    renderAll({ scrollToBottom: true });
    window.toggleDrawer(false);
  };

  window.switchConsoleProject = async function (projectId) {
    await runControllerAction('switch_project', { project_id: projectId });
    showArchivedMessages = false;
    const activeRoom = (consoleState.rooms && consoleState.rooms[consoleState.active_room_id]) || null;
    const brief = typeof Engine.formatCleanSlateBrief === 'function'
      ? Engine.formatCleanSlateBrief(consoleState)
      : Engine.formatRoomView(consoleState);
    localXrayCards = [{
      id: `xray-proj-${Date.now().toString(36)}`,
      title: `Clean Slate — ${activeRoom ? activeRoom.title : 'Workspace'}`,
      body: brief
    }];
    renderFeed({ scrollToBottom: true });
  };

  window.enterRoomFromDrawer = async function (roomId) {
    await runControllerAction('enter_room', { room_id: roomId });
    window.toggleDrawer(false);
    showArchivedMessages = false;
    const activeRoom = (consoleState.rooms && consoleState.rooms[consoleState.active_room_id]) || null;
    const brief = typeof Engine.formatCleanSlateBrief === 'function'
      ? Engine.formatCleanSlateBrief(consoleState)
      : Engine.formatRoomView(consoleState);
    localXrayCards = [{
      id: `xray-room-${Date.now().toString(36)}`,
      title: `Clean Slate — ${activeRoom ? activeRoom.title : 'Topic'}`,
      body: brief
    }];
    renderFeed({ scrollToBottom: true });
  };

  function toFriendlyError(errMsg) {
    const raw = String(errMsg || '');
    if (/NO_API_KEY/i.test(raw)) {
      return 'Penny needs a Gemini API key to reply. Tap Open Settings to paste yours.';
    }
    if (/API key|expired|invalid|400|401|403/i.test(raw)) {
      return `Penny couldn't connect to Gemini (${raw}). Tap Open Settings to check or update your Gemini API key.`;
    }
    return `Penny couldn't reply right now (${raw}).`;
  }

  function matchXrayCommand(rawText) {
    const low = String(rawText || '').trim().toLowerCase();
    if (low === '/tree' || low === 'tree') return 'tree';
    if (low === '/room' || low === '/topic') return 'room';
    if (low === '/yaml') return 'yaml';
    if (low === '/ste') return 'ste';
    if (low === '/rulebook' || low === '/ste-rules') return 'rulebook';
    if (low === '/certify') return 'certify';
    if (low === '/lean-code' || low === '/leancode') return 'lean_code';
    if (low === '/questions' || low === '/clashes') return 'questions';
    if (low === '/urgent' || low === '/blockers') return 'urgent';
    if (low === '/missing' || low === '/whats-next' || low === '/completeness') return 'missing';
    if (low === '/diagnostics' || low === '/compass' || low === '/scatter') return 'diagnostics';
    if (low === '/history' || low === '/chat-history' || low === '/archive') return 'history';
    if (low === '/search' || low.startsWith('/search ')) return 'search';
    if (low === '/related' || low === '/similar') return 'related';
    if (low === '/next') return 'next';
    if (low === '/clear' || low === '/fresh') return 'clear';
    if (low === '/build') return 'build';
    if (low === '/generate' || low === '/generate-program') return 'generate';
    if (low === '/focus' || low === '/zone') return 'focus';
    if (low === '/trace' || low === '/logs' || low === '/errors') return 'trace';
    if (low === '/lean') return 'lean';
    if (low === '/export') return 'export';
    if (low === '/help') return 'help';
    return null;
  }

  window.jumpToNextUrgent = async function () {
    const pull = Engine.computeCompletionPull(consoleState);
    if (!pull.top_blocker) {
      showArchivedMessages = false;
      localXrayCards = [{
        id: `xray-urg-${Date.now().toString(36)}`,
        title: 'All Clear',
        body: 'No open blockers right now — everything is settled or verified.'
      }];
      renderFeed({ scrollToBottom: true });
      return;
    }
    const target = pull.top_blocker;
    if (target.room_id !== consoleState.active_room_id) {
      await runControllerAction('enter_room', { room_id: target.room_id });
    } else {
      await runControllerAction('clear_context', {});
    }
    showArchivedMessages = false;
    const brief = typeof Engine.formatCleanSlateBrief === 'function'
      ? Engine.formatCleanSlateBrief(consoleState, target.room_id, { urgencyItem: target })
      : `Topic: ${target.title}\nWhy it's #1: ${target.reason}`;
    localXrayCards = [{
      id: `xray-urg-${Date.now().toString(36)}`,
      title: `Next Blocker (${target.score}/10 · ${target.label})`,
      body: `Progress: ${pull.verified_count}/${Math.max(1, pull.total_topics)} locked (${pull.completion_pct}%)\n\n${brief}`
    }];
    renderFeed({ scrollToBottom: true });
  };

  window.runConsoleGenerateProgram = async function () {
    let genOut = null;
    if (serverOnline && !isHostedOnFirebase()) {
      try {
        const res = await serverFetch('/api/console/generate-program', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ project_id: consoleState.active_project_id, mode: 'assemble_all' })
        });
        genOut = await res.json().catch(() => null);
      } catch (_) {}
    }
    if (!genOut) {
      genOut = Engine.generate_program(consoleState, { project_id: consoleState.active_project_id, mode: 'assemble_all' });
    }
    localXrayCards.push({
      id: `xray-gen-${Date.now().toString(36)}`,
      title: genOut && genOut.ok ? `Generated ${genOut.output_type} (${genOut.files.length} file(s))` : 'Generate Program Blocked',
      body: Engine.formatGenerateProgramView(genOut)
    });
    if (localXrayCards.length > 8) localXrayCards.shift();
    renderFeed();
    scrollToLatest(true);
  };

  window.runConsoleCertifyProject = async function () {
    let report = null;
    if (serverOnline && !isHostedOnFirebase()) {
      try {
        const res = await serverFetch('/api/ste/certify-project', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ project_id: consoleState.active_project_id, verify_lean: true })
        });
        report = await res.json().catch(() => null);
      } catch (_) {}
    }
    if (!report) {
      const cross = Engine.checkCrossRoomSteConsistency(consoleState, consoleState.active_project_id);
      report = {
        ok: cross.ok,
        project_id: cross.project_id,
        cross_room_consistency: cross,
        batch_lean_verification: null,
        room_certificates: [],
        accuracy_100_certified: false,
        summary: cross.ok
          ? `Tier-0 cross-room check clean (${cross.rooms_checked} STE room(s)); start local server for Lean 4 batch certification.`
          : `Found ${cross.conflicts.length} cross-room conflict(s).`
      };
    }
    localXrayCards.push({
      id: `xray-cert-${Date.now().toString(36)}`,
      title: report.accuracy_100_certified ? '100% Formally Certified' : 'Formal Certification Report',
      body: Engine.formatCertificationView(report)
    });
    if (localXrayCards.length > 8) localXrayCards.shift();
    renderFeed();
    scrollToLatest(true);
  };

  window.downloadLastBuildFile = function () {
    if (!lastBuildOutput || !lastBuildOutput.bundle_code) return;
    const files = Array.isArray(lastBuildOutput.files) ? lastBuildOutput.files : [];
    const primary = files.length === 1 ? files[0] : { filename: 'penny_build_bundle.js', content: lastBuildOutput.bundle_code };
    const blob = new Blob([primary.content], { type: 'text/javascript;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = primary.filename || 'penny_build.js';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 200);
  };

  window.runConsoleBuildPass = async function () {
    let buildOut = null;
    if (serverOnline && !isHostedOnFirebase()) {
      try {
        const res = await serverFetch('/api/console/build', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ auto_generate: true, apiKey: getEffectiveGeminiKey() })
        });
        const data = await res.json().catch(() => null);
        if (data && data.build) {
          buildOut = data.build;
          if (data.state) {
            consoleState = Engine.ensureConsoleState(data.state);
            saveLocalConsoleState();
            pushFirebaseConsole();
          }
        }
      } catch (_) {}
    } else if (getFirebaseAuthState()) {
      localXrayCards.push({
        id: `xray-build-wait-${Date.now().toString(36)}`,
        title: 'Building Verified Code...',
        body: 'Sent build job to PC processor via cloud mailbox. Waiting for verified output...'
      });
      if (localXrayCards.length > 8) localXrayCards.shift();
      renderFeed();
      scrollToLatest(true);

      const jobRes = await submitCloudProcessorJob('build_project', {
        auto_generate: true,
        room_id: consoleState.active_room_id,
        apiKey: getEffectiveGeminiKey()
      }, 35000);
      if (jobRes.ok && jobRes.job && jobRes.job.result && jobRes.job.result.build) {
        buildOut = jobRes.job.result.build;
        await pullFirebaseConsole();
      } else if (jobRes.queued) {
        buildOut = { ok: false, code: 'ERR_PC_WORKER_QUEUED', error: `Queued in cloud (${jobRes.jobId}) — your PC will build it when online.` };
      }
    }

    if (!buildOut && typeof Engine.assembleProjectBuild === 'function') {
      buildOut = Engine.assembleProjectBuild(consoleState);
    }

    if (buildOut && buildOut.ok) {
      lastBuildOutput = buildOut;
      const fileList = (buildOut.files || []).map(f => `• ${f.filename} (${f.room_ids.length} room(s))`).join('\n');
      localXrayCards.push({
        id: `xray-build-${Date.now().toString(36)}`,
        title: `Verified Build Passed (${buildOut.rooms_built} room(s) · ${buildOut.total_assertions} checks)`,
        body: `${fileList}\n\n${clipTraceText(buildOut.bundle_code, 2200)}`,
        hasBuildDownload: true
      });
    } else {
      const msg = (buildOut && buildOut.error) || 'No buildable output found yet.';
      const code = (buildOut && buildOut.code) || 'ERR_BUILD_NO_ARTIFACTS';
      localXrayCards.push({
        id: `xray-build-err-${Date.now().toString(36)}`,
        title: `Build Blocked (${code})`,
        body: msg
      });
    }
    if (localXrayCards.length > 8) localXrayCards.shift();
    renderAll();
    scrollToLatest(true);
  };

  window.handleSend = async function () {
    if (isSending) return;
    closeSlashMenu();
    const inputEl = document.getElementById('console_input');
    const text = String(inputEl ? inputEl.value : '').trim();
    if (!text) return;

    const xrayKind = matchXrayCommand(text);
    if (xrayKind) {
      inputEl.value = '';
      autoGrowInput(inputEl);
      if (xrayKind === 'next') {
        await window.jumpToNextUrgent();
      } else if (xrayKind === 'clear') {
        await window.clearContextWindowUi();
      } else if (xrayKind === 'build') {
        await window.runConsoleBuildPass();
      } else if (xrayKind === 'generate') {
        await window.runConsoleGenerateProgram();
      } else if (xrayKind === 'certify') {
        await window.runConsoleCertifyProject();
      } else if (xrayKind === 'diagnostics') {
        window.toggleDiagnosticsPanel(true);
      } else if (xrayKind === 'history') {
        archiveRoomFilter = consoleState.active_room_id || 'ALL';
        showArchivedMessages = true;
        renderFeed({ scrollToBottom: true });
      } else if (xrayKind === 'search') {
        const qText = text.replace(/^\/search\s*/i, '').trim();
        const searchRes = Engine.search_rooms(consoleState, { query: qText, limit: 20 });
        localXrayCards.push({
          id: `xray-search-${Date.now().toString(36)}`,
          title: qText ? `Search: "${qText}"` : 'Search Nodes by Topic',
          body: qText
            ? Engine.formatSearchResultsView(searchRes)
            : 'Type /search <topic> (for example: /search billing) or use the search box in the Topics drawer or Focus Compass table.'
        });
        if (localXrayCards.length > 8) localXrayCards.shift();
        renderFeed({ scrollToBottom: true });
      } else if (xrayKind === 'related') {
        const relRes = Engine.compute_room_relatedness(consoleState, consoleState.active_room_id, { limit: 25 });
        localXrayCards.push({
          id: `xray-rel-${Date.now().toString(36)}`,
          title: `Related Nodes — ${relRes.reference_title || consoleState.active_room_id}`,
          body: Engine.formatRelatednessView(relRes)
        });
        if (localXrayCards.length > 8) localXrayCards.shift();
        renderFeed({ scrollToBottom: true });
      } else {
        window.showConsoleXray(xrayKind);
      }
      return;
    }

    if (/https:\/\/docs\.google\.com\/document\/d\//i.test(text)) {
      localXrayCards.push({
        id: `xray-gdoc-hint-${Date.now().toString(36)}`,
        title: 'Tip: Google Doc Upload',
        body: 'Penny cannot open private Google Doc links directly from the browser. Export your Doc as .docx or .txt and tap 📎 (or paste the text here).'
      });
      if (localXrayCards.length > 8) localXrayCards.shift();
    }

    window.dismissConsoleError();
    const viewportSeqs = getActiveViewportSeqs();
    isSending = true;
    const sendBtn = document.getElementById('btn_send');
    if (sendBtn) sendBtn.disabled = true;
    inputEl.value = '';
    autoGrowInput(inputEl);

    try {
      if (serverOnline && !isHostedOnFirebase()) {
        const started = Date.now();
        const res = await serverFetch('/api/console/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: text,
            viewport_message_seqs: viewportSeqs,
            pinned_seqs: consoleState.pinned_seqs,
            active_room_id: consoleState.active_room_id,
            device_id: getDeviceId(),
            apiKey: getEffectiveGeminiKey(),
            llm_config: getLocalLlmConfig()
          })
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) {
          consoleState = Engine.ensureConsoleState(data.state);
          recordTrace({
            kind: 'chat_turn',
            ok: true,
            code: 'OK',
            summary: `Turn #${data.userMessage ? data.userMessage.seq : '?'} via server -> ${consoleState.active_room_id}`,
            active_room_id: consoleState.active_room_id,
            details: {
              latency_ms: Date.now() - started,
              zone_tokens_est: data.receipt ? data.receipt.zone_tokens_est : undefined,
              receipt: data.receipt || null,
              gatekeeper: data.gatekeeper_trace || null
            }
          }, { skipStateAppend: true });
          saveLocalConsoleState();
          pushFirebaseConsole();
          renderAll();
          scrollToLatest(true);
          return;
        }
        const errCode = data.error_code || Engine.ERROR_CODES.ERR_SERVER_HTTP;
        recordTrace({
          kind: 'chat_turn',
          ok: false,
          code: errCode,
          summary: `Server /api/console/chat failed (HTTP ${res.status})`,
          details: { http_status: data.http_status || res.status, latency_ms: Date.now() - started, error_detail: data.error || `HTTP ${res.status}` }
        });
        inputEl.value = text;
        autoGrowInput(inputEl);
        showConsoleError(toFriendlyError(data.error || `HTTP ${res.status}`), errCode);
        return;
      }

      const assembled = Engine.assembleZonePromptPayload(consoleState, {
        userMessage: text,
        viewportMessageSeqs: viewportSeqs,
        pinnedSeqs: consoleState.pinned_seqs,
        activeRoomId: consoleState.active_room_id
      });

      let llmResult;
      try {
        llmResult = await callGeminiDirectBrowser(assembled.systemInstruction, assembled.prompt);
      } catch (err) {
        const errCode = err.code || Engine.ERROR_CODES.ERR_LLM_HTTP_ERROR;
        recordTrace({
          kind: 'chat_turn',
          ok: false,
          code: errCode,
          summary: `Gemini direct call failed (${errCode})`,
          active_room_id: consoleState.active_room_id,
          details: {
            http_status: err.httpStatus || null,
            api_status: err.apiStatus || '',
            models_tried: err.modelsTried || [],
            latency_ms: err.latencyMs || null,
            zone_tokens_est: assembled.receipt.zone_tokens_est,
            receipt: assembled.receipt,
            system_instruction_length: assembled.systemInstruction.length,
            prompt_length: assembled.prompt.length,
            prompt_preview: clipTraceText(assembled.prompt, 8000),
            error_detail: err.message
          }
        });
        saveLocalConsoleState();
        inputEl.value = text;
        autoGrowInput(inputEl);
        showConsoleError(toFriendlyError(err.message), errCode);
        return;
      }

      const parsed = llmResult.parsed;
      const llmMeta = llmResult.meta || {};
      const userMsg = Engine.appendMessage(consoleState, {
        role: 'user',
        text,
        device_id: getDeviceId(),
        room_id: consoleState.active_room_id,
        viewport_snapshot: viewportSeqs
      });
      const assistantMsg = Engine.appendMessage(consoleState, {
        role: 'assistant',
        text: parsed.reply.trim(),
        device_id: getDeviceId(),
        room_id: consoleState.active_room_id,
        context_receipt: Object.assign({}, assembled.receipt, {
          usedGemini: true,
          model_used: llmMeta.model_used || '',
          latency_ms: llmMeta.latency_ms || 0
        })
      });
      const gateTrace = Engine.runBackgroundGatekeeper(consoleState, userMsg, assistantMsg, parsed);
      recordTrace({
        kind: 'chat_turn',
        ok: true,
        code: 'OK',
        summary: `Turn #${userMsg.seq} -> ${gateTrace.active_room_id}`,
        active_room_id: gateTrace.active_room_id,
        details: {
          model_used: llmMeta.model_used,
          models_tried: llmMeta.models_tried,
          http_status: llmMeta.http_status,
          latency_ms: llmMeta.latency_ms,
          finish_reason: llmMeta.finish_reason,
          json_parsed: llmMeta.json_parsed,
          json_parse_error: llmMeta.json_parse_error || '',
          zone_tokens_est: assembled.receipt.zone_tokens_est,
          receipt: assembled.receipt,
          gradient_rooms: assembled.gradient ? assembled.gradient.rooms : null,
          system_instruction_length: assembled.systemInstruction.length,
          system_instruction_preview: clipTraceText(assembled.systemInstruction, 2000),
          prompt_length: assembled.prompt.length,
          prompt_preview: clipTraceText(assembled.prompt, 8000),
          raw_response_length: llmMeta.raw_text_length,
          raw_response_preview: llmMeta.raw_text_preview,
          gatekeeper: gateTrace
        }
      });
      saveLocalConsoleState();
      pushFirebaseConsole();
      renderAll();
      scrollToLatest(true);
    } finally {
      isSending = false;
      if (sendBtn) sendBtn.disabled = false;
      if (inputEl) inputEl.focus();
    }
  };

  // ==================== RENDERING ====================

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function updateGrowthPill() {
    const pill = document.getElementById('console_growth_pill');
    if (!pill) return;
    const stats = Engine.getGrowthStats(consoleState);
    const tWord = stats.topicCount === 1 ? 'topic' : 'topics';
    const nWord = stats.noteCount === 1 ? 'note' : 'notes';
    const qWord = stats.openQuestionCount === 1 ? 'question' : 'questions';
    pill.textContent = `🌱 ${stats.topicCount} ${tWord} · ${stats.noteCount} ${nWord} · ${stats.openQuestionCount} ${qWord}`;
  }

  function renderFeed(opts = {}) {
    const feed = document.getElementById('console_feed');
    if (!feed) return;

    let nextHtml;
    const floorSeq = Math.max(0, Number(consoleState.context_floor_seq) || 0);
    const baseVisible = (showArchivedMessages || floorSeq <= 0)
      ? consoleState.messages
      : consoleState.messages.filter(m => Number(m.seq || 0) > floorSeq);
    const visibleMessages = (showArchivedMessages && archiveRoomFilter && archiveRoomFilter !== 'ALL')
      ? baseVisible.filter(m => m && m.room_id === archiveRoomFilter)
      : baseVisible;
    const archivedCount = Math.max(0, consoleState.messages.length - baseVisible.length);
    const hasContent = Boolean(visibleMessages.length || localXrayCards.length || archivedCount > 0 || showArchivedMessages);
    if (!hasContent) {
      nextHtml = `<div class="empty-state">
        <strong>Hi, I'm Penny.</strong><br>
        Chat normally or tap <strong>📎</strong> to upload your notes or project files.<br>
        Type <code>/tree</code> anytime to see your memory grow.
      </div>`;
    } else {
      const roomOpts = ['<option value="ALL"' + (archiveRoomFilter === 'ALL' ? ' selected' : '') + '>All rooms</option>']
        .concat(Object.values(consoleState.rooms || {}).filter(Boolean).map(r =>
          `<option value="${escapeHtml(r.id)}"${archiveRoomFilter === r.id ? ' selected' : ''}>${escapeHtml(r.title || r.id)}</option>`
        )).join('');
      const archiveBannerHtml = (floorSeq > 0 || showArchivedMessages) && (archivedCount > 0 || showArchivedMessages)
        ? `<div class="xray-card" style="padding:8px 12px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;">
            <span style="font-size:0.78rem;color:var(--muted);">
              ${showArchivedMessages
                ? `Showing saved &amp; cleared messages (${visibleMessages.length} match${visibleMessages.length === 1 ? '' : 'es'}).`
                : `Clean slate active · ${archivedCount} earlier message(s) tucked in memory.`}
            </span>
            <div style="display:flex;gap:6px;align-items:center;">
              ${showArchivedMessages ? `<select aria-label="Filter archived chat by room" onchange="setArchiveRoomFilter(this.value)" style="font-size:0.75rem;padding:2px 6px;background:#0f172a;color:#e2e8f0;border:1px solid #334155;border-radius:6px;">${roomOpts}</select>` : ''}
              <button type="button" class="banner-btn secondary" onclick="toggleArchivedMessages(${showArchivedMessages ? 'false' : 'true'})">
                ${showArchivedMessages ? 'Hide earlier' : 'Show earlier'}
              </button>
            </div>
          </div>`
        : '';

      const msgHtml = visibleMessages.map(m => {
        const safeRole = m.role === 'assistant' ? 'assistant' : (m.role === 'system' ? 'system' : 'user');
        return `<article class="msg-row role-${safeRole}" data-seq="${m.seq}">
        <div class="msg-text">${escapeHtml(m.text)}</div>
      </article>`;
      }).join('');

      const xrayHtml = localXrayCards.map(c => `
      <div class="xray-card">
        <div class="xray-card-hdr">
          <span>${escapeHtml(c.title)}</span>
          <div style="display:flex;gap:6px;align-items:center;">
            ${c.hasBuildDownload ? '<button type="button" class="banner-btn" onclick="downloadLastBuildFile()">⬇ Download Code</button>' : ''}
            <button type="button" class="banner-btn secondary" onclick="dismissXrayCard('${escapeHtml(c.id)}')">✕</button>
          </div>
        </div>
        <pre class="xray-card-body" data-xray-id="${escapeHtml(c.id)}">${escapeHtml(c.body)}</pre>
      </div>
    `).join('');

      nextHtml = archiveBannerHtml + msgHtml + xrayHtml;
    }

    if (nextHtml === lastRenderedFeedHtml) {
      if (opts.scrollToBottom === true) {
        feed.scrollTop = feed.scrollHeight;
        isScrolledUp = false;
      }
      updateViewportUI();
      return;
    }

    const prevTop = feed.scrollTop;
    const xrayScrollMap = new Map();
    feed.querySelectorAll('.xray-card-body[data-xray-id]').forEach(el => {
      if (el.scrollTop > 0) xrayScrollMap.set(el.getAttribute('data-xray-id'), el.scrollTop);
    });

    if (msgObserver) msgObserver.disconnect();
    visibleSeqs.clear();

    feed.innerHTML = nextHtml;
    lastRenderedFeedHtml = nextHtml;

    if (!hasContent) return;

    if (msgObserver) {
      feed.querySelectorAll('.msg-row').forEach(el => msgObserver.observe(el));
    }

    if (xrayScrollMap.size > 0) {
      feed.querySelectorAll('.xray-card-body[data-xray-id]').forEach(el => {
        const id = el.getAttribute('data-xray-id');
        if (xrayScrollMap.has(id)) el.scrollTop = xrayScrollMap.get(id);
      });
    }

    if (opts.scrollToBottom === true) {
      feed.scrollTop = feed.scrollHeight;
      isScrolledUp = false;
    } else if (isScrolledUp || opts.preserveScroll) {
      const maxTop = Math.max(0, feed.scrollHeight - feed.clientHeight);
      feed.scrollTop = Math.min(prevTop, maxTop);
    } else {
      feed.scrollTop = feed.scrollHeight;
    }
    updateViewportUI();
  }

  function renderProjectSwitcher() {
    const sel = document.getElementById('console_project_switcher');
    if (!sel || typeof Engine.list_projects !== 'function') return;
    const info = Engine.list_projects(consoleState);
    const activePid = info.active_project_id || 'all';
    const groups = [
      { key: 'active', label: 'Active Projects', items: [] },
      { key: 'reference', label: 'Reference', items: [] },
      { key: 'archive', label: 'Archive', items: [] },
      { key: 'benchmark', label: 'Benchmarks', items: [] }
    ];
    const groupMap = new Map(groups.map(g => [g.key, g]));
    for (const p of (info.projects || [])) {
      const cat = String(p.category || 'active').toLowerCase();
      const target = groupMap.get(cat) || groupMap.get('active');
      target.items.push(p);
    }
    const opts = [`<option value="all"${activePid === 'all' ? ' selected' : ''}>All Projects</option>`];
    for (const g of groups) {
      if (!g.items.length) continue;
      const inner = g.items.map(p => {
        const selAttr = p.id === activePid ? ' selected' : '';
        return `<option value="${escapeHtml(p.id)}"${selAttr}>${escapeHtml(p.title)}</option>`;
      }).join('');
      opts.push(`<optgroup label="${escapeHtml(g.label)}">${inner}</optgroup>`);
    }
    const nextHtml = opts.join('');
    if (sel.innerHTML !== nextHtml) sel.innerHTML = nextHtml;
    sel.value = activePid;
  }

  function renderProposals() {
    const bar = document.getElementById('console_proposals_bar');
    if (!bar) return;
    const scope = typeof Engine.getProjectScope === 'function' ? Engine.getProjectScope(consoleState) : { is_all: true, room_ids: new Set() };
    const pending = (consoleState.proposals || []).filter(p => p.status === 'pending' && (scope.is_all || scope.room_ids.has(p.room_id)));
    if (!pending.length) {
      bar.style.display = 'none';
      bar.innerHTML = '';
      return;
    }
    bar.style.display = 'flex';
    bar.innerHTML = pending.slice(-2).map(p => {
      let label;
      if (p.kind === 'CONTRADICTION') {
        label = `Clash to decide: ${p.title}`;
      } else if (p.kind === 'SPLIT_ROOM') {
        label = `Topic getting long: ${p.title}`;
      } else {
        label = `Suggested update: ${p.title}`;
      }
      return `
        <div class="proposal-chip">
          <div class="proposal-chip-text">
            <strong>${escapeHtml(label)}</strong>
            <div style="font-size:0.74rem;color:var(--muted);">${escapeHtml(p.detail)}</div>
          </div>
          <div class="proposal-chip-actions">
            <button type="button" class="banner-btn approve" onclick="resolveProposalUi('${escapeHtml(p.id)}','approved')">Approve</button>
            <button type="button" class="banner-btn secondary" onclick="resolveProposalUi('${escapeHtml(p.id)}','declined')">Ignore</button>
          </div>
        </div>
      `;
    }).join('');
  }

  function renderDrawer() {
    const drawer = document.getElementById('console_drawer');
    const prevDrawerTop = drawer ? drawer.scrollTop : 0;
    const keyStatus = document.getElementById('drawer_key_status');
    const keyInput = document.getElementById('drawer_gemini_key');
    const savedKey = String(localStorage.getItem('exocortex_gemini_key') || '').trim();
    if (keyInput && !keyInput.value && savedKey) keyInput.value = savedKey;
    if (keyStatus) {
      if (savedKey && savedKey !== DEFAULT_GEMINI_KEY) {
        keyStatus.textContent = 'Connected (Saved Key)';
        keyStatus.className = 'drawer-status ok';
      } else if (getEffectiveGeminiKey()) {
        keyStatus.textContent = 'Using Default Key (Update if expired)';
        keyStatus.className = 'drawer-status warn';
      } else {
        keyStatus.textContent = 'Needs API Key';
        keyStatus.className = 'drawer-status warn';
      }
    }

    const leanStatusEl = document.getElementById('drawer_lean_status');
    const leanUrlInput = document.getElementById('drawer_lean_url');
    const savedLeanUrl = getLeanVerifierUrl();
    if (leanUrlInput && !leanUrlInput.value && savedLeanUrl) leanUrlInput.value = savedLeanUrl;
    if (leanStatusEl) {
      if (cachedLeanStatus && cachedLeanStatus.available) {
        if (cachedLeanStatus.engine === 'pc_cloud_worker') {
          leanStatusEl.textContent = `PC Processor Online (${cachedLeanStatus.host || 'PC'}${cachedLeanStatus.lean_version ? ' · ' + cachedLeanStatus.lean_version : ''})`;
        } else {
          leanStatusEl.textContent = `Connected (${cachedLeanStatus.engine}${cachedLeanStatus.lean_version ? ' · ' + cachedLeanStatus.lean_version : ''})`;
        }
        leanStatusEl.className = 'drawer-status ok';
      } else if (cachedLeanStatus && cachedLeanStatus.last_seen && cachedLeanStatus.worker_online === false) {
        leanStatusEl.textContent = 'PC Processor Offline (Jobs queue in cloud until PC wakes)';
        leanStatusEl.className = 'drawer-status warn';
      } else {
        leanStatusEl.textContent = 'Not Connected (Start PC processor or sign in to pair)';
        leanStatusEl.className = 'drawer-status warn';
      }
    }

    const roomsList = document.getElementById('drawer_rooms_list');
    if (roomsList) {
      const pull = Engine.computeCompletionPull(consoleState);
      const scope = typeof Engine.getProjectScope === 'function' ? Engine.getProjectScope(consoleState) : { is_all: true, room_ids: new Set() };
      const urgById = new Map((pull.ranked || []).map(item => [item.room_id, item]));
      const qDrawer = String(drawerRoomSearch || '').trim();
      let rooms;
      if (qDrawer && typeof Engine.search_rooms === 'function') {
        const sr = Engine.search_rooms(consoleState, { query: qDrawer, include_stale: true, limit: 50 });
        rooms = (sr.results || []).map(hit => consoleState.rooms[hit.room_id]).filter(Boolean);
      } else {
        rooms = Object.values(consoleState.rooms || {})
          .filter(r => (r.kind !== 'method' || r.message_seqs.length > 0) && (scope.is_all || scope.room_ids.has(r.id)))
          .sort((a, b) => {
            const ua = urgById.get(a.id)?.score || 0;
            const ub = urgById.get(b.id)?.score || 0;
            if (ub !== ua) return ub - ua;
            return String(a.title || '').localeCompare(String(b.title || ''));
          });
      }
      const nextRoomsHtml = rooms.map(r => {
        const isActive = r.id === consoleState.active_room_id;
        const isStale = r.state === 'STALE';
        const u = urgById.get(r.id);
        let badge = '';
        if (r.state === 'VERIFIED_COLLAPSED') {
          badge = '<span class="room-item-urg urg-done">✓</span>';
        } else if (u && u.score >= 7) {
          badge = `<span class="room-item-urg urg-high">⚡${u.score}</span>`;
        } else if (u && u.score >= 5) {
          badge = `<span class="room-item-urg urg-med">⚡${u.score}</span>`;
        }
        return `<button type="button" class="room-item ${isActive ? 'active' : ''} ${isStale ? 'stale' : ''}" onclick="enterRoomFromDrawer('${escapeHtml(r.id)}')">
          <span>${escapeHtml(r.title)}</span>
          <span class="room-item-count">${badge}${r.message_seqs.length}</span>
        </button>`;
      }).join('');
      if (nextRoomsHtml !== lastRenderedDrawerRoomsHtml) {
        roomsList.innerHTML = nextRoomsHtml;
        lastRenderedDrawerRoomsHtml = nextRoomsHtml;
      }
    }

    const authLabel = document.getElementById('drawer_auth_label');
    const signOutBtn = document.getElementById('btn_drawer_signout');
    const auth = getFirebaseAuthState();
    if (authLabel) authLabel.textContent = auth && auth.email ? `Signed in as ${auth.email}` : 'Not signed in';
    if (signOutBtn) signOutBtn.style.display = auth ? 'block' : 'none';
    if (drawer && prevDrawerTop > 0) drawer.scrollTop = prevDrawerTop;
  }

  function renderUrgencyBar() {
    const bar = document.getElementById('console_urgency_bar');
    const txt = document.getElementById('console_urgency_text');
    if (!bar || !txt) return;
    const pull = Engine.computeCompletionPull(consoleState);
    if (!pull.blocker_count || !pull.top_blocker) {
      bar.style.display = 'none';
      return;
    }
    const b = pull.top_blocker;
    txt.textContent = `⚡ ${b.label}: ${b.title} (${pull.verified_count}/${Math.max(1, pull.total_topics)} locked)`;
    bar.style.display = 'flex';
  }

  // ==================== 6-METRIC EMOTION COMPARATOR & FOCUS COMPASS ====================

  const diagFilters = {
    owner: 'ALL',
    lens: 'ALL',
    min_entropy: null,
    search: '',
    sort_by: 'focus_priority'
  };
  let diagSortWired = false;
  const diagCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

  function getDiagOwnerColor(owner) {
    if (owner === 'COLLAPSE_READY') return '#34d399';
    if (owner === 'PENNY') return '#60a5fa';
    if (owner === 'HUMAN') return '#fbbf24';
    return '#f87171';
  }

  function getDiagOwnerShort(owner) {
    if (owner === 'COLLAPSE_READY') return 'Solid';
    if (owner === 'PENNY') return 'Penny';
    if (owner === 'HUMAN') return 'Intention';
    return 'Zone';
  }

  function sortDiagRowsDom(table, th, direction) {
    const tbody = table.tBodies[0];
    if (!tbody) return;
    const index = th.cellIndex;
    const type = th.dataset.type || 'text';
    const factor = direction === 'ascending' ? 1 : -1;
    const rows = [...tbody.rows];
    const readVal = (row) => {
      const cell = row.cells[index];
      if (!cell) return '';
      return cell.dataset.value !== undefined ? cell.dataset.value : cell.textContent.trim();
    };
    const keyed = rows.map((row) => ({ row, val: readVal(row) }));
    keyed.sort((a, b) => factor * (type === 'number' ? (Number(a.val) - Number(b.val)) : diagCollator.compare(a.val, b.val)));
    const orderedRows = keyed.map((k) => k.row);

    const reorder = () => {
      const move = Object.hasOwn(Element.prototype, 'moveBefore')
        ? (node) => tbody.moveBefore(node, null)
        : (node) => tbody.append(node);
      for (const row of orderedRows) move(row);
    };

    if (orderedRows.length <= 250 && typeof table.startViewTransition === 'function') {
      table.startViewTransition(reorder);
    } else if (orderedRows.length <= 250 && typeof document.startViewTransition === 'function') {
      document.startViewTransition(reorder);
    } else {
      reorder();
    }

    const statusEl = document.getElementById('diag_sort_status');
    const btn = th.querySelector('button');
    if (statusEl) {
      statusEl.textContent = `Sorted by ${btn ? btn.textContent.trim() : 'column'}, ${direction}, ${orderedRows.length} rows`;
    }
  }

  function wireDiagnosticsTableSort() {
    if (diagSortWired) return;
    const table = document.getElementById('penny_diag_table');
    if (!table || !table.tHead) return;
    diagSortWired = true;

    const activateSort = (button) => {
      const th = button.closest('th');
      if (!th) return;
      const direction = th.getAttribute('aria-sort') === 'ascending' ? 'descending' : 'ascending';
      for (const header of table.tHead.rows[0].cells) header.removeAttribute('aria-sort');
      th.setAttribute('aria-sort', direction);
      sortDiagRowsDom(table, th, direction);
      button.focus();
    };

    table.addEventListener('command', (event) => {
      if (event.command === '--sort' && event.source) activateSort(event.source);
    });

    if (!('commandForElement' in HTMLButtonElement.prototype)) {
      for (const button of table.tHead.querySelectorAll('button[command="--sort"]')) {
        button.addEventListener('click', () => activateSort(button));
      }
    }
  }

  function renderDiagnosticsScatterSvg(items) {
    const wrap = document.getElementById('diag_scatter_svg_wrap');
    if (!wrap) return;
    const W = 280;
    const H = 220;
    const padL = 32;
    const padR = 14;
    const padT = 16;
    const padB = 28;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const xPos = (pct) => (padL + (Math.max(0, Math.min(100, pct)) / 100) * plotW).toFixed(1);
    const yPos = (pct) => (padT + (1 - Math.max(0, Math.min(100, pct)) / 100) * plotH).toFixed(1);
    const x70 = xPos(70);
    const y70 = yPos(70);

    const dots = items.map((it) => {
      const cx = xPos(it.x_alignment_pct);
      const cy = yPos(it.y_rigor_pct);
      const color = getDiagOwnerColor(it.owner);
      const r = it.entropy_pct >= 45 ? 6.5 : 5;
      const isAct = it.room_id === consoleState.active_room_id;
      const tip = `${it.title} — X:${it.x_alignment_pct}% Y:${it.y_rigor_pct}% (${getDiagOwnerShort(it.owner)}, Ent:${it.entropy_pct}%)`;
      const ridAttr = escapeHtml(it.room_id);
      return `<g class="diag-dot-group" role="button" tabindex="0" aria-label="${escapeHtml(tip)}" onclick="enterRoomFromDrawer('${ridAttr}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();enterRoomFromDrawer('${ridAttr}');}">` +
        `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}" stroke="${isAct ? '#ffffff' : '#0f172a'}" stroke-width="${isAct ? '2' : '1'}">` +
        `<title>${escapeHtml(tip)}</title></circle></g>`;
    }).join('');

    wrap.innerHTML = `<svg class="diag-scatter-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="2D Node Diagnostics Scatter Plot: Intention and Goal Alignment on X axis versus Structural and Proof Rigor on Y axis">` +
      `<rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="rgba(15,23,42,0.7)" stroke="#334155" stroke-width="1"/>` +
      `<line x1="${x70}" y1="${padT}" x2="${x70}" y2="${padT + plotH}" stroke="#475569" stroke-dasharray="3 3" stroke-width="1"/>` +
      `<line x1="${padL}" y1="${y70}" x2="${padL + plotW}" y2="${y70}" stroke="#475569" stroke-dasharray="3 3" stroke-width="1"/>` +
      `<text x="${padL + 4}" y="${padT + 11}" class="diag-quad-lbl">Intention (TL)</text>` +
      `<text x="${padL + plotW - 4}" y="${padT + 11}" text-anchor="end" class="diag-quad-lbl">Solid (TR)</text>` +
      `<text x="${padL + 4}" y="${padT + plotH - 5}" class="diag-quad-lbl">Zone (BL)</text>` +
      `<text x="${padL + plotW - 4}" y="${padT + plotH - 5}" text-anchor="end" class="diag-quad-lbl">Penny (BR)</text>` +
      `<text x="${padL + plotW / 2}" y="${H - 6}" text-anchor="middle" class="diag-axis-lbl">Intention &amp; Goal Alignment (X%)</text>` +
      `<text x="11" y="${padT + plotH / 2}" text-anchor="middle" transform="rotate(-90 11 ${padT + plotH / 2})" class="diag-axis-lbl">Proof &amp; I/O Rigor (Y%)</text>` +
      dots +
      `</svg>`;
  }

  function renderDiagnosticsPanel() {
    const panel = document.getElementById('console_diagnostics_panel');
    if (!panel || panel.hidden) return;
    if (!Engine || typeof Engine.filterAndArrangeFocus !== 'function') return;
    wireDiagnosticsTableSort();

    const rep = Engine.filterAndArrangeFocus(consoleState, {
      owner: diagFilters.owner,
      lens: diagFilters.lens,
      min_entropy: diagFilters.min_entropy,
      search: diagFilters.search || undefined,
      sort_by: diagFilters.sort_by
    });

    const kpisEl = document.getElementById('diag_summary_kpis');
    if (kpisEl && rep && rep.summary) {
      const s = rep.summary;
      kpisEl.textContent = `Solid ${s.quadrants.TOP_RIGHT} · Penny ${s.quadrants.BOTTOM_RIGHT} · Intention ${s.quadrants.TOP_LEFT} · Zone ${s.quadrants.BOTTOM_LEFT} · Messy ${s.high_entropy_count}`;
    }

    const DIAG_LENS_INFO = {
      penny_ready: '🎯 Penny Ready: Your goals are clear — Penny can verify or finish these without bothering you.',
      needs_human: '🎯 Needs Intention: Needs your stated intention or goal compared against what the AI produced.',
      silently_outdated: '⏰ Outdated: An upstream room changed after this room was built.',
      spinning_wheels: '🌀 Spinning Wheels: Edited repeatedly without settling into a verified rule.',
      unproven_core: '💣 Unproven Core: High-impact rooms that still need a Lean 4 proof.'
    };
    const DIAG_OWNER_INFO = {
      PENNY: 'Penny Turn: Clear specs waiting on Penny to verify.',
      HUMAN: 'Needs Intention: Compare your intention against the AI output here.',
      ZONE: 'Raw Zone: Rough notes not yet structured into rules.',
      COLLAPSE_READY: 'Solid: Aligned and verified — ready to rely on.'
    };
    const visibleCount = Array.isArray(rep.items) ? rep.items.length : 0;
    const hasFilter = (
      diagFilters.lens !== 'ALL' ||
      diagFilters.owner !== 'ALL' ||
      diagFilters.min_entropy !== null ||
      Boolean(String(diagFilters.search || '').trim())
    );
    const activeFilterCount = (
      (diagFilters.owner !== 'ALL' ? 1 : 0) +
      (diagFilters.min_entropy !== null ? 1 : 0) +
      (String(diagFilters.search || '').trim() ? 1 : 0)
    );
    const explainerTextEl = document.getElementById('diag_explainer_text');
    if (explainerTextEl) {
      let msg = `Showing ${visibleCount} room${visibleCount === 1 ? '' : 's'}. `;
      if (diagFilters.lens !== 'ALL' && DIAG_LENS_INFO[diagFilters.lens]) {
        msg += DIAG_LENS_INFO[diagFilters.lens];
      } else if (diagFilters.owner !== 'ALL' && DIAG_OWNER_INFO[diagFilters.owner]) {
        msg += DIAG_OWNER_INFO[diagFilters.owner];
      } else if (diagFilters.min_entropy !== null) {
        msg += 'Messy filter ON: showing rooms with Entropy ≥ 45%.';
      } else {
        msg += 'Swipe the quick pills below to filter what needs intention, what Penny can handle, or what is outdated. Tap any room name to open it.';
      }
      if (String(diagFilters.search || '').trim()) {
        msg += ` (Search: "${String(diagFilters.search).trim()}")`;
      }
      explainerTextEl.textContent = msg;
    }
    const resetBtn = document.getElementById('diag_reset_btn');
    if (resetBtn) resetBtn.hidden = !hasFilter;
    const badgeEl = document.getElementById('diag_active_filter_badge');
    if (badgeEl) {
      badgeEl.textContent = `${activeFilterCount} active`;
      badgeEl.hidden = activeFilterCount === 0;
    }

    const lensCounts = (rep && rep.summary && rep.summary.lens_counts) ? rep.summary.lens_counts : {};
    document.querySelectorAll('.diag-lens-pill[data-lens]').forEach((btn) => {
      const lk = btn.dataset.lens;
      btn.setAttribute('aria-pressed', String(lk === diagFilters.lens));
      const cntEl = btn.querySelector('.diag-lens-count');
      if (cntEl) cntEl.textContent = String(lensCounts[lk] || 0);
    });

    document.querySelectorAll('.diag-pill[data-owner]').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.owner === diagFilters.owner));
    });
    const entBtn = document.getElementById('diag_entropy_toggle');
    if (entBtn) entBtn.setAttribute('aria-pressed', String(diagFilters.min_entropy !== null));
    const sortSel = document.getElementById('diag_sort_select');
    if (sortSel && sortSel.value !== diagFilters.sort_by) sortSel.value = diagFilters.sort_by;

    renderDiagnosticsScatterSvg(rep.items || []);

    const tbody = document.getElementById('penny_diag_tbody');
    if (!tbody) return;
    const rowsHtml = (rep.items || []).map((it) => {
      const m = it.metrics;
      const shortTs = it.modified_at ? String(it.modified_at).slice(5, 16).replace('T', ' ') : '';
      const modText = `${shortTs} · ${it.modified_by || 'system'}`;
      const ownerShort = getDiagOwnerShort(it.owner);
      const ridAttr = escapeHtml(it.room_id);
      const op = it.origin_pointer && typeof it.origin_pointer === 'object' ? it.origin_pointer : null;
      const originLabel = escapeHtml(it.origin_pointer_label || '—');
      const originRoomAttr = escapeHtml((op && op.source_room_id) || '');
      const originSeqNum = op && Number.isFinite(Number(op.chat_seq)) ? Number(op.chat_seq) : 0;
      const originTipParts = [];
      if (it.origin_user_verbatim) originTipParts.push(`User: ${String(it.origin_user_verbatim).slice(0, 180)}`);
      if (it.origin_ai_response) originTipParts.push(`AI: ${String(it.origin_ai_response).slice(0, 180)}`);
      const originTipAttr = escapeHtml(originTipParts.join(' | ') || originLabel);
      const salPct = Number.isFinite(Number(it.salience_pct)) ? Number(it.salience_pct) : 50;
      const gStatus = String(it.grounding_status || 'PROBATION');
      const salBadge = gStatus === 'PROBATION'
        ? `<button type="button" class="diag-room-link" title="Probation salience cap — click to approve &amp; unlock" onclick="approveRoomProvenanceUi('${ridAttr}')">${salPct}% ⏳</button>`
        : (gStatus === 'VERIFIED_GROUNDED' ? `${salPct}% ✓` : `${salPct}%`);
      return `<tr data-room-id="${ridAttr}">` +
        `<td data-value="${escapeHtml(it.title)}"><button type="button" class="diag-room-link" onclick="enterRoomFromDrawer('${ridAttr}')">${escapeHtml(it.title)}</button></td>` +
        `<td data-value="${escapeHtml(ownerShort)}"><span class="diag-owner-badge owner-${escapeHtml(String(it.owner || 'ZONE').toLowerCase())}">${escapeHtml(ownerShort)}</span></td>` +
        `<td data-value="${originLabel}" title="${originTipAttr}"><button type="button" class="diag-room-link" onclick="jumpToOriginChat('${originRoomAttr}', ${originSeqNum})">${originLabel}</button></td>` +
        `<td data-value="${salPct}" class="${gStatus === 'PROBATION' ? 'diag-ent-high' : ''}">${salBadge}</td>` +
        `<td data-value="${m.semantic_fidelity_pct}">${m.semantic_fidelity_pct}%</td>` +
        `<td data-value="${m.formal_proof_health_pct}">${m.formal_proof_health_pct}%</td>` +
        `<td data-value="${m.input_binding_pct}">${m.input_binding_pct}%</td>` +
        `<td data-value="${m.output_conformance_pct}">${m.output_conformance_pct}%</td>` +
        `<td data-value="${m.constraint_grounding_pct}">${m.constraint_grounding_pct}%</td>` +
        `<td data-value="${m.goal_gravity_pct}">${m.goal_gravity_pct}%</td>` +
        `<td data-value="${it.belief_persistence_pct}">${it.belief_persistence_pct}%</td>` +
        `<td data-value="${it.entropy_pct}" class="${it.entropy_pct >= 45 ? 'diag-ent-high' : ''}">${it.entropy_pct}%</td>` +
        `<td data-value="${it.blast_radius_pct}">${it.blast_radius_pct}%</td>` +
        `<td data-value="${it.upstream_readiness_pct}">${it.upstream_readiness_pct}%</td>` +
        `<td data-value="${it.upstream_freshness_pct}" class="${it.upstream_freshness_pct < 100 ? 'diag-ent-high' : ''}">${it.upstream_freshness_pct}%</td>` +
        `<td data-value="${it.human_signoff_pct}">${it.human_signoff_pct}%</td>` +
        `<td data-value="${escapeHtml(it.modified_at || '')}" class="diag-mod-cell">${escapeHtml(modText)}</td>` +
        `</tr>`;
    }).join('');
    tbody.innerHTML = rowsHtml || '<tr><td colspan="17" class="diag-empty">No rooms match this filter.</td></tr>';
  }

  window.toggleDiagnosticsPanel = function (force) {
    const panel = document.getElementById('console_diagnostics_panel');
    const btn = document.getElementById('btn_toggle_diagnostics');
    if (!panel) return;
    const nextOpen = typeof force === 'boolean' ? force : panel.hidden;
    panel.hidden = !nextOpen;
    if (btn) btn.setAttribute('aria-expanded', String(nextOpen));
    if (nextOpen) {
      const filterDetails = document.getElementById('diag_filters_details');
      if (filterDetails && !filterDetails.dataset.initResponsive) {
        filterDetails.open = window.innerWidth >= 768;
        filterDetails.dataset.initResponsive = '1';
      }
      const mapDetails = document.getElementById('diag_map_details');
      if (mapDetails && !mapDetails.dataset.initResponsive) {
        mapDetails.open = window.innerWidth >= 900;
        mapDetails.dataset.initResponsive = '1';
      }
      renderDiagnosticsPanel();
    }
  };

  window.resetDiagnosticsFilters = function () {
    diagFilters.owner = 'ALL';
    diagFilters.lens = 'ALL';
    diagFilters.min_entropy = null;
    diagFilters.search = '';
    diagFilters.sort_by = 'focus_priority';
    const searchEl = document.getElementById('diag_search_input');
    if (searchEl) searchEl.value = '';
    renderDiagnosticsPanel();
  };

  window.setDrawerRoomSearch = function (value) {
    drawerRoomSearch = String(value || '');
    lastRenderedDrawerRoomsHtml = null;
    renderDrawer();
  };

  window.setDiagnosticsFilter = function (key, value) {
    if (key === 'owner') diagFilters.owner = String(value || 'ALL').toUpperCase();
    else if (key === 'lens') diagFilters.lens = String(value || 'ALL').toLowerCase();
    else if (key === 'sort_by') diagFilters.sort_by = String(value || 'focus_priority');
    else if (key === 'search') diagFilters.search = String(value || '');
    renderDiagnosticsPanel();
  };

  window.toggleDiagnosticsLens = function (lensKey) {
    const lk = String(lensKey || '').toLowerCase();
    if (diagFilters.lens === lk) {
      diagFilters.lens = 'ALL';
    } else {
      diagFilters.lens = lk;
      diagFilters.owner = 'ALL';
    }
    renderDiagnosticsPanel();
  };

  window.toggleHighEntropyFilter = function () {
    diagFilters.min_entropy = diagFilters.min_entropy === null ? 45 : null;
    renderDiagnosticsPanel();
  };

  function renderAll(opts = {}) {
    renderProjectSwitcher();
    updateGrowthPill();
    renderUrgencyBar();
    renderDiagnosticsPanel();
    renderFeed(opts);
    renderProposals();
    renderDrawer();
  }

  window.toggleDrawer = function (force) {
    const el = document.getElementById('console_drawer');
    if (!el) return;
    const next = typeof force === 'boolean' ? force : !el.classList.contains('open');
    el.classList.toggle('open', next);
    el.setAttribute('aria-hidden', String(!next));
  };

  window.autoGrowInput = function (el) {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(160, el.scrollHeight) + 'px';
  };

  function getFilteredSlashCommands(rawValue, showAll) {
    const val = String(rawValue || '');
    if (showAll && (!val || val === '/')) return SLASH_COMMANDS.slice();
    if (!val.startsWith('/') || /\s/.test(val)) return showAll ? SLASH_COMMANDS.slice() : null;
    const low = val.toLowerCase();
    if (low === '/') return SLASH_COMMANDS.slice();
    const needle = low.slice(1);
    const prefix = [];
    const partial = [];
    for (const item of SLASH_COMMANDS) {
      const cmdLow = item.cmd.toLowerCase();
      if (cmdLow.startsWith(low)) {
        prefix.push(item);
      } else if (cmdLow.includes(needle) || item.desc.toLowerCase().includes(needle)) {
        partial.push(item);
      }
    }
    return prefix.concat(partial);
  }

  function closeSlashMenu() {
    slashMenuOpen = false;
    slashMenuMatches = [];
    slashMenuIndex = 0;
    const menuEl = document.getElementById('slash_command_menu');
    const btnEl = document.getElementById('btn_slash_menu');
    const inputEl = document.getElementById('console_input');
    if (menuEl) {
      menuEl.hidden = true;
      menuEl.innerHTML = '';
    }
    if (btnEl) btnEl.setAttribute('aria-expanded', 'false');
    if (inputEl) {
      inputEl.setAttribute('aria-expanded', 'false');
      inputEl.removeAttribute('aria-activedescendant');
    }
  }

  function renderSlashMenu(matches) {
    const menuEl = document.getElementById('slash_command_menu');
    const btnEl = document.getElementById('btn_slash_menu');
    const inputEl = document.getElementById('console_input');
    if (!menuEl) return;
    if (!matches || matches.length === 0) {
      closeSlashMenu();
      return;
    }
    slashMenuMatches = matches;
    if (slashMenuIndex < 0 || slashMenuIndex >= matches.length) slashMenuIndex = 0;
    slashMenuOpen = true;

    const rowsHtml = matches.map((item, idx) => {
      const active = idx === slashMenuIndex;
      return `<button type="button" id="slash_opt_${idx}" role="option" aria-selected="${active}" class="slash-item${active ? ' active' : ''}" onmousedown="event.preventDefault()" onclick="selectSlashCommand('${escapeHtml(item.cmd)}')">` +
        `<span class="slash-item-icon" aria-hidden="true">${escapeHtml(item.icon)}</span>` +
        `<span class="slash-item-cmd">${escapeHtml(item.cmd)}</span>` +
        `<span class="slash-item-desc">${escapeHtml(item.desc)}</span>` +
      `</button>`;
    }).join('');

    menuEl.innerHTML =
      `<div class="slash-menu-header">` +
        `<span>Commands · tap or press Enter</span>` +
        `<button type="button" class="slash-menu-close" onmousedown="event.preventDefault()" onclick="closeSlashMenu()" aria-label="Close commands">✕</button>` +
      `</div>` +
      rowsHtml;
    menuEl.hidden = false;

    if (btnEl) btnEl.setAttribute('aria-expanded', 'true');
    if (inputEl) {
      inputEl.setAttribute('aria-expanded', 'true');
      inputEl.setAttribute('aria-activedescendant', `slash_opt_${slashMenuIndex}`);
    }

    const activeRow = menuEl.querySelector('.slash-item.active');
    if (activeRow && typeof activeRow.scrollIntoView === 'function') {
      activeRow.scrollIntoView({ block: 'nearest' });
    }
  }

  window.closeSlashMenu = closeSlashMenu;

  window.toggleSlashMenu = function () {
    const inputEl = document.getElementById('console_input');
    if (slashMenuOpen) {
      closeSlashMenu();
      return;
    }
    slashMenuIndex = 0;
    const matches = getFilteredSlashCommands(inputEl ? inputEl.value : '', true);
    renderSlashMenu(matches);
    if (inputEl) inputEl.focus({ preventScroll: true });
  };

  window.onComposerInput = function (el) {
    const val = String(el ? el.value : '');
    if (!val.startsWith('/') || /\s/.test(val)) {
      if (slashMenuOpen) closeSlashMenu();
      return;
    }
    const matches = getFilteredSlashCommands(val, false);
    slashMenuIndex = 0;
    renderSlashMenu(matches);
  };

  window.selectSlashCommand = function (cmd, opts) {
    const inputEl = document.getElementById('console_input');
    closeSlashMenu();
    if (!inputEl) return;
    inputEl.value = cmd;
    autoGrowInput(inputEl);
    if (opts && opts.fillOnly) {
      inputEl.focus({ preventScroll: true });
      return;
    }
    handleSend();
  };

  window.onComposerKeyDown = function (e) {
    if (slashMenuOpen && slashMenuMatches.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        slashMenuIndex = (slashMenuIndex + 1) % slashMenuMatches.length;
        renderSlashMenu(slashMenuMatches);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        slashMenuIndex = (slashMenuIndex - 1 + slashMenuMatches.length) % slashMenuMatches.length;
        renderSlashMenu(slashMenuMatches);
        return;
      }
      if (e.key === 'Home') {
        e.preventDefault();
        slashMenuIndex = 0;
        renderSlashMenu(slashMenuMatches);
        return;
      }
      if (e.key === 'End') {
        e.preventDefault();
        slashMenuIndex = slashMenuMatches.length - 1;
        renderSlashMenu(slashMenuMatches);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        closeSlashMenu();
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        window.selectSlashCommand(slashMenuMatches[slashMenuIndex].cmd, { fillOnly: true });
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        window.selectSlashCommand(slashMenuMatches[slashMenuIndex].cmd);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  function setupMobileViewportSync() {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const shell = document.querySelector('.chat-shell');
    if (!shell) return;
    const applyHeight = () => {
      const vv = window.visualViewport;
      if (vv && vv.height > 120) {
        shell.style.height = `${Math.round(vv.height)}px`;
      }
    };
    window.visualViewport.addEventListener('resize', applyHeight);
    window.visualViewport.addEventListener('scroll', applyHeight);
    applyHeight();
  }

  window.addEventListener('DOMContentLoaded', async () => {
    setupMobileViewportSync();
    setupViewportObserver();
    setupDragAndDrop();
    document.addEventListener('pointerdown', (ev) => {
      if (!slashMenuOpen) return;
      const wrap = document.querySelector('.composer-wrap');
      if (wrap && !wrap.contains(ev.target)) closeSlashMenu();
    });
    await initTransportAndSync();
    renderAll();
    scrollToLatest(false);

    let bgTick = 0;
    setInterval(async () => {
      if (document.hidden || isSending) return;
      bgTick++;
      if (getFirebaseAuthState()) {
        const beforeSig = getConsoleSyncSignature(consoleState);
        const pulled = await pullFirebaseConsole();
        if (pulled && getConsoleSyncSignature(consoleState) !== beforeSig) {
          renderAll({ preserveScroll: true });
        }
        if (bgTick % 4 === 0) {
          await refreshLeanStatus();
        }
      }
    }, 6000);
  });
}());
