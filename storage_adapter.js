'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const ExocortexEngine = require('./exocortex_engine.js');
const pennyIo = require('./penny_io.js');

const VALID_STORAGE_BACKENDS = Object.freeze([
  'local_json',
  'sqlite',
  'firebase_rtdb',
  'sql_http'
]);

const DEFAULT_FIREBASE_STATE_PATH = '/exocortex_v36/console.json';

function makeErr(code, error, extra = {}) {
  return Object.assign({ ok: false, code, error: String(error || code) }, extra);
}

function escapeRegexLiteral(s) {
  return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function deriveSaltFingerprint(accountSalt) {
  const clean = String(accountSalt === undefined || accountSalt === null ? '' : accountSalt).trim();
  if (!clean) return null;
  return ExocortexEngine.sha256Hex(clean).slice(0, 12);
}

function encryptVaultReverseMap(reverseMap, accountSalt) {
  const cleanSalt = String(accountSalt === undefined || accountSalt === null ? '' : accountSalt).trim();
  if (!cleanSalt) {
    throw Object.assign(
      new Error('Account salt is required to encrypt the Graph-Bolt reverse-map vault.'),
      { code: ExocortexEngine.ERROR_CODES.ERR_TOKENIZER_SALT_REQUIRED }
    );
  }
  const kdfSalt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(cleanSalt, kdfSalt, 32);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plain = JSON.stringify(reverseMap && typeof reverseMap === 'object' ? reverseMap : {});
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    version: 1,
    alg: 'aes-256-gcm',
    kdf: 'scrypt',
    kdf_salt_hex: kdfSalt.toString('hex'),
    iv_hex: iv.toString('hex'),
    tag_hex: tag.toString('hex'),
    ciphertext_b64: encrypted.toString('base64'),
    entry_count: Object.keys(reverseMap && typeof reverseMap === 'object' ? reverseMap : {}).length,
    salt_fingerprint: deriveSaltFingerprint(cleanSalt)
  };
}

function decryptVaultReverseMap(vaultEnvelope, accountSalt) {
  const cleanSalt = String(accountSalt === undefined || accountSalt === null ? '' : accountSalt).trim();
  if (!cleanSalt) {
    return makeErr(
      ExocortexEngine.ERROR_CODES.ERR_TOKENIZER_SALT_REQUIRED,
      'Account salt is required to decrypt the Graph-Bolt vault.'
    );
  }
  if (!vaultEnvelope || typeof vaultEnvelope !== 'object' || !vaultEnvelope.ciphertext_b64 || !vaultEnvelope.kdf_salt_hex || !vaultEnvelope.iv_hex || !vaultEnvelope.tag_hex) {
    return makeErr(
      ExocortexEngine.ERROR_CODES.ERR_STORAGE_VAULT_DECRYPT_FAIL,
      'Failed to unlock Graph-Bolt vault (invalid vault envelope).'
    );
  }
  try {
    const kdfSalt = Buffer.from(String(vaultEnvelope.kdf_salt_hex), 'hex');
    const iv = Buffer.from(String(vaultEnvelope.iv_hex), 'hex');
    const tag = Buffer.from(String(vaultEnvelope.tag_hex), 'hex');
    const ciphertext = Buffer.from(String(vaultEnvelope.ciphertext_b64), 'base64');
    const key = crypto.scryptSync(cleanSalt, kdfSalt, 32);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(plain);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return makeErr(
        ExocortexEngine.ERROR_CODES.ERR_STORAGE_VAULT_DECRYPT_FAIL,
        'Failed to unlock Graph-Bolt vault (corrupted reverse map).'
      );
    }
    return { ok: true, reverse_map: parsed };
  } catch (_) {
    return makeErr(
      ExocortexEngine.ERROR_CODES.ERR_STORAGE_VAULT_DECRYPT_FAIL,
      'Failed to unlock Graph-Bolt vault (invalid account salt or corrupted vault).'
    );
  }
}

