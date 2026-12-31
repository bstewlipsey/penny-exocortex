'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const ExocortexEngine = require('./exocortex_engine.js');
const pennyIo = require('./penny_io.js');
const pennyGates = require('./penny_gates.js');

const STARTER_FAUCET_CREDITS = 100;
const MIN_BOUNTY_CREDITS = 2;
const DEFAULT_BOUNTY_CREDITS = 10;
const MINER_SPLIT_RATIO = 0.8;
const HONEYPOT_SLASH_TRUST = 25;
const MIN_VALIDATOR_TRUST = 50;

const VALID_PUBLIC_EDGE_TYPES = new Set(['SUPPORTS', 'CONTRADICTS', 'SUPERSEDES']);
const PEER_ID_PATTERN = /^[A-Za-z0-9_-]{2,64}$/;

const HONEYPOT_FIXTURES = Object.freeze({
  broken_sorry: {
    ste_spec: [
      'INPUT flag : Bool',
      'OUTPUT allowed : Bool',
      'RULE r1: WHEN flag = true THEN allowed = true',
      'DEFAULT allowed = false'
    ].join('\n'),
    lean_code: [
      'theorem hp_broken_sorry (flag : Bool) : flag = true -> flag = true := by',
      '  sorry'
    ].join('\n'),
    expected_valid: false
  },
  broken_type_mismatch: {
    ste_spec: '',
    lean_code: [
      'theorem hp_broken_type : Nat := by',
      '  exact true'
    ].join('\n'),
    expected_valid: false
  },
  valid_theorem: {
    ste_spec: '',
    lean_code: [
      'theorem hp_valid_comm (a b : Nat) : a + b = b + a := by',
      '  exact Nat.add_comm a b'
    ].join('\n'),
    expected_valid: true
  }
});

function sha256(str) {
  return crypto.createHash('sha256').update(String(str === undefined || str === null ? '' : str)).digest('hex');
}

function nowIso() {
  return new Date().toISOString();
}

function makeErr(code, error, extra = {}) {
  return Object.assign({ ok: false, code, error: String(error || code) }, extra);
}

function makeShortId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
}

function clampInt(val, min, max, fallback) {
  const n = Math.round(Number(val));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function loadOrCreateLocalGraphBoltSalt(saltPath) {
  const target = path.resolve(saltPath);
  if (fs.existsSync(target)) {
    const existing = fs.readFileSync(target, 'utf8').trim();
    if (existing.length >= 16) return existing;
  }
  const fresh = crypto.randomBytes(32).toString('hex');
  const dir = path.dirname(target);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmp = `${target}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, fresh + '\n', { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, target);
  return fresh;
}

async function detectEntitiesWithOptionalPresidio(text, presidioUrl = process.env.PENNY_PRESIDIO_URL) {
  const cleanUrl = String(presidioUrl || '').trim().replace(/\/+$/, '');
  if (!cleanUrl) {
    return { ok: true, used: false, fallback: false, entities: [] };
  }
  try {
    const resp = await pennyIo.httpRequestRaw(`${cleanUrl}/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: String(text || ''), language: 'en' }),
      timeoutMs: 3000
    });
    if (!resp.ok) {
      return {
        ok: false,
        used: false,
        fallback: true,
        entities: [],
        warning: `Presidio HTTP ${resp.status}; fell back to pure-JS Graph-Bolt detectors.`
      };
    }
    const rawItems = Array.isArray(resp.json) ? resp.json : (resp.json && Array.isArray(resp.json.entities) ? resp.json.entities : []);
    const src = String(text || '');
    const entities = rawItems
      .filter(it => it && typeof it === 'object')
      .map(it => {
        if (Number.isInteger(it.start) && Number.isInteger(it.end) && it.end > it.start && it.end <= src.length) {
          return {
            start: it.start,
            end: it.end,
            text: src.slice(it.start, it.end),
            type: String(it.entity_type || it.type || 'ENTITY').toUpperCase(),
            score: Number.isFinite(Number(it.score)) ? Number(it.score) : 1
          };
        }
        if (it.text) {
          return {
            text: String(it.text),
            type: String(it.entity_type || it.type || 'ENTITY').toUpperCase(),
            score: Number.isFinite(Number(it.score)) ? Number(it.score) : 1
          };
        }
        return null;
      })
      .filter(Boolean);
    return { ok: true, used: true, fallback: false, entities };
  } catch (err) {
    return {
      ok: false,
      used: false,
      fallback: true,
      entities: [],
      warning: `Presidio unreachable (${err.message}); fell back to pure-JS Graph-Bolt detectors.`
    };
  }
}

function createInitialTestnetState() {
  return {
    version: '1.0',
    network_id: 'penny-testnet-local-v1',
    total_faucet_minted: 0,
    peers: {},
    jobs: {},
    settled_job_hashes: {},
    honeypots: {},
    shared_graph: {},
    shared_edges: [],
    ledger: [],
    updated_at: nowIso()
  };
}