function tokenizeRoomFields(room, tokStr) {
  room.title = tokStr(room.title);
  room.subject = tokStr(room.subject);
  room.body = tokStr(room.body);
  room.reason = tokStr(room.reason);
  room.surprisal_note = tokStr(room.surprisal_note);
  room.node_goal = tokStr(room.node_goal);
  room.intention = tokStr(room.intention);
  room.belief = tokStr(room.belief);
  room.founding_contradiction = tokStr(room.founding_contradiction);
  if (room.origin_user_verbatim) room.origin_user_verbatim = tokStr(room.origin_user_verbatim);
  if (room.origin_ai_response) room.origin_ai_response = tokStr(room.origin_ai_response);
  if (Array.isArray(room.premises)) {
    room.premises = room.premises.map(p => tokStr(p));
  }
  if (Array.isArray(room.rules)) {
    room.rules = room.rules.map((r) => {
      if (!r || typeof r !== 'object') return r;
      return Object.assign({}, r, {
        directive: tokStr(r.directive),
        reason: tokStr(r.reason)
      });
    });
  }
  if (Array.isArray(room.abductive_hypotheses)) {
    room.abductive_hypotheses = room.abductive_hypotheses.map((h) => {
      if (!h || typeof h !== 'object') return h;
      return Object.assign({}, h, {
        hypothesis: h.hypothesis ? tokStr(h.hypothesis) : h.hypothesis,
        reason: h.reason ? tokStr(h.reason) : h.reason
      });
    });
  }
  if (Array.isArray(room.audit_history)) {
    room.audit_history = room.audit_history.map((a) => {
      if (!a || typeof a !== 'object') return a;
      return Object.assign({}, a, {
        summary: a.summary ? tokStr(a.summary) : a.summary
      });
    });
  }
  if (room.logic_contract && typeof room.logic_contract === 'object') {
    room.logic_contract = Object.assign({}, room.logic_contract, {
      if_inputs: Array.isArray(room.logic_contract.if_inputs) ? room.logic_contract.if_inputs.map(tokStr) : [],
      do_action: tokStr(room.logic_contract.do_action),
      then_outputs: Array.isArray(room.logic_contract.then_outputs) ? room.logic_contract.then_outputs.map(tokStr) : [],
      limitations: Array.isArray(room.logic_contract.limitations) ? room.logic_contract.limitations.map(tokStr) : []
    });
  }
  if (room.ste_spec) room.ste_spec = tokStr(room.ste_spec);
  if (room.lean_verification && typeof room.lean_verification === 'object') {
    const lv = Object.assign({}, room.lean_verification);
    if (lv.lean_code) lv.lean_code = tokStr(lv.lean_code);
    if (lv.ste_back_translation && typeof lv.ste_back_translation === 'object') {
      const bt = Object.assign({}, lv.ste_back_translation);
      if (bt.ste_sentence) bt.ste_sentence = tokStr(bt.ste_sentence);
      if (bt.ste_do) bt.ste_do = tokStr(bt.ste_do);
      if (Array.isArray(bt.ste_if)) bt.ste_if = bt.ste_if.map(tokStr);
      if (Array.isArray(bt.ste_then)) bt.ste_then = bt.ste_then.map(tokStr);
      lv.ste_back_translation = bt;
    }
    room.lean_verification = lv;
  }
  if (room.last_lean_attempt && typeof room.last_lean_attempt === 'object') {
    const la = Object.assign({}, room.last_lean_attempt);
    if (la.lean_code_preview) la.lean_code_preview = tokStr(la.lean_code_preview);
    if (la.error) la.error = tokStr(la.error);
    room.last_lean_attempt = la;
  }
  if (room.output_artifact && typeof room.output_artifact === 'object' && room.output_artifact.code) {
    room.output_artifact = Object.assign({}, room.output_artifact, {
      code: tokStr(room.output_artifact.code)
    });
  }
  if (room.formal_certificate && typeof room.formal_certificate === 'object') {
    const certWalk = (obj) => {
      if (typeof obj === 'string') return tokStr(obj);
      if (Array.isArray(obj)) return obj.map(certWalk);
      if (obj && typeof obj === 'object') {
        const out = {};
        for (const [k, v] of Object.entries(obj)) {
          if (k === 'room_id' || k === 'spec_hash' || k === 'certified_at' || k === 'status' || k === 'impl_status' || k === 'code') out[k] = v;
          else out[k] = certWalk(v);
        }
        return out;
      }
      return obj;
    };
    room.formal_certificate = certWalk(room.formal_certificate);
  }
  room.yaml_spec = ExocortexEngine.renderRoomYamlSpec(room);
}

function tokenizeStateForStorage(rawState, opts = {}) {
  const cleanSalt = String((opts && opts.accountSalt) !== undefined && opts.accountSalt !== null ? opts.accountSalt : '').trim();
  if (!cleanSalt) {
    return makeErr(
      ExocortexEngine.ERROR_CODES.ERR_TOKENIZER_SALT_REQUIRED,
      'Local account salt is required to tokenize state at rest.'
    );
  }
  const cloned = JSON.parse(JSON.stringify(ExocortexEngine.ensureConsoleState(rawState)));
  const reverseMap = {};
  const forwardMap = {};
  const customTerms = Array.isArray(opts && opts.customTerms) ? opts.customTerms : [];
  let totalDetections = 0;

  const tokStr = (val) => {
    if (val === undefined || val === null || val === '') return val === undefined ? '' : String(val);
    const r = ExocortexEngine.tokenizeTextGraphBolt(String(val), {
      salt: cleanSalt,
      custom_terms: customTerms,
      reverse_map: reverseMap,
      forward_map: forwardMap
    });
    if (!r.ok) throw Object.assign(new Error(r.error), { code: r.code });
    totalDetections += r.detections_count;
    return r.tokenized_text;
  };

  let tokenizedRoomsCount = 0;
  let tokenizedMessagesCount = 0;

  const runPass = (countItems) => {
    if (cloned.rooms && typeof cloned.rooms === 'object') {
      for (const room of Object.values(cloned.rooms)) {
        if (!room || typeof room !== 'object') continue;
        const vis = String(room.visibility || 'PRIVATE_TOKENIZED').toUpperCase();
        if (vis === 'PUBLIC_SHARED' && !(opts && opts.forceTokenizePublic)) continue;
        tokenizeRoomFields(room, tokStr);
        if (countItems) tokenizedRoomsCount++;
      }
    }
    if (Array.isArray(cloned.messages)) {
      cloned.messages = cloned.messages.map((m) => {
        if (!m || typeof m !== 'object') return m;
        if (countItems) tokenizedMessagesCount++;
        return Object.assign({}, m, { text: tokStr(m.text) });
      });
    }
    if (Array.isArray(cloned.edges)) {
      cloned.edges = cloned.edges.map((e) => {
        if (!e || typeof e !== 'object') return e;
        return e.reason ? Object.assign({}, e, { reason: tokStr(e.reason) }) : e;
      });
    }
    if (Array.isArray(cloned.trace_log)) {
      cloned.trace_log = cloned.trace_log.map((t) => {
        if (!t || typeof t !== 'object') return t;
        return t.summary ? Object.assign({}, t, { summary: tokStr(t.summary) }) : t;
      });
    }
    if (Array.isArray(cloned.proposals)) {
      cloned.proposals = cloned.proposals.map((p) => {
        if (!p || typeof p !== 'object') return p;
        const next = Object.assign({}, p);
        if (next.title) next.title = tokStr(next.title);
        if (next.detail) next.detail = tokStr(next.detail);
        if (next.summary) next.summary = tokStr(next.summary);
        if (next.reason) next.reason = tokStr(next.reason);
        if (next.payload && typeof next.payload === 'object') {
          const pl = Object.assign({}, next.payload);
          for (const f of ['title', 'subject', 'body', 'reason', 'directive', 'summary']) {
            if (typeof pl[f] === 'string') pl[f] = tokStr(pl[f]);
          }
          next.payload = pl;
        }
        return next;
      });
    }
  };

  try {
    // Two passes ensure terms discovered in later rooms/messages are consistently tokenized everywhere
    runPass(true);
    if (Object.keys(forwardMap).length > 0) {
      runPass(false);
    }
  } catch (err) {
    return makeErr(
      (err && err.code) || ExocortexEngine.ERROR_CODES.ERR_TOKENIZER_SALT_REQUIRED,
      err && err.message ? err.message : 'State tokenization failed.'
    );
  }

  // Post-tokenization leak self-check across private serialized plaintext (excluding encrypted vault)
  const checkSlice = {
    rooms: Object.values(cloned.rooms || {}).filter(r => r && (String(r.visibility || 'PRIVATE_TOKENIZED').toUpperCase() !== 'PUBLIC_SHARED' || (opts && opts.forceTokenizePublic))),
    messages: cloned.messages || [],
    edges: cloned.edges || [],
    trace_log: cloned.trace_log || [],
    proposals: cloned.proposals || []
  };
  const serializedPrivate = JSON.stringify(checkSlice);
  if (serializedPrivate.includes(cleanSalt)) {
    return makeErr(
      ExocortexEngine.ERROR_CODES.ERR_TOKENIZER_LEAK_DETECTED,
      'Raw account salt detected in serialized storage payload; aborted.'
    );
  }
  const checkTerms = Object.keys(forwardMap).filter(k => k && k.length >= 3);
  for (const rawTerm of checkTerms) {
    const escaped = escapeRegexLiteral(rawTerm);
    const startB = /^[A-Za-z0-9_]/.test(rawTerm) ? '\\b' : '';
    const endB = /[A-Za-z0-9_]$/.test(rawTerm) ? '\\b' : '';
    if (new RegExp(`${startB}${escaped}${endB}`, 'i').test(serializedPrivate)) {
      return makeErr(
        ExocortexEngine.ERROR_CODES.ERR_TOKENIZER_LEAK_DETECTED,
        'Residual sensitive term detected in serialized storage payload; aborted.',
        { leaked_category: 'mapped_term' }
      );
    }
  }
  if (/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/.test(serializedPrivate) || /\b\d{3}-\d{2}-\d{4}\b/.test(serializedPrivate)) {
    return makeErr(
      ExocortexEngine.ERROR_CODES.ERR_TOKENIZER_LEAK_DETECTED,
      'Residual email or SSN pattern detected in serialized storage payload; aborted.',
      { leaked_category: 'pii_pattern' }
    );
  }

  const vault = encryptVaultReverseMap(reverseMap, cleanSalt);
  cloned._graph_bolt_storage = {
    tokenized_at_rest: true,
    tokenized_rooms_count: tokenizedRoomsCount,
    tokenized_messages_count: tokenizedMessagesCount,
    vault,
    updated_at: new Date().toISOString()
  };

  return {
    ok: true,
    stored_state: cloned,
    stats: {
      tokenized_rooms_count: tokenizedRoomsCount,
      tokenized_messages_count: tokenizedMessagesCount,
      detections_count: totalDetections,
      vault_entries: Object.keys(reverseMap).length,
      salt_fingerprint: vault.salt_fingerprint
    }
  };
}