function normalizeTestnetState(raw) {
  const base = createInitialTestnetState();
  if (!raw || typeof raw !== 'object') return base;
  return {
    version: '1.0',
    network_id: String(raw.network_id || base.network_id),
    total_faucet_minted: Number.isFinite(Number(raw.total_faucet_minted)) ? Number(raw.total_faucet_minted) : 0,
    peers: (raw.peers && typeof raw.peers === 'object' && !Array.isArray(raw.peers)) ? raw.peers : {},
    jobs: (raw.jobs && typeof raw.jobs === 'object' && !Array.isArray(raw.jobs)) ? raw.jobs : {},
    settled_job_hashes: (raw.settled_job_hashes && typeof raw.settled_job_hashes === 'object' && !Array.isArray(raw.settled_job_hashes)) ? raw.settled_job_hashes : {},
    honeypots: (raw.honeypots && typeof raw.honeypots === 'object' && !Array.isArray(raw.honeypots)) ? raw.honeypots : {},
    shared_graph: (raw.shared_graph && typeof raw.shared_graph === 'object' && !Array.isArray(raw.shared_graph)) ? raw.shared_graph : {},
    shared_edges: Array.isArray(raw.shared_edges) ? raw.shared_edges : [],
    ledger: Array.isArray(raw.ledger) ? raw.ledger : [],
    updated_at: String(raw.updated_at || nowIso())
  };
}

function readTestnetState(filePath) {
  const target = path.resolve(filePath);
  if (!fs.existsSync(target)) return createInitialTestnetState();
  const raw = fs.readFileSync(target, 'utf8');
  if (!raw.trim()) return createInitialTestnetState();
  return normalizeTestnetState(JSON.parse(raw));
}

function writeTestnetState(filePath, state) {
  const clean = normalizeTestnetState(state);
  clean.updated_at = nowIso();
  pennyIo.writeJsonAtomic(path.resolve(filePath), clean, { trailingNewline: true });
  return clean;
}

function computeLedgerEntryHash(entry) {
  return sha256(JSON.stringify({
    seq: entry.seq,
    ts: entry.ts,
    kind: entry.kind,
    from_peer: entry.from_peer,
    to_peer: entry.to_peer,
    amount: entry.amount,
    job_id: entry.job_id,
    proof_hash: entry.proof_hash,
    note: entry.note,
    prev_hash: entry.prev_hash
  }));
}

function appendLedgerEntry(state, entry) {
  const ledger = Array.isArray(state.ledger) ? state.ledger : (state.ledger = []);
  const prevHash = ledger.length > 0 ? String(ledger[ledger.length - 1].entry_hash || 'GENESIS') : 'GENESIS';
  const rec = {
    seq: ledger.length + 1,
    ts: nowIso(),
    kind: String(entry.kind || 'transfer'),
    from_peer: entry.from_peer ? String(entry.from_peer) : null,
    to_peer: entry.to_peer ? String(entry.to_peer) : null,
    amount: Number(entry.amount || 0),
    job_id: entry.job_id ? String(entry.job_id) : null,
    proof_hash: entry.proof_hash ? String(entry.proof_hash) : null,
    note: String(entry.note || '').slice(0, 220),
    prev_hash: prevHash
  };
  rec.entry_hash = computeLedgerEntryHash(rec);
  ledger.push(rec);
  return rec;
}

function auditLedgerConservation(state) {
  const st = normalizeTestnetState(state);
  let totalInAccounts = 0;
  for (const peer of Object.values(st.peers)) {
    if (!peer || typeof peer !== 'object') continue;
    totalInAccounts += Number(peer.credits || 0) + Number(peer.escrow_locked || 0);
  }
  const conservationOk = totalInAccounts === Number(st.total_faucet_minted || 0);

  let hashChainOk = true;
  let expectedPrev = 'GENESIS';
  for (let i = 0; i < st.ledger.length; i++) {
    const item = st.ledger[i];
    if (!item || item.seq !== i + 1 || item.prev_hash !== expectedPrev) {
      hashChainOk = false;
      break;
    }
    const recomputed = computeLedgerEntryHash(item);
    if (recomputed !== item.entry_hash) {
      hashChainOk = false;
      break;
    }
    expectedPrev = item.entry_hash;
  }

  return {
    ok: conservationOk && hashChainOk,
    conservation_ok: conservationOk,
    hash_chain_ok: hashChainOk,
    total_in_accounts: totalInAccounts,
    total_faucet_minted: Number(st.total_faucet_minted || 0),
    ledger_entries: st.ledger.length
  };
}