function detokenizeStateFromStorage(storedState, opts = {}) {
  if (!storedState || typeof storedState !== 'object') {
    return {
      ok: true,
      locked: false,
      was_tokenized: false,
      unlocked_entries: 0,
      state: ExocortexEngine.createInitialConsoleState()
    };
  }
  const meta = storedState._graph_bolt_storage;
  if (!meta || meta.tokenized_at_rest !== true) {
    return {
      ok: true,
      locked: false,
      was_tokenized: false,
      unlocked_entries: 0,
      state: ExocortexEngine.ensureConsoleState(storedState)
    };
  }
  const cleanSalt = String((opts && opts.accountSalt) !== undefined && opts.accountSalt !== null ? opts.accountSalt : '').trim();
  if (!cleanSalt) {
    return {
      ok: true,
      locked: true,
      was_tokenized: true,
      unlocked_entries: 0,
      salt_fingerprint: meta.vault && meta.vault.salt_fingerprint ? meta.vault.salt_fingerprint : null,
      state: ExocortexEngine.ensureConsoleState(storedState)
    };
  }

  const dec = decryptVaultReverseMap(meta.vault, cleanSalt);
  if (!dec.ok) return dec;
  const reverseMap = dec.reverse_map;

  const restored = JSON.parse(JSON.stringify(storedState));
  delete restored._graph_bolt_storage;

  if (restored.rooms && typeof restored.rooms === 'object') {
    for (const [rid, room] of Object.entries(restored.rooms)) {
      if (!room || typeof room !== 'object') continue;
      const unlockedRoom = ExocortexEngine.detokenizeNetworkResult(room, reverseMap);
      unlockedRoom.yaml_spec = ExocortexEngine.renderRoomYamlSpec(unlockedRoom);
      restored.rooms[rid] = unlockedRoom;
    }
  }
  if (Array.isArray(restored.messages)) {
    restored.messages = ExocortexEngine.detokenizeNetworkResult(restored.messages, reverseMap);
  }
  if (Array.isArray(restored.edges)) {
    restored.edges = ExocortexEngine.detokenizeNetworkResult(restored.edges, reverseMap);
  }
  if (Array.isArray(restored.trace_log)) {
    restored.trace_log = ExocortexEngine.detokenizeNetworkResult(restored.trace_log, reverseMap);
  }
  if (Array.isArray(restored.proposals)) {
    restored.proposals = ExocortexEngine.detokenizeNetworkResult(restored.proposals, reverseMap);
  }

  return {
    ok: true,
    locked: false,
    was_tokenized: true,
    unlocked_entries: Object.keys(reverseMap).length,
    salt_fingerprint: meta.vault && meta.vault.salt_fingerprint ? meta.vault.salt_fingerprint : null,
    state: ExocortexEngine.ensureConsoleState(restored)
  };
}

function normalizeStorageConfig(raw = {}) {
  const src = (raw && typeof raw === 'object') ? raw : {};
  const backend = String(src.backend || 'local_json').trim().toLowerCase();
  const safeBackend = VALID_STORAGE_BACKENDS.includes(backend) ? backend : 'local_json';
  return {
    backend: safeBackend,
    sqlite_path: String(src.sqlite_path || src.sqlitePath || '').trim(),
    firebase_db_url: String(src.firebase_db_url || src.firebaseDbUrl || '').trim().replace(/\/+$/, ''),
    firebase_path: String(src.firebase_path || src.firebasePath || DEFAULT_FIREBASE_STATE_PATH).trim(),
    sql_http_url: String(src.sql_http_url || src.sqlHttpUrl || '').trim().replace(/\/+$/, ''),
    tokenize_at_rest: src.tokenize_at_rest !== undefined ? Boolean(src.tokenize_at_rest) : (src.tokenizeAtRest !== undefined ? Boolean(src.tokenizeAtRest) : true)
  };
}

function withSqliteDb(sqlitePath, fn) {
  const { DatabaseSync } = require('node:sqlite');
  const resolved = path.resolve(sqlitePath);
  const dir = path.dirname(resolved);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(resolved);
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS state_snapshots (
        id TEXT PRIMARY KEY,
        payload_json TEXT NOT NULL,
        tokenized INTEGER NOT NULL,
        salt_fingerprint TEXT,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS rooms_index (
        room_id TEXT PRIMARY KEY,
        project_id TEXT,
        visibility TEXT,
        state TEXT,
        title TEXT,
        updated_at TEXT
      );
    `);
    return fn(db);
  } finally {
    try { db.close(); } catch (_) {}
  }
}

function createStorageAdapter(config = {}) {
  const backend = String(config.backend || 'local_json').trim().toLowerCase();
  if (!VALID_STORAGE_BACKENDS.includes(backend)) {
    throw Object.assign(
      new Error(`Unsupported storage backend "${backend}". Expected one of: ${VALID_STORAGE_BACKENDS.join(', ')}`),
      { code: ExocortexEngine.ERROR_CODES.ERR_STORAGE_INVALID_BACKEND }
    );
  }

  const defaultTokenize = config.tokenizeAtRest !== undefined
    ? Boolean(config.tokenizeAtRest)
    : (config.tokenize_at_rest !== undefined ? Boolean(config.tokenize_at_rest) : true);

  function resolveFirebaseEndpoint() {
    const dbUrl = String(config.firebaseDbUrl || config.firebase_db_url || '').trim().replace(/\/+$/, '');
    const fbPath = String(config.firebasePath || config.firebase_path || DEFAULT_FIREBASE_STATE_PATH).trim();
    const normPath = fbPath.startsWith('/') ? fbPath : '/' + fbPath;
    const authToken = String(config.firebaseIdToken || config.firebase_id_token || '').trim();
    if (!dbUrl) return '';
    return `${dbUrl}${normPath}${authToken ? `?auth=${encodeURIComponent(authToken)}` : ''}`;
  }

  async function saveState(rawState, overrideOpts = {}) {
    const shouldTokenize = overrideOpts.tokenizeAtRest !== undefined ? Boolean(overrideOpts.tokenizeAtRest) : defaultTokenize;
    const salt = overrideOpts.accountSalt !== undefined ? overrideOpts.accountSalt : config.accountSalt;
    const customTerms = overrideOpts.customTerms || config.customTerms || [];

    let payloadToStore = ExocortexEngine.ensureConsoleState(rawState);
    let tokStats = null;
    if (shouldTokenize) {
      const tok = tokenizeStateForStorage(payloadToStore, {
        accountSalt: salt,
        customTerms,
        forceTokenizePublic: Boolean(overrideOpts.forceTokenizePublic)
      });
      if (!tok.ok) return tok;
      payloadToStore = tok.stored_state;
      tokStats = tok.stats;
    }

    const updatedAt = new Date().toISOString();

    if (backend === 'local_json') {
      const filePath = path.resolve(overrideOpts.filePath || config.filePath || path.join(process.cwd(), 'exocortex_state.json'));
      pennyIo.writeJsonAtomic(filePath, payloadToStore, { trailingNewline: true });
      return {
        ok: true,
        backend,
        location: filePath,
        tokenized_at_rest: shouldTokenize,
        stats: tokStats,
        updated_at: updatedAt
      };
    }

    if (backend === 'sqlite') {
      const sqlitePath = path.resolve(overrideOpts.sqlitePath || config.sqlitePath || config.sqlite_path || path.join(process.cwd(), 'exocortex_state.sqlite'));
      const payloadJson = JSON.stringify(payloadToStore);
      const saltFp = tokStats ? tokStats.salt_fingerprint : null;
      withSqliteDb(sqlitePath, (db) => {
        db.exec('BEGIN');
        try {
          db.prepare(`
            INSERT INTO state_snapshots (id, payload_json, tokenized, salt_fingerprint, updated_at)
            VALUES ('latest', ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              payload_json = excluded.payload_json,
              tokenized = excluded.tokenized,
              salt_fingerprint = excluded.salt_fingerprint,
              updated_at = excluded.updated_at
          `).run(payloadJson, shouldTokenize ? 1 : 0, saltFp, updatedAt);

          db.exec('DELETE FROM rooms_index');
          const ins = db.prepare(`
            INSERT INTO rooms_index (room_id, project_id, visibility, state, title, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
          `);
          for (const room of Object.values(payloadToStore.rooms || {})) {
            if (!room || typeof room !== 'object') continue;
            ins.run(
              String(room.id || ''),
              String(room.project_id || ''),
              String(room.visibility || 'PRIVATE_TOKENIZED'),
              String(room.state || 'DORMANT'),
              String(room.title || ''),
              String(room.updated_at || updatedAt)
            );
          }
          db.exec('COMMIT');
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }
      });
      return {
        ok: true,
        backend,
        location: sqlitePath,
        tokenized_at_rest: shouldTokenize,
        stats: tokStats,
        updated_at: updatedAt
      };
    }

    if (backend === 'firebase_rtdb') {
      const url = resolveFirebaseEndpoint();
      if (!url) {
        return makeErr(ExocortexEngine.ERROR_CODES.ERR_RTDB_SYNC_PUSH, 'firebase_db_url is required for firebase_rtdb backend.');
      }
      const resp = await pennyIo.httpRequestRaw(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payloadToStore),
        timeoutMs: 15000
      });
      if (!resp.ok) {
        return makeErr(ExocortexEngine.ERROR_CODES.ERR_RTDB_SYNC_PUSH, `Firebase RTDB save failed (HTTP ${resp.status}).`);
      }
      return {
        ok: true,
        backend,
        location: url.split('?')[0],
        tokenized_at_rest: shouldTokenize,
        stats: tokStats,
        updated_at: updatedAt
      };
    }

    if (backend === 'sql_http') {
      const url = String(config.sqlHttpUrl || config.sql_http_url || '').trim();
      if (!url) {
        return makeErr(ExocortexEngine.ERROR_CODES.ERR_SERVER_HTTP, 'sql_http_url is required for sql_http backend.');
      }
      const headers = { 'Content-Type': 'application/json' };
      const auth = String(config.sqlHttpAuthHeader || config.sql_http_auth_header || '').trim();
      if (auth) headers.Authorization = auth;
      const resp = await pennyIo.httpRequestRaw(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'save', payload: payloadToStore, tokenized_at_rest: shouldTokenize, updated_at: updatedAt }),
        timeoutMs: 15000
      });
      if (!resp.ok) {
        return makeErr(ExocortexEngine.ERROR_CODES.ERR_SERVER_HTTP, `SQL HTTP save failed (HTTP ${resp.status}).`);
      }
      return {
        ok: true,
        backend,
        location: url,
        tokenized_at_rest: shouldTokenize,
        stats: tokStats,
        updated_at: updatedAt
      };
    }

    return makeErr(ExocortexEngine.ERROR_CODES.ERR_STORAGE_INVALID_BACKEND, `Unsupported backend "${backend}".`);
  }

  async function loadState(overrideOpts = {}) {
    const salt = overrideOpts.accountSalt !== undefined ? overrideOpts.accountSalt : config.accountSalt;
    let rawLoaded = null;

    if (backend === 'local_json') {
      const filePath = path.resolve(overrideOpts.filePath || config.filePath || path.join(process.cwd(), 'exocortex_state.json'));
      if (!fs.existsSync(filePath)) {
        return { ok: true, backend, exists: false, locked: false, was_tokenized: false, state: ExocortexEngine.createInitialConsoleState() };
      }
      rawLoaded = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } else if (backend === 'sqlite') {
      const sqlitePath = path.resolve(overrideOpts.sqlitePath || config.sqlitePath || config.sqlite_path || path.join(process.cwd(), 'exocortex_state.sqlite'));
      if (!fs.existsSync(sqlitePath)) {
        return { ok: true, backend, exists: false, locked: false, was_tokenized: false, state: ExocortexEngine.createInitialConsoleState() };
      }
      const row = withSqliteDb(sqlitePath, (db) => {
        return db.prepare(`SELECT payload_json FROM state_snapshots WHERE id = 'latest'`).get();
      });
      if (!row || !row.payload_json) {
        return { ok: true, backend, exists: false, locked: false, was_tokenized: false, state: ExocortexEngine.createInitialConsoleState() };
      }
      rawLoaded = JSON.parse(row.payload_json);
    } else if (backend === 'firebase_rtdb') {
      const url = resolveFirebaseEndpoint();
      if (!url) {
        return makeErr(ExocortexEngine.ERROR_CODES.ERR_RTDB_SYNC_PULL, 'firebase_db_url is required for firebase_rtdb backend.');
      }
      const resp = await pennyIo.httpRequestRaw(url, { method: 'GET', timeoutMs: 15000 });
      if (!resp.ok) {
        return makeErr(ExocortexEngine.ERROR_CODES.ERR_RTDB_SYNC_PULL, `Firebase RTDB load failed (HTTP ${resp.status}).`);
      }
      rawLoaded = resp.json;
    } else if (backend === 'sql_http') {
      const url = String(config.sqlHttpUrl || config.sql_http_url || '').trim();
      if (!url) {
        return makeErr(ExocortexEngine.ERROR_CODES.ERR_SERVER_HTTP, 'sql_http_url is required for sql_http backend.');
      }
      const headers = {};
      const auth = String(config.sqlHttpAuthHeader || config.sql_http_auth_header || '').trim();
      if (auth) headers.Authorization = auth;
      const resp = await pennyIo.httpRequestRaw(url, { method: 'GET', headers, timeoutMs: 15000 });
      if (!resp.ok) {
        return makeErr(ExocortexEngine.ERROR_CODES.ERR_SERVER_HTTP, `SQL HTTP load failed (HTTP ${resp.status}).`);
      }
      rawLoaded = (resp.json && resp.json.payload && typeof resp.json.payload === 'object') ? resp.json.payload : resp.json;
    }

    const dec = detokenizeStateFromStorage(rawLoaded, { accountSalt: salt });
    if (!dec.ok) return dec;
    return Object.assign({ backend, exists: true }, dec);
  }

  function getStatus() {
    return {
      backend,
      tokenize_at_rest: defaultTokenize,
      salt_fingerprint: deriveSaltFingerprint(config.accountSalt),
      valid_backends: VALID_STORAGE_BACKENDS
    };
  }

  return { saveState, loadState, getStatus };
}

module.exports = {
  VALID_STORAGE_BACKENDS,
  deriveSaltFingerprint,
  encryptVaultReverseMap,
  decryptVaultReverseMap,
  tokenizeStateForStorage,
  detokenizeStateFromStorage,
  normalizeStorageConfig,
  createStorageAdapter
};