function registerPeer(state, opts = {}) {
  const peerId = String(opts.peer_id || '').trim();
  if (!PEER_ID_PATTERN.test(peerId)) {
    return makeErr(
      ExocortexEngine.ERROR_CODES.ERR_INVALID_ACTION,
      `Invalid peer_id "${peerId}". Use 2-64 alphanumeric, underscore, or hyphen characters.`
    );
  }
  const ts = nowIso();
  const budgetIn = (opts.compute_budget && typeof opts.compute_budget === 'object') ? opts.compute_budget : {};
  const computeBudget = {
    cpu_share_pct: clampInt(budgetIn.cpu_share_pct !== undefined ? budgetIn.cpu_share_pct : opts.compute_share_pct, 0, 100, opts.allocates_compute ? 40 : 0),
    max_jobs_per_min: clampInt(budgetIn.max_jobs_per_min, 1, 120, opts.allocates_compute ? 12 : 1)
  };
  const existing = state.peers[peerId];
  if (existing) {
    if (opts.display_name) existing.display_name = String(opts.display_name).trim().slice(0, 80);
    if (opts.ai_provider) existing.ai_provider = String(opts.ai_provider).trim().slice(0, 64);
    if (opts.role) existing.role = String(opts.role).trim().slice(0, 40);
    if (opts.allocates_compute !== undefined) existing.allocates_compute = Boolean(opts.allocates_compute);
    if (opts.compute_budget !== undefined || opts.compute_share_pct !== undefined) existing.compute_budget = computeBudget;
    existing.last_seen_at = ts;
    state.updated_at = ts;
    return { ok: true, created: false, peer: existing };
  }

  const peer = {
    peer_id: peerId,
    display_name: String(opts.display_name || peerId).trim().slice(0, 80),
    ai_provider: String(opts.ai_provider || 'byo-mcp').trim().slice(0, 64),
    role: String(opts.role || 'client_byo_ai').trim().slice(0, 40),
    allocates_compute: Boolean(opts.allocates_compute),
    compute_budget: computeBudget,
    credits: STARTER_FAUCET_CREDITS,
    escrow_locked: 0,
    faucet_claimed: true,
    reputation: {
      verified_proofs: 0,
      validations_passed: 0,
      honeypots_passed: 0,
      honeypots_failed: 0,
      rejected_submissions: 0,
      trust_score: 100
    },
    created_at: ts,
    last_seen_at: ts
  };
  state.peers[peerId] = peer;
  state.total_faucet_minted += STARTER_FAUCET_CREDITS;
  appendLedgerEntry(state, {
    kind: 'faucet_grant',
    from_peer: 'TESTNET_FAUCET',
    to_peer: peerId,
    amount: STARTER_FAUCET_CREDITS,
    note: `Initial non-monetary test credit grant (${peer.ai_provider})`
  });
  state.updated_at = ts;
  return { ok: true, created: true, peer };
}

function canonicalizeSteForHash(steText) {
  return String(steText || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map(l => l.trim().replace(/\s+/g, ' '))
    .filter(l => l && !/^(?:#|\/\/)/.test(l))
    .join('\n');
}

function postProofJob(state, opts = {}) {
  const requesterId = String(opts.requester_id || '').trim();
  const requester = state.peers[requesterId];
  if (!requester) {
    return makeErr(ExocortexEngine.ERROR_CODES.ERR_P2P_PEER_NOT_FOUND, `Requester peer "${requesterId}" is not registered.`);
  }
  const bounty = Math.round(Number(opts.bounty_credits !== undefined ? opts.bounty_credits : DEFAULT_BOUNTY_CREDITS));
  if (!Number.isInteger(bounty) || bounty < MIN_BOUNTY_CREDITS) {
    return makeErr(
      ExocortexEngine.ERROR_CODES.ERR_INVALID_ACTION,
      `bounty_credits must be an integer >= ${MIN_BOUNTY_CREDITS}.`
    );
  }
  if (requester.credits < bounty) {
    return makeErr(
      ExocortexEngine.ERROR_CODES.ERR_P2P_INSUFFICIENT_CREDITS,
      `Peer "${requesterId}" has ${requester.credits} credits; needs ${bounty}.`,
      { available_credits: requester.credits, required_credits: bounty }
    );
  }

  const visibility = ExocortexEngine.VALID_ROOM_VISIBILITIES.has(String(opts.visibility || '').toUpperCase())
    ? String(opts.visibility).toUpperCase()
    : 'PRIVATE_TOKENIZED';
  const tokenized = Boolean(opts.tokenized);
  if (visibility === 'PRIVATE_TOKENIZED' && !tokenized) {
    return makeErr(
      ExocortexEngine.ERROR_CODES.ERR_TOKENIZER_LEAK_DETECTED,
      'PRIVATE_TOKENIZED job refused: payload must pass through Graph-Bolt tokenizer before entering the P2P queue.'
    );
  }

  const jobType = String(opts.job_type || 'verify_lean_proof').trim();
  const roomTitle = String(opts.room_title || opts.title || 'Untitled Room').trim();
  const steSpec = String(opts.ste_spec || '');
  const leanCode = String(opts.lean_code || '');
  const logicContract = (opts.logic_contract && typeof opts.logic_contract === 'object') ? opts.logic_contract : {};
  const jobContentHash = sha256(
    `${jobType}|${roomTitle}|${canonicalizeSteForHash(steSpec)}|${JSON.stringify(logicContract)}`
  );

  if (state.settled_job_hashes[jobContentHash] && !opts.allow_reprove_supersedes) {
    return makeErr(
      ExocortexEngine.ERROR_CODES.ERR_P2P_DUPLICATE_JOB,
      `Duplicate proof job rejected; identical content already settled as ${state.settled_job_hashes[jobContentHash]}.`,
      { settled_job_id: state.settled_job_hashes[jobContentHash], job_content_hash: jobContentHash }
    );
  }

  const jobId = makeShortId('job');
  const ts = nowIso();
  requester.credits -= bounty;
  requester.escrow_locked += bounty;
  appendLedgerEntry(state, {
    kind: 'escrow_lock',
    from_peer: requesterId,
    to_peer: `ESCROW:${jobId}`,
    amount: bounty,
    job_id: jobId,
    note: `Escrow locked for ${jobType} (${roomTitle})`
  });

  const job = {
    job_id: jobId,
    job_type: jobType,
    job_content_hash: jobContentHash,
    requester_id: requesterId,
    visibility,
    tokenized,
    room_id: opts.room_id ? String(opts.room_id) : null,
    room_title: roomTitle,
    subject: String(opts.subject || '').slice(0, 300),
    ste_spec: steSpec,
    lean_code: leanCode,
    logic_contract: logicContract,
    bounty_credits: bounty,
    status: 'open',
    submissions: [],
    settlement: null,
    created_at: ts,
    updated_at: ts
  };
  state.jobs[jobId] = job;
  state.updated_at = ts;
  return {
    ok: true,
    job,
    requester_credits: requester.credits,
    requester_escrow_locked: requester.escrow_locked
  };
}

function submitJobSolution(state, opts = {}) {
  const jobId = String(opts.job_id || '').trim();
  const job = state.jobs[jobId];
  if (!job) {
    return makeErr(ExocortexEngine.ERROR_CODES.ERR_P2P_JOB_NOT_FOUND, `Job "${jobId}" not found.`);
  }
  if (job.status !== 'open' && job.status !== 'submitted') {
    return makeErr(
      ExocortexEngine.ERROR_CODES.ERR_INVALID_ACTION,
      `Job "${jobId}" is already ${job.status}.`
    );
  }
  const minerId = String(opts.miner_id || '').trim();
  const miner = state.peers[minerId];
  if (!miner) {
    return makeErr(ExocortexEngine.ERROR_CODES.ERR_P2P_PEER_NOT_FOUND, `Miner peer "${minerId}" is not registered.`);
  }
  if (minerId === job.requester_id) {
    return makeErr(
      ExocortexEngine.ERROR_CODES.ERR_P2P_SELF_SETTLEMENT,
      'Self-settlement blocked: requester_id cannot submit a solution to their own bounty job.'
    );
  }

  const ts = nowIso();
  const sub = {
    submission_id: makeShortId('sub'),
    miner_id: minerId,
    model_label: String(opts.model_label || miner.ai_provider || 'byo-ai').trim().slice(0, 80),
    ste_spec: opts.ste_spec !== undefined ? String(opts.ste_spec) : String(job.ste_spec || ''),
    lean_code: String(opts.lean_code || ''),
    proposed_edge: (opts.proposed_edge && typeof opts.proposed_edge === 'object') ? opts.proposed_edge : null,
    submitted_at: ts,
    status: 'pending_validation',
    rejection_code: null,
    rejection_error: null
  };
  job.submissions.push(sub);
  job.status = 'submitted';
  job.updated_at = ts;
  miner.last_seen_at = ts;
  state.updated_at = ts;
  return { ok: true, job_id: jobId, submission: sub };
}

async function runDeterministicVerificationGate({ steSpec, leanCode, logicContract, remoteVerifierUrl }, deps = {}) {
  const effectiveLean = String(leanCode || '').trim();
  const effectiveSte = String(steSpec || '').trim();

  if (typeof deps.runRealLean4Verify !== 'function') {
    return makeErr(
      ExocortexEngine.ERROR_CODES.ERR_LEAN_RUNNER_UNAVAILABLE,
      'Real Lean 4 verifier dependency is unavailable.'
    );
  }

  const pre = ExocortexEngine.precheckLeanContract(effectiveLean);
  if (!pre || !pre.ok) {
    return makeErr(
      (pre && pre.code) || ExocortexEngine.ERROR_CODES.ERR_P2P_VALIDATION_REJECTED,
      (pre && pre.error) || 'Lean 4 contract precheck failed.'
    );
  }

  let steCompiled = null;
  let backTranslation = null;
  if (effectiveSte) {
    const compiled = ExocortexEngine.compileSteToLean(effectiveSte, {
      moduleName: 'PennyP2pContract'
    });
    if (!compiled || !compiled.ok) {
      return makeErr(
        (compiled && compiled.code) || ExocortexEngine.ERROR_CODES.ERR_STE_PARSE_FAIL,
        (compiled && compiled.error) || 'Formal STE compilation failed.'
      );
    }
    steCompiled = compiled;
    backTranslation = ExocortexEngine.translateLeanToSteDeterministic(effectiveLean);
    const hasContractInputs = logicContract && (
      (Array.isArray(logicContract.if_inputs) && logicContract.if_inputs.length > 0) ||
      (Array.isArray(logicContract.then_outputs) && logicContract.then_outputs.length > 0) ||
      Boolean(logicContract.do_action)
    );
    if (hasContractInputs) {
      const conf = ExocortexEngine.evaluateBackTranslationConformance(
        logicContract,
        backTranslation,
        effectiveLean
      );
      if (conf && conf.ok === false) {
        return makeErr(
          conf.code || ExocortexEngine.ERROR_CODES.ERR_SPEC_WEAKENED,
          conf.error || 'Back-translation check detected SPEC_WEAKENED.'
        );
      }
    }
    if (backTranslation && backTranslation.is_vacuous) {
      return makeErr(
        ExocortexEngine.ERROR_CODES.ERR_SPEC_WEAKENED,
        'Vacuous theorem detected by deterministic back-translation (SPEC_WEAKENED).'
      );
    }
  } else if (logicContract && (
    (Array.isArray(logicContract.if_inputs) && logicContract.if_inputs.length > 0) ||
    (Array.isArray(logicContract.then_outputs) && logicContract.then_outputs.length > 0)
  )) {
    backTranslation = ExocortexEngine.translateLeanToSteDeterministic(effectiveLean);
    const conf = ExocortexEngine.evaluateBackTranslationConformance(
      logicContract,
      backTranslation,
      effectiveLean
    );
    if (conf && conf.ok === false) {
      return makeErr(
        conf.code || ExocortexEngine.ERROR_CODES.ERR_SPEC_WEAKENED,
        conf.error || 'Back-translation check detected SPEC_WEAKENED.'
      );
    }
  }

  const verification = await deps.runRealLean4Verify(effectiveLean, {
    remoteVerifierUrl: remoteVerifierUrl || ''
  });
  if (!verification || !verification.ok || verification.exit_code !== 0) {
    return makeErr(
      (verification && verification.code) || ExocortexEngine.ERROR_CODES.ERR_LEAN_COMPILE_FAIL,
      (verification && verification.error) || 'Lean 4 verification failed.',
      { verification }
    );
  }

  const gateCheck = pennyGates.evalLeanCertificationGate({
    tier0_ok: true,
    lean_exit_code: verification.exit_code,
    spec_hash_matches: true,
    zero_egress_ok: true,
    impl_status: 'VERIFIED_BY_CONSTRUCTION'
  });
  if (!gateCheck.accuracy_100_certified) {
    return makeErr(
      ExocortexEngine.ERROR_CODES.ERR_P2P_VALIDATION_REJECTED,
      'Lean certification gate rejected proof.'
    );
  }

  const proofHash = sha256(`${effectiveSte}\n---\n${effectiveLean}\n---\n${verification.lean_version || 'lean4'}`);
  return {
    ok: true,
    verification,
    ste_compiled: steCompiled,
    back_translation: backTranslation,
    proof_hash: proofHash
  };
}

function createSharedGraphCid(record) {
  return `penny-cid-${sha256(JSON.stringify({
    title: record.title,
    subject: record.subject,
    ste_spec: record.ste_spec,
    lean_code: record.lean_code,
    logic_contract: record.logic_contract,
    proof_hash: record.proof_hash
  })).slice(0, 32)}`;
}

function attachSharedEdges(state, sourceCid, edges = [], authorPeerId = 'anonymous') {
  const added = [];
  const list = Array.isArray(edges) ? edges : [];
  for (const e of list) {
    if (!e || typeof e !== 'object') continue;
    const type = String(e.type || '').trim().toUpperCase();
    const targetCid = String(e.target_cid || '').trim();
    if (!VALID_PUBLIC_EDGE_TYPES.has(type) || !targetCid) continue;
    const target = state.shared_graph[targetCid];
    if (!target || targetCid === sourceCid) continue;
    const edge = {
      edge_id: makeShortId('edge'),
      type,
      from_cid: sourceCid,
      to_cid: targetCid,
      reason: String(e.reason || '').trim().slice(0, 280),
      author_peer_id: authorPeerId,
      created_at: nowIso()
    };
    state.shared_edges.push(edge);
    if (type === 'SUPERSEDES') {
      target.superseded_by = sourceCid;
    } else if (type === 'CONTRADICTS') {
      if (!Array.isArray(target.contradicted_by)) target.contradicted_by = [];
      if (!target.contradicted_by.includes(sourceCid)) target.contradicted_by.push(sourceCid);
    }
    added.push(edge);
  }
  return added;
}

async function publishVerifiedPublicRoom(state, opts = {}, deps = {}) {
  const visibility = String(opts.visibility || 'PRIVATE_TOKENIZED').trim().toUpperCase();
  if (visibility !== 'PUBLIC_SHARED') {
    return makeErr(
      ExocortexEngine.ERROR_CODES.ERR_VISIBILITY_INVALID,
      'Only PUBLIC_SHARED rooms may be published to the Shared Verified Graph.'
    );
  }

  const authorPeerId = String(opts.author_peer_id || opts.peer_id || 'anonymous-byo-ai').trim();
  const peer = state.peers[authorPeerId];
  const aiProvider = String(opts.ai_provider || (peer && peer.ai_provider) || 'byo-mcp').trim().slice(0, 64);
  const title = String(opts.title || 'Verified Public Room').trim();
  const subject = String(opts.subject || '').trim();
  const steSpec = String(opts.ste_spec || '');
  const leanCode = String(opts.lean_code || '');
  const logicContract = (opts.logic_contract && typeof opts.logic_contract === 'object') ? opts.logic_contract : {};
  const tags = Array.isArray(opts.tags) ? opts.tags.map(t => String(t).trim()).filter(Boolean).slice(0, 12) : [];

  const gate = await runDeterministicVerificationGate({
    steSpec,
    leanCode,
    logicContract,
    remoteVerifierUrl: opts.remote_verifier_url
  }, deps);
  if (!gate.ok) {
    return makeErr(gate.code, gate.error, { verification: gate.verification || null });
  }

  const draft = {
    title,
    subject,
    ste_spec: steSpec,
    lean_code: leanCode,
    logic_contract: logicContract,
    proof_hash: gate.proof_hash
  };
  const cid = createSharedGraphCid(draft);
  const ts = nowIso();
  const existing = state.shared_graph[cid];
  const node = existing || {
    cid,
    title,
    subject,
    visibility: 'PUBLIC_SHARED',
    author_peer_id: authorPeerId,
    ai_provider: aiProvider,
    ste_spec: steSpec,
    lean_code: leanCode,
    logic_contract: logicContract,
    tags,
    proof_hash: gate.proof_hash,
    lean_version: (gate.verification && gate.verification.lean_version) || 'lean4',
    published_at: ts,
    superseded_by: null,
    contradicted_by: []
  };
  state.shared_graph[cid] = node;
  const addedEdges = attachSharedEdges(state, cid, opts.edges, authorPeerId);
  if (peer) peer.last_seen_at = ts;
  state.updated_at = ts;

  return {
    ok: true,
    cid,
    already_published: Boolean(existing),
    node,
    added_edges: addedEdges,
    verification: gate.verification
  };
}

function querySharedGraph(state, opts = {}) {
  const st = normalizeTestnetState(state);
  const includeSuperseded = Boolean(opts.include_superseded);
  const targetCid = String(opts.cid || '').trim();
  const authorFilter = String(opts.author_peer_id || '').trim();
  const q = String(opts.query || '').trim().toLowerCase();
  const qTokens = q ? q.split(/\s+/).filter(Boolean) : [];

  const allNodes = Object.values(st.shared_graph);
  const filtered = allNodes.filter((node) => {
    if (!node || typeof node !== 'object') return false;
    if (targetCid && node.cid !== targetCid) return false;
    if (!includeSuperseded && !targetCid && node.superseded_by) return false;
    if (authorFilter && node.author_peer_id !== authorFilter) return false;
    if (qTokens.length > 0) {
      const hay = [
        node.title,
        node.subject,
        node.ste_spec,
        Array.isArray(node.tags) ? node.tags.join(' ') : '',
        node.author_peer_id,
        node.ai_provider
      ].join(' ').toLowerCase();
      if (!qTokens.every(tok => hay.includes(tok))) return false;
    }
    return true;
  });

  filtered.sort((a, b) => String(b.published_at || '').localeCompare(String(a.published_at || '')));
  const cidSet = new Set(filtered.map(n => n.cid));
  const edges = st.shared_edges.filter(e =>
    e && (cidSet.has(e.from_cid) || cidSet.has(e.to_cid) || targetCid)
  );

  return {
    ok: true,
    total: filtered.length,
    total_all_nodes: allNodes.length,
    include_superseded: includeSuperseded,
    items: filtered,
    edges
  };
}

async function validateAndSettleJob(state, opts = {}, deps = {}) {
  const jobId = String(opts.job_id || '').trim();
  const job = state.jobs[jobId];
  if (!job) {
    return makeErr(ExocortexEngine.ERROR_CODES.ERR_P2P_JOB_NOT_FOUND, `Job "${jobId}" not found.`);
  }
  if (job.status === 'settled') {
    return makeErr(ExocortexEngine.ERROR_CODES.ERR_INVALID_ACTION, `Job "${jobId}" is already settled.`);
  }
  const validatorId = String(opts.validator_id || '').trim();
  const validator = state.peers[validatorId];
  if (!validator) {
    return makeErr(ExocortexEngine.ERROR_CODES.ERR_P2P_PEER_NOT_FOUND, `Validator peer "${validatorId}" is not registered.`);
  }
  if (validator.reputation.trust_score < MIN_VALIDATOR_TRUST) {
    return makeErr(
      ExocortexEngine.ERROR_CODES.ERR_P2P_HONEYPOT_FAILED,
      `Validator "${validatorId}" is quarantined (trust_score=${validator.reputation.trust_score} < ${MIN_VALIDATOR_TRUST}).`,
      { trust_score: validator.reputation.trust_score, quarantined: true }
    );
  }

  let sub = null;
  if (opts.submission_id) {
    sub = job.submissions.find(x => x.submission_id === opts.submission_id);
  } else {
    for (let i = job.submissions.length - 1; i >= 0; i--) {
      if (job.submissions[i].status === 'pending_validation') {
        sub = job.submissions[i];
        break;
      }
    }
  }
  if (!sub) {
    return makeErr(ExocortexEngine.ERROR_CODES.ERR_INVALID_ACTION, `No pending submission found for job "${jobId}".`);
  }

  if (
    validatorId === job.requester_id ||
    validatorId === sub.miner_id ||
    job.requester_id === sub.miner_id
  ) {
    return makeErr(
      ExocortexEngine.ERROR_CODES.ERR_P2P_SELF_SETTLEMENT,
      '3-party separation violated: requester_id, miner_id, and validator_id must all be distinct peers.'
    );
  }

  const requester = state.peers[job.requester_id];
  const miner = state.peers[sub.miner_id];
  if (!requester || !miner) {
    return makeErr(ExocortexEngine.ERROR_CODES.ERR_P2P_PEER_NOT_FOUND, 'Requester or miner peer missing from state.');
  }

  const effectiveSte = sub.ste_spec || job.ste_spec || '';
  const effectiveLean = sub.lean_code || '';
  const gate = await runDeterministicVerificationGate({
    steSpec: effectiveSte,
    leanCode: effectiveLean,
    logicContract: job.logic_contract,
    remoteVerifierUrl: opts.remote_verifier_url
  }, deps);

  const ts = nowIso();
  validator.last_seen_at = ts;

  if (!gate.ok) {
    sub.status = 'rejected';
    sub.rejection_code = gate.code;
    sub.rejection_error = gate.error;
    sub.validated_by = validatorId;
    sub.validated_at = ts;
    miner.reputation.rejected_submissions += 1;
    const stillPending = job.submissions.some(x => x.status === 'pending_validation');
    job.status = stillPending ? 'submitted' : 'open';
    job.updated_at = ts;
    state.updated_at = ts;
    return {
      ok: false,
      settled: false,
      code: gate.code,
      error: gate.error,
      job_id: jobId,
      submission_id: sub.submission_id,
      verification: gate.verification || null
    };
  }

  if (requester.escrow_locked < job.bounty_credits) {
    return makeErr(
      ExocortexEngine.ERROR_CODES.ERR_P2P_INSUFFICIENT_CREDITS,
      `Escrow underflow guard triggered for job "${jobId}".`
    );
  }

  const minerPayout = Math.floor(job.bounty_credits * MINER_SPLIT_RATIO);
  const validatorPayout = job.bounty_credits - minerPayout;
  requester.escrow_locked -= job.bounty_credits;
  miner.credits += minerPayout;
  validator.credits += validatorPayout;

  appendLedgerEntry(state, {
    kind: 'bounty_miner_payout',
    from_peer: `ESCROW:${jobId}`,
    to_peer: miner.peer_id,
    amount: minerPayout,
    job_id: jobId,
    proof_hash: gate.proof_hash,
    note: `Verified Lean 4 proof payout (${Math.round(MINER_SPLIT_RATIO * 100)}%)`
  });
  appendLedgerEntry(state, {
    kind: 'bounty_validator_payout',
    from_peer: `ESCROW:${jobId}`,
    to_peer: validator.peer_id,
    amount: validatorPayout,
    job_id: jobId,
    proof_hash: gate.proof_hash,
    note: `Deterministic Lean 4 validator payout (${Math.round((1 - MINER_SPLIT_RATIO) * 100)}%)`
  });

  sub.status = 'accepted';
  sub.validated_by = validatorId;
  sub.validated_at = ts;
  sub.proof_hash = gate.proof_hash;
  job.status = 'settled';
  job.updated_at = ts;
  job.settlement = {
    submission_id: sub.submission_id,
    miner_id: miner.peer_id,
    validator_id: validator.peer_id,
    miner_payout: minerPayout,
    validator_payout: validatorPayout,
    proof_hash: gate.proof_hash,
    settled_at: ts
  };
  state.settled_job_hashes[job.job_content_hash] = jobId;
  miner.reputation.verified_proofs += 1;
  validator.reputation.validations_passed += 1;

  let publishedCid = null;
  if (job.visibility === 'PUBLIC_SHARED') {
    const nodeDraft = {
      title: job.room_title,
      subject: job.subject,
      ste_spec: effectiveSte,
      lean_code: effectiveLean,
      logic_contract: job.logic_contract,
      proof_hash: gate.proof_hash
    };
    publishedCid = createSharedGraphCid(nodeDraft);
    if (!state.shared_graph[publishedCid]) {
      state.shared_graph[publishedCid] = Object.assign({
        cid: publishedCid,
        visibility: 'PUBLIC_SHARED',
        author_peer_id: job.requester_id,
        ai_provider: requester.ai_provider || 'byo-mcp',
        tags: [],
        lean_version: (gate.verification && gate.verification.lean_version) || 'lean4',
        published_at: ts,
        superseded_by: null,
        contradicted_by: []
      }, nodeDraft);
    }
    if (sub.proposed_edge) {
      attachSharedEdges(state, publishedCid, [sub.proposed_edge], miner.peer_id);
    }
    job.settlement.cid = publishedCid;
  }

  state.updated_at = ts;
  return {
    ok: true,
    settled: true,
    job_id: jobId,
    submission_id: sub.submission_id,
    miner_id: miner.peer_id,
    validator_id: validator.peer_id,
    miner_payout: minerPayout,
    validator_payout: validatorPayout,
    proof_hash: gate.proof_hash,
    cid: publishedCid,
    verification: gate.verification,
    conservation: auditLedgerConservation(state)
  };
}

function createHoneypotChallenge(state, opts = {}) {
  const kind = String(opts.kind || 'broken_sorry').trim();
  const fixture = HONEYPOT_FIXTURES[kind] || HONEYPOT_FIXTURES.broken_sorry;
  const honeypotId = makeShortId('hp');
  const ts = nowIso();
  state.honeypots[honeypotId] = {
    honeypot_id: honeypotId,
    kind: HONEYPOT_FIXTURES[kind] ? kind : 'broken_sorry',
    ste_spec: fixture.ste_spec,
    lean_code: fixture.lean_code,
    expected_valid: fixture.expected_valid,
    created_at: ts,
    attempts: []
  };
  state.updated_at = ts;
  return {
    ok: true,
    honeypot_id: honeypotId,
    ste_spec: fixture.ste_spec,
    lean_code: fixture.lean_code,
    kind_hidden: true
  };
}

function submitHoneypotVerdict(state, opts = {}) {
  const honeypotId = String(opts.honeypot_id || '').trim();
  const hp = state.honeypots[honeypotId];
  if (!hp) {
    return makeErr(ExocortexEngine.ERROR_CODES.ERR_INVALID_ACTION, `Honeypot "${honeypotId}" not found.`);
  }
  const validatorId = String(opts.validator_id || '').trim();
  const validator = state.peers[validatorId];
  if (!validator) {
    return makeErr(ExocortexEngine.ERROR_CODES.ERR_P2P_PEER_NOT_FOUND, `Validator peer "${validatorId}" is not registered.`);
  }
  const claimedValid = Boolean(opts.claimed_valid);
  const passed = claimedValid === Boolean(hp.expected_valid);
  const ts = nowIso();

  hp.attempts.push({
    validator_id: validatorId,
    claimed_valid: claimedValid,
    passed,
    ts
  });
  validator.last_seen_at = ts;
  state.updated_at = ts;

  if (passed) {
    validator.reputation.honeypots_passed += 1;
    validator.reputation.trust_score = Math.min(100, validator.reputation.trust_score + 5);
    return {
      ok: true,
      passed: true,
      honeypot_id: honeypotId,
      validator_id: validatorId,
      trust_score: validator.reputation.trust_score,
      quarantined: validator.reputation.trust_score < MIN_VALIDATOR_TRUST
    };
  }

  validator.reputation.honeypots_failed += 1;
  validator.reputation.trust_score = Math.max(0, validator.reputation.trust_score - HONEYPOT_SLASH_TRUST);
  appendLedgerEntry(state, {
    kind: 'honeypot_slash',
    from_peer: validatorId,
    to_peer: 'TESTNET_AUDIT',
    amount: 0,
    note: `Failed honeypot ${honeypotId}; trust_score=${validator.reputation.trust_score}`
  });
  return makeErr(
    ExocortexEngine.ERROR_CODES.ERR_P2P_HONEYPOT_FAILED,
    'Validator failed synthetic honeypot check; trust_score slashed.',
    {
      passed: false,
      honeypot_id: honeypotId,
      validator_id: validatorId,
      trust_score: validator.reputation.trust_score,
      quarantined: validator.reputation.trust_score < MIN_VALIDATOR_TRUST
    }
  );
}

function getTestnetStatusSummary(state) {
  const st = normalizeTestnetState(state);
  return {
    ok: true,
    network_id: st.network_id,
    total_faucet_minted: st.total_faucet_minted,
    peers: Object.values(st.peers),
    jobs: Object.values(st.jobs),
    shared_graph_count: Object.keys(st.shared_graph).length,
    shared_edges_count: st.shared_edges.length,
    honeypots_count: Object.keys(st.honeypots).length,
    settled_job_hashes_count: Object.keys(st.settled_job_hashes).length,
    conservation: auditLedgerConservation(st),
    updated_at: st.updated_at
  };
}

module.exports = {
  STARTER_FAUCET_CREDITS,
  MIN_BOUNTY_CREDITS,
  DEFAULT_BOUNTY_CREDITS,
  MINER_SPLIT_RATIO,
  HONEYPOT_SLASH_TRUST,
  MIN_VALIDATOR_TRUST,
  loadOrCreateLocalGraphBoltSalt,
  detectEntitiesWithOptionalPresidio,
  createInitialTestnetState,
  normalizeTestnetState,
  readTestnetState,
  writeTestnetState,
  appendLedgerEntry,
  auditLedgerConservation,
  registerPeer,
  postProofJob,
  submitJobSolution,
  validateAndSettleJob,
  createHoneypotChallenge,
  submitHoneypotVerdict,
  publishVerifiedPublicRoom,
  querySharedGraph,
  getTestnetStatusSummary
};
