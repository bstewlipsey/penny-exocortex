(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ExocortexEngine = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const ROOM_SPLIT_TOKEN_THRESHOLD = 1200;
  const MAX_ZONE_TOKENS = 3600;
  const RECENT_TAIL_COUNT = 8;
  const MAX_STATE_TRACE_ENTRIES = 40;
  const PROBATION_SALIENCE_CAP = 0.45;
  const GROUNDED_SALIENCE_DEFAULT = 0.72;
  const VERIFIED_SALIENCE_DEFAULT = 0.85;
  const VALID_GROUNDING_STATUSES = new Set(['PROBATION', 'GROUNDED', 'VERIFIED_GROUNDED']);
  const VALID_ORIGIN_RELATIONS = new Set(['derived_from', 'linked_from', 'created_by']);
  const GROUNDING_STOPWORDS = new Set([
    'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'else', 'is', 'are', 'was', 'were',
    'be', 'been', 'being', 'to', 'of', 'in', 'on', 'for', 'with', 'as', 'by', 'at', 'from',
    'that', 'this', 'these', 'those', 'it', 'its', 'we', 'i', 'you', 'they', 'he', 'she',
    'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'should', 'could', 'can',
    'may', 'might', 'must', 'about', 'into', 'over', 'after', 'before', 'when', 'where'
  ]);

  function normalizeOriginPointer(raw, fallbackRoomId, ts) {
    const src = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : null;
    const sourceRoomId = String((src && (src.source_room_id || src.node_id)) || fallbackRoomId || '').trim() || null;
    const hasSeq = src && src.chat_seq !== undefined && src.chat_seq !== null && Number.isFinite(Number(src.chat_seq)) && Number(src.chat_seq) > 0;
    const chatSeq = hasSeq ? Math.floor(Number(src.chat_seq)) : null;
    const messageId = src && src.message_id ? String(src.message_id).trim() || null : null;
    const toolName = src && src.tool_name ? String(src.tool_name).trim() || null : null;
    const rawRel = src && src.relation ? String(src.relation).trim().toLowerCase() : '';
    const relation = VALID_ORIGIN_RELATIONS.has(rawRel) ? rawRel : 'derived_from';
    const capturedAt = String((src && src.captured_at) || ts || nowIso());
    if (!sourceRoomId && !chatSeq && !messageId && !toolName) return null;
    return {
      relation,
      source_room_id: sourceRoomId,
      chat_seq: chatSeq,
      message_id: messageId,
      tool_name: toolName,
      captured_at: capturedAt
    };
  }

  function formatOriginPointerLabel(originPointer, fallbackDerivedId) {
    const op = (originPointer && typeof originPointer === 'object') ? originPointer : null;
    const roomId = (op && op.source_room_id) || fallbackDerivedId || '';
    const seq = (op && Number.isFinite(Number(op.chat_seq)) && Number(op.chat_seq) > 0) ? Math.floor(Number(op.chat_seq)) : null;
    const tool = (op && op.tool_name) ? String(op.tool_name).trim() : '';
    const parts = [];
    if (roomId && seq !== null) parts.push(`${roomId} @ #${seq}`);
    else if (roomId) parts.push(String(roomId));
    else if (seq !== null) parts.push(`#${seq}`);
    if (tool) parts.push(tool);
    return parts.length ? parts.join(' · ') : '—';
  }

  function tokenizeGroundingTerms(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, ' ')
      .split(/\s+/)
      .filter(t => t.length >= 3 && !GROUNDING_STOPWORDS.has(t));
  }

  const NEGATIVE_POLARITY_RE = /\b(?:never|forbid|forbidden|prohibit|prohibited|ban|banned|disallow|disallowed|block|blocked|deny|denied|must\s+not|cannot|can't|do\s+not|don't|should\s+not|shouldn't|not\s+allowed|no\s+longer)\b/i;
  const POSITIVE_POLARITY_RE = /\b(?:always|allow|allowed|permit|permitted|enable|enabled|must\s+always|grant|granted|authorize|authorized)\b/i;

  function evaluateWritePathGrounding(room) {
    const r = (room && typeof room === 'object') ? room : {};
    if (r.state === 'VERIFIED_COLLAPSED' || r.grounding_status === 'VERIFIED_GROUNDED') {
      return { grounded: true, status: 'VERIFIED_GROUNDED', overlap_pct: 100, polarity_mismatch: false, polarity_detail: null };
    }
    if (r.grounding_status === 'GROUNDED') {
      return { grounded: true, status: 'GROUNDED', overlap_pct: 100, polarity_mismatch: false, polarity_detail: null };
    }
    const verbatim = String(r.origin_user_verbatim || '').trim();
    if (!verbatim) {
      return { grounded: false, status: 'PROBATION', overlap_pct: 0, polarity_mismatch: false, polarity_detail: null };
    }
    const srcTerms = Array.from(new Set(tokenizeGroundingTerms(verbatim)));
    if (!srcTerms.length) {
      return { grounded: false, status: 'PROBATION', overlap_pct: 0, polarity_mismatch: false, polarity_detail: null };
    }
    const claimCorpus = [r.title, r.subject, r.body, r.ste_spec].filter(Boolean).join(' ');
    const targetCorpus = [claimCorpus, r.reason].filter(Boolean).join(' ');
    const targetSet = new Set(tokenizeGroundingTerms(targetCorpus));
    let matched = 0;
    for (const term of srcTerms) {
      if (targetSet.has(term)) matched++;
    }
    const overlapPct = Math.round((matched / srcTerms.length) * 100);

    // Deterministic polarity/negation guard (catches Always vs Never / Allow vs Forbid flips)
    const srcNeg = NEGATIVE_POLARITY_RE.test(verbatim);
    const srcPos = POSITIVE_POLARITY_RE.test(verbatim);
    const dstNeg = NEGATIVE_POLARITY_RE.test(claimCorpus);
    const dstPos = POSITIVE_POLARITY_RE.test(claimCorpus);
    let polarityMismatch = false;
    let polarityDetail = null;
    if ((srcNeg && !srcPos) && !dstNeg) {
      polarityMismatch = true;
      polarityDetail = dstPos ? 'verbatim=negative vs draft=positive' : 'verbatim=negative vs draft=dropped_negation';
    } else if ((srcPos && !srcNeg) && (dstNeg && !dstPos)) {
      polarityMismatch = true;
      polarityDetail = 'verbatim=positive vs draft=negative';
    }

    const grounded = !polarityMismatch && overlapPct >= 35;
    return {
      grounded,
      status: grounded ? 'GROUNDED' : 'PROBATION',
      overlap_pct: overlapPct,
      polarity_mismatch: polarityMismatch,
      polarity_detail: polarityDetail
    };
  }

  const ERROR_CODES = Object.freeze({
    ERR_INV1_MULTI_ACTIVE: 'ERR_INV1_MULTI_ACTIVE',
    ERR_INV2_BLIND_LOAD: 'ERR_INV2_BLIND_LOAD',
    ERR_INV3_STALE_ROOM: 'ERR_INV3_STALE_ROOM',
    ERR_INV4_SPLIT_DUPLICATE: 'ERR_INV4_SPLIT_DUPLICATE',
    ERR_INV4_SPLIT_TOO_SMALL: 'ERR_INV4_SPLIT_TOO_SMALL',
    ERR_ROOM_NOT_FOUND: 'ERR_ROOM_NOT_FOUND',
    ERR_EDGE_NOT_FOUND: 'ERR_EDGE_NOT_FOUND',
    ERR_PROPOSAL_NOT_FOUND: 'ERR_PROPOSAL_NOT_FOUND',
    ERR_INVALID_ACTION: 'ERR_INVALID_ACTION',
    ERR_INGEST_EMPTY: 'ERR_INGEST_EMPTY',
    ERR_LLM_NO_API_KEY: 'ERR_LLM_NO_API_KEY',
    ERR_LLM_HTTP_ERROR: 'ERR_LLM_HTTP_ERROR',
    ERR_LLM_MODEL_404: 'ERR_LLM_MODEL_404',
    ERR_LLM_EMPTY_RESPONSE: 'ERR_LLM_EMPTY_RESPONSE',
    ERR_LLM_JSON_PARSE: 'ERR_LLM_JSON_PARSE',
    ERR_RTDB_SYNC_PULL: 'ERR_RTDB_SYNC_PULL',
    ERR_RTDB_SYNC_PUSH: 'ERR_RTDB_SYNC_PUSH',
    ERR_SERVER_HTTP: 'ERR_SERVER_HTTP',
    ERR_LEAN_MISSING_SPEC: 'ERR_LEAN_MISSING_SPEC',
    ERR_LEAN_SORRY_DETECTED: 'ERR_LEAN_SORRY_DETECTED',
    ERR_LEAN_STUB_SPEC: 'ERR_LEAN_STUB_SPEC',
    ERR_LEAN_UNBALANCED_DELIMS: 'ERR_LEAN_UNBALANCED_DELIMS',
    ERR_LEAN_MISSING_DECL: 'ERR_LEAN_MISSING_DECL',
    ERR_LEAN_COMPILE_FAIL: 'ERR_LEAN_COMPILE_FAIL',
    ERR_LEAN_RUNNER_UNAVAILABLE: 'ERR_LEAN_RUNNER_UNAVAILABLE',
    ERR_LEAN_RUNNER_TIMEOUT: 'ERR_LEAN_RUNNER_TIMEOUT',
    ERR_REASON_REQUIRED: 'ERR_REASON_REQUIRED',
    ERR_DERIVED_SOURCE_NOT_FOUND: 'ERR_DERIVED_SOURCE_NOT_FOUND',
    ERR_STALE_REASON_SOURCE: 'ERR_STALE_REASON_SOURCE',
    ERR_ORPHAN_PROVENANCE: 'ERR_ORPHAN_PROVENANCE',
    ERR_SPEC_WEAKENED: 'ERR_SPEC_WEAKENED',
    ERR_DRIFT_DETECTED: 'ERR_DRIFT_DETECTED',
    ERR_IO_CONFORMANCE_FAIL: 'ERR_IO_CONFORMANCE_FAIL',
    ERR_SILENT_CATCH_DETECTED: 'ERR_SILENT_CATCH_DETECTED',
    ERR_BOUNDARY_SCHEMA_MISMATCH: 'ERR_BOUNDARY_SCHEMA_MISMATCH',
    ERR_BUILD_CONTESTED_ROOMS: 'ERR_BUILD_CONTESTED_ROOMS',
    ERR_BUILD_NO_ARTIFACTS: 'ERR_BUILD_NO_ARTIFACTS',
    ERR_STE_PARSE_FAIL: 'ERR_STE_PARSE_FAIL',
    ERR_STE_TYPE_ERROR: 'ERR_STE_TYPE_ERROR',
    ERR_STE_CONTRADICTION: 'ERR_STE_CONTRADICTION',
    ERR_STE_INVARIANT_VIOLATION: 'ERR_STE_INVARIANT_VIOLATION',
    ERR_STE_UNVERIFIED_SPEC: 'ERR_STE_UNVERIFIED_SPEC',
    ERR_PARENT_RULE_VIOLATION: 'ERR_PARENT_RULE_VIOLATION',
    ERR_UNBOUND_WIRE: 'ERR_UNBOUND_WIRE',
    ERR_DUPLICATE_EXPORT: 'ERR_DUPLICATE_EXPORT',
    ERR_LOCKED_LEAN_COLUMN: 'ERR_LOCKED_LEAN_COLUMN',
    ERR_NON_MONOTONIC_DEFERRED: 'ERR_NON_MONOTONIC_DEFERRED',
    ERR_STALE_STATIC_AGGREGATION_GUARD: 'ERR_STALE_STATIC_AGGREGATION_GUARD',
    ERR_VISIBILITY_INVALID: 'ERR_VISIBILITY_INVALID',
    ERR_TOKENIZER_SALT_REQUIRED: 'ERR_TOKENIZER_SALT_REQUIRED',
    ERR_TOKENIZER_LEAK_DETECTED: 'ERR_TOKENIZER_LEAK_DETECTED',
    ERR_P2P_INSUFFICIENT_CREDITS: 'ERR_P2P_INSUFFICIENT_CREDITS',
    ERR_P2P_SELF_SETTLEMENT: 'ERR_P2P_SELF_SETTLEMENT',
    ERR_P2P_DUPLICATE_JOB: 'ERR_P2P_DUPLICATE_JOB',
    ERR_P2P_HONEYPOT_FAILED: 'ERR_P2P_HONEYPOT_FAILED',
    ERR_P2P_VALIDATION_REJECTED: 'ERR_P2P_VALIDATION_REJECTED',
    ERR_P2P_JOB_NOT_FOUND: 'ERR_P2P_JOB_NOT_FOUND',
    ERR_P2P_PEER_NOT_FOUND: 'ERR_P2P_PEER_NOT_FOUND',
    ERR_STORAGE_INVALID_BACKEND: 'ERR_STORAGE_INVALID_BACKEND',
    ERR_STORAGE_VAULT_DECRYPT_FAIL: 'ERR_STORAGE_VAULT_DECRYPT_FAIL',
    ERR_LLM_PROVIDER_UNSUPPORTED: 'ERR_LLM_PROVIDER_UNSUPPORTED'
  });

  const VALID_ROOM_VISIBILITIES = new Set([
    'PRIVATE_TOKENIZED',
    'PUBLIC_SHARED'
  ]);

  function makeEngineError(code, error, extra = {}) {
    return Object.assign({ ok: false, code, error: String(error || code) }, extra);
  }

  const VALID_ROOM_STATES = new Set([
    'DORMANT',
    'ACTIVE_ZONE',
    'BELIEVED',
    'CONTESTED',
    'STALE',
    'VERIFIED_COLLAPSED'
  ]);

  const VALID_EDGE_TYPES = new Set([
    'SUPPORTS',
    'CONTRADICTS',
    'SUPERSEDES',
    'BRIDGES_TO',
    'DERIVED_FROM'
  ]);

  const STOP_WORDS = new Set([
    'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'else', 'when', 'where',
    'why', 'how', 'what', 'who', 'which', 'this', 'that', 'these', 'those', 'is',
    'are', 'was', 'were', 'be', 'been', 'being', 'am', 'do', 'does', 'did', 'has',
    'have', 'had', 'will', 'would', 'should', 'could', 'can', 'may', 'might',
    'must', 'to', 'of', 'in', 'on', 'at', 'by', 'for', 'with', 'about', 'against',
    'between', 'into', 'through', 'during', 'before', 'after', 'above', 'below',
    'from', 'up', 'down', 'out', 'off', 'over', 'under', 'again', 'further',
    'once', 'here', 'there', 'all', 'any', 'both', 'each', 'few', 'more', 'most',
    'other', 'some', 'such', 'no', 'nor', 'not', 'only', 'own', 'same', 'so',
    'than', 'too', 'very', 'just', 'also', 'i', 'me', 'my', 'we', 'our', 'you',
    'your', 'he', 'she', 'it', 'its', 'they', 'their', 'them', 'as', 'us', 'ok',
    'yes', 'no', 'please', 'want', 'need', 'like', 'know', 'think', 'make', 'get'
  ]);

  function nowIso() {
    return new Date().toISOString();
  }

  function makeId(prefix) {
    const rand = Math.random().toString(36).slice(2, 8);
    return `${prefix}-${Date.now().toString(36)}-${rand}`;
  }

  function slugify(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'topic';
  }

  function estimateTokens(text) {
    return Math.ceil(String(text || '').length / 4);
  }

  function clampTextTokens(text, maxTokens) {
    const s = String(text || '').trim();
    const maxChars = Math.max(24, Math.floor((maxTokens || 50) * 4));
    if (s.length <= maxChars) return s;
    return s.slice(0, maxChars - 3).trimEnd() + '...';
  }

  function tokenizeMeaningful(text) {
    const raw = String(text || '').toLowerCase().match(/[a-z0-9_]{2,}/g) || [];
    const out = [];
    for (const w of raw) {
      if (!STOP_WORDS.has(w) && out.indexOf(w) === -1) out.push(w);
    }
    return out;
  }

  function computeTokenOverlapScore(textA, textB) {
    const a = tokenizeMeaningful(textA);
    const b = tokenizeMeaningful(textB);
    if (!a.length || !b.length) return 0;
    const setB = new Set(b);
    let hits = 0;
    for (const tok of a) {
      if (setB.has(tok)) hits++;
    }
    return hits / Math.max(1, Math.min(a.length, b.length));
  }

  function cloneJson(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function createInitialConsoleState() {
    const ts = nowIso();
    const generalRoom = {
      id: 'room-general',
      title: 'General Console',
      subject: 'Default active conversation room.',
      body: '',
      parent_room_id: null,
      child_room_ids: [],
      state: 'ACTIVE_ZONE',
      kind: 'topic',
      message_seqs: [],
      premises: [],
      salience_base: 0.7,
      token_est: 0,
      updated_at: ts
    };
    const methodRoom = {
      id: 'room-method-scientific',
      title: 'Scientific Method Room',
      subject: 'Resolve confirmed contradictions via Observe -> Hypothesize -> Test -> Verify.',
      body: [
        'Step 1 (Observe): Pin the exact conflicting premises and raw evidence.',
        'Step 2 (Hypothesize): State why the two claims differ (context, version, or assumption).',
        'Step 3 (Test): Run a focused check or ask one targeted clarifying question.',
        'Step 4 (Verify & Collapse): Mark the winning rule verified and supersede the stale premise.'
      ].join('\n'),
      parent_room_id: null,
      child_room_ids: [],
      state: 'DORMANT',
      kind: 'method',
      message_seqs: [],
      premises: [
        'Contradictions must be resolved by observing evidence before collapsing rules.'
      ],
      salience_base: 0.5,
      token_est: 65,
      updated_at: ts
    };
    const steRulebook = getSteLanguageRulebook();
    const steRulebookRoom = {
      id: 'room-method-ste-rulebook',
      project_id: 'system',
      title: steRulebook.title,
      subject: 'Shared AI & human rulebook mapping Formal STE syntax to Lean 4 math, proofs, and error fixes.',
      body: steRulebook.markdown,
      parent_room_id: null,
      derived_from_id: 'room-method-ste-rulebook',
      reason: 'Authoritative shared AI & human rulebook mapping Formal STE to Lean 4 math and proof rules.',
      rules: [
        {
          id: 'rule-ste-rb-1',
          directive: 'Write rules in Formal STE (ENUM, INPUT, OUTPUT, DEFAULT, WHEN/FORBID, NEVER, ALWAYS, REQUIRE, INVARIANT) instead of hand-coding raw Lean 4.',
          reason: 'Ensures deterministic compilation to zero-sorry Lean 4 proofs and split-second contradiction checking.',
          derived_from_id: 'room-method-ste-rulebook',
          status: 'active',
          created_at: ts,
          updated_at: ts
        },
        {
          id: 'rule-ste-rb-2',
          directive: 'Never emit informal English paragraphs, sorry, admit, or Prop := True stubs as formal proofs.',
          reason: 'Kernel verification rejects informal or vacuous proofs to prevent fake accuracy claims.',
          derived_from_id: 'room-method-ste-rulebook',
          status: 'active',
          created_at: ts,
          updated_at: ts
        },
        {
          id: 'rule-ste-rb-3',
          directive: 'Make WHEN guards mutually exclusive whenever two rules assign different values to the same output.',
          reason: 'Prevents ERR_STE_CONTRADICTION and allows Lean 4 to prove pairwise disjointness automatically.',
          derived_from_id: 'room-method-ste-rulebook',
          status: 'active',
          created_at: ts,
          updated_at: ts
        },
        {
          id: 'rule-ste-rb-4',
          directive: 'Declare explicit DEFAULT values and REQUIRE/NEVER safety invariants for every critical output.',
          reason: 'Links human intent directly to Lean 4 safety theorems rather than leaving edge cases implicit.',
          derived_from_id: 'room-method-ste-rulebook',
          status: 'active',
          created_at: ts,
          updated_at: ts
        },
        {
          id: 'rule-ste-rb-5',
          directive: 'On any failure feedback (SYNTAX_ERROR, TYPE_ERROR, INFORMAL_PROOF_OR_STUB, CONTRADICTION, INVARIANT_VIOLATION, LEAN_KERNEL_ERROR), fix the exact reported line or counterexample and re-verify.',
          reason: 'Closes the feedback loop so the AI repairs real formal errors instead of guessing.',
          derived_from_id: 'room-method-ste-rulebook',
          status: 'active',
          created_at: ts,
          updated_at: ts
        },
        {
          id: 'rule-ste-rb-6',
          directive: 'Smart Entailment Routing: use penny_check_entailment for crisp propositional/deductive rule chains (if-then, modus ponens, modus tollens, disjunctive syllogism); do NOT force non-monotonic default reasoning ("usually"/"typically"/"unless") or nuanced quantifiers through lossy boolean formulas; use penny_compile_ste for decision tables and safety gates.',
          reason: 'Benchmarked on LogicBench (80.0% -> 93.3%, 8.9x fewer tokens): formal checkers boost crisp deduction and hurt when forced onto fuzzy/default phrasing.',
          derived_from_id: 'room-method-ste-rulebook',
          status: 'active',
          created_at: ts,
          updated_at: ts
        },
        {
          id: 'rule-ste-rb-7',
          directive: 'Lossless Raw-Text + STALE Overlay Memory: keep raw session/source text verbatim in room bodies (never discard details into lossy bullet-only summaries); when newer facts supersede older ones, overlay STALE/SUPERSEDES markers via penny_mark_stale while keeping raw evidence retrievable.',
          reason: 'Benchmarked on LongMemEval (26.7% -> 60.0% vs 46.7% baseline): lossy write-time summarization dropped timestamps, counts, and expenses, while verbatim rooms plus STALE overlays preserved recall.',
          derived_from_id: 'room-method-ste-rulebook',
          status: 'active',
          created_at: ts,
          updated_at: ts
        }
      ],
      child_room_ids: [],
      state: 'DORMANT',
      kind: 'method',
      message_seqs: [],
      premises: [
        'Every Formal STE construct maps deterministically to a Lean 4 structure, evaluation function, or theorem.'
      ],
      salience_base: 0.5,
      token_est: estimateTokens(steRulebook.markdown),
      updated_at: ts
    };
    return {
      version: '4.0',
      active_project_id: 'all',
      projects: {},
      deleted_project_ids: [],
      active_room_id: 'room-general',
      messages: [],
      rooms: {
        'room-general': generalRoom,
        'room-method-scientific': methodRoom,
        'room-method-ste-rulebook': steRulebookRoom
      },
      edges: [],
      proposals: [],
      pinned_seqs: [],
      context_floor_seq: 0,
      chat_clear_history: [],
      trace_log: [],
      updated_at: ts
    };
  }

  function getMaxMessageSeq(state) {
    let maxSeq = 0;
    for (const m of ((state && state.messages) || [])) {
      const s = Number(m && m.seq);
      if (Number.isFinite(s) && s > maxSeq) maxSeq = s;
    }
    return maxSeq;
  }

  function getRoomsMap(state) {
    if (!state.rooms) state.rooms = {};
    if (Array.isArray(state.rooms)) {
      const map = {};
      for (const r of state.rooms) {
        if (r && r.id) map[r.id] = r;
      }
      state.rooms = map;
    }
    return state.rooms;
  }

  function normalizeRule(rule, fallbackRoomId, ts) {
    const t = ts || nowIso();
    const st = (rule && ['active', 'orphaned', 'retired'].includes(rule.status)) ? rule.status : 'active';
    return {
      id: String((rule && rule.id) || makeId('rule')),
      directive: String((rule && (rule.directive || rule.text || rule.rule)) || '').trim(),
      reason: String((rule && rule.reason) || '').trim(),
      derived_from_id: (rule && rule.derived_from_id) ? String(rule.derived_from_id) : (fallbackRoomId ? String(fallbackRoomId) : null),
      status: st,
      created_at: (rule && rule.created_at) || t,
      updated_at: (rule && rule.updated_at) || t
    };
  }

  function normalizeLogicContract(lc) {
    const raw = (lc && typeof lc === 'object') ? lc : {};
    const out = {
      if_inputs: Array.isArray(raw.if_inputs) ? raw.if_inputs.map(String).map(s => s.trim()).filter(Boolean) : [],
      do_action: String(raw.do_action || '').trim(),
      then_outputs: Array.isArray(raw.then_outputs) ? raw.then_outputs.map(String).map(s => s.trim()).filter(Boolean) : []
    };
    if (Array.isArray(raw.limitations)) {
      const lims = raw.limitations.map(String).map(s => s.trim()).filter(Boolean);
      if (lims.length) out.limitations = Array.from(new Set(lims));
    }
    if (Array.isArray(raw.unbound_ifs)) {
      const uis = raw.unbound_ifs.map(String).map(s => s.trim()).filter(Boolean);
      if (uis.length) out.unbound_ifs = Array.from(new Set(uis));
    }
    if (Array.isArray(raw.contract_pushbacks)) {
      const pbs = raw.contract_pushbacks
        .filter(p => p && typeof p === 'object' && String(p.input || '').trim())
        .map(p => ({
          input: String(p.input || '').trim(),
          target_room_id: String(p.target_room_id || '').trim(),
          target_title: String(p.target_title || '').trim(),
          edge_id: String(p.edge_id || '').trim(),
          reason: String(p.reason || '').trim(),
          updated_at: String(p.updated_at || nowIso())
        }));
      if (pbs.length) out.contract_pushbacks = pbs;
    }
    if (Array.isArray(raw.io_cases)) out.io_cases = cloneJson(raw.io_cases);
    if (raw.output_schema && typeof raw.output_schema === 'object') out.output_schema = cloneJson(raw.output_schema);
    if (raw.sample_output !== undefined) out.sample_output = cloneJson(raw.sample_output);
    if (Array.isArray(raw.allowed_side_effects)) out.allowed_side_effects = raw.allowed_side_effects.map(String).map(s => s.trim()).filter(Boolean);
    return out;
  }

  function yamlScalar(v) {
    const s = String(v === undefined || v === null ? '' : v).replace(/\r?\n/g, ' ').trim();
    if (!s) return '""';
    if (/^[A-Za-z0-9_.\-\/ ]+$/.test(s) && !/^(true|false|null|yes|no)$/i.test(s)) return s;
    return JSON.stringify(s);
  }

  function renderRoomYamlSpec(room) {
    const r = (room && typeof room === 'object') ? room : {};
    const lc = (r.logic_contract && typeof r.logic_contract === 'object') ? r.logic_contract : {};
    const activeRules = Array.isArray(r.rules) ? r.rules.filter(x => x && x.status !== 'retired') : [];
    const lv = (r.lean_verification && typeof r.lean_verification === 'object') ? r.lean_verification : null;
    const ste = (lv && lv.ste_back_translation && lv.ste_back_translation.ste_sentence) ? lv.ste_back_translation.ste_sentence : '';
    const art = (r.output_artifact && typeof r.output_artifact === 'object') ? r.output_artifact : null;
    const anchors = Array.isArray(art && art.anchors) ? art.anchors : [];

    const lines = [
      `id: ${yamlScalar(r.id || '')}`,
      `title: ${yamlScalar(r.title || '')}`,
      `state: ${yamlScalar(r.state || 'DORMANT')}`,
      `visibility: ${yamlScalar(r.visibility || 'PRIVATE_TOKENIZED')}`,
      `reason: ${yamlScalar(r.reason || '')}`,
      `parent_room_id: ${r.parent_room_id ? yamlScalar(r.parent_room_id) : 'null'}`,
      `derived_from_id: ${r.derived_from_id ? yamlScalar(r.derived_from_id) : 'null'}`
    ];
    if (r.project_id) lines.push(`project_id: ${yamlScalar(r.project_id)}`);
    if (r.arch_tier && r.arch_tier !== 'auto') lines.push(`arch_tier: ${yamlScalar(r.arch_tier)}`);
    if (r.grounding_status) lines.push(`grounding_status: ${yamlScalar(r.grounding_status)}`);
    if (r.origin_pointer && typeof r.origin_pointer === 'object') {
      lines.push(`origin_pointer: ${yamlScalar(formatOriginPointerLabel(r.origin_pointer, r.derived_from_id))}`);
    }
    if (r.node_goal) lines.push(`node_goal: ${yamlScalar(r.node_goal)}`);
    if (r.intention) lines.push(`intention: ${yamlScalar(r.intention)}`);
    if (r.belief) lines.push(`belief: ${yamlScalar(r.belief)}`);
    if (r.modified_at) lines.push(`modified_at: ${yamlScalar(r.modified_at)}`);
    if (r.modified_by) lines.push(`modified_by: ${yamlScalar(r.modified_by)}`);

    if (activeRules.length) {
      lines.push('rules:');
      for (const rl of activeRules) {
        lines.push(`  - directive: ${yamlScalar(rl.directive)}`);
        lines.push(`    reason: ${yamlScalar(rl.reason)}`);
      }
    } else {
      lines.push('rules: []');
    }

    lines.push('logic_contract:');
    lines.push(`  if_inputs: [${(lc.if_inputs || []).map(yamlScalar).join(', ')}]`);
    lines.push(`  do_action: ${yamlScalar(lc.do_action || '')}`);
    lines.push(`  then_outputs: [${(lc.then_outputs || []).map(yamlScalar).join(', ')}]`);
    if (Array.isArray(lc.limitations) && lc.limitations.length) {
      lines.push(`  limitations: [${lc.limitations.map(yamlScalar).join(', ')}]`);
    }
    if (Array.isArray(lc.unbound_ifs) && lc.unbound_ifs.length) {
      lines.push(`  unbound_ifs: [${lc.unbound_ifs.map(yamlScalar).join(', ')}]`);
    }
    lines.push(`  allowed_side_effects: [${(lc.allowed_side_effects || []).map(yamlScalar).join(', ')}]`);
    lines.push(`anchors: [${anchors.map(yamlScalar).join(', ')}]`);
    lines.push(`lean_status: ${lv && lv.status === 'VERIFIED' ? 'VERIFIED' : 'UNVERIFIED'}`);
    if (r.ste_spec && String(r.ste_spec).trim()) {
      const steLineCount = String(r.ste_spec).split(/\r?\n/).filter(l => l.trim() && !/^\s*(?:#|\/\/)/.test(l)).length;
      lines.push(`ste_spec_lines: ${steLineCount}`);
    }
    if (r.formal_certificate && typeof r.formal_certificate === 'object') {
      lines.push(`formal_accuracy: ${r.formal_certificate.accuracy_100_certified ? 'CERTIFIED_100' : String(r.formal_certificate.impl_status || 'UNVERIFIED')}`);
    }
    if (ste) lines.push(`ste_meaning: ${yamlScalar(ste)}`);
    if (art && art.filename) lines.push(`output_filename: ${yamlScalar(art.filename)}`);
    return lines.join('\n');
  }

  // ==================== GRAPH-BOLT VAULTLESS TOKENIZER & VISIBILITY ====================

  const SHA256_K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ]);

  function utf8ToBytes(str) {
    const s = String(str === undefined || str === null ? '' : str);
    if (typeof TextEncoder !== 'undefined') {
      return Array.from(new TextEncoder().encode(s));
    }
    const bytes = [];
    for (let i = 0; i < s.length; i++) {
      let c = s.charCodeAt(i);
      if (c < 0x80) {
        bytes.push(c);
      } else if (c < 0x800) {
        bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
        const c2 = s.charCodeAt(++i);
        const cp = 0x10000 + (((c & 0x3ff) << 10) | (c2 & 0x3ff));
        bytes.push(
          0xf0 | (cp >> 18),
          0x80 | ((cp >> 12) & 0x3f),
          0x80 | ((cp >> 6) & 0x3f),
          0x80 | (cp & 0x3f)
        );
      } else {
        bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
      }
    }
    return bytes;
  }

  function sha256Bytes(inputBytes) {
    const msg = Array.isArray(inputBytes) ? inputBytes.slice() : Array.from(inputBytes || []);
    const bitLen = msg.length * 8;
    const bitLenHi = Math.floor(bitLen / 0x100000000);
    const bitLenLo = bitLen >>> 0;
    msg.push(0x80);
    while ((msg.length % 64) !== 56) msg.push(0);
    msg.push(
      (bitLenHi >>> 24) & 0xff, (bitLenHi >>> 16) & 0xff, (bitLenHi >>> 8) & 0xff, bitLenHi & 0xff,
      (bitLenLo >>> 24) & 0xff, (bitLenLo >>> 16) & 0xff, (bitLenLo >>> 8) & 0xff, bitLenLo & 0xff
    );

    let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
    let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
    const w = new Uint32Array(64);
    const rotr = (n, x) => (x >>> n) | (x << (32 - n));

    for (let i = 0; i < msg.length; i += 64) {
      for (let t = 0; t < 16; t++) {
        w[t] = ((msg[i + t * 4] << 24) | (msg[i + t * 4 + 1] << 16) | (msg[i + t * 4 + 2] << 8) | msg[i + t * 4 + 3]) >>> 0;
      }
      for (let t = 16; t < 64; t++) {
        const s0 = rotr(7, w[t - 15]) ^ rotr(18, w[t - 15]) ^ (w[t - 15] >>> 3);
        const s1 = rotr(17, w[t - 2]) ^ rotr(19, w[t - 2]) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
      }
      let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (let t = 0; t < 64; t++) {
        const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
        const ch = (e & f) ^ ((~e) & g);
        const temp1 = (h + S1 + ch + SHA256_K[t] + w[t]) >>> 0;
        const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const temp2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + temp1) >>> 0;
        d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
      }
      h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
      h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
    }

    const out = [];
    for (const v of [h0, h1, h2, h3, h4, h5, h6, h7]) {
      out.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
    }
    return out;
  }

  function bytesToHex(bytes) {
    let hex = '';
    for (let i = 0; i < bytes.length; i++) {
      hex += bytes[i].toString(16).padStart(2, '0');
    }
    return hex;
  }

  function sha256Hex(str) {
    return bytesToHex(sha256Bytes(utf8ToBytes(str)));
  }

  function hmacSha256Hex(keyStr, msgStr) {
    let keyBytes = utf8ToBytes(keyStr);
    if (keyBytes.length > 64) keyBytes = sha256Bytes(keyBytes);
    while (keyBytes.length < 64) keyBytes.push(0);
    const oKeyPad = new Array(64);
    const iKeyPad = new Array(64);
    for (let i = 0; i < 64; i++) {
      oKeyPad[i] = keyBytes[i] ^ 0x5c;
      iKeyPad[i] = keyBytes[i] ^ 0x36;
    }
    const msgBytes = utf8ToBytes(msgStr);
    const inner = sha256Bytes(iKeyPad.concat(msgBytes));
    const outer = sha256Bytes(oKeyPad.concat(inner));
    return bytesToHex(outer);
  }

  const STE_LEAN_RESERVED_WORDS = new Set([
    'input', 'output', 'rule', 'when', 'then', 'invariant', 'forbid', 'default',
    'bool', 'nat', 'int', 'string', 'true', 'false',
    'theorem', 'def', 'structure', 'inductive', 'match', 'with', 'prop', 'type',
    'by', 'simp', 'decide', 'omega', 'exact', 'intro', 'cases', 'fun', 'let',
    'in', 'where', 'if', 'else', 'and', 'or', 'not'
  ]);

  const GRAPH_BOLT_TOKEN_PATTERN = /^(?:(?:EMAIL|PHONE|ID|ADDR)_TOK_[0-9A-F]{6}|VAL_USD_[0-9A-F]{6}|ENTITY_[A-Z0-9]+_[0-9A-F]{6}|PRIV_[A-Z0-9]+_[0-9A-F]{6})$/;

  function escapeRegexLiteral(s) {
    return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function set_room_visibility(state, roomId, visibility, modifiedBy = 'system') {
    const rooms = getRoomsMap(state);
    const targetId = String(roomId || (state && state.active_room_id) || '').trim();
    const room = rooms[targetId];
    if (!room) {
      return makeEngineError(ERROR_CODES.ERR_ROOM_NOT_FOUND, `Room "${targetId}" not found.`);
    }
    const normVis = String(visibility || '').trim().toUpperCase();
    if (!VALID_ROOM_VISIBILITIES.has(normVis)) {
      return makeEngineError(
        ERROR_CODES.ERR_VISIBILITY_INVALID,
        `Invalid room visibility "${visibility}". Expected PRIVATE_TOKENIZED or PUBLIC_SHARED.`
      );
    }
    const prev = room.visibility || 'PRIVATE_TOKENIZED';
    const ts = nowIso();
    const actor = String(modifiedBy || 'system').trim() || 'system';
    room.visibility = normVis;
    room.modified_at = ts;
    room.modified_by = actor;
    room.updated_at = ts;
    appendRoomAudit(room, {
      ts,
      modified_by: actor,
      action: 'set_visibility',
      field: 'visibility',
      summary: `${prev} -> ${normVis}`
    });
    room.yaml_spec = renderRoomYamlSpec(room);
    if (state && typeof state === 'object') state.updated_at = ts;
    return {
      ok: true,
      room_id: room.id,
      visibility: room.visibility,
      previous_visibility: prev,
      modified_at: ts,
      modified_by: actor
    };
  }

  function makeDeterministicGraphBoltToken(salt, category, rawValue) {
    const cleanSalt = String(salt === undefined || salt === null ? '' : salt).trim();
    if (!cleanSalt) {
      throw Object.assign(
        new Error('Local Graph-Bolt salt is required for vaultless tokenization.'),
        { code: ERROR_CODES.ERR_TOKENIZER_SALT_REQUIRED }
      );
    }
    const normCat = String(category || 'ENTITY').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_') || 'ENTITY';
    const normVal = String(rawValue === undefined || rawValue === null ? '' : rawValue).trim().toLowerCase();
    const tag = hmacSha256Hex(cleanSalt, `${normCat}|${normVal}`).slice(0, 6).toUpperCase();
    if (normCat === 'EMAIL' || normCat === 'EMAIL_ADDRESS') return `EMAIL_TOK_${tag}`;
    if (normCat === 'PHONE' || normCat === 'PHONE_NUMBER') return `PHONE_TOK_${tag}`;
    if (normCat === 'SSN_ID' || normCat === 'US_SSN' || normCat === 'ID') return `ID_TOK_${tag}`;
    if (normCat === 'CURRENCY' || normCat === 'MONEY') return `VAL_USD_${tag}`;
    if (normCat === 'ADDRESS' || normCat === 'LOCATION') return `ADDR_TOK_${tag}`;
    if (
      normCat === 'CUSTOM' || normCat === 'PERSON' || normCat === 'ORG' ||
      normCat === 'ORGANIZATION' || normCat === 'ENTITY' || normCat === 'NAMED_ENTITY'
    ) {
      return `ENTITY_ALPHA_${tag}`;
    }
    return `PRIV_${normCat.slice(0, 12)}_${tag}`;
  }

  function tokenizeTextGraphBolt(text, opts = {}) {
    const cleanSalt = String((opts && opts.salt) !== undefined && opts.salt !== null ? opts.salt : '').trim();
    if (!cleanSalt) {
      return makeEngineError(
        ERROR_CODES.ERR_TOKENIZER_SALT_REQUIRED,
        'Local Graph-Bolt salt is required for vaultless tokenization.'
      );
    }
    const src = String(text === undefined || text === null ? '' : text);
    const reverseMap = (opts.reverse_map && typeof opts.reverse_map === 'object') ? opts.reverse_map : {};
    const forwardMap = (opts.forward_map && typeof opts.forward_map === 'object') ? opts.forward_map : {};
    const categories = (opts._categories && typeof opts._categories === 'object') ? opts._categories : {};
    const saltFingerprint = sha256Hex(cleanSalt).slice(0, 12);

    if (!src) {
      return {
        ok: true,
        tokenized_text: '',
        reverse_map: reverseMap,
        forward_map: forwardMap,
        detections_count: 0,
        categories,
        salt_fingerprint: saltFingerprint
      };
    }

    const candidates = [];
    const pushCandidate = (start, end, category, priority) => {
      if (!Number.isInteger(start) || !Number.isInteger(end) || end <= start) return;
      const raw = src.slice(start, end);
      const trimmed = raw.trim();
      if (!trimmed) return;
      if (STE_LEAN_RESERVED_WORDS.has(trimmed.toLowerCase())) return;
      if (GRAPH_BOLT_TOKEN_PATTERN.test(trimmed)) return;
      candidates.push({ start, end, raw, category, priority, len: end - start });
    };

    // Priority 1: Optional Presidio HTTP sidecar entities
    if (Array.isArray(opts.extra_entities)) {
      for (const ent of opts.extra_entities) {
        if (!ent || typeof ent !== 'object') continue;
        const cat = String(ent.type || ent.entity_type || 'ENTITY').toUpperCase();
        if (Number.isInteger(ent.start) && Number.isInteger(ent.end) && ent.end > ent.start && ent.end <= src.length) {
          pushCandidate(ent.start, ent.end, cat, 1);
        } else if (ent.text && String(ent.text).trim()) {
          const term = String(ent.text).trim();
          const re = new RegExp(escapeRegexLiteral(term), 'gi');
          let m;
          while ((m = re.exec(src)) !== null) {
            pushCandidate(m.index, m.index + m[0].length, cat, 1);
            if (m.index === re.lastIndex) re.lastIndex++;
          }
        }
      }
    }

    // Priority 2: User-defined custom terms
    if (Array.isArray(opts.custom_terms)) {
      for (const entry of opts.custom_terms) {
        const term = typeof entry === 'string' ? entry.trim() : String((entry && entry.term) || '').trim();
        const cat = (entry && typeof entry === 'object' && entry.category) ? String(entry.category).toUpperCase() : 'CUSTOM';
        if (!term || term.length < 2) continue;
        const escaped = escapeRegexLiteral(term);
        const startBoundary = /^[A-Za-z0-9_]/.test(term) ? '\\b' : '';
        const endBoundary = /[A-Za-z0-9_]$/.test(term) ? '\\b' : '';
        const re = new RegExp(`${startBoundary}${escaped}${endBoundary}`, 'gi');
        let m;
        while ((m = re.exec(src)) !== null) {
          pushCandidate(m.index, m.index + m[0].length, cat, 2);
          if (m.index === re.lastIndex) re.lastIndex++;
        }
      }
    }

    // Priority 3: Deterministic regex detectors (no Python/Docker dependency)
    const regexDetectors = [
      { category: 'EMAIL', regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, priority: 3 },
      { category: 'SSN_ID', regex: /\b\d{3}-\d{2}-\d{4}\b/g, priority: 3 },
      { category: 'PHONE', regex: /(?:\+?1[-.\s]?)?(?:\(\d{3}\)|\d{3})[-.\s]\d{3}[-.\s]\d{4}\b/g, priority: 3 },
      { category: 'CURRENCY', regex: /\$[0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{1,2})?|\$[0-9]+(?:\.[0-9]{1,2})?/g, priority: 3 },
      { category: 'ADDRESS', regex: /\b\d{1,5}\s+[A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+){0,3}\s+(?:St|Street|Ave|Avenue|Rd|Road|Blvd|Dr|Drive|Ln|Lane|Way|Ct|Court)\b/g, priority: 4 }
    ];

    if (opts.detect_named_entities !== false) {
      regexDetectors.push(
        {
          category: 'NAMED_ENTITY',
          regex: /\b(?:Broker|Client|Carrier|Driver|Vendor|Customer|Patient|Dr\.|Mr\.|Ms\.|Mrs\.)\s+[A-Z][a-zA-Z0-9_-]+(?:\s+[A-Z][a-zA-Z0-9_-]+)?\b/g,
          priority: 5
        },
        {
          category: 'ORG',
          regex: /\b[A-Z][A-Za-z0-9&'-]+(?:\s+[A-Z][A-Za-z0-9&'-]+){0,3}\s+(?:LLC|Inc\.?|Corp\.?|Ltd\.?)\b/g,
          priority: 4
        }
      );
    }

    for (const det of regexDetectors) {
      det.regex.lastIndex = 0;
      let m;
      while ((m = det.regex.exec(src)) !== null) {
        pushCandidate(m.index, m.index + m[0].length, det.category, det.priority);
        if (m.index === det.regex.lastIndex) det.regex.lastIndex++;
      }
    }

    // Priority 0: Any already-known exact raw terms in forwardMap (ensures cross-field consistency)
    const knownTerms = Object.keys(forwardMap).filter(k => k && k.length >= 2).sort((a, b) => b.length - a.length);
    for (const rawKey of knownTerms) {
      const escaped = escapeRegexLiteral(rawKey);
      const startB = /^[A-Za-z0-9_]/.test(rawKey) ? '\\b' : '';
      const endB = /[A-Za-z0-9_]$/.test(rawKey) ? '\\b' : '';
      const re = new RegExp(`${startB}${escaped}${endB}`, 'gi');
      let m;
      while ((m = re.exec(src)) !== null) {
        pushCandidate(m.index, m.index + m[0].length, 'ENTITY', 0);
        if (m.index === re.lastIndex) re.lastIndex++;
      }
    }

    // Resolve overlaps deterministically: lower priority number, then longer span, then earlier start
    candidates.sort((a, b) => (a.start - b.start) || (b.len - a.len) || (a.priority - b.priority));
    const chosen = [];
    for (const cand of candidates) {
      const overlaps = chosen.some(c => !(cand.end <= c.start || cand.start >= c.end));
      if (!overlaps) {
        chosen.push(cand);
      } else {
        const idx = chosen.findIndex(c => !(cand.end <= c.start || cand.start >= c.end));
        if (idx !== -1 && (cand.priority < chosen[idx].priority || (cand.priority === chosen[idx].priority && cand.len > chosen[idx].len))) {
          chosen.splice(idx, 1, cand);
        }
      }
    }

    // Replace back-to-front so indices never shift
    chosen.sort((a, b) => b.start - a.start);
    let out = src;
    let detectionsCount = 0;
    for (const span of chosen) {
      const original = span.raw;
      let token = forwardMap[original];
      if (!token) {
        const canonicalKey = Object.keys(forwardMap).find(k => k.toLowerCase() === original.toLowerCase());
        if (canonicalKey) {
          token = forwardMap[canonicalKey];
        } else {
          token = makeDeterministicGraphBoltToken(cleanSalt, span.category, original);
        }
        forwardMap[original] = token;
      }
      if (!reverseMap[token]) reverseMap[token] = original;
      categories[span.category] = (categories[span.category] || 0) + 1;
      out = out.slice(0, span.start) + token + out.slice(span.end);
      detectionsCount++;
    }

    return {
      ok: true,
      tokenized_text: out,
      reverse_map: reverseMap,
      forward_map: forwardMap,
      detections_count: detectionsCount,
      categories,
      salt_fingerprint: saltFingerprint
    };
  }

  function detokenizeTextGraphBolt(text, reverseMap) {
    let out = String(text === undefined || text === null ? '' : text);
    if (!out || !reverseMap || typeof reverseMap !== 'object') return out;
    const keys = Object.keys(reverseMap).filter(Boolean).sort((a, b) => b.length - a.length);
    for (const tok of keys) {
      const orig = String(reverseMap[tok]);
      const re = new RegExp(escapeRegexLiteral(tok), 'g');
      out = out.replace(re, () => orig);
    }
    return out;
  }

  function tokenizeRoomPayloadForNetwork(room, opts = {}) {
    if (!room || typeof room !== 'object') {
      return makeEngineError(ERROR_CODES.ERR_ROOM_NOT_FOUND, 'Room object is required for outbound payload tokenization.');
    }
    const lc = (room.logic_contract && typeof room.logic_contract === 'object') ? room.logic_contract : {};
    const visibility = VALID_ROOM_VISIBILITIES.has(String(room.visibility || '').toUpperCase())
      ? String(room.visibility).toUpperCase()
      : 'PRIVATE_TOKENIZED';
    const leanCode = String(
      (opts && opts.lean_code !== undefined)
        ? opts.lean_code
        : ((room.lean_verification && room.lean_verification.lean_code) || '')
    );

    const rawPayload = {
      room_id: String(room.id || ''),
      title: String(room.title || ''),
      subject: String(room.subject || ''),
      visibility,
      body: String(room.body || ''),
      node_goal: String(room.node_goal || ''),
      intention: String(room.intention || ''),
      belief: String(room.belief || ''),
      founding_contradiction: String(room.founding_contradiction || ''),
      rules: Array.isArray(room.rules)
        ? room.rules.filter(r => r && r.status !== 'retired').map(r => ({
            directive: String(r.directive || ''),
            reason: String(r.reason || '')
          }))
        : [],
      logic_contract: {
        if_inputs: Array.isArray(lc.if_inputs) ? lc.if_inputs.map(String) : [],
        do_action: String(lc.do_action || ''),
        then_outputs: Array.isArray(lc.then_outputs) ? lc.then_outputs.map(String) : [],
        limitations: Array.isArray(lc.limitations) ? lc.limitations.map(String) : []
      },
      ste_spec: String((opts && opts.ste_spec !== undefined) ? opts.ste_spec : (room.ste_spec || '')),
      lean_code: leanCode
    };

    if (visibility === 'PUBLIC_SHARED' && !(opts && opts.force_tokenize)) {
      return {
        ok: true,
        visibility: 'PUBLIC_SHARED',
        tokenized: false,
        payload: rawPayload,
        reverse_map: {},
        forward_map: {},
        detections_count: 0,
        categories: {},
        salt_fingerprint: null
      };
    }

    const cleanSalt = String((opts && opts.salt) !== undefined && opts.salt !== null ? opts.salt : '').trim();
    if (!cleanSalt) {
      return makeEngineError(
        ERROR_CODES.ERR_TOKENIZER_SALT_REQUIRED,
        'Local Graph-Bolt salt is required to tokenize a PRIVATE_TOKENIZED room.'
      );
    }

    const reverseMap = {};
    const forwardMap = {};
    const categories = {};
    let totalDetections = 0;

    const tokStr = (val) => {
      const r = tokenizeTextGraphBolt(val, {
        salt: cleanSalt,
        custom_terms: opts.custom_terms || [],
        extra_entities: opts.extra_entities || [],
        reverse_map: reverseMap,
        forward_map: forwardMap,
        detect_named_entities: opts.detect_named_entities,
        _categories: categories
      });
      if (!r.ok) return r;
      totalDetections += r.detections_count;
      return r.tokenized_text;
    };

    const outPayload = {
      room_id: rawPayload.room_id,
      title: tokStr(rawPayload.title),
      subject: tokStr(rawPayload.subject),
      visibility,
      body: tokStr(rawPayload.body),
      node_goal: tokStr(rawPayload.node_goal),
      intention: tokStr(rawPayload.intention),
      belief: tokStr(rawPayload.belief),
      founding_contradiction: tokStr(rawPayload.founding_contradiction),
      rules: rawPayload.rules.map(r => ({
        directive: tokStr(r.directive),
        reason: tokStr(r.reason)
      })),
      logic_contract: {
        if_inputs: rawPayload.logic_contract.if_inputs.map(tokStr),
        do_action: tokStr(rawPayload.logic_contract.do_action),
        then_outputs: rawPayload.logic_contract.then_outputs.map(tokStr),
        limitations: rawPayload.logic_contract.limitations.map(tokStr)
      },
      ste_spec: tokStr(rawPayload.ste_spec),
      lean_code: tokStr(rawPayload.lean_code)
    };

    // Second pass across earlier fields if later fields discovered new terms (guarantees referential integrity!)
    if (Object.keys(forwardMap).length > 0) {
      outPayload.title = tokStr(outPayload.title);
      outPayload.subject = tokStr(outPayload.subject);
      outPayload.body = tokStr(outPayload.body);
      outPayload.node_goal = tokStr(outPayload.node_goal);
      outPayload.intention = tokStr(outPayload.intention);
      outPayload.belief = tokStr(outPayload.belief);
      outPayload.founding_contradiction = tokStr(outPayload.founding_contradiction);
      outPayload.rules = outPayload.rules.map(r => ({
        directive: tokStr(r.directive),
        reason: tokStr(r.reason)
      }));
      outPayload.logic_contract = {
        if_inputs: outPayload.logic_contract.if_inputs.map(tokStr),
        do_action: tokStr(outPayload.logic_contract.do_action),
        then_outputs: outPayload.logic_contract.then_outputs.map(tokStr),
        limitations: outPayload.logic_contract.limitations.map(tokStr)
      };
      outPayload.ste_spec = tokStr(outPayload.ste_spec);
      outPayload.lean_code = tokStr(outPayload.lean_code);
    }

    // Post-tokenization leak self-check (never allow raw salt, raw mapped terms, emails, or SSNs out)
    const serialized = JSON.stringify(outPayload);
    if (serialized.includes(cleanSalt)) {
      return makeEngineError(
        ERROR_CODES.ERR_TOKENIZER_LEAK_DETECTED,
        'Residual sensitive string detected in outbound payload; aborted.'
      );
    }
    const checkTargets = Object.keys(forwardMap).filter(k => k && k.length >= 3);
    for (const rawTerm of checkTargets) {
      const escaped = escapeRegexLiteral(rawTerm);
      const startB = /^[A-Za-z0-9_]/.test(rawTerm) ? '\\b' : '';
      const endB = /[A-Za-z0-9_]$/.test(rawTerm) ? '\\b' : '';
      if (new RegExp(`${startB}${escaped}${endB}`, 'i').test(serialized)) {
        return makeEngineError(
          ERROR_CODES.ERR_TOKENIZER_LEAK_DETECTED,
          'Residual sensitive string detected in outbound payload; aborted.',
          { leaked_category: 'mapped_term' }
        );
      }
    }
    if (/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/.test(serialized) || /\b\d{3}-\d{2}-\d{4}\b/.test(serialized)) {
      return makeEngineError(
        ERROR_CODES.ERR_TOKENIZER_LEAK_DETECTED,
        'Residual sensitive string detected in outbound payload; aborted.',
        { leaked_category: 'pii_pattern' }
      );
    }

    return {
      ok: true,
      visibility,
      tokenized: true,
      payload: outPayload,
      reverse_map: reverseMap,
      forward_map: forwardMap,
      detections_count: totalDetections,
      categories,
      salt_fingerprint: sha256Hex(cleanSalt).slice(0, 12)
    };
  }

  function detokenizeNetworkResult(obj, reverseMap) {
    if (typeof obj === 'string') return detokenizeTextGraphBolt(obj, reverseMap);
    if (Array.isArray(obj)) return obj.map(item => detokenizeNetworkResult(item, reverseMap));
    if (obj && typeof obj === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(obj)) {
        out[k] = detokenizeNetworkResult(v, reverseMap);
      }
      return out;
    }
    return obj;
  }

  function normalizeAbductiveHypothesis(h, fallbackTs) {
    if (!h || typeof h !== 'object') return null;
    const text = String(h.hypothesis || h.text || '').trim();
    if (!text) return null;
    const ts = String(fallbackTs || nowIso());
    const rawStatus = String(h.status || 'ACTIVE').trim().toUpperCase();
    const status = (rawStatus === 'SUPERSEDED' || rawStatus === 'CONFIRMED') ? rawStatus : 'ACTIVE';
    const rawWeight = Number.isFinite(Number(h.weight)) ? Math.max(0, Math.min(1, Number(h.weight))) : 0.6;
    return {
      id: String(h.id || makeId('hyp')),
      hypothesis: text,
      status,
      weight: status === 'SUPERSEDED' ? 0 : rawWeight,
      reason: String(h.reason || '').trim(),
      created_at: String(h.created_at || ts),
      modified_at: String(h.modified_at || h.updated_at || h.created_at || ts),
      modified_by: String(h.modified_by || 'system').trim() || 'system',
      superseded_by_id: h.superseded_by_id ? String(h.superseded_by_id).trim() : null
    };
  }

  function appendRoomAudit(room, entry = {}) {
    if (!room || typeof room !== 'object') return;
    const ts = String(entry.ts || nowIso());
    const actor = String(entry.modified_by || room.modified_by || 'system').trim() || 'system';
    room.modified_at = ts;
    room.modified_by = actor;
    if (!Array.isArray(room.audit_history)) room.audit_history = [];
    room.audit_history.push({
      ts,
      modified_by: actor,
      action: String(entry.action || 'update').trim(),
      field: String(entry.field || '').trim(),
      summary: String(entry.summary || '').trim().slice(0, 220)
    });
    if (room.audit_history.length > 30) {
      room.audit_history = room.audit_history.slice(-30);
    }
  }

  function normalizeRoom(room, fallbackId) {
    const ts = nowIso();
    const id = String((room && room.id) || fallbackId || makeId('room'));
    const body = String((room && room.body) || '');
    const st = (room && VALID_ROOM_STATES.has(room.state)) ? room.state : 'DORMANT';
    const defaultReason = id === 'room-general'
      ? 'Root workspace entry room.'
      : (id === 'room-method-scientific'
        ? 'Reusable structured investigation method room.'
        : (id === 'room-method-ste-rulebook' ? 'Authoritative shared AI & human rulebook mapping Formal STE to Lean 4 math and proof rules.' : ''));
    const parentId = (room && room.parent_room_id) ? String(room.parent_room_id) : null;
    const derivedFromId = (room && room.derived_from_id) ? String(room.derived_from_id) : parentId;
    const defaultProjectId = (id === 'room-general' || id === 'room-method-scientific' || id === 'room-method-ste-rulebook') ? 'system' : '';
    const VALID_ARCH_TIERS = new Set(['auto', 'foundation', 'subsystem', 'detail']);
    const archTier = (room && VALID_ARCH_TIERS.has(String(room.arch_tier || '').toLowerCase()))
      ? String(room.arch_tier).toLowerCase()
      : 'auto';
    const norm = {
      id,
      project_id: String((room && room.project_id) || defaultProjectId).trim(),
      arch_tier: archTier,
      room_role: (room && ['architecture', 'leaf', 'auto'].includes(String(room.room_role || '').toLowerCase()))
        ? String(room.room_role).toLowerCase()
        : 'auto',
      forbidden_patterns: Array.isArray(room && room.forbidden_patterns)
        ? room.forbidden_patterns
            .filter(p => p && String(typeof p === 'string' ? p : p.pattern || '').trim())
            .map(p => typeof p === 'string'
              ? { pattern: p.trim(), reason: 'Forbidden by parent architecture rule.' }
              : { pattern: String(p.pattern).trim(), reason: String(p.reason || 'Forbidden by parent architecture rule.').trim() })
        : [],
      title: String((room && room.title) || id).trim() || id,
      subject: clampTextTokens((room && room.subject) || body || 'Topic room.', 50),
      body,
      node_goal: String((room && room.node_goal) || '').trim(),
      intention: String((room && room.intention) || '').trim(),
      belief: String((room && (room.belief || room.founding_premise)) || '').trim(),
      founding_contradiction: String((room && room.founding_contradiction) || '').trim(),
      abductive_hypotheses: Array.isArray(room && room.abductive_hypotheses)
        ? room.abductive_hypotheses.map(h => normalizeAbductiveHypothesis(h, (room && room.updated_at) || ts)).filter(Boolean)
        : [],
      modified_at: String((room && (room.modified_at || room.updated_at)) || ts),
      modified_by: String((room && room.modified_by) || 'system').trim() || 'system',
      audit_history: Array.isArray(room && room.audit_history)
        ? room.audit_history.filter(Boolean).slice(-30).map(a => ({
            ts: String(a.ts || ts),
            modified_by: String(a.modified_by || 'system').trim() || 'system',
            action: String(a.action || 'update').trim(),
            field: String(a.field || '').trim(),
            summary: String(a.summary || '').trim().slice(0, 220)
          }))
        : [],
      parent_room_id: parentId,
      derived_from_id: derivedFromId,
      origin_pointer: normalizeOriginPointer(room && room.origin_pointer, derivedFromId, (room && room.updated_at) || ts),
      origin_user_verbatim: String((room && room.origin_user_verbatim) || ''),
      origin_ai_response: String((room && room.origin_ai_response) || ''),
      reason: String((room && room.reason) || defaultReason).trim(),
      surprisal_note: String((room && room.surprisal_note) || '').trim(),
      rules: Array.isArray(room && room.rules) ? room.rules.filter(Boolean).map(r => normalizeRule(r, derivedFromId || id, ts)) : [],
      logic_contract: normalizeLogicContract(room && room.logic_contract),
      child_room_ids: Array.isArray(room && room.child_room_ids) ? Array.from(new Set(room.child_room_ids.map(String))) : [],
      state: st,
      visibility: (room && VALID_ROOM_VISIBILITIES.has(String(room.visibility || '').toUpperCase()))
        ? String(room.visibility).toUpperCase()
        : 'PRIVATE_TOKENIZED',
      kind: (room && room.kind === 'method') ? 'method' : 'topic',
      message_seqs: Array.isArray(room && room.message_seqs)
        ? Array.from(new Set(room.message_seqs.map(Number).filter(Number.isFinite))).sort((a, b) => a - b)
        : [],
      premises: Array.isArray(room && room.premises)
        ? room.premises.map(String).map(s => s.trim()).filter(Boolean)
        : [],
      salience_base: Number.isFinite(Number(room && room.salience_base)) ? Number(room.salience_base) : 0.5,
      grounding_status: (() => {
        const explicit = room && room.grounding_status ? String(room.grounding_status).trim().toUpperCase() : '';
        if (VALID_GROUNDING_STATUSES.has(explicit)) return explicit;
        if (st === 'VERIFIED_COLLAPSED') return 'VERIFIED_GROUNDED';
        const isSys = id === 'room-general' || id === 'room-method-scientific' || id === 'room-method-ste-rulebook';
        const sal = Number.isFinite(Number(room && room.salience_base)) ? Number(room.salience_base) : 0.5;
        if (isSys || sal >= 0.7) return 'GROUNDED';
        return 'PROBATION';
      })(),
      token_est: estimateTokens(body),
      lean_verification: (room && room.lean_verification && typeof room.lean_verification === 'object')
        ? cloneJson(room.lean_verification)
        : null,
      last_lean_attempt: (room && room.last_lean_attempt && typeof room.last_lean_attempt === 'object')
        ? cloneJson(room.last_lean_attempt)
        : null,
      ste_spec: String((room && room.ste_spec) || ''),
      formal_certificate: (room && room.formal_certificate && typeof room.formal_certificate === 'object')
        ? cloneJson(room.formal_certificate)
        : null,
      output_artifact: (room && room.output_artifact && typeof room.output_artifact === 'object')
        ? {
            filename: String(room.output_artifact.filename || 'penny_build.js').trim() || 'penny_build.js',
            language: String(room.output_artifact.language || 'javascript').trim() || 'javascript',
            code: String(room.output_artifact.code || ''),
            anchors: Array.isArray(room.output_artifact.anchors) ? room.output_artifact.anchors.map(String) : [],
            section: String(room.output_artifact.section || 'body').trim() || 'body',
            order: (room.output_artifact.order !== undefined && room.output_artifact.order !== null && Number.isFinite(Number(room.output_artifact.order))) ? Number(room.output_artifact.order) : null,
            output_kind: String(room.output_artifact.output_kind || '').trim() || '',
            exports: Array.isArray(room.output_artifact.exports) ? Array.from(new Set(room.output_artifact.exports.map(s => String(s || '').trim()).filter(Boolean))) : [],
            requires: Array.isArray(room.output_artifact.requires)
              ? room.output_artifact.requires
                  .filter(req => req && String(req.from_room_id || '').trim())
                  .map(req => ({
                    from_room_id: String(req.from_room_id).trim(),
                    symbols: Array.isArray(req.symbols) ? Array.from(new Set(req.symbols.map(s => String(s || '').trim()).filter(Boolean))) : []
                  }))
              : [],
            is_entrypoint: Boolean(room.output_artifact.is_entrypoint),
            generated_from_ste_hash: room.output_artifact.generated_from_ste_hash ? String(room.output_artifact.generated_from_ste_hash) : null,
            verified_conformance: room.output_artifact.verified_conformance ? cloneJson(room.output_artifact.verified_conformance) : null,
            updated_at: String(room.output_artifact.updated_at || ts)
          }
        : null,
      updated_at: (room && room.updated_at) || ts
    };
    if (room && room.last_entered_at) norm.last_entered_at = String(room.last_entered_at);
    norm.yaml_spec = renderRoomYamlSpec(norm);
    return norm;
  }

  function ensureConsoleState(rawState) {
    const base = createInitialConsoleState();
    if (!rawState || typeof rawState !== 'object') return base;
    const state = {
      version: '4.0',
      active_project_id: String(rawState.active_project_id || 'all').trim() || 'all',
      projects: {},
      deleted_project_ids: Array.isArray(rawState.deleted_project_ids)
        ? Array.from(new Set(rawState.deleted_project_ids.map(x => String(x || '').trim()).filter(Boolean)))
        : [],
      active_room_id: String(rawState.active_room_id || 'room-general'),
      messages: Array.isArray(rawState.messages) ? rawState.messages.slice() : [],
      rooms: {},
      edges: Array.isArray(rawState.edges) ? rawState.edges.slice() : [],
      proposals: Array.isArray(rawState.proposals) ? rawState.proposals.slice() : [],
      pinned_seqs: Array.isArray(rawState.pinned_seqs)
        ? Array.from(new Set(rawState.pinned_seqs.map(Number).filter(Number.isFinite)))
        : [],
      context_floor_seq: Math.max(0, Number(rawState.context_floor_seq) || 0),
      chat_clear_history: Array.isArray(rawState.chat_clear_history)
        ? rawState.chat_clear_history.filter(Boolean).slice(-100).map(ev => ({
            epoch: Number.isFinite(Number(ev.epoch)) ? Number(ev.epoch) : 0,
            floor_seq: Math.max(0, Number(ev.floor_seq) || 0),
            cleared_at: String(ev.cleared_at || nowIso()),
            room_id: String(ev.room_id || 'room-general'),
            archived_count: Math.max(0, Number(ev.archived_count) || 0)
          }))
        : [],
      trace_log: Array.isArray(rawState.trace_log)
        ? rawState.trace_log.filter(Boolean).slice(-MAX_STATE_TRACE_ENTRIES).map(t => ({
            id: String(t.id || makeId('trace')),
            ts: String(t.ts || nowIso()),
            kind: String(t.kind || 'event'),
            ok: Boolean(t.ok),
            code: String(t.code || (t.ok ? 'OK' : 'ERR_UNKNOWN')),
            summary: String(t.summary || ''),
            active_room_id: t.active_room_id ? String(t.active_room_id) : null,
            details: (t.details && typeof t.details === 'object') ? cloneJson(t.details) : {}
          }))
        : [],
      updated_at: rawState.updated_at || nowIso()
    };

    const incomingRooms = Array.isArray(rawState.rooms)
      ? rawState.rooms.reduce((acc, r) => { if (r && r.id) acc[r.id] = r; return acc; }, {})
      : (rawState.rooms && typeof rawState.rooms === 'object' ? rawState.rooms : {});

    state.rooms['room-general'] = normalizeRoom(incomingRooms['room-general'] || base.rooms['room-general'], 'room-general');
    state.rooms['room-method-scientific'] = normalizeRoom(incomingRooms['room-method-scientific'] || base.rooms['room-method-scientific'], 'room-method-scientific');
    state.rooms['room-method-ste-rulebook'] = normalizeRoom(incomingRooms['room-method-ste-rulebook'] || base.rooms['room-method-ste-rulebook'], 'room-method-ste-rulebook');

    for (const [rid, r] of Object.entries(incomingRooms)) {
      if (!r || !rid) continue;
      state.rooms[rid] = normalizeRoom(r, rid);
    }

    const incomingProjects = (rawState.projects && typeof rawState.projects === 'object' && !Array.isArray(rawState.projects))
      ? rawState.projects
      : {};
    const projTs = nowIso();
    for (const [pidKey, pVal] of Object.entries(incomingProjects)) {
      if (!pVal || typeof pVal !== 'object') continue;
      const pid = String(pVal.id || pidKey || '').trim();
      if (!pid || pid === 'all' || pid === 'system') continue;
      state.projects[pid] = {
        id: pid,
        title: String(pVal.title || pid).trim() || pid,
        category: classifyProjectCategory(Object.assign({}, pVal, { id: pid })),
        archived: Boolean(pVal.archived),
        root_room_id: String(pVal.root_room_id || '').trim(),
        description: String(pVal.description || '').trim(),
        core_goal: String(pVal.core_goal || pVal.description || pVal.title || pid).trim(),
        output_blueprint: (pVal.output_blueprint && typeof pVal.output_blueprint === 'object') ? cloneJson(pVal.output_blueprint) : null,
        created_at: String(pVal.created_at || projTs),
        updated_at: String(pVal.updated_at || projTs)
      };
    }

    // Propagate project_id downward from ancestors when omitted on child rooms
    const resolveAncestorProject = (roomId) => {
      const seen = new Set();
      let cur = state.rooms[roomId];
      while (cur && !seen.has(cur.id)) {
        seen.add(cur.id);
        if (cur.project_id && cur.project_id !== 'system') return cur.project_id;
        cur = cur.parent_room_id ? state.rooms[cur.parent_room_id] : null;
      }
      return '';
    };
    for (const r of Object.values(state.rooms)) {
      if (!r || r.id === 'room-general' || r.id === 'room-method-scientific' || r.id === 'room-method-ste-rulebook') continue;
      if (!r.project_id) {
        const inherited = resolveAncestorProject(r.id);
        if (inherited) {
          r.project_id = inherited;
          r.yaml_spec = renderRoomYamlSpec(r);
        }
      }
    }

    if (state.active_project_id !== 'all' && !state.projects[state.active_project_id]) {
      state.active_project_id = 'all';
    }

    if (!state.rooms[state.active_room_id]) {
      state.active_room_id = 'room-general';
    }

    // Normalize messages & assign monotonic seq if missing
    state.messages.sort((a, b) => {
      const sa = Number(a && a.seq) || 0;
      const sb = Number(b && b.seq) || 0;
      if (sa !== sb) return sa - sb;
      return String((a && a.ts) || '').localeCompare(String((b && b.ts) || ''));
    });
    let nextSeq = 1;
    state.messages = state.messages.filter(Boolean).map(m => {
      const seq = Number(m.seq) > 0 ? Number(m.seq) : nextSeq;
      nextSeq = Math.max(nextSeq, seq + 1);
      return {
        id: String(m.id || makeId('msg')),
        seq,
        role: m.role === 'assistant' || m.role === 'system' ? m.role : 'user',
        text: String(m.text !== undefined ? m.text : ''),
        ts: String(m.ts || nowIso()),
        device_id: String(m.device_id || 'pc'),
        room_id: String(m.room_id || state.active_room_id || 'room-general'),
        linked_room_ids: Array.isArray(m.linked_room_ids) ? m.linked_room_ids.map(String) : [],
        viewport_snapshot: Array.isArray(m.viewport_snapshot) ? m.viewport_snapshot.map(Number).filter(Number.isFinite) : [],
        context_receipt: m.context_receipt || null,
        tool_name: m.tool_name ? String(m.tool_name).trim() || null : null,
        channel: m.channel ? String(m.channel).trim() : (m.device_id === 'mcp' ? 'mcp' : 'console')
      };
    });

    state.edges = state.edges.filter(e => e && e.source_id && e.target_id).map(e => {
      const normEdge = {
        id: String(e.id || makeId('edge')),
        source_id: String(e.source_id),
        target_id: String(e.target_id),
        type: VALID_EDGE_TYPES.has(e.type) ? e.type : 'BRIDGES_TO',
        salience_weight: Math.max(0, Math.min(1, Number(e.salience_weight ?? 0.6))),
        reason: String(e.reason || ''),
        status: e.status === 'approved' || e.status === 'declined' ? e.status : 'proposed',
        updated_at: String(e.updated_at || nowIso())
      };
      if (e.resolution_reason !== undefined && e.resolution_reason !== null && String(e.resolution_reason) !== '') {
        normEdge.resolution_reason = String(e.resolution_reason);
      }
      if (e.resolved_at !== undefined && e.resolved_at !== null && String(e.resolved_at) !== '') {
        normEdge.resolved_at = String(e.resolved_at);
      }
      return normEdge;
    });

    state.proposals = state.proposals.filter(p => p && p.id).map(p => ({
      id: String(p.id),
      kind: String(p.kind || 'LINK_EDGE'),
      title: String(p.title || 'Pending gatekeeper proposal'),
      detail: String(p.detail || ''),
      room_id: String(p.room_id || state.active_room_id),
      payload: p.payload || {},
      status: p.status === 'approved' || p.status === 'declined' ? p.status : 'pending',
      created_at: String(p.created_at || nowIso()),
      updated_at: String(p.updated_at || p.resolved_at || p.created_at || nowIso()),
      resolved_at: p.resolved_at ? String(p.resolved_at) : undefined,
      resolution_note: p.resolution_note ? String(p.resolution_note) : undefined
    }));

    enforceStaleSuppression(state);
    enforceSingleActiveZone(state);
    return state;
  }

  function getProjectScope(rawState, projectIdOpt) {
    const state = (rawState && rawState.rooms && !Array.isArray(rawState.rooms))
      ? rawState
      : ensureConsoleState(rawState);
    const rooms = getRoomsMap(state);
    const projects = (state.projects && typeof state.projects === 'object') ? state.projects : {};
    const requested = (projectIdOpt !== undefined && projectIdOpt !== null)
      ? String(projectIdOpt).trim()
      : String(state.active_project_id || 'all').trim();
    const pid = requested || 'all';
    if (pid === 'all' || !projects[pid]) {
      return {
        project_id: 'all',
        is_all: true,
        project: null,
        room_ids: new Set(Object.keys(rooms))
      };
    }
    const proj = projects[pid];
    const roomIds = new Set();
    const reachesRoot = (roomId) => {
      if (!proj.root_room_id) return false;
      const seen = new Set();
      let cur = rooms[roomId];
      while (cur && !seen.has(cur.id)) {
        if (cur.id === proj.root_room_id) return true;
        seen.add(cur.id);
        cur = cur.parent_room_id ? rooms[cur.parent_room_id] : null;
      }
      return false;
    };
    for (const r of Object.values(rooms)) {
      if (!r) continue;
      if (r.project_id === pid || (proj.root_room_id && r.id === proj.root_room_id) || reachesRoot(r.id)) {
        roomIds.add(r.id);
      }
    }
    return {
      project_id: pid,
      is_all: false,
      project: proj,
      room_ids: roomIds
    };
  }

  const PROJECT_CATEGORY_ORDER = { active: 0, reference: 1, archive: 2, benchmark: 3 };
  const VALID_PROJECT_CATEGORIES = new Set(Object.keys(PROJECT_CATEGORY_ORDER));

  function classifyProjectCategory(proj) {
    if (!proj || typeof proj !== 'object') return 'active';
    const explicit = String(proj.category || '').trim().toLowerCase();
    if (VALID_PROJECT_CATEGORIES.has(explicit)) return explicit;
    const id = String(proj.id || '');
    const title = String(proj.title || '');
    if (id === 'proj-benchmark-sandbox' || /^proj-ef-/i.test(id) || /benchmark/i.test(title)) {
      return 'benchmark';
    }
    if (/legacy|archive/i.test(id) || /legacy|archive/i.test(title) || Boolean(proj.archived)) {
      return 'archive';
    }
    if (/showcase|demo|template/i.test(id) || /showcase/i.test(title)) {
      return 'reference';
    }
    return 'active';
  }

  function list_projects(rawState) {
    const state = (rawState && rawState.rooms && !Array.isArray(rawState.rooms))
      ? rawState
      : ensureConsoleState(rawState);
    const projects = (state.projects && typeof state.projects === 'object') ? state.projects : {};
    const activePid = String(state.active_project_id || 'all');
    const items = Object.values(projects).map(proj => {
      const pull = computeCompletionPull(state, { project_id: proj.id });
      const scope = getProjectScope(state, proj.id);
      const category = classifyProjectCategory(proj);
      return {
        id: proj.id,
        title: proj.title,
        category,
        archived: Boolean(proj.archived),
        root_room_id: proj.root_room_id,
        description: proj.description || '',
        room_count: scope.room_ids.size,
        blocker_count: pull.blocker_count,
        verified_count: pull.verified_count,
        total_topics: pull.total_topics,
        is_active: activePid === proj.id,
        updated_at: proj.updated_at
      };
    });
    items.sort((a, b) => {
      const ra = Object.prototype.hasOwnProperty.call(PROJECT_CATEGORY_ORDER, a.category) ? PROJECT_CATEGORY_ORDER[a.category] : 99;
      const rb = Object.prototype.hasOwnProperty.call(PROJECT_CATEGORY_ORDER, b.category) ? PROJECT_CATEGORY_ORDER[b.category] : 99;
      if (ra !== rb) return ra - rb;
      return String(a.title || a.id).localeCompare(String(b.title || b.id));
    });
    return {
      ok: true,
      active_project_id: activePid,
      projects: items
    };
  }

  function create_project(state, opts = {}) {
    const rooms = getRoomsMap(state);
    if (!state.projects || typeof state.projects !== 'object') state.projects = {};
    const title = String((opts && opts.title) || '').trim();
    const reason = String((opts && opts.reason) || '').trim();
    if (!title) {
      return makeEngineError(ERROR_CODES.ERR_INVALID_ACTION, 'Project title is required.');
    }
    if (!reason) {
      return makeEngineError(ERROR_CODES.ERR_REASON_REQUIRED, `Project "${title}" requires a non-empty reason.`);
    }
    const ts = nowIso();
    let pid = String((opts && opts.id) || `proj-${slugify(title)}`).trim();
    if (!opts.id && state.projects[pid]) {
      pid = `${pid}-${Math.random().toString(36).slice(2, 5)}`;
    }
    let rootRoomId = String((opts && opts.root_room_id) || '').trim();
    if (rootRoomId && rooms[rootRoomId]) {
      rooms[rootRoomId].project_id = pid;
      rooms[rootRoomId].yaml_spec = renderRoomYamlSpec(rooms[rootRoomId]);
      rooms[rootRoomId].updated_at = ts;
    } else {
      const created = create_fractal_room(state, {
        title,
        subject: String((opts && opts.description) || reason),
        body: String((opts && opts.body) || ''),
        parent_room_id: 'room-general',
        derived_from_id: 'room-general',
        reason,
        project_id: pid,
        enter: false
      });
      if (!created || !created.ok) return created;
      rootRoomId = created.room.id;
    }

    if (Array.isArray(state.deleted_project_ids)) {
      state.deleted_project_ids = state.deleted_project_ids.filter(id => id !== pid);
    }
    state.projects[pid] = {
      id: pid,
      title,
      category: classifyProjectCategory({ id: pid, title, category: opts && opts.category }),
      archived: false,
      root_room_id: rootRoomId,
      description: String((opts && opts.description) || reason).trim(),
      core_goal: String((opts && opts.core_goal) || (opts && opts.description) || reason || title).trim(),
      created_at: ts,
      updated_at: ts
    };
    if (opts.switch_to !== false) {
      state.active_project_id = pid;
      if (rooms[rootRoomId] && rooms[rootRoomId].state !== 'STALE') {
        enter_room(state, rootRoomId);
      }
    }
    state.updated_at = ts;
    appendTraceEntry(state, {
      kind: 'create_project',
      ok: true,
      code: 'OK',
      summary: `Created project "${title}" (${pid})`,
      active_room_id: state.active_room_id,
      details: { project_id: pid, root_room_id: rootRoomId }
    });
    return {
      ok: true,
      project: cloneJson(state.projects[pid]),
      active_project_id: state.active_project_id,
      active_room_id: state.active_room_id
    };
  }

  function switch_project(state, projectId, opts = {}) {
    const rooms = getRoomsMap(state);
    const pid = String(projectId || '').trim();
    if (!pid) {
      return makeEngineError(ERROR_CODES.ERR_INVALID_ACTION, 'project_id is required.');
    }
    const prevProjectId = state.active_project_id;
    const clearOnSwitch = opts && opts.clear_context !== false && prevProjectId !== pid;
    const ts = nowIso();
    if (pid === 'all') {
      state.active_project_id = 'all';
      if (!rooms[state.active_room_id]) enter_room(state, 'room-general', { clear_context: clearOnSwitch });
      else if (clearOnSwitch) clear_context_window(state, { silent_trace: true });
      state.updated_at = ts;
      return {
        ok: true,
        active_project_id: 'all',
        active_room_id: state.active_room_id,
        context_floor_seq: state.context_floor_seq || 0,
        clean_slate_brief: formatCleanSlateBrief(state, state.active_room_id),
        project: null,
        completion_pull: computeCompletionPull(state)
      };
    }
    const proj = state.projects && state.projects[pid];
    if (!proj) {
      return makeEngineError(ERROR_CODES.ERR_ROOM_NOT_FOUND, `Project "${pid}" not found.`);
    }
    state.active_project_id = pid;
    const scope = getProjectScope(state, pid);
    let targetRoomId = proj.root_room_id && rooms[proj.root_room_id] && rooms[proj.root_room_id].state !== 'STALE'
      ? proj.root_room_id
      : '';
    if (!targetRoomId) {
      const firstScoped = Array.from(scope.room_ids).find(rid => rooms[rid] && rooms[rid].state !== 'STALE');
      targetRoomId = firstScoped || 'room-general';
    }
    if (targetRoomId && rooms[targetRoomId] && rooms[targetRoomId].state !== 'STALE') {
      if (state.active_room_id === targetRoomId && clearOnSwitch) {
        clear_context_window(state, { silent_trace: true });
      }
      enter_room(state, targetRoomId, { clear_context: clearOnSwitch });
    } else if (clearOnSwitch) {
      clear_context_window(state, { silent_trace: true });
    }
    state.updated_at = ts;
    appendTraceEntry(state, {
      kind: 'switch_project',
      ok: true,
      code: 'OK',
      summary: `Switched workspace to project "${proj.title}" (${pid})`,
      active_room_id: state.active_room_id,
      details: { project_id: pid, root_room_id: targetRoomId }
    });
    return {
      ok: true,
      active_project_id: state.active_project_id,
      active_room_id: state.active_room_id,
      project: cloneJson(proj),
      completion_pull: computeCompletionPull(state)
    };
  }

  // INV_1: Cardinality(Active_Zone) <= 1 Primary Room
  function enforceSingleActiveZone(state) {
    const rooms = getRoomsMap(state);
    const activeId = state.active_room_id;
    for (const room of Object.values(rooms)) {
      if (!room) continue;
      if (room.id === activeId && room.state !== 'STALE' && room.state !== 'VERIFIED_COLLAPSED' && room.state !== 'CONTESTED') {
        room.state = 'ACTIVE_ZONE';
      } else if (room.state === 'ACTIVE_ZONE' && room.id !== activeId) {
        room.state = room.message_seqs.length > 0 || room.premises.length > 0 ? 'BELIEVED' : 'DORMANT';
      }
    }
  }

  // INV_3: If Edge(A, B) == SUPERSEDES (approved), then State(B) = STALE and salience = 0
  function enforceStaleSuppression(state) {
    const rooms = getRoomsMap(state);
    for (const edge of state.edges || []) {
      if (edge.type === 'SUPERSEDES' && edge.status === 'approved') {
        const target = rooms[edge.target_id];
        if (target) {
          target.state = 'STALE';
          target.salience_base = 0;
        }
      }
    }
  }

  function appendMessage(state, msgInput) {
    const rooms = getRoomsMap(state);
    const maxSeq = state.messages.reduce((mx, m) => Math.max(mx, Number(m.seq) || 0), 0);
    const seq = maxSeq + 1;
    const roomId = (msgInput.room_id && rooms[msgInput.room_id])
      ? msgInput.room_id
      : (state.active_room_id && rooms[state.active_room_id] ? state.active_room_id : 'room-general');

    const msg = {
      id: String(msgInput.id || makeId('msg')),
      seq,
      role: msgInput.role === 'assistant' || msgInput.role === 'system' ? msgInput.role : 'user',
      text: String(msgInput.text !== undefined ? msgInput.text : ''),
      ts: String(msgInput.ts || nowIso()),
      device_id: String(msgInput.device_id || 'pc'),
      room_id: roomId,
      linked_room_ids: Array.isArray(msgInput.linked_room_ids) ? msgInput.linked_room_ids.map(String) : [],
      viewport_snapshot: Array.isArray(msgInput.viewport_snapshot)
        ? Array.from(new Set(msgInput.viewport_snapshot.map(Number).filter(Number.isFinite)))
        : [],
      context_receipt: msgInput.context_receipt || null,
      tool_name: msgInput.tool_name ? String(msgInput.tool_name).trim() || null : null,
      channel: msgInput.channel ? String(msgInput.channel).trim() : (msgInput.device_id === 'mcp' ? 'mcp' : 'console')
    };

    state.messages.push(msg);
    const room = rooms[roomId];
    if (room) {
      if (!room.message_seqs.includes(seq)) room.message_seqs.push(seq);
      if (msgInput.preserve_room_body !== true) {
        const tag = msg.role === 'user' ? 'User' : 'Penny';
        const line = `[#${seq} ${tag}] ${msg.text}`;
        room.body = room.body ? `${room.body}\n${line}` : line;
        room.token_est = estimateTokens(room.body);
      }
      room.updated_at = msg.ts;
    }
    state.updated_at = msg.ts;
    return msg;
  }

  function getAdjacentEdges(state, roomIdsSet) {
    const out = [];
    for (const e of state.edges || []) {
      if (e.status === 'declined') continue;
      if (roomIdsSet.has(e.source_id) || roomIdsSet.has(e.target_id)) {
        out.push(e);
      }
    }
    return out;
  }

  function computeVisibilityGradient(state, opts = {}) {
    enforceStaleSuppression(state);
    const rooms = getRoomsMap(state);
    const scope = getProjectScope(state, opts.project_id);
    const scopedMethodAllowed = new Set();
    if (!scope.is_all) {
      for (const edge of (state.edges || [])) {
        if (!edge || edge.status === 'declined') continue;
        if ((scope.room_ids.has(edge.source_id) && edge.target_id === 'room-method-scientific') ||
            (scope.room_ids.has(edge.target_id) && edge.source_id === 'room-method-scientific')) {
          scopedMethodAllowed.add('room-method-scientific');
        }
        if ((scope.room_ids.has(edge.source_id) && edge.target_id === 'room-method-ste-rulebook') ||
            (scope.room_ids.has(edge.target_id) && edge.source_id === 'room-method-ste-rulebook')) {
          scopedMethodAllowed.add('room-method-ste-rulebook');
        }
      }
    }
    const preActiveId = (opts.activeRoomId && rooms[opts.activeRoomId])
      ? opts.activeRoomId
      : (state.active_room_id || 'room-general');
    const preActiveRoom = rooms[preActiveId];
    const queryMentionsFormal = /\b(?:ste|rulebook|lean|proof|formal|syntax|invariant|sorry|admit)\b/i.test(String(opts.userMessage || ''));
    const activeHasProofFailure = Boolean(preActiveRoom && preActiveRoom.last_lean_attempt && preActiveRoom.last_lean_attempt.ok === false);
    if (rooms['room-method-ste-rulebook'] && (activeHasProofFailure || queryMentionsFormal || preActiveId === 'room-method-ste-rulebook')) {
      scopedMethodAllowed.add('room-method-ste-rulebook');
    }
    const isRoomInScope = (rid) => scope.is_all || scope.room_ids.has(rid) || scopedMethodAllowed.has(rid);

    const activeRoomId = (opts.activeRoomId && rooms[opts.activeRoomId])
      ? opts.activeRoomId
      : (state.active_room_id || 'room-general');
    const recentTailCount = Number.isFinite(Number(opts.recentTailCount)) ? Number(opts.recentTailCount) : RECENT_TAIL_COUNT;
    const viewportSeqs = new Set((opts.viewportMessageSeqs || []).map(Number).filter(Number.isFinite));
    const pinnedSeqs = new Set([...(state.pinned_seqs || []), ...(opts.pinnedSeqs || [])].map(Number).filter(Number.isFinite));
    const userQuery = String(opts.userMessage || '');

    const contextFloorSeq = Math.max(0, Number(state.context_floor_seq) || 0);
    const scopedMsgs = scope.is_all
      ? state.messages
      : state.messages.filter(m => m && isRoomInScope(m.room_id));
    const activeTailCandidates = contextFloorSeq > 0
      ? scopedMsgs.filter(m => Number(m.seq || 0) > contextFloorSeq && m.room_id === activeRoomId)
      : scopedMsgs;
    const totalTailCandidates = activeTailCandidates.length;
    const tailStartIdx = Math.max(0, totalTailCandidates - recentTailCount);
    const tailSeqs = new Set(activeTailCandidates.slice(tailStartIdx).map(m => m.seq));

    const viewportBoostedRooms = new Set();
    const msgWeights = {};
    const viewportBoostedSeqs = [];

    for (const m of scopedMsgs) {
      const isTail = tailSeqs.has(m.seq);
      const isViewport = viewportSeqs.has(m.seq);
      const isPinned = pinnedSeqs.has(m.seq);
      if (isViewport && !isTail) viewportBoostedSeqs.push(m.seq);
      if (isViewport || isPinned) {
        msgWeights[m.seq] = 1.0;
        if (m.room_id && rooms[m.room_id] && isRoomInScope(m.room_id)) viewportBoostedRooms.add(m.room_id);
        for (const lr of (m.linked_room_ids || [])) {
          if (rooms[lr] && isRoomInScope(lr)) viewportBoostedRooms.add(lr);
        }
      } else if (isTail) {
        msgWeights[m.seq] = 1.0;
      } else {
        msgWeights[m.seq] = 0.0;
      }
    }

    // Seed focus rooms: activeRoomId + any rooms pulled into foreground by human scrolling
    const focusRooms = new Set([activeRoomId, ...viewportBoostedRooms].filter(id => rooms[id]));
    const roomEntries = {};

    for (const room of Object.values(rooms)) {
      if (!isRoomInScope(room.id) && room.id !== activeRoomId) continue;
      let weight = 0.1; // Level-1 Rune baseline (INV_2)
      let tier = 'RUNE';
      let reason = 'dormant_rune';

      if (room.state === 'STALE' && !viewportBoostedRooms.has(room.id)) {
        weight = 0.0;
        tier = 'FADED';
        reason = 'inv3_stale_suppressed';
      } else if (room.id === activeRoomId) {
        weight = 1.0;
        tier = 'FULL';
        reason = 'active_zone_room';
      } else if (viewportBoostedRooms.has(room.id)) {
        weight = 1.0;
        tier = 'FULL';
        reason = 'viewport_scroll_pulled';
      }

      roomEntries[room.id] = { id: room.id, weight, tier, reason };
    }

    // 1-hop Web traversal from focus rooms
    const adjacent = getAdjacentEdges(state, focusRooms);
    for (const edge of adjacent) {
      const otherId = focusRooms.has(edge.source_id) ? edge.target_id : edge.source_id;
      const other = rooms[otherId];
      if (!other || !roomEntries[otherId]) continue;
      if (other.state === 'STALE' && !viewportBoostedRooms.has(otherId)) continue;

      const cur = roomEntries[otherId];
      if (edge.type === 'CONTRADICTS' || other.state === 'CONTESTED') {
        if (cur.weight < 0.95) {
          cur.weight = 0.95;
          cur.tier = 'FULL';
          cur.reason = 'contradiction_activation';
        }
      } else if (edge.type === 'SUPPORTS' || edge.type === 'BRIDGES_TO' || edge.type === 'DERIVED_FROM') {
        const w = Math.max(0.45, Math.min(0.7, Number(edge.salience_weight || 0.55)));
        if (cur.weight < w) {
          cur.weight = w;
          cur.tier = 'DIM';
          cur.reason = `one_hop_${edge.type.toLowerCase()}`;
        }
      }
    }

    // Promote Formal STE Rulebook to DIM when active room has a failed proof attempt or query mentions STE/Lean/proofs
    if (roomEntries['room-method-ste-rulebook'] && roomEntries['room-method-ste-rulebook'].tier !== 'FULL' && (activeHasProofFailure || queryMentionsFormal)) {
      const rbEntry = roomEntries['room-method-ste-rulebook'];
      if (rbEntry.weight < 0.65) {
        rbEntry.weight = 0.65;
        rbEntry.tier = 'DIM';
        rbEntry.reason = activeHasProofFailure ? 'proof_failure_guidance' : 'formal_query_reference';
      }
    }

    // Keyword overlap promotion for dormant rooms (up to top 3 -> DIM)
    if (userQuery.trim()) {
      const scored = [];
      for (const room of Object.values(rooms)) {
        if (!isRoomInScope(room.id) || room.state === 'STALE') continue;
        const entry = roomEntries[room.id];
        if (!entry || entry.tier === 'FULL') continue;
        const score = computeTokenOverlapScore(userQuery, `${room.title} ${room.subject} ${room.premises.join(' ')}`);
        if (score >= 0.2) scored.push({ id: room.id, score });
      }
      scored.sort((a, b) => b.score - a.score);
      for (const hit of scored.slice(0, 3)) {
        const entry = roomEntries[hit.id];
        const w = Math.min(0.68, 0.45 + hit.score * 0.25);
        if (entry.weight < w) {
          entry.weight = Number(w.toFixed(2));
          entry.tier = 'DIM';
          entry.reason = 'query_overlap';
        }
      }
    }

    // Any CONTESTED room directly relevant to current project stays visible
    for (const room of Object.values(rooms)) {
      if (!isRoomInScope(room.id)) continue;
      if (room.state === 'CONTESTED' && roomEntries[room.id] && roomEntries[room.id].weight < 0.85) {
        roomEntries[room.id].weight = 0.85;
        roomEntries[room.id].tier = 'FULL';
        roomEntries[room.id].reason = 'contested_room';
      }
    }

    return {
      project_id: scope.project_id,
      active_room_id: activeRoomId,
      context_floor_seq: contextFloorSeq,
      tail_seqs: Array.from(tailSeqs).sort((a, b) => a - b),
      viewport_boosted_seqs: viewportBoostedSeqs.sort((a, b) => a - b),
      viewport_boosted_rooms: Array.from(viewportBoostedRooms),
      msg_weights: msgWeights,
      rooms: roomEntries
    };
  }

  function assembleZonePromptPayload(state, opts = {}) {
    const rooms = getRoomsMap(state);
    const scope = getProjectScope(state, opts.project_id);
    const maxZoneTokens = Number.isFinite(Number(opts.maxZoneTokens)) ? Number(opts.maxZoneTokens) : MAX_ZONE_TOKENS;
    const gradient = computeVisibilityGradient(state, opts);

    const systemInstruction = [
      'You are Penny, an infinite-context AI engineering and thinking partner powered by the Exocortex Four Pillars architecture.',
      'Style rule (ASD-STE100): Reply in clear, direct, everyday Plain English. No conversational filler.',
      'Context rule: The user sees an infinite scrolling chat history. When the user scrolls up, the Gatekeeper pulls those older visible messages and their Rooms back into your immediate Zone.',
      'If a "[VIEWPORT PULLED INTO ZONE]" section is present, explicitly use those scrolled-up messages as active context.',
      'If a room is CONTESTED or has a CONTRADICTS edge, focus directly on resolving that friction rather than summarizing settled history.',
      'Completion pull rule: When the user asks what is next/blocking or drifts, steer them toward the #1 item in [COMPLETION PULL — TOP BLOCKERS] until blockers reach 0.',
      'YAML & Lean rule: Every active room YAML Spec is always visible in your Zone. Raw Lean 4 code is hidden from passive vision and only fetched via inspect_room_lean; both YAML and Lean may only be modified via mutate_room_spec_and_lean, which verifies immediately. If a "Last Lean 4 Attempt: REJECTED" line is present in the Active Zone, explain that exact compiler error directly.',
      'Locked Lean Column rule: Chat AI can edit ONLY core_goal, node_goal, intention, belief, and ste_spec (via penny_update_node_columns or update_ste_column). Never write or edit raw lean_code directly; the isolated deterministic STE-to-Lean compiler owns the Lean column to prevent proof-cheating.',
      '6-Metric Emotion Comparator rule: Route attention deterministically by quadrant (X = Human & Goal Alignment, Y = Structural & Proof Rigor): BOTTOM_RIGHT (High X, Low Y) = Penny fixes logic/I/O; TOP_LEFT (Low X, High Y) = Human clarifies intention/grounding; BOTTOM_LEFT = stay in Zone; TOP_RIGHT = ready to collapse. Track Belief Persistence % and Entropy % to prevent silent drift.',
      'Formal STE rule: Prefer writing formal specs in Formal STE (ENUM, INPUT, OUTPUT, DEFAULT, WHEN <cond> THEN <out> MUST BE <val>, FORBID <out> WHEN <cond>, NEVER <cond>, ALWAYS <expr>, REQUIRE <cond> FOR <out> IS <val>, INVARIANT <name> : <expr>). The deterministic compiler checks contradictions in split-second time and compiles Formal STE directly to verified zero-sorry Lean 4 proofs and verified-by-construction JS. Read room-method-ste-rulebook (penny_get_ste_rulebook / penny_enter_room) for exact syntax, Lean 4 mappings, and how to fix proof errors.',
      'Smart entailment routing rule: Use penny_check_entailment ONLY for crisp propositional/deductive rule chains; non-monotonic defaults ("usually"/"typically"/"unless"/"exception") and abductive hypotheses are deterministically gated to Peircean abduction + SUPERSEDES retraction.',
      'Lossless memory rule: Keep raw source/session text verbatim in room bodies and overlay STALE/SUPERSEDES markers ONLY for knowledge-update state changes — never on static multi-session counting/aggregation questions.',
      'Runtime honesty rule: Never claim a Lean 4 proof compiled or passed unless a verified lean_verification receipt (backend: lean4, exit_code: 0) is explicitly present in context. Never claim an implementation is 100% formally accurate unless formal_certificate.accuracy_100_certified is true. Never claim you updated a room\'s rules or logic_contract unless you include those exact fields in your JSON response. Never invent unseen metrics such as logic_blockers.',
      'Return JSON when possible: {"reply":"your helpful response","suggested_room_title":"short 2-5 word topic title if a distinct topic emerged else empty","room_subject":"<=40 word plain-English summary of current topic if updated","key_premise":"1 crisp factual rule/decision stated by user if any","rules_to_add":[{"directive":"...","reason":"..."}],"logic_contract":null or {"if_inputs":[...],"do_action":"...","then_outputs":[...]},"contradiction":null or {"target_room_id":"...","reason":"..."}}.'
    ].join('\n');

    let usedTokens = estimateTokens(systemInstruction);
    const sections = [];

    const userReserve = opts.userMessage
      ? Math.min(Math.floor(maxZoneTokens * 0.25), estimateTokens(String(opts.userMessage)) + 16)
      : 0;
    const sectionBudget = Math.max(120, maxZoneTokens - userReserve);

    const tryPushSection = (header, lines) => {
      if (!lines || !lines.length) return [];
      const accepted = [];
      let block = `${header}\n`;
      const headerTok = estimateTokens(block);
      if (usedTokens + headerTok >= sectionBudget) return [];
      usedTokens += headerTok;

      for (const line of lines) {
        const lineStr = String(line || '');
        const tok = estimateTokens(lineStr + '\n');
        if (usedTokens + tok <= sectionBudget) {
          block += lineStr + '\n';
          usedTokens += tok;
          accepted.push(lineStr);
        } else {
          // Allow partial fit if at least 40 tokens remain and nothing accepted yet
          const avail = sectionBudget - usedTokens;
          if (!accepted.length && avail >= 40) {
            const clipped = clampTextTokens(lineStr, avail - 4);
            block += clipped + '\n';
            usedTokens += estimateTokens(clipped + '\n');
            accepted.push(clipped);
          }
          break;
        }
      }
      if (accepted.length) sections.push(block.trimEnd());
      return accepted;
    };

    // Priority 1: Viewport-Scrolled Older Messages (Foreground Pull)
    const scopedMessages = scope.is_all
      ? state.messages
      : state.messages.filter(m => m && (scope.room_ids.has(m.room_id) || m.room_id === state.active_room_id));
    const viewportMsgs = scopedMessages.filter(m => gradient.viewport_boosted_seqs.includes(m.seq) || (state.pinned_seqs || []).includes(m.seq));
    if (viewportMsgs.length) {
      const lines = viewportMsgs.map(m => `[#${m.seq} ${m.role.toUpperCase()} | room:${m.room_id}] ${m.text}`);
      tryPushSection('=== [VIEWPORT PULLED INTO ZONE (User Scrolled Up / Pinned)] ===', lines);
    }

    // Priority 2: Full-Visibility Rooms (Active Zone + Viewport Rooms + Contradictions)
    const fullRoomEntries = Object.values(gradient.rooms)
      .filter(r => r.tier === 'FULL')
      .sort((a, b) => b.weight - a.weight);
    const includedFullRoomIds = [];
    if (fullRoomEntries.length) {
      const lines = [];
      for (const re of fullRoomEntries) {
        const r = rooms[re.id];
        if (!r) continue;
        includedFullRoomIds.push(r.id);
        const bodySnippet = r.body ? clampTextTokens(r.body, 420) : '(empty body)';
        const premisesLine = r.premises.length ? `Premises: ${r.premises.slice(-6).join(' | ')}` : '';
        const leanLine = (r.lean_verification && r.lean_verification.status === 'VERIFIED')
          ? `Lean4: VERIFIED (backend: ${r.lean_verification.backend || 'lean4'}, exit_code: ${Number(r.lean_verification.exit_code || 0)})`
          : '';
        const attempt = r.last_lean_attempt;
        let attemptLine = '';
        if (attempt && attempt.ok === false) {
          const fb = attempt.feedback || buildFormalProofFeedback({
            code: attempt.code,
            error: attempt.error,
            diagnostics: attempt.diagnostics,
            exit_code: attempt.exit_code
          }, { stage: attempt.stage || 'lean4' });
          const hintsStr = Array.isArray(fb.ai_fix_hints) && fb.ai_fix_hints.length
            ? ` | Fix: ${fb.ai_fix_hints.slice(0, 3).join(' ')}`
            : '';
          const diagStr = Array.isArray(attempt.diagnostics) && attempt.diagnostics.length
            ? ` | Diagnostics: ${attempt.diagnostics.slice(0, 3).join(' ; ')}`
            : '';
          attemptLine = `Last Lean 4 Attempt: REJECTED [${fb.category}] (${attempt.code || 'ERR_LEAN_COMPILE_FAIL'}, exit=${attempt.exit_code ?? 'null'}): ${fb.plain_english || attempt.error || 'Compilation failed'}${diagStr}${hintsStr} | Rulebook: room-method-ste-rulebook`;
        }
        const yamlBlock = renderRoomYamlSpec(r).split('\n').map(ln => `    ${ln}`).join('\n');
        lines.push(`• Room [${r.id}] "${r.title}" (${r.state}, w=${re.weight}, reason=${re.reason})\n  Subject: ${r.subject}\n  YAML Spec:\n${yamlBlock}\n  ${premisesLine ? premisesLine + '\n  ' : ''}${leanLine ? leanLine + '\n  ' : ''}${attemptLine ? attemptLine + '\n  ' : ''}Body:\n  ${bodySnippet}`);
      }
      tryPushSection('=== [ACTIVE ZONE & CONTRADICTION ROOMS (Visibility 0.95-1.0)] ===', lines);
    }

    // Priority 3: Recent Tail Conversation Turns (respects context_floor_seq clean-slate boundary)
    const recentTailCount = Number.isFinite(Number(opts.recentTailCount)) ? Number(opts.recentTailCount) : RECENT_TAIL_COUNT;
    const tailSet = new Set(gradient.tail_seqs || []);
    const tailMsgs = scopedMessages
      .filter(m => tailSet.has(m.seq) && !gradient.viewport_boosted_seqs.includes(m.seq) && !(state.pinned_seqs || []).includes(m.seq))
      .slice(-recentTailCount);
    if (tailMsgs.length) {
      const lines = tailMsgs.map(m => `[#${m.seq} ${m.role.toUpperCase()} | room:${m.room_id}] ${m.text}`);
      tryPushSection('=== [RECENT CONVERSATION TAIL] ===', lines);
    }

    // Priority 4: Dim Background 1-Hop & Topic Matches (Level-2 Subject Only)
    const dimEntries = Object.values(gradient.rooms)
      .filter(r => r.tier === 'DIM')
      .sort((a, b) => b.weight - a.weight);
    const includedDimRoomIds = [];
    if (dimEntries.length) {
      const lines = [];
      for (const re of dimEntries) {
        const r = rooms[re.id];
        if (!r) continue;
        includedDimRoomIds.push(r.id);
        lines.push(`• [${r.id}] "${r.title}" (${r.state}, w=${re.weight}): ${clampTextTokens(r.subject, 50)}`);
      }
      tryPushSection('=== [DIM BACKGROUND ROOMS (Level-2 Subject Only)] ===', lines);
    }

    // Priority 5: Level-1 Symbolic Runes (Zero Blind Loading INV_2)
    const runeEntries = Object.values(gradient.rooms).filter(r => r.tier === 'RUNE');
    if (runeEntries.length) {
      const lines = runeEntries.slice(0, 20).map(re => {
        const r = rooms[re.id];
        return r ? `- [${r.id}] ${r.title} (${r.state})` : '';
      }).filter(Boolean);
      tryPushSection('=== [DORMANT ROOM RUNES (Level-1 Titles Only, Zero Blind Loading)] ===', lines);
    }

    // Priority 6: Pending Proposals, Completion Pull & Latest User Input
    const pendingProps = (state.proposals || []).filter(p => p.status === 'pending' && (scope.is_all || scope.room_ids.has(p.room_id)));
    if (pendingProps.length) {
      const lines = pendingProps.slice(0, 4).map(p => `- [${p.id}] ${p.kind}: ${p.title} (${p.detail})`);
      tryPushSection('=== [PENDING GATEKEEPER PROPOSALS (Awaiting Human Gate)] ===', lines);
    }

    const pull = computeCompletionPull(state, { project_id: opts.project_id });
    if (pull.top_blocker && pull.top_blocker.score >= 5) {
      const topLines = pull.ranked
        .filter(item => item.score >= 5)
        .slice(0, 3)
        .map(item => {
          const tierTag = item.is_foundation ? ' · FOUNDATION' : (item.elevated_by_blast_radius ? ' · CRITICAL BLAST' : '');
          return `• [${item.score}/10 ${item.label}${tierTag}] "${item.title}" (${item.room_id}) — ${item.reason}`;
        });
      topLines.push(`Progress: ${pull.verified_count}/${Math.max(1, pull.total_topics)} verified (${pull.completion_pct}%) · ${pull.blocker_count} blocker(s)`);
      tryPushSection('=== [COMPLETION PULL — TOP BLOCKERS] ===', topLines);
    }

    const activeDiag = (state.active_room_id && rooms[state.active_room_id] && rooms[state.active_room_id].state !== 'STALE')
      ? computeRoomDiagnostics(state, state.active_room_id)
      : null;
    const focusPlan = filterAndArrangeFocus(state, { project_id: opts.project_id, sort_by: 'focus_priority' });
    if (activeDiag || (focusPlan.items && focusPlan.items.length)) {
      const diagLines = [];
      if (activeDiag) {
        const m = activeDiag.metrics;
        diagLines.push(`Active "${activeDiag.title}": X=${activeDiag.x_alignment_pct}% Y=${activeDiag.y_rigor_pct}% [${activeDiag.quadrant} -> ${activeDiag.owner}] Belief=${activeDiag.belief_persistence_pct}% Entropy=${activeDiag.entropy_pct}%`);
        diagLines.push(`6-Metrics: Sem=${m.semantic_fidelity_pct}% Lean=${m.formal_proof_health_pct}% In=${m.input_binding_pct}% Out=${m.output_conformance_pct}% Gnd=${m.constraint_grounding_pct}% Goal=${m.goal_gravity_pct}% | Lowest: ${activeDiag.lowest_metric.label} (${activeDiag.lowest_metric.value}%) -> ${activeDiag.lowest_metric.action}`);
        diagLines.push(`Extended: Blast=${activeDiag.blast_radius_pct}% UpRdy=${activeDiag.upstream_readiness_pct}% Fresh=${activeDiag.upstream_freshness_pct}% Human=${activeDiag.human_signoff_pct}% Conv=${activeDiag.convergence_pct}% Unc=${activeDiag.abductive_uncertainty_pct}% Churn=${activeDiag.churn_pct}% Split=${activeDiag.split_pressure_pct}% Build=${activeDiag.build_readiness_pct}%`);
      }
      if (focusPlan.summary && focusPlan.summary.lens_counts) {
        const lc = focusPlan.summary.lens_counts;
        diagLines.push(`Lenses: PennyReady=${lc.penny_ready} NeedsHuman=${lc.needs_human} Outdated=${lc.silently_outdated} Spinning=${lc.spinning_wheels} UnprovenCore=${lc.unproven_core}`);
      }
      if (focusPlan.items && focusPlan.items.length) {
        for (const it of focusPlan.items.slice(0, 3)) {
          diagLines.push(`• Focus [${it.owner} | ${it.quadrant} | Ent=${it.entropy_pct}% | Blast=${it.blast_radius_pct}%] "${it.title}" (${it.room_id})`);
        }
      }
      tryPushSection('=== [6-METRIC EMOTION COMPARATOR & FOCUS FILTER] ===', diagLines);
    }

    const completeness = analyzeOperationalCompleteness(state, { project_id: opts.project_id });
    if (completeness.missing_stages.length || completeness.missing_details.length) {
      const gapLines = [];
      for (const ms of completeness.missing_stages.slice(0, 3)) {
        gapLines.push(`• [MISSING STAGE: ${ms.label}] ${ms.reason} Next: ${ms.prompt_question}`);
      }
      for (const md of completeness.missing_details.slice(0, 3)) {
        gapLines.push(`• [${md.kind}] ${md.room_title || md.room_id || 'Project'}: ${md.detail}`);
      }
      gapLines.push(`Operational Completeness: ${completeness.completeness_score}% (${completeness.covered_stage_count}/${completeness.total_stages} lifecycle stages mapped)`);
      tryPushSection('=== [WHAT\'S NEXT / MISSING DETAILS] ===', gapLines);
    }

    if (opts.userMessage) {
      const remaining = Math.max(0, maxZoneTokens - usedTokens - 10);
      const rawUserLine = `User: ${String(opts.userMessage)}`;
      const userLine = (estimateTokens(rawUserLine) <= remaining || remaining === 0)
        ? rawUserLine
        : clampTextTokens(rawUserLine, remaining);
      sections.push(`=== [CURRENT USER MESSAGE] ===\n${userLine}`);
      usedTokens = Math.min(maxZoneTokens, usedTokens + estimateTokens(userLine) + 10);
    }

    const prompt = sections.join('\n\n');
    const activeMsgCount = tailMsgs.length + viewportMsgs.length;
    const fadedCount = Math.max(0, state.messages.length - activeMsgCount);

    const receipt = {
      zone_tokens_est: usedTokens,
      max_zone_tokens: maxZoneTokens,
      active_room_id: gradient.active_room_id,
      viewport_boosted_seqs: gradient.viewport_boosted_seqs,
      full_room_ids: includedFullRoomIds,
      dim_room_ids: includedDimRoomIds,
      rune_count: runeEntries.length,
      faded_message_count: fadedCount,
      total_message_count: state.messages.length,
      blocker_count: pull.blocker_count,
      completion_pct: pull.completion_pct,
      top_blocker_room_id: pull.top_blocker ? pull.top_blocker.room_id : null,
      completeness_score: completeness.completeness_score,
      missing_stage_count: completeness.missing_stages.length
    };

    return { prompt, systemInstruction, gradient, receipt };
  }

  // ==================== CONTROLLER API (5 PRIMITIVES) ====================

  function formatCleanSlateBrief(rawState, targetRoomId = null, opts = {}) {
    const state = ensureConsoleState(rawState);
    const rooms = getRoomsMap(state);
    const room = rooms[targetRoomId || state.active_room_id] || rooms['room-general'];
    if (!room) return 'No active topic found.';

    const lines = [
      `Clean Slate — ${room.title} [${room.state}]`
    ];
    if (opts && opts.urgencyItem && opts.urgencyItem.score > 0) {
      const u = opts.urgencyItem;
      lines.push(`Urgency: ${u.score}/10 · ${u.label} — ${u.reason}`);
    } else {
      const scopedPull = computeCompletionPull(state, { project_id: room.project_id || state.active_project_id });
      const u = (scopedPull.ranked || []).find(item => item.room_id === room.id) || computeRoomUrgency(state, room);
      if (u && u.score > 0) {
        lines.push(`Urgency: ${u.score}/10 · ${u.label} — ${u.reason}`);
      }
    }
    if (room.subject) lines.push(`Focus: ${room.subject}`);
    if (room.reason) lines.push(`Why it exists: ${room.reason}`);
    if (room.body) lines.push('', clampTextTokens(room.body, 320));

    const activeRules = Array.isArray(room.rules) ? room.rules.filter(r => r && r.status !== 'superseded') : [];
    if (activeRules.length) {
      lines.push('', 'Active rules:');
      activeRules.slice(0, 6).forEach((r, idx) => lines.push(`  ${idx + 1}. ${r.directive}`));
    } else if (room.premises && room.premises.length) {
      lines.push('', 'Key points:');
      room.premises.slice(-6).forEach((p, idx) => lines.push(`  ${idx + 1}. ${p}`));
    }

    const lc = room.logic_contract;
    if (lc && ((lc.if_inputs && lc.if_inputs.length) || lc.do_action || (lc.then_outputs && lc.then_outputs.length))) {
      lines.push('', `Contract: IF [${(lc.if_inputs || []).join(', ')}] -> DO ${lc.do_action || '(unspecified)'} -> THEN [${(lc.then_outputs || []).join(', ')}]`);
    }

    const openProps = (state.proposals || []).filter(p => p && p.status === 'pending' && p.room_id === room.id);
    if (openProps.length) {
      lines.push('', 'Open questions:');
      openProps.slice(0, 4).forEach((p, idx) => lines.push(`  ${idx + 1}. ${p.title} — ${p.detail}`));
    }

    const edges = (state.edges || []).filter(e => e && e.status !== 'declined' && (e.source_id === room.id || e.target_id === room.id));
    if (edges.length) {
      const links = edges.slice(0, 6).map(e => {
        const oid = e.source_id === room.id ? e.target_id : e.source_id;
        const other = rooms[oid];
        return other ? `${e.type}: ${other.title}` : '';
      }).filter(Boolean);
      if (links.length) lines.push('', `Connected: ${links.join(' | ')}`);
    }

    const archivedCount = (state.messages || []).filter(m => Number(m && m.seq || 0) <= Number(state.context_floor_seq || 0)).length;
    if (archivedCount > 0) {
      lines.push('', `(Previous ${archivedCount} message(s) tucked in long-term memory — clean thinking window active.)`);
    }
    return lines.join('\n');
  }

  function clear_context_window(state, opts = {}) {
    const rooms = getRoomsMap(state);
    const maxSeq = getMaxMessageSeq(state);
    const floorOverride = opts && Number.isFinite(Number(opts.floor_seq)) ? Math.max(0, Number(opts.floor_seq)) : null;
    state.context_floor_seq = floorOverride !== null ? Math.min(maxSeq, floorOverride) : maxSeq;
    if (!(opts && opts.keep_pinned === true)) {
      state.pinned_seqs = [];
    }
    state.updated_at = nowIso();
    if (!Array.isArray(state.chat_clear_history)) state.chat_clear_history = [];
    const archivedCount = (state.messages || []).filter(m => Number(m && m.seq || 0) <= state.context_floor_seq).length;
    const prevEpoch = state.chat_clear_history.length ? Number(state.chat_clear_history[state.chat_clear_history.length - 1].epoch || 0) : 0;
    state.chat_clear_history.push({
      epoch: prevEpoch + 1,
      floor_seq: state.context_floor_seq,
      cleared_at: state.updated_at,
      room_id: String(state.active_room_id || 'room-general'),
      archived_count: archivedCount
    });
    if (state.chat_clear_history.length > 100) {
      state.chat_clear_history = state.chat_clear_history.slice(-100);
    }
    if (!(opts && opts.silent_trace === true)) {
      appendTraceEntry(state, {
        kind: 'context',
        ok: true,
        code: 'OK',
        summary: `Cleared active context window (clean slate at seq ${state.context_floor_seq})`,
        active_room_id: state.active_room_id,
        details: { context_floor_seq: state.context_floor_seq }
      });
    }
    const activeRoom = rooms[state.active_room_id] || rooms['room-general'];
    return {
      ok: true,
      context_floor_seq: state.context_floor_seq,
      active_room_id: activeRoom ? activeRoom.id : state.active_room_id,
      clean_slate_brief: formatCleanSlateBrief(state, activeRoom ? activeRoom.id : state.active_room_id)
    };
  }

  function enter_room(state, roomId, opts = {}) {
    const rooms = getRoomsMap(state);
    const target = rooms[roomId];
    if (!target) return makeEngineError(ERROR_CODES.ERR_ROOM_NOT_FOUND, `Room "${roomId}" not found.`);
    if (target.state === 'STALE') return makeEngineError(ERROR_CODES.ERR_INV3_STALE_ROOM, `Room "${roomId}" is STALE (superseded).`);

    const prevActiveId = state.active_room_id;
    for (const r of Object.values(rooms)) {
      if (r.state === 'ACTIVE_ZONE' && r.id !== roomId) {
        r.state = (r.message_seqs.length > 0 || r.premises.length > 0) ? 'BELIEVED' : 'DORMANT';
      }
    }
    if (target.state !== 'VERIFIED_COLLAPSED' && target.state !== 'CONTESTED') {
      target.state = 'ACTIVE_ZONE';
    }
    target.last_entered_at = nowIso();
    state.active_room_id = target.id;
    state.updated_at = nowIso();

    let contextCleared = false;
    const shouldClear = (opts && opts.force_clear === true) ||
      ((!opts || opts.clear_context !== false) && prevActiveId && prevActiveId !== target.id);
    if (shouldClear) {
      clear_context_window(state, {
        floor_seq: opts && opts.floor_seq,
        keep_pinned: opts && opts.keep_pinned,
        silent_trace: true
      });
      contextCleared = true;
    }

    const adjacent = getAdjacentEdges(state, new Set([target.id]));
    const oneHopHeaders = [];
    for (const e of adjacent) {
      const oid = e.source_id === target.id ? e.target_id : e.source_id;
      const other = rooms[oid];
      if (!other) continue;
      oneHopHeaders.push({
        edge_id: e.id,
        edge_type: e.type,
        salience_weight: e.salience_weight,
        room_id: other.id,
        title: other.title,
        subject: other.subject,
        state: other.state
      });
    }

    return {
      ok: true,
      room: cloneJson(target),
      one_hop_headers: oneHopHeaders,
      context_cleared: contextCleared,
      context_floor_seq: state.context_floor_seq || 0,
      clean_slate_brief: formatCleanSlateBrief(state, target.id)
    };
  }

  // INV_2: Return ONLY Level-1 headers (no body)
  function peek_subrooms(state, roomId) {
    const rooms = getRoomsMap(state);
    const parent = rooms[roomId || state.active_room_id];
    if (!parent) return makeEngineError(ERROR_CODES.ERR_ROOM_NOT_FOUND, `Room "${roomId}" not found.`);
    const subrooms = (parent.child_room_ids || [])
      .map(cid => rooms[cid])
      .filter(Boolean)
      .map(child => ({
        id: child.id,
        title: child.title,
        state: child.state,
        child_count: (child.child_room_ids || []).length
      }));
    return {
      ok: true,
      parent_id: parent.id,
      parent_title: parent.title,
      subrooms
    };
  }

  // Extract highest-salience fragment from linked Room
  function pull_via_web(state, edgeId, queryConstraint = '') {
    const rooms = getRoomsMap(state);
    const edge = (state.edges || []).find(e => e.id === edgeId);
    if (!edge) return makeEngineError(ERROR_CODES.ERR_EDGE_NOT_FOUND, `Edge "${edgeId}" not found.`);
    const targetId = edge.source_id === state.active_room_id ? edge.target_id : edge.source_id;
    const target = rooms[targetId] || rooms[edge.target_id];
    if (!target) return makeEngineError(ERROR_CODES.ERR_ROOM_NOT_FOUND, `Target room not found for edge "${edgeId}".`);
    if (target.state === 'STALE') return makeEngineError(ERROR_CODES.ERR_INV3_STALE_ROOM, `INV_3: Target room "${target.id}" is STALE and suppressed.`);

    const lines = String(target.body || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    let bestLine = target.subject || target.title;
    let bestScore = -1;
    if (lines.length) {
      for (const ln of lines) {
        const score = queryConstraint ? computeTokenOverlapScore(queryConstraint, ln) : 0.5;
        if (score > bestScore) {
          bestScore = score;
          bestLine = ln;
        }
      }
    }
    return {
      ok: true,
      edge_id: edge.id,
      edge_type: edge.type,
      room_id: target.id,
      room_title: target.title,
      fragment: clampTextTokens(bestLine, 120),
      salience_weight: edge.salience_weight
    };
  }

  function appendTraceEntry(state, entry) {
    if (!state || typeof state !== 'object') return null;
    if (!Array.isArray(state.trace_log)) state.trace_log = [];
    const normalized = {
      id: String((entry && entry.id) || makeId('trace')),
      ts: String((entry && entry.ts) || nowIso()),
      kind: String((entry && entry.kind) || 'event'),
      ok: Boolean(entry && entry.ok),
      code: String((entry && entry.code) || ((entry && entry.ok) ? 'OK' : 'ERR_UNKNOWN')),
      summary: String((entry && entry.summary) || ''),
      active_room_id: (entry && entry.active_room_id)
        ? String(entry.active_room_id)
        : (state.active_room_id ? String(state.active_room_id) : null),
      details: (entry && entry.details && typeof entry.details === 'object') ? cloneJson(entry.details) : {}
    };
    state.trace_log.push(normalized);
    if (state.trace_log.length > MAX_STATE_TRACE_ENTRIES) {
      state.trace_log = state.trace_log.slice(-MAX_STATE_TRACE_ENTRIES);
    }
    return normalized;
  }

  function precheckLeanContract(leanCode) {
    const code = String(leanCode || '').trim();
    const errors = [];
    const symbols = [];
    let primaryCode = null;
    const pushErr = (errCode, msg) => {
      if (!primaryCode) primaryCode = errCode;
      errors.push(msg);
    };

    if (!code) {
      pushErr(ERROR_CODES.ERR_LEAN_MISSING_SPEC, 'No Lean 4 specification provided.');
      return { ok: false, stage: 'client_precheck', kernel_verified: false, code: primaryCode, error: errors[0], errors, symbols };
    }

    const stripped = code
      .replace(/\/-[\s\S]*?-\//g, ' ')
      .replace(/--[^\n]*/g, ' ')
      .replace(/"(?:\\.|[^"\\])*"/g, '""');

    const symMatches = stripped.matchAll(/\b(?:def|theorem|lemma|structure|inductive|axiom|example)\s+([A-Za-z0-9_']+)/g);
    for (const m of symMatches) {
      if (m[1] && !symbols.includes(m[1])) symbols.push(m[1]);
    }

    if (/\b(?:sorry|admit)\b/.test(stripped)) {
      pushErr(ERROR_CODES.ERR_LEAN_SORRY_DETECTED, 'Incomplete proof marker detected: sorry/admit is rejected.');
    }
    if (/def\s+[A-Za-z0-9_']+\s*:\s*Prop\s*:=\s*True\b/.test(stripped) ||
        /\b(?:theorem|lemma)\s+[A-Za-z0-9_']+[\s\S]*?:=\s*(?:False|True)\s*$/.test(stripped)) {
      pushErr(ERROR_CODES.ERR_LEAN_STUB_SPEC, 'Placeholder Prop := True / := True stub is not a valid Lean proof.');
    }

    const openP = (stripped.match(/\(/g) || []).length;
    const closeP = (stripped.match(/\)/g) || []).length;
    const openB = (stripped.match(/\{/g) || []).length;
    const closeB = (stripped.match(/\}/g) || []).length;
    const openK = (stripped.match(/\[/g) || []).length;
    const closeK = (stripped.match(/\]/g) || []).length;
    if (openP !== closeP || openB !== closeB || openK !== closeK) {
      pushErr(ERROR_CODES.ERR_LEAN_UNBALANCED_DELIMS, 'Unbalanced Lean delimiters ()/{}/[].');
    }

    if (symbols.length === 0) {
      pushErr(ERROR_CODES.ERR_LEAN_MISSING_DECL, 'Missing Lean declaration (theorem/def/lemma/structure/inductive/axiom/example).');
    } else if (/\b(?:def|theorem|lemma|example)\s+[A-Za-z0-9_']+/.test(stripped) && !/:=/.test(stripped)) {
      pushErr(ERROR_CODES.ERR_LEAN_MISSING_DECL, 'Lean declaration is missing ":=" definition or proof body.');
    }

    if (errors.length > 0) {
      return { ok: false, stage: 'client_precheck', kernel_verified: false, code: primaryCode, error: errors[0], errors, symbols };
    }
    return { ok: true, stage: 'client_precheck', kernel_verified: false, code: 'OK', symbols };
  }

  // ==================== SECTION 10: TRIANGLE VERIFICATION & CONFORMANCE ====================

  const LEAN_SYNTAX_STOPWORDS = new Set([
    'theorem', 'lemma', 'def', 'example', 'axiom', 'structure', 'inductive',
    'prop', 'type', 'sort', 'nat', 'int', 'bool', 'string', 'list', 'option',
    'true', 'false', 'exact', 'rfl', 'simp', 'by', 'let', 'in', 'fun',
    'forall', 'exists', 'and', 'or', 'not', 'iff', 'rule', 'rules', 'probe'
  ]);

  function splitDomainTokens(text) {
    const spaced = String(text || '')
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/_/g, ' ');
    const raw = spaced.toLowerCase().match(/[a-z0-9]{3,}/g) || [];
    const out = [];
    for (const w of raw) {
      if (!STOP_WORDS.has(w) && !LEAN_SYNTAX_STOPWORDS.has(w) && out.indexOf(w) === -1) {
        out.push(w);
      }
    }
    return out;
  }

  function stripLeanComments(code) {
    return String(code || '')
      .replace(/\/-[\s\S]*?-\//g, ' ')
      .replace(/--[^\n]*/g, ' ');
  }

  function findTopLevelAssignIndex(str, startIdx) {
    let paren = 0;
    let brace = 0;
    let bracket = 0;
    for (let i = startIdx; i < str.length - 1; i++) {
      const ch = str[i];
      if (ch === '(') paren++;
      else if (ch === ')') paren = Math.max(0, paren - 1);
      else if (ch === '{') brace++;
      else if (ch === '}') brace = Math.max(0, brace - 1);
      else if (ch === '[') bracket++;
      else if (ch === ']') bracket = Math.max(0, bracket - 1);
      else if (paren === 0 && brace === 0 && bracket === 0 && ch === ':' && str[i + 1] === '=') {
        return i;
      }
    }
    return -1;
  }

  function splitTopLevelArrow(expr) {
    const parts = [];
    let paren = 0;
    let brace = 0;
    let bracket = 0;
    let last = 0;
    for (let i = 0; i < expr.length; i++) {
      const ch = expr[i];
      if (ch === '(') paren++;
      else if (ch === ')') paren = Math.max(0, paren - 1);
      else if (ch === '{') brace++;
      else if (ch === '}') brace = Math.max(0, brace - 1);
      else if (ch === '[') bracket++;
      else if (ch === ']') bracket = Math.max(0, bracket - 1);
      else if (paren === 0 && brace === 0 && bracket === 0) {
        if (ch === '→') {
          parts.push(expr.slice(last, i).trim());
          last = i + 1;
        } else if (ch === '-' && expr[i + 1] === '>') {
          parts.push(expr.slice(last, i).trim());
          last = i + 2;
          i++;
        }
      }
    }
    parts.push(expr.slice(last).trim());
    return parts.filter(Boolean);
  }

  function humanizeLeanExpr(expr) {
    return String(expr || '')
      .trim()
      .replace(/_/g, ' ')
      .replace(/\s+/g, ' ');
  }

  function translateLeanToSteDeterministic(leanCode) {
    const stripped = stripLeanComments(leanCode).trim();
    const theoremNames = [];
    for (const tm of stripped.matchAll(/\b(?:theorem|lemma)\s+([A-Za-z0-9_']+)/g)) {
      if (tm[1] && !theoremNames.includes(tm[1])) theoremNames.push(tm[1]);
    }
    const declMatch = stripped.match(/\b(?:theorem|lemma)\s+([A-Za-z0-9_']+)/)
      || stripped.match(/\b(?:def|example)\s+([A-Za-z0-9_']+)/);
    const theoremName = declMatch ? declMatch[1] : 'unnamed_spec';
    const afterNameIdx = declMatch ? (declMatch.index + declMatch[0].length) : 0;
    const assignIdx = findTopLevelAssignIndex(stripped, afterNameIdx);
    const header = (assignIdx >= 0 ? stripped.slice(afterNameIdx, assignIdx) : stripped.slice(afterNameIdx)).trim();
    const proofBody = assignIdx >= 0 ? stripped.slice(assignIdx + 2).trim() : '';

    // Find top-level ':' separating binders from conclusion
    let paren = 0, brace = 0, bracket = 0, colonIdx = -1;
    for (let i = 0; i < header.length; i++) {
      const ch = header[i];
      if (ch === '(') paren++;
      else if (ch === ')') paren = Math.max(0, paren - 1);
      else if (ch === '{') brace++;
      else if (ch === '}') brace = Math.max(0, brace - 1);
      else if (ch === '[') bracket++;
      else if (ch === ']') bracket = Math.max(0, bracket - 1);
      else if (paren === 0 && brace === 0 && bracket === 0 && ch === ':') {
        colonIdx = i;
        break;
      }
    }

    const bindersStr = colonIdx >= 0 ? header.slice(0, colonIdx).trim() : '';
    let conclusionRaw = (colonIdx >= 0 ? header.slice(colonIdx + 1) : header).trim();

    // Extract binder groups (...) or {...} or [...]
    const hypotheses = [];
    const binderMatches = bindersStr.matchAll(/([({\[])([^)}\]]+)([)}\]])/g);
    for (const bm of binderMatches) {
      const inner = String(bm[2] || '').trim();
      const cIdx = inner.indexOf(':');
      if (cIdx > 0) {
        const bName = inner.slice(0, cIdx).trim();
        const bType = inner.slice(cIdx + 1).trim();
        if (!/^(?:Prop|Type(?:\s+\d+)?|Sort(?:\s+\d+)?)$/.test(bType)) {
          hypotheses.push({ name: bName, type: bType });
        }
      }
    }

    const arrowParts = splitTopLevelArrow(conclusionRaw);
    if (arrowParts.length > 1) {
      for (let i = 0; i < arrowParts.length - 1; i++) {
        hypotheses.push({ name: `cond_${i + 1}`, type: arrowParts[i] });
      }
      conclusionRaw = arrowParts[arrowParts.length - 1];
    }

    const cleanConcl = conclusionRaw.replace(/^\(([\s\S]*)\)$/, '$1').trim();
    const steIf = hypotheses.map(h => humanizeLeanExpr(h.type));
    const steThen = humanizeLeanExpr(cleanConcl);
    const steSentence = steIf.length
      ? `IF ${steIf.join(' AND ')} THEN ${steThen}`
      : `ALWAYS ${steThen}`;

    let isVacuous = false;
    if (/^True$/i.test(cleanConcl)) {
      isVacuous = true;
    } else if (hypotheses.some(h => /^False$/i.test(String(h.type || '').trim()))) {
      isVacuous = true;
    } else {
      const eqMatch = cleanConcl.match(/^(.+?)\s*=\s*(.+)$/);
      if (eqMatch) {
        const lhs = eqMatch[1].trim();
        const rhs = eqMatch[2].trim();
        const isLiteral = (s) => /^(?:\d+|true|false|"[^"]*")$/i.test(s);
        if (lhs === rhs && (hypotheses.length === 0 || (isLiteral(lhs) && isLiteral(rhs)))) {
          isVacuous = true;
        }
      }
      if (!isVacuous && hypotheses.length === 0 && theoremNames.length <= 1 && /^rfl$/i.test(proofBody) && /^[0-9=\s]+$/.test(cleanConcl)) {
        isVacuous = true;
      }
    }

    const identifierTokens = splitDomainTokens([
      theoremName,
      ...theoremNames,
      ...hypotheses.map(h => `${h.name} ${h.type}`),
      cleanConcl
    ].join(' '));

    return {
      theorem_name: theoremName,
      theorem_names: theoremNames,
      hypotheses,
      conclusion: cleanConcl,
      ste_if: steIf,
      ste_then: steThen,
      ste_sentence: steSentence,
      is_vacuous: isVacuous,
      identifier_tokens: identifierTokens
    };
  }

  function evaluateBackTranslationConformance(room, leanCode, blindBackTranslation = null) {
    const det = translateLeanToSteDeterministic(leanCode);
    const blindVacuous = Boolean(blindBackTranslation && blindBackTranslation.is_vacuous === true);
    if (det.is_vacuous || blindVacuous) {
      return makeEngineError(
        ERROR_CODES.ERR_SPEC_WEAKENED,
        'Vacuous or trivial proof does not verify the topic\'s real rules.',
        {
          reason_kind: 'VACUOUS_TRUTH',
          ste_sentence: det.ste_sentence,
          ste_if: det.ste_if,
          ste_then: det.ste_then,
          theorem_name: det.theorem_name,
          is_vacuous: true
        }
      );
    }

    const lc = (room && room.logic_contract && typeof room.logic_contract === 'object') ? room.logic_contract : null;
    const ifInputs = Array.isArray(lc && lc.if_inputs)
      ? lc.if_inputs.map(s => String(s || '').trim()).filter(Boolean)
      : [];
    const thenOutputs = Array.isArray(lc && lc.then_outputs)
      ? lc.then_outputs.map(s => String(s || '').trim()).filter(Boolean)
      : [];
    const doAction = String((lc && lc.do_action) || '').trim();
    const activeRules = Array.isArray(room && room.rules)
      ? room.rules.filter(r => r && r.status !== 'retired').map(r => String(r.directive || '').trim()).filter(Boolean)
      : [];
    const hasContract = Boolean(ifInputs.length || thenOutputs.length || doAction);

    const blindIf = (blindBackTranslation && Array.isArray(blindBackTranslation.ste_if))
      ? blindBackTranslation.ste_if.map(s => String(s || '').trim()).filter(Boolean)
      : null;

    if (ifInputs.length > 0) {
      if (det.hypotheses.length === 0 || (blindIf && blindIf.length === 0)) {
        return makeEngineError(
          ERROR_CODES.ERR_SPEC_WEAKENED,
          `Lean proof dropped required IF preconditions (${ifInputs.join(', ')}).`,
          {
            reason_kind: 'PRECONDITION_DROPPED',
            ste_sentence: det.ste_sentence,
            ste_if: det.ste_if,
            ste_then: det.ste_then,
            theorem_name: det.theorem_name,
            is_vacuous: false
          }
        );
      }
      const expectedIfTokens = splitDomainTokens(ifInputs.join(' '));
      const actualIfTokens = new Set(splitDomainTokens([...det.ste_if, ...(blindIf || [])].join(' ')));
      if (expectedIfTokens.length > 0 && !expectedIfTokens.some(t => actualIfTokens.has(t))) {
        return makeEngineError(
          ERROR_CODES.ERR_SPEC_WEAKENED,
          `Lean proof preconditions (${det.ste_if.join(', ')}) do not match required IF inputs (${ifInputs.join(', ')}).`,
          {
            reason_kind: 'PRECONDITION_DROPPED',
            ste_sentence: det.ste_sentence,
            ste_if: det.ste_if,
            ste_then: det.ste_then,
            theorem_name: det.theorem_name,
            is_vacuous: false
          }
        );
      }
    }

    if (activeRules.length > 0 || hasContract) {
      const expectedDomainTokens = splitDomainTokens([
        ...activeRules,
        ...ifInputs,
        doAction,
        ...thenOutputs,
        (room && room.title) || '',
        (room && room.subject) || ''
      ].join(' '));

      const proofDomainTokens = new Set(splitDomainTokens([
        det.theorem_name,
        ...det.ste_if,
        det.ste_then,
        blindBackTranslation ? String(blindBackTranslation.ste_sentence || '') : '',
        ...(blindIf || []),
        blindBackTranslation ? String(blindBackTranslation.ste_then || '') : ''
      ].join(' ')));

      if (expectedDomainTokens.length > 0 && !expectedDomainTokens.some(t => proofDomainTokens.has(t))) {
        return makeEngineError(
          ERROR_CODES.ERR_SPEC_WEAKENED,
          'Proof terms do not match this topic\'s rules or contract.',
          {
            reason_kind: 'SPEC_MISMATCH',
            ste_sentence: det.ste_sentence,
            ste_if: det.ste_if,
            ste_then: det.ste_then,
            theorem_name: det.theorem_name,
            is_vacuous: false
          }
        );
      }
    }

    const finalSentence = (blindBackTranslation && String(blindBackTranslation.ste_sentence || '').trim())
      ? String(blindBackTranslation.ste_sentence).trim()
      : det.ste_sentence;

    return {
      ok: true,
      code: 'OK',
      ste_sentence: finalSentence,
      ste_if: blindIf && blindIf.length ? blindIf : det.ste_if,
      ste_then: (blindBackTranslation && String(blindBackTranslation.ste_then || '').trim()) || det.ste_then,
      theorem_name: det.theorem_name,
      is_vacuous: false,
      source: blindBackTranslation ? 'blind_llm+deterministic' : 'deterministic'
    };
  }

  function stripJsComments(code) {
    return String(code || '')
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1 ');
  }

  function scanSideEffectsAndDrift(outputCode, logicContract = {}) {
    const cleaned = stripJsComments(outputCode);
    const allowed = new Set(
      Array.isArray(logicContract && logicContract.allowed_side_effects)
        ? logicContract.allowed_side_effects.map(s => String(s || '').trim())
        : []
    );

    const detectors = [
      { category: 'fs_write', re: /\b(?:fs\.(?:writeFileSync|writeFile|appendFileSync|appendFile|unlinkSync|unlink|rmSync|mkdirSync)|DriveApp\.createFile)\b/g },
      { category: 'network', re: /\b(?:fetch\s*\(|https?\.request\b|XMLHttpRequest\b|WebSocket\b|UrlFetchApp\.fetch\b|axios\.)/g },
      { category: 'process_exec', re: /\b(?:child_process\b|execSync\b|spawnSync\b|eval\s*\(|new\s+Function\s*\()/g },
      { category: 'global_mutation', re: /\b(?:global|globalThis|window)\.[A-Za-z0-9_$]+\s*=/g }
    ];

    const unapproved = [];
    for (const det of detectors) {
      if (allowed.has(det.category)) continue;
      const matches = cleaned.match(det.re);
      if (matches && matches.length) {
        unapproved.push({
          category: det.category,
          matches: Array.from(new Set(matches.map(m => m.trim())))
        });
      }
    }

    if (unapproved.length > 0) {
      const summary = unapproved.map(u => `${u.category} (${u.matches.join(', ')})`).join('; ');
      return {
        ok: false,
        code: ERROR_CODES.ERR_DRIFT_DETECTED,
        unapproved_side_effects: unapproved,
        error: `Unapproved side effects detected: ${summary}`
      };
    }

    return {
      ok: true,
      code: 'OK',
      unapproved_side_effects: [],
      error: ''
    };
  }

  function generateContractIoAssertions(logicContract = {}) {
    const lc = (logicContract && typeof logicContract === 'object') ? logicContract : {};
    const ioCases = Array.isArray(lc.io_cases) ? lc.io_cases : [];
    const thenOutputs = Array.isArray(lc.then_outputs)
      ? lc.then_outputs.map(s => String(s || '').trim()).filter(Boolean)
      : [];
    const assertions = [];

    for (let i = 0; i < ioCases.length; i++) {
      const c = ioCases[i];
      if (!c || typeof c !== 'object' || !c.fn_name) continue;
      const fnName = String(c.fn_name).replace(/[^A-Za-z0-9_$]/g, '');
      if (!fnName) continue;
      const argsList = Array.isArray(c.input) ? c.input : (c.input !== undefined ? [c.input] : []);
      const argsSrc = argsList.map(a => JSON.stringify(a)).join(', ');
      const expectedSrc = JSON.stringify(c.expected_output);
      const label = String(c.label || `${fnName} case #${i + 1}`).replace(/'/g, "\\'");
      assertions.push(`assert(JSON.stringify(${fnName}(${argsSrc})) === JSON.stringify(${expectedSrc}), '${label}');`);

      if (thenOutputs.length > 0 && c.expected_output && typeof c.expected_output === 'object' && !Array.isArray(c.expected_output)) {
        for (const outKey of thenOutputs) {
          if (Object.prototype.hasOwnProperty.call(c.expected_output, outKey)) {
            const safeKey = JSON.stringify(outKey);
            assertions.push(`assert(Object.prototype.hasOwnProperty.call(${fnName}(${argsSrc}) || {}, ${safeKey}), '${label} has output ${outKey}');`);
          }
        }
      }

      if (lc.output_schema && typeof lc.output_schema === 'object') {
        const reqKeys = Array.isArray(lc.output_schema.required) ? lc.output_schema.required : [];
        for (const rk of reqKeys) {
          const safeRk = JSON.stringify(String(rk));
          assertions.push(`assert((${fnName}(${argsSrc}) || {})[${safeRk}] !== undefined, '${label} schema requires ${String(rk)}');`);
        }
        const props = (lc.output_schema.properties && typeof lc.output_schema.properties === 'object') ? lc.output_schema.properties : {};
        for (const [pk, pSchema] of Object.entries(props)) {
          if (!pSchema || !pSchema.type) continue;
          const safePk = JSON.stringify(pk);
          if (pSchema.type === 'array') {
            assertions.push(`assert(Array.isArray((${fnName}(${argsSrc}) || {})[${safePk}]), '${label} ${pk} is array');`);
          } else if (['string', 'number', 'boolean', 'object'].includes(pSchema.type)) {
            assertions.push(`assert(typeof ((${fnName}(${argsSrc}) || {})[${safePk}]) === '${pSchema.type}', '${label} ${pk} is ${pSchema.type}');`);
          }
        }
      }
    }

    return assertions;
  }

  function scanSilentCatches(outputCode) {
    const cleaned = stripJsComments(outputCode);
    const matches = cleaned.match(/\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}/g) || [];
    if (matches.length > 0) {
      return {
        ok: false,
        code: ERROR_CODES.ERR_SILENT_CATCH_DETECTED,
        count: matches.length,
        error: `Silent or empty catch block(s) prohibited (${matches.length} found). Handle or surface errors explicitly.`
      };
    }
    return { ok: true, code: 'OK', count: 0, error: '' };
  }

  function validateBoundarySchema(value, schema, pathPrefix = '$') {
    const errors = [];
    function check(val, sch, p) {
      if (!sch || typeof sch !== 'object') return;
      if (sch.type === 'array') {
        if (!Array.isArray(val)) {
          errors.push(`${p}: expected array, got ${val === null ? 'null' : typeof val}`);
          return;
        }
        if (sch.items) {
          for (let i = 0; i < val.length; i++) check(val[i], sch.items, `${p}[${i}]`);
        }
        return;
      }
      if (sch.type === 'object') {
        if (!val || typeof val !== 'object' || Array.isArray(val)) {
          errors.push(`${p}: expected object, got ${val === null ? 'null' : (Array.isArray(val) ? 'array' : typeof val)}`);
          return;
        }
        if (Array.isArray(sch.required)) {
          for (const rk of sch.required) {
            if (val[rk] === undefined) errors.push(`${p}.${rk}: missing required field`);
          }
        }
        if (sch.properties && typeof sch.properties === 'object') {
          for (const [k, propSch] of Object.entries(sch.properties)) {
            if (val[k] !== undefined) check(val[k], propSch, `${p}.${k}`);
          }
        }
        return;
      }
      if (sch.type === 'number') {
        if (typeof val !== 'number' || !Number.isFinite(val)) {
          errors.push(`${p}: expected finite number, got ${typeof val}`);
        }
        return;
      }
      if (sch.type === 'string' || sch.type === 'boolean') {
        if (typeof val !== sch.type) {
          errors.push(`${p}: expected ${sch.type}, got ${val === null ? 'null' : typeof val}`);
        }
      }
    }
    check(value, schema, pathPrefix);
    return {
      ok: errors.length === 0,
      code: errors.length === 0 ? 'OK' : ERROR_CODES.ERR_BOUNDARY_SCHEMA_MISMATCH,
      errors,
      error: errors.length ? errors.join('; ') : ''
    };
  }

  function verifyOutputConformance(outputCode, logicContract = {}, runSandboxFn = null) {
    const scan = scanSideEffectsAndDrift(outputCode, logicContract);
    if (!scan.ok) {
      return {
        ok: false,
        code: ERROR_CODES.ERR_DRIFT_DETECTED,
        side_effect_scan: scan,
        assertions: [],
        sandbox_result: null,
        error: scan.error
      };
    }

    const catchScan = scanSilentCatches(outputCode);
    if (!catchScan.ok) {
      return {
        ok: false,
        code: ERROR_CODES.ERR_SILENT_CATCH_DETECTED,
        side_effect_scan: scan,
        silent_catch_scan: catchScan,
        assertions: [],
        sandbox_result: null,
        error: catchScan.error
      };
    }

    if (logicContract && logicContract.output_schema && logicContract.sample_output !== undefined) {
      const schemaRes = validateBoundarySchema(logicContract.sample_output, logicContract.output_schema);
      if (!schemaRes.ok) {
        return {
          ok: false,
          code: ERROR_CODES.ERR_BOUNDARY_SCHEMA_MISMATCH,
          side_effect_scan: scan,
          silent_catch_scan: catchScan,
          schema_validation: schemaRes,
          assertions: [],
          sandbox_result: null,
          error: schemaRes.error
        };
      }
    }

    const assertions = generateContractIoAssertions(logicContract);
    const allowedEffects = Array.isArray(logicContract && logicContract.allowed_side_effects)
      ? logicContract.allowed_side_effects.map(s => String(s || '').trim())
      : [];
    const isHostModule = allowedEffects.length > 0 && /\brequire\s*\(/.test(stripJsComments(outputCode));
    let sandboxResult = null;
    if (typeof runSandboxFn === 'function' && !isHostModule) {
      sandboxResult = runSandboxFn(outputCode, assertions);
      if (!sandboxResult || !sandboxResult.ok) {
        return {
          ok: false,
          code: ERROR_CODES.ERR_IO_CONFORMANCE_FAIL,
          side_effect_scan: scan,
          silent_catch_scan: catchScan,
          assertions,
          sandbox_result: sandboxResult || null,
          error: (sandboxResult && sandboxResult.error) || 'I/O contract assertion failed.'
        };
      }
    }

    return {
      ok: true,
      code: 'OK',
      host_module_checked: isHostModule,
      side_effect_scan: scan,
      silent_catch_scan: catchScan,
      assertions_run: assertions.length,
      sandbox_result: sandboxResult,
      error: ''
    };
  }

  function toLeanIdent(raw, fallback = 'rule_holds') {
    let clean = String(raw || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32);
    if (!clean || !/^[a-z]/.test(clean) || LEAN_SYNTAX_STOPWORDS.has(clean)) {
      clean = fallback;
    }
    return clean;
  }

  // ==================== SECTION 10B: FORMAL STE -> LEAN 4 COMPILER & CERTIFICATION ====================

  const STE_LEAN_RESERVED = new Set([
    'def', 'theorem', 'lemma', 'where', 'match', 'with', 'if', 'then', 'else',
    'do', 'let', 'in', 'by', 'fun', 'type', 'prop', 'true', 'false', 'end',
    'namespace', 'structure', 'inductive', 'axiom', 'example', 'sorry', 'admit',
    'import', 'open', 'section', 'variable', 'return', 'deriving', 'class', 'instance'
  ]);

  const STE_MAX_STATES = 4096;

  function hashSteSpec(steText) {
    const canonical = String(steText || '')
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map(l => l.trim().replace(/\s+/g, ' '))
      .filter(l => l && !/^(?:#|\/\/)/.test(l))
      .join('\n');
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193;
    for (let i = 0; i < canonical.length; i++) {
      const ch = canonical.charCodeAt(i);
      h1 ^= ch;
      h1 = Math.imul(h1, 0x01000193) >>> 0;
      h2 ^= (ch + i) & 0xffff;
      h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
    }
    return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
  }

  function canonicalizeSteText(steText) {
    return String(steText || '')
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map(l => l.trim())
      .filter(l => l && !/^(?:#|\/\/)/.test(l))
      .join('\n');
  }

  function tokenizeSteExpr(src) {
    const tokens = [];
    let i = 0;
    const s = String(src || '');
    while (i < s.length) {
      const ch = s[i];
      if (/\s/.test(ch)) { i++; continue; }
      if (ch === '(' || ch === ')') { tokens.push({ type: ch, value: ch }); i++; continue; }
      const two = s.slice(i, i + 2);
      if (two === '>=' || two === '<=' || two === '!=' || two === '==') {
        tokens.push({ type: 'OP', value: two === '==' ? '=' : two });
        i += 2;
        continue;
      }
      if (ch === '=' || ch === '>' || ch === '<') {
        tokens.push({ type: 'OP', value: ch });
        i++;
        continue;
      }
      if (ch === '-' && /[0-9]/.test(s[i + 1] || '')) {
        let j = i + 1;
        while (j < s.length && /[0-9]/.test(s[j])) j++;
        tokens.push({ type: 'NUM', value: s.slice(i, j) });
        i = j;
        continue;
      }
      if (/[0-9]/.test(ch)) {
        let j = i;
        while (j < s.length && /[0-9]/.test(s[j])) j++;
        tokens.push({ type: 'NUM', value: s.slice(i, j) });
        i = j;
        continue;
      }
      if (/[A-Za-z_]/.test(ch)) {
        let j = i;
        while (j < s.length && /[A-Za-z0-9_']/.test(s[j])) j++;
        const word = s.slice(i, j);
        const upper = word.toUpperCase();
        if (upper === 'AND' || upper === 'OR' || upper === 'NOT' || upper === 'IMPLIES' || upper === 'IS') {
          tokens.push({ type: 'KW', value: upper });
        } else {
          tokens.push({ type: 'IDENT', value: word });
        }
        i = j;
        continue;
      }
      throw new Error(`Unexpected character "${ch}" in expression "${src}"`);
    }
    return tokens;
  }

  function parseSteLiteralToken(raw) {
    const t = String(raw || '').trim();
    if (/^true$/i.test(t)) return { kind: 'bool', value: true, raw: 'true' };
    if (/^false$/i.test(t)) return { kind: 'bool', value: false, raw: 'false' };
    if (/^-?[0-9]+$/.test(t)) return { kind: 'num', value: Number(t), raw: t };
    if (/^[A-Za-z][A-Za-z0-9_]*$/.test(t)) return { kind: 'enum', value: t, raw: t };
    return null;
  }

  function parseSteExpr(src) {
    const tokens = tokenizeSteExpr(src);
    if (!tokens.length) throw new Error('Empty expression.');
    let pos = 0;
    const peek = () => tokens[pos] || null;
    const next = () => tokens[pos++] || null;

    function parseImplies() {
      let left = parseOr();
      while (peek() && peek().type === 'KW' && peek().value === 'IMPLIES') {
        next();
        const right = parseImplies();
        left = { kind: 'bin', op: 'IMPLIES', left, right };
      }
      return left;
    }

    function parseOr() {
      let left = parseAnd();
      while (peek() && peek().type === 'KW' && peek().value === 'OR') {
        next();
        const right = parseAnd();
        left = { kind: 'bin', op: 'OR', left, right };
      }
      return left;
    }

    function parseAnd() {
      let left = parseNot();
      while (peek() && peek().type === 'KW' && peek().value === 'AND') {
        next();
        const right = parseNot();
        left = { kind: 'bin', op: 'AND', left, right };
      }
      return left;
    }

    function parseNot() {
      if (peek() && peek().type === 'KW' && peek().value === 'NOT') {
        next();
        return { kind: 'not', expr: parseNot() };
      }
      return parsePrimary();
    }

    function parsePrimary() {
      const tok = peek();
      if (!tok) throw new Error(`Unexpected end of expression "${src}"`);
      if (tok.type === '(') {
        next();
        const inner = parseImplies();
        const close = next();
        if (!close || close.type !== ')') throw new Error(`Missing closing ")" in expression "${src}"`);
        return inner;
      }
      if (tok.type === 'IDENT') {
        const ident = next().value;
        const n = peek();
        if (n && n.type === 'KW' && n.value === 'IS') {
          next();
          let op = '=';
          if (peek() && peek().type === 'KW' && peek().value === 'NOT') {
            next();
            op = '!=';
          }
          const rhsTok = next();
          if (!rhsTok) throw new Error(`Missing value after IS in "${src}"`);
          const lit = parseSteLiteralToken(rhsTok.value);
          if (!lit) throw new Error(`Invalid literal "${rhsTok.value}" in "${src}"`);
          return { kind: 'cmp', op, field: ident, literal: lit };
        }
        if (n && n.type === 'OP') {
          const op = next().value;
          const rhsTok = next();
          if (!rhsTok) throw new Error(`Missing value after "${op}" in "${src}"`);
          const lit = parseSteLiteralToken(rhsTok.value);
          if (!lit) throw new Error(`Invalid literal "${rhsTok.value}" in "${src}"`);
          return { kind: 'cmp', op, field: ident, literal: lit };
        }
        if (/^(?:true|false)$/i.test(ident)) {
          return { kind: 'bool_lit', value: /^true$/i.test(ident) };
        }
        return { kind: 'var', field: ident };
      }
      throw new Error(`Unexpected token "${tok.value}" in expression "${src}"`);
    }

    const expr = parseImplies();
    if (pos < tokens.length) {
      throw new Error(`Unexpected trailing token "${tokens[pos].value}" in expression "${src}"`);
    }
    return expr;
  }

  function validateSteIdent(name, label, lineNo, errors) {
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name)) {
      errors.push(`Line ${lineNo}: Invalid ${label} identifier "${name}".`);
      return false;
    }
    if (STE_LEAN_RESERVED.has(name.toLowerCase())) {
      errors.push(`Line ${lineNo}: ${label} "${name}" is a reserved Lean 4 keyword.`);
      return false;
    }
    return true;
  }

  function parseSteSpec(steText) {
    const raw = String(steText || '');
    const lines = raw.replace(/\r\n/g, '\n').split('\n');
    const enums = {};
    const labels = {};
    const inputs = [];
    const outputs = [];
    const defaults = {};
    const rules = [];
    const invariants = [];
    const errors = [];

    const stripTrailingLabel = (str) => {
      const lm = String(str || '').match(/\s+AS\s+"((?:\\.|[^"\\])*)"\s*$/i);
      if (!lm) return { body: String(str || '').trim(), label: '' };
      return {
        body: String(str || '').slice(0, lm.index).trim(),
        label: lm[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\').trim()
      };
    };

    for (let idx = 0; idx < lines.length; idx++) {
      const lineNo = idx + 1;
      const line = lines[idx].trim();
      if (!line || line.startsWith('#') || line.startsWith('//')) continue;

      let m;
      // Standalone LABEL <symbol> AS "<plain-English meaning>"
      if ((m = line.match(/^LABEL\s+([A-Za-z][A-Za-z0-9_]*)\s+AS\s+"((?:\\.|[^"\\])*)"\s*$/i))) {
        const sym = m[1];
        const lbl = m[2].replace(/\\"/g, '"').replace(/\\\\/g, '\\').trim();
        if (lbl) labels[sym] = lbl;
        continue;
      }

      // ENUM <TypeName> : <VAL1>, <VAL2>, ... [AS "<label>"]
      if ((m = line.match(/^ENUM\s+([A-Za-z][A-Za-z0-9_]*)\s*:\s*(.+)$/i))) {
        const enumName = m[1];
        const { body: variantsBody, label: enumLabel } = stripTrailingLabel(m[2]);
        if (!validateSteIdent(enumName, 'enum', lineNo, errors)) continue;
        const variants = variantsBody.split(/[,|]+/).map(v => v.trim()).filter(Boolean);
        if (variants.length < 2) {
          errors.push(`Line ${lineNo}: ENUM "${enumName}" must declare at least 2 variants.`);
          continue;
        }
        let badVar = false;
        const seen = new Set();
        for (const v of variants) {
          if (!validateSteIdent(v, 'enum variant', lineNo, errors)) { badVar = true; break; }
          if (seen.has(v)) { errors.push(`Line ${lineNo}: Duplicate enum variant "${v}".`); badVar = true; break; }
          seen.add(v);
        }
        if (badVar) continue;
        if (enums[enumName]) { errors.push(`Line ${lineNo}: Duplicate ENUM "${enumName}".`); continue; }
        enums[enumName] = variants;
        if (enumLabel) labels[enumName] = enumLabel;
        continue;
      }

      // INPUT <name> : <Type> [AS "<label>"]
      if ((m = line.match(/^INPUT\s+([A-Za-z][A-Za-z0-9_]*)\s*:\s*([A-Za-z][A-Za-z0-9_]*)(?:\s+AS\s+"((?:\\.|[^"\\])*)")?\s*$/i))) {
        const name = m[1];
        const type = m[2];
        const lbl = m[3] ? m[3].replace(/\\"/g, '"').replace(/\\\\/g, '\\').trim() : '';
        if (!validateSteIdent(name, 'input', lineNo, errors)) continue;
        if (inputs.some(x => x.name === name) || outputs.some(x => x.name === name)) {
          errors.push(`Line ${lineNo}: Duplicate field "${name}".`);
          continue;
        }
        inputs.push({ name, type, line: lineNo });
        if (lbl) labels[name] = lbl;
        continue;
      }

      // OUTPUT <name> : <Type> [DEFAULT <lit>] [AS "<label>"]
      if ((m = line.match(/^OUTPUT\s+([A-Za-z][A-Za-z0-9_]*)\s*:\s*([A-Za-z][A-Za-z0-9_]*)(?:\s+DEFAULT\s+([A-Za-z0-9_-]+))?(?:\s+AS\s+"((?:\\.|[^"\\])*)")?\s*$/i))) {
        const name = m[1];
        const type = m[2];
        const lbl = m[4] ? m[4].replace(/\\"/g, '"').replace(/\\\\/g, '\\').trim() : '';
        if (!validateSteIdent(name, 'output', lineNo, errors)) continue;
        if (inputs.some(x => x.name === name) || outputs.some(x => x.name === name)) {
          errors.push(`Line ${lineNo}: Duplicate field "${name}".`);
          continue;
        }
        outputs.push({ name, type, line: lineNo });
        if (m[3] !== undefined) {
          const lit = parseSteLiteralToken(m[3]);
          if (!lit) { errors.push(`Line ${lineNo}: Invalid DEFAULT literal "${m[3]}".`); continue; }
          defaults[name] = { literal: lit, line: lineNo };
        }
        if (lbl) labels[name] = lbl;
        continue;
      }

      // DEFAULT <output> IS <lit>
      if ((m = line.match(/^DEFAULT\s+([A-Za-z][A-Za-z0-9_]*)\s+(?:IS|=)\s+([A-Za-z0-9_-]+)$/i))) {
        const outName = m[1];
        const lit = parseSteLiteralToken(m[2]);
        if (!lit) { errors.push(`Line ${lineNo}: Invalid DEFAULT literal "${m[2]}".`); continue; }
        defaults[outName] = { literal: lit, line: lineNo };
        continue;
      }

      // FORBID <output> WHEN <cond>
      if ((m = line.match(/^FORBID\s+([A-Za-z][A-Za-z0-9_]*)\s+WHEN\s+(.+)$/i))) {
        const outName = m[1];
        try {
          const cond = parseSteExpr(m[2]);
          rules.push({
            id: `rule_${rules.length + 1}`,
            kind: 'FORBID',
            output: outName,
            value: { kind: 'bool', value: false, raw: 'false' },
            cond,
            cond_raw: m[2].trim(),
            line: lineNo,
            raw: line
          });
        } catch (err) {
          errors.push(`Line ${lineNo}: ${err.message}`);
        }
        continue;
      }

      // WHEN/IF <cond> THEN <output> (MUST BE | IS | =) <lit>
      if ((m = line.match(/^(?:WHEN|IF)\s+(.+?)\s+THEN\s+([A-Za-z][A-Za-z0-9_]*)\s+(?:MUST\s+BE|IS|=)\s+([A-Za-z0-9_-]+)$/i))) {
        const condRaw = m[1].trim();
        const outName = m[2];
        const lit = parseSteLiteralToken(m[3]);
        if (!lit) { errors.push(`Line ${lineNo}: Invalid rule value "${m[3]}".`); continue; }
        try {
          const cond = parseSteExpr(condRaw);
          rules.push({
            id: `rule_${rules.length + 1}`,
            kind: 'WHEN',
            output: outName,
            value: lit,
            cond,
            cond_raw: condRaw,
            line: lineNo,
            raw: line
          });
        } catch (err) {
          errors.push(`Line ${lineNo}: ${err.message}`);
        }
        continue;
      }

      // NEVER <cond>
      if ((m = line.match(/^NEVER\s+(.+)$/i))) {
        try {
          const expr = parseSteExpr(m[1]);
          invariants.push({
            name: `inv_never_${invariants.length + 1}`,
            kind: 'NEVER',
            expr,
            expr_raw: m[1].trim(),
            line: lineNo,
            raw: line
          });
        } catch (err) {
          errors.push(`Line ${lineNo}: ${err.message}`);
        }
        continue;
      }

      // ALWAYS <expr>
      if ((m = line.match(/^ALWAYS\s+(.+)$/i))) {
        try {
          const expr = parseSteExpr(m[1]);
          invariants.push({
            name: `inv_always_${invariants.length + 1}`,
            kind: 'ALWAYS',
            expr,
            expr_raw: m[1].trim(),
            line: lineNo,
            raw: line
          });
        } catch (err) {
          errors.push(`Line ${lineNo}: ${err.message}`);
        }
        continue;
      }

      // REQUIRE <cond> (FOR|BEFORE) <output> (IS|BECOMES|=) <lit>
      if ((m = line.match(/^REQUIRE\s+(.+?)\s+(?:FOR|BEFORE)\s+([A-Za-z][A-Za-z0-9_]*)\s+(?:IS|BECOMES|=)\s+([A-Za-z0-9_-]+)$/i))) {
        const condRaw = m[1].trim();
        const outName = m[2];
        const lit = parseSteLiteralToken(m[3]);
        if (!lit) { errors.push(`Line ${lineNo}: Invalid REQUIRE value "${m[3]}".`); continue; }
        try {
          const cond = parseSteExpr(condRaw);
          invariants.push({
            name: `inv_require_${invariants.length + 1}`,
            kind: 'REQUIRE',
            output: outName,
            value: lit,
            expr: cond,
            expr_raw: condRaw,
            line: lineNo,
            raw: line
          });
        } catch (err) {
          errors.push(`Line ${lineNo}: ${err.message}`);
        }
        continue;
      }

      // INVARIANT <name> : <expr>
      if ((m = line.match(/^INVARIANT\s+([A-Za-z][A-Za-z0-9_]*)\s*:\s*(.+)$/i))) {
        const invName = m[1];
        if (!validateSteIdent(invName, 'invariant', lineNo, errors)) continue;
        try {
          const expr = parseSteExpr(m[2]);
          invariants.push({
            name: invName,
            kind: 'INVARIANT',
            expr,
            expr_raw: m[2].trim(),
            line: lineNo,
            raw: line
          });
        } catch (err) {
          errors.push(`Line ${lineNo}: ${err.message}`);
        }
        continue;
      }

      errors.push(`Line ${lineNo}: Unrecognized Formal STE statement "${line}".`);
    }

    if (!inputs.length && !outputs.length && !rules.length && !invariants.length && !errors.length) {
      errors.push('Formal STE specification is empty.');
    }

    if (errors.length > 0) {
      return makeEngineError(ERROR_CODES.ERR_STE_PARSE_FAIL, errors[0], { errors });
    }

    return {
      ok: true,
      code: 'OK',
      ast: {
        enums,
        labels,
        inputs,
        outputs,
        defaults,
        rules,
        invariants,
        raw: canonicalizeSteText(raw),
        spec_hash: hashSteSpec(raw)
      }
    };
  }

  function steCanonicalType(rawType, enums) {
    if (rawType === 'Bool' || rawType === 'bool') return 'Bool';
    if (rawType === 'Nat' || rawType === 'nat') return 'Nat';
    if (rawType === 'Int' || rawType === 'int') return 'Int';
    if (enums && enums[rawType]) return rawType;
    return null;
  }

  function steCheckLiteralMatchesType(lit, type, enums, contextLabel, lineNo, errors) {
    if (type === 'Bool') {
      if (lit.kind !== 'bool') {
        errors.push(`Line ${lineNo}: ${contextLabel} expects Bool (true/false), got "${lit.raw}".`);
        return false;
      }
      return true;
    }
    if (type === 'Nat') {
      if (lit.kind !== 'num' || !Number.isInteger(lit.value) || lit.value < 0) {
        errors.push(`Line ${lineNo}: ${contextLabel} expects Nat (non-negative integer), got "${lit.raw}".`);
        return false;
      }
      return true;
    }
    if (type === 'Int') {
      if (lit.kind !== 'num' || !Number.isInteger(lit.value)) {
        errors.push(`Line ${lineNo}: ${contextLabel} expects Int (integer), got "${lit.raw}".`);
        return false;
      }
      return true;
    }
    const variants = enums && enums[type];
    if (variants) {
      if (lit.kind !== 'enum' || !variants.includes(lit.value)) {
        errors.push(`Line ${lineNo}: ${contextLabel} expects ${type} (${variants.join('|')}), got "${lit.raw}".`);
        return false;
      }
      return true;
    }
    errors.push(`Line ${lineNo}: Unknown type "${type}" for ${contextLabel}.`);
    return false;
  }

  function steCollectNumericBoundaries(expr, boundaryMap) {
    if (!expr) return;
    if (expr.kind === 'bin') {
      steCollectNumericBoundaries(expr.left, boundaryMap);
      steCollectNumericBoundaries(expr.right, boundaryMap);
    } else if (expr.kind === 'not') {
      steCollectNumericBoundaries(expr.expr, boundaryMap);
    } else if (expr.kind === 'cmp' && expr.literal && expr.literal.kind === 'num') {
      if (!boundaryMap[expr.field]) boundaryMap[expr.field] = new Set([0]);
      const k = expr.literal.value;
      boundaryMap[expr.field].add(k - 1);
      boundaryMap[expr.field].add(k);
      boundaryMap[expr.field].add(k + 1);
    }
  }

  function steTypeCheckExpr(expr, fieldMap, enums, allowOutputs, lineNo, errors) {
    if (!expr) return 'Bool';
    if (expr.kind === 'bool_lit') return 'Bool';
    if (expr.kind === 'var') {
      const f = fieldMap[expr.field];
      if (!f) {
        errors.push(`Line ${lineNo}: Unknown identifier "${expr.field}".`);
        return null;
      }
      if (f.role === 'output' && !allowOutputs) {
        errors.push(`Line ${lineNo}: Output "${expr.field}" cannot be used inside a rule WHEN condition.`);
        return null;
      }
      if (f.type !== 'Bool') {
        errors.push(`Line ${lineNo}: Non-Bool field "${expr.field}" (${f.type}) must use a comparison (IS, >=, etc.).`);
        return null;
      }
      return 'Bool';
    }
    if (expr.kind === 'not') {
      return steTypeCheckExpr(expr.expr, fieldMap, enums, allowOutputs, lineNo, errors);
    }
    if (expr.kind === 'bin') {
      steTypeCheckExpr(expr.left, fieldMap, enums, allowOutputs, lineNo, errors);
      steTypeCheckExpr(expr.right, fieldMap, enums, allowOutputs, lineNo, errors);
      return 'Bool';
    }
    if (expr.kind === 'cmp') {
      const f = fieldMap[expr.field];
      if (!f) {
        errors.push(`Line ${lineNo}: Unknown field "${expr.field}" in comparison.`);
        return null;
      }
      if (f.role === 'output' && !allowOutputs) {
        errors.push(`Line ${lineNo}: Output "${expr.field}" cannot be used inside a rule WHEN condition.`);
        return null;
      }
      if (['>=', '>', '<=', '<'].includes(expr.op) && f.type !== 'Nat' && f.type !== 'Int') {
        errors.push(`Line ${lineNo}: Operator "${expr.op}" requires Nat/Int, but "${expr.field}" is ${f.type}.`);
        return null;
      }
      steCheckLiteralMatchesType(expr.literal, f.type, enums, `field "${expr.field}"`, lineNo, errors);
      return 'Bool';
    }
    return 'Bool';
  }

  function steEvalExprJs(expr, inState, outState) {
    if (!expr) return false;
    if (expr.kind === 'bool_lit') return expr.value;
    if (expr.kind === 'var') {
      return Boolean(Object.prototype.hasOwnProperty.call(inState, expr.field) ? inState[expr.field] : outState[expr.field]);
    }
    if (expr.kind === 'not') return !steEvalExprJs(expr.expr, inState, outState);
    if (expr.kind === 'bin') {
      if (expr.op === 'AND') return steEvalExprJs(expr.left, inState, outState) && steEvalExprJs(expr.right, inState, outState);
      if (expr.op === 'OR') return steEvalExprJs(expr.left, inState, outState) || steEvalExprJs(expr.right, inState, outState);
      if (expr.op === 'IMPLIES') return (!steEvalExprJs(expr.left, inState, outState)) || steEvalExprJs(expr.right, inState, outState);
    }
    if (expr.kind === 'cmp') {
      const val = Object.prototype.hasOwnProperty.call(inState, expr.field) ? inState[expr.field] : outState[expr.field];
      const rhs = expr.literal.value;
      if (expr.op === '=') return val === rhs;
      if (expr.op === '!=') return val !== rhs;
      if (expr.op === '>=') return val >= rhs;
      if (expr.op === '>') return val > rhs;
      if (expr.op === '<=') return val <= rhs;
      if (expr.op === '<') return val < rhs;
    }
    return false;
  }

  function steDefaultValueForOutput(outSpec, ast) {
    const def = ast.defaults && ast.defaults[outSpec.name];
    if (def && def.literal) return def.literal.value;
    if (outSpec.type === 'Bool') return false;
    if (outSpec.type === 'Nat' || outSpec.type === 'Int') return 0;
    const variants = ast.enums && ast.enums[outSpec.type];
    return (variants && variants.length) ? variants[0] : '';
  }

  function steEvalSpecState(ast, inState) {
    const outState = {};
    for (const o of ast.outputs) {
      let chosen = undefined;
      for (const r of ast.rules) {
        if (r.output === o.name && steEvalExprJs(r.cond, inState, {})) {
          chosen = r.value.value;
          break;
        }
      }
      outState[o.name] = chosen !== undefined ? chosen : steDefaultValueForOutput(o, ast);
    }
    return outState;
  }

  function steBuildDomainValues(inputs, enums, boundaryMap) {
    let hasUnbounded = false;
    const domains = [];
    for (const inp of inputs) {
      if (inp.type === 'Bool') {
        domains.push({ name: inp.name, values: [false, true] });
      } else if (enums && enums[inp.type]) {
        domains.push({ name: inp.name, values: enums[inp.type].slice() });
      } else if (inp.type === 'Nat') {
        hasUnbounded = true;
        const set = boundaryMap[inp.name] || new Set([0, 1]);
        const vals = Array.from(set).filter(v => v >= 0).sort((a, b) => a - b);
        if (!vals.length) vals.push(0);
        domains.push({ name: inp.name, values: vals });
      } else if (inp.type === 'Int') {
        hasUnbounded = true;
        const set = boundaryMap[inp.name] || new Set([-1, 0, 1]);
        const vals = Array.from(set).sort((a, b) => a - b);
        domains.push({ name: inp.name, values: vals });
      }
    }
    return { domains, hasUnbounded };
  }

  function steGenerateStates(domains, maxStates) {
    if (!domains.length) return { states: [{}], sampled: false };
    let totalProduct = 1;
    for (const d of domains) totalProduct *= Math.max(1, d.values.length);
    if (totalProduct <= maxStates) {
      const states = [];
      const cur = {};
      const rec = (idx) => {
        if (idx === domains.length) {
          states.push(Object.assign({}, cur));
          return;
        }
        const d = domains[idx];
        for (const v of d.values) {
          cur[d.name] = v;
          rec(idx + 1);
        }
      };
      rec(0);
      return { states, sampled: false };
    }
    // Deterministic seeded PRNG sampling + edge corners
    const states = [];
    const seen = new Set();
    const pushState = (st) => {
      const key = JSON.stringify(st);
      if (seen.has(key)) return;
      seen.add(key);
      states.push(st);
    };
    const allMin = {};
    const allMax = {};
    for (const d of domains) {
      allMin[d.name] = d.values[0];
      allMax[d.name] = d.values[d.values.length - 1];
    }
    pushState(allMin);
    pushState(allMax);
    let seed = 0x5f3759df;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    let guard = 0;
    while (states.length < maxStates && guard < maxStates * 4) {
      guard++;
      const st = {};
      for (const d of domains) {
        st[d.name] = d.values[Math.floor(rand() * d.values.length)];
      }
      pushState(st);
    }
    return { states, sampled: true };
  }

  function analyzeSteSpec(astInput, opts = {}) {
    let ast = astInput;
    if (typeof astInput === 'string') {
      const parsed = parseSteSpec(astInput);
      if (!parsed.ok) return parsed;
      ast = parsed.ast;
    }
    if (!ast || typeof ast !== 'object') {
      return makeEngineError(ERROR_CODES.ERR_STE_PARSE_FAIL, 'Invalid STE AST.');
    }
    const maxStates = Math.max(16, Math.min(8192, Number(opts.maxStates) || STE_MAX_STATES));
    const typeErrors = [];
    const fieldMap = {};
    const normalizedInputs = [];
    const normalizedOutputs = [];

    for (const inp of ast.inputs || []) {
      const ct = steCanonicalType(inp.type, ast.enums);
      if (!ct) {
        typeErrors.push(`Line ${inp.line}: Unknown input type "${inp.type}" for "${inp.name}".`);
        continue;
      }
      fieldMap[inp.name] = { role: 'input', type: ct };
      normalizedInputs.push({ name: inp.name, type: ct, line: inp.line });
    }
    for (const out of ast.outputs || []) {
      const ct = steCanonicalType(out.type, ast.enums);
      if (!ct) {
        typeErrors.push(`Line ${out.line}: Unknown output type "${out.type}" for "${out.name}".`);
        continue;
      }
      fieldMap[out.name] = { role: 'output', type: ct };
      normalizedOutputs.push({ name: out.name, type: ct, line: out.line });
    }
    for (const [outName, defObj] of Object.entries(ast.defaults || {})) {
      const f = fieldMap[outName];
      if (!f || f.role !== 'output') {
        typeErrors.push(`Line ${defObj.line}: DEFAULT targets unknown output "${outName}".`);
        continue;
      }
      steCheckLiteralMatchesType(defObj.literal, f.type, ast.enums, `DEFAULT "${outName}"`, defObj.line, typeErrors);
    }
    const boundaryMap = {};
    for (const r of ast.rules || []) {
      const f = fieldMap[r.output];
      if (!f || f.role !== 'output') {
        typeErrors.push(`Line ${r.line}: Rule targets unknown output "${r.output}".`);
      } else {
        if (r.kind === 'FORBID' && f.type !== 'Bool') {
          typeErrors.push(`Line ${r.line}: FORBID requires Bool output, but "${r.output}" is ${f.type}.`);
        } else {
          steCheckLiteralMatchesType(r.value, f.type, ast.enums, `rule output "${r.output}"`, r.line, typeErrors);
        }
      }
      steTypeCheckExpr(r.cond, fieldMap, ast.enums, false, r.line, typeErrors);
      steCollectNumericBoundaries(r.cond, boundaryMap);
    }
    for (const inv of ast.invariants || []) {
      if (inv.kind === 'REQUIRE') {
        const f = fieldMap[inv.output];
        if (!f || f.role !== 'output') {
          typeErrors.push(`Line ${inv.line}: REQUIRE targets unknown output "${inv.output}".`);
        } else {
          steCheckLiteralMatchesType(inv.value, f.type, ast.enums, `REQUIRE output "${inv.output}"`, inv.line, typeErrors);
        }
        steTypeCheckExpr(inv.expr, fieldMap, ast.enums, true, inv.line, typeErrors);
      } else {
        steTypeCheckExpr(inv.expr, fieldMap, ast.enums, true, inv.line, typeErrors);
      }
      steCollectNumericBoundaries(inv.expr, boundaryMap);
    }

    if (typeErrors.length > 0) {
      return makeEngineError(ERROR_CODES.ERR_STE_TYPE_ERROR, typeErrors[0], { errors: typeErrors });
    }

    const normAst = {
      enums: cloneJson(ast.enums || {}),
      labels: cloneJson(ast.labels || {}),
      inputs: normalizedInputs,
      outputs: normalizedOutputs,
      defaults: cloneJson(ast.defaults || {}),
      rules: cloneJson(ast.rules || []),
      invariants: cloneJson(ast.invariants || []),
      raw: ast.raw || '',
      spec_hash: ast.spec_hash || hashSteSpec(ast.raw || '')
    };

    const { domains, hasUnbounded } = steBuildDomainValues(normalizedInputs, normAst.enums, boundaryMap);
    const { states, sampled } = steGenerateStates(domains, maxStates);
    const domainMode = sampled
      ? 'sampled'
      : (hasUnbounded ? 'partition_complete' : 'exhaustive_finite');

    const conflicts = [];
    const invariantFailures = [];
    const conflictPairs = new Set();
    const failedInvNames = new Set();

    for (const st of states) {
      // 1. Check pairwise rule conflicts for each output
      for (const o of normAst.outputs) {
        const fired = [];
        for (const r of normAst.rules) {
          if (r.output === o.name && steEvalExprJs(r.cond, st, {})) {
            fired.push(r);
          }
        }
        for (let i = 0; i < fired.length; i++) {
          for (let j = i + 1; j < fired.length; j++) {
            if (fired[i].value.value !== fired[j].value.value) {
              const pairKey = `${o.name}:${fired[i].id}:${fired[j].id}`;
              if (!conflictPairs.has(pairKey)) {
                conflictPairs.add(pairKey);
                conflicts.push({
                  output: o.name,
                  rule_a: fired[i].raw,
                  value_a: fired[i].value.raw,
                  rule_b: fired[j].raw,
                  value_b: fired[j].value.raw,
                  counterexample: st
                });
              }
            }
          }
        }
      }

      // 2. Evaluate executable semantics & check invariants
      const outSt = steEvalSpecState(normAst, st);
      for (const inv of normAst.invariants) {
        if (failedInvNames.has(inv.name)) continue;
        let holds = true;
        if (inv.kind === 'NEVER') {
          holds = !steEvalExprJs(inv.expr, st, outSt);
        } else if (inv.kind === 'ALWAYS' || inv.kind === 'INVARIANT') {
          holds = steEvalExprJs(inv.expr, st, outSt);
        } else if (inv.kind === 'REQUIRE') {
          if (outSt[inv.output] === inv.value.value) {
            holds = steEvalExprJs(inv.expr, st, outSt);
          }
        }
        if (!holds) {
          failedInvNames.add(inv.name);
          invariantFailures.push({
            invariant: inv.name,
            kind: inv.kind,
            rule: inv.raw,
            counterexample: st,
            output_at_counterexample: outSt
          });
        }
      }
    }

    if (conflicts.length > 0) {
      const c0 = conflicts[0];
      return makeEngineError(
        ERROR_CODES.ERR_STE_CONTRADICTION,
        `Rule conflict on "${c0.output}": assigns both ${c0.value_a} and ${c0.value_b} for state ${JSON.stringify(c0.counterexample)}.`,
        {
          domain_mode: domainMode,
          states_checked: states.length,
          conflicts,
          invariant_failures: invariantFailures,
          ast: normAst
        }
      );
    }

    if (invariantFailures.length > 0) {
      const f0 = invariantFailures[0];
      return makeEngineError(
        ERROR_CODES.ERR_STE_INVARIANT_VIOLATION,
        `Invariant "${f0.invariant}" violated (${f0.rule}) for state ${JSON.stringify(f0.counterexample)}.`,
        {
          domain_mode: domainMode,
          states_checked: states.length,
          conflicts: [],
          invariant_failures: invariantFailures,
          ast: normAst
        }
      );
    }

    return {
      ok: true,
      code: 'OK',
      domain_mode: domainMode,
      states_checked: states.length,
      has_unbounded_numeric: hasUnbounded,
      rule_count: normAst.rules.length,
      invariant_count: normAst.invariants.length,
      conflicts: [],
      invariant_failures: [],
      test_states: states,
      ast: normAst
    };
  }

  function steLeanLiteral(lit, fieldType) {
    if (lit.kind === 'bool') return lit.value ? 'true' : 'false';
    if (lit.kind === 'num') return lit.value < 0 ? `(${lit.value})` : String(lit.value);
    if (lit.kind === 'enum') return `${fieldType}.${lit.value}`;
    return String(lit.raw);
  }

  function steLeanExpr(expr, fieldMap, evalFnName, useOutputRef) {
    if (!expr) return 'false';
    if (expr.kind === 'bool_lit') return expr.value ? 'true' : 'false';
    if (expr.kind === 'var') {
      const f = fieldMap[expr.field];
      const ref = (f && f.role === 'output' && useOutputRef) ? `(${evalFnName} s).${expr.field}` : `s.${expr.field}`;
      return ref;
    }
    if (expr.kind === 'not') {
      return `(! (${steLeanExpr(expr.expr, fieldMap, evalFnName, useOutputRef)}))`;
    }
    if (expr.kind === 'bin') {
      const l = steLeanExpr(expr.left, fieldMap, evalFnName, useOutputRef);
      const r = steLeanExpr(expr.right, fieldMap, evalFnName, useOutputRef);
      if (expr.op === 'AND') return `(${l} && ${r})`;
      if (expr.op === 'OR') return `(${l} || ${r})`;
      if (expr.op === 'IMPLIES') return `((! (${l})) || (${r}))`;
    }
    if (expr.kind === 'cmp') {
      const f = fieldMap[expr.field];
      const ref = (f && f.role === 'output' && useOutputRef) ? `(${evalFnName} s).${expr.field}` : `s.${expr.field}`;
      const rhs = steLeanLiteral(expr.literal, f ? f.type : '');
      if (expr.op === '=') return `(${ref} == ${rhs})`;
      if (expr.op === '!=') return `(${ref} != ${rhs})`;
      return `(decide (${ref} ${expr.op} ${rhs}))`;
    }
    return 'false';
  }

  function toLeanPascalName(raw, fallback = 'Spec') {
    const clean = String(raw || '').replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
    if (!clean) return fallback;
    const parts = clean.split('_').filter(Boolean);
    const out = parts.map(p => p.charAt(0).toUpperCase() + p.slice(1)).join('');
    return /^[A-Za-z]/.test(out) ? out.slice(0, 32) : `${fallback}${out.slice(0, 24)}`;
  }

  function compileSteToLean(steText, opts = {}) {
    const parsed = parseSteSpec(steText);
    if (!parsed.ok) return parsed;
    const analysis = analyzeSteSpec(parsed.ast, opts);
    if (!analysis.ok) return analysis;
    const ast = analysis.ast;

    const rawPrefix = opts.module_name || opts.room_id || 'spec';
    const prefix = toLeanIdent(rawPrefix, 'spec');
    const pascal = toLeanPascalName(prefix, 'Spec');
    const inStruct = `${pascal}Input`;
    const outStruct = `${pascal}Output`;
    const evalFnName = `${prefix}_eval`;

    const fieldMap = {};
    for (const i of ast.inputs) fieldMap[i.name] = { role: 'input', type: i.type };
    for (const o of ast.outputs) fieldMap[o.name] = { role: 'output', type: o.type };

    const lines = [];
    const ns = opts.namespace ? String(opts.namespace).replace(/[^A-Za-z0-9_]/g, '_') : '';
    if (ns) {
      lines.push(`namespace ${ns}`);
      lines.push('');
    }
    lines.push(`-- Compiled deterministically from Formal STE (hash: ${ast.spec_hash})`);

    for (const [enumName, variants] of Object.entries(ast.enums)) {
      lines.push(`inductive ${enumName} where`);
      for (const v of variants) lines.push(`  | ${v}`);
      lines.push('deriving DecidableEq, Repr');
      lines.push('');
    }

    lines.push(`structure ${inStruct} where`);
    if (ast.inputs.length) {
      for (const i of ast.inputs) lines.push(`  ${i.name} : ${i.type}`);
    } else {
      lines.push('  unit_flag : Bool');
    }
    lines.push('deriving DecidableEq, Repr');
    lines.push('');

    lines.push(`structure ${outStruct} where`);
    if (ast.outputs.length) {
      for (const o of ast.outputs) lines.push(`  ${o.name} : ${o.type}`);
    } else {
      lines.push('  unit_ok : Bool');
    }
    lines.push('deriving DecidableEq, Repr');
    lines.push('');

    lines.push(`def ${evalFnName} (s : ${inStruct}) : ${outStruct} :=`);
    if (ast.outputs.length) {
      const fieldExprs = ast.outputs.map(o => {
        const outRules = ast.rules.filter(r => r.output === o.name);
        const defVal = steDefaultValueForOutput(o, ast);
        const defLit = o.type === 'Bool'
          ? (defVal ? 'true' : 'false')
          : (o.type === 'Nat' || o.type === 'Int'
            ? (defVal < 0 ? `(${defVal})` : String(defVal))
            : `${o.type}.${defVal}`);
        let expr = defLit;
        for (let i = outRules.length - 1; i >= 0; i--) {
          const r = outRules[i];
          const guard = steLeanExpr(r.cond, fieldMap, evalFnName, false);
          const val = steLeanLiteral(r.value, o.type);
          expr = `if ${guard} then ${val} else ${expr}`;
        }
        return `  ${o.name} := ${expr}`;
      });
      lines.push('  {');
      for (let i = 0; i < fieldExprs.length; i++) {
        lines.push(fieldExprs[i] + (i < fieldExprs.length - 1 ? ',' : ''));
      }
      lines.push('  }');
    } else {
      lines.push('  { unit_ok := true }');
    }
    lines.push('');

    const theoremNames = [];
    const usedTheoremNames = new Set([inStruct, outStruct, evalFnName]);
    const uniqueLeanThmName = (raw, fallback = 'thm') => {
      let base = String(raw || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 64);
      if (!base || !/^[a-z]/.test(base) || STE_LEAN_RESERVED.has(base) || LEAN_SYNTAX_STOPWORDS.has(base)) {
        base = fallback;
      }
      let cand = base;
      let n = 2;
      while (usedTheoremNames.has(cand)) {
        const suffix = `_${n++}`;
        cand = `${base.slice(0, 64 - suffix.length)}${suffix}`;
      }
      usedTheoremNames.add(cand);
      return cand;
    };
    // Pairwise rule disjointness theorems (when two rules assign different values to the same output)
    for (const o of ast.outputs) {
      const outRules = ast.rules.filter(r => r.output === o.name);
      for (let i = 0; i < outRules.length; i++) {
        for (let j = i + 1; j < outRules.length; j++) {
          if (outRules[i].value.value !== outRules[j].value.value) {
            const tName = uniqueLeanThmName(`${prefix}_disjoint_${o.name}_${i + 1}_${j + 1}`, 'disjoint_rule');
            theoremNames.push(tName);
            const g1 = steLeanExpr(outRules[i].cond, fieldMap, evalFnName, false);
            const g2 = steLeanExpr(outRules[j].cond, fieldMap, evalFnName, false);
            lines.push(`theorem ${tName} (s : ${inStruct}) :`);
            lines.push(`    (${g1} && ${g2}) = false := by`);
            lines.push('  grind');
            lines.push('');
          }
        }
      }
    }

    // Invariant theorems
    for (const inv of ast.invariants) {
      const tName = uniqueLeanThmName(`${prefix}_${inv.name}`, inv.name);
      theoremNames.push(tName);
      if (inv.kind === 'NEVER') {
        const cond = steLeanExpr(inv.expr, fieldMap, evalFnName, true);
        lines.push(`theorem ${tName} (s : ${inStruct}) :`);
        lines.push(`    ${cond} = false := by`);
        lines.push(`  grind [${evalFnName}]`);
        lines.push('');
      } else if (inv.kind === 'ALWAYS' || inv.kind === 'INVARIANT') {
        const cond = steLeanExpr(inv.expr, fieldMap, evalFnName, true);
        lines.push(`theorem ${tName} (s : ${inStruct}) :`);
        lines.push(`    ${cond} = true := by`);
        lines.push(`  grind [${evalFnName}]`);
        lines.push('');
      } else if (inv.kind === 'REQUIRE') {
        const cond = steLeanExpr(inv.expr, fieldMap, evalFnName, true);
        const f = fieldMap[inv.output];
        const rhs = steLeanLiteral(inv.value, f ? f.type : '');
        lines.push(`theorem ${tName} (s : ${inStruct}) :`);
        lines.push(`    (${evalFnName} s).${inv.output} = ${rhs} -> ${cond} = true := by`);
        lines.push(`  grind [${evalFnName}]`);
        lines.push('');
      }
    }

    // Ensure pure decision tables without explicit invariants still prove real non-vacuous theorems
    if (!ast.invariants.length && ast.rules.length) {
      for (let i = 0; i < ast.rules.length; i++) {
        const r = ast.rules[i];
        const f = fieldMap[r.output];
        const g = steLeanExpr(r.cond, fieldMap, evalFnName, false);
        const rhs = steLeanLiteral(r.value, f ? f.type : '');
        const tName = uniqueLeanThmName(`${prefix}_rule_${i + 1}`, `rule_${i + 1}`);
        theoremNames.push(tName);
        lines.push(`theorem ${tName} (s : ${inStruct}) (h : ${g} = true) :`);
        lines.push(`    (${evalFnName} s).${r.output} = ${rhs} := by`);
        lines.push(`  grind [${evalFnName}]`);
        lines.push('');
      }
    }

    if (ns) {
      lines.push(`end ${ns}`);
      lines.push('');
    }

    return {
      ok: true,
      code: 'OK',
      spec_hash: ast.spec_hash,
      canonical_ste: ast.raw,
      lean_code: lines.join('\n').trim() + '\n',
      theorem_names: theoremNames,
      eval_fn_name: evalFnName,
      ast,
      analysis: {
        ok: analysis.ok,
        code: analysis.code,
        domain_mode: analysis.domain_mode,
        states_checked: analysis.states_checked,
        has_unbounded_numeric: analysis.has_unbounded_numeric,
        rule_count: analysis.rule_count,
        invariant_count: analysis.invariant_count,
        conflicts: [],
        invariant_failures: []
      }
    };
  }

  function steJsExpr(expr, fieldMap) {
    if (!expr) return 'false';
    if (expr.kind === 'bool_lit') return expr.value ? 'true' : 'false';
    if (expr.kind === 'var') return `Boolean(s.${expr.field})`;
    if (expr.kind === 'not') return `(!(${steJsExpr(expr.expr, fieldMap)}))`;
    if (expr.kind === 'bin') {
      const l = steJsExpr(expr.left, fieldMap);
      const r = steJsExpr(expr.right, fieldMap);
      if (expr.op === 'AND') return `(${l} && ${r})`;
      if (expr.op === 'OR') return `(${l} || ${r})`;
      if (expr.op === 'IMPLIES') return `((!(${l})) || (${r}))`;
    }
    if (expr.kind === 'cmp') {
      const rhs = expr.literal.kind === 'enum' ? JSON.stringify(expr.literal.value) : String(expr.literal.value);
      if (expr.op === '=') return `(s.${expr.field} === ${rhs})`;
      if (expr.op === '!=') return `(s.${expr.field} !== ${rhs})`;
      return `(s.${expr.field} ${expr.op} ${rhs})`;
    }
    return 'false';
  }

  function compileSteToJs(astOrSteText, opts = {}) {
    let ast = astOrSteText;
    if (typeof astOrSteText === 'string') {
      const parsed = parseSteSpec(astOrSteText);
      if (!parsed.ok) return parsed;
      const checked = analyzeSteSpec(parsed.ast, opts);
      if (!checked.ok) return checked;
      ast = checked.ast;
    }
    if (!ast || typeof ast !== 'object') {
      return makeEngineError(ERROR_CODES.ERR_STE_PARSE_FAIL, 'Invalid STE AST.');
    }
    const rawFn = opts.fn_name || `eval_${toLeanIdent(opts.room_id || 'spec', 'spec')}`;
    const fnName = String(rawFn).replace(/[^A-Za-z0-9_$]/g, '') || 'eval_spec';
    const filename = String(opts.filename || `${fnName}.js`).trim() || `${fnName}.js`;
    const fieldMap = {};
    for (const i of ast.inputs || []) fieldMap[i.name] = { role: 'input', type: i.type };

    const outLines = [
      `// Verified-by-construction from Formal STE (hash: ${ast.spec_hash})`,
      `function ${fnName}(input) {`,
      '  const s = (input && typeof input === "object") ? input : {};',
      '  const out = {};'
    ];
    for (const o of ast.outputs || []) {
      const outRules = (ast.rules || []).filter(r => r.output === o.name);
      const defVal = steDefaultValueForOutput(o, ast);
      const defSrc = JSON.stringify(defVal);
      if (!outRules.length) {
        outLines.push(`  out.${o.name} = ${defSrc};`);
      } else {
        for (let i = 0; i < outRules.length; i++) {
          const r = outRules[i];
          const condSrc = steJsExpr(r.cond, fieldMap);
          const valSrc = JSON.stringify(r.value.value);
          outLines.push(`  ${i === 0 ? 'if' : 'else if'} (${condSrc}) { out.${o.name} = ${valSrc}; }`);
        }
        outLines.push(`  else { out.${o.name} = ${defSrc}; }`);
      }
    }
    outLines.push('  return out;');
    outLines.push('}');

    return {
      ok: true,
      code: outLines.join('\n') + '\n',
      fn_name: fnName,
      filename,
      language: 'javascript',
      spec_hash: ast.spec_hash
    };
  }

  function generateSteConformanceAssertions(astOrSteText, fnName = 'eval_spec', opts = {}) {
    const analysis = (astOrSteText && astOrSteText.test_states && astOrSteText.ast)
      ? astOrSteText
      : analyzeSteSpec(astOrSteText, opts);
    if (!analysis || !analysis.ok) return { ok: false, assertions: [], error: (analysis && analysis.error) || 'Invalid STE spec.' };
    const ast = analysis.ast;
    const safeFn = String(fnName || 'eval_spec').replace(/[^A-Za-z0-9_$]/g, '') || 'eval_spec';
    const cases = (analysis.test_states || []).slice(0, 2048).map(st => ({
      in: st,
      out: steEvalSpecState(ast, st)
    }));
    const payloadJson = JSON.stringify(cases);
    const label = `STE formal oracle (${cases.length} states, ${analysis.domain_mode})`;
    const assertion = `assert((() => { const __cases = ${payloadJson}; for (let __i = 0; __i < __cases.length; __i++) { const __c = __cases[__i]; const __got = ${safeFn}(__c.in); if (JSON.stringify(__got) !== JSON.stringify(__c.out)) { throw new Error('STE mismatch at state ' + JSON.stringify(__c.in) + ': expected ' + JSON.stringify(__c.out) + ', got ' + JSON.stringify(__got)); } } return true; })(), ${JSON.stringify(label)});`;
    return {
      ok: true,
      assertions: [assertion],
      cases_count: cases.length,
      domain_mode: analysis.domain_mode
    };
  }

  // Verified-by-construction from Formal STE (room-exo-lean-conformance, hash: a27309720046352e)
  function evalLeanCertificationGate(input) {
    const s = (input && typeof input === 'object') ? input : {};
    const out = {};
    if (((s.tier0_ok === false) || (s.zero_egress_ok === false))) { out.accuracy_100_certified = false; }
    else if ((((((s.tier0_ok === true) && (s.lean_exit_code === 0)) && (s.spec_hash_matches === true)) && (s.zero_egress_ok === true)) && ((s.impl_status === 'VERIFIED_BY_CONSTRUCTION') || (s.impl_status === 'EXHAUSTIVELY_VERIFIED')))) { out.accuracy_100_certified = true; }
    else { out.accuracy_100_certified = false; }
    return out;
  }

  function certifyRoomFormalAccuracy(room, opts = {}) {
    const r = (room && typeof room === 'object') ? room : {};
    const steText = String(opts.ste_spec !== undefined ? opts.ste_spec : (r.ste_spec || '')).trim();
    if (!steText) {
      return {
        ok: false,
        code: ERROR_CODES.ERR_STE_UNVERIFIED_SPEC,
        room_id: r.id || null,
        title: r.title || '',
        tier0_ok: false,
        lean_verified: false,
        impl_status: 'NO_STE_SPEC',
        accuracy_100_certified: false,
        verdict: 'Not certified: no Formal STE specification attached to this room.',
        missing_gates: ['ste_spec', 'lean4_proof', 'implementation_conformance']
      };
    }

    const analysis = analyzeSteSpec(steText, opts);
    if (!analysis.ok) {
      return {
        ok: false,
        code: analysis.code || ERROR_CODES.ERR_STE_CONTRADICTION,
        room_id: r.id || null,
        title: r.title || '',
        tier0_ok: false,
        lean_verified: false,
        impl_status: 'SPEC_INVALID',
        accuracy_100_certified: false,
        verdict: `Not certified: ${analysis.error}`,
        error: analysis.error,
        conflicts: analysis.conflicts || [],
        invariant_failures: analysis.invariant_failures || [],
        missing_gates: ['tier0_consistency', 'lean4_proof', 'implementation_conformance']
      };
    }

    const specHash = analysis.ast.spec_hash;
    const lv = (opts.lean_verification !== undefined ? opts.lean_verification : r.lean_verification) || null;
    const leanVerified = Boolean(
      lv &&
      lv.status === 'VERIFIED' &&
      lv.backend === 'lean4' &&
      Number(lv.exit_code) === 0 &&
      (!lv.spec_hash || lv.spec_hash === specHash)
    );

    const art = r.output_artifact && typeof r.output_artifact === 'object' ? r.output_artifact : null;
    const code = opts.code !== undefined ? String(opts.code || '') : String((art && art.code) || '');
    let fnName = String(opts.fn_name || '').trim();
    if (!fnName && code) {
      const fnMatch = code.match(/\bfunction\s+([A-Za-z0-9_$]+)\s*\(/);
      fnName = fnMatch ? fnMatch[1] : `eval_${toLeanIdent(r.id || 'spec', 'spec')}`;
    }
    const generatedMatchesHash = Boolean(
      art &&
      art.generated_from_ste_hash &&
      art.generated_from_ste_hash === specHash &&
      opts.code === undefined
    );

    let implStatus = 'NO_IMPLEMENTATION';
    let sandboxError = '';
    let casesChecked = 0;

    if (code.trim()) {
      if (typeof opts.runSandboxFn !== 'function') {
        implStatus = 'UNCHECKED_NO_SANDBOX';
      } else {
        const scan = scanSideEffectsAndDrift(code, r.logic_contract || {});
        const catchScan = scan.ok ? scanSilentCatches(code) : null;
        if (!scan.ok) {
          implStatus = 'FAILED';
          sandboxError = scan.error;
        } else if (!catchScan.ok) {
          implStatus = 'FAILED';
          sandboxError = catchScan.error;
        } else {
          const oracle = generateSteConformanceAssertions(analysis, fnName || 'eval_spec');
          casesChecked = oracle.cases_count || 0;
          const sb = opts.runSandboxFn(code, oracle.assertions);
          if (!sb || !sb.ok) {
            implStatus = 'FAILED';
            sandboxError = (sb && sb.error) || 'Formal STE oracle check failed.';
          } else if (generatedMatchesHash) {
            implStatus = 'VERIFIED_BY_CONSTRUCTION';
          } else if (analysis.domain_mode === 'exhaustive_finite' || analysis.domain_mode === 'partition_complete') {
            implStatus = 'EXHAUSTIVELY_VERIFIED';
          } else {
            implStatus = 'BOUNDARY_VERIFIED';
          }
        }
      }
    }

    const missingGates = [];
    if (!leanVerified) missingGates.push('lean4_proof');
    if (implStatus !== 'VERIFIED_BY_CONSTRUCTION' && implStatus !== 'EXHAUSTIVELY_VERIFIED') {
      missingGates.push(implStatus === 'BOUNDARY_VERIFIED' ? 'exhaustive_proof_or_verified_codegen' : 'implementation_conformance');
    }
    const gateDecision = evalLeanCertificationGate({
      tier0_ok: Boolean(analysis.ok),
      lean_exit_code: (lv && lv.status === 'VERIFIED' && lv.backend === 'lean4') ? Number(lv.exit_code) : -1,
      spec_hash_matches: Boolean(lv && (!lv.spec_hash || lv.spec_hash === specHash)),
      zero_egress_ok: implStatus !== 'FAILED',
      impl_status: implStatus
    });
    const accuracy100 = Boolean(gateDecision.accuracy_100_certified);

    let verdict;
    if (accuracy100) {
      verdict = `100% formally accurate (${implStatus}, Lean 4 kernel verified, ${analysis.states_checked} states checked, hash ${specHash}).`;
    } else if (implStatus === 'FAILED') {
      verdict = `FAILED implementation conformance: ${sandboxError}`;
    } else {
      verdict = `Not yet 100% certified. Missing: ${missingGates.join(', ')}.`;
    }

    return {
      ok: implStatus !== 'FAILED',
      code: implStatus === 'FAILED' ? ERROR_CODES.ERR_IO_CONFORMANCE_FAIL : (accuracy100 ? 'OK' : ERROR_CODES.ERR_STE_UNVERIFIED_SPEC),
      room_id: r.id || null,
      title: r.title || '',
      spec_hash: specHash,
      domain_mode: analysis.domain_mode,
      states_checked: analysis.states_checked,
      cases_checked: casesChecked,
      tier0_ok: true,
      lean_verified: leanVerified,
      impl_status: implStatus,
      accuracy_100_certified: accuracy100,
      missing_gates: missingGates,
      error: sandboxError || '',
      verdict,
      certified_at: nowIso()
    };
  }

  function checkCrossRoomSteConsistency(rawState, projectId) {
    const state = (rawState && rawState.rooms && !Array.isArray(rawState.rooms))
      ? rawState
      : ensureConsoleState(rawState);
    const rooms = getRoomsMap(state);
    const scope = getProjectScope(state, projectId !== undefined ? projectId : state.active_project_id);
    const steRooms = Object.values(rooms).filter(r =>
      r && r.state !== 'STALE' && (scope.is_all || scope.room_ids.has(r.id)) && String(r.ste_spec || '').trim()
    );

    const parsedRooms = [];
    const roomErrors = [];
    for (const r of steRooms) {
      const analysis = analyzeSteSpec(r.ste_spec);
      if (!analysis.ok) {
        roomErrors.push({ room_id: r.id, title: r.title, code: analysis.code, error: analysis.error });
      } else {
        parsedRooms.push({ room: r, ast: analysis.ast, analysis });
      }
    }

    const conflicts = [];
    for (let i = 0; i < parsedRooms.length; i++) {
      for (let j = i + 1; j < parsedRooms.length; j++) {
        const A = parsedRooms[i];
        const B = parsedRooms[j];
        const sharedOutputs = A.ast.outputs.filter(oa => B.ast.outputs.some(ob => ob.name === oa.name && ob.type === oa.type));
        if (!sharedOutputs.length) continue;

        // Build union of input domains
        const unionInputMap = new Map();
        const unionEnums = Object.assign({}, A.ast.enums, B.ast.enums);
        const boundaryMap = {};
        for (const inp of [...A.ast.inputs, ...B.ast.inputs]) {
          if (!unionInputMap.has(inp.name)) unionInputMap.set(inp.name, inp);
        }
        for (const r of [...A.ast.rules, ...B.ast.rules]) steCollectNumericBoundaries(r.cond, boundaryMap);
        const { domains } = steBuildDomainValues(Array.from(unionInputMap.values()), unionEnums, boundaryMap);
        const { states } = steGenerateStates(domains, 1024);

        const seenPair = new Set();
        for (const out of sharedOutputs) {
          const rulesA = A.ast.rules.filter(r => r.output === out.name);
          const rulesB = B.ast.rules.filter(r => r.output === out.name);
          for (const st of states) {
            const matchA = rulesA.find(r => steEvalExprJs(r.cond, st, {}));
            const matchB = rulesB.find(r => steEvalExprJs(r.cond, st, {}));
            if (matchA && matchB && matchA.value.value !== matchB.value.value) {
              const key = `${A.room.id}:${B.room.id}:${out.name}`;
              if (!seenPair.has(key)) {
                seenPair.add(key);
                conflicts.push({
                  room_a: { id: A.room.id, title: A.room.title },
                  room_b: { id: B.room.id, title: B.room.title },
                  output: out.name,
                  value_a: matchA.value.raw,
                  value_b: matchB.value.raw,
                  rule_a: matchA.raw,
                  rule_b: matchB.raw,
                  counterexample: st
                });
              }
            }
          }
        }
      }
    }

    return {
      ok: roomErrors.length === 0 && conflicts.length === 0,
      code: conflicts.length ? ERROR_CODES.ERR_STE_CONTRADICTION : (roomErrors.length ? roomErrors[0].code : 'OK'),
      project_id: scope.project_id,
      rooms_checked: steRooms.length,
      room_errors: roomErrors,
      conflicts
    };
  }

  function compileProjectSteBundleToLean(rawState, projectId) {
    const state = (rawState && rawState.rooms && !Array.isArray(rawState.rooms))
      ? rawState
      : ensureConsoleState(rawState);
    const rooms = getRoomsMap(state);
    const scope = getProjectScope(state, projectId !== undefined ? projectId : state.active_project_id);
    const steRooms = Object.values(rooms).filter(r =>
      r && r.state !== 'STALE' && (scope.is_all || scope.room_ids.has(r.id)) && String(r.ste_spec || '').trim()
    );

    const blocks = [];
    const compiledRooms = [];
    const errors = [];
    const usedNs = new Set();
    for (const r of steRooms) {
      const baseNs = `Room_${toLeanPascalName(r.id, 'R')}`;
      let ns = baseNs;
      let nsIdx = 2;
      while (usedNs.has(ns)) ns = `${baseNs}_${nsIdx++}`;
      usedNs.add(ns);
      const comp = compileSteToLean(r.ste_spec, { room_id: r.id, namespace: ns });
      if (!comp.ok) {
        errors.push({ room_id: r.id, title: r.title, code: comp.code, error: comp.error });
        continue;
      }
      blocks.push(comp.lean_code);
      compiledRooms.push({
        room_id: r.id,
        title: r.title,
        namespace: ns,
        spec_hash: comp.spec_hash,
        theorem_names: comp.theorem_names,
        domain_mode: comp.analysis.domain_mode,
        states_checked: comp.analysis.states_checked
      });
    }

    return {
      ok: errors.length === 0,
      code: errors.length ? errors[0].code : 'OK',
      project_id: scope.project_id,
      room_count: steRooms.length,
      compiled_rooms: compiledRooms,
      errors,
      lean_code: blocks.join('\n')
    };
  }

  function getSteLanguageRulebook() {
    const rosettaStone = [
      {
        ste_syntax: 'ENUM <Name> : A, B, C',
        human_meaning: 'Defines a closed list of allowed states/labels (no other values exist).',
        lean4_representation: 'inductive <Name> where | A | B | C deriving DecidableEq, Repr',
        what_it_proves: 'Exhaustive finite state space — rules and proofs cover every possible label with zero typos or mystery values.'
      },
      {
        ste_syntax: 'INPUT <name> : Bool | Nat | Int | <Enum>',
        human_meaning: 'Declares a fact or measurement entering the decision.',
        lean4_representation: 'Field in structure <Spec>Input where <name> : <Type>',
        what_it_proves: 'Type safety — every rule and invariant can only inspect declared, properly typed inputs.'
      },
      {
        ste_syntax: 'OUTPUT <name> : <Type> [DEFAULT <val>]',
        human_meaning: 'Declares the decision or result produced, plus its fallback when no rule fires.',
        lean4_representation: 'Field in structure <Spec>Output + fallback branch in def <spec>_eval',
        what_it_proves: 'Total deterministic function — every possible input produces a valid typed output (no undefined/null holes).'
      },
      {
        ste_syntax: 'DEFAULT <output> IS <val>',
        human_meaning: 'Sets the safe fallback value for an output when no WHEN/FORBID rule matches.',
        lean4_representation: 'Final else <val> branch inside def <spec>_eval',
        what_it_proves: 'Fail-safe default behavior is explicitly encoded in the verified model.'
      },
      {
        ste_syntax: 'WHEN <cond> THEN <output> MUST BE <val>',
        human_meaning: 'Whenever <cond> holds, <output> must equal <val>. (Alias: IF ... THEN ... IS ...)',
        lean4_representation: 'if <cond> then <val> else ... + pairwise disjointness theorem (g1 && g2) = false',
        what_it_proves: 'No two rules disagree on any input (ERR_STE_CONTRADICTION caught instantly and proved disjoint in Lean 4).'
      },
      {
        ste_syntax: 'FORBID <output> WHEN <cond>',
        human_meaning: 'Hard block: whenever <cond> holds, Bool <output> must be false.',
        lean4_representation: 'Shorthand for WHEN <cond> THEN <output> MUST BE false',
        what_it_proves: 'Safety block cannot be silently bypassed by any overlapping rule.'
      },
      {
        ste_syntax: 'NEVER <cond>',
        human_meaning: 'This forbidden combination of inputs and outputs must NEVER happen in any universe.',
        lean4_representation: 'theorem <spec>_inv_never_N (s) : <cond> = false := by grind [<spec>_eval]',
        what_it_proves: 'Universal mathematical impossibility checked by the Lean 4 kernel over all inputs.'
      },
      {
        ste_syntax: 'ALWAYS <expr>',
        human_meaning: 'This statement must ALWAYS hold true for every input and output.',
        lean4_representation: 'theorem <spec>_inv_always_N (s) : <expr> = true := by grind [<spec>_eval]',
        what_it_proves: 'Universal mathematical guarantee checked by the Lean 4 kernel.'
      },
      {
        ste_syntax: 'REQUIRE <cond> FOR <output> IS <val>',
        human_meaning: 'The decision <output> may only become <val> when prerequisite <cond> is true.',
        lean4_representation: 'theorem <spec>_inv_require_N (s) : (<spec>_eval s).<output> = <val> -> <cond> = true := by grind',
        what_it_proves: 'Mandatory gating invariant — proves no execution path grants <val> without satisfying <cond>.'
      },
      {
        ste_syntax: 'INVARIANT <name> : <expr>',
        human_meaning: 'A named mathematical promise (use AND, OR, NOT, IMPLIES, IS, IS NOT, >=, >, <=, <).',
        lean4_representation: 'theorem <spec>_<name> (s) : <expr> = true := by grind [<spec>_eval]',
        what_it_proves: 'Named, auditable Lean 4 theorem tying plain-English intent directly to a kernel proof.'
      },
      {
        ste_syntax: 'AS "plain-English meaning" / LABEL <symbol> AS "meaning"',
        human_meaning: 'Attaches everyday human words to any INPUT, OUTPUT, ENUM, or enum value (does not change Lean 4 math).',
        lean4_representation: '(Metadata only — Lean 4 proves the exact same identifiers underneath.)',
        what_it_proves: 'Lets humans read the AI\'s rules in normal English and verify the AI means exactly what the human said.'
      }
    ];

    const wordToSteExamples = [
      {
        human_words: 'Never let dispatch happen when admin override is active, and require at least 11 HOS hours and clear clearinghouse before status becomes AVAILABLE.',
        ste_example: [
          'ENUM DriverStatus : PENDING, AVAILABLE, LOCKED AS "Driver dispatch status"',
          'LABEL AVAILABLE AS "Ready for loads"',
          'LABEL LOCKED AS "Held by admin"',
          'INPUT clearinghouse_clear : Bool AS "Clearinghouse check passed"',
          'INPUT hos_hours : Nat AS "Driver remaining driving hours"',
          'INPUT admin_override : Bool AS "Admin took over the driver chat"',
          'OUTPUT allow_dispatch : Bool DEFAULT false AS "Allow dispatching this driver"',
          'OUTPUT status : DriverStatus DEFAULT PENDING AS "Driver status"',
          'FORBID allow_dispatch WHEN admin_override IS true',
          'WHEN admin_override IS true THEN status MUST BE LOCKED',
          'WHEN admin_override IS false AND clearinghouse_clear IS true AND hos_hours >= 11 THEN allow_dispatch MUST BE true',
          'WHEN admin_override IS false AND clearinghouse_clear IS true AND hos_hours >= 11 THEN status MUST BE AVAILABLE',
          'NEVER admin_override IS true AND allow_dispatch IS true',
          'REQUIRE hos_hours >= 11 FOR allow_dispatch IS true',
          'REQUIRE clearinghouse_clear IS true FOR status IS AVAILABLE',
          'INVARIANT override_locks : admin_override IS true IMPLIES status IS LOCKED'
        ].join('\n')
      }
    ];

    const errorGuide = [
      {
        category: 'SYNTAX_ERROR',
        meaning: 'Statement format, keyword, operator, or delimiter is invalid.',
        how_to_fix: 'Use one valid STE statement per line (ENUM/INPUT/OUTPUT/DEFAULT/WHEN/FORBID/NEVER/ALWAYS/REQUIRE/INVARIANT) with balanced parentheses.'
      },
      {
        category: 'INFORMAL_PROOF_OR_STUB',
        meaning: 'Submitted plain prose, sorry/admit placeholder, Prop := True stub, or a vacuous proof instead of real formal logic.',
        how_to_fix: 'Do not write informal explanations or sorry/admit. Write Formal STE statements and let Penny compile them to zero-sorry Lean 4.'
      },
      {
        category: 'TYPE_ERROR',
        meaning: 'Unknown field name, missing comparison on Nat/Int/Enum, or mismatched literal type.',
        how_to_fix: 'Declare every field via INPUT/OUTPUT first, use IS/IS NOT for Bool/Enum, and >=/>/<=/< only for Nat/Int.'
      },
      {
        category: 'CONTRADICTION',
        meaning: 'Two rules can fire on the same input state and assign different values to the same output.',
        how_to_fix: 'Inspect the exact counterexample returned and tighten one guard (e.g., add AND admin_override IS false) so guards are mutually exclusive.'
      },
      {
        category: 'INVARIANT_VIOLATION',
        meaning: 'Your rules violate one of your own NEVER/ALWAYS/REQUIRE/INVARIANT promises at a concrete input state.',
        how_to_fix: 'Inspect the counterexample and tighten the offending WHEN rule condition or revise the invariant if the promise was wrong.'
      },
      {
        category: 'SPEC_WEAKENED',
        meaning: 'The Lean 4 theorem dropped required IF preconditions, turned trivial, or did not match the room rules.',
        how_to_fix: 'Keep every required precondition from logic_contract.if_inputs and domain terms aligned with the room rules.'
      },
      {
        category: 'LEAN_KERNEL_ERROR',
        meaning: 'Lean 4 compiler rejected the theorem or proof tactic (e.g., unsolved goal or grind failure).',
        how_to_fix: 'Prefer compiling from Formal STE via penny_compile_ste; if editing raw Lean, inspect diagnostics line numbers and remove unproven claims.'
      },
      {
        category: 'IMPL_MISMATCH',
        meaning: 'JavaScript implementation disagrees with the formal STE oracle, uses forbidden side effects, or has an empty catch block.',
        how_to_fix: 'Fix the failing state mismatch or emit verified-by-construction JS via emit_verified_js: true.'
      }
    ];

    const mdLines = [
      '# Formal STE ↔ Lean 4 Language Rulebook (AI + Human Shared Reference)',
      'Room ID: room-method-ste-rulebook | Purpose: Let AI write verified math without raw Lean boilerplate, and let humans confirm the AI means exactly what the human said.',
      '',
      '## 1. Rosetta Stone (STE → Human Meaning → Lean 4 Math → What It Proves)'
    ];
    for (const row of rosettaStone) {
      mdLines.push(`- \`${row.ste_syntax}\``);
      mdLines.push(`  Human: ${row.human_meaning}`);
      mdLines.push(`  Lean 4: ${row.lean4_representation}`);
      mdLines.push(`  Proves: ${row.what_it_proves}`);
    }
    mdLines.push('', '## 2. Expression Operators, Human Labels & Precedence');
    mdLines.push('- Add `AS "plain-English meaning"` on any `ENUM`, `INPUT`, or `OUTPUT` (or standalone `LABEL <value> AS "..."`) so humans see everyday wording instead of code names.');
    mdLines.push('- Lowest to highest: `IMPLIES` → `OR` → `AND` → `NOT` → `( ... )` → comparisons (`IS`, `IS NOT`, `=`, `!=`, `>=`, `>`, `<=`, `<`).');
    mdLines.push('- Identifiers cannot be Lean 4 reserved keywords (`def`, `theorem`, `if`, `then`, `else`, `sorry`, `admit`, `true`, `false`, etc.).');
    mdLines.push('', '## 3. Translating Everyday Words to Formal STE (Example)');
    mdLines.push(`Human says: "${wordToSteExamples[0].human_words}"`);
    mdLines.push(wordToSteExamples[0].ste_example);
    mdLines.push('', '## 4. When Penny Rejects a Proof — Error Categories & Fixes');
    for (const eg of errorGuide) {
      mdLines.push(`- [${eg.category}] ${eg.meaning} Fix: ${eg.how_to_fix}`);
    }
    mdLines.push('', '## 5. Honest 100% Certification Rule');
    mdLines.push('Penny ONLY marks accuracy_100_certified = true when: (1) Tier-0 STE consistency passes with zero contradictions, (2) real Lean 4 compiles with exit_code 0 and matching spec_hash, and (3) the implementation passes zero-egress oracle + drift + silent-catch checks as VERIFIED_BY_CONSTRUCTION or EXHAUSTIVELY_VERIFIED.');

    return {
      room_id: 'room-method-ste-rulebook',
      title: 'Formal STE ↔ Lean 4 Language Rulebook',
      rosetta_stone: rosettaStone,
      word_to_ste_examples: wordToSteExamples,
      error_guide: errorGuide,
      markdown: mdLines.join('\n')
    };
  }

  function formatSteRulebookView() {
    return getSteLanguageRulebook().markdown;
  }

  function steLabelOf(sym, labels) {
    const s = String(sym || '');
    if (labels && labels[s]) return labels[s];
    if (s === 'true' || s === 'false' || /^-?\d+$/.test(s)) return s;
    return s.replace(/_/g, ' ');
  }

  function humanizeSteExprPlain(expr, labels = {}) {
    if (!expr) return 'false';
    if (expr.kind === 'bool_lit') return expr.value ? 'true' : 'false';
    if (expr.kind === 'var') return `"${steLabelOf(expr.field, labels)}" is true`;
    if (expr.kind === 'not') return `NOT (${humanizeSteExprPlain(expr.expr, labels)})`;
    if (expr.kind === 'bin') {
      const l = humanizeSteExprPlain(expr.left, labels);
      const r = humanizeSteExprPlain(expr.right, labels);
      if (expr.op === 'AND') return `${l} AND ${r}`;
      if (expr.op === 'OR') return `(${l} OR ${r})`;
      if (expr.op === 'IMPLIES') return `if ${l}, then ${r}`;
    }
    if (expr.kind === 'cmp') {
      const fLbl = steLabelOf(expr.field, labels);
      const rawRhs = expr.literal ? expr.literal.raw : '';
      const rhs = (expr.literal && expr.literal.kind === 'enum' && labels && labels[rawRhs])
        ? `"${labels[rawRhs]}"`
        : rawRhs;
      if (expr.op === '=') return `"${fLbl}" is ${rhs}`;
      if (expr.op === '!=') return `"${fLbl}" is not ${rhs}`;
      if (expr.op === '>=') return `"${fLbl}" is at least ${rhs}`;
      if (expr.op === '>') return `"${fLbl}" is greater than ${rhs}`;
      if (expr.op === '<=') return `"${fLbl}" is at most ${rhs}`;
      if (expr.op === '<') return `"${fLbl}" is less than ${rhs}`;
    }
    return '';
  }

  function explainSteInPlainEnglish(steText) {
    const parsed = parseSteSpec(steText);
    if (!parsed.ok) {
      return {
        ok: false,
        code: parsed.code,
        error: parsed.error,
        lines: [],
        summary_text: `Cannot translate invalid Formal STE: ${parsed.error}`
      };
    }
    const ast = parsed.ast;
    const labels = ast.labels || {};
    const valLbl = (lit) => (lit && lit.kind === 'enum' && labels[lit.raw]) ? `"${labels[lit.raw]}"` : (lit ? lit.raw : '');
    const lines = [];
    for (const [enumName, variants] of Object.entries(ast.enums || {})) {
      const niceVars = variants.map(v => labels[v] ? `${labels[v]} (${v})` : v).join(', ');
      lines.push({
        ste: `ENUM ${enumName} : ${variants.join(', ')}`,
        plain_english: `The category "${steLabelOf(enumName, labels)}" can only be one of: ${niceVars}.`,
        lean_role: 'Type Constraint (inductive)'
      });
    }
    for (const inp of ast.inputs || []) {
      lines.push({
        ste: `INPUT ${inp.name} : ${inp.type}`,
        plain_english: `Input fact "${steLabelOf(inp.name, labels)}" has type ${inp.type}.`,
        lean_role: 'Input Fact (SpecInput field)'
      });
    }
    for (const out of ast.outputs || []) {
      const defObj = ast.defaults && ast.defaults[out.name];
      const defPhrase = defObj ? `, defaulting to ${valLbl(defObj.literal)} if no rule matches` : '';
      lines.push({
        ste: `OUTPUT ${out.name} : ${out.type}${defObj ? ' DEFAULT ' + defObj.literal.raw : ''}`,
        plain_english: `Decision output "${steLabelOf(out.name, labels)}" has type ${out.type}${defPhrase}.`,
        lean_role: 'Decision Output (SpecOutput field)'
      });
    }
    for (const r of ast.rules || []) {
      if (r.kind === 'FORBID') {
        lines.push({
          ste: r.raw,
          plain_english: `Block "${steLabelOf(r.output, labels)}" (force false) whenever ${humanizeSteExprPlain(r.cond, labels)}.`,
          lean_role: 'Hard Block Rule (disjointness proved)'
        });
      } else {
        lines.push({
          ste: r.raw,
          plain_english: `Whenever ${humanizeSteExprPlain(r.cond, labels)}, set "${steLabelOf(r.output, labels)}" to ${valLbl(r.value)}.`,
          lean_role: 'Decision Rule (disjointness proved)'
        });
      }
    }
    for (const inv of ast.invariants || []) {
      if (inv.kind === 'NEVER') {
        lines.push({
          ste: inv.raw,
          plain_english: `Guarantee: it must NEVER happen that ${humanizeSteExprPlain(inv.expr, labels)}.`,
          lean_role: 'Lean 4 Safety Theorem (= false)'
        });
      } else if (inv.kind === 'ALWAYS') {
        lines.push({
          ste: inv.raw,
          plain_english: `Guarantee: it must ALWAYS be true that ${humanizeSteExprPlain(inv.expr, labels)}.`,
          lean_role: 'Lean 4 Universal Theorem (= true)'
        });
      } else if (inv.kind === 'REQUIRE') {
        lines.push({
          ste: inv.raw,
          plain_english: `Safety rule: "${steLabelOf(inv.output, labels)}" can only be ${valLbl(inv.value)} if ${humanizeSteExprPlain(inv.expr, labels)}.`,
          lean_role: 'Lean 4 Precondition Gate (→)'
        });
      } else {
        lines.push({
          ste: inv.raw,
          plain_english: `Named promise "${steLabelOf(inv.name, labels)}": ${humanizeSteExprPlain(inv.expr, labels)}.`,
          lean_role: 'Lean 4 Universal Invariant (= true)'
        });
      }
    }
    return {
      ok: true,
      code: 'OK',
      spec_hash: ast.spec_hash,
      labels,
      lines,
      summary_text: lines.map((l, i) => `${i + 1}. ${l.plain_english}`).join('\n')
    };
  }

  function buildFormalProofFeedback(errInfo = {}, context = {}) {
    const info = (errInfo && typeof errInfo === 'object') ? errInfo : { error: String(errInfo || 'Unknown error') };
    const code = String(info.code || ERROR_CODES.ERR_LEAN_COMPILE_FAIL);
    const rawMsg = String(info.error || info.verdict || info.message || code);
    const diags = Array.isArray(info.diagnostics)
      ? info.diagnostics.map(String)
      : (Array.isArray(info.errors) ? info.errors.map(String) : []);
    const combined = [rawMsg, ...diags].join('\n');
    const sourceText = String((context && context.source_text) || '');
    const sourceLines = sourceText ? sourceText.replace(/\r\n/g, '\n').split('\n') : [];
    const stage = String((context && context.stage) || info.stage || 'formal_verify');

    const lineErrors = [];
    const seenLines = new Set();
    for (const d of [rawMsg, ...diags]) {
      let m = d.match(/^Line\s+(\d+)\s*:\s*(.+)$/i);
      if (m) {
        const ln = Number(m[1]);
        const key = `${ln}:${m[2]}`;
        if (!seenLines.has(key)) {
          seenLines.add(key);
          lineErrors.push({ line: ln, message: m[2].trim(), snippet: sourceLines[ln - 1] ? sourceLines[ln - 1].trim() : '' });
        }
        continue;
      }
      m = d.match(/:(\d+):(\d+):\s*(?:error|warning):\s*(.+)$/i);
      if (m) {
        const ln = Number(m[1]);
        const key = `${ln}:${m[3]}`;
        if (!seenLines.has(key)) {
          seenLines.add(key);
          lineErrors.push({ line: ln, column: Number(m[2]), message: m[3].trim(), snippet: sourceLines[ln - 1] ? sourceLines[ln - 1].trim() : '' });
        }
      }
    }

    let category = 'LEAN_KERNEL_ERROR';
    let plainEnglish = rawMsg;
    const hints = [];

    if (
      code === ERROR_CODES.ERR_LEAN_SORRY_DETECTED ||
      code === ERROR_CODES.ERR_LEAN_STUB_SPEC ||
      code === ERROR_CODES.ERR_LEAN_MISSING_DECL ||
      code === ERROR_CODES.ERR_LEAN_MISSING_SPEC
    ) {
      category = 'INFORMAL_PROOF_OR_STUB';
      plainEnglish = code === ERROR_CODES.ERR_LEAN_SORRY_DETECTED
        ? `Rejected informal/incomplete proof placeholder (sorry/admit): ${rawMsg}`
        : (code === ERROR_CODES.ERR_LEAN_STUB_SPEC
          ? `Rejected trivial stub proof (Prop := True / := True): ${rawMsg}`
          : `Input is informal text or missing a formal declaration — not a real Lean 4 proof: ${rawMsg}`);
      hints.push('Do not write plain-English prose paragraphs, sorry, admit, or Prop := True stubs.');
      hints.push('Instead, write rules in Formal STE (ENUM, INPUT, OUTPUT, WHEN, FORBID, NEVER, REQUIRE, INVARIANT) and compile via penny_compile_ste.');
    } else if (code === ERROR_CODES.ERR_STE_PARSE_FAIL || code === ERROR_CODES.ERR_LEAN_UNBALANCED_DELIMS) {
      category = 'SYNTAX_ERROR';
      plainEnglish = `Syntax error in formal specification: ${rawMsg}`;
      hints.push('Check every line against the grammar in room-method-ste-rulebook (one statement per line, balanced parentheses, no reserved Lean keywords as names).');
      hints.push('Valid rule forms: "WHEN <cond> THEN <out> MUST BE <val>", "FORBID <out> WHEN <cond>", "NEVER <cond>", "REQUIRE <cond> FOR <out> IS <val>".');
    } else if (code === ERROR_CODES.ERR_STE_TYPE_ERROR) {
      category = 'TYPE_ERROR';
      plainEnglish = `Type mismatch or undeclared field: ${rawMsg}`;
      hints.push('Declare every field with INPUT or OUTPUT (Bool, Nat, Int, or a declared ENUM) before referencing it.');
      hints.push('Use IS / IS NOT for Bool and Enum comparisons, and >= / > / <= / < only for Nat or Int.');
    } else if (code === ERROR_CODES.ERR_STE_CONTRADICTION) {
      category = 'CONTRADICTION';
      const c0 = (Array.isArray(info.conflicts) && info.conflicts[0]) || null;
      plainEnglish = c0
        ? `Contradiction on "${c0.output}": rule "${c0.rule_a}" sets ${c0.value_a} while rule "${c0.rule_b}" sets ${c0.value_b} for input state ${JSON.stringify(c0.counterexample)}.`
        : `Contradicting rules detected: ${rawMsg}`;
      hints.push('Make conflicting WHEN/FORBID guards mutually exclusive (for example, add "AND admin_override IS false" to the non-override rule).');
      hints.push('If the two rules genuinely reflect conflicting requirements, ask the human which rule wins and mark the losing room STALE.');
    } else if (code === ERROR_CODES.ERR_STE_INVARIANT_VIOLATION) {
      category = 'INVARIANT_VIOLATION';
      const f0 = (Array.isArray(info.invariant_failures) && info.invariant_failures[0]) || null;
      plainEnglish = f0
        ? `Safety promise "${f0.invariant}" (${f0.rule}) failed at input state ${JSON.stringify(f0.counterexample)} (output was ${JSON.stringify(f0.output_at_counterexample)}).`
        : `Invariant violation: ${rawMsg}`;
      hints.push('Either tighten the WHEN rule condition that fires at the counterexample, or update the invariant if the promise itself was too strict.');
    } else if (code === ERROR_CODES.ERR_SPEC_WEAKENED) {
      const reasonKind = (info.conformance && info.conformance.reason_kind) || info.reason_kind || '';
      category = reasonKind === 'VACUOUS_TRUTH' ? 'INFORMAL_PROOF_OR_STUB' : 'SPEC_WEAKENED';
      plainEnglish = `Proof weakened or does not match this room's real rules: ${rawMsg}`;
      hints.push('Include every required IF precondition from the room logic_contract and match the room\'s actual domain terms.');
      hints.push('Avoid tautologies like True, 1 = 1, or theorems that ignore the room rules.');
    } else if (
      code === ERROR_CODES.ERR_IO_CONFORMANCE_FAIL ||
      code === ERROR_CODES.ERR_DRIFT_DETECTED ||
      code === ERROR_CODES.ERR_SILENT_CATCH_DETECTED ||
      code === ERROR_CODES.ERR_BOUNDARY_SCHEMA_MISMATCH
    ) {
      category = 'IMPL_MISMATCH';
      plainEnglish = `Implementation failed conformance against the formal specification: ${rawMsg}`;
      hints.push('Fix the JavaScript output mismatch reported by the STE oracle, remove forbidden side effects, and eliminate any empty catch {} blocks.');
      hints.push('Or pass emit_verified_js: true to generate verified-by-construction JS directly from the Formal STE spec.');
    } else if (code === ERROR_CODES.ERR_LEAN_RUNNER_UNAVAILABLE) {
      category = 'RUNNER_UNAVAILABLE';
      plainEnglish = `Lean 4 compiler is currently unavailable: ${rawMsg}`;
      hints.push('Verify local elan/Lean 4 installation or configure LEAN_VERIFIER_URL.');
    } else {
      if (/\b(?:expected|unexpected token|invalid syntax)\b/i.test(combined)) {
        category = 'SYNTAX_ERROR';
        plainEnglish = `Lean 4 syntax error: ${rawMsg}`;
        hints.push('Fix the Lean syntax at the reported line, or switch to Formal STE (penny_compile_ste) so Penny generates valid Lean 4 syntax automatically.');
      } else if (/\b(?:type mismatch|unknown identifier|unknown constant|failed to synthesize)\b/i.test(combined)) {
        category = 'TYPE_ERROR';
        plainEnglish = `Lean 4 type error: ${rawMsg}`;
        hints.push('Check declared parameter types, Enum prefixes, and identifier spelling — or write Formal STE and compile it deterministically.');
      } else {
        category = 'LEAN_KERNEL_ERROR';
        plainEnglish = `Lean 4 kernel rejected the proof: ${rawMsg}`;
        hints.push('The stated theorem could not be formally proved from the definitions. Check whether the claim is actually false or missing a hypothesis.');
        hints.push('Prefer authoring rules in Formal STE via penny_compile_ste so Penny emits provable Lean 4 theorems.');
      }
    }

    if (!hints.some(h => h.includes('room-method-ste-rulebook'))) {
      hints.push('Consult room-method-ste-rulebook (penny_get_ste_rulebook) for syntax, Lean 4 mappings, and worked examples.');
    }

    return {
      ok: false,
      category,
      code,
      stage,
      plain_english: plainEnglish,
      line_errors: lineErrors.slice(0, 10),
      counterexample: (Array.isArray(info.conflicts) && info.conflicts[0] && info.conflicts[0].counterexample)
        || (Array.isArray(info.invariant_failures) && info.invariant_failures[0] && info.invariant_failures[0].counterexample)
        || null,
      ai_fix_hints: hints,
      diagnostics: diags.slice(0, 12),
      rulebook_room_id: 'room-method-ste-rulebook'
    };
  }

  function formatSteView(state, roomId = null) {
    const rooms = getRoomsMap(state);
    const target = rooms[roomId || state.active_room_id];
    if (!target) return 'Topic not found.';
    const ste = String(target.ste_spec || '').trim();
    const lines = [
      `Formal STE Spec (${target.title} · ${target.id})`,
      `Status: ${target.formal_certificate ? target.formal_certificate.verdict : (ste ? 'STE attached (not yet certified)' : 'No Formal STE spec yet.')}`,
      ''
    ];
    if (ste) {
      lines.push('--- Formal STE (AI Language) ---');
      lines.push(ste);
      const human = explainSteInPlainEnglish(ste);
      if (human.ok && human.lines.length) {
        lines.push('', '--- Plain-English Meaning (Human Verification) ---');
        for (const row of human.lines) {
          lines.push(`• ${row.plain_english}  [${row.lean_role}]`);
        }
      }
    } else {
      lines.push('Example Formal STE:\n  INPUT active : Bool\n  OUTPUT allow : Bool DEFAULT false\n  WHEN active IS true THEN allow MUST BE true\n  REQUIRE active IS true FOR allow IS true');
    }
    if (target.last_lean_attempt && target.last_lean_attempt.ok === false) {
      const fb = target.last_lean_attempt.feedback || buildFormalProofFeedback(target.last_lean_attempt);
      lines.push('', `--- Last Failure Feedback [${fb.category}] ---`);
      lines.push(fb.plain_english);
      for (const h of (fb.ai_fix_hints || [])) lines.push(`  Fix: ${h}`);
    }
    lines.push('', 'Rulebook: type /rulebook or open room-method-ste-rulebook');
    return lines.join('\n');
  }

  function formatCertificationView(report) {
    if (!report) return 'No certification report available.';
    const lines = [
      `Formal Accuracy Certification (Project: ${report.project_id || 'all'})`,
      `Overall: ${report.accuracy_100_certified ? '100% FORMALLY CERTIFIED' : 'NOT YET 100% CERTIFIED'}`,
      `STE Rooms Checked: ${report.cross_room_consistency ? report.cross_room_consistency.rooms_checked : 0}`
    ];
    if (report.batch_lean_verification) {
      const lv = report.batch_lean_verification;
      lines.push(`Lean 4 Batch Proof: ${lv.ok ? 'PASS' : 'FAIL'} (${lv.engine || lv.backend || 'none'}${lv.cached ? ', cached' : ''}, ${lv.duration_ms || 0}ms)`);
    }
    if (report.cross_room_consistency && report.cross_room_consistency.conflicts && report.cross_room_consistency.conflicts.length) {
      lines.push('', 'Cross-Room Conflicts:');
      for (const c of report.cross_room_consistency.conflicts) {
        lines.push(`  - ${c.output}: "${c.room_a.title}" (${c.value_a}) vs "${c.room_b.title}" (${c.value_b}) at ${JSON.stringify(c.counterexample)}`);
      }
    }
    if (Array.isArray(report.room_certificates) && report.room_certificates.length) {
      lines.push('', 'Rooms:');
      for (const rc of report.room_certificates) {
        lines.push(`  - [${rc.accuracy_100_certified ? 'CERTIFIED' : rc.impl_status}] ${rc.title}: ${rc.verdict}`);
      }
    }
    return lines.join('\n');
  }

  function draftLeanProofStubFromRoom(room) {
    const r = (room && typeof room === 'object') ? room : {};
    if (String(r.ste_spec || '').trim()) {
      const compiled = compileSteToLean(r.ste_spec, { room_id: r.id });
      if (compiled && compiled.ok && compiled.lean_code) {
        return compiled.lean_code;
      }
    }
    const lc = (r.logic_contract && typeof r.logic_contract === 'object') ? r.logic_contract : {};
    const activeRules = Array.isArray(r.rules) ? r.rules.filter(x => x && x.status !== 'retired') : [];

    let rawCond = '';
    if (Array.isArray(lc.if_inputs) && lc.if_inputs.length) {
      rawCond = lc.if_inputs[0];
    } else if (activeRules.length) {
      rawCond = activeRules[0].directive;
    } else {
      rawCond = r.title || 'topic_invariant';
    }

    const tokens = splitDomainTokens(rawCond).slice(0, 3);
    const condIdent = toLeanIdent(tokens.join('_') || rawCond, 'condition_met');
    const thmName = toLeanIdent(`${toLeanIdent(r.title || 'room', 'room')}_contract`, 'room_contract');
    return `theorem ${thmName} (${condIdent} : Prop) (h : ${condIdent}) : ${condIdent} := by exact h`;
  }

  function set_room_output(state, roomId, artifact = {}) {
    const rooms = getRoomsMap(state);
    const target = rooms[roomId || state.active_room_id];
    if (!target) return makeEngineError(ERROR_CODES.ERR_ROOM_NOT_FOUND, `Room "${roomId}" not found.`);
    const code = String((artifact && artifact.code) || '');
    if (!code.trim()) {
      return makeEngineError(ERROR_CODES.ERR_INVALID_ACTION, 'Artifact code is required.');
    }
    const ts = nowIso();
    const lang = String((artifact && artifact.language) || 'javascript').trim().toLowerCase() || 'javascript';
    const fname = String((artifact && artifact.filename) || (['markdown', 'report', 'article', 'text', 'document'].includes(lang) ? 'output.md' : 'penny_build.js')).trim() || 'penny_build.js';
    const inferOutputKind = () => {
      const explicit = String((artifact && artifact.output_kind) || '').trim().toLowerCase();
      if (['program', 'report', 'article', 'document', 'config'].includes(explicit)) return explicit;
      if (lang === 'markdown' || /\.md$/i.test(fname)) return 'report';
      if (lang === 'json' || lang === 'yaml' || /\.(json|ya?ml)$/i.test(fname)) return 'config';
      return 'program';
    };
    const inferJsExports = (src) => {
      const cleaned = stripJsComments(src);
      const found = [];
      for (const m of cleaned.matchAll(/\b(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/g)) {
        if (m[1] && !found.includes(m[1])) found.push(m[1]);
      }
      return found;
    };
    const explicitExports = Array.isArray(artifact && artifact.exports)
      ? Array.from(new Set(artifact.exports.map(s => String(s || '').trim()).filter(Boolean)))
      : (['javascript', 'js'].includes(lang) ? inferJsExports(code) : []);
    const reqList = Array.isArray(artifact && artifact.requires)
      ? artifact.requires
          .filter(req => req && String(req.from_room_id || '').trim())
          .map(req => ({
            from_room_id: String(req.from_room_id).trim(),
            symbols: Array.isArray(req.symbols) ? Array.from(new Set(req.symbols.map(s => String(s || '').trim()).filter(Boolean))) : []
          }))
      : [];
    target.output_artifact = {
      filename: fname,
      language: lang,
      code,
      anchors: Array.isArray(artifact && artifact.anchors) ? artifact.anchors.map(String) : [],
      section: String((artifact && artifact.section) || 'body').trim() || 'body',
      order: (artifact && artifact.order !== undefined && artifact.order !== null && Number.isFinite(Number(artifact.order))) ? Number(artifact.order) : null,
      output_kind: inferOutputKind(),
      exports: explicitExports,
      requires: reqList,
      is_entrypoint: Boolean(artifact && artifact.is_entrypoint),
      generated_from_ste_hash: (artifact && artifact.generated_from_ste_hash) ? String(artifact.generated_from_ste_hash) : null,
      verified_conformance: null,
      updated_at: ts
    };
    target.updated_at = ts;
    target.yaml_spec = renderRoomYamlSpec(target);
    state.updated_at = ts;
    return { ok: true, room_id: target.id, output_artifact: cloneJson(target.output_artifact) };
  }

  function inspect_room_lean(state, roomId) {
    const rooms = getRoomsMap(state);
    const target = rooms[roomId || state.active_room_id];
    if (!target) {
      return makeEngineError(ERROR_CODES.ERR_ROOM_NOT_FOUND, `Room "${roomId}" not found.`);
    }
    if (target.state === 'STALE') {
      return makeEngineError(ERROR_CODES.ERR_INV3_STALE_ROOM, `INV_3: Room "${target.id}" is STALE and suppressed.`);
    }
    const lv = (target.lean_verification && typeof target.lean_verification === 'object') ? target.lean_verification : null;
    return {
      ok: true,
      room_id: target.id,
      title: target.title,
      state: target.state,
      lean_status: lv ? String(lv.status || 'UNVERIFIED') : 'UNVERIFIED',
      lean_code: lv ? String(lv.lean_code || '') : '',
      lean_version: lv ? String(lv.lean_version || '') : '',
      verified_at: lv ? String(lv.verified_at || '') : '',
      ste_back_translation: lv && lv.ste_back_translation ? cloneJson(lv.ste_back_translation) : null,
      diagnostics: lv && Array.isArray(lv.diagnostics) ? lv.diagnostics.slice() : []
    };
  }

  function mutate_room_spec_and_lean(state, roomId, mutation = {}) {
    const rooms = getRoomsMap(state);
    const target = rooms[roomId || state.active_room_id];
    if (!target) {
      return makeEngineError(ERROR_CODES.ERR_ROOM_NOT_FOUND, `Room "${roomId}" not found.`);
    }
    if (target.state === 'STALE') {
      return makeEngineError(ERROR_CODES.ERR_INV3_STALE_ROOM, `INV_3: Cannot mutate STALE room "${target.id}".`);
    }
    if (mutation && mutation.caller_role === 'chat_ai' && mutation.lean_code !== undefined) {
      return makeEngineError(
        ERROR_CODES.ERR_LOCKED_LEAN_COLUMN,
        'Locked Lean Column: chat_ai cannot write lean_code directly; supply ste_spec for isolated deterministic compilation instead.'
      );
    }

    const ts = nowIso();
    const candidate = cloneJson(target);
    const patch = (mutation && mutation.yaml_patch && typeof mutation.yaml_patch === 'object') ? mutation.yaml_patch : null;

    if (patch) {
      if (patch.title !== undefined) {
        const nextTitle = String(patch.title || '').trim();
        if (!nextTitle) return makeEngineError(ERROR_CODES.ERR_INVALID_ACTION, 'Room title cannot be empty.');
        candidate.title = nextTitle;
      }
      if (patch.subject !== undefined) candidate.subject = clampTextTokens(String(patch.subject || ''), 50);
      if (patch.reason !== undefined) candidate.reason = String(patch.reason || '').trim();
      if (patch.derived_from_id !== undefined) {
        candidate.derived_from_id = patch.derived_from_id ? String(patch.derived_from_id).trim() : null;
      }
      if (Array.isArray(patch.rules)) {
        candidate.rules = patch.rules.filter(Boolean).map(r => normalizeRule(r, candidate.derived_from_id || candidate.id, ts));
      }
      if (patch.logic_contract && typeof patch.logic_contract === 'object') {
        candidate.logic_contract = normalizeLogicContract(patch.logic_contract);
      }
      if (patch.output_artifact && typeof patch.output_artifact === 'object') {
        candidate.output_artifact = {
          filename: String(patch.output_artifact.filename || 'penny_build.js').trim() || 'penny_build.js',
          language: String(patch.output_artifact.language || 'javascript').trim() || 'javascript',
          code: String(patch.output_artifact.code || ''),
          anchors: Array.isArray(patch.output_artifact.anchors) ? patch.output_artifact.anchors.map(String) : [],
          verified_conformance: null,
          updated_at: ts
        };
      }
    }

    if (!String(candidate.reason || '').trim()) {
      return makeEngineError(ERROR_CODES.ERR_REASON_REQUIRED, `Room "${candidate.title}" must retain a non-empty reason.`);
    }
    if (candidate.derived_from_id) {
      const srcRoom = rooms[candidate.derived_from_id];
      if (!srcRoom) {
        return makeEngineError(ERROR_CODES.ERR_DERIVED_SOURCE_NOT_FOUND, `Derived source "${candidate.derived_from_id}" not found.`);
      }
      if (srcRoom.state === 'STALE') {
        return makeEngineError(ERROR_CODES.ERR_STALE_REASON_SOURCE, `Derived source "${candidate.derived_from_id}" is STALE.`);
      }
    }

    const hasExplicitSte = (mutation && mutation.ste_spec !== undefined) || Boolean(patch && patch.ste_spec !== undefined);
    let compiledSte = null;
    if (hasExplicitSte) {
      const steText = mutation && mutation.ste_spec !== undefined ? String(mutation.ste_spec || '') : String(patch.ste_spec || '');
      if (steText.trim()) {
        compiledSte = compileSteToLean(steText, { room_id: candidate.id });
        if (!compiledSte.ok) {
          return makeEngineError(compiledSte.code, compiledSte.error, {
            stage: 'ste_tier0',
            errors: compiledSte.errors || [],
            conflicts: compiledSte.conflicts || [],
            invariant_failures: compiledSte.invariant_failures || []
          });
        }
        candidate.ste_spec = compiledSte.canonical_ste;
      } else {
        candidate.ste_spec = '';
        candidate.formal_certificate = null;
      }
    }

    const hasExplicitLean = (mutation && mutation.lean_code !== undefined) || Boolean(compiledSte && compiledSte.ok);
    const existingLean = String((candidate.lean_verification && candidate.lean_verification.lean_code) || '');
    const effectiveLean = (mutation && mutation.lean_code !== undefined)
      ? String(mutation.lean_code || '')
      : (compiledSte ? compiledSte.lean_code : existingLean);

    if (hasExplicitLean || (effectiveLean.trim() && patch)) {
      const pre = precheckLeanContract(effectiveLean);
      if (!pre.ok) {
        return makeEngineError(pre.code, pre.error, { diagnostics: pre.errors });
      }
      const lv = mutation && mutation.lean_verification;
      if (!lv || typeof lv !== 'object') {
        return makeEngineError(
          ERROR_CODES.ERR_LEAN_RUNNER_UNAVAILABLE,
          'Real Lean 4 compiler verification is required whenever YAML spec or Lean code changes.'
        );
      }
      if (lv.ok !== true || lv.backend !== 'lean4' || Number(lv.exit_code) !== 0) {
        return makeEngineError(
          lv.code || ERROR_CODES.ERR_LEAN_COMPILE_FAIL,
          lv.error || 'Lean 4 compiler rejected the proof.',
          { diagnostics: Array.isArray(lv.diagnostics) ? lv.diagnostics : [], exit_code: lv.exit_code }
        );
      }
      const conformance = evaluateBackTranslationConformance(
        candidate,
        effectiveLean,
        (mutation && mutation.back_translation) || null
      );
      if (!conformance.ok && !compiledSte) {
        return makeEngineError(ERROR_CODES.ERR_SPEC_WEAKENED, conformance.error, { conformance });
      }
      candidate.lean_verification = {
        status: 'VERIFIED',
        backend: 'lean4',
        engine: String(lv.engine || 'local_lean4'),
        lean_version: String(lv.lean_version || ''),
        exit_code: 0,
        verified_at: ts,
        lean_code: effectiveLean,
        spec_hash: compiledSte ? compiledSte.spec_hash : (candidate.ste_spec ? hashSteSpec(candidate.ste_spec) : null),
        diagnostics: [],
        ste_back_translation: conformance.ok ? conformance : null
      };
    }

    if (compiledSte && mutation && mutation.emit_verified_js === true) {
      const emitted = compileSteToJs(compiledSte.ast, { room_id: candidate.id, fn_name: mutation.fn_name });
      if (emitted && emitted.ok) {
        candidate.output_artifact = {
          filename: emitted.filename,
          language: 'javascript',
          code: emitted.code,
          anchors: (candidate.output_artifact && Array.isArray(candidate.output_artifact.anchors)) ? candidate.output_artifact.anchors : [],
          generated_from_ste_hash: emitted.spec_hash,
          verified_conformance: null,
          updated_at: ts
        };
      }
    }

    if (candidate.output_artifact && String(candidate.output_artifact.code || '').trim()) {
      const artLang = String(candidate.output_artifact.language || 'javascript').trim().toLowerCase();
      if (typeof (mutation && mutation.runSandboxFn) === 'function') {
        const confOut = verifyOutputConformance(candidate.output_artifact.code, candidate.logic_contract || {}, mutation.runSandboxFn);
        if (!confOut.ok) {
          return makeEngineError(confOut.code, confOut.error, { conformance: confOut });
        }
        candidate.output_artifact.verified_conformance = {
          ok: true,
          code: 'OK',
          assertions_run: confOut.assertions_run || 0,
          verified_at: ts
        };
      } else if (!artLang || artLang === 'javascript' || artLang === 'js') {
        const sideScan = scanSideEffectsAndDrift(candidate.output_artifact.code, candidate.logic_contract || {});
        if (!sideScan.ok) {
          return makeEngineError(sideScan.code, sideScan.error, { conformance: sideScan });
        }
        const catchScan = scanSilentCatches(candidate.output_artifact.code);
        if (!catchScan.ok) {
          return makeEngineError(catchScan.code, catchScan.error, { conformance: catchScan });
        }
      }
    }

    if (String(candidate.ste_spec || '').trim() && typeof (mutation && mutation.runSandboxFn) === 'function') {
      candidate.formal_certificate = certifyRoomFormalAccuracy(candidate, { runSandboxFn: mutation.runSandboxFn });
    }

    if (mutation && mutation.auto_collapse === true && candidate.lean_verification && candidate.lean_verification.status === 'VERIFIED') {
      candidate.state = 'VERIFIED_COLLAPSED';
    }
    appendRoomAudit(candidate, {
      modified_by: (mutation && mutation.modified_by) || (mutation && mutation.caller_role) || 'ste_compiler',
      action: 'mutate_spec_lean',
      field: hasExplicitSte ? 'ste_spec' : 'lean_verification',
      summary: `Mutated & verified (${candidate.lean_verification ? candidate.lean_verification.status : 'NO_LEAN'})`,
      ts
    });
    candidate.updated_at = ts;
    candidate.yaml_spec = renderRoomYamlSpec(candidate);

    rooms[target.id] = candidate;
    appendTraceEntry(state, {
      kind: 'mutate_spec_lean',
      ok: true,
      code: 'OK',
      summary: `Atomically updated & verified "${candidate.title}" (${candidate.lean_verification ? candidate.lean_verification.status : 'NO_LEAN'})`,
      active_room_id: state.active_room_id,
      details: {
        room_id: candidate.id,
        lean_status: candidate.lean_verification ? candidate.lean_verification.status : 'UNVERIFIED'
      }
    });
    state.updated_at = ts;

    return {
      ok: true,
      room_id: candidate.id,
      state: candidate.state,
      yaml_spec: candidate.yaml_spec,
      lean_verification: candidate.lean_verification
    };
  }

  function assembleProjectBuild(rawState, opts = {}) {
    const state = (rawState && rawState.rooms && !Array.isArray(rawState.rooms))
      ? rawState
      : ensureConsoleState(rawState);
    const rooms = getRoomsMap(state);
    const requestedPid = (opts && opts.project_id !== undefined) ? opts.project_id : state.active_project_id;
    const scope = getProjectScope(state, requestedPid);
    const scopedRooms = Object.values(rooms).filter(r => r && (scope.is_all || scope.room_ids.has(r.id)));

    const contested = scopedRooms.filter(r => r && r.state === 'CONTESTED');
    if (contested.length > 0 && opts.allowContested !== true) {
      return makeEngineError(
        ERROR_CODES.ERR_BUILD_CONTESTED_ROOMS,
        `Cannot build while ${contested.length} room(s) have unresolved clashes (${contested.map(r => r.title).join(', ')}).`,
        { project_id: scope.project_id, contested_room_ids: contested.map(r => r.id) }
      );
    }

    const verifiedOnly = Boolean(opts && opts.verifiedOnly);
    const candidates = scopedRooms.filter(r => {
      if (!r || r.state === 'STALE' || r.kind === 'method') return false;
      if (verifiedOnly && r.state !== 'VERIFIED_COLLAPSED') return false;
      return Boolean(r.output_artifact && String(r.output_artifact.code || '').trim());
    });

    if (!candidates.length) {
      return makeEngineError(
        ERROR_CODES.ERR_BUILD_NO_ARTIFACTS,
        verifiedOnly
          ? 'No verified & locked rooms have output code attached yet.'
          : 'No rooms have output code attached yet.',
        { project_id: scope.project_id }
      );
    }

    // Deterministic topological order: top anchors first, then DERIVED_FROM/SUPPORTS order, title tie-breaker
    const byId = new Map(candidates.map(r => [r.id, r]));
    const inDeg = new Map();
    const adj = new Map();
    for (const r of candidates) {
      inDeg.set(r.id, 0);
      adj.set(r.id, []);
    }
    for (const r of candidates) {
      if (r.derived_from_id && byId.has(r.derived_from_id) && r.derived_from_id !== r.id) {
        adj.get(r.derived_from_id).push(r.id);
        inDeg.set(r.id, (inDeg.get(r.id) || 0) + 1);
      }
    }
    for (const e of (state.edges || [])) {
      if (!e || e.status === 'declined') continue;
      if (e.type === 'DERIVED_FROM' && byId.has(e.source_id) && byId.has(e.target_id) && e.source_id !== e.target_id) {
        // DERIVED_FROM is stored { source_id: child, target_id: parent } — order parent before child
        if (!adj.get(e.target_id).includes(e.source_id)) {
          adj.get(e.target_id).push(e.source_id);
          inDeg.set(e.source_id, (inDeg.get(e.source_id) || 0) + 1);
        }
      } else if (e.type === 'SUPPORTS' && byId.has(e.source_id) && byId.has(e.target_id) && e.source_id !== e.target_id) {
        if (!adj.get(e.source_id).includes(e.target_id)) {
          adj.get(e.source_id).push(e.target_id);
          inDeg.set(e.target_id, (inDeg.get(e.target_id) || 0) + 1);
        }
      }
    }

    const isTop = (r) => Array.isArray(r.output_artifact && r.output_artifact.anchors) && r.output_artifact.anchors.includes('top');
    const ordered = [];
    const visited = new Set();
    const ready = candidates.filter(r => (inDeg.get(r.id) || 0) === 0);
    const sortQueue = (arr) => arr.sort((a, b) => {
      if (isTop(a) !== isTop(b)) return isTop(a) ? -1 : 1;
      return String(a.title || '').localeCompare(String(b.title || ''));
    });

    sortQueue(ready);
    while (ready.length) {
      const cur = ready.shift();
      if (visited.has(cur.id)) continue;
      visited.add(cur.id);
      ordered.push(cur);
      for (const nxtId of (adj.get(cur.id) || [])) {
        inDeg.set(nxtId, Math.max(0, (inDeg.get(nxtId) || 1) - 1));
        if (inDeg.get(nxtId) === 0 && !visited.has(nxtId)) {
          ready.push(byId.get(nxtId));
        }
      }
      sortQueue(ready);
    }
    // Safe cycle break for any remaining nodes
    const remaining = candidates.filter(r => !visited.has(r.id));
    sortQueue(remaining);
    for (const r of remaining) ordered.push(r);

    // Run Section 10 + Section 11 conformance on every room artifact
    let totalAssertions = 0;
    const filesMap = new Map();
    const runSandboxFn = (opts && typeof opts.runSandboxFn === 'function') ? opts.runSandboxFn : null;

    for (const r of ordered) {
      const art = r.output_artifact;
      const langLow = String(art.language || 'javascript').toLowerCase();
      const fnameLow = String(art.filename || '').toLowerCase();
      const isJs = langLow === 'javascript' || langLow === 'js' || (langLow === '' && fnameLow.endsWith('.js'));
      if (isJs) {
        const conf = verifyOutputConformance(art.code, r.logic_contract || {}, runSandboxFn);
        if (!conf.ok) {
          return makeEngineError(
            conf.code,
            `Build blocked on "${r.title}": ${conf.error}`,
            { project_id: scope.project_id, failed_room_id: r.id, failed_room_title: r.title, conformance: conf }
          );
        }
        art.verified_conformance = {
          ok: true,
          code: 'OK',
          assertions_run: conf.assertions_run || 0,
          verified_at: nowIso()
        };
        totalAssertions += Number(conf.assertions_run || 0);
      } else {
        art.verified_conformance = {
          ok: true,
          code: 'OK',
          assertions_run: 0,
          skipped_js_sandbox: true,
          verified_at: nowIso()
        };
      }

      const fname = String(art.filename || 'penny_build.js').trim() || 'penny_build.js';
      if (!filesMap.has(fname)) filesMap.set(fname, { filename: fname, chunks: [], bottomMirrors: [], room_ids: [] });
      const entry = filesMap.get(fname);
      entry.chunks.push(isJs
        ? `// === [${r.title}] (${r.id}) ===\n${art.code.trim()}`
        : `<!-- [${r.title}] (${r.id}) -->\n${art.code.trim()}`);
      entry.room_ids.push(r.id);
      if (Array.isArray(art.anchors) && art.anchors.includes('top') && art.anchors.includes('bottom')) {
        entry.bottomMirrors.push(isJs
          ? `// === [MIRROR: ${r.title}] (${r.id}) ===`
          : `<!-- [MIRROR: ${r.title}] (${r.id}) -->`);
      }
    }

    const files = [];
    for (const entry of filesMap.values()) {
      const content = [...entry.chunks, ...entry.bottomMirrors].join('\n\n') + '\n';
      files.push({ filename: entry.filename, content, room_ids: entry.room_ids });
    }
    const bundleCode = files.map(f => `// FILE: ${f.filename}\n${f.content}`).join('\n');

    return {
      ok: true,
      code: 'OK',
      project_id: scope.project_id,
      built_at: nowIso(),
      rooms_built: ordered.length,
      total_assertions: totalAssertions,
      files,
      bundle_code: bundleCode
    };
  }

  function set_project_output_blueprint(state, projectId, blueprint = {}) {
    if (!state || typeof state !== 'object') {
      return makeEngineError(ERROR_CODES.ERR_INVALID_ACTION, 'State is required.');
    }
    const pid = String(projectId || state.active_project_id || '').trim();
    if (!pid || pid === 'all' || !state.projects || !state.projects[pid]) {
      return makeEngineError(ERROR_CODES.ERR_INVALID_ACTION, `Project "${pid || '(empty)'}" not found. Create or select a project first.`);
    }
    const validTypes = new Set(['program', 'multi_file', 'report', 'article', 'document']);
    const rawType = String((blueprint && blueprint.output_type) || 'program').trim().toLowerCase();
    const outputType = validTypes.has(rawType) ? rawType : 'program';
    const files = Array.isArray(blueprint && blueprint.files)
      ? blueprint.files
          .filter(f => f && String(f.filename || '').trim())
          .map(f => ({
            filename: String(f.filename).trim(),
            sections: Array.isArray(f.sections)
              ? f.sections.map(s => String(s || '').trim()).filter(Boolean)
              : []
          }))
      : [];
    const normalized = {
      output_type: outputType,
      title: String((blueprint && blueprint.title) || state.projects[pid].title || pid).trim(),
      description: String((blueprint && blueprint.description) || '').trim(),
      files,
      updated_at: nowIso()
    };
    state.projects[pid].output_blueprint = normalized;
    state.projects[pid].updated_at = normalized.updated_at;
    state.updated_at = normalized.updated_at;
    appendTraceEntry(state, {
      kind: 'set_output_blueprint',
      ok: true,
      code: 'OK',
      active_room_id: state.active_room_id,
      summary: `Set output blueprint for "${pid}" (${outputType}, ${files.length} file(s))`
    });
    return { ok: true, project_id: pid, output_blueprint: cloneJson(normalized) };
  }

  function generate_program(rawState, opts = {}) {
    const state = (rawState && rawState.rooms && !Array.isArray(rawState.rooms))
      ? rawState
      : ensureConsoleState(rawState);
    const rooms = getRoomsMap(state);
    const requestedPid = (opts && opts.project_id !== undefined) ? opts.project_id : state.active_project_id;
    const scope = getProjectScope(state, requestedPid);
    const scopedRooms = Object.values(rooms).filter(r => r && (scope.is_all || scope.room_ids.has(r.id)));

    const contested = scopedRooms.filter(r => r && r.state === 'CONTESTED');
    if (contested.length > 0 && opts.allow_contested !== true && !opts.room_id) {
      return makeEngineError(
        ERROR_CODES.ERR_BUILD_CONTESTED_ROOMS,
        `Cannot generate output while ${contested.length} room(s) have unresolved clashes (${contested.map(r => r.title).join(', ')}).`,
        { project_id: scope.project_id, contested_room_ids: contested.map(r => r.id) }
      );
    }

    const blueprint = (!scope.is_all && state.projects && state.projects[scope.project_id] && state.projects[scope.project_id].output_blueprint)
      ? state.projects[scope.project_id].output_blueprint
      : null;
    const outputType = (blueprint && blueprint.output_type) ? blueprint.output_type : 'program';
    const isDocType = ['report', 'article', 'document'].includes(outputType);
    const verifiedOnly = Boolean(opts && opts.verified_only);
    const autoEmitSte = opts.auto_emit_ste !== false;

    const candidates = scopedRooms.filter(r => {
      if (!r || r.state === 'STALE' || r.kind === 'method') return false;
      if (opts.room_id && r.id !== opts.room_id) return false;
      if (verifiedOnly && r.state !== 'VERIFIED_COLLAPSED') return false;
      const hasArt = Boolean(r.output_artifact && String(r.output_artifact.code || '').trim());
      const hasSte = Boolean(autoEmitSte && String(r.ste_spec || '').trim());
      return hasArt || hasSte;
    });

    if (!candidates.length) {
      return makeEngineError(
        ERROR_CODES.ERR_BUILD_NO_ARTIFACTS,
        opts.room_id
          ? `Room "${opts.room_id}" has no output artifact or Formal STE spec to generate.`
          : 'No eligible rooms have an output artifact or Formal STE spec yet.',
        { project_id: scope.project_id }
      );
    }

    // Resolve each room's payload metadata (without mutating state)
    const entries = candidates.map(r => {
      const art = r.output_artifact && String(r.output_artifact.code || '').trim() ? r.output_artifact : null;
      const steText = String(r.ste_spec || '').trim();
      const humanTrans = steText ? explainSteInPlainEnglish(steText) : null;
      let language = art ? String(art.language || 'javascript').toLowerCase() : (isDocType ? 'markdown' : 'javascript');
      let defaultFname = (blueprint && blueprint.files && blueprint.files[0] && blueprint.files[0].filename)
        ? blueprint.files[0].filename
        : (isDocType ? `${toCodeSlug(scope.project_id || 'report', 'report')}.md` : `${toCodeSlug(r.id, 'module')}.js`);
      let targetFile = art ? (String(art.filename || '').trim() || defaultFname) : defaultFname;
      let targetSection = (art && art.section) ? String(art.section).trim() : 'body';
      let orderNum = (art && art.order !== null && art.order !== undefined && Number.isFinite(Number(art.order))) ? Number(art.order) : null;
      let anchors = (art && Array.isArray(art.anchors) && art.anchors.length) ? art.anchors.slice() : ['body'];
      let outputKind = (art && art.output_kind) ? art.output_kind : (isDocType ? outputType : (language === 'markdown' ? 'report' : 'program'));
      let content = '';
      let specHash = (r.formal_certificate && r.formal_certificate.spec_hash) || (steText ? hashSteSpec(steText) : null);

      if (art) {
        content = String(art.code || '').trim();
      } else if (steText) {
        if (isDocType) {
          language = 'markdown';
          outputKind = outputType;
          content = (humanTrans && humanTrans.ok) ? humanTrans.summary_text : steText;
        } else {
          const emitted = compileSteToJs(steText, { room_id: r.id });
          if (emitted && emitted.ok) {
            content = emitted.code.trim();
            targetFile = emitted.filename;
            specHash = emitted.spec_hash;
          }
        }
      }
      return {
        room: r,
        target_file: targetFile,
        target_section: targetSection,
        order: orderNum,
        anchors,
        language,
        output_kind: outputKind,
        exports: art && Array.isArray(art.exports) ? art.exports.slice() : [],
        requires: art && Array.isArray(art.requires) ? cloneJson(art.requires) : [],
        is_entrypoint: Boolean(art && art.is_entrypoint),
        content,
        spec_hash: specHash,
        human_meaning: (humanTrans && humanTrans.ok) ? humanTrans.summary_text : (r.subject || ''),
        verified_status: (r.formal_certificate && r.formal_certificate.impl_status) || (r.lean_verification && r.lean_verification.status === 'VERIFIED' ? 'LEAN_VERIFIED' : r.state),
        accuracy_100_certified: Boolean(r.formal_certificate && r.formal_certificate.accuracy_100_certified)
      };
    });

    // Blueprint order helpers
    const fileIndex = (fname) => {
      if (!blueprint || !Array.isArray(blueprint.files) || !blueprint.files.length) return 9999;
      const idx = blueprint.files.findIndex(f => f && f.filename === fname);
      return idx >= 0 ? idx : 9998;
    };
    const sectionIndex = (fname, sec) => {
      if (!blueprint || !Array.isArray(blueprint.files)) return 9999;
      const f = blueprint.files.find(x => x && x.filename === fname);
      if (!f || !Array.isArray(f.sections) || !f.sections.length) return 9999;
      const idx = f.sections.indexOf(sec);
      return idx >= 0 ? idx : 9998;
    };
    const anchorRank = (anchors) => {
      if (anchors.includes('top')) return 0;
      if (anchors.includes('bottom') && !anchors.includes('top')) return 2;
      return 1;
    };

    // Topological order rank as tie-breaker
    const byId = new Map(entries.map(e => [e.room.id, e]));
    const inDeg = new Map();
    const adj = new Map();
    for (const e of entries) {
      inDeg.set(e.room.id, 0);
      adj.set(e.room.id, []);
    }
    for (const e of entries) {
      const dep = e.room.derived_from_id;
      if (dep && byId.has(dep) && dep !== e.room.id) {
        adj.get(dep).push(e.room.id);
        inDeg.set(e.room.id, (inDeg.get(e.room.id) || 0) + 1);
      }
      for (const req of (e.requires || [])) {
        if (req && req.from_room_id && byId.has(req.from_room_id) && req.from_room_id !== e.room.id) {
          if (!adj.get(req.from_room_id).includes(e.room.id)) {
            adj.get(req.from_room_id).push(e.room.id);
            inDeg.set(e.room.id, (inDeg.get(e.room.id) || 0) + 1);
          }
        }
      }
    }
    for (const ed of (state.edges || [])) {
      if (!ed || ed.status === 'declined') continue;
      if (ed.type === 'DERIVED_FROM' && byId.has(ed.source_id) && byId.has(ed.target_id) && ed.source_id !== ed.target_id) {
        // DERIVED_FROM is stored { source_id: child, target_id: parent } — order parent before child
        if (!adj.get(ed.target_id).includes(ed.source_id)) {
          adj.get(ed.target_id).push(ed.source_id);
          inDeg.set(ed.source_id, (inDeg.get(ed.source_id) || 0) + 1);
        }
      } else if (ed.type === 'SUPPORTS' && byId.has(ed.source_id) && byId.has(ed.target_id) && ed.source_id !== ed.target_id) {
        if (!adj.get(ed.source_id).includes(ed.target_id)) {
          adj.get(ed.source_id).push(ed.target_id);
          inDeg.set(ed.target_id, (inDeg.get(ed.target_id) || 0) + 1);
        }
      }
    }
    const topoRank = new Map();
    const ready = entries.filter(e => (inDeg.get(e.room.id) || 0) === 0).map(e => e.room.id).sort();
    let tIdx = 0;
    while (ready.length) {
      const id = ready.shift();
      if (topoRank.has(id)) continue;
      topoRank.set(id, tIdx++);
      for (const nxt of (adj.get(id) || [])) {
        inDeg.set(nxt, Math.max(0, (inDeg.get(nxt) || 1) - 1));
        if (inDeg.get(nxt) === 0 && !topoRank.has(nxt)) ready.push(nxt);
      }
      ready.sort();
    }
    for (const e of entries) {
      if (!topoRank.has(e.room.id)) topoRank.set(e.room.id, tIdx++);
    }

    entries.sort((a, b) => {
      const fa = fileIndex(a.target_file), fb = fileIndex(b.target_file);
      if (fa !== fb) return fa - fb;
      if (a.target_file !== b.target_file && fa === 9999 && fb === 9999) {
        // Keep blueprintless JS files ordered by anchor/order/topo first, then filename
      }
      const sa = sectionIndex(a.target_file, a.target_section), sb = sectionIndex(b.target_file, b.target_section);
      if (sa !== sb) return sa - sb;
      const oa = a.order !== null ? a.order : 9999, ob = b.order !== null ? b.order : 9999;
      if (oa !== ob) return oa - ob;
      const aa = anchorRank(a.anchors), ab = anchorRank(b.anchors);
      if (aa !== ab) return aa - ab;
      const ta = topoRank.get(a.room.id) || 0, tb = topoRank.get(b.room.id) || 0;
      if (ta !== tb) return ta - tb;
      return String(a.room.title || '').localeCompare(String(b.room.title || ''));
    });

    // Optional JS sandbox verification for JS entries
    const runSandboxFn = (opts && typeof opts.runSandboxFn === 'function') ? opts.runSandboxFn : null;
    if (runSandboxFn) {
      for (const e of entries) {
        const isJs = e.language === 'javascript' || e.language === 'js';
        if (!isJs) continue;
        const conf = verifyOutputConformance(e.content, e.room.logic_contract || {}, runSandboxFn);
        if (!conf.ok) {
          return makeEngineError(
            conf.code,
            `generate_program blocked on "${e.room.title}": ${conf.error}`,
            { project_id: scope.project_id, failed_room_id: e.room.id, failed_room_title: e.room.title, conformance: conf }
          );
        }
      }
    }

    // Build ordered steps[] (emit closing mirror step when single room has both top & bottom anchors)
    const steps = [];
    const bottomMirrors = [];
    for (const e of entries) {
      const primaryAnchor = e.anchors.includes('top') ? 'top' : (e.anchors.includes('bottom') ? 'bottom' : 'body');
      steps.push({
        room_id: e.room.id,
        room_title: e.room.title,
        target_file: e.target_file,
        target_section: e.target_section,
        anchor: primaryAnchor,
        language: e.language,
        output_kind: e.output_kind,
        verified_status: e.verified_status,
        accuracy_100_certified: e.accuracy_100_certified,
        spec_hash: e.spec_hash,
        content: e.content,
        human_meaning: e.human_meaning
      });
      if (e.anchors.includes('top') && e.anchors.includes('bottom')) {
        const isJs = e.language === 'javascript' || e.language === 'js';
        bottomMirrors.push({
          room_id: e.room.id,
          room_title: e.room.title,
          target_file: e.target_file,
          target_section: 'closing_mirror',
          anchor: 'bottom',
          language: e.language,
          output_kind: e.output_kind,
          verified_status: e.verified_status,
          accuracy_100_certified: e.accuracy_100_certified,
          spec_hash: e.spec_hash,
          content: isJs
            ? `// === [MIRROR: ${e.room.title}] (${e.room.id}) ===`
            : `<!-- [MIRROR: ${e.room.title}] (${e.room.id}) -->`,
          human_meaning: `Closing mirror pointer for "${e.room.title}".`
        });
      }
    }
    const allSteps = [...steps, ...bottomMirrors].map((st, idx) => Object.assign({
      step_index: idx,
      step_number: idx + 1,
      paste_instruction: `Paste verbatim into ${st.target_file} (section: ${st.target_section}, anchor: ${st.anchor}). Do NOT rewrite or invent extra logic.`
    }, st));

    // L1 manifest only (no content bodies — preserves INV_2)
    const manifest = allSteps.map(st => ({
      step_index: st.step_index,
      step_number: st.step_number,
      room_id: st.room_id,
      room_title: st.room_title,
      target_file: st.target_file,
      target_section: st.target_section,
      anchor: st.anchor,
      language: st.language,
      output_kind: st.output_kind,
      verified_status: st.verified_status,
      accuracy_100_certified: st.accuracy_100_certified
    }));

    const mode = opts.room_id ? 'step' : (String(opts.mode || 'step').toLowerCase() === 'assemble_all' ? 'assemble_all' : 'step');

    if (mode === 'step') {
      const idx = Math.max(0, Math.min(allSteps.length - 1, Number(opts.step_index) || 0));
      const cur = allSteps[idx];
      const hasMore = idx + 1 < allSteps.length;
      return {
        ok: true,
        code: 'OK',
        mode: 'step',
        project_id: scope.project_id,
        output_type: outputType,
        step_index: idx,
        total_steps: allSteps.length,
        has_more: hasMore,
        next_step_index: hasMore ? idx + 1 : null,
        is_complete: !hasMore,
        current_step: cur,
        manifest
      };
    }

    // Build export/require maps for cross-file wiring in assemble_all
    const roomToFile = new Map(entries.map(e => [e.room.id, e.target_file]));
    const makeRelRequire = (fromFile, toFile) => {
      const fromParts = String(fromFile || '').replace(/\\/g, '/').split('/').slice(0, -1);
      const toParts = String(toFile || '').replace(/\\/g, '/').split('/');
      let common = 0;
      while (common < fromParts.length && common < toParts.length - 1 && fromParts[common] === toParts[common]) common++;
      const ups = fromParts.slice(common).map(() => '..');
      const rest = toParts.slice(common);
      const joined = [...ups, ...rest].join('/').replace(/\.js$/i, '');
      return joined.startsWith('.') ? joined : `./${joined}`;
    };

    // assemble_all: paste every step into its target file & section in exact order with real require/module.exports wiring
    const fileMap = new Map();
    const fileExports = new Map();
    const fileRequires = new Map();
    for (const e of entries) {
      if (!fileExports.has(e.target_file)) fileExports.set(e.target_file, []);
      if (!fileRequires.has(e.target_file)) fileRequires.set(e.target_file, new Map());
      for (const sym of (e.exports || [])) {
        if (!fileExports.get(e.target_file).includes(sym)) fileExports.get(e.target_file).push(sym);
      }
      for (const req of (e.requires || [])) {
        const providerFile = roomToFile.get(req.from_room_id);
        if (providerFile && providerFile !== e.target_file && Array.isArray(req.symbols) && req.symbols.length) {
          const reqMap = fileRequires.get(e.target_file);
          if (!reqMap.has(providerFile)) reqMap.set(providerFile, new Set());
          for (const sym of req.symbols) reqMap.get(providerFile).add(sym);
        }
      }
    }
    for (const st of allSteps) {
      if (!fileMap.has(st.target_file)) {
        fileMap.set(st.target_file, {
          filename: st.target_file,
          output_kind: st.output_kind,
          language: st.language,
          sections: [],
          room_ids: [],
          blocks: []
        });
      }
      const f = fileMap.get(st.target_file);
      if (!f.sections.includes(st.target_section)) f.sections.push(st.target_section);
      if (!f.room_ids.includes(st.room_id)) f.room_ids.push(st.room_id);
      const isDoc = ['report', 'article', 'document'].includes(st.output_kind) || st.language === 'markdown';
      if (isDoc) {
        const heading = st.target_section && st.target_section !== 'body'
          ? `## ${st.target_section.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())} — ${st.room_title}`
          : `## ${st.room_title}`;
        f.blocks.push(st.anchor === 'bottom' && st.target_section === 'closing_mirror'
          ? st.content
          : `${heading}\n\n${st.content}`);
      } else {
        f.blocks.push(`// === [${st.room_title}] (${st.room_id} | section: ${st.target_section} | anchor: ${st.anchor}) ===\n${st.content}`);
      }
    }

    const files = [];
    for (const f of fileMap.values()) {
      const isDoc = ['report', 'article', 'document'].includes(f.output_kind) || f.language === 'markdown';
      const isJs = f.language === 'javascript' || f.language === 'js';
      const headerParts = [];
      if (isDoc && blueprint && blueprint.title) headerParts.push(`# ${blueprint.title}`);
      if (isJs && fileRequires.has(f.filename) && fileRequires.get(f.filename).size > 0) {
        for (const [provFile, symsSet] of fileRequires.get(f.filename).entries()) {
          headerParts.push(`const { ${Array.from(symsSet).join(', ')} } = require('${makeRelRequire(f.filename, provFile)}');`);
        }
      }
      const bodyCombined = f.blocks.join('\n\n');
      const footerParts = [];
      if (isJs && fileExports.has(f.filename) && fileExports.get(f.filename).length > 0 && !/\bmodule\.exports\b/.test(bodyCombined)) {
        footerParts.push(`module.exports = {\n  ${fileExports.get(f.filename).join(',\n  ')}\n};`);
      }
      const parts = [...(headerParts.length ? [headerParts.join('\n')] : []), bodyCombined, ...footerParts];
      files.push({
        filename: f.filename,
        output_kind: f.output_kind,
        sections: f.sections,
        room_ids: f.room_ids,
        exports: fileExports.get(f.filename) || [],
        content: parts.join('\n\n') + '\n'
      });
    }
    const bundleText = files.map(f => {
      const isDoc = ['report', 'article', 'document'].includes(f.output_kind);
      return isDoc ? `<!-- FILE: ${f.filename} -->\n${f.content}` : `// FILE: ${f.filename}\n${f.content}`;
    }).join('\n');

    return {
      ok: true,
      code: 'OK',
      mode: 'assemble_all',
      project_id: scope.project_id,
      output_type: outputType,
      total_steps: allSteps.length,
      files,
      bundle_text: bundleText,
      manifest,
      architecture_audit: auditArchitectureToLeafConsistency(state, scope.project_id)
    };
  }

  function auditArchitectureToLeafConsistency(rawState, projectId) {
    const state = (rawState && rawState.rooms && !Array.isArray(rawState.rooms))
      ? rawState
      : ensureConsoleState(rawState);
    const rooms = getRoomsMap(state);
    const scope = getProjectScope(state, projectId !== undefined ? projectId : state.active_project_id);
    const scopedRooms = Object.values(rooms).filter(r =>
      r && r.state !== 'STALE' && r.kind !== 'method' && (scope.is_all || scope.room_ids.has(r.id))
    );

    const architecture_missing_leaves = [];
    const architecture_unverified_leaves = [];
    const parent_rule_violations = [];
    const unbound_wires = [];
    const duplicate_exports = [];
    const unreferenced_leaves = [];

    const activeLeavesOf = (parentRoom) => (parentRoom.child_room_ids || [])
      .map(cid => rooms[cid])
      .filter(c => c && c.state !== 'STALE' && c.kind !== 'method' && (scope.is_all || scope.room_ids.has(c.id)) && (c.room_role === 'leaf' || (c.output_artifact && String(c.output_artifact.code || '').trim())));

    const exportOwners = new Map();
    const referencedRoomIds = new Set();

    for (const r of scopedRooms) {
      const art = (r.output_artifact && String(r.output_artifact.code || '').trim()) ? r.output_artifact : null;
      const isLeaf = r.room_role === 'leaf' || Boolean(art && ((Array.isArray(art.requires) && art.requires.length) || (Array.isArray(art.exports) && art.exports.length)));

      // 1 & 2: Architecture parent completeness
      const childLeaves = activeLeavesOf(r);
      if (r.room_role === 'architecture' && childLeaves.length === 0) {
        architecture_missing_leaves.push({ room_id: r.id, title: r.title });
      } else if ((r.room_role === 'architecture' || childLeaves.length > 0) && childLeaves.length > 0) {
        const unverified = childLeaves.filter(c => c.state !== 'VERIFIED_COLLAPSED');
        if (unverified.length > 0) {
          architecture_unverified_leaves.push({
            room_id: r.id,
            title: r.title,
            total_leaves: childLeaves.length,
            unverified_count: unverified.length,
            unverified_leaf_ids: unverified.map(c => c.id)
          });
        }
      }

      // 3: Parent forbidden_patterns inherited down ancestor chain
      if (art && art.code) {
        const cleanedCode = stripJsComments(art.code);
        const seenAnc = new Set([r.id]);
        let ancId = r.parent_room_id;
        while (ancId && rooms[ancId] && !seenAnc.has(ancId)) {
          seenAnc.add(ancId);
          const anc = rooms[ancId];
          for (const fp of (anc.forbidden_patterns || [])) {
            const pat = String(fp && fp.pattern || '').trim();
            if (!pat) continue;
            const escaped = pat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const re = new RegExp(`\\b${escaped}\\b`);
            if (re.test(cleanedCode)) {
              parent_rule_violations.push({
                code: ERROR_CODES.ERR_PARENT_RULE_VIOLATION,
                leaf_room_id: r.id,
                leaf_title: r.title,
                parent_room_id: anc.id,
                parent_title: anc.title,
                pattern: pat,
                reason: fp.reason || `Forbidden by "${anc.title}".`
              });
            }
          }
          ancId = anc.parent_room_id;
        }
      }

      // 4: Unbound cross-room requires
      if (art && Array.isArray(art.requires)) {
        for (const req of art.requires) {
          const prov = rooms[req.from_room_id];
          if (req.from_room_id) referencedRoomIds.add(req.from_room_id);
          if (!prov || prov.state === 'STALE') {
            unbound_wires.push({
              code: ERROR_CODES.ERR_UNBOUND_WIRE,
              leaf_room_id: r.id,
              leaf_title: r.title,
              from_room_id: req.from_room_id,
              missing_symbols: req.symbols || [],
              reason: !prov ? `Target room "${req.from_room_id}" not found.` : `Target room "${req.from_room_id}" is STALE (INV_3).`
            });
            continue;
          }
          const provExports = new Set((prov.output_artifact && Array.isArray(prov.output_artifact.exports)) ? prov.output_artifact.exports : []);
          const missingSyms = (req.symbols || []).filter(sym => !provExports.has(sym));
          if (missingSyms.length > 0) {
            unbound_wires.push({
              code: ERROR_CODES.ERR_UNBOUND_WIRE,
              leaf_room_id: r.id,
              leaf_title: r.title,
              from_room_id: req.from_room_id,
              missing_symbols: missingSyms,
              reason: `Room "${prov.title}" does not export: ${missingSyms.join(', ')}.`
            });
          }
        }
      }

      // 5: Track exports for duplicate detection (only leaf rooms with explicit code)
      if (isLeaf && art && Array.isArray(art.exports)) {
        for (const sym of art.exports) {
          if (!exportOwners.has(sym)) exportOwners.set(sym, []);
          exportOwners.get(sym).push({ room_id: r.id, title: r.title, filename: art.filename });
        }
      }
    }

    for (const [symbol, owners] of exportOwners.entries()) {
      if (owners.length >= 2) {
        duplicate_exports.push({
          code: ERROR_CODES.ERR_DUPLICATE_EXPORT,
          symbol,
          owners
        });
      }
    }

    // 6: Unreferenced leaf rooms (informational shrink candidates)
    for (const r of scopedRooms) {
      const art = (r.output_artifact && String(r.output_artifact.code || '').trim()) ? r.output_artifact : null;
      if (r.room_role === 'leaf' && art && !art.is_entrypoint && Array.isArray(art.exports) && art.exports.length > 0 && !referencedRoomIds.has(r.id)) {
        unreferenced_leaves.push({
          room_id: r.id,
          title: r.title,
          exports: art.exports.slice()
        });
      }
    }

    const hardOk = architecture_missing_leaves.length === 0 &&
      architecture_unverified_leaves.length === 0 &&
      parent_rule_violations.length === 0 &&
      unbound_wires.length === 0 &&
      duplicate_exports.length === 0;

    const primaryCode = parent_rule_violations.length
      ? ERROR_CODES.ERR_PARENT_RULE_VIOLATION
      : (unbound_wires.length
        ? ERROR_CODES.ERR_UNBOUND_WIRE
        : (duplicate_exports.length ? ERROR_CODES.ERR_DUPLICATE_EXPORT : 'OK'));

    return {
      ok: hardOk,
      code: hardOk ? 'OK' : primaryCode,
      project_id: scope.project_id,
      architecture_missing_leaves,
      architecture_unverified_leaves,
      parent_rule_violations,
      unbound_wires,
      duplicate_exports,
      unreferenced_leaves,
      summary: hardOk
        ? `Architecture-to-leaf audit clean (${unreferenced_leaves.length} unreferenced hint(s)).`
        : `${parent_rule_violations.length} parent rule violation(s), ${unbound_wires.length} unbound wire(s), ${duplicate_exports.length} duplicate export(s), ${architecture_missing_leaves.length} arch room(s) missing leaves, ${architecture_unverified_leaves.length} arch room(s) with unverified leaves.`
    };
  }

  function formatGenerateProgramView(result) {
    if (!result || !result.ok) {
      return `Generate failed: ${(result && result.error) || 'Unknown error'}`;
    }
    if (result.mode === 'step' && result.current_step) {
      const s = result.current_step;
      return [
        `Step ${s.step_number}/${result.total_steps} (${result.output_type}) — ${s.room_title}`,
        `Target: ${s.target_file} | Section: ${s.target_section} | Anchor: ${s.anchor}`,
        `Status: ${s.accuracy_100_certified ? '100% CERTIFIED' : s.verified_status}`,
        `Instruction: ${s.paste_instruction}`,
        '',
        s.content,
        '',
        result.has_more ? `Next: call generate_program with step_index=${result.next_step_index}` : 'Done: final step reached.'
      ].join('\n');
    }
    const lines = [
      `Generated ${result.output_type} (${result.files.length} file(s), ${result.total_steps} step(s)) for ${result.project_id}`,
      ''
    ];
    for (const f of (result.files || [])) {
      lines.push(`--- ${f.filename} (${f.sections.join(', ')}) ---`);
      lines.push(f.content.slice(0, 600) + (f.content.length > 600 ? '\n...(truncated in preview)' : ''));
    }
    return lines.join('\n');
  }

  const JS_RESERVED_WORDS = new Set([
    'default', 'class', 'function', 'return', 'import', 'export', 'switch', 'case',
    'delete', 'new', 'var', 'let', 'const', 'if', 'else', 'for', 'while', 'do',
    'try', 'catch', 'finally', 'throw', 'typeof', 'void', 'in', 'of', 'with',
    'yield', 'await', 'async', 'true', 'false', 'null', 'undefined', 'this',
    'super', 'extends', 'implements', 'interface', 'package', 'private', 'protected',
    'public', 'static', 'enum', 'break', 'continue', 'debugger', 'instanceof'
  ]);

  const PY_RESERVED_WORDS = new Set([
    'def', 'class', 'return', 'import', 'from', 'as', 'if', 'elif', 'else',
    'for', 'while', 'try', 'except', 'finally', 'raise', 'with', 'yield',
    'lambda', 'pass', 'break', 'continue', 'and', 'or', 'not', 'in', 'is',
    'None', 'True', 'False', 'global', 'nonlocal', 'assert', 'del', 'async', 'await'
  ]);

  function toCodeSlug(text, fallback = 'module') {
    const cleaned = String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48)
      .replace(/_+$/g, '');
    return cleaned || String(fallback || 'module').toLowerCase().replace(/[^a-z0-9_]/g, '_') || 'module';
  }

  function toCamelIdent(text, fallback = 'handleRoom') {
    const words = String(text || '')
      .replace(/[^A-Za-z0-9]+/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    let ident = '';
    if (words.length) {
      ident = words.map((w, i) => {
        const lower = w.toLowerCase();
        if (i === 0) return lower;
        return lower.charAt(0).toUpperCase() + lower.slice(1);
      }).join('');
    }
    if (!ident) ident = String(fallback || 'handleRoom');
    if (/^[0-9]/.test(ident)) ident = `_${ident}`;
    if (JS_RESERVED_WORDS.has(ident)) ident = `${ident}Val`;
    return ident;
  }

  function toSnakeIdent(text, fallback = 'handle_room') {
    let ident = String(text || '')
      .replace(/[^A-Za-z0-9]+/g, '_')
      .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
      .toLowerCase()
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '');
    if (!ident) ident = String(fallback || 'handle_room');
    if (/^[0-9]/.test(ident)) ident = `_${ident}`;
    if (PY_RESERVED_WORDS.has(ident)) ident = `${ident}_val`;
    return ident;
  }

  function inferDefaultValueFromSchema(propSchema) {
    if (!propSchema || typeof propSchema !== 'object') return null;
    if (propSchema.default !== undefined) return propSchema.default;
    if (Array.isArray(propSchema.enum) && propSchema.enum.length > 0) return propSchema.enum[0];
    const t = String(propSchema.type || '').toLowerCase();
    if (t === 'string') return '';
    if (t === 'number' || t === 'integer') return 0;
    if (t === 'boolean') return false;
    if (t === 'array') return [];
    if (t === 'object') return {};
    return null;
  }

  function sanitizeCommentLine(text) {
    return String(text || '').replace(/\r?\n/g, ' ').replace(/\*\//g, '* /').trim();
  }

  function buildDeterministicRoomScaffold(spec) {
    const lang = spec.language || 'javascript';
    const isPy = lang === 'python';
    const cmt = isPy ? '#' : '//';
    const lines = [];

    lines.push(`${cmt} Room: ${sanitizeCommentLine(spec.room_id)} | ${sanitizeCommentLine(spec.title)}`);
    if (spec.subject) {
      lines.push(`${cmt} Purpose: ${sanitizeCommentLine(spec.subject)}`);
    }
    lines.push(`${cmt} Lean 4: ${spec.lean_verified ? 'VERIFIED' : (spec.lean_status || 'UNVERIFIED')}`);
    if (spec.ste_sentence) {
      lines.push(`${cmt} Contract (STE): ${sanitizeCommentLine(spec.ste_sentence)}`);
    }
    if (Array.isArray(spec.dependencies) && spec.dependencies.length > 0) {
      const depList = spec.dependencies.map(d => `${d.filename}:${d.fn_name}`).join(', ');
      lines.push(`${cmt} Upstream Dependencies: ${depList}`);
    }
    if (Array.isArray(spec.active_rules) && spec.active_rules.length > 0) {
      lines.push(`${cmt} Active Rules (${spec.active_rules.length}):`);
      for (const rule of spec.active_rules) {
        lines.push(`${cmt}   - [${sanitizeCommentLine(rule.id)}] ${sanitizeCommentLine(rule.directive)}${rule.reason ? ` (Reason: ${sanitizeCommentLine(rule.reason)})` : ''}`);
      }
    }

    const params = Array.isArray(spec.params) ? spec.params : [];
    const paramMeta = Array.isArray(spec.param_meta) ? spec.param_meta : [];
    const returnProps = (spec.return_entries && spec.return_entries.length > 0) ? spec.return_entries : [];

    if (isPy) {
      const sigParams = params.join(', ');
      lines.push(`def ${spec.fn_name}(${sigParams}):`);
      lines.push(`    """Deterministic scaffold for ${sanitizeCommentLine(spec.title)}."""`);
      for (let i = 0; i < params.length; i++) {
        const p = params[i];
        const meta = paramMeta[i] || { guardNullish: true };
        if (meta.guardNullish) {
          lines.push(`    if ${p} is None:`);
          lines.push(`        raise ValueError("Missing required input: ${p}")`);
        }
      }
      for (const rule of (spec.active_rules || [])) {
        lines.push(`    # RULE [${sanitizeCommentLine(rule.id)}]: ${sanitizeCommentLine(rule.directive)}`);
      }
      lines.push(`    # DO: ${sanitizeCommentLine(spec.do_action || 'execute contract logic')}`);
      if (returnProps.length > 0) {
        const pairs = returnProps.map(rp => {
          const pyVal = rp.default_value === true ? 'True'
            : (rp.default_value === false ? 'False'
              : (rp.default_value === null ? 'None' : JSON.stringify(rp.default_value)));
          return `${JSON.stringify(rp.key)}: ${pyVal}`;
        });
        lines.push(`    return {${pairs.join(', ')}}`);
      } else {
        lines.push(`    return {"ok": True, "room_id": ${JSON.stringify(spec.room_id)}, "action": ${JSON.stringify(spec.do_action || 'execute')}}`);
      }
      return lines.join('\n');
    }

    const sig = lang === 'typescript'
      ? `export function ${spec.fn_name}(${params.map(p => `${p}: unknown`).join(', ')}): Record<string, unknown>`
      : `function ${spec.fn_name}(${params.join(', ')})`;
    lines.push(`${sig} {`);
    for (let i = 0; i < params.length; i++) {
      const p = params[i];
      const meta = paramMeta[i] || { guardNullish: true };
      if (meta.guardNullish) {
        lines.push(`  if (${p} === undefined || ${p} === null) {`);
        lines.push(`    throw new Error('Missing required input: ${p}');`);
        lines.push(`  }`);
      }
    }
    for (const rule of (spec.active_rules || [])) {
      lines.push(`  // RULE [${sanitizeCommentLine(rule.id)}]: ${sanitizeCommentLine(rule.directive)}`);
    }
    lines.push(`  // DO: ${sanitizeCommentLine(spec.do_action || 'execute contract logic')}`);
    if (returnProps.length > 0) {
      const pairs = returnProps.map(rp => `${JSON.stringify(rp.key)}: ${JSON.stringify(rp.default_value)}`);
      lines.push(`  return { ${pairs.join(', ')} };`);
    } else {
      lines.push(`  return { ok: true, room_id: ${JSON.stringify(spec.room_id)}, action: ${JSON.stringify(spec.do_action || 'execute')} };`);
    }
    lines.push('}');
    return lines.join('\n');
  }

  function resolveRoomFnAndFilename(room, language = 'javascript') {
    const lang = ['javascript', 'typescript', 'python'].includes(String(language || '').toLowerCase())
      ? String(language).toLowerCase()
      : 'javascript';
    const ext = lang === 'python' ? 'py' : (lang === 'typescript' ? 'ts' : 'js');
    const lc = (room && room.logic_contract && typeof room.logic_contract === 'object') ? room.logic_contract : {};
    const ioCases = Array.isArray(lc.io_cases) ? lc.io_cases : [];
    const art = (room && room.output_artifact && typeof room.output_artifact === 'object') ? room.output_artifact : null;

    let filename = (art && art.filename && String(art.filename).trim()) ? String(art.filename).trim() : '';
    if (!filename) {
      filename = `src/${toCodeSlug((room && room.title) || (room && room.id) || 'room', (room && room.id) || 'room')}.${ext}`;
    }

    const rawFn = (ioCases[0] && ioCases[0].fn_name)
      ? String(ioCases[0].fn_name)
      : (lc.do_action ? String(lc.do_action) : String((room && room.title) || (room && room.id) || 'handleRoom'));
    const fnName = lang === 'python'
      ? toSnakeIdent(rawFn, 'handle_room')
      : toCamelIdent(rawFn, 'handleRoom');

    return { language: lang, ext, filename, fn_name: fnName };
  }

  function synthesizeRoomCodeDesign(rawState, roomId, opts = {}) {
    const state = (rawState && rawState.rooms && !Array.isArray(rawState.rooms))
      ? rawState
      : ensureConsoleState(rawState);
    const rooms = getRoomsMap(state);
    const target = rooms[roomId || state.active_room_id];
    if (!target) {
      return makeEngineError(ERROR_CODES.ERR_ROOM_NOT_FOUND, `Room "${roomId}" not found.`);
    }
    if (target.state === 'STALE') {
      return makeEngineError(ERROR_CODES.ERR_INV3_STALE_ROOM, `INV_3: Room "${target.id}" is STALE and suppressed.`);
    }

    const requestedLang = opts && opts.language ? String(opts.language).toLowerCase() : '';
    const artLang = target.output_artifact && target.output_artifact.language
      ? String(target.output_artifact.language).toLowerCase()
      : '';
    const lang = ['javascript', 'typescript', 'python'].includes(requestedLang)
      ? requestedLang
      : (['javascript', 'typescript', 'python'].includes(artLang) ? artLang : 'javascript');

    const { filename, fn_name } = resolveRoomFnAndFilename(target, lang);
    const lc = (target.logic_contract && typeof target.logic_contract === 'object') ? target.logic_contract : {};
    const ioCases = Array.isArray(lc.io_cases) ? lc.io_cases : [];
    const hasContract = Boolean(
      (Array.isArray(lc.if_inputs) && lc.if_inputs.length > 0)
      || String(lc.do_action || '').trim()
      || (Array.isArray(lc.then_outputs) && lc.then_outputs.length > 0)
      || (lc.output_schema && typeof lc.output_schema === 'object')
      || ioCases.length > 0
    );

    const rawInputs = Array.isArray(lc.if_inputs) ? lc.if_inputs : [];
    const params = [];
    const seenParams = new Set();
    const paramMeta = [];
    for (let i = 0; i < rawInputs.length; i++) {
      const pName = lang === 'python'
        ? toSnakeIdent(rawInputs[i], `input_${i + 1}`)
        : toCamelIdent(rawInputs[i], `input${i + 1}`);
      if (seenParams.has(pName)) continue;
      seenParams.add(pName);
      const allowsNullish = ioCases.some(c => {
        const argsList = Array.isArray(c && c.input) ? c.input : (c && c.input !== undefined ? [c.input] : []);
        return argsList.length > i && (argsList[i] === null || argsList[i] === undefined);
      });
      params.push(pName);
      paramMeta.push({ raw: String(rawInputs[i]), guardNullish: !allowsNullish });
    }

    const schemaProps = (lc.output_schema && lc.output_schema.properties && typeof lc.output_schema.properties === 'object')
      ? lc.output_schema.properties
      : {};
    const thenOutputs = Array.isArray(lc.then_outputs)
      ? lc.then_outputs.map(s => String(s || '').trim()).filter(Boolean)
      : [];
    const returnMap = new Map();
    for (const [k, pSch] of Object.entries(schemaProps)) {
      returnMap.set(k, { key: k, schema: pSch, default_value: inferDefaultValueFromSchema(pSch) });
    }
    for (const outKey of thenOutputs) {
      if (!returnMap.has(outKey)) {
        returnMap.set(outKey, { key: outKey, schema: null, default_value: true });
      }
    }
    const returnEntries = Array.from(returnMap.values());

    // Resolve upstream dependencies inside project scope
    const scope = getProjectScope(state, opts && opts.project_id !== undefined ? opts.project_id : (target.project_id || state.active_project_id));
    const depIds = new Set();
    if (target.derived_from_id && rooms[target.derived_from_id] && target.derived_from_id !== target.id) {
      depIds.add(target.derived_from_id);
    }
    for (const e of (state.edges || [])) {
      if (!e || e.status === 'declined') continue;
      if (['DERIVED_FROM', 'SUPPORTS', 'BRIDGES_TO'].includes(e.type) && e.target_id === target.id && e.source_id && e.source_id !== target.id) {
        depIds.add(e.source_id);
      }
    }
    const dependencies = [];
    for (const did of depIds) {
      const depRoom = rooms[did];
      if (!depRoom || depRoom.state === 'STALE' || depRoom.kind === 'method') continue;
      if (!scope.is_all && !scope.room_ids.has(depRoom.id)) continue;
      if (depRoom.id === 'room-general' && scope.room_ids.size > 1) continue;
      const depMeta = resolveRoomFnAndFilename(depRoom, lang);
      dependencies.push({
        room_id: depRoom.id,
        title: depRoom.title,
        filename: depMeta.filename,
        fn_name: depMeta.fn_name
      });
    }
    dependencies.sort((a, b) => a.room_id.localeCompare(b.room_id));

    const activeRules = (Array.isArray(target.rules) ? target.rules : [])
      .filter(r => r && r.status !== 'retired')
      .map(r => ({
        id: String(r.id || ''),
        directive: String(r.directive || ''),
        reason: String(r.reason || '')
      }));

    const lv = (target.lean_verification && typeof target.lean_verification === 'object') ? target.lean_verification : null;
    const leanVerified = Boolean(lv && lv.status === 'VERIFIED' && lv.backend === 'lean4' && Number(lv.exit_code || 0) === 0);
    const leanStatus = leanVerified ? 'VERIFIED' : (lv && lv.status ? String(lv.status) : 'UNVERIFIED');
    const steSentence = (lv && lv.ste_back_translation && lv.ste_back_translation.ste_sentence)
      ? String(lv.ste_back_translation.ste_sentence)
      : (lv && lv.lean_code ? String(translateLeanToSteDeterministic(lv.lean_code).ste_sentence || '') : '');

    const hasAttached = Boolean(target.output_artifact && String(target.output_artifact.code || '').trim());
    const useAttached = hasAttached && !(opts && opts.forceScaffold);
    const codeSource = useAttached ? 'attached_artifact' : 'deterministic_scaffold';
    const code = useAttached
      ? String(target.output_artifact.code)
      : buildDeterministicRoomScaffold({
          room_id: target.id,
          title: target.title,
          subject: target.subject || '',
          language: lang,
          fn_name,
          params,
          param_meta: paramMeta,
          do_action: lc.do_action || '',
          return_entries: returnEntries,
          dependencies,
          active_rules: activeRules,
          lean_verified: leanVerified,
          lean_status: leanStatus,
          ste_sentence: steSentence
        });

    const ioAssertions = generateContractIoAssertions(lc);
    const gaps = [];
    if (!hasContract) gaps.push({ kind: 'NO_LOGIC_CONTRACT', room_id: target.id, detail: 'Missing logic_contract (if_inputs / do_action / then_outputs).' });
    if (ioCases.length === 0) gaps.push({ kind: 'NO_IO_CASES', room_id: target.id, detail: 'No executable io_cases defined on logic_contract.' });
    if (!leanVerified) gaps.push({ kind: 'UNVERIFIED_LEAN', room_id: target.id, detail: `Lean 4 verification is ${leanStatus} (not VERIFIED).` });
    if (target.state === 'CONTESTED') gaps.push({ kind: 'CONTESTED_CLASH', room_id: target.id, detail: 'Room has an unresolved CONTRADICTS clash.' });
    if (codeSource === 'deterministic_scaffold') gaps.push({ kind: 'SCAFFOLD_ONLY', room_id: target.id, detail: 'Using deterministic scaffold; attach verified implementation via penny_set_room_output.' });

    return {
      ok: true,
      code: 'OK',
      room_design: {
        room_id: target.id,
        title: target.title,
        state: target.state,
        language: lang,
        filename,
        fn_name,
        params,
        returns: returnEntries.map(r => r.key),
        output_schema: lc.output_schema || null,
        dependencies,
        active_rules: activeRules,
        lean_verified: leanVerified,
        lean_status: leanStatus,
        ste_sentence: steSentence,
        code_source: codeSource,
        code,
        io_assertions: ioAssertions,
        gaps
      }
    };
  }

  function designProjectCode(rawState, opts = {}) {
    const state = (rawState && rawState.rooms && !Array.isArray(rawState.rooms))
      ? rawState
      : ensureConsoleState(rawState);
    const rooms = getRoomsMap(state);
    const requestedPid = (opts && opts.project_id !== undefined) ? opts.project_id : state.active_project_id;
    const scope = getProjectScope(state, requestedPid);
    const lang = ['javascript', 'typescript', 'python'].includes(String((opts && opts.language) || '').toLowerCase())
      ? String(opts.language).toLowerCase()
      : 'javascript';

    const scopedRooms = Object.values(rooms).filter(r => r && (scope.is_all || scope.room_ids.has(r.id)));
    const activeRooms = scopedRooms.filter(r => {
      if (!r || r.state === 'STALE' || r.kind === 'method') return false;
      if (r.id === 'room-general' && scopedRooms.length > 1) return false;
      return true;
    });

    const contested = activeRooms.filter(r => r.state === 'CONTESTED');
    if (contested.length > 0 && !(opts && opts.allowContested === true)) {
      return makeEngineError(
        ERROR_CODES.ERR_BUILD_CONTESTED_ROOMS,
        `Cannot design project code while ${contested.length} room(s) have unresolved clashes (${contested.map(r => r.title).join(', ')}).`,
        { project_id: scope.project_id, contested_room_ids: contested.map(r => r.id) }
      );
    }

    // Topological sort of all active rooms in scope
    const byId = new Map(activeRooms.map(r => [r.id, r]));
    const inDeg = new Map();
    const adj = new Map();
    for (const r of activeRooms) {
      inDeg.set(r.id, 0);
      adj.set(r.id, []);
    }
    const addDepEdge = (fromId, toId) => {
      if (!fromId || !toId || fromId === toId || !byId.has(fromId) || !byId.has(toId)) return;
      if (!adj.get(fromId).includes(toId)) {
        adj.get(fromId).push(toId);
        inDeg.set(toId, (inDeg.get(toId) || 0) + 1);
      }
    };
    for (const r of activeRooms) {
      if (r.derived_from_id) addDepEdge(r.derived_from_id, r.id);
      if (r.parent_room_id) addDepEdge(r.parent_room_id, r.id);
    }
    for (const e of (state.edges || [])) {
      if (!e || e.status === 'declined') continue;
      if (e.type === 'DERIVED_FROM') {
        // DERIVED_FROM is stored { source_id: child, target_id: parent } — order parent before child
        addDepEdge(e.target_id, e.source_id);
      } else if (e.type === 'SUPPORTS' || e.type === 'BRIDGES_TO') {
        addDepEdge(e.source_id, e.target_id);
      }
    }

    const isTop = (r) => Array.isArray(r.output_artifact && r.output_artifact.anchors) && r.output_artifact.anchors.includes('top');
    const sortQueue = (arr) => arr.sort((a, b) => {
      if (isTop(a) !== isTop(b)) return isTop(a) ? -1 : 1;
      const tCmp = String(a.title || a.id).localeCompare(String(b.title || b.id));
      return tCmp !== 0 ? tCmp : String(a.id).localeCompare(String(b.id));
    });

    const ordered = [];
    const visited = new Set();
    const ready = activeRooms.filter(r => (inDeg.get(r.id) || 0) === 0);
    sortQueue(ready);
    while (ready.length) {
      const cur = ready.shift();
      if (visited.has(cur.id)) continue;
      visited.add(cur.id);
      ordered.push(cur);
      for (const nxtId of (adj.get(cur.id) || [])) {
        inDeg.set(nxtId, Math.max(0, (inDeg.get(nxtId) || 1) - 1));
        if (inDeg.get(nxtId) === 0 && !visited.has(nxtId)) {
          ready.push(byId.get(nxtId));
        }
      }
      sortQueue(ready);
    }
    const remaining = activeRooms.filter(r => !visited.has(r.id));
    sortQueue(remaining);
    for (const r of remaining) ordered.push(r);

    const runSandboxFn = (opts && typeof opts.runSandboxFn === 'function') ? opts.runSandboxFn : null;
    const filesMap = new Map();
    const buildOrder = [];
    const unresolvedGaps = [];
    let attachedCount = 0;
    let scaffoldCount = 0;
    let leanVerifiedCount = 0;
    let totalRules = 0;
    let totalAssertions = 0;

    for (const r of ordered) {
      const syn = synthesizeRoomCodeDesign(state, r.id, {
        project_id: scope.project_id,
        language: lang,
        forceScaffold: Boolean(opts && opts.forceScaffold)
      });
      if (!syn.ok) continue;
      const d = syn.room_design;
      buildOrder.push(d.room_id);
      totalRules += d.active_rules.length;
      totalAssertions += d.io_assertions.length;
      if (d.lean_verified) leanVerifiedCount++;
      if (d.code_source === 'attached_artifact') attachedCount++;
      else scaffoldCount++;

      for (const g of d.gaps) unresolvedGaps.push(g);

      let conf = { ok: true, code: 'OK', skipped: d.language !== 'javascript', assertions_run: 0, error: '' };
      if (d.language === 'javascript') {
        if (d.code_source === 'attached_artifact') {
          conf = verifyOutputConformance(d.code, r.logic_contract || {}, runSandboxFn);
          if (!conf.ok && opts && opts.strictArtifacts === true) {
            return makeEngineError(
              conf.code,
              `Attached artifact conformance failed on "${d.title}": ${conf.error}`,
              { project_id: scope.project_id, failed_room_id: d.room_id, conformance: conf }
            );
          }
          if (!conf.ok) {
            unresolvedGaps.push({ kind: 'CONFORMANCE_FAIL', room_id: d.room_id, detail: conf.error || conf.code });
          }
        } else {
          const sideScan = scanSideEffectsAndDrift(d.code, r.logic_contract || {});
          const catchScan = scanSilentCatches(d.code);
          if (!sideScan.ok) {
            conf = { ok: false, code: sideScan.code, error: sideScan.error, assertions_run: 0 };
          } else if (!catchScan.ok) {
            conf = { ok: false, code: catchScan.code, error: catchScan.error, assertions_run: 0 };
          } else if (opts && opts.verifyScaffolds === true) {
            conf = verifyOutputConformance(d.code, r.logic_contract || {}, runSandboxFn);
          }
          if (!conf.ok) {
            unresolvedGaps.push({ kind: 'SCAFFOLD_CONFORMANCE_FAIL', room_id: d.room_id, detail: conf.error || conf.code });
          }
        }
      }

      if (!filesMap.has(d.filename)) {
        filesMap.set(d.filename, {
          filename: d.filename,
          language: d.language,
          room_ids: [],
          code_sources: [],
          fn_names: [],
          dependencies: [],
          active_rules: [],
          lean_verified_all: true,
          chunks: [],
          test_assertions: [],
          conformance: { ok: true, code: 'OK', errors: [] }
        });
      }
      const entry = filesMap.get(d.filename);
      entry.room_ids.push(d.room_id);
      entry.code_sources.push(d.code_source);
      if (!entry.fn_names.includes(d.fn_name)) entry.fn_names.push(d.fn_name);
      for (const dep of d.dependencies) {
        if (!entry.dependencies.some(x => x.room_id === dep.room_id)) entry.dependencies.push(dep);
      }
      for (const rule of d.active_rules) {
        if (!entry.active_rules.some(x => x.id === rule.id && x.directive === rule.directive)) entry.active_rules.push(rule);
      }
      if (!d.lean_verified) entry.lean_verified_all = false;
      entry.chunks.push(d.code.trim());
      for (const a of d.io_assertions) entry.test_assertions.push(a);
      if (!conf.ok) {
        entry.conformance.ok = false;
        entry.conformance.code = conf.code || 'ERR_CONFORMANCE';
        if (conf.error) entry.conformance.errors.push(`${d.room_id}: ${conf.error}`);
      }
    }

    const files = [];
    for (const entry of filesMap.values()) {
      const uniqueSources = Array.from(new Set(entry.code_sources));
      const codeSource = uniqueSources.length === 1 ? uniqueSources[0] : 'mixed';
      files.push({
        filename: entry.filename,
        language: entry.language,
        room_ids: entry.room_ids,
        code_source: codeSource,
        fn_names: entry.fn_names,
        dependencies: entry.dependencies,
        active_rules: entry.active_rules,
        lean_verified: entry.lean_verified_all,
        code: entry.chunks.join('\n\n') + '\n',
        test_assertions: entry.test_assertions,
        conformance: entry.conformance
      });
    }

    const bundleComment = lang === 'python' ? '#' : '//';
    const bundleCode = files.map(f => `${bundleComment} FILE: ${f.filename}\n${f.code}`).join('\n');
    const stats = {
      room_count: buildOrder.length,
      file_count: files.length,
      attached_artifact_rooms: attachedCount,
      scaffold_rooms: scaffoldCount,
      lean_verified_rooms: leanVerifiedCount,
      total_rules: totalRules,
      total_io_assertions: totalAssertions,
      gap_count: unresolvedGaps.length
    };
    const aiHandoffSummary = [
      `Project "${scope.project_id}" (${lang}): ${stats.room_count} room(s) -> ${stats.file_count} file(s) in topological order.`,
      `Sources: ${stats.attached_artifact_rooms} attached implementation(s), ${stats.scaffold_rooms} deterministic scaffold(s), ${stats.lean_verified_rooms}/${stats.room_count} Lean-verified.`,
      stats.gap_count > 0
        ? `Unresolved design gaps: ${stats.gap_count} (attach real implementations via penny_set_room_output, then verify with penny_build_project).`
        : 'All rooms have contracts, I/O cases, Lean proofs, and attached code.'
    ].join(' ');

    return {
      ok: true,
      code: 'OK',
      project_id: scope.project_id,
      language: lang,
      stats,
      build_order: buildOrder,
      files,
      bundle_code: bundleCode,
      unresolved_gaps: unresolvedGaps,
      ai_handoff_summary: aiHandoffSummary
    };
  }

  // ==================== DETERMINISTIC CONTRACT SIMILARITY & SMART MIN-CUT SPLIT ====================

  function extractRoomSymbolSet(room) {
    const r = (room && typeof room === 'object') ? room : {};
    const inputs = new Set();
    const outputs = new Set();
    const all = new Set();
    const addSym = (raw, bucket) => {
      const s = String(raw || '').trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
      if (!s || s.length < 2) return;
      all.add(s);
      if (bucket) bucket.add(s);
    };

    const lc = (r.logic_contract && typeof r.logic_contract === 'object') ? r.logic_contract : {};
    for (const v of (Array.isArray(lc.if_inputs) ? lc.if_inputs : [])) addSym(v, inputs);
    for (const v of (Array.isArray(lc.then_outputs) ? lc.then_outputs : [])) addSym(v, outputs);

    const steText = String(r.ste_spec || '');
    if (steText.trim()) {
      for (const line of steText.split(/\r?\n/)) {
        const trimmed = line.trim();
        let m;
        if ((m = trimmed.match(/^INPUT\s+([A-Za-z_][A-Za-z0-9_]*)\s*:/i))) {
          addSym(m[1], inputs);
        } else if ((m = trimmed.match(/^OUTPUT\s+([A-Za-z_][A-Za-z0-9_]*)\s*:/i))) {
          addSym(m[1], outputs);
        } else if ((m = trimmed.match(/^ENUM\s+([A-Za-z_][A-Za-z0-9_]*)\s*:/i))) {
          addSym(m[1], null);
        } else if ((m = trimmed.match(/^FORBID\s+([A-Za-z_][A-Za-z0-9_]*)\s+WHEN\s+/i))) {
          addSym(m[1], outputs);
        } else if ((m = trimmed.match(/\bTHEN\s+([A-Za-z_][A-Za-z0-9_]*)\s+MUST\s+BE\b/i))) {
          addSym(m[1], outputs);
        }
      }
    }

    if (Array.isArray(r.rules)) {
      for (const rl of r.rules) {
        if (!rl || rl.status === 'superseded' || rl.status === 'retired') continue;
        const toks = String(rl.directive || '').match(/[A-Za-z_][A-Za-z0-9_]*_[A-Za-z0-9_]*/g) || [];
        for (const tk of toks) addSym(tk, null);
      }
    }
    return { all, inputs, outputs };
  }

  function computeJaccardOverlap(setA, setB) {
    if (!setA || !setB || (!setA.size && !setB.size)) return 0;
    let inter = 0;
    for (const x of setA) {
      if (setB.has(x)) inter++;
    }
    const union = setA.size + setB.size - inter;
    return union > 0 ? inter / union : 0;
  }

  function computeCausalPipeScore(symA, symB) {
    const shared = new Set();
    if (symA && symB) {
      for (const v of symA.outputs) {
        if (symB.inputs.has(v)) shared.add(v);
      }
      for (const v of symB.outputs) {
        if (symA.inputs.has(v)) shared.add(v);
      }
    }
    const list = Array.from(shared);
    return {
      score: list.length ? Math.min(1, 0.7 + (list.length - 1) * 0.15) : 0,
      shared_pipe_vars: list
    };
  }

  function tokenizeSimilarityTerms(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, ' ')
      .split(/\s+/)
      .filter(t => t.length >= 2 && !GROUNDING_STOPWORDS.has(t));
  }

  function buildTfIdfVectors(docs) {
    const docList = Array.isArray(docs) ? docs : [];
    const N = docList.length || 1;
    const df = new Map();
    const tfs = docList.map((d) => {
      const terms = tokenizeSimilarityTerms(d && d.text);
      const tf = new Map();
      const seen = new Set();
      for (const t of terms) {
        tf.set(t, (tf.get(t) || 0) + 1);
        if (!seen.has(t)) {
          seen.add(t);
          df.set(t, (df.get(t) || 0) + 1);
        }
      }
      return { id: d.id, tf, total: terms.length || 1 };
    });
    const out = new Map();
    for (const item of tfs) {
      const vec = new Map();
      for (const [term, count] of item.tf.entries()) {
        const idf = Math.log((N + 1) / ((df.get(term) || 0) + 1)) + 1;
        vec.set(term, (count / item.total) * idf);
      }
      out.set(item.id, vec);
    }
    return out;
  }

  function cosineSimilaritySparse(vecA, vecB) {
    if (!vecA || !vecB || !vecA.size || !vecB.size) return 0;
    let dot = 0;
    let magA = 0;
    let magB = 0;
    for (const [k, v] of vecA.entries()) {
      magA += v * v;
      const bv = vecB.get(k);
      if (bv) dot += v * bv;
    }
    for (const v of vecB.values()) magB += v * v;
    const denom = Math.sqrt(magA) * Math.sqrt(magB);
    return denom > 0 ? Math.max(0, Math.min(1, dot / denom)) : 0;
  }

  function cosineSimilarityDense(arrA, arrB) {
    if (!Array.isArray(arrA) || !Array.isArray(arrB) || !arrA.length || arrA.length !== arrB.length) return null;
    let dot = 0;
    let magA = 0;
    let magB = 0;
    for (let i = 0; i < arrA.length; i++) {
      const a = Number(arrA[i]);
      const b = Number(arrB[i]);
      if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
      dot += a * b;
      magA += a * a;
      magB += b * b;
    }
    const denom = Math.sqrt(magA) * Math.sqrt(magB);
    return denom > 0 ? Math.max(0, Math.min(1, dot / denom)) : 0;
  }

  function buildRoomSimilarityText(room) {
    const r = (room && typeof room === 'object') ? room : {};
    const lc = (r.logic_contract && typeof r.logic_contract === 'object') ? r.logic_contract : {};
    const rulesText = Array.isArray(r.rules) ? r.rules.map(x => (x && x.directive) || '').join(' ') : '';
    return [
      r.title, r.title,
      r.subject, r.node_goal, r.reason,
      r.intention, r.belief,
      Array.isArray(lc.if_inputs) ? lc.if_inputs.join(' ') : '',
      lc.do_action || '',
      Array.isArray(lc.then_outputs) ? lc.then_outputs.join(' ') : '',
      rulesText,
      r.ste_spec || '',
      String(r.body || '').slice(0, 1200)
    ].filter(Boolean).join(' ');
  }

  function computeContractRelatedness(roomA, roomB, tfidfMap) {
    const symA = extractRoomSymbolSet(roomA);
    const symB = extractRoomSymbolSet(roomB);
    const jaccard = computeJaccardOverlap(symA.all, symB.all);
    const pipe = computeCausalPipeScore(symA, symB);
    const sharedSymbols = [];
    for (const v of symA.all) {
      if (symB.all.has(v)) sharedSymbols.push(v);
    }

    let tfidf = 0;
    if (tfidfMap && roomA && roomB && tfidfMap.has(roomA.id) && tfidfMap.has(roomB.id)) {
      tfidf = cosineSimilaritySparse(tfidfMap.get(roomA.id), tfidfMap.get(roomB.id));
    } else {
      const localMap = buildTfIdfVectors([
        { id: '__a__', text: buildRoomSimilarityText(roomA) },
        { id: '__b__', text: buildRoomSimilarityText(roomB) }
      ]);
      tfidf = cosineSimilaritySparse(localMap.get('__a__'), localMap.get('__b__'));
    }

    const emb = cosineSimilarityDense(roomA && roomA.embedding_vector, roomB && roomB.embedding_vector);
    const hasSymbols = symA.all.size > 0 && symB.all.size > 0;
    const ioCoupling = hasSymbols ? Math.max(jaccard, 0.5 * jaccard + 0.5 * pipe.score) : null;

    let total;
    if (emb !== null) {
      total = 0.50 * (ioCoupling !== null ? ioCoupling : tfidf) + 0.30 * tfidf + 0.20 * emb;
    } else if (ioCoupling !== null) {
      total = 0.60 * ioCoupling + 0.40 * tfidf;
    } else {
      total = tfidf;
    }

    return {
      relatedness_pct: Math.round(Math.max(0, Math.min(1, total)) * 100),
      symbol_jaccard_pct: Math.round(jaccard * 100),
      causal_pipe_pct: Math.round(pipe.score * 100),
      tfidf_cosine_pct: Math.round(tfidf * 100),
      embedding_cosine_pct: emb !== null ? Math.round(emb * 100) : null,
      shared_symbols: sharedSymbols.slice(0, 12),
      shared_pipe_vars: pipe.shared_pipe_vars.slice(0, 12)
    };
  }

  function compute_room_relatedness(rawState, roomId, opts = {}) {
    const state = ensureConsoleState(rawState);
    const rooms = getRoomsMap(state);
    const refId = String(roomId || state.active_room_id || 'room-general').trim();
    const refRoom = rooms[refId];
    if (!refRoom) {
      return makeEngineError(ERROR_CODES.ERR_ROOM_NOT_FOUND, `Room "${refId}" not found.`);
    }
    const includeStale = Boolean(opts && opts.include_stale === true);
    const includeMethods = Boolean(opts && opts.include_methods === true);
    const limit = Math.max(1, Math.min(100, Number.isFinite(Number(opts && opts.limit)) ? Math.floor(Number(opts.limit)) : 25));
    const scope = getProjectScope(state, opts && opts.project_id);

    const candidates = Object.values(rooms).filter(r => {
      if (!r || r.id === refRoom.id) return false;
      if (!scope.is_all && !scope.room_ids.has(r.id)) return false;
      if (r.kind === 'method' && !includeMethods) return false;
      if (r.state === 'STALE' && !includeStale) return false;
      return true;
    });

    const docs = [refRoom, ...candidates].map(r => ({ id: r.id, text: buildRoomSimilarityText(r) }));
    const tfidfMap = buildTfIdfVectors(docs);

    const ranked = candidates.map(r => {
      const sim = computeContractRelatedness(refRoom, r, tfidfMap);
      return Object.assign({
        room_id: r.id,
        title: r.title || r.id,
        state: r.state || 'DORMANT',
        grounding_status: r.grounding_status || 'PROBATION',
        salience_base: Number.isFinite(Number(r.salience_base)) ? Number(r.salience_base) : 0.5
      }, sim);
    }).sort((a, b) => {
      if (b.relatedness_pct !== a.relatedness_pct) return b.relatedness_pct - a.relatedness_pct;
      if (b.salience_base !== a.salience_base) return b.salience_base - a.salience_base;
      return String(a.title || '').localeCompare(String(b.title || ''));
    });

    return {
      ok: true,
      reference_room_id: refRoom.id,
      reference_title: refRoom.title || refRoom.id,
      total_compared: ranked.length,
      ranked: ranked.slice(0, limit)
    };
  }

  function cluster_contracts_by_relatedness(rawState, opts = {}) {
    const state = ensureConsoleState(rawState);
    const rooms = getRoomsMap(state);
    const minPct = Number.isFinite(Number(opts && opts.min_relatedness_pct)) ? Number(opts.min_relatedness_pct) : 35;
    const maxTokens = Number.isFinite(Number(opts && opts.max_cluster_tokens)) ? Number(opts.max_cluster_tokens) : ROOM_SPLIT_TOKEN_THRESHOLD;
    const scope = getProjectScope(state, opts && opts.project_id);
    const includeStale = Boolean(opts && opts.include_stale === true);

    const nodes = Object.values(rooms).filter(r => {
      if (!r || r.kind === 'method') return false;
      if (!scope.is_all && !scope.room_ids.has(r.id)) return false;
      if (r.state === 'STALE' && !includeStale) return false;
      return true;
    });
    const tfidfMap = buildTfIdfVectors(nodes.map(r => ({ id: r.id, text: buildRoomSimilarityText(r) })));

    const assigned = new Set();
    const clusters = [];
    for (const seed of nodes) {
      if (assigned.has(seed.id)) continue;
      const members = [seed];
      assigned.add(seed.id);
      let tokSum = Number(seed.token_est) || estimateTokens(seed.body || '');

      for (const cand of nodes) {
        if (assigned.has(cand.id)) continue;
        const cTok = Number(cand.token_est) || estimateTokens(cand.body || '');
        if (tokSum + cTok > maxTokens) continue;
        const sim = computeContractRelatedness(seed, cand, tfidfMap);
        if (sim.relatedness_pct >= minPct) {
          members.push(cand);
          assigned.add(cand.id);
          tokSum += cTok;
        }
      }
      clusters.push({
        cluster_id: `cluster-${clusters.length + 1}`,
        room_ids: members.map(m => m.id),
        titles: members.map(m => m.title || m.id),
        token_est: tokSum
      });
    }
    return { ok: true, min_relatedness_pct: minPct, max_cluster_tokens: maxTokens, cluster_count: clusters.length, clusters };
  }

  function formatRelatednessView(relRes) {
    const res = relRes && typeof relRes === 'object' ? relRes : { ranked: [] };
    if (!res.ok) return res.error || 'Could not compute node relatedness.';
    const list = Array.isArray(res.ranked) ? res.ranked : [];
    const lines = [
      `Related to "${res.reference_title}" (${res.reference_room_id}) · compared ${res.total_compared || 0} room(s)`
    ];
    if (!list.length) {
      lines.push('(No other active rooms in scope.)');
      return lines.join('\n');
    }
    list.forEach((it, idx) => {
      const pipeNote = it.shared_pipe_vars && it.shared_pipe_vars.length ? ` · pipe: ${it.shared_pipe_vars.join(', ')}` : '';
      const symNote = it.shared_symbols && it.shared_symbols.length ? ` · shared: ${it.shared_symbols.slice(0, 4).join(', ')}` : '';
      const embNote = it.embedding_cosine_pct !== null ? ` Emb:${it.embedding_cosine_pct}%` : '';
      lines.push(`${idx + 1}. ${it.relatedness_pct}% — ${it.title} (${it.room_id}) [Sym:${it.symbol_jaccard_pct}% Pipe:${it.causal_pipe_pct}% TF-IDF:${it.tfidf_cosine_pct}%${embNote}]${pipeNote}${symNote}`);
    });
    return lines.join('\n');
  }

  function tryPartitionSteByOutputs(steSpec) {
    const raw = String(steSpec || '').trim();
    if (!raw) return null;
    const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const sharedHeader = [];
    const outputs = [];
    const outputSet = new Set();
    const clauseLines = [];
    const invLines = [];

    for (const line of lines) {
      let m;
      if ((m = line.match(/^OUTPUT\s+([A-Za-z_][A-Za-z0-9_]*)\s*:/i))) {
        outputs.push({ name: m[1], line });
        outputSet.add(m[1].toLowerCase());
      } else if (/^(ENUM|INPUT)\s+/i.test(line)) {
        sharedHeader.push(line);
      } else if (/^NEVER\s+/i.test(line) || /^REQUIRE\s+/i.test(line)) {
        invLines.push(line);
      } else {
        clauseLines.push(line);
      }
    }
    if (outputs.length < 2) return null;

    const mid = Math.ceil(outputs.length / 2);
    const groupA = outputs.slice(0, mid);
    const groupB = outputs.slice(mid);
    const setA = new Set(groupA.map(o => o.name.toLowerCase()));
    const setB = new Set(groupB.map(o => o.name.toLowerCase()));

    const clausesA = [];
    const clausesB = [];
    for (const cl of clauseLines) {
      let targetOut = null;
      const mf = cl.match(/^FORBID\s+([A-Za-z_][A-Za-z0-9_]*)\s+WHEN\b/i);
      const mw = cl.match(/\bTHEN\s+([A-Za-z_][A-Za-z0-9_]*)\s+MUST\s+BE\b/i);
      if (mf) targetOut = mf[1].toLowerCase();
      else if (mw) targetOut = mw[1].toLowerCase();
      if (targetOut && setA.has(targetOut)) clausesA.push(cl);
      else if (targetOut && setB.has(targetOut)) clausesB.push(cl);
      else {
        clausesA.push(cl);
        clausesB.push(cl);
      }
    }

    const invA = [];
    const invB = [];
    for (const il of invLines) {
      const low = il.toLowerCase();
      const hitsA = Array.from(setA).some(o => new RegExp(`\\b${o}\\b`).test(low));
      const hitsB = Array.from(setB).some(o => new RegExp(`\\b${o}\\b`).test(low));
      if (hitsA && !hitsB) invA.push(il);
      else if (hitsB && !hitsA) invB.push(il);
      else {
        invA.push(il);
        invB.push(il);
      }
    }

    const buildGroupSte = (grpOuts, grpClauses, grpInvs) => [
      ...sharedHeader,
      ...grpOuts.map(o => o.line),
      ...grpClauses,
      ...grpInvs
    ].join('\n');

    return {
      steA: buildGroupSte(groupA, clausesA, invA),
      steB: buildGroupSte(groupB, clausesB, invB),
      labelA: groupA.map(o => o.name).join(', '),
      labelB: groupB.map(o => o.name).join(', '),
      sharedVars: sharedHeader
        .map(l => {
          const m = l.match(/^(?:INPUT|ENUM)\s+([A-Za-z_][A-Za-z0-9_]*)/i);
          return m ? m[1] : null;
        })
        .filter(Boolean)
    };
  }

  function findSemanticMinCutIndex(rawLines) {
    const N = rawLines.length;
    if (N <= 2) return { cutIndex: 1, seamPct: 0 };
    const tfidfMap = buildTfIdfVectors(rawLines.map((ln, idx) => ({ id: idx, text: ln })));
    const minK = N >= 4 ? Math.max(1, Math.floor(N * 0.25)) : 1;
    const maxK = N >= 4 ? Math.min(N - 1, Math.ceil(N * 0.75)) : (N - 1);
    const mid = N / 2;

    let bestK = Math.max(1, Math.ceil(N / 2));
    let bestScore = Infinity;
    let bestRawSim = 0;

    for (let k = minK; k <= maxK; k++) {
      // Compare left context window vs right context window across seam k
      const leftStart = Math.max(0, k - 2);
      const rightEnd = Math.min(N, k + 2);
      let pairSum = 0;
      let pairCount = 0;
      for (let i = leftStart; i < k; i++) {
        for (let j = k; j < rightEnd; j++) {
          pairSum += cosineSimilaritySparse(tfidfMap.get(i), tfidfMap.get(j));
          pairCount++;
        }
      }
      const adjSim = pairCount > 0 ? (pairSum / pairCount) : 0;
      // Mild bonus for natural heading / section transitions & proximity to midpoint
      const isHeading = /^(#{1,4}\s+|[-=]{3,}|\d+\.\s+)/.test(String(rawLines[k] || '').trim());
      const balancePenalty = (Math.abs(k - mid) / N) * 0.08;
      const adjusted = adjSim - (isHeading ? 0.12 : 0) + balancePenalty;
      if (adjusted < bestScore) {
        bestScore = adjusted;
        bestK = k;
        bestRawSim = adjSim;
      }
    }
    return { cutIndex: bestK, seamPct: Math.round(Math.max(0, Math.min(1, bestRawSim)) * 100) };
  }

  // INV_4: Decompose Room body into discrete child Rooms on disk & reset Active_Zone
  function split_room(state, roomId, schemaPartition = null, opts = {}) {
    const rooms = getRoomsMap(state);
    const target = rooms[roomId || state.active_room_id];
    if (!target) return makeEngineError(ERROR_CODES.ERR_ROOM_NOT_FOUND, `Room "${roomId}" not found.`);

    const existingChildRooms = (target.child_room_ids || []).map(cid => rooms[cid]).filter(Boolean);
    if (String(target.body || '').startsWith('[Collapsed after INV_4 split') && existingChildRooms.length >= 2) {
      return makeEngineError(
        ERROR_CODES.ERR_INV4_SPLIT_DUPLICATE,
        `Room "${target.title}" has already been split into ${existingChildRooms.length} sub-topics.`
      );
    }

    const rawLines = String(target.body || '').split(/\r?\n/).filter(Boolean);
    const steSplitPre = (!Array.isArray(schemaPartition) && target.ste_spec)
      ? tryPartitionSteByOutputs(target.ste_spec)
      : null;
    if (!Array.isArray(schemaPartition) && !steSplitPre && target.message_seqs.length < 2 && rawLines.length < 2) {
      return makeEngineError(
        ERROR_CODES.ERR_INV4_SPLIT_TOO_SMALL,
        `Room "${target.title}" is too small to split (needs at least 2 notes or lines).`
      );
    }

    const ts = nowIso();
    let partitions = [];
    let splitStrategy = 'explicit_partition';
    let seamRelatednessPct = 0;
    let sharedSymbols = [];

    const extractSeqFromLine = (ln) => {
      const m = String(ln || '').match(/^\[#(\d+)\s+/);
      return m ? Number(m[1]) : null;
    };

    if (Array.isArray(schemaPartition) && schemaPartition.length >= 2) {
      splitStrategy = 'explicit_partition';
      partitions = schemaPartition.map((p, idx) => ({
        title: String((p && p.title) || `${target.title} Part ${idx + 1}`),
        body: String((p && p.body) || ''),
        ste_spec: String((p && p.ste_spec) || ''),
        message_seqs: Array.isArray(p && p.message_seqs) ? p.message_seqs : []
      }));
    } else if (steSplitPre) {
      splitStrategy = 'ste_symbol_cluster';
      sharedSymbols = steSplitPre.sharedVars;
      const docVecs = buildTfIdfVectors([
        { id: '__a__', text: steSplitPre.steA },
        { id: '__b__', text: steSplitPre.steB },
        ...rawLines.map((ln, idx) => ({ id: idx, text: ln }))
      ]);
      const linesA = [];
      const linesB = [];
      const seqsA = [];
      const seqsB = [];
      rawLines.forEach((ln, idx) => {
        const sA = cosineSimilaritySparse(docVecs.get(idx), docVecs.get('__a__'));
        const sB = cosineSimilaritySparse(docVecs.get(idx), docVecs.get('__b__'));
        const sq = extractSeqFromLine(ln);
        if (sA >= sB) {
          linesA.push(ln);
          if (sq !== null) seqsA.push(sq);
        } else {
          linesB.push(ln);
          if (sq !== null) seqsB.push(sq);
        }
      });
      if (!linesA.length && !linesB.length && target.message_seqs.length >= 2) {
        const midS = Math.ceil(target.message_seqs.length / 2);
        seqsA.push(...target.message_seqs.slice(0, midS));
        seqsB.push(...target.message_seqs.slice(midS));
      }
      partitions = [
        {
          title: `${target.title} · ${steSplitPre.labelA}`.slice(0, 80),
          body: linesA.join('\n'),
          ste_spec: steSplitPre.steA,
          message_seqs: seqsA
        },
        {
          title: `${target.title} · ${steSplitPre.labelB}`.slice(0, 80),
          body: linesB.join('\n'),
          ste_spec: steSplitPre.steB,
          message_seqs: seqsB
        }
      ];
    } else {
      splitStrategy = 'semantic_min_cut';
      const existingTitles = new Set(existingChildRooms.map(c => String(c.title || '').toLowerCase()));
      const nextPartTitle = (startNum) => {
        let n = startNum;
        while (existingTitles.has(`${target.title} · Part ${n}`.toLowerCase())) n++;
        const chosen = `${target.title} · Part ${n}`;
        existingTitles.add(chosen.toLowerCase());
        return chosen;
      };
      const minCut = findSemanticMinCutIndex(rawLines);
      seamRelatednessPct = minCut.seamPct;
      const linesLeft = rawLines.slice(0, minCut.cutIndex);
      const linesRight = rawLines.slice(minCut.cutIndex);
      const leftSeqs = linesLeft.map(extractSeqFromLine).filter(n => n !== null);
      const rightSeqs = linesRight.map(extractSeqFromLine).filter(n => n !== null);
      let seqsA = leftSeqs;
      let seqsB = rightSeqs;
      if (!leftSeqs.length && !rightSeqs.length && target.message_seqs.length) {
        const ratio = rawLines.length ? (minCut.cutIndex / rawLines.length) : 0.5;
        const cutSeq = Math.max(1, Math.min(target.message_seqs.length - 1, Math.round(target.message_seqs.length * ratio)));
        seqsA = target.message_seqs.slice(0, cutSeq);
        seqsB = target.message_seqs.slice(cutSeq);
      }
      partitions = [
        {
          title: nextPartTitle(1),
          body: linesLeft.join('\n'),
          message_seqs: seqsA
        },
        {
          title: nextPartTitle(2),
          body: linesRight.join('\n'),
          message_seqs: seqsB
        }
      ];
    }

    const parentGrounding = target.grounding_status === 'PROBATION' ? 'PROBATION' : 'GROUNDED';
    const parentSalience = parentGrounding === 'PROBATION'
      ? Math.min(PROBATION_SALIENCE_CAP, Number(target.salience_base) || PROBATION_SALIENCE_CAP)
      : Math.max(0.65, Number(target.salience_base) || 0.65);
    const parentInputs = (target.logic_contract && Array.isArray(target.logic_contract.if_inputs))
      ? target.logic_contract.if_inputs.slice()
      : [];

    const createdChildren = [];
    const baseChildCount = target.child_room_ids.length;
    for (let i = 0; i < partitions.length; i++) {
      const part = partitions[i];
      const childId = `${target.id}-sub-${baseChildCount + i + 1}-${Date.now().toString(36).slice(-3)}`;
      const child = normalizeRoom({
        id: childId,
        project_id: (target.project_id && target.project_id !== 'system') ? target.project_id : '',
        title: part.title,
        subject: clampTextTokens(part.body || part.title, 50),
        body: part.body,
        reason: `Split from "${target.title}" (${target.id}) via INV_4 (${splitStrategy})`,
        derived_from_id: target.id,
        origin_pointer: {
          relation: 'derived_from',
          source_room_id: target.id,
          chat_seq: (part.message_seqs && part.message_seqs.length) ? Number(part.message_seqs[0]) : null,
          tool_name: 'split_room',
          captured_at: ts
        },
        logic_contract: parentInputs.length ? { if_inputs: parentInputs, do_action: '', then_outputs: [] } : undefined,
        ste_spec: part.ste_spec || '',
        parent_room_id: target.id,
        child_room_ids: [],
        state: i === partitions.length - 1 ? 'ACTIVE_ZONE' : 'BELIEVED',
        kind: target.kind,
        message_seqs: part.message_seqs,
        premises: [],
        grounding_status: parentGrounding,
        salience_base: parentSalience,
        updated_at: ts
      }, childId);
      rooms[child.id] = child;
      target.child_room_ids.push(child.id);
      createdChildren.push(child);

      // Update message room pointers for child's seqs
      const seqSet = new Set(child.message_seqs);
      for (const m of state.messages) {
        if (seqSet.has(m.seq) && m.room_id === target.id) {
          m.room_id = child.id;
        }
      }
      state.edges.push({
        id: makeId('edge'),
        source_id: target.id,
        target_id: child.id,
        type: 'SUPPORTS',
        salience_weight: 0.75,
        reason: `Fractal room split (INV_4 · ${splitStrategy})`,
        status: 'approved',
        updated_at: ts
      });
    }

    // Wire sibling BRIDGES_TO edges so neither sibling loses shared context (INV_2 compatible)
    let siblingBridgesCreated = 0;
    const symMap = new Map(createdChildren.map(ch => [ch.id, extractRoomSymbolSet(ch)]));
    const childTfIdf = buildTfIdfVectors(createdChildren.map(ch => ({ id: ch.id, text: buildRoomSimilarityText(ch) })));
    for (let i = 0; i < createdChildren.length - 1; i++) {
      const cA = createdChildren[i];
      const cB = createdChildren[i + 1];
      const sim = computeContractRelatedness(cA, cB, childTfIdf);
      if (i === 0 && splitStrategy === 'semantic_min_cut') {
        // Report actual seam relatedness if not already computed or keep min-cut window %
      }
      const bridgeShared = sharedSymbols.length ? sharedSymbols : sim.shared_symbols;
      const sharedNote = bridgeShared.length ? `shared: ${bridgeShared.slice(0, 6).join(', ')}` : 'adjacent split context';
      const seamPct = splitStrategy === 'semantic_min_cut' ? seamRelatednessPct : sim.relatedness_pct;
      state.edges.push({
        id: makeId('edge'),
        source_id: cA.id,
        target_id: cB.id,
        type: 'BRIDGES_TO',
        salience_weight: 0.7,
        reason: `Sibling split bridge (${seamPct}% relatedness · ${sharedNote})`,
        status: 'approved',
        updated_at: ts
      });
      siblingBridgesCreated++;
    }
    void symMap;

    // Flush oversized parent body into a condensed Level-2 summary
    target.subject = clampTextTokens(`Split into ${createdChildren.map(c => c.title).join(', ')}. ${target.subject}`, 50);
    target.body = `[Collapsed after INV_4 split at ${ts}] Child rooms: ${createdChildren.map(c => `${c.id} (${c.title})`).join('; ')}`;
    target.token_est = estimateTokens(target.body);
    target.state = 'BELIEVED';
    target.updated_at = ts;

    // Optional recursive split until every leaf fits under ROOM_SPLIT_TOKEN_THRESHOLD
    const recursiveSplits = [];
    const depth = (opts && Number.isFinite(Number(opts._depth))) ? Math.floor(Number(opts._depth)) : 0;
    const maxDepth = (opts && Number.isFinite(Number(opts.max_depth))) ? Math.floor(Number(opts.max_depth)) : 3;
    if (opts && opts.recursive === true && depth < maxDepth) {
      for (const ch of createdChildren) {
        const chLines = String(ch.body || '').split(/\r?\n/).filter(Boolean);
        if (Number(ch.token_est || 0) > ROOM_SPLIT_TOKEN_THRESHOLD && (chLines.length >= 2 || ch.message_seqs.length >= 2)) {
          const subRes = split_room(state, ch.id, null, { recursive: true, max_depth: maxDepth, _depth: depth + 1 });
          if (subRes && subRes.ok) {
            recursiveSplits.push({ room_id: ch.id, strategy: subRes.split_strategy, children: subRes.children });
          }
        }
      }
    }

    const lastChild = createdChildren[createdChildren.length - 1];
    if (lastChild && !recursiveSplits.length) {
      state.active_room_id = lastChild.id;
      enforceSingleActiveZone(state);
    }
    state.updated_at = ts;

    // Instant Tier-0 STE check on split children (and cross-room consistency)
    const steIssues = [];
    for (const ch of createdChildren) {
      if (String(ch.ste_spec || '').trim()) {
        const check = analyzeSteSpec(ch.ste_spec);
        if (!check.ok) steIssues.push({ room_id: ch.id, code: check.code, error: check.error });
      }
    }
    const crossCheck = checkCrossRoomSteConsistency(state, (target.project_id && target.project_id !== 'system') ? target.project_id : state.active_project_id);
    const steSplitCheck = {
      ok: steIssues.length === 0 && crossCheck.ok,
      child_issues: steIssues,
      cross_room_conflicts: crossCheck.conflicts || []
    };
    appendTraceEntry(state, {
      kind: 'split_room_ste_check',
      ok: steSplitCheck.ok,
      code: steSplitCheck.ok ? 'OK' : ERROR_CODES.ERR_STE_CONTRADICTION,
      summary: steSplitCheck.ok
        ? `Split "${target.title}" into ${createdChildren.length} children via ${splitStrategy} (STE Tier-0 clean)`
        : `Split "${target.title}" detected ${steIssues.length} child issue(s), ${crossCheck.conflicts.length} cross-room conflict(s)`,
      active_room_id: state.active_room_id
    });

    return {
      ok: true,
      parent_id: target.id,
      split_strategy: splitStrategy,
      seam_relatedness_pct: seamRelatednessPct,
      sibling_bridges_created: siblingBridgesCreated,
      recursive_splits: recursiveSplits,
      children: createdChildren.map(c => ({ id: c.id, title: c.title, state: c.state, token_est: c.token_est })),
      active_room_id: state.active_room_id,
      ste_split_check: steSplitCheck
    };
  }

  function verify_and_collapse(state, roomId, proofPayload = {}) {
    const rooms = getRoomsMap(state);
    const target = rooms[roomId || state.active_room_id];
    if (!target) return makeEngineError(ERROR_CODES.ERR_ROOM_NOT_FOUND, `Room "${roomId}" not found.`);
    const ts = nowIso();

    const lv = proofPayload && proofPayload.lean_verification;
    if (!proofPayload || proofPayload.allow_unverified_collapse !== true) {
      const pre = precheckLeanContract(proofPayload && proofPayload.lean_code);
      if (!pre.ok) {
        return makeEngineError(pre.code, pre.error, { diagnostics: pre.errors });
      }
      if (!lv || typeof lv !== 'object') {
        return makeEngineError(
          ERROR_CODES.ERR_LEAN_RUNNER_UNAVAILABLE,
          'Real Lean 4 compiler verification is required before collapsing this topic.'
        );
      }
      if (lv.ok !== true || lv.backend !== 'lean4' || Number(lv.exit_code) !== 0) {
        return makeEngineError(
          lv.code || ERROR_CODES.ERR_LEAN_COMPILE_FAIL,
          lv.error || 'Lean 4 compiler rejected the proof.',
          { diagnostics: Array.isArray(lv.diagnostics) ? lv.diagnostics : [], exit_code: lv.exit_code }
        );
      }
      const conformance = evaluateBackTranslationConformance(
        target,
        proofPayload && proofPayload.lean_code,
        (proofPayload && proofPayload.back_translation) || null
      );
      if (!conformance.ok) {
        return makeEngineError(
          ERROR_CODES.ERR_SPEC_WEAKENED,
          conformance.error,
          { conformance }
        );
      }
      target._pendingSteBackTranslation = conformance;
    }

    const summary = String((proofPayload && proofPayload.summary) || target.subject || target.title).trim();
    const supersedeIds = Array.isArray(proofPayload && proofPayload.supersede_room_ids)
      ? proofPayload.supersede_room_ids.map(String)
      : [];

    target.state = 'VERIFIED_COLLAPSED';
    target.grounding_status = 'VERIFIED_GROUNDED';
    target.salience_base = Math.max(Number(target.salience_base) || 0, VERIFIED_SALIENCE_DEFAULT);
    target.subject = clampTextTokens(summary, 50);
    if (proofPayload && proofPayload.verified_rule) {
      const vr = String(proofPayload.verified_rule).trim();
      if (vr && !target.premises.includes(vr)) target.premises.push(vr);
    }
    if (lv && lv.ok === true && lv.backend === 'lean4') {
      target.lean_verification = {
        status: 'VERIFIED',
        backend: 'lean4',
        engine: String(lv.engine || 'lean4'),
        lean_version: String(lv.lean_version || ''),
        exit_code: 0,
        verified_at: ts,
        lean_code: String((proofPayload && proofPayload.lean_code) || ''),
        diagnostics: [],
        ste_back_translation: target._pendingSteBackTranslation || null
      };
    }
    if (target._pendingSteBackTranslation) delete target._pendingSteBackTranslation;
    target.updated_at = ts;
    target.yaml_spec = renderRoomYamlSpec(target);

    for (const sid of supersedeIds) {
      if (rooms[sid] && sid !== target.id) {
        state.edges.push({
          id: makeId('edge'),
          source_id: target.id,
          target_id: sid,
          type: 'SUPERSEDES',
          salience_weight: 0.9,
          reason: `Superseded by verified collapse of ${target.title}`,
          status: 'approved',
          updated_at: ts
        });
      }
    }

    // Disconnect pending proposed edges attached to this collapsed room
    for (const e of state.edges) {
      if ((e.source_id === target.id || e.target_id === target.id) && e.status === 'proposed') {
        e.status = 'declined';
        e.updated_at = ts;
      }
    }

    enforceStaleSuppression(state);
    if (state.active_room_id === target.id) {
      state.active_room_id = 'room-general';
      if (rooms['room-general'] && rooms['room-general'].state === 'VERIFIED_COLLAPSED') {
        rooms['room-general'].state = 'ACTIVE_ZONE';
      }
      enforceSingleActiveZone(state);
    }
    appendTraceEntry(state, {
      kind: 'lean_collapse',
      ok: true,
      code: 'OK',
      summary: `Verified & collapsed "${target.title}" via ${target.lean_verification ? target.lean_verification.engine : 'unverified_override'}`,
      active_room_id: state.active_room_id,
      details: {
        collapsed_room_id: target.id,
        lean_version: target.lean_verification ? target.lean_verification.lean_version : null
      }
    });
    state.updated_at = ts;
    return {
      ok: true,
      collapsed_room_id: target.id,
      state: target.state,
      lean_verification: target.lean_verification,
      active_room_id: state.active_room_id
    };
  }

  // ==================== FRACTAL ROOMS & REASON-BACKED PROVENANCE ====================

  function create_fractal_room(state, opts = {}) {
    const rooms = getRoomsMap(state);
    const title = String((opts && opts.title) || '').trim();
    const reason = String((opts && opts.reason) || '').trim();
    if (!title) {
      return makeEngineError(ERROR_CODES.ERR_INVALID_ACTION, 'Room title is required.');
    }
    if (!reason) {
      return makeEngineError(
        ERROR_CODES.ERR_REASON_REQUIRED,
        `No Rooms Without a Reason: "${title}" must include a non-empty reason.`
      );
    }

    const parentId = String((opts && opts.parent_room_id) || state.active_room_id || 'room-general');
    const sourceId = String((opts && opts.derived_from_id) || parentId);
    const parentRoom = rooms[parentId];
    if (!parentRoom) {
      return makeEngineError(ERROR_CODES.ERR_ROOM_NOT_FOUND, `Parent room "${parentId}" not found.`);
    }
    if (parentRoom.state === 'STALE') {
      return makeEngineError(ERROR_CODES.ERR_STALE_REASON_SOURCE, `Parent room "${parentId}" is STALE.`);
    }
    const sourceRoom = rooms[sourceId];
    if (!sourceRoom) {
      return makeEngineError(ERROR_CODES.ERR_DERIVED_SOURCE_NOT_FOUND, `Derived source room "${sourceId}" not found.`);
    }
    if (sourceRoom.state === 'STALE') {
      return makeEngineError(ERROR_CODES.ERR_STALE_REASON_SOURCE, `Derived source room "${sourceId}" is STALE.`);
    }

    const ts = nowIso();
    let newId = `room-${slugify(title)}`;
    if (rooms[newId]) newId = `${newId}-${Math.random().toString(36).slice(2, 5)}`;

    const body = String((opts && opts.body) || '').trim();
    const subject = clampTextTokens(String((opts && opts.subject) || body || reason), 50);
    const parentPid = (parentRoom.project_id && parentRoom.project_id !== 'system') ? parentRoom.project_id : '';
    const projectId = String((opts && opts.project_id) || parentPid || (state.active_project_id && state.active_project_id !== 'all' ? state.active_project_id : '')).trim();
    const originToolName = String((opts && opts.origin_tool_name) || (opts && opts.origin_pointer && opts.origin_pointer.tool_name) || 'create_fractal_room').trim() || 'create_fractal_room';
    const originUserVerbatim = String((opts && opts.origin_user_verbatim) || '').trim();
    const originAiResponse = String((opts && opts.origin_ai_response) || '').trim();
    const explicitSeq = (opts && opts.origin_chat_seq !== undefined && opts.origin_chat_seq !== null && Number.isFinite(Number(opts.origin_chat_seq)) && Number(opts.origin_chat_seq) > 0)
      ? Math.floor(Number(opts.origin_chat_seq))
      : ((opts && opts.origin_pointer && Number.isFinite(Number(opts.origin_pointer.chat_seq)) && Number(opts.origin_pointer.chat_seq) > 0)
        ? Math.floor(Number(opts.origin_pointer.chat_seq))
        : null);
    let capturedSeq = explicitSeq;
    let capturedMsgId = (opts && opts.origin_message_id) ? String(opts.origin_message_id).trim() || null : ((opts && opts.origin_pointer && opts.origin_pointer.message_id) ? String(opts.origin_pointer.message_id).trim() || null : null);

    if ((originUserVerbatim || originAiResponse) && (!opts || opts.record_in_chat_ledger !== false) && capturedSeq === null) {
      if (originUserVerbatim) {
        const um = appendMessage(state, {
          role: 'user',
          text: originUserVerbatim,
          room_id: sourceId,
          device_id: originToolName.startsWith('penny_') ? 'mcp' : 'pc',
          channel: originToolName.startsWith('penny_') ? 'mcp' : 'console',
          tool_name: originToolName,
          preserve_room_body: true
        });
        capturedSeq = um.seq;
        capturedMsgId = um.id;
      }
      if (originAiResponse) {
        const am = appendMessage(state, {
          role: 'assistant',
          text: originAiResponse,
          room_id: sourceId,
          device_id: originToolName.startsWith('penny_') ? 'mcp' : 'server',
          channel: originToolName.startsWith('penny_') ? 'mcp' : 'console',
          tool_name: originToolName,
          preserve_room_body: true
        });
        if (capturedSeq === null) {
          capturedSeq = am.seq;
          capturedMsgId = am.id;
        }
      }
    } else if (capturedSeq === null && Array.isArray(state.messages) && state.messages.length) {
      const matching = state.messages.filter(m => m && (m.room_id === sourceId || m.room_id === parentId));
      if (matching.length) {
        const latest = matching[matching.length - 1];
        capturedSeq = Number(latest.seq) || null;
        capturedMsgId = latest.id ? String(latest.id) : null;
      }
    }

    const originPointer = normalizeOriginPointer({
      relation: (opts && opts.origin_relation) || (opts && opts.origin_pointer && opts.origin_pointer.relation) || 'derived_from',
      source_room_id: (opts && opts.origin_pointer && opts.origin_pointer.source_room_id) || sourceId,
      chat_seq: capturedSeq,
      message_id: capturedMsgId,
      tool_name: originToolName,
      captured_at: ts
    }, sourceId, ts);

    const draftCandidate = {
      title,
      subject,
      body,
      reason,
      ste_spec: String((opts && opts.ste_spec) || ''),
      origin_user_verbatim: originUserVerbatim,
      state: body ? 'BELIEVED' : 'DORMANT',
      grounding_status: 'PROBATION'
    };
    const isHumanApproved = Boolean(
      (opts && opts.human_approved === true) ||
      (opts && String(opts.modified_by || '').toLowerCase() === 'human') ||
      (opts && String(opts.grounding_status || '').toUpperCase() === 'GROUNDED')
    );
    const groundingEval = isHumanApproved
      ? { grounded: true, status: 'GROUNDED', overlap_pct: 100 }
      : evaluateWritePathGrounding(draftCandidate);
    const initialGroundingStatus = groundingEval.grounded ? 'GROUNDED' : 'PROBATION';
    const requestedSalience = Number.isFinite(Number(opts && opts.salience_base)) ? Number(opts.salience_base) : null;
    const initialSalience = initialGroundingStatus === 'GROUNDED'
      ? (requestedSalience !== null ? requestedSalience : GROUNDED_SALIENCE_DEFAULT)
      : Math.min(PROBATION_SALIENCE_CAP, requestedSalience !== null ? requestedSalience : PROBATION_SALIENCE_CAP);

    const child = normalizeRoom({
      id: (opts && opts.id && !rooms[opts.id]) ? String(opts.id).trim() : newId,
      project_id: projectId,
      visibility: (opts && opts.visibility) || 'PRIVATE_TOKENIZED',
      arch_tier: (opts && opts.arch_tier) || 'auto',
      room_role: (opts && opts.room_role) || 'auto',
      forbidden_patterns: (opts && opts.forbidden_patterns) || [],
      title,
      subject,
      body,
      node_goal: String((opts && opts.node_goal) || '').trim(),
      intention: String((opts && opts.intention) || '').trim(),
      belief: String((opts && (opts.belief || opts.founding_premise)) || '').trim(),
      founding_contradiction: String((opts && opts.founding_contradiction) || '').trim(),
      modified_at: ts,
      modified_by: String((opts && opts.modified_by) || 'system').trim() || 'system',
      audit_history: [{
        ts,
        modified_by: String((opts && opts.modified_by) || 'system').trim() || 'system',
        action: 'create_room',
        field: 'room',
        summary: `Created "${title}" [${initialGroundingStatus}, sal=${initialSalience.toFixed(2)}]`
      }],
      parent_room_id: parentId,
      derived_from_id: sourceId,
      origin_pointer: originPointer,
      origin_user_verbatim: originUserVerbatim,
      origin_ai_response: originAiResponse,
      reason,
      surprisal_note: String((opts && opts.surprisal_note) || '').trim(),
      logic_contract: (opts && opts.logic_contract) || undefined,
      kind: (opts && opts.kind === 'method') ? 'method' : 'topic',
      state: body ? 'BELIEVED' : 'DORMANT',
      grounding_status: initialGroundingStatus,
      salience_base: initialSalience,
      updated_at: ts
    }, newId);

    rooms[child.id] = child;
    if (!parentRoom.child_room_ids.includes(child.id)) {
      parentRoom.child_room_ids.push(child.id);
      parentRoom.updated_at = ts;
    }

    const edge = {
      id: makeId('edge'),
      source_id: child.id,
      target_id: sourceId,
      type: 'DERIVED_FROM',
      salience_weight: 0.75,
      reason,
      status: 'approved',
      updated_at: ts
    };
    state.edges.push(edge);

    if (opts && opts.enter === true) {
      enter_room(state, child.id, { force_clear: true });
    } else if (opts && opts.clear_context === true) {
      clear_context_window(state, { silent_trace: true });
    }

    appendTraceEntry(state, {
      kind: 'create_fractal_room',
      ok: true,
      code: 'OK',
      summary: `Created fractal room "${child.title}" under "${parentRoom.title}"`,
      active_room_id: state.active_room_id,
      details: { room_id: child.id, parent_room_id: parentId, derived_from_id: sourceId }
    });
    state.updated_at = ts;

    return {
      ok: true,
      room: cloneJson(rooms[child.id]),
      edge: cloneJson(edge),
      parent_id: parentId
    };
  }

  function add_reason_backed_rule(state, roomId, ruleOpts = {}) {
    const rooms = getRoomsMap(state);
    const target = rooms[roomId || state.active_room_id];
    if (!target) {
      return makeEngineError(ERROR_CODES.ERR_ROOM_NOT_FOUND, `Room "${roomId}" not found.`);
    }
    if (target.state === 'STALE') {
      return makeEngineError(ERROR_CODES.ERR_INV3_STALE_ROOM, `Room "${target.id}" is STALE.`);
    }

    const directive = String((ruleOpts && (ruleOpts.directive || ruleOpts.text || ruleOpts.rule)) || '').trim();
    const reason = String((ruleOpts && ruleOpts.reason) || '').trim();
    if (!directive) {
      return makeEngineError(ERROR_CODES.ERR_INVALID_ACTION, 'Rule directive is required.');
    }
    if (!reason) {
      return makeEngineError(
        ERROR_CODES.ERR_REASON_REQUIRED,
        `No Rules Without a Reason: rule "${directive.slice(0, 60)}" requires a non-empty reason.`
      );
    }

    const sourceId = String((ruleOpts && ruleOpts.derived_from_id) || target.derived_from_id || target.parent_room_id || target.id);
    const sourceRoom = rooms[sourceId];
    if (!sourceRoom) {
      return makeEngineError(ERROR_CODES.ERR_DERIVED_SOURCE_NOT_FOUND, `Rule source room "${sourceId}" not found.`);
    }
    if (sourceRoom.state === 'STALE') {
      return makeEngineError(ERROR_CODES.ERR_STALE_REASON_SOURCE, `Rule source room "${sourceId}" is STALE.`);
    }

    const ts = nowIso();
    const rule = normalizeRule({
      id: makeId('rule'),
      directive,
      reason,
      derived_from_id: sourceId,
      status: 'active',
      created_at: ts,
      updated_at: ts
    }, sourceId, ts);

    if (!Array.isArray(target.rules)) target.rules = [];
    target.rules.push(rule);
    const premiseLine = `${directive} (Reason: ${reason})`;
    if (!target.premises.includes(premiseLine)) {
      target.premises.push(premiseLine);
    }
    target.updated_at = ts;
    target.yaml_spec = renderRoomYamlSpec(target);

    if (sourceId !== target.id) {
      const hasSupports = (state.edges || []).some(
        e => e.source_id === target.id && e.target_id === sourceId && e.type === 'SUPPORTS' && e.status !== 'declined'
      );
      if (!hasSupports) {
        state.edges.push({
          id: makeId('edge'),
          source_id: target.id,
          target_id: sourceId,
          type: 'SUPPORTS',
          salience_weight: 0.72,
          reason,
          status: 'approved',
          updated_at: ts
        });
      }
    }

    appendTraceEntry(state, {
      kind: 'add_reason_backed_rule',
      ok: true,
      code: 'OK',
      summary: `Added reason-backed rule to "${target.title}"`,
      active_room_id: state.active_room_id,
      details: { room_id: target.id, rule_id: rule.id, derived_from_id: sourceId }
    });
    state.updated_at = ts;

    return {
      ok: true,
      room_id: target.id,
      rule: cloneJson(rule)
    };
  }

  function audit_reason_provenance(rawState, opts = {}) {
    const state = (rawState && rawState.rooms && !Array.isArray(rawState.rooms))
      ? rawState
      : ensureConsoleState(rawState);
    const rooms = getRoomsMap(state);
    const scope = getProjectScope(state, opts.project_id);
    const autoRetire = Boolean(opts && opts.autoRetireSuperseded);
    const ts = nowIso();

    const orphaned_rooms = [];
    const orphaned_rules = [];
    const superseded_rules = [];
    let checked_rooms = 0;
    let checked_rules = 0;

    for (const r of Object.values(rooms)) {
      if (!r) continue;
      if (!scope.is_all && !scope.room_ids.has(r.id)) continue;
      const isSystem = r.id === 'room-general' || r.id === 'room-method-scientific' || r.id === 'room-method-ste-rulebook';
      if (!isSystem && r.state !== 'STALE') {
        checked_rooms++;
        const missingReason = !String(r.reason || '').trim();
        const src = r.derived_from_id ? rooms[r.derived_from_id] : null;
        const missingSource = !r.derived_from_id || !src;
        const staleSource = Boolean(src && src.state === 'STALE');
        if (missingReason || missingSource || staleSource) {
          orphaned_rooms.push({
            room_id: r.id,
            title: r.title,
            code: staleSource ? ERROR_CODES.ERR_STALE_REASON_SOURCE : ERROR_CODES.ERR_ORPHAN_PROVENANCE,
            issue: missingReason
              ? 'Missing reason for room existence.'
              : (missingSource ? 'Missing valid derived_from_id source room.' : `Derived source "${r.derived_from_id}" is STALE.`)
          });
        }
      }

      const ruleList = Array.isArray(r.rules) ? r.rules : [];
      for (const rule of ruleList) {
        if (!rule || rule.status === 'retired') continue;
        checked_rules++;
        const missingRuleReason = !String(rule.reason || '').trim();
        const ruleSrc = rule.derived_from_id ? rooms[rule.derived_from_id] : null;
        if (missingRuleReason || !rule.derived_from_id || !ruleSrc) {
          if (autoRetire) {
            rule.status = 'orphaned';
            rule.updated_at = ts;
          }
          orphaned_rules.push({
            room_id: r.id,
            rule_id: rule.id,
            directive: rule.directive,
            code: ERROR_CODES.ERR_ORPHAN_PROVENANCE,
            issue: missingRuleReason ? 'Rule missing reason.' : `Missing derived_from_id "${rule.derived_from_id}".`
          });
        } else if (ruleSrc.state === 'STALE') {
          if (autoRetire) {
            rule.status = 'retired';
            rule.updated_at = ts;
          }
          superseded_rules.push({
            room_id: r.id,
            rule_id: rule.id,
            directive: rule.directive,
            derived_from_id: rule.derived_from_id,
            retired: autoRetire,
            code: ERROR_CODES.ERR_STALE_REASON_SOURCE,
            issue: `Source room "${rule.derived_from_id}" is STALE / superseded.`
          });
        }
      }
    }

    if (autoRetire && (orphaned_rules.length || superseded_rules.length)) {
      state.updated_at = ts;
    }

    const ok = orphaned_rooms.length === 0 && orphaned_rules.length === 0 && superseded_rules.length === 0;
    return {
      ok,
      project_id: scope.project_id,
      checked_rooms,
      checked_rules,
      orphaned_rooms,
      orphaned_rules,
      superseded_rules
    };
  }

  function stage_builder_proposal(state, opts = {}) {
    const kind = String((opts && opts.kind) || 'create_room');
    const prop = {
      id: makeId('prop'),
      kind,
      room_id: (opts && opts.room_id) ? String(opts.room_id) : state.active_room_id,
      title: String((opts && opts.title) || 'Staged builder action'),
      detail: String((opts && opts.reason) || (opts && opts.detail) || 'Pending approval'),
      payload: cloneJson((opts && opts.payload) || {}),
      status: 'pending',
      created_at: nowIso()
    };
    if (!Array.isArray(state.proposals)) state.proposals = [];
    state.proposals.push(prop);
    state.updated_at = prop.created_at;
    return { ok: true, proposal: cloneJson(prop) };
  }

  // Sec 16: Boundary Contract Handshake & Limitation Pushback (L1-only, INV_2 preserved)
  function normalizeContractTerm(term) {
    return String(term || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  }

  function matchContractOutput(expectedInput, targetOutputs) {
    const expRaw = String(expectedInput || '').trim();
    if (!expRaw || !Array.isArray(targetOutputs) || !targetOutputs.length) return null;
    const expNorm = normalizeContractTerm(expRaw);
    const expTokens = tokenizeMeaningful(expRaw);
    for (const outRaw of targetOutputs) {
      const outStr = String(outRaw || '').trim();
      if (!outStr) continue;
      const outNorm = normalizeContractTerm(outStr);
      if (expNorm && outNorm && expNorm === outNorm) return outStr;
      if (expTokens.length) {
        const outTokens = tokenizeMeaningful(outStr);
        if (!outTokens.length) continue;
        const outSet = new Set(outTokens);
        const expSet = new Set(expTokens);
        if (expTokens.every(t => outSet.has(t))) return outStr;
        if (outTokens.every(t => expSet.has(t)) && outTokens.length >= 1) return outStr;
      }
    }
    return null;
  }

  function pickLimitationReason(expectedInput, targetTitle, targetState, targetOutputs, targetLimitations) {
    if (targetState === 'STALE') {
      return `Target "${targetTitle}" is STALE (superseded) and cannot fulfill "${expectedInput}".`;
    }
    if (Array.isArray(targetLimitations) && targetLimitations.length) {
      const expTokens = tokenizeMeaningful(expectedInput);
      const matchedLim = targetLimitations.find(lim => {
        const limTokens = new Set(tokenizeMeaningful(lim));
        return expTokens.some(t => limTokens.has(t));
      });
      if (matchedLim) {
        return `Target "${targetTitle}" limitation: ${matchedLim}`;
      }
      const outs = targetOutputs.length ? targetOutputs.join(', ') : 'none';
      return `Target "${targetTitle}" does not output "${expectedInput}" (outputs: [${outs}]; limitations: ${targetLimitations.join('; ')}).`;
    }
    if (!targetOutputs.length) {
      return `Target "${targetTitle}" declares no then_outputs to satisfy "${expectedInput}".`;
    }
    return `Target "${targetTitle}" does not output "${expectedInput}" (only outputs: [${targetOutputs.join(', ')}]).`;
  }

  function negotiateBoundaryContract(state, sourceId, targetId, opts = {}) {
    const rooms = getRoomsMap(state);
    const srcId = String(sourceId || '').trim();
    const tgtId = String(targetId || '').trim();
    const sourceRoom = rooms[srcId];
    const targetRoom = rooms[tgtId];
    if (!sourceRoom) return makeEngineError(ERROR_CODES.ERR_ROOM_NOT_FOUND, `Source room "${srcId}" not found.`);
    if (!targetRoom) return makeEngineError(ERROR_CODES.ERR_ROOM_NOT_FOUND, `Target room "${tgtId}" not found.`);

    // Strict INV_2 L1-only read of targetRoom: NEVER touch body, rules, premises, or messages
    const targetL1 = {
      id: targetRoom.id,
      title: targetRoom.title,
      state: targetRoom.state,
      if_inputs: Array.isArray(targetRoom.logic_contract && targetRoom.logic_contract.if_inputs)
        ? targetRoom.logic_contract.if_inputs.map(s => String(s || '').trim()).filter(Boolean)
        : [],
      then_outputs: Array.isArray(targetRoom.logic_contract && targetRoom.logic_contract.then_outputs)
        ? targetRoom.logic_contract.then_outputs.map(s => String(s || '').trim()).filter(Boolean)
        : [],
      limitations: Array.isArray(targetRoom.logic_contract && targetRoom.logic_contract.limitations)
        ? targetRoom.logic_contract.limitations.map(s => String(s || '').trim()).filter(Boolean)
        : []
    };
    const inspectedFields = [
      'id',
      'title',
      'state',
      'logic_contract.if_inputs',
      'logic_contract.then_outputs',
      'logic_contract.limitations'
    ];

    if (!sourceRoom.logic_contract || typeof sourceRoom.logic_contract !== 'object') {
      sourceRoom.logic_contract = normalizeLogicContract(null);
    }
    const rawExpected = Array.isArray(opts.expected_inputs) && opts.expected_inputs.length
      ? opts.expected_inputs
      : (sourceRoom.logic_contract.if_inputs || []);
    const expectedInputs = Array.from(new Set(rawExpected.map(s => String(s || '').trim()).filter(Boolean)));

    const fulfilled = [];
    const unmet = [];
    for (const inp of expectedInputs) {
      const matched = targetL1.state === 'STALE' ? null : matchContractOutput(inp, targetL1.then_outputs);
      if (matched) {
        fulfilled.push({
          input: inp,
          matched_output: matched,
          target_room_id: targetL1.id,
          target_title: targetL1.title
        });
      } else {
        unmet.push({
          input: inp,
          target_room_id: targetL1.id,
          target_title: targetL1.title,
          reason: pickLimitationReason(inp, targetL1.title, targetL1.state, targetL1.then_outputs, targetL1.limitations)
        });
      }
    }

    const applyPushback = opts.apply_pushback !== false && expectedInputs.length > 0;
    const edgeId = String(opts.edge_id || '').trim();
    const ts = nowIso();
    if (applyPushback) {
      const existingUnbound = Array.isArray(sourceRoom.logic_contract.unbound_ifs)
        ? sourceRoom.logic_contract.unbound_ifs.slice()
        : [];
      const existingPushbacks = Array.isArray(sourceRoom.logic_contract.contract_pushbacks)
        ? sourceRoom.logic_contract.contract_pushbacks.slice()
        : [];

      const fulfilledNorms = new Set(fulfilled.map(f => normalizeContractTerm(f.input)));

      // Check L1 then_outputs of any other approved outgoing edges from sourceId
      const otherSatisfiedNorms = new Set();
      for (const e of (state.edges || [])) {
        if (!e || e.status !== 'approved' || e.source_id !== srcId) continue;
        if (e.type === 'CONTRADICTS' || e.type === 'SUPERSEDES') continue;
        if (e.target_id === tgtId) continue;
        const other = rooms[e.target_id];
        if (!other || other.state === 'STALE') continue;
        const otherOutputs = Array.isArray(other.logic_contract && other.logic_contract.then_outputs)
          ? other.logic_contract.then_outputs
          : [];
        for (const u of unmet) {
          if (matchContractOutput(u.input, otherOutputs)) {
            otherSatisfiedNorms.add(normalizeContractTerm(u.input));
          }
        }
      }

      const nextUnbound = existingUnbound.filter(x => {
        const n = normalizeContractTerm(x);
        return !fulfilledNorms.has(n) && !otherSatisfiedNorms.has(n);
      });
      const nextUnboundNorms = new Set(nextUnbound.map(normalizeContractTerm));
      const nextPushbacks = existingPushbacks.filter(pb => {
        if (!pb || !pb.input) return false;
        const n = normalizeContractTerm(pb.input);
        return !fulfilledNorms.has(n) && !otherSatisfiedNorms.has(n);
      });

      for (const u of unmet) {
        const n = normalizeContractTerm(u.input);
        if (otherSatisfiedNorms.has(n)) continue;
        if (!nextUnboundNorms.has(n)) {
          nextUnbound.push(u.input);
          nextUnboundNorms.add(n);
        }
        const idx = nextPushbacks.findIndex(pb => normalizeContractTerm(pb.input) === n && pb.target_room_id === targetL1.id);
        const rec = {
          input: u.input,
          target_room_id: targetL1.id,
          target_title: targetL1.title,
          edge_id: edgeId,
          reason: u.reason,
          updated_at: ts
        };
        if (idx >= 0) nextPushbacks[idx] = rec;
        else nextPushbacks.push(rec);
      }

      if (nextUnbound.length) sourceRoom.logic_contract.unbound_ifs = nextUnbound;
      else delete sourceRoom.logic_contract.unbound_ifs;
      if (nextPushbacks.length) sourceRoom.logic_contract.contract_pushbacks = nextPushbacks;
      else delete sourceRoom.logic_contract.contract_pushbacks;
      sourceRoom.yaml_spec = renderRoomYamlSpec(sourceRoom);

      appendTraceEntry(state, {
        kind: 'contract_handshake',
        ok: true,
        code: 'OK',
        summary: `L1 handshake ${srcId} -> ${tgtId}: ${fulfilled.length} fulfilled, ${unmet.length} unmet`,
        active_room_id: state.active_room_id,
        details: {
          source_id: srcId,
          target_id: tgtId,
          edge_id: edgeId,
          body_loaded: false,
          fulfilled_count: fulfilled.length,
          unmet_count: unmet.length,
          unbound_ifs: nextUnbound
        }
      });
    }

    const sourceUnboundIfs = Array.isArray(sourceRoom.logic_contract.unbound_ifs)
      ? sourceRoom.logic_contract.unbound_ifs.slice()
      : [];

    return {
      ok: true,
      source_id: srcId,
      target_id: tgtId,
      edge_id: edgeId || null,
      body_loaded: false,
      inspected_fields: inspectedFields,
      expected_inputs: expectedInputs,
      target_then_outputs: targetL1.then_outputs,
      target_limitations: targetL1.limitations,
      fulfilled,
      unmet,
      fully_satisfied: unmet.length === 0,
      source_unbound_ifs: sourceUnboundIfs
    };
  }

  function add_web_edge(state, opts = {}) {
    const rooms = getRoomsMap(state);
    const sourceId = String((opts && opts.source_id) || '').trim();
    const targetId = String((opts && opts.target_id) || '').trim();
    const edgeType = String((opts && opts.type) || 'BRIDGES_TO').trim().toUpperCase();
    const reason = String((opts && opts.reason) || '').trim();
    if (!sourceId || !rooms[sourceId]) {
      return makeEngineError(ERROR_CODES.ERR_ROOM_NOT_FOUND, `Source room "${sourceId}" not found.`);
    }
    if (!targetId || !rooms[targetId]) {
      return makeEngineError(ERROR_CODES.ERR_ROOM_NOT_FOUND, `Target room "${targetId}" not found.`);
    }
    if (sourceId === targetId) {
      return makeEngineError(ERROR_CODES.ERR_INVALID_ACTION, 'Cannot link a room to itself.');
    }
    if (!VALID_EDGE_TYPES.has(edgeType)) {
      return makeEngineError(ERROR_CODES.ERR_INVALID_ACTION, `Invalid edge type "${edgeType}".`);
    }
    if (!reason) {
      return makeEngineError(ERROR_CODES.ERR_REASON_REQUIRED, 'Adding a web edge requires a non-empty reason.');
    }
    if (!Array.isArray(state.edges)) state.edges = [];
    const ts = nowIso();
    const status = opts.stage_only === true ? 'proposed' : (opts.status === 'proposed' || opts.status === 'declined' ? opts.status : 'approved');
    const weight = Math.max(0, Math.min(1, Number.isFinite(Number(opts.salience_weight)) ? Number(opts.salience_weight) : 0.85));
    const edgeId = String((opts && opts.id) || '').trim() || makeId('edge');
    const modifiedBy = String((opts && opts.modified_by) || 'system').trim() || 'system';

    const existing = state.edges.find(e =>
      e && (e.id === edgeId || (e.source_id === sourceId && e.target_id === targetId && e.type === edgeType && e.status !== 'declined'))
    );
    let savedEdge;
    if (existing) {
      existing.salience_weight = weight;
      existing.reason = reason;
      existing.status = status;
      existing.modified_by = modifiedBy;
      existing.updated_at = ts;
      savedEdge = existing;
    } else {
      savedEdge = {
        id: edgeId,
        source_id: sourceId,
        target_id: targetId,
        type: edgeType,
        salience_weight: weight,
        reason,
        status,
        modified_by: modifiedBy,
        updated_at: ts
      };
      state.edges.push(savedEdge);
    }

    let createdProp = null;
    if (edgeType === 'SUPERSEDES' && status === 'approved') {
      enforceStaleSuppression(state);
      appendRoomAudit(rooms[sourceId], {
        modified_by: modifiedBy,
        action: 'SUPERSEDES',
        field: 'edges',
        summary: `Superseded ${targetId}: ${reason}`,
        ts
      });
      rooms[sourceId].yaml_spec = renderRoomYamlSpec(rooms[sourceId]);
      appendRoomAudit(rooms[targetId], {
        modified_by: modifiedBy,
        action: 'SUPERSEDES',
        field: 'state',
        summary: `Superseded by ${sourceId} (STALE, weight 0): ${reason}`,
        ts
      });
      rooms[targetId].updated_at = ts;
      rooms[targetId].yaml_spec = renderRoomYamlSpec(rooms[targetId]);
    } else if (edgeType === 'CONTRADICTS' && status === 'approved') {
      rooms[sourceId].state = 'CONTESTED';
      rooms[sourceId].updated_at = ts;
      rooms[sourceId].yaml_spec = renderRoomYamlSpec(rooms[sourceId]);
      if (opts.stage_proposal !== false) {
        if (!Array.isArray(state.proposals)) state.proposals = [];
        const hasPending = state.proposals.some(p =>
          p && p.status === 'pending' && p.kind === 'CONTRADICTION' &&
          p.room_id === sourceId && p.payload && p.payload.target_room_id === targetId
        );
        if (!hasPending) {
          createdProp = {
            id: makeId('prop'),
            kind: 'CONTRADICTION',
            room_id: sourceId,
            title: String(opts.proposal_title || `Clash: ${rooms[sourceId].title} vs ${rooms[targetId].title}`),
            detail: reason,
            payload: { edge_id: savedEdge.id, target_room_id: targetId, reason },
            status: 'pending',
            created_at: ts
          };
          state.proposals.push(createdProp);
        }
      }
    }

    let contractHandshake = null;
    const srcContract = rooms[sourceId].logic_contract;
    const hasExpectedInputs = Array.isArray(opts.expected_inputs) && opts.expected_inputs.length > 0;
    const hasSourceIfInputs = Boolean(srcContract && Array.isArray(srcContract.if_inputs) && srcContract.if_inputs.length > 0);
    if (status === 'approved' && edgeType !== 'CONTRADICTS' && edgeType !== 'SUPERSEDES' && (hasExpectedInputs || hasSourceIfInputs)) {
      const hs = negotiateBoundaryContract(state, sourceId, targetId, {
        edge_id: savedEdge.id,
        expected_inputs: opts.expected_inputs,
        apply_pushback: opts.apply_pushback !== false
      });
      if (hs && hs.ok) contractHandshake = hs;
    }

    state.updated_at = ts;
    appendTraceEntry(state, {
      kind: 'add_web_edge',
      ok: true,
      code: 'OK',
      summary: `Linked ${sourceId} -[${edgeType}]-> ${targetId} (${status})`,
      active_room_id: state.active_room_id,
      details: { edge_id: savedEdge.id, type: edgeType, status }
    });
    return {
      ok: true,
      edge: cloneJson(savedEdge),
      proposal: createdProp ? cloneJson(createdProp) : null,
      contract_handshake: contractHandshake
    };
  }

  function update_room_notes(state, roomId, patch = {}) {
    const rooms = getRoomsMap(state);
    const target = rooms[roomId || state.active_room_id];
    if (!target) {
      return makeEngineError(ERROR_CODES.ERR_ROOM_NOT_FOUND, `Room "${roomId}" not found.`);
    }
    if (patch && (patch.lean_code !== undefined || patch.lean_verification !== undefined)) {
      return makeEngineError(
        ERROR_CODES.ERR_LOCKED_LEAN_COLUMN,
        'Locked Lean Column: Chat AI cannot edit Lean directly; update STE and let the isolated STE-to-Lean compiler generate Lean.'
      );
    }
    const nextState = patch && patch.state ? String(patch.state).trim() : '';
    if (target.state === 'STALE' && (!nextState || nextState === 'STALE')) {
      return makeEngineError(ERROR_CODES.ERR_INV3_STALE_ROOM, `Room "${target.id}" is STALE.`);
    }
    if (nextState && !VALID_ROOM_STATES.has(nextState)) {
      return makeEngineError(ERROR_CODES.ERR_INVALID_ACTION, `Invalid room state "${nextState}".`);
    }
    const ts = nowIso();
    const touchedFields = [];
    if (patch.title !== undefined && String(patch.title).trim()) { target.title = String(patch.title).trim(); touchedFields.push('title'); }
    if (patch.subject !== undefined) { target.subject = clampTextTokens(String(patch.subject || ''), 50); touchedFields.push('subject'); }
    if (patch.body !== undefined) { target.body = String(patch.body || ''); touchedFields.push('body'); }
    if (patch.append_body !== undefined && String(patch.append_body || '').trim()) {
      target.body = [target.body, String(patch.append_body).trim()].filter(Boolean).join('\n');
      touchedFields.push('body');
    }
    if (patch.node_goal !== undefined) { target.node_goal = String(patch.node_goal || '').trim(); touchedFields.push('node_goal'); }
    if (patch.intention !== undefined) { target.intention = String(patch.intention || '').trim(); touchedFields.push('intention'); }
    if (patch.belief !== undefined || patch.founding_premise !== undefined) {
      target.belief = String(patch.belief !== undefined ? patch.belief : patch.founding_premise || '').trim();
      touchedFields.push('belief');
    }
    if (patch.founding_contradiction !== undefined) {
      target.founding_contradiction = String(patch.founding_contradiction || '').trim();
      touchedFields.push('founding_contradiction');
    }
    if (patch.reason !== undefined && String(patch.reason).trim()) { target.reason = String(patch.reason).trim(); touchedFields.push('reason'); }
    if (patch.surprisal_note !== undefined) target.surprisal_note = String(patch.surprisal_note || '').trim();
    if (patch.project_id !== undefined) target.project_id = String(patch.project_id || '').trim();
    if (patch.arch_tier !== undefined) {
      const t = String(patch.arch_tier || '').toLowerCase();
      if (['auto', 'foundation', 'subsystem', 'detail'].includes(t)) target.arch_tier = t;
    }
    if (patch.room_role !== undefined) {
      const rr = String(patch.room_role || '').toLowerCase();
      if (['auto', 'architecture', 'leaf'].includes(rr)) target.room_role = rr;
    }
    if (Array.isArray(patch.forbidden_patterns)) {
      target.forbidden_patterns = patch.forbidden_patterns
        .filter(p => p && String(typeof p === 'string' ? p : p.pattern || '').trim())
        .map(p => typeof p === 'string'
          ? { pattern: p.trim(), reason: 'Forbidden by parent architecture rule.' }
          : { pattern: String(p.pattern).trim(), reason: String(p.reason || 'Forbidden by parent architecture rule.').trim() });
    }
    if (patch.origin_pointer !== undefined) {
      target.origin_pointer = normalizeOriginPointer(patch.origin_pointer, target.derived_from_id || target.parent_room_id, ts);
      touchedFields.push('origin_pointer');
    } else if (patch.origin_chat_seq !== undefined || patch.origin_tool_name !== undefined || patch.origin_relation !== undefined) {
      const merged = Object.assign({}, target.origin_pointer || {}, {
        relation: patch.origin_relation !== undefined ? patch.origin_relation : (target.origin_pointer && target.origin_pointer.relation),
        chat_seq: patch.origin_chat_seq !== undefined ? patch.origin_chat_seq : (target.origin_pointer && target.origin_pointer.chat_seq),
        message_id: patch.origin_message_id !== undefined ? patch.origin_message_id : (target.origin_pointer && target.origin_pointer.message_id),
        tool_name: patch.origin_tool_name !== undefined ? patch.origin_tool_name : (target.origin_pointer && target.origin_pointer.tool_name),
        captured_at: ts
      });
      target.origin_pointer = normalizeOriginPointer(merged, target.derived_from_id || target.parent_room_id, ts);
      touchedFields.push('origin_pointer');
    }
    if (patch.origin_user_verbatim !== undefined) {
      target.origin_user_verbatim = String(patch.origin_user_verbatim || '').trim();
      touchedFields.push('origin_user_verbatim');
    }
    if (patch.origin_ai_response !== undefined) {
      target.origin_ai_response = String(patch.origin_ai_response || '').trim();
      touchedFields.push('origin_ai_response');
    }
    const explicitGrounding = patch.grounding_status ? String(patch.grounding_status).trim().toUpperCase() : '';
    if (patch.human_approved === true || explicitGrounding === 'GROUNDED' || explicitGrounding === 'VERIFIED_GROUNDED') {
      target.grounding_status = explicitGrounding === 'VERIFIED_GROUNDED' ? 'VERIFIED_GROUNDED' : 'GROUNDED';
      touchedFields.push('grounding_status');
      const unlockedSal = Number.isFinite(Number(patch.salience_base)) ? Number(patch.salience_base) : GROUNDED_SALIENCE_DEFAULT;
      target.salience_base = Math.max(Number(target.salience_base) || 0, unlockedSal);
    } else if (patch.origin_user_verbatim !== undefined && target.grounding_status === 'PROBATION') {
      const check = evaluateWritePathGrounding(target);
      if (check.grounded) {
        target.grounding_status = 'GROUNDED';
        touchedFields.push('grounding_status');
        target.salience_base = Math.max(Number(target.salience_base) || 0, Number.isFinite(Number(patch.salience_base)) ? Number(patch.salience_base) : GROUNDED_SALIENCE_DEFAULT);
      }
    }
    if (patch.salience_base !== undefined && Number.isFinite(Number(patch.salience_base))) {
      const nextSal = Number(patch.salience_base);
      target.salience_base = (target.grounding_status === 'PROBATION' && nextSal > PROBATION_SALIENCE_CAP)
        ? PROBATION_SALIENCE_CAP
        : nextSal;
    }
    if (patch.logic_contract !== undefined) {
      target.logic_contract = normalizeLogicContract(patch.logic_contract);
      touchedFields.push('logic_contract');
    }
    if (nextState) {
      target.state = nextState;
      touchedFields.push('state');
      if (nextState === 'ACTIVE_ZONE') {
        state.active_room_id = target.id;
        enforceSingleActiveZone(state);
      }
    }
    target.token_est = estimateTokens(target.body);
    appendRoomAudit(target, {
      modified_by: (patch && patch.modified_by) || 'system',
      action: 'update_room_notes',
      field: touchedFields.join(',') || 'notes',
      summary: `Updated ${touchedFields.join(', ') || 'notes'} on "${target.title}"`,
      ts
    });
    target.updated_at = ts;
    target.yaml_spec = renderRoomYamlSpec(target);
    state.updated_at = ts;
    appendTraceEntry(state, {
      kind: 'update_room_notes',
      ok: true,
      code: 'OK',
      summary: `Updated room "${target.title}" (${target.id})`,
      active_room_id: state.active_room_id,
      details: { room_id: target.id, state: target.state }
    });
    return { ok: true, room: cloneJson(target) };
  }

  function mark_room_stale(state, roomId, opts = {}) {
    const rooms = getRoomsMap(state);
    const target = rooms[roomId];
    if (!target) {
      return makeEngineError(ERROR_CODES.ERR_ROOM_NOT_FOUND, `Room "${roomId}" not found.`);
    }
    const supersededById = String((opts && opts.superseded_by_id) || state.active_room_id || '').trim();
    if (!supersededById || !rooms[supersededById]) {
      return makeEngineError(ERROR_CODES.ERR_ROOM_NOT_FOUND, `Superseding room "${supersededById}" not found.`);
    }
    if (supersededById === target.id) {
      return makeEngineError(ERROR_CODES.ERR_INVALID_ACTION, 'A room cannot supersede itself.');
    }
    if (rooms[supersededById].state === 'STALE') {
      return makeEngineError(ERROR_CODES.ERR_INV3_STALE_ROOM, `Superseding room "${supersededById}" is STALE.`);
    }
    const reason = String((opts && opts.reason) || '').trim();
    if (!reason) {
      return makeEngineError(ERROR_CODES.ERR_REASON_REQUIRED, 'Marking a room STALE requires a non-empty reason.');
    }
    const edgeRes = add_web_edge(state, {
      source_id: supersededById,
      target_id: target.id,
      type: 'SUPERSEDES',
      salience_weight: 0.95,
      reason,
      status: 'approved',
      modified_by: String((opts && opts.modified_by) || 'system').trim() || 'system'
    });
    if (!edgeRes || !edgeRes.ok) return edgeRes;
    if (state.active_room_id === target.id) {
      enter_room(state, supersededById);
    }
    return {
      ok: true,
      room_id: target.id,
      superseded_by_id: supersededById,
      edge: edgeRes.edge,
      active_room_id: state.active_room_id
    };
  }

  function resolve_contradiction(state, opts = {}) {
    const rooms = getRoomsMap(state);
    const reason = String((opts && opts.reason) || '').trim();
    if (!reason) {
      return makeEngineError(ERROR_CODES.ERR_REASON_REQUIRED, 'Resolving a contradiction requires a non-empty reason.');
    }
    const edgeId = String((opts && opts.edge_id) || '').trim();
    const roomId = String((opts && opts.room_id) || '').trim();
    const targetRoomId = String((opts && opts.target_room_id) || '').trim();
    const nextState = (opts && (opts.resolution_state === 'BELIEVED' || opts.resolution_state === 'DORMANT'))
      ? opts.resolution_state
      : 'BELIEVED';

    const edges = Array.isArray(state.edges) ? state.edges : [];
    const matchedEdges = edges.filter(e => {
      if (!e || e.type !== 'CONTRADICTS' || e.status === 'declined') return false;
      if (edgeId) return e.id === edgeId;
      if (roomId && targetRoomId) {
        return (e.source_id === roomId && e.target_id === targetRoomId) ||
          (e.source_id === targetRoomId && e.target_id === roomId);
      }
      if (roomId) return e.source_id === roomId || e.target_id === roomId;
      return false;
    });

    if (!matchedEdges.length) {
      return makeEngineError(ERROR_CODES.ERR_EDGE_NOT_FOUND, 'No matching active CONTRADICTS edge found to retire.');
    }

    const ts = nowIso();
    const retiredEdgeIds = [];
    const affectedRoomIds = new Set();
    for (const edge of matchedEdges) {
      edge.status = 'declined';
      edge.resolution_reason = reason;
      edge.resolved_at = ts;
      edge.updated_at = ts;
      retiredEdgeIds.push(edge.id);
      if (edge.source_id) affectedRoomIds.add(edge.source_id);
      if (edge.target_id) affectedRoomIds.add(edge.target_id);
    }

    const retiredSet = new Set(retiredEdgeIds);
    const resolvedProposalIds = [];
    for (const prop of (state.proposals || [])) {
      if (!prop || prop.status !== 'pending' || prop.kind !== 'CONTRADICTION') continue;
      const pEdgeId = prop.payload && prop.payload.edge_id ? String(prop.payload.edge_id) : '';
      const pTargetId = prop.payload && prop.payload.target_room_id ? String(prop.payload.target_room_id) : '';
      const touches = (pEdgeId && retiredSet.has(pEdgeId)) ||
        affectedRoomIds.has(prop.room_id) ||
        (pTargetId && affectedRoomIds.has(pTargetId));
      if (touches) {
        prop.status = 'approved';
        prop.resolved_at = ts;
        prop.updated_at = ts;
        prop.resolution_note = reason;
        resolvedProposalIds.push(prop.id);
      }
    }

    const updatedRoomIds = [];
    for (const rid of affectedRoomIds) {
      const r = rooms[rid];
      if (!r || r.state !== 'CONTESTED') continue;
      const stillContested = edges.some(
        e => e && e.type === 'CONTRADICTS' && e.status === 'approved' && (e.source_id === rid || e.target_id === rid)
      );
      if (!stillContested) {
        r.state = nextState;
        r.updated_at = ts;
        r.yaml_spec = renderRoomYamlSpec(r);
        updatedRoomIds.push(rid);
      }
    }

    state.updated_at = ts;
    appendTraceEntry(state, {
      kind: 'resolve_contradiction',
      ok: true,
      code: 'OK',
      summary: `Retired ${retiredEdgeIds.length} clash edge(s): ${clampTextTokens(reason, 20)}`,
      active_room_id: state.active_room_id,
      details: {
        retired_edge_ids: retiredEdgeIds,
        resolved_proposal_ids: resolvedProposalIds,
        updated_room_ids: updatedRoomIds
      }
    });

    return {
      ok: true,
      retired_edge_ids: retiredEdgeIds,
      resolved_proposal_ids: resolvedProposalIds,
      updated_room_ids: updatedRoomIds
    };
  }

  // ==================== DETERMINISTIC GATEKEEPER ====================

  const POSITIVE_CUES = /\b(always|must|require|requires|required|enable|enabled|use|using|keep|allow|every|all)\b/i;
  const NEGATIVE_CUES = /\b(never|don't|do not|cannot|can't|disable|disabled|avoid|stop|forbid|no|none|without)\b/i;

  function detectPolarityContradiction(stmtA, stmtB) {
    const aPos = POSITIVE_CUES.test(stmtA);
    const aNeg = NEGATIVE_CUES.test(stmtA);
    const bPos = POSITIVE_CUES.test(stmtB);
    const bNeg = NEGATIVE_CUES.test(stmtB);

    const opposite = (aPos && !aNeg && bNeg) || (aNeg && bPos && !bNeg);
    if (!opposite) return null;

    const toksA = tokenizeMeaningful(stmtA).filter(t => !/^(always|must|require|requires|required|enable|enabled|use|using|keep|allow|every|all|never|cannot|disable|disabled|avoid|stop|forbid|none|without)$/.test(t));
    const toksB = new Set(tokenizeMeaningful(stmtB));
    const shared = toksA.filter(t => toksB.has(t));
    if (shared.length >= 2) {
      return `Opposing directives on [${shared.slice(0, 4).join(', ')}]: "${clampTextTokens(stmtA, 22)}" vs. "${clampTextTokens(stmtB, 22)}"`;
    }
    return null;
  }

  function findOrCreateTopicRoom(state, title, subject) {
    const rooms = getRoomsMap(state);
    const cleanTitle = String(title || '').trim();
    if (!cleanTitle) return null;

    for (const r of Object.values(rooms)) {
      if (r.state === 'STALE') continue;
      if (r.title.toLowerCase() === cleanTitle.toLowerCase()) return r;
    }

    const baseId = `room-${slugify(cleanTitle)}`;
    let rid = baseId;
    let suffix = 2;
    while (rooms[rid]) {
      rid = `${baseId}-${suffix++}`;
    }
    const ts = nowIso();
    const room = normalizeRoom({
      id: rid,
      title: cleanTitle,
      subject: subject || `Topic notes and decisions for ${cleanTitle}.`,
      body: '',
      parent_room_id: state.active_room_id || 'room-general',
      derived_from_id: state.active_room_id || 'room-general',
      reason: 'Topic emerged in conversation.',
      child_room_ids: [],
      state: 'ACTIVE_ZONE',
      kind: 'topic',
      message_seqs: [],
      premises: [],
      salience_base: 0.75,
      updated_at: ts
    }, rid);
    rooms[rid] = room;
    const parent = rooms[room.parent_room_id];
    if (parent && !parent.child_room_ids.includes(rid)) {
      parent.child_room_ids.push(rid);
    }
    return room;
  }

  function runBackgroundGatekeeper(state, userMsg, assistantMsg, llmMeta = {}) {
    const rooms = getRoomsMap(state);
    const ts = nowIso();
    const prevRoom = rooms[state.active_room_id] || rooms['room-general'];
    let activeRoom = prevRoom;
    let roomSwitched = false;
    const movedSeqs = [];

    // Optional topic room creation / switch suggested by Thinker
    if (llmMeta && llmMeta.suggested_room_title && String(llmMeta.suggested_room_title).trim()) {
      const sugTitle = String(llmMeta.suggested_room_title).trim();
      if (sugTitle.toLowerCase() !== activeRoom.title.toLowerCase()) {
        const topicRoom = findOrCreateTopicRoom(state, sugTitle, llmMeta.room_subject || '');
        if (topicRoom && topicRoom.id !== prevRoom.id) {
          roomSwitched = true;
          const seqsToMove = [userMsg && userMsg.seq, assistantMsg && assistantMsg.seq].filter(Number.isFinite);
          if (seqsToMove.length) {
            const moveSet = new Set(seqsToMove);
            prevRoom.message_seqs = (prevRoom.message_seqs || []).filter(s => !moveSet.has(s));
            prevRoom.body = String(prevRoom.body || '')
              .split(/\r?\n/)
              .filter(line => !seqsToMove.some(seq => line.startsWith(`[#${seq} `)))
              .join('\n');
            prevRoom.token_est = estimateTokens(prevRoom.body);
            prevRoom.updated_at = ts;
          }
          // Move user & assistant message references to the new room cleanly
          if (userMsg) {
            userMsg.room_id = topicRoom.id;
            if (!topicRoom.message_seqs.includes(userMsg.seq)) topicRoom.message_seqs.push(userMsg.seq);
            const uLine = `[#${userMsg.seq} User] ${userMsg.text}`;
            topicRoom.body = topicRoom.body ? `${topicRoom.body}\n${uLine}` : uLine;
            movedSeqs.push(userMsg.seq);
          }
          if (assistantMsg) {
            assistantMsg.room_id = topicRoom.id;
            if (!topicRoom.message_seqs.includes(assistantMsg.seq)) topicRoom.message_seqs.push(assistantMsg.seq);
            const aLine = `[#${assistantMsg.seq} Penny] ${assistantMsg.text}`;
            topicRoom.body = topicRoom.body ? `${topicRoom.body}\n${aLine}` : aLine;
            movedSeqs.push(assistantMsg.seq);
          }
          topicRoom.token_est = estimateTokens(topicRoom.body);
          if (!topicRoom.origin_pointer || !topicRoom.origin_pointer.chat_seq) {
            topicRoom.origin_pointer = normalizeOriginPointer({
              relation: 'created_by',
              source_room_id: prevRoom.id,
              chat_seq: userMsg ? userMsg.seq : (assistantMsg ? assistantMsg.seq : null),
              message_id: userMsg ? userMsg.id : (assistantMsg ? assistantMsg.id : null),
              tool_name: 'runBackgroundGatekeeper',
              captured_at: ts
            }, prevRoom.id, ts);
          }
          if (!topicRoom.origin_user_verbatim && userMsg && userMsg.text) {
            topicRoom.origin_user_verbatim = String(userMsg.text);
          }
          if (!topicRoom.origin_ai_response && assistantMsg && assistantMsg.text) {
            topicRoom.origin_ai_response = String(assistantMsg.text);
          }
          const gateEval = evaluateWritePathGrounding(topicRoom);
          if (topicRoom.state !== 'VERIFIED_COLLAPSED') {
            topicRoom.grounding_status = gateEval.grounded ? 'GROUNDED' : 'PROBATION';
            topicRoom.salience_base = gateEval.grounded
              ? Math.max(Number(topicRoom.salience_base) || 0, GROUNDED_SALIENCE_DEFAULT)
              : Math.min(PROBATION_SALIENCE_CAP, Number(topicRoom.salience_base) || PROBATION_SALIENCE_CAP);
          }
          const minMoved = movedSeqs.length ? Math.min(...movedSeqs) : null;
          enter_room(state, topicRoom.id, {
            force_clear: true,
            floor_seq: minMoved !== null ? Math.max(0, minMoved - 1) : undefined
          });
          activeRoom = topicRoom;
        }
      }
    }

    if (llmMeta && llmMeta.room_subject && String(llmMeta.room_subject).trim()) {
      activeRoom.subject = clampTextTokens(llmMeta.room_subject, 50);
    } else if (activeRoom.id === 'room-general' && userMsg && userMsg.text) {
      activeRoom.subject = clampTextTokens(activeRoom.subject === 'Default active conversation room.' ? userMsg.text : activeRoom.subject, 50);
    }

    if (llmMeta && Array.isArray(llmMeta.rules_to_add) && llmMeta.rules_to_add.length) {
      for (const ruleItem of llmMeta.rules_to_add) {
        if (!ruleItem || typeof ruleItem !== 'object') continue;
        const directive = String(ruleItem.directive || '').trim();
        const ruleReason = String(ruleItem.reason || 'Agreed in active Penny conversation.').trim();
        if (!directive) continue;
        const exists = (activeRoom.rules || []).some(
          r => r && r.status !== 'superseded' && String(r.directive || '').trim().toLowerCase() === directive.toLowerCase()
        );
        if (!exists) {
          add_reason_backed_rule(state, activeRoom.id, {
            directive,
            reason: ruleReason,
            derived_from_id: activeRoom.derived_from_id || activeRoom.parent_room_id || activeRoom.id
          });
        }
      }
    }

    if (llmMeta && llmMeta.logic_contract && typeof llmMeta.logic_contract === 'object') {
      const nc = normalizeLogicContract(llmMeta.logic_contract);
      if (nc.if_inputs.length || nc.do_action || nc.then_outputs.length) {
        activeRoom.logic_contract = nc;
        activeRoom.updated_at = ts;
        activeRoom.yaml_spec = renderRoomYamlSpec(activeRoom);
      }
    }

    // Extract premise (never mutates raw message)
    const candidatePremise = String((llmMeta && llmMeta.key_premise) || '').trim() ||
      (userMsg && (POSITIVE_CUES.test(userMsg.text) || NEGATIVE_CUES.test(userMsg.text)) ? userMsg.text.trim() : '');

    let contradictionsChecked = 0;
    let contradictionsFound = 0;
    let premiseExtracted = null;

    if (candidatePremise) {
      const clippedPremise = clampTextTokens(candidatePremise, 80);
      premiseExtracted = clippedPremise;
      // Compare against existing premises in active & non-stale rooms
      for (const otherRoom of Object.values(rooms)) {
        if (!otherRoom || otherRoom.state === 'STALE' || otherRoom.kind === 'method') continue;
        for (const prevPremise of otherRoom.premises || []) {
          contradictionsChecked++;
          const conflictReason = detectPolarityContradiction(clippedPremise, prevPremise);
          if (conflictReason) {
            const alreadyPending = (state.proposals || []).some(
              p => p.status === 'pending' && p.kind === 'CONTRADICTION' && p.payload &&
                ((p.payload.room_a === activeRoom.id && p.payload.room_b === otherRoom.id) ||
                  (p.payload.room_a === otherRoom.id && p.payload.room_b === activeRoom.id))
            );
            if (!alreadyPending) {
              const edgeId = makeId('edge');
              state.edges.push({
                id: edgeId,
                source_id: activeRoom.id,
                target_id: otherRoom.id,
                type: 'CONTRADICTS',
                salience_weight: 0.95,
                reason: conflictReason,
                status: 'proposed',
                updated_at: ts
              });
              state.proposals.push({
                id: makeId('prop'),
                kind: 'CONTRADICTION',
                title: `Possible conflict in "${otherRoom.title}"`,
                detail: conflictReason,
                room_id: activeRoom.id,
                payload: {
                  edge_id: edgeId,
                  room_a: activeRoom.id,
                  room_b: otherRoom.id,
                  premise_new: clippedPremise,
                  premise_old: prevPremise
                },
                status: 'pending',
                created_at: ts
              });
              contradictionsFound++;
            }
            break;
          }
        }
      }

      if (!activeRoom.premises.includes(clippedPremise)) {
        activeRoom.premises.push(clippedPremise);
      }
    }

    // Also honor explicit contradiction signaled by LLM Thinker
    if (llmMeta && llmMeta.contradiction && llmMeta.contradiction.reason) {
      const targetId = rooms[llmMeta.contradiction.target_room_id]
        ? llmMeta.contradiction.target_room_id
        : activeRoom.id;
      const alreadyPending = (state.proposals || []).some(
        p => p.status === 'pending' && p.kind === 'CONTRADICTION' && p.room_id === activeRoom.id
      );
      if (!alreadyPending) {
        const edgeId = makeId('edge');
        state.edges.push({
          id: edgeId,
          source_id: activeRoom.id,
          target_id: targetId,
          type: 'CONTRADICTS',
          salience_weight: 0.95,
          reason: String(llmMeta.contradiction.reason),
          status: 'proposed',
          updated_at: ts
        });
        state.proposals.push({
          id: makeId('prop'),
          kind: 'CONTRADICTION',
          title: `Contradiction flagged in "${activeRoom.title}"`,
          detail: String(llmMeta.contradiction.reason),
          room_id: activeRoom.id,
          payload: { edge_id: edgeId, room_a: activeRoom.id, room_b: targetId },
          status: 'pending',
          created_at: ts
        });
        contradictionsFound++;
      }
    }

    // INV_4: Check bounded room growth threshold
    activeRoom.token_est = estimateTokens(activeRoom.body);
    let splitTriggered = false;
    let splitReason = 'below_threshold';
    if (activeRoom.token_est > ROOM_SPLIT_TOKEN_THRESHOLD && activeRoom.message_seqs.length >= 4) {
      const hasSplitProp = (state.proposals || []).some(
        p => p.status === 'pending' && p.kind === 'SPLIT_ROOM' && p.room_id === activeRoom.id
      );
      if (!hasSplitProp) {
        state.proposals.push({
          id: makeId('prop'),
          kind: 'SPLIT_ROOM',
          title: `Split "${activeRoom.title}" (~${activeRoom.token_est} tokens)`,
          detail: `Room exceeded ${ROOM_SPLIT_TOKEN_THRESHOLD} tokens (INV_4). Approve to partition into smaller fractal sub-rooms.`,
          room_id: activeRoom.id,
          payload: { room_id: activeRoom.id },
          status: 'pending',
          created_at: ts
        });
        splitTriggered = true;
        splitReason = 'proposal_created';
      } else {
        splitReason = 'proposal_already_pending';
      }
    } else if (activeRoom.token_est > ROOM_SPLIT_TOKEN_THRESHOLD) {
      splitReason = 'needs_at_least_4_messages';
    }

    activeRoom.updated_at = ts;
    state.updated_at = ts;
    return {
      prev_room_id: prevRoom ? prevRoom.id : null,
      active_room_id: activeRoom.id,
      room_switched: roomSwitched,
      moved_seqs: movedSeqs,
      premise_extracted: premiseExtracted,
      contradictions_checked: contradictionsChecked,
      contradictions_found: contradictionsFound,
      split_eval: {
        token_est: activeRoom.token_est,
        threshold: ROOM_SPLIT_TOKEN_THRESHOLD,
        msg_count: activeRoom.message_seqs.length,
        triggered: splitTriggered,
        reason: splitReason
      },
      pending_proposals: (state.proposals || []).filter(p => p.status === 'pending')
    };
  }

  function resolveProposal(state, proposalId, decision) {
    const rooms = getRoomsMap(state);
    const prop = (state.proposals || []).find(p => p.id === proposalId);
    if (!prop) return makeEngineError(ERROR_CODES.ERR_PROPOSAL_NOT_FOUND, `Proposal "${proposalId}" not found.`);
    const ts = nowIso();

    if (decision !== 'approved') {
      prop.status = 'declined';
      prop.resolved_at = ts;
      prop.updated_at = ts;
      if (prop.payload && prop.payload.edge_id) {
        const edge = (state.edges || []).find(e => e.id === prop.payload.edge_id);
        if (edge) {
          edge.status = 'declined';
          edge.updated_at = ts;
        }
      }
      state.updated_at = ts;
      return { ok: true, proposal: prop, action_result: { declined: true } };
    }

    prop.status = 'approved';
    prop.resolved_at = ts;
    prop.updated_at = ts;
    let actionResult = {};
    const kind = prop.kind;

    if (kind === 'SPLIT_ROOM') {
      actionResult = split_room(state, (prop.payload && prop.payload.room_id) || prop.room_id);
    } else if (kind === 'CONTRADICTION') {
      const p = prop.payload || {};
      if (p.edge_id) {
        const edge = (state.edges || []).find(e => e.id === p.edge_id);
        if (edge) {
          edge.status = 'approved';
          edge.updated_at = ts;
        }
      }
      if (p.room_a && rooms[p.room_a]) rooms[p.room_a].state = 'CONTESTED';
      if (p.room_b && rooms[p.room_b]) rooms[p.room_b].state = 'CONTESTED';
      // Bridge to reusable Scientific Method Room
      const bridgeSource = p.room_a || prop.room_id;
      if (bridgeSource && rooms['room-method-scientific']) {
        const hasBridge = (state.edges || []).some(
          e => e.source_id === bridgeSource && e.target_id === 'room-method-scientific' && e.type === 'BRIDGES_TO'
        );
        if (!hasBridge) {
          state.edges.push({
            id: makeId('edge'),
            source_id: bridgeSource,
            target_id: 'room-method-scientific',
            type: 'BRIDGES_TO',
            salience_weight: 0.9,
            reason: 'Confirmed contradiction linked to Scientific Method Room',
            status: 'approved',
            updated_at: ts
          });
        }
      }
      actionResult = { contested: [p.room_a, p.room_b].filter(Boolean), method_room_linked: 'room-method-scientific' };
    } else if (kind === 'SUPERSEDE') {
      const p = prop.payload || {};
      if (p.source_id && p.target_id) {
        state.edges.push({
          id: makeId('edge'),
          source_id: p.source_id,
          target_id: p.target_id,
          type: 'SUPERSEDES',
          salience_weight: 0.95,
          reason: prop.detail || 'Approved supersede',
          status: 'approved',
          updated_at: ts
        });
        enforceStaleSuppression(state);
      }
      actionResult = { superseded: p.target_id || null };
    } else if (kind === 'LINK_EDGE') {
      const p = prop.payload || {};
      if (p.edge_id) {
        const edge = (state.edges || []).find(e => e.id === p.edge_id);
        if (edge) {
          edge.status = 'approved';
          edge.updated_at = ts;
        }
      }
      actionResult = { linked: true };
    } else if (kind === 'COLLAPSE') {
      actionResult = verify_and_collapse(state, prop.room_id, prop.payload || {});
    } else if (kind === 'CREATE_ROOM' || kind === 'create_room') {
      actionResult = create_fractal_room(state, prop.payload || {});
    } else if (kind === 'ADD_RULE' || kind === 'add_rule') {
      const p = prop.payload || {};
      actionResult = add_reason_backed_rule(state, p.room_id || prop.room_id, p);
    } else if (kind === 'LINK_ROOMS' || kind === 'link_rooms') {
      const p = prop.payload || {};
      if (p.source_id && p.target_id) {
        const edge = {
          id: makeId('edge'),
          source_id: String(p.source_id),
          target_id: String(p.target_id),
          type: VALID_EDGE_TYPES.has(p.type) ? p.type : 'SUPPORTS',
          salience_weight: Number.isFinite(Number(p.salience_weight)) ? Number(p.salience_weight) : 0.75,
          reason: String(p.reason || prop.detail || 'Approved room link'),
          status: 'approved',
          updated_at: ts
        };
        state.edges.push(edge);
        actionResult = { edge };
      }
    }

    state.updated_at = ts;
    return { ok: true, proposal: prop, action_result: actionResult };
  }

  // ==================== LWW MERGE ====================

  function mergeByIdLWW(arrA, arrB, tsField) {
    const map = new Map();
    for (const item of [...(arrA || []), ...(arrB || [])]) {
      if (!item || !item.id) continue;
      const prev = map.get(item.id);
      if (!prev) {
        map.set(item.id, cloneJson(item));
      } else {
        const tPrev = Date.parse(prev[tsField] || 0) || 0;
        const tCur = Date.parse(item[tsField] || 0) || 0;
        if (tCur >= tPrev) map.set(item.id, cloneJson(item));
      }
    }
    return Array.from(map.values());
  }

  function mergeConsoleStateLWW(localRaw, remoteRaw) {
    const local = ensureConsoleState(localRaw);
    const remote = ensureConsoleState(remoteRaw);

    const localIdToOldSeq = new Map();
    const remoteIdToOldSeq = new Map();
    for (const m of (local.messages || [])) {
      if (m && m.id && Number.isFinite(Number(m.seq))) localIdToOldSeq.set(m.id, Number(m.seq));
    }
    for (const m of (remote.messages || [])) {
      if (m && m.id && Number.isFinite(Number(m.seq))) remoteIdToOldSeq.set(m.id, Number(m.seq));
    }

    const msgs = mergeByIdLWW(local.messages, remote.messages, 'ts');
    msgs.sort((a, b) => {
      const ta = Date.parse(a.ts || 0) || 0;
      const tb = Date.parse(b.ts || 0) || 0;
      if (ta !== tb) return ta - tb;
      return (Number(a.seq) || 0) - (Number(b.seq) || 0);
    });
    const localOldToNew = new Map();
    const remoteOldToNew = new Map();
    msgs.forEach((m, i) => {
      const newSeq = i + 1;
      m.seq = newSeq;
      if (localIdToOldSeq.has(m.id)) localOldToNew.set(localIdToOldSeq.get(m.id), newSeq);
      if (remoteIdToOldSeq.has(m.id)) remoteOldToNew.set(remoteIdToOldSeq.get(m.id), newSeq);
    });
    const remapSeqList = (list, map) => (Array.isArray(list) ? list : [])
      .map(s => Number(s))
      .filter(Number.isFinite)
      .map(s => (map.has(s) ? map.get(s) : null))
      .filter(s => s !== null);
    const remapFloor = (oldFloor, map) => {
      const f = Number(oldFloor) || 0;
      if (f <= 0) return 0;
      let maxNew = 0;
      for (const [oldS, newS] of map.entries()) {
        if (oldS <= f && newS > maxNew) maxNew = newS;
      }
      return maxNew;
    };

    const roomsMap = {};
    const allRoomIds = new Set([
      ...Object.keys(getRoomsMap(local)),
      ...Object.keys(getRoomsMap(remote))
    ]);
    for (const rid of allRoomIds) {
      const rl = local.rooms[rid];
      const rr = remote.rooms[rid];
      if (!rl) {
        const cloneR = cloneJson(rr);
        cloneR.message_seqs = Array.from(new Set(remapSeqList(rr.message_seqs, remoteOldToNew))).sort((a, b) => a - b);
        roomsMap[rid] = cloneR;
      } else if (!rr) {
        const cloneL = cloneJson(rl);
        cloneL.message_seqs = Array.from(new Set(remapSeqList(rl.message_seqs, localOldToNew))).sort((a, b) => a - b);
        roomsMap[rid] = cloneL;
      } else {
        const tl = Date.parse(rl.updated_at || 0) || 0;
        const tr = Date.parse(rr.updated_at || 0) || 0;
        const winner = tr >= tl ? cloneJson(rr) : cloneJson(rl);
        const loser = tr >= tl ? rl : rr;
        winner.child_room_ids = Array.from(new Set([...(rl.child_room_ids || []), ...(rr.child_room_ids || [])]));
        winner.message_seqs = Array.from(new Set([
          ...remapSeqList(rl.message_seqs, localOldToNew),
          ...remapSeqList(rr.message_seqs, remoteOldToNew)
        ])).sort((a, b) => a - b);
        winner.premises = Array.from(new Set([...(rl.premises || []), ...(rr.premises || [])]));
        winner.rules = mergeByIdLWW(rl.rules, rr.rules, 'updated_at');
        if (!winner.project_id && loser.project_id) winner.project_id = loser.project_id;
        if (!winner.reason && loser.reason) winner.reason = loser.reason;
        if (!winner.derived_from_id && loser.derived_from_id) winner.derived_from_id = loser.derived_from_id;
        if (!winner.body && loser.body) winner.body = loser.body;
        if (!winner.lean_verification && loser.lean_verification) {
          winner.lean_verification = cloneJson(loser.lean_verification);
        }
        if (!winner.ste_spec && loser.ste_spec) winner.ste_spec = loser.ste_spec;
        if (!winner.formal_certificate && loser.formal_certificate) {
          winner.formal_certificate = cloneJson(loser.formal_certificate);
        }
        if ((!winner.room_role || winner.room_role === 'auto') && loser.room_role && loser.room_role !== 'auto') {
          winner.room_role = loser.room_role;
        }
        if ((!winner.forbidden_patterns || !winner.forbidden_patterns.length) && Array.isArray(loser.forbidden_patterns) && loser.forbidden_patterns.length) {
          winner.forbidden_patterns = cloneJson(loser.forbidden_patterns);
        }
        roomsMap[rid] = winner;
      }
    }

    const edges = mergeByIdLWW(local.edges, remote.edges, 'updated_at');
    const propMap = new Map();
    for (const item of [...(local.proposals || []), ...(remote.proposals || [])]) {
      if (!item || !item.id) continue;
      const prev = propMap.get(item.id);
      if (!prev) {
        propMap.set(item.id, cloneJson(item));
      } else {
        const tPrev = Date.parse(prev.updated_at || prev.resolved_at || prev.created_at || 0) || 0;
        const tCur = Date.parse(item.updated_at || item.resolved_at || item.created_at || 0) || 0;
        if (tCur > tPrev) {
          propMap.set(item.id, cloneJson(item));
        } else if (tCur === tPrev) {
          if (prev.status !== 'pending' && item.status === 'pending') {
            // Keep resolved status on timestamp tie so older cloud copies never resurrect pending proposals
          } else {
            propMap.set(item.id, cloneJson(item));
          }
        }
      }
    }
    const proposals = Array.from(propMap.values());
    const pinned = Array.from(new Set([
      ...remapSeqList(local.pinned_seqs, localOldToNew),
      ...remapSeqList(remote.pinned_seqs, remoteOldToNew)
    ])).sort((a, b) => a - b);
    const mergedTraces = mergeByIdLWW(local.trace_log, remote.trace_log, 'ts')
      .sort((a, b) => (Date.parse(a.ts || 0) || 0) - (Date.parse(b.ts || 0) || 0))
      .slice(-MAX_STATE_TRACE_ENTRIES);

    const deletedProjectIds = Array.from(new Set([
      ...(Array.isArray(local.deleted_project_ids) ? local.deleted_project_ids : []),
      ...(Array.isArray(remote.deleted_project_ids) ? remote.deleted_project_ids : [])
    ].map(x => String(x || '').trim()).filter(Boolean)));
    const deletedProjSet = new Set(deletedProjectIds);

    const mergedProjects = {};
    const allProjIds = new Set([
      ...Object.keys((local && local.projects) || {}),
      ...Object.keys((remote && remote.projects) || {})
    ]);
    for (const pid of allProjIds) {
      if (deletedProjSet.has(pid)) continue;
      const pl = local.projects && local.projects[pid];
      const pr = remote.projects && remote.projects[pid];
      if (!pl) {
        const cloneP = cloneJson(pr);
        cloneP.category = classifyProjectCategory(Object.assign({}, cloneP, { id: pid }));
        cloneP.archived = Boolean(cloneP.archived);
        mergedProjects[pid] = cloneP;
      } else if (!pr) {
        const cloneP = cloneJson(pl);
        cloneP.category = classifyProjectCategory(Object.assign({}, cloneP, { id: pid }));
        cloneP.archived = Boolean(cloneP.archived);
        mergedProjects[pid] = cloneP;
      } else {
        const tpl = Date.parse(pl.updated_at || 0) || 0;
        const tpr = Date.parse(pr.updated_at || 0) || 0;
        const winnerProj = cloneJson(tpr >= tpl ? pr : pl);
        const loserProj = tpr >= tpl ? pl : pr;
        if (!winnerProj.output_blueprint && loserProj.output_blueprint) {
          winnerProj.output_blueprint = cloneJson(loserProj.output_blueprint);
        }
        winnerProj.category = classifyProjectCategory(Object.assign({}, winnerProj, { id: pid }));
        winnerProj.archived = Boolean(winnerProj.archived);
        mergedProjects[pid] = winnerProj;
      }
    }

    const deletedRoomSet = new Set();
    if (deletedProjSet.size > 0) {
      for (const [rid, r] of Object.entries(roomsMap)) {
        const lPid = local.rooms && local.rooms[rid] && local.rooms[rid].project_id;
        const rPid = remote.rooms && remote.rooms[rid] && remote.rooms[rid].project_id;
        if ((r && deletedProjSet.has(r.project_id)) || deletedProjSet.has(lPid) || deletedProjSet.has(rPid)) {
          deletedRoomSet.add(rid);
        }
      }
      for (const rid of deletedRoomSet) {
        delete roomsMap[rid];
      }
      for (const r of Object.values(roomsMap)) {
        if (r && Array.isArray(r.child_room_ids) && r.child_room_ids.length) {
          r.child_room_ids = r.child_room_ids.filter(cid => !deletedRoomSet.has(cid));
        }
      }
    }

    const filteredEdges = deletedRoomSet.size > 0
      ? edges.filter(e => e && !deletedRoomSet.has(e.source_id) && !deletedRoomSet.has(e.target_id))
      : edges;
    const filteredProposals = deletedRoomSet.size > 0
      ? proposals.filter(p => p && !deletedRoomSet.has(p.room_id) && !deletedRoomSet.has(p.parent_room_id))
      : proposals;

    const tLocal = Date.parse(local.updated_at || 0) || 0;
    const tRemote = Date.parse(remote.updated_at || 0) || 0;
    const maxTs = Math.max(tLocal, tRemote);
    let activeRoom = (tRemote >= tLocal ? remote.active_room_id : local.active_room_id) || 'room-general';
    if (deletedRoomSet.has(activeRoom) || !roomsMap[activeRoom]) {
      const altRoom = (tRemote >= tLocal ? local.active_room_id : remote.active_room_id) || 'room-general';
      activeRoom = (!deletedRoomSet.has(altRoom) && roomsMap[altRoom]) ? altRoom : 'room-general';
    }
    let activeProject = (tRemote >= tLocal ? remote.active_project_id : local.active_project_id) || 'all';
    if (deletedProjSet.has(activeProject) || (activeProject !== 'all' && !mergedProjects[activeProject])) {
      const altProj = (tRemote >= tLocal ? local.active_project_id : remote.active_project_id) || 'all';
      activeProject = (!deletedProjSet.has(altProj) && (altProj === 'all' || mergedProjects[altProj])) ? altProj : 'all';
    }
    const contextFloor = Math.min(
      msgs.length,
      Math.max(remapFloor(local.context_floor_seq, localOldToNew), remapFloor(remote.context_floor_seq, remoteOldToNew))
    );

    return ensureConsoleState({
      version: '4.0',
      active_project_id: activeProject,
      projects: mergedProjects,
      deleted_project_ids: deletedProjectIds,
      active_room_id: activeRoom,
      messages: msgs,
      rooms: roomsMap,
      edges: filteredEdges,
      proposals: filteredProposals,
      pinned_seqs: pinned,
      context_floor_seq: contextFloor,
      trace_log: mergedTraces,
      updated_at: maxTs > 0 ? new Date(maxTs).toISOString() : nowIso()
    });
  }

  // ==================== INGESTION & PLAIN-ENGLISH X-RAY ====================

  function splitDocumentIntoSections(filename, content) {
    const clean = String(content || '').replace(/\r\n/g, '\n').trim();
    if (!clean) return [];
    const baseTitle = String(filename || 'Note').replace(/\.[^.]+$/, '').trim() || 'Note';
    const lines = clean.split('\n');
    const rawSections = [];
    let curTitle = baseTitle;
    let curLines = [];

    for (const line of lines) {
      const hMatch = line.match(/^#{1,3}\s+(.+)/);
      if (hMatch) {
        if (curLines.join('\n').trim()) {
          rawSections.push({ title: curTitle, body: curLines.join('\n').trim() });
        }
        curTitle = hMatch[1].trim().slice(0, 60);
        curLines = [];
      } else {
        curLines.push(line);
      }
    }
    if (curLines.join('\n').trim()) {
      rawSections.push({ title: curTitle, body: curLines.join('\n').trim() });
    }
    if (!rawSections.length) {
      rawSections.push({ title: baseTitle, body: clean });
    }

    // Chunk oversized sections (~2000 chars) along blank lines / function boundaries
    const finalSections = [];
    const MAX_CHUNK_CHARS = 2200;
    for (const sec of rawSections) {
      if (sec.body.length <= MAX_CHUNK_CHARS) {
        finalSections.push(sec);
        continue;
      }
      const blocks = sec.body.split(/\n{2,}/);
      let buf = '';
      let partIdx = 1;
      for (const blk of blocks) {
        if (blk.length > MAX_CHUNK_CHARS) {
          if (buf.trim()) {
            finalSections.push({ title: `${sec.title} (Part ${partIdx++})`, body: buf.trim() });
            buf = '';
          }
          for (let pos = 0; pos < blk.length; pos += MAX_CHUNK_CHARS) {
            finalSections.push({
              title: `${sec.title} (Part ${partIdx++})`,
              body: blk.slice(pos, pos + MAX_CHUNK_CHARS).trim()
            });
          }
          continue;
        }
        if ((buf.length + blk.length + 2) > MAX_CHUNK_CHARS && buf.trim()) {
          finalSections.push({ title: `${sec.title} (Part ${partIdx++})`, body: buf.trim() });
          buf = blk;
        } else {
          buf = buf ? `${buf}\n\n${blk}` : blk;
        }
      }
      if (buf.trim()) {
        finalSections.push({
          title: partIdx > 1 ? `${sec.title} (Part ${partIdx})` : sec.title,
          body: buf.trim()
        });
      }
    }
    return finalSections;
  }

  function extractPremisesFromText(text, maxPremises = 12) {
    const out = [];
    const seen = new Set();
    const lines = String(text || '').split(/\r?\n/);
    for (const rawLine of lines) {
      const cleaned = rawLine
        .replace(/^\s*(?:[-*•]+|\d+[.)])\s*/, '')
        .trim();
      if (cleaned.length < 10 || cleaned.length > 320) continue;
      if (/^(?:```|\/\/|\/\*|\*\/|#)/.test(cleaned)) continue;
      const isDirective = POSITIVE_CUES.test(cleaned) ||
        NEGATIVE_CUES.test(cleaned) ||
        /^(?:rule|goal|decision|constraint|invariant|note)\s*:/i.test(cleaned);
      if (!isDirective) continue;
      const clipped = clampTextTokens(cleaned, 80);
      const key = clipped.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(clipped);
        if (out.length >= maxPremises) break;
      }
    }
    return out;
  }

  function ingestDocuments(rawState, files, opts = {}) {
    const state = ensureConsoleState(rawState);
    const rooms = getRoomsMap(state);
    const scope = getProjectScope(state, opts.project_id);
    const list = Array.isArray(files) ? files.slice(0, 40) : [];
    const maxFileChars = Number.isFinite(Number(opts.maxFileChars)) ? Number(opts.maxFileChars) : 150000;
    const deviceId = String(opts.device_id || 'pc');
    const ts = nowIso();
    const targetProjectId = scope.is_all
      ? ((state.active_project_id && state.active_project_id !== 'all') ? state.active_project_id : '')
      : scope.project_id;
    const defaultRootId = (!scope.is_all && scope.project && scope.project.root_room_id && rooms[scope.project.root_room_id])
      ? scope.project.root_room_id
      : 'room-general';

    const validFiles = list
      .filter(f => f && f.name && typeof f.content === 'string' && f.content.trim().length > 0)
      .map(f => ({
        name: String(f.name).trim(),
        relativePath: String(f.relativePath || f.name).trim(),
        content: f.content.slice(0, maxFileChars)
      }));

    if (!validFiles.length) {
      return makeEngineError(ERROR_CODES.ERR_INGEST_EMPTY, 'No readable text or note files were provided.');
    }

    let roomsCreated = 0;
    let roomsUpdated = 0;
    let premisesAdded = 0;
    let contradictionsFound = 0;
    const touchedRoomIds = [];

    const createOrReuseChildRoom = (title, parentId, subjectText, reasonText = '') => {
      const cleanTitle = String(title || 'Topic').trim() || 'Topic';
      const resolvedParentId = parentId || defaultRootId;
      const existing = Object.values(rooms).find(
        r => r && r.state !== 'STALE' && r.title.toLowerCase() === cleanTitle.toLowerCase() && r.parent_room_id === resolvedParentId
      );
      if (existing) {
        if (!String(existing.reason || '').trim()) {
          existing.reason = String(reasonText || subjectText || `Ingested notes for ${cleanTitle}`).trim();
        }
        if (targetProjectId && !existing.project_id) existing.project_id = targetProjectId;
        existing.yaml_spec = renderRoomYamlSpec(existing);
        roomsUpdated++;
        return existing;
      }
      const baseId = `room-${slugify(cleanTitle)}`;
      let rid = baseId;
      let suffix = 2;
      while (rooms[rid]) rid = `${baseId}-${suffix++}`;
      const roomReason = String(reasonText || subjectText || `Ingested from ${cleanTitle}`).trim();
      const r = normalizeRoom({
        id: rid,
        project_id: targetProjectId,
        title: cleanTitle,
        subject: subjectText || cleanTitle,
        body: '',
        parent_room_id: resolvedParentId,
        derived_from_id: resolvedParentId,
        reason: roomReason,
        child_room_ids: [],
        state: 'BELIEVED',
        kind: 'topic',
        message_seqs: [],
        premises: [],
        salience_base: 0.72,
        updated_at: ts
      }, rid);
      rooms[rid] = r;
      roomsCreated++;
      const p = rooms[r.parent_room_id];
      if (p && !p.child_room_ids.includes(rid)) {
        p.child_room_ids.push(rid);
        state.edges.push({
          id: makeId('edge'),
          source_id: p.id,
          target_id: rid,
          type: 'SUPPORTS',
          salience_weight: 0.75,
          reason: `Contains ${cleanTitle}`,
          status: 'approved',
          updated_at: ts
        });
      }
      return r;
    };

    let rootParentId = defaultRootId;
    let projectRootRoom = null;
    const explicitProjTitle = String(opts.projectTitle || '').trim();
    const inferredFolder = validFiles[0].relativePath.includes('/')
      ? validFiles[0].relativePath.split('/')[0].trim()
      : '';
    if (explicitProjTitle || validFiles.length > 1) {
      const projName = explicitProjTitle || inferredFolder || `Uploaded Notes (${validFiles.length} files)`;
      const projSubject = `Uploaded project notes across ${validFiles.length} file(s).`;
      projectRootRoom = createOrReuseChildRoom(projName, defaultRootId, projSubject, `Ingest project container for ${projName}.`);
      rootParentId = projectRootRoom.id;
      touchedRoomIds.push(projectRootRoom.id);
    }

    let firstFocusRoomId = projectRootRoom ? projectRootRoom.id : null;

    for (const file of validFiles) {
      const sections = splitDocumentIntoSections(file.name, file.content);
      const fileLabel = file.relativePath || file.name;
      const fileBaseTitle = file.name.replace(/\.[^.]+$/, '').trim() || file.name;
      const fileRoom = createOrReuseChildRoom(fileBaseTitle, rootParentId, `Notes from ${fileLabel}.`, `Ingested source file ${fileLabel}.`);
      touchedRoomIds.push(fileRoom.id);
      if (!firstFocusRoomId) firstFocusRoomId = fileRoom.id;

      const checkPremiseConflicts = (targetRoom, newPremises) => {
        for (const prem of newPremises) {
          for (const otherRoom of Object.values(rooms)) {
            if (!otherRoom || otherRoom.state === 'STALE' || otherRoom.kind === 'method' || otherRoom.id === targetRoom.id) continue;
            for (const prevPrem of otherRoom.premises || []) {
              const conflictReason = detectPolarityContradiction(prem, prevPrem);
              if (conflictReason) {
                const alreadyPending = (state.proposals || []).some(
                  p => p.status === 'pending' && p.kind === 'CONTRADICTION' && p.payload &&
                    ((p.payload.room_a === targetRoom.id && p.payload.room_b === otherRoom.id) ||
                      (p.payload.room_a === otherRoom.id && p.payload.room_b === targetRoom.id))
                );
                if (!alreadyPending) {
                  const edgeId = makeId('edge');
                  state.edges.push({
                    id: edgeId,
                    source_id: targetRoom.id,
                    target_id: otherRoom.id,
                    type: 'CONTRADICTS',
                    salience_weight: 0.95,
                    reason: conflictReason,
                    status: 'proposed',
                    updated_at: ts
                  });
                  state.proposals.push({
                    id: makeId('prop'),
                    kind: 'CONTRADICTION',
                    title: `"${targetRoom.title}" clashes with "${otherRoom.title}"`,
                    detail: conflictReason,
                    room_id: targetRoom.id,
                    payload: {
                      edge_id: edgeId,
                      room_a: targetRoom.id,
                      room_b: otherRoom.id,
                      premise_new: prem,
                      premise_old: prevPrem
                    },
                    status: 'pending',
                    created_at: ts
                  });
                  contradictionsFound++;
                }
                break;
              }
            }
          }
          if (!targetRoom.premises.includes(prem)) {
            targetRoom.premises.push(prem);
            premisesAdded++;
          }
        }
      };

      if (sections.length <= 1) {
        const sec = sections[0] || { title: fileBaseTitle, body: file.content };
        const msgText = `[Uploaded: ${fileLabel}]\n${sec.body.slice(0, 4000)}`;
        appendMessage(state, {
          role: 'user',
          text: msgText,
          device_id: deviceId,
          room_id: fileRoom.id
        });
        fileRoom.subject = clampTextTokens(sec.body, 50);
        fileRoom.token_est = estimateTokens(fileRoom.body);
        checkPremiseConflicts(fileRoom, extractPremisesFromText(sec.body));
      } else {
        fileRoom.subject = clampTextTokens(`${fileLabel}: ${sections.map(s => s.title).join(', ')}`, 50);
        fileRoom.body = `Sections in ${fileLabel}: ${sections.map(s => s.title).join(' | ')}`;
        fileRoom.token_est = estimateTokens(fileRoom.body);

        for (const sec of sections) {
          const secSubj = clampTextTokens(sec.body, 50);
          const secRoom = createOrReuseChildRoom(sec.title, fileRoom.id, secSubj, `Section "${sec.title}" ingested from ${fileLabel}.`);
          touchedRoomIds.push(secRoom.id);
          const msgText = `[Uploaded: ${fileLabel} — ${sec.title}]\n${sec.body.slice(0, 4000)}`;
          appendMessage(state, {
            role: 'user',
            text: msgText,
            device_id: deviceId,
            room_id: secRoom.id
          });
          secRoom.subject = clampTextTokens(sec.body, 50);
          secRoom.token_est = estimateTokens(secRoom.body);
          checkPremiseConflicts(secRoom, extractPremisesFromText(sec.body));
        }
      }
    }

    // Link meaningfully overlapping topics via BRIDGES_TO
    for (const rid of Array.from(new Set(touchedRoomIds))) {
      const rA = rooms[rid];
      if (!rA || rA.state === 'STALE') continue;
      const hits = [];
      for (const rB of Object.values(rooms)) {
        if (!rB || rB.id === rA.id || rB.state === 'STALE' || rB.kind === 'method') continue;
        if (rB.parent_room_id === rA.id || rA.parent_room_id === rB.id) continue;
        const score = computeTokenOverlapScore(`${rA.title} ${rA.subject}`, `${rB.title} ${rB.subject}`);
        if (score >= 0.35) hits.push({ room: rB, score });
      }
      hits.sort((a, b) => b.score - a.score);
      for (const hit of hits.slice(0, 2)) {
        const exists = (state.edges || []).some(
          e => (e.source_id === rA.id && e.target_id === hit.room.id) || (e.source_id === hit.room.id && e.target_id === rA.id)
        );
        if (!exists) {
          state.edges.push({
            id: makeId('edge'),
            source_id: rA.id,
            target_id: hit.room.id,
            type: 'BRIDGES_TO',
            salience_weight: Number(Math.min(0.85, 0.45 + hit.score * 0.4).toFixed(2)),
            reason: 'Shared concepts across uploaded notes',
            status: 'approved',
            updated_at: ts
          });
        }
      }
    }

    if (firstFocusRoomId && rooms[firstFocusRoomId]) {
      enter_room(state, firstFocusRoomId);
    }

    const summaryLines = [
      `Read ${validFiles.length} file${validFiles.length === 1 ? '' : 's'} into your memory.`,
      `• Topics added: ${roomsCreated}${roomsUpdated ? ` (${roomsUpdated} updated)` : ''}`,
      `• Rules & key points saved: ${premisesAdded}`,
      contradictionsFound
        ? `• Found ${contradictionsFound} possible clash${contradictionsFound === 1 ? '' : 'es'} — tap Approve or Ignore below, or type /questions.`
        : `• No clashes found.`,
      `Type /tree to see everything, /room to look inside this topic, or /questions to review open items.`
    ];
    const summaryText = summaryLines.join('\n');
    appendMessage(state, {
      role: 'assistant',
      text: summaryText,
      device_id: deviceId,
      room_id: state.active_room_id
    });

    state.updated_at = ts;
    if (rawState && typeof rawState === 'object') {
      Object.assign(rawState, state);
    }
    return {
      ok: true,
      files_ingested: validFiles.length,
      rooms_created: roomsCreated,
      rooms_updated: roomsUpdated,
      premises_added: premisesAdded,
      contradictions_found: contradictionsFound,
      summary: summaryText,
      active_room_id: state.active_room_id,
      state
    };
  }

  function getGrowthStats(rawState, opts = {}) {
    const state = ensureConsoleState(rawState);
    const scope = getProjectScope(state, opts.project_id);
    const rooms = Object.values(getRoomsMap(state));
    const visibleRooms = rooms.filter(r =>
      r && r.state !== 'STALE' &&
      (r.kind !== 'method' || r.message_seqs.length > 0) &&
      (scope.is_all || scope.room_ids.has(r.id))
    );
    const scopedMsgs = scope.is_all
      ? state.messages
      : state.messages.filter(m => m && scope.room_ids.has(m.room_id));
    const pendingProps = (state.proposals || []).filter(p => p.status === 'pending' && (scope.is_all || scope.room_ids.has(p.room_id)));
    const contestedRooms = visibleRooms.filter(r => r.state === 'CONTESTED');
    return {
      project_id: scope.project_id,
      topicCount: visibleRooms.length,
      noteCount: scopedMsgs.length,
      openQuestionCount: Math.max(pendingProps.length, contestedRooms.length)
    };
  }

  function formatTreeView(rawState, opts = {}) {
    const state = ensureConsoleState(rawState);
    const rooms = getRoomsMap(state);
    const scope = getProjectScope(state, opts.project_id);
    const stats = getGrowthStats(state, { project_id: scope.project_id });
    const pendingByRoom = {};
    for (const p of state.proposals || []) {
      if (p.status !== 'pending') continue;
      if (!scope.is_all && !scope.room_ids.has(p.room_id)) continue;
      if (!pendingByRoom[p.room_id]) pendingByRoom[p.room_id] = [];
      pendingByRoom[p.room_id].push(p);
    }

    const headerPrefix = scope.is_all ? 'Your Memory' : `Project: ${scope.project.title}`;
    const lines = [
      `${headerPrefix} (${stats.topicCount} topic${stats.topicCount === 1 ? '' : 's'}, ${stats.noteCount} note${stats.noteCount === 1 ? '' : 's'}, ${stats.openQuestionCount} open question${stats.openQuestionCount === 1 ? '' : 's'})`
    ];

    const visited = new Set();
    const renderNode = (room, prefix, isLast) => {
      if (!room || visited.has(room.id) || room.state === 'STALE') return;
      if (!scope.is_all && !scope.room_ids.has(room.id)) return;
      if (room.kind === 'method' && !room.message_seqs.length) return;
      visited.add(room.id);

      const branch = prefix + (isLast ? '└── ' : '├── ');
      const activeTag = room.id === state.active_room_id ? '[Active] ' : '';
      const statusTag = room.state === 'CONTESTED' ? ' [Has Clash]' : (room.state === 'VERIFIED_COLLAPSED' ? ' [Settled]' : '');
      const noteLabel = `${room.message_seqs.length} note${room.message_seqs.length === 1 ? '' : 's'}`;
      const ruleLabel = room.premises.length ? `, ${room.premises.length} rule${room.premises.length === 1 ? '' : 's'}` : '';
      lines.push(`${branch}${activeTag}${room.title} (${noteLabel}${ruleLabel})${statusTag}`);

      const childPrefix = prefix + (isLast ? '    ' : '│   ');
      const qs = pendingByRoom[room.id] || [];
      const children = (room.child_room_ids || [])
        .map(cid => rooms[cid])
        .filter(c => c && !visited.has(c.id) && c.state !== 'STALE' && (scope.is_all || scope.room_ids.has(c.id)));

      qs.forEach((q, idx) => {
        const qLast = idx === qs.length - 1 && children.length === 0;
        lines.push(`${childPrefix}${qLast ? '└── ' : '├── '}? ${q.title}`);
      });

      children.forEach((c, idx) => {
        renderNode(c, childPrefix, idx === children.length - 1);
      });
    };

    const roots = Object.values(rooms).filter(r =>
      r && r.state !== 'STALE' &&
      (scope.is_all || scope.room_ids.has(r.id)) &&
      (r.kind !== 'method' || r.message_seqs.length > 0) &&
      (!r.parent_room_id || !rooms[r.parent_room_id] || (!scope.is_all && !scope.room_ids.has(r.parent_room_id)))
    );
    roots.forEach((r, idx) => renderNode(r, '', idx === roots.length - 1));

    // Catch any orphan rooms not yet visited
    for (const r of Object.values(rooms)) {
      if (r && !visited.has(r.id) && r.state !== 'STALE' && (scope.is_all || scope.room_ids.has(r.id)) && (r.kind !== 'method' || r.message_seqs.length > 0)) {
        renderNode(r, '', true);
      }
    }
    return lines.join('\n');
  }

  function formatRoomView(rawState, targetRoomId = null) {
    const state = ensureConsoleState(rawState);
    const rooms = getRoomsMap(state);
    const room = rooms[targetRoomId || state.active_room_id] || rooms['room-general'];
    if (!room) return 'No active topic found.';

    const lines = [
      `Current Topic: ${room.title}`,
      `About: ${room.subject || '(No summary yet)'}`
    ];

    if (room.premises.length) {
      lines.push('', 'Saved rules & key points:');
      room.premises.slice(-10).forEach((p, idx) => lines.push(`  ${idx + 1}. ${p}`));
    } else {
      lines.push('', 'Saved rules & key points: (none yet)');
    }

    const edges = (state.edges || []).filter(e => e.status !== 'declined' && (e.source_id === room.id || e.target_id === room.id));
    if (edges.length) {
      lines.push('', 'Connected topics:');
      edges.slice(0, 10).forEach(e => {
        const oid = e.source_id === room.id ? e.target_id : e.source_id;
        const other = rooms[oid];
        const verb = e.type === 'CONTRADICTS' ? 'Clashes with' : (e.type === 'SUPERSEDES' ? 'Replaces' : 'Connects to');
        if (other) lines.push(`  • ${verb}: ${other.title}`);
      });
    }

    const subs = (room.child_room_ids || []).map(cid => rooms[cid]).filter(Boolean);
    if (subs.length) {
      lines.push('', 'Sub-topics inside this topic:');
      subs.forEach(s => lines.push(`  • ${s.title} (${s.message_seqs.length} notes)`));
    }

    const roomProps = (state.proposals || []).filter(p => p.status === 'pending' && p.room_id === room.id);
    if (roomProps.length) {
      lines.push('', 'Open questions here:');
      roomProps.forEach((p, idx) => lines.push(`  ${idx + 1}. ${p.title} — ${p.detail}`));
    }

    return lines.join('\n');
  }

  function formatQuestionsView(rawState, opts = {}) {
    const state = ensureConsoleState(rawState);
    const rooms = getRoomsMap(state);
    const scope = getProjectScope(state, opts.project_id);
    const pending = (state.proposals || []).filter(p => p.status === 'pending' && (scope.is_all || scope.room_ids.has(p.room_id)));
    const contested = Object.values(rooms).filter(r => r && r.state === 'CONTESTED' && (scope.is_all || scope.room_ids.has(r.id)));

    if (!pending.length && !contested.length) {
      return 'No open questions or clashes right now. Everything you have added fits together cleanly.';
    }

    const lines = [`Open Questions & Clashes (${pending.length}):`];
    pending.forEach((p, idx) => {
      const rTitle = (rooms[p.room_id] && rooms[p.room_id].title) || 'General';
      lines.push(`${idx + 1}. [${rTitle}] ${p.title}`);
      if (p.detail) lines.push(`   ${p.detail}`);
    });
    if (contested.length && !pending.length) {
      contested.forEach((r, idx) => {
        lines.push(`${idx + 1}. [${r.title}] Needs review to resolve conflicting notes.`);
      });
    }
    lines.push('', 'Use the Approve / Ignore buttons below (or type /approve or /decline) to resolve.');
    return lines.join('\n');
  }

  function formatFocusView(rawState, viewportSeqs = []) {
    const state = ensureConsoleState(rawState);
    const rooms = getRoomsMap(state);
    const grad = computeVisibilityGradient(state, { viewportMessageSeqs: viewportSeqs });
    const activeRoom = rooms[grad.active_room_id] || rooms['room-general'];
    const totalMsgs = state.messages.length;
    const recentCount = Array.isArray(grad.tail_seqs) ? grad.tail_seqs.length : Math.min(totalMsgs, RECENT_TAIL_COUNT);

    const fullConnected = Object.values(grad.rooms)
      .filter(r => r.tier === 'FULL' && r.id !== grad.active_room_id)
      .map(r => rooms[r.id]?.title)
      .filter(Boolean);
    const dimRooms = Object.values(grad.rooms)
      .filter(r => r.tier === 'DIM')
      .map(r => rooms[r.id]?.title)
      .filter(Boolean);

    const lines = [
      `What Penny Sees Right Now:`,
      `• Active topic: ${activeRoom ? activeRoom.title : 'General'}`,
      `• Recent messages in view: last ${recentCount} of ${totalMsgs} total`
    ];

    if (grad.viewport_boosted_seqs.length) {
      const pulledPreviews = grad.viewport_boosted_seqs
        .slice(0, 4)
        .map(seq => {
          const m = state.messages.find(x => x.seq === seq);
          return m ? `"${clampTextTokens(m.text, 12)}"` : `#${seq}`;
        });
      lines.push(`• Scrolled-up messages pulled back into focus: ${pulledPreviews.join(', ')}`);
    } else {
      lines.push(`• Scrolled-up messages pulled into focus: none (you're at the bottom)`);
    }

    if (fullConnected.length) {
      lines.push(`• Active connected topics: ${fullConnected.join(', ')}`);
    }
    if (dimRooms.length) {
      lines.push(`• Nearby background topics (summaries only): ${dimRooms.join(', ')}`);
    }
    const quietCount = Object.values(grad.rooms).filter(e => {
      if (e.tier !== 'RUNE' && e.tier !== 'FADED') return false;
      const r = rooms[e.id];
      return r && (r.kind !== 'method' || r.message_seqs.length > 0);
    }).length;
    lines.push(`• Quiet background topics waiting until needed: ${quietCount}`);
    return lines.join('\n');
  }

  function formatTraceView(rawState, localEntries = []) {
    const state = ensureConsoleState(rawState);
    const entries = (Array.isArray(localEntries) && localEntries.length)
      ? localEntries
      : (state.trace_log || []);
    if (!entries.length) {
      return 'Flight Recorder is empty. Send a message, switch a topic, or run a Lean 4 check to record activity.';
    }
    const recent = entries.slice(-12).reverse();
    const errorCount = entries.filter(e => e && e.ok === false).length;
    const lines = [
      `Flight Recorder (${entries.length} event${entries.length === 1 ? '' : 's'} logged, ${errorCount} error${errorCount === 1 ? '' : 's'}):`
    ];
    for (const ev of recent) {
      const badge = ev.ok ? 'OK' : (ev.code || 'ERR');
      const timePart = String(ev.ts || '').slice(11, 19) || '--:--:--';
      lines.push(`[${timePart}] [${badge}] (${ev.kind || 'event'}) ${ev.summary || ''}`);
      const d = ev.details || {};
      const metaParts = [];
      if (d.model_used) metaParts.push(`model=${d.model_used}`);
      if (d.http_status) metaParts.push(`http=${d.http_status}`);
      if (Number.isFinite(Number(d.latency_ms))) metaParts.push(`${d.latency_ms}ms`);
      if (d.zone_tokens_est !== undefined) metaParts.push(`zone=${d.zone_tokens_est}tok`);
      if (d.exit_code !== undefined) metaParts.push(`exit=${d.exit_code}`);
      if (metaParts.length) lines.push(`   ${metaParts.join(' | ')}`);
      if (d.gatekeeper && d.gatekeeper.split_eval) {
        const se = d.gatekeeper.split_eval;
        metaParts.length = 0;
        lines.push(`   gate: switched=${Boolean(d.gatekeeper.room_switched)}, split=${se.token_est}/${se.threshold}tok (${se.reason})`);
      }
      if (!ev.ok && d.error_detail) {
        lines.push(`   err: ${clampTextTokens(String(d.error_detail), 35)}`);
      }
    }
    return lines.join('\n');
  }

  function formatLeanStatusView(rawState, leanStatus = null) {
    const state = ensureConsoleState(rawState);
    const rooms = Object.values(getRoomsMap(state));
    const active = rooms.find(r => r && r.id === state.active_room_id);
    const verifiedRooms = rooms.filter(r => r && r.lean_verification && r.lean_verification.status === 'VERIFIED');
    const backendText = leanStatus && leanStatus.available
      ? `Connected (${leanStatus.engine || 'lean4'}${leanStatus.lean_version ? ' · ' + leanStatus.lean_version : ''})`
      : 'Not connected (precheck-only; real Lean 4 runner required to collapse topics)';
    const activeStatus = active && active.lean_verification && active.lean_verification.status === 'VERIFIED'
      ? `VERIFIED (${active.lean_verification.lean_version || 'lean4'} at ${active.lean_verification.verified_at || ''})`
      : 'UNVERIFIED';
    return [
      'Lean 4 Verification Status:',
      `• Compiler Runner: ${backendText}`,
      `• Active Topic (${active ? active.title : 'General'}): ${activeStatus}`,
      `• Verified & Collapsed Topics: ${verifiedRooms.length}`
    ].join('\n');
  }

  function formatReasonAuditView(audit) {
    if (!audit) return 'No provenance audit available.';
    const lines = [
      `Reason & Provenance Audit: ${audit.ok ? 'CLEAN' : 'ISSUES FOUND'} (${audit.checked_rooms} room(s), ${audit.checked_rules} rule(s) checked)`
    ];
    for (const r of (audit.orphaned_rooms || [])) {
      lines.push(`• [ORPHAN ROOM] ${r.title} (${r.room_id}): ${r.issue}`);
    }
    for (const rl of (audit.orphaned_rules || [])) {
      lines.push(`• [ORPHAN RULE] ${rl.room_id}: "${rl.directive}" — ${rl.issue}`);
    }
    for (const sr of (audit.superseded_rules || [])) {
      lines.push(`• [${sr.retired ? 'RETIRED' : 'SUPERSEDED'} RULE] ${sr.room_id}: "${sr.directive}" — ${sr.issue}`);
    }
    if (audit.ok) lines.push('• All Fractal Rooms and rules carry valid non-stale reasons.');
    return lines.join('\n');
  }

  // ==================== URGENCY, FOUNDATION-FIRST PRIORITY & COMPLETENESS ====================

  const FOUNDATION_ARCH_PATTERN = /\b(foundation|architecture|vm\b|hosting|runtime|database|sqlite|storage|deployment|core\s+engine|infra|migration|credential|key\s+rotation|load\s+sourcing|bootstrap|dual[- ]store|brain\s+bridge)\b/i;
  const SECURITY_INVARIANT_PATTERN = /\b(invariant|inv_[1-4]|security|auth\b|sandbox|rce\b|egress|credential|token|secret|rtdb|(?:rtdb|database|security|access)\s+rules|database\.rules|compliance|fmcsa|isolation|corruption|race\s+condition|data\s+loss|atomic)\b/i;

  function assessRoomFoundationAndBlastRadius(state, room, scope = null) {
    const rooms = getRoomsMap(state);
    if (!room || typeof room !== 'object') {
      return { is_foundation: false, security_or_invariant_impact: false, dependents_count: 0, blast_radius: 'LOCAL', clash_with_critical: false };
    }
    const activeScope = scope || getProjectScope(state);
    const inScope = (rid) => activeScope.is_all || activeScope.room_ids.has(rid);

    // Count direct + transitive downstream non-stale dependent rooms (excluding system rooms)
    const dependents = new Set();
    const queue = [room.id];
    const visited = new Set([room.id]);
    const isSystemRoom = (rid) => !rid || rid === 'room-general' || (rooms[rid] && rooms[rid].kind === 'method');
    while (queue.length) {
      const curId = queue.shift();
      const curRoom = rooms[curId];
      if (!curRoom) continue;
      for (const cid of (curRoom.child_room_ids || [])) {
        const cr = rooms[cid];
        if (cr && !isSystemRoom(cid) && cr.state !== 'STALE' && inScope(cid) && !visited.has(cid)) {
          visited.add(cid);
          dependents.add(cid);
          queue.push(cid);
        }
      }
      for (const candidate of Object.values(rooms)) {
        if (!candidate || isSystemRoom(candidate.id) || candidate.state === 'STALE' || !inScope(candidate.id) || visited.has(candidate.id)) continue;
        if (candidate.derived_from_id === curId || candidate.parent_room_id === curId) {
          visited.add(candidate.id);
          dependents.add(candidate.id);
          queue.push(candidate.id);
        }
      }
      for (const edge of (state.edges || [])) {
        if (!edge || edge.status === 'declined') continue;
        if (edge.type === 'DERIVED_FROM' && edge.target_id === curId && edge.source_id !== curId) {
          const depId = edge.source_id;
          const tr = rooms[depId];
          if (tr && !isSystemRoom(tr.id) && tr.state !== 'STALE' && inScope(tr.id) && !visited.has(tr.id)) {
            visited.add(tr.id);
            dependents.add(tr.id);
            queue.push(tr.id);
          }
        }
      }
    }

    const dependents_count = dependents.size;
    const ruleText = Array.isArray(room.rules) ? room.rules.map(r => `${r.directive || ''} ${r.reason || ''}`).join(' ') : '';
    const textBlob = `${room.title || ''} ${room.subject || ''} ${ruleText}`;
    const isProjectRoot = Boolean(activeScope.project && activeScope.project.root_room_id === room.id);
    const explicitTier = String(room.arch_tier || 'auto').toLowerCase();
    const is_foundation = explicitTier === 'foundation'
      || (explicitTier !== 'detail' && (
        (isProjectRoot && dependents_count > 0)
        || dependents_count >= 2
        || FOUNDATION_ARCH_PATTERN.test(textBlob)
      ));
    const security_or_invariant_impact = SECURITY_INVARIANT_PATTERN.test(textBlob);

    let clash_with_critical = false;
    for (const edge of (state.edges || [])) {
      if (!edge || edge.status !== 'approved' || edge.type !== 'CONTRADICTS') continue;
      const otherId = edge.source_id === room.id ? edge.target_id : (edge.target_id === room.id ? edge.source_id : null);
      if (!otherId || !rooms[otherId] || rooms[otherId].state === 'STALE') continue;
      const otherBlob = `${rooms[otherId].title || ''} ${rooms[otherId].subject || ''}`;
      if (FOUNDATION_ARCH_PATTERN.test(otherBlob) || SECURITY_INVARIANT_PATTERN.test(otherBlob)) {
        clash_with_critical = true;
        break;
      }
    }

    let blast_radius = 'LOCAL';
    if (security_or_invariant_impact || dependents_count >= 2 || is_foundation) {
      blast_radius = 'CRITICAL';
    } else if (dependents_count === 1 || clash_with_critical) {
      blast_radius = 'HIGH';
    }

    return {
      is_foundation,
      security_or_invariant_impact,
      dependents_count,
      blast_radius,
      clash_with_critical
    };
  }

  function buildAuditCache(state, opts = {}) {
    const audit = audit_reason_provenance(state, opts);
    const flaggedRooms = new Map();
    for (const r of (audit.orphaned_rooms || [])) {
      if (r && r.room_id && !flaggedRooms.has(r.room_id)) flaggedRooms.set(r.room_id, r.issue);
    }
    for (const rl of (audit.orphaned_rules || [])) {
      if (rl && rl.room_id && !flaggedRooms.has(rl.room_id)) flaggedRooms.set(rl.room_id, rl.issue);
    }
    for (const sr of (audit.superseded_rules || [])) {
      if (sr && sr.room_id && !sr.retired && !flaggedRooms.has(sr.room_id)) flaggedRooms.set(sr.room_id, sr.issue);
    }
    return { audit, flaggedRooms };
  }

  function computeRoomUrgency(state, room, auditCache = null, contextOpts = {}) {
    if (!room || typeof room !== 'object') {
      return {
        room_id: '', title: '', state: 'DORMANT', score: 0, label: 'None',
        blocker_kind: 'NONE', reason: 'Missing room.', is_active: false,
        priority_tier: 'STANDARD', is_foundation: false, blast_radius: 'LOCAL',
        dependents_count: 0, elevated_by_blast_radius: false, deduped_clash: false
      };
    }
    const cache = auditCache || buildAuditCache(state);
    const isActive = state && state.active_room_id === room.id;
    const scope = contextOpts.scope || null;
    const blast = assessRoomFoundationAndBlastRadius(state, room, scope);

    const finalize = (base) => {
      let score = base.score;
      let label = base.label;
      let reason = base.reason;
      let priority_tier = 'STANDARD';
      let elevated_by_blast_radius = false;
      let demoted_below_foundation = false;

      if (score <= 0) {
        return Object.assign({}, base, {
          priority_tier: 'SETTLED',
          is_foundation: blast.is_foundation,
          blast_radius: blast.blast_radius,
          dependents_count: blast.dependents_count,
          elevated_by_blast_radius: false,
          deduped_clash: Boolean(base.deduped_clash)
        });
      }

      if (blast.is_foundation) {
        priority_tier = 'FOUNDATION';
      } else if (base.blocker_kind === 'CONTESTED_CLASH') {
        if (contextOpts.hasFoundationBlocker && blast.blast_radius === 'LOCAL') {
          score = Math.min(score, 6);
          priority_tier = 'LOCAL_CLASH';
          demoted_below_foundation = true;
          reason = `${reason} (Ranked below active foundational blockers.)`;
        } else {
          priority_tier = blast.blast_radius === 'CRITICAL' ? 'CRITICAL_TWEAK' : 'CONTESTED';
        }
      } else if ((blast.security_or_invariant_impact || blast.dependents_count >= 2) && score >= 3) {
        score = Math.max(score, 9);
        priority_tier = 'CRITICAL_TWEAK';
        elevated_by_blast_radius = true;
        reason = `${reason} (Elevated: security/invariant or multi-room blast radius.)`;
      } else if (blast.blast_radius === 'HIGH') {
        priority_tier = 'SUBSYSTEM';
      }

      return Object.assign({}, base, {
        score,
        label,
        reason,
        priority_tier,
        is_foundation: blast.is_foundation,
        blast_radius: blast.blast_radius,
        dependents_count: blast.dependents_count,
        elevated_by_blast_radius,
        demoted_below_foundation,
        deduped_clash: Boolean(base.deduped_clash)
      });
    };

    // Parent-to-leaf completeness & cross-room wiring gate (only activates for architecture rooms or leaf violations)
    if (room.state !== 'STALE') {
      const allRoomsMap = getRoomsMap(state);
      const childLeaves = (room.child_room_ids || [])
        .map(cid => allRoomsMap[cid])
        .filter(c => c && c.state !== 'STALE' && c.kind !== 'method' && (c.room_role === 'leaf' || (c.output_artifact && String(c.output_artifact.code || '').trim())));
      if (room.room_role === 'architecture' && childLeaves.length === 0) {
        return finalize({
          room_id: room.id,
          title: room.title,
          state: room.state,
          score: 6,
          label: 'Needs Leaf Code',
          blocker_kind: 'NEEDS_LEAF_IMPLEMENTATION',
          reason: 'High-level rules exist, but no low-level leaf implementation rooms exist underneath yet.',
          is_active: isActive
        });
      }
      if ((room.room_role === 'architecture' || childLeaves.length > 0) && childLeaves.length > 0) {
        const unverifiedLeaves = childLeaves.filter(c => c.state !== 'VERIFIED_COLLAPSED');
        if (unverifiedLeaves.length > 0) {
          return finalize({
            room_id: room.id,
            title: room.title,
            state: room.state,
            score: 7,
            label: 'Unverified Leaves',
            blocker_kind: 'UNVERIFIED_LEAF_CHILDREN',
            reason: `${unverifiedLeaves.length} of ${childLeaves.length} leaf room(s) underneath are still unverified.`,
            is_active: isActive
          });
        }
      }
      const archAudit = contextOpts.archAudit || null;
      if (archAudit) {
        const fpHit = (archAudit.parent_rule_violations || []).find(v => v.leaf_room_id === room.id);
        if (fpHit) {
          return finalize({
            room_id: room.id,
            title: room.title,
            state: room.state,
            score: 8,
            label: 'Parent Rule Broken',
            blocker_kind: 'WIRING_OR_PARENT_VIOLATION',
            reason: `Uses forbidden pattern "${fpHit.pattern}" (${fpHit.reason})`,
            is_active: isActive
          });
        }
        const wireHit = (archAudit.unbound_wires || []).find(w => w.leaf_room_id === room.id);
        if (wireHit) {
          return finalize({
            room_id: room.id,
            title: room.title,
            state: room.state,
            score: 8,
            label: 'Broken Wire',
            blocker_kind: 'WIRING_OR_PARENT_VIOLATION',
            reason: wireHit.reason,
            is_active: isActive
          });
        }
        const dupHit = (archAudit.duplicate_exports || []).find(d => (d.owners || []).some(o => o.room_id === room.id));
        if (dupHit) {
          return finalize({
            room_id: room.id,
            title: room.title,
            state: room.state,
            score: 8,
            label: 'Duplicate Export',
            blocker_kind: 'WIRING_OR_PARENT_VIOLATION',
            reason: `Duplicate export "${dupHit.symbol}" shared across ${dupHit.owners.length} leaf rooms (merge or mark duplicate STALE).`,
            is_active: isActive
          });
        }
      }
    }

    if (room.state === 'VERIFIED_COLLAPSED' || room.state === 'STALE') {
      return finalize({
        room_id: room.id,
        title: room.title,
        state: room.state,
        score: 0,
        label: room.state === 'VERIFIED_COLLAPSED' ? 'Verified' : 'Outdated',
        blocker_kind: 'NONE',
        reason: room.state === 'VERIFIED_COLLAPSED' ? 'Verified and locked.' : 'Superseded / outdated.',
        is_active: isActive
      });
    }

    const dedupPartnerOf = contextOpts.dedupedClashPartners ? contextOpts.dedupedClashPartners.get(room.id) : null;
    const hasContradictEdge = (state.edges || []).some(
      e => e && e.status === 'approved' && e.type === 'CONTRADICTS' && (e.source_id === room.id || e.target_id === room.id)
    );
    if ((room.state === 'CONTESTED' || hasContradictEdge) && !dedupPartnerOf) {
      return finalize({
        room_id: room.id,
        title: room.title,
        state: room.state,
        score: 10,
        label: 'Active Clash',
        blocker_kind: 'CONTESTED_CLASH',
        reason: 'Two rules clash here and need resolution before locking.',
        is_active: isActive
      });
    }

    const flaggedIssue = cache.flaggedRooms.get(room.id);
    const lvStatus = room.lean_verification && String(room.lean_verification.status || '').toUpperCase();
    const proofFailed = lvStatus === 'FAILED' || lvStatus === 'REJECTED';
    if (flaggedIssue || proofFailed) {
      return finalize({
        room_id: room.id,
        title: room.title,
        state: room.state,
        score: 9,
        label: proofFailed ? 'Proof Failed' : 'Broken Reason',
        blocker_kind: 'PROVENANCE_OR_PROOF_FAIL',
        reason: proofFailed ? 'Last proof check failed and needs fixing.' : String(flaggedIssue),
        is_active: isActive,
        deduped_clash: Boolean(dedupPartnerOf)
      });
    }

    const pendingProp = (state.proposals || []).find(
      p => p && p.status === 'pending' && (p.room_id === room.id || (p.payload && p.payload.target_room_id === room.id))
    );
    if (pendingProp) {
      return finalize({
        room_id: room.id,
        title: room.title,
        state: room.state,
        score: 8,
        label: 'Needs Approval',
        blocker_kind: 'AWAITING_APPROVAL',
        reason: `Waiting on your review: ${pendingProp.title || pendingProp.kind}.`,
        is_active: isActive,
        deduped_clash: Boolean(dedupPartnerOf)
      });
    }

    const hasActiveRules = room.id !== 'room-method-ste-rulebook' && Array.isArray(room.rules) && room.rules.some(r => r && r.status !== 'retired');
    const lc = room.logic_contract && typeof room.logic_contract === 'object' ? room.logic_contract : null;
    const unboundIfs = lc && Array.isArray(lc.unbound_ifs)
      ? lc.unbound_ifs.map(s => String(s || '').trim()).filter(Boolean)
      : [];
    if (unboundIfs.length > 0) {
      return finalize({
        room_id: room.id,
        title: room.title,
        state: room.state,
        score: 8,
        label: 'Unbound Contract IF',
        blocker_kind: 'UNBOUND_CONTRACT_INPUT',
        reason: `Unmet boundary input(s) pushed back: ${unboundIfs.slice(0, 3).join(', ')}.`,
        is_active: isActive,
        deduped_clash: Boolean(dedupPartnerOf)
      });
    }
    const hasContract = Boolean(
      lc && (
        (Array.isArray(lc.if_inputs) && lc.if_inputs.length) ||
        (Array.isArray(lc.then_outputs) && lc.then_outputs.length) ||
        String(lc.do_action || '').trim()
      )
    );
    const hasPremises = Array.isArray(room.premises) && room.premises.length > 0 && room.id !== 'room-method-scientific' && room.id !== 'room-method-ste-rulebook';
    if (hasActiveRules || hasContract || hasPremises) {
      return finalize({
        room_id: room.id,
        title: room.title,
        state: room.state,
        score: 7,
        label: 'Unverified Rules',
        blocker_kind: 'UNVERIFIED_RULES',
        reason: 'Has saved rules or contracts not yet verified & locked with Lean 4.',
        is_active: isActive,
        deduped_clash: Boolean(dedupPartnerOf)
      });
    }

    const alreadySplit = String(room.body || '').startsWith('[Collapsed after INV_4 split');
    if (!alreadySplit && Number(room.token_est || 0) >= ROOM_SPLIT_TOKEN_THRESHOLD) {
      return finalize({
        room_id: room.id,
        title: room.title,
        state: room.state,
        score: 5,
        label: 'Needs Split',
        blocker_kind: 'NEEDS_SPLIT',
        reason: `Topic is large (~${room.token_est} tokens) and ready to split into smaller rooms.`,
        is_active: isActive,
        deduped_clash: Boolean(dedupPartnerOf)
      });
    }

    if (dedupPartnerOf) {
      return finalize({
        room_id: room.id,
        title: room.title,
        state: room.state,
        score: 4,
        label: 'Linked Clash Partner',
        blocker_kind: 'DEDUPED_CLASH_PARTNER',
        reason: `Shares an open clash already tracked on "${(state.rooms[dedupPartnerOf] && state.rooms[dedupPartnerOf].title) || dedupPartnerOf}".`,
        is_active: isActive,
        deduped_clash: true,
        clash_partner_of: dedupPartnerOf
      });
    }

    const isSystem = room.id === 'room-general' || room.kind === 'method';
    const hasContent = Boolean(String(room.body || '').trim()) || (Array.isArray(room.message_seqs) && room.message_seqs.length > 0);
    if (!isSystem && hasContent) {
      return finalize({
        room_id: room.id,
        title: room.title,
        state: room.state,
        score: 3,
        label: 'Open Topic',
        blocker_kind: 'OPEN_TOPIC',
        reason: 'Open notes awaiting final rules or verification.',
        is_active: isActive
      });
    }

    if (!isSystem) {
      return finalize({
        room_id: room.id,
        title: room.title,
        state: room.state,
        score: 1,
        label: 'Empty Topic',
        blocker_kind: 'DORMANT_EMPTY',
        reason: 'Empty topic with no rules or notes yet.',
        is_active: isActive
      });
    }

    return finalize({
      room_id: room.id,
      title: room.title,
      state: room.state,
      score: 0,
      label: 'Idle',
      blocker_kind: 'IDLE_SYSTEM',
      reason: 'System room with no blockers.',
      is_active: isActive
    });
  }

  function computeCompletionPull(rawState, opts = {}) {
    const state = (rawState && rawState.rooms && !Array.isArray(rawState.rooms))
      ? rawState
      : ensureConsoleState(rawState);
    const rooms = getRoomsMap(state);
    const scope = getProjectScope(state, opts.project_id);
    const cache = buildAuditCache(state, { project_id: scope.project_id });

    // Deduplicate undirected CONTRADICTS pairs so one clash isn't double-counted as two 10/10 blockers
    const dedupedClashPartners = new Map();
    const seenPairs = new Set();
    for (const edge of (state.edges || [])) {
      if (!edge || edge.status !== 'approved' || edge.type !== 'CONTRADICTS') continue;
      const ra = rooms[edge.source_id];
      const rb = rooms[edge.target_id];
      if (!ra || !rb || ra.state === 'STALE' || rb.state === 'STALE') continue;
      if (!scope.is_all && (!scope.room_ids.has(ra.id) || !scope.room_ids.has(rb.id))) continue;
      const pairKey = [ra.id, rb.id].sort().join('::');
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);
      const ba = assessRoomFoundationAndBlastRadius(state, ra, scope);
      const bb = assessRoomFoundationAndBlastRadius(state, rb, scope);
      const aPrimaryScore = (ra.state === 'CONTESTED' ? 4 : 0) + (ba.is_foundation ? 2 : 0) + (ba.blast_radius === 'CRITICAL' ? 1 : 0);
      const bPrimaryScore = (rb.state === 'CONTESTED' ? 4 : 0) + (bb.is_foundation ? 2 : 0) + (bb.blast_radius === 'CRITICAL' ? 1 : 0);
      if (bPrimaryScore > aPrimaryScore) {
        dedupedClashPartners.set(ra.id, rb.id);
      } else {
        dedupedClashPartners.set(rb.id, ra.id);
      }
    }

    const scopedRooms = [];
    for (const room of Object.values(rooms)) {
      if (!room || room.state === 'STALE') continue;
      if (!scope.is_all && !scope.room_ids.has(room.id)) continue;
      scopedRooms.push(room);
    }

    const archAudit = auditArchitectureToLeafConsistency(state, scope.project_id);
    // First pass determines whether an unresolved foundational blocker is active
    let hasFoundationBlocker = false;
    for (const room of scopedRooms) {
      if (room.id === 'room-general' || room.id === 'room-method-scientific' || room.id === 'room-method-ste-rulebook') continue;
      if (room.state === 'VERIFIED_COLLAPSED') continue;
      const blast = assessRoomFoundationAndBlastRadius(state, room, scope);
      if (!blast.is_foundation) continue;
      const preU = computeRoomUrgency(state, room, cache, { scope, dedupedClashPartners, hasFoundationBlocker: false, archAudit });
      if (preU.score >= 7) {
        hasFoundationBlocker = true;
        break;
      }
    }

    const ranked = [];
    let totalTopics = 0;
    let verifiedCount = 0;
    let blockerCount = 0;
    let foundationBlockerCount = 0;

    for (const room of scopedRooms) {
      if (room.id === 'room-method-ste-rulebook') continue;
      if (room.id === 'room-method-scientific') {
        const uMethod = computeRoomUrgency(state, room, cache, { scope, dedupedClashPartners, hasFoundationBlocker, archAudit });
        if (uMethod.score >= 8) ranked.push(uMethod);
        continue;
      }
      const isGeneral = room.id === 'room-general';
      const u = computeRoomUrgency(state, room, cache, { scope, dedupedClashPartners, hasFoundationBlocker, archAudit });
      if (!isGeneral) {
        totalTopics++;
        if (room.state === 'VERIFIED_COLLAPSED' && u.score === 0) verifiedCount++;
      }
      if (u.score >= 5) blockerCount++;
      if (u.is_foundation && u.score >= 5) foundationBlockerCount++;
      ranked.push(u);
    }

    const blastRank = (b) => (b === 'CRITICAL' ? 3 : (b === 'HIGH' ? 2 : 1));
    ranked.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (Boolean(b.is_foundation) !== Boolean(a.is_foundation)) return b.is_foundation ? 1 : -1;
      if (blastRank(b.blast_radius) !== blastRank(a.blast_radius)) return blastRank(b.blast_radius) - blastRank(a.blast_radius);
      const ra = rooms[a.room_id];
      const rb = rooms[b.room_id];
      const ta = Date.parse((ra && ra.updated_at) || 0) || 0;
      const tb = Date.parse((rb && rb.updated_at) || 0) || 0;
      if (tb !== ta) return tb - ta;
      return String(a.title || '').localeCompare(String(b.title || ''));
    });

    const topBlocker = ranked.find(item => item.score >= 5)
      || ranked.find(item => item.score > 0)
      || null;
    const completionPct = totalTopics > 0 ? Math.round((verifiedCount / totalTopics) * 100) : (blockerCount === 0 ? 100 : 0);

    return {
      project_id: scope.project_id,
      total_topics: totalTopics,
      verified_count: verifiedCount,
      blocker_count: blockerCount,
      foundation_blocker_count: foundationBlockerCount,
      deduped_clash_count: dedupedClashPartners.size,
      completion_pct: completionPct,
      top_blocker: topBlocker,
      ranked
    };
  }

  function pull_next_urgent(state, opts = {}) {
    const pull = computeCompletionPull(state, { project_id: opts.project_id });
    const skipId = opts && opts.skip_room_id ? String(opts.skip_room_id) : '';
    const candidates = pull.ranked.filter(item => item.score > 0);
    let target = candidates.find(item => item.room_id !== skipId) || candidates[0] || null;
    const clearCtx = !opts || opts.clear_context !== false;
    if (target && opts.enter !== false) {
      enter_room(state, target.room_id, { force_clear: clearCtx, clear_context: clearCtx });
    } else if (target && clearCtx) {
      clear_context_window(state, { silent_trace: true });
    }
    return {
      ok: true,
      completed: !target,
      target,
      completion_pull: pull,
      active_room_id: state.active_room_id,
      context_floor_seq: state.context_floor_seq || 0,
      clean_slate_brief: target ? formatCleanSlateBrief(state, target.room_id, { urgencyItem: target }) : ''
    };
  }

  function formatUrgencyView(rawState) {
    const pull = computeCompletionPull(rawState);
    const lines = [
      `Completion: ${pull.verified_count}/${pull.total_topics} topics locked (${pull.completion_pct}%) · ${pull.blocker_count} blocker(s)${pull.deduped_clash_count ? ` · ${pull.deduped_clash_count} clash partner(s) deduped` : ''}`
    ];
    const items = pull.ranked.filter(r => r.score > 0).slice(0, 8);
    if (!items.length) {
      lines.push('• All clear — no open blockers right now.');
    } else {
      for (const item of items) {
        const tierBadge = item.is_foundation
          ? ' [FOUNDATION]'
          : (item.elevated_by_blast_radius ? ' [CRITICAL BLAST]' : (item.demoted_below_foundation ? ' [LOCAL CLASH]' : ''));
        lines.push(`• [${item.score}/10 ${item.label}${tierBadge}] ${item.title} — ${item.reason}`);
      }
    }
    return lines.join('\n');
  }

  const OPERATIONAL_STAGES = [
    {
      stage_id: 'INPUT_SOURCING',
      label: 'Input & Sourcing',
      severity: 'CRITICAL',
      pattern: /\b(sourcing|find\s+loads?|finding\s+loads?|load\s+board|acquisition|ingest|upload|scrape|discover|fetch|inbound\s+webhook)\b/i,
      negativePattern: /\b(not\s+yet\s+mapped|missing\s+subsystem|no\s+load\s+sourcing|lacks?\s+.*sourcing)\b/i,
      prompt_question: 'How do primary items, leads, or inputs get sourced at the very start of the pipeline?'
    },
    {
      stage_id: 'VALIDATION_COMPLIANCE',
      label: 'Validation & Compliance Gate',
      severity: 'HIGH',
      pattern: /\b(validat|compliance|fmcsa|gate|verify|audit|policy|invariant|guard|schema|check)\b/i,
      prompt_question: 'What validation rules or compliance checks must pass before execution?'
    },
    {
      stage_id: 'CORE_EXECUTION',
      label: 'Core Processing & Execution',
      severity: 'HIGH',
      pattern: /\b(dispatch|engine|process|workflow|execute|pipeline|compute|build|route|transform|orchestrat)\b/i,
      prompt_question: 'What is the core execution or dispatch logic?'
    },
    {
      stage_id: 'STORAGE_PERSISTENCE',
      label: 'Storage & Persistence',
      severity: 'HIGH',
      pattern: /\b(sqlite|database|db|storage|persist|json|rtdb|firebase|store|sync|backup|wal)\b/i,
      prompt_question: 'Where is durable state stored, synced, and backed up?'
    },
    {
      stage_id: 'HUMAN_UX_NOTIFICATIONS',
      label: 'Human Interface & Overrides',
      severity: 'MEDIUM',
      pattern: /\b(ui|ux|console|cli|discord|chat|form|button|modal|notify|alert|approval|override|dashboard|compass)\b/i,
      prompt_question: 'How do humans inspect status, approve actions, or override decisions?'
    },
    {
      stage_id: 'RUNTIME_DEPLOY_SECURITY',
      label: 'Runtime, Hosting & Security',
      severity: 'CRITICAL',
      pattern: /\b(vm|host|deploy|docker|server|wsl|tunnel|cloudflare|auth|security|sandbox|credential|key|token|rules)\b/i,
      prompt_question: 'Where will this run in production, and how are credentials and access locked down?'
    }
  ];

  function analyzeOperationalCompleteness(rawState, opts = {}) {
    const state = (rawState && rawState.rooms && !Array.isArray(rawState.rooms))
      ? rawState
      : ensureConsoleState(rawState);
    const rooms = getRoomsMap(state);
    const scope = getProjectScope(state, opts.project_id);
    const scopedRooms = [];
    for (const r of Object.values(rooms)) {
      if (!r || r.state === 'STALE' || r.id === 'room-general' || r.kind === 'method') continue;
      if (!scope.is_all && !scope.room_ids.has(r.id)) continue;
      scopedRooms.push(r);
    }

    const covered_stages = [];
    const missing_stages = [];
    const missing_details = [];
    const explicitGapLines = new Set();

    // 1. Scan operational lifecycle stage coverage
    for (const stage of OPERATIONAL_STAGES) {
      const matchingRooms = [];
      for (const r of scopedRooms) {
        const ruleStr = Array.isArray(r.rules) ? r.rules.map(x => `${x.directive || ''} ${x.reason || ''}`).join(' ') : '';
        const lc = r.logic_contract || {};
        const lcStr = `${(lc.if_inputs || []).join(' ')} ${lc.do_action || ''} ${(lc.then_outputs || []).join(' ')}`;
        const corpus = `${r.title || ''} ${r.subject || ''} ${r.body || ''} ${ruleStr} ${lcStr}`;
        if (stage.negativePattern && stage.negativePattern.test(corpus)) continue;
        if (stage.pattern.test(corpus)) matchingRooms.push(r.id);
      }
      if (matchingRooms.length) {
        covered_stages.push({ stage_id: stage.stage_id, label: stage.label, room_ids: matchingRooms });
      } else {
        missing_stages.push({
          stage_id: stage.stage_id,
          label: stage.label,
          severity: stage.severity,
          reason: `No active non-stale room maps "${stage.label}".`,
          prompt_question: stage.prompt_question
        });
      }
    }

    // 2. Collect produced outputs and detect unbound upstream inputs
    const producedTokens = new Set();
    for (const r of scopedRooms) {
      const lc = r.logic_contract || {};
      for (const outTok of (lc.then_outputs || [])) {
        for (const w of tokenizeMeaningful(outTok)) producedTokens.add(w);
      }
      for (const w of tokenizeMeaningful(`${r.title || ''} ${r.subject || ''}`)) producedTokens.add(w);
    }
    const hasInputSourcing = covered_stages.some(s => s.stage_id === 'INPUT_SOURCING');
    for (const r of scopedRooms) {
      const lc = r.logic_contract || {};
      for (const inTok of (lc.if_inputs || [])) {
        const words = tokenizeMeaningful(inTok);
        if (!words.length) continue;
        const matched = words.some(w => producedTokens.has(w));
        if (!matched && !hasInputSourcing) {
          missing_details.push({
            kind: 'UNBOUND_UPSTREAM_INPUT',
            room_id: r.id,
            room_title: r.title,
            severity: 'HIGH',
            detail: `Input "${inTok}" has no upstream producer or mapped sourcing room.`,
            suggested_prompt: `Which subsystem produces "${inTok}" for "${r.title}"?`
          });
        }
      }
    }

    // 3. Explicit gap / TBD / unmapped markers inside room body or subject
    const gapLineRegex = /\b(not yet mapped|missing subsystem|tbd|todo|unmapped|pick\s+[a-z0-9/ -]+vs\.?|rotate\s+.*credentials?|pending\s+decision)\b/i;
    for (const r of scopedRooms) {
      const lines = `${r.subject || ''}\n${r.body || ''}`.split(/\r?\n/);
      for (const line of lines) {
        const clean = line.trim().replace(/^[•\-*]\s*/, '');
        if (!clean || !gapLineRegex.test(clean)) continue;
        const key = `${r.id}:${clean.toLowerCase().slice(0, 60)}`;
        if (explicitGapLines.has(key)) continue;
        explicitGapLines.add(key);
        missing_details.push({
          kind: 'EXPLICIT_GAP',
          room_id: r.id,
          room_title: r.title,
          severity: 'HIGH',
          detail: clean.slice(0, 180),
          suggested_prompt: `Resolve missing detail in "${r.title}": ${clean.slice(0, 120)}`
        });
      }
    }

    // 4. Substantive rooms missing logic_contract
    for (const r of scopedRooms) {
      if (r.state === 'VERIFIED_COLLAPSED') continue;
      const lc = r.logic_contract || {};
      const hasContract = Boolean(
        (Array.isArray(lc.if_inputs) && lc.if_inputs.length) ||
        (Array.isArray(lc.then_outputs) && lc.then_outputs.length) ||
        String(lc.do_action || '').trim()
      );
      const hasRules = Array.isArray(r.rules) && r.rules.some(x => x && x.status !== 'retired');
      if (!hasContract && (hasRules || String(r.body || '').trim().length > 80)) {
        missing_details.push({
          kind: 'MISSING_CONTRACT',
          room_id: r.id,
          room_title: r.title,
          severity: 'MEDIUM',
          detail: 'Has rules/notes without an explicit IF -> DO -> THEN logic contract.',
          suggested_prompt: `Define if_inputs, do_action, and then_outputs for "${r.title}".`
        });
      }
    }

    const pull = computeCompletionPull(state, { project_id: scope.project_id });
    const whats_next = [];
    for (const ms of missing_stages) {
      if (ms.severity === 'CRITICAL') {
        whats_next.push({ priority: 'P0_MISSING_STAGE', title: `Map ${ms.label}`, detail: ms.reason, prompt: ms.prompt_question });
      }
    }
    for (const md of missing_details.filter(d => d.kind === 'EXPLICIT_GAP').slice(0, 3)) {
      whats_next.push({ priority: 'P1_EXPLICIT_GAP', room_id: md.room_id, title: md.room_title, detail: md.detail, prompt: md.suggested_prompt });
    }
    for (const blk of pull.ranked.filter(x => x.score >= 7).slice(0, 3)) {
      whats_next.push({ priority: blk.is_foundation ? 'P0_FOUNDATION_BLOCKER' : 'P2_BLOCKER', room_id: blk.room_id, title: blk.title, detail: `[${blk.score}/10 ${blk.label}] ${blk.reason}` });
    }
    for (const ms of missing_stages) {
      if (ms.severity !== 'CRITICAL') {
        whats_next.push({ priority: 'P2_MISSING_STAGE', title: `Map ${ms.label}`, detail: ms.reason, prompt: ms.prompt_question });
      }
    }

    const totalStages = OPERATIONAL_STAGES.length;
    const stageScore = totalStages > 0 ? Math.round((covered_stages.length / totalStages) * 70) : 70;
    const detailPenalty = Math.min(30, missing_details.filter(d => d.severity === 'HIGH').length * 6 + missing_details.filter(d => d.severity === 'MEDIUM').length * 2);
    const completeness_score = Math.max(0, Math.min(100, stageScore + (30 - detailPenalty)));

    return {
      ok: true,
      project_id: scope.project_id,
      scoped_room_count: scopedRooms.length,
      total_stages: totalStages,
      covered_stage_count: covered_stages.length,
      completeness_score,
      covered_stages,
      missing_stages,
      missing_details,
      whats_next: whats_next.slice(0, 6)
    };
  }

  function formatCompletenessView(rawState, opts = {}) {
    const rep = analyzeOperationalCompleteness(rawState, opts);
    const lines = [
      `What's Next / Missing Details (${rep.project_id})`,
      `Operational Completeness: ${rep.completeness_score}% (${rep.covered_stage_count}/${rep.total_stages} lifecycle stages covered across ${rep.scoped_room_count} active rooms)`
    ];
    if (rep.missing_stages.length) {
      lines.push('', 'Missing Core Subsystems:');
      for (const ms of rep.missing_stages) {
        lines.push(`• [${ms.severity}] ${ms.label}: ${ms.reason} -> ${ms.prompt_question}`);
      }
    }
    const highGaps = rep.missing_details.filter(d => d.severity === 'HIGH');
    if (highGaps.length) {
      lines.push('', 'Open Missing Details:');
      for (const md of highGaps.slice(0, 6)) {
        lines.push(`• [${md.kind}] ${md.room_title}: ${md.detail}`);
      }
    }
    if (rep.whats_next.length) {
      lines.push('', 'Recommended Next Steps:');
      rep.whats_next.forEach((wn, idx) => {
        lines.push(`${idx + 1}. [${wn.priority}] ${wn.title} — ${wn.detail}`);
      });
    } else {
      lines.push('• All lifecycle stages covered and no high-severity missing details detected.');
    }
    return lines.join('\n');
  }

  function formatYamlView(rawState, roomId = null) {
    const state = (rawState && rawState.rooms && !Array.isArray(rawState.rooms))
      ? rawState
      : ensureConsoleState(rawState);
    const rooms = getRoomsMap(state);
    const r = rooms[roomId || state.active_room_id];
    if (!r) return 'Room not found.';
    return `YAML Spec (${r.title} · ${r.id}):\n\n${renderRoomYamlSpec(r)}`;
  }

  function formatLeanInspectView(rawState, roomId = null) {
    const state = (rawState && rawState.rooms && !Array.isArray(rawState.rooms))
      ? rawState
      : ensureConsoleState(rawState);
    const res = inspect_room_lean(state, roomId || state.active_room_id);
    if (!res.ok) return `[${res.code}] ${res.error}`;
    const lines = [
      `Lean 4 Inspection (${res.title} · ${res.room_id})`,
      `Status: ${res.lean_status}${res.lean_version ? ' (' + res.lean_version + ')' : ''}`,
      ''
    ];
    if (res.lean_code) {
      lines.push(res.lean_code);
      if (res.ste_back_translation && res.ste_back_translation.ste_sentence) {
        lines.push('', `Plain English Meaning: ${res.ste_back_translation.ste_sentence}`);
      }
    } else {
      lines.push('(No Lean 4 proof saved for this topic yet. Tap ✨ Draft Proof from Topic in ⋯ Menu.)');
    }
    return lines.join('\n');
  }

  // ==================== DEC 28: LOCKED LEAN, ABDUCTION, 6-METRIC EMOTION COMPARATOR & BENCHMARK GATES ====================

  const DIAGNOSTIC_THRESHOLD = 70;

  const NON_MONOTONIC_CUE_PATTERNS = [
    { label: 'usually', re: /\busually\b/i },
    { label: 'typically', re: /\btypically\b/i },
    { label: 'normally', re: /\bnormally\b/i },
    { label: 'generally', re: /\bgenerally\b/i },
    { label: 'by default', re: /\bby\s+default\b/i },
    { label: 'default rule', re: /\bdefault\s+rule\b/i },
    { label: 'unless', re: /\bunless\b/i },
    { label: 'exception', re: /\bexceptions?\b/i },
    { label: 'abnormal', re: /\babnormal(?:ly|ity)?\b/i },
    { label: 'defeasible', re: /\bdefeasible\b/i },
    { label: 'most likely', re: /\bmost\s+likely\b/i },
    { label: 'presumably', re: /\bpresumably\b/i },
    { label: 'ordinarily', re: /\bordinarily\b/i },
    { label: 'in general', re: /\bin\s+general\b/i }
  ];

  function classifyEntailmentReasoningMode(input = {}) {
    const explicitMode = String((input && input.reasoning_mode) || '').trim().toLowerCase();
    if (explicitMode === 'abductive' || explicitMode === 'non_monotonic' || explicitMode === 'non-monotonic') {
      const normalized = explicitMode === 'abductive' ? 'abductive' : 'non_monotonic';
      return {
        mode: normalized,
        allow_classical_entailment: false,
        cues: [`explicit:${normalized}`],
        reason: `Explicit reasoning_mode="${normalized}" — deferring from classical boolean entailment to Peircean abduction / non-monotonic tracking.`
      };
    }
    const parts = [];
    if (Array.isArray(input.premises)) parts.push(...input.premises.map(String));
    if (input.conclusion) parts.push(String(input.conclusion));
    if (Array.isArray(input.atoms)) parts.push(...input.atoms.map(String));
    if (input.source_text) parts.push(String(input.source_text));
    const corpus = parts.join('\n');
    const cues = [];
    for (const pat of NON_MONOTONIC_CUE_PATTERNS) {
      if (pat.re.test(corpus)) cues.push(pat.label);
    }
    if (cues.length > 0) {
      return {
        mode: 'non_monotonic',
        allow_classical_entailment: false,
        cues,
        reason: `Detected non-monotonic/default-reasoning cue(s) (${cues.join(', ')}). Classical boolean entailment would be lossy — route to Peircean abduction / SUPERSEDES.`
      };
    }
    return {
      mode: 'deductive',
      allow_classical_entailment: true,
      cues: [],
      reason: 'No non-monotonic or default-reasoning cues detected; safe for classical deductive Lean 4 entailment.'
    };
  }

  const STATIC_AGGREGATION_PATTERNS = [
    { label: 'how many', re: /\bhow\s+many\b/i },
    { label: 'total', re: /\btotal\b/i },
    { label: 'altogether', re: /\baltogether\b/i },
    { label: 'count', re: /\bcount\b/i },
    { label: 'in total', re: /\bin\s+total\b/i },
    { label: 'how much', re: /\bhow\s+much\b/i },
    { label: 'list all', re: /\blist\s+(?:all|every)\b/i }
  ];

  const KNOWLEDGE_UPDATE_PATTERNS = [
    { label: 'currently', re: /\bcurrently\b/i },
    { label: 'now', re: /\bnow\b/i },
    { label: 'latest', re: /\blatest\b/i },
    { label: 'most recent', re: /\bmost\s+recent\b/i },
    { label: 'changed', re: /\bchang(?:e|ed|es|ing)\b/i },
    { label: 'updated', re: /\bupdat(?:e|ed|es|ing)\b/i },
    { label: 'moved', re: /\bmov(?:e|ed)\b/i },
    { label: 'switched', re: /\bswitch(?:ed|es)?\b/i },
    { label: 'no longer', re: /\bno\s+longer\b/i },
    { label: 'used to', re: /\bused\s+to\b/i },
    { label: 'replaced', re: /\breplac(?:e|ed|es)\b/i },
    { label: 'after', re: /\bafter\b/i }
  ];

  function classifyMemoryQueryMode(questionText, opts = {}) {
    const explicitMode = String((opts && opts.query_mode) || '').trim().toLowerCase();
    if (explicitMode === 'knowledge_update' || explicitMode === 'static_aggregation') {
      return {
        mode: explicitMode,
        allow_stale_overlay: explicitMode === 'knowledge_update',
        cues: [`explicit:${explicitMode}`],
        reason: explicitMode === 'knowledge_update'
          ? 'Explicit knowledge_update query mode — STALE overlay enabled.'
          : 'Explicit static_aggregation query mode — STALE overlay disabled to prevent false suppression.'
      };
    }
    const q = String(questionText || '').trim();
    const aggCues = STATIC_AGGREGATION_PATTERNS.filter(p => p.re.test(q)).map(p => p.label);
    const updCues = KNOWLEDGE_UPDATE_PATTERNS.filter(p => p.re.test(q)).map(p => p.label);
    if (aggCues.length > 0 && updCues.length === 0) {
      return {
        mode: 'static_aggregation',
        allow_stale_overlay: false,
        cues: aggCues,
        reason: `Static multi-session counting/aggregation query (${aggCues.join(', ')}) with no update cues — STALE overlay blocked.`
      };
    }
    return {
      mode: 'knowledge_update',
      allow_stale_overlay: true,
      cues: updCues.length ? updCues : aggCues,
      reason: updCues.length
        ? `Temporal state-change/update cues detected (${updCues.join(', ')}) — STALE overlay allowed.`
        : 'Defaulting to knowledge_update mode (no pure static-aggregation pattern matched).'
    };
  }

  function update_core_goal(state, projectId, coreGoal, opts = {}) {
    if (!state.projects || typeof state.projects !== 'object') state.projects = {};
    const pid = String(projectId || state.active_project_id || '').trim();
    if (!pid || pid === 'all' || !state.projects[pid]) {
      return makeEngineError(ERROR_CODES.ERR_INVALID_ACTION, `Project "${pid}" not found.`);
    }
    const nextGoal = String(coreGoal || '').trim();
    if (!nextGoal) {
      return makeEngineError(ERROR_CODES.ERR_INVALID_ACTION, 'core_goal cannot be empty.');
    }
    const ts = nowIso();
    const proj = state.projects[pid];
    proj.core_goal = nextGoal;
    proj.updated_at = ts;
    const rooms = getRoomsMap(state);
    if (proj.root_room_id && rooms[proj.root_room_id]) {
      appendRoomAudit(rooms[proj.root_room_id], {
        modified_by: (opts && opts.modified_by) || 'human',
        action: 'update_core_goal',
        field: 'core_goal',
        summary: `Core goal updated: ${nextGoal.slice(0, 120)}`,
        ts
      });
    }
    state.updated_at = ts;
    appendTraceEntry(state, {
      kind: 'update_core_goal',
      ok: true,
      code: 'OK',
      summary: `Updated core_goal for project "${pid}"`,
      active_room_id: state.active_room_id,
      details: { project_id: pid, modified_by: (opts && opts.modified_by) || 'human' }
    });
    return { ok: true, project_id: pid, core_goal: proj.core_goal, updated_at: ts };
  }

  function update_node_goal(state, roomId, nodeGoal, opts = {}) {
    const rooms = getRoomsMap(state);
    const target = rooms[roomId || state.active_room_id];
    if (!target) {
      return makeEngineError(ERROR_CODES.ERR_ROOM_NOT_FOUND, `Room "${roomId}" not found.`);
    }
    if (target.state === 'STALE') {
      return makeEngineError(ERROR_CODES.ERR_INV3_STALE_ROOM, `INV_3: Cannot update STALE room "${target.id}".`);
    }
    const nextGoal = String(nodeGoal || '').trim();
    if (!nextGoal) {
      return makeEngineError(ERROR_CODES.ERR_INVALID_ACTION, 'node_goal cannot be empty.');
    }
    const ts = nowIso();
    target.node_goal = nextGoal;
    appendRoomAudit(target, {
      modified_by: (opts && opts.modified_by) || 'human',
      action: 'update_node_goal',
      field: 'node_goal',
      summary: `Node goal updated: ${nextGoal.slice(0, 120)}`,
      ts
    });
    target.updated_at = ts;
    target.yaml_spec = renderRoomYamlSpec(target);
    state.updated_at = ts;
    return { ok: true, room_id: target.id, node_goal: target.node_goal, modified_at: target.modified_at, modified_by: target.modified_by };
  }

  function update_intention_column(state, roomId, intention, opts = {}) {
    const rooms = getRoomsMap(state);
    const target = rooms[roomId || state.active_room_id];
    if (!target) {
      return makeEngineError(ERROR_CODES.ERR_ROOM_NOT_FOUND, `Room "${roomId}" not found.`);
    }
    if (target.state === 'STALE') {
      return makeEngineError(ERROR_CODES.ERR_INV3_STALE_ROOM, `INV_3: Cannot update STALE room "${target.id}".`);
    }
    const ts = nowIso();
    const fields = [];
    if (intention !== undefined) {
      target.intention = String(intention || '').trim();
      fields.push('intention');
    }
    if (opts && opts.belief !== undefined) {
      target.belief = String(opts.belief || '').trim();
      fields.push('belief');
    }
    if (opts && opts.founding_contradiction !== undefined) {
      target.founding_contradiction = String(opts.founding_contradiction || '').trim();
      fields.push('founding_contradiction');
    }
    appendRoomAudit(target, {
      modified_by: (opts && opts.modified_by) || 'human',
      action: 'update_intention_column',
      field: fields.join(',') || 'intention',
      summary: `Updated ${fields.join(', ') || 'intention'} on "${target.title}"`,
      ts
    });
    target.updated_at = ts;
    target.yaml_spec = renderRoomYamlSpec(target);
    state.updated_at = ts;
    return {
      ok: true,
      room_id: target.id,
      intention: target.intention,
      belief: target.belief,
      founding_contradiction: target.founding_contradiction,
      modified_at: target.modified_at,
      modified_by: target.modified_by
    };
  }

  function update_ste_column(state, roomId, steSpec, opts = {}) {
    const rooms = getRoomsMap(state);
    const target = rooms[roomId || state.active_room_id];
    if (!target) {
      return makeEngineError(ERROR_CODES.ERR_ROOM_NOT_FOUND, `Room "${roomId}" not found.`);
    }
    if (target.state === 'STALE') {
      return makeEngineError(ERROR_CODES.ERR_INV3_STALE_ROOM, `INV_3: Cannot update STALE room "${target.id}".`);
    }
    if (opts && opts.lean_code !== undefined) {
      return makeEngineError(
        ERROR_CODES.ERR_LOCKED_LEAN_COLUMN,
        'Locked Lean Column: update_ste_column forbids direct lean_code edits. Only the isolated STE-to-Lean compiler may emit Lean.'
      );
    }
    const text = String(steSpec || '').trim();
    if (!text) {
      return makeEngineError(ERROR_CODES.ERR_STE_PARSE_FAIL, 'ste_spec must be a non-empty Formal STE specification.');
    }
    const compiled = compileSteToLean(text, { room_id: target.id });
    if (!compiled || !compiled.ok) {
      return makeEngineError(
        (compiled && compiled.code) || ERROR_CODES.ERR_STE_PARSE_FAIL,
        (compiled && compiled.error) || 'Formal STE compilation failed.',
        {
          stage: 'ste_tier0',
          errors: (compiled && compiled.errors) || [],
          conflicts: (compiled && compiled.conflicts) || [],
          invariant_failures: (compiled && compiled.invariant_failures) || []
        }
      );
    }
    const ts = nowIso();
    target.ste_spec = compiled.canonical_ste;
    // Invalidate stale lean_verification if spec_hash changed
    if (target.lean_verification && target.lean_verification.spec_hash && target.lean_verification.spec_hash !== compiled.spec_hash) {
      target.lean_verification = Object.assign({}, target.lean_verification, { status: 'UNVERIFIED_STALE_SPEC' });
    }
    appendRoomAudit(target, {
      modified_by: (opts && opts.modified_by) || 'ste_compiler',
      action: 'update_ste_column',
      field: 'ste_spec',
      summary: `STE updated & deterministically compiled to Lean (hash=${String(compiled.spec_hash || '').slice(0, 10)})`,
      ts
    });
    target.updated_at = ts;
    target.yaml_spec = renderRoomYamlSpec(target);
    state.updated_at = ts;
    const humanTranslation = explainSteInPlainEnglish(target.ste_spec);
    return {
      ok: true,
      room_id: target.id,
      compiled: true,
      spec_hash: compiled.spec_hash,
      lean_code: compiled.lean_code,
      human_translation: humanTranslation,
      modified_at: target.modified_at,
      modified_by: target.modified_by
    };
  }

  function record_abductive_hypothesis(state, roomId, opts = {}) {
    const rooms = getRoomsMap(state);
    const target = rooms[roomId || state.active_room_id];
    if (!target) {
      return makeEngineError(ERROR_CODES.ERR_ROOM_NOT_FOUND, `Room "${roomId}" not found.`);
    }
    if (target.state === 'STALE') {
      return makeEngineError(ERROR_CODES.ERR_INV3_STALE_ROOM, `INV_3: Cannot add hypothesis to STALE room "${target.id}".`);
    }
    const hypothesisText = String((opts && (opts.hypothesis || opts.text)) || '').trim();
    if (!hypothesisText) {
      return makeEngineError(ERROR_CODES.ERR_INVALID_ACTION, 'hypothesis text is required.');
    }
    const ts = nowIso();
    const actor = String((opts && opts.modified_by) || 'penny_ai').trim() || 'penny_ai';
    const rawWeight = Number.isFinite(Number(opts && opts.weight)) ? Math.max(0, Math.min(1, Number(opts.weight))) : 0.6;
    const rec = normalizeAbductiveHypothesis({
      id: (opts && opts.id) || makeId('hyp'),
      hypothesis: hypothesisText,
      status: 'ACTIVE',
      weight: rawWeight,
      reason: String((opts && opts.reason) || 'Peircean abductive hypothesis for ambiguous/incomplete evidence.').trim(),
      created_at: ts,
      modified_at: ts,
      modified_by: actor,
      superseded_by_id: null
    }, ts);
    if (!Array.isArray(target.abductive_hypotheses)) target.abductive_hypotheses = [];
    target.abductive_hypotheses.push(rec);
    appendRoomAudit(target, {
      modified_by: actor,
      action: 'record_abduction',
      field: 'abductive_hypotheses',
      summary: `Added hypothesis "${rec.hypothesis.slice(0, 100)}" (w=${rec.weight})`,
      ts
    });
    target.updated_at = ts;
    target.yaml_spec = renderRoomYamlSpec(target);
    state.updated_at = ts;
    return { ok: true, room_id: target.id, hypothesis: cloneJson(rec), hypotheses: cloneJson(target.abductive_hypotheses) };
  }

  function supersede_hypothesis(state, roomId, oldHypothesisId, opts = {}) {
    const rooms = getRoomsMap(state);
    const target = rooms[roomId || state.active_room_id];
    if (!target) {
      return makeEngineError(ERROR_CODES.ERR_ROOM_NOT_FOUND, `Room "${roomId}" not found.`);
    }
    if (!Array.isArray(target.abductive_hypotheses)) target.abductive_hypotheses = [];
    const oldHyp = target.abductive_hypotheses.find(h => h && h.id === String(oldHypothesisId || '').trim());
    if (!oldHyp) {
      return makeEngineError(ERROR_CODES.ERR_INVALID_ACTION, `Hypothesis "${oldHypothesisId}" not found in room "${target.id}".`);
    }
    const ts = nowIso();
    const actor = String((opts && opts.modified_by) || 'penny_ai').trim() || 'penny_ai';
    const reason = String((opts && opts.reason) || 'Non-monotonic retraction due to new contradicting evidence.').trim();

    let newHyp = null;
    const newText = String((opts && (opts.new_hypothesis || opts.hypothesis)) || '').trim();
    if (newText) {
      const rawWeight = Number.isFinite(Number(opts && opts.weight)) ? Math.max(0, Math.min(1, Number(opts.weight))) : 0.75;
      newHyp = normalizeAbductiveHypothesis({
        id: (opts && opts.new_id) || makeId('hyp'),
        hypothesis: newText,
        status: 'ACTIVE',
        weight: rawWeight,
        reason,
        created_at: ts,
        modified_at: ts,
        modified_by: actor,
        superseded_by_id: null
      }, ts);
      target.abductive_hypotheses.push(newHyp);
    }

    oldHyp.status = 'SUPERSEDED';
    oldHyp.weight = 0;
    oldHyp.superseded_by_id = newHyp ? newHyp.id : (opts && opts.superseded_by_id ? String(opts.superseded_by_id).trim() : null);
    oldHyp.modified_at = ts;
    oldHyp.modified_by = actor;
    if (reason) oldHyp.reason = oldHyp.reason ? `${oldHyp.reason} | RETRACTED: ${reason}` : `RETRACTED: ${reason}`;

    appendRoomAudit(target, {
      modified_by: actor,
      action: 'SUPERSEDES',
      field: 'abductive_hypotheses',
      summary: `Superseded hypothesis ${oldHyp.id} (weight=0)${newHyp ? ' -> ' + newHyp.id : ''}: ${reason.slice(0, 100)}`,
      ts
    });
    target.updated_at = ts;
    target.yaml_spec = renderRoomYamlSpec(target);
    state.updated_at = ts;
    return {
      ok: true,
      room_id: target.id,
      superseded_hypothesis: cloneJson(oldHyp),
      new_hypothesis: newHyp ? cloneJson(newHyp) : null,
      hypotheses: cloneJson(target.abductive_hypotheses)
    };
  }

  const STE_BACK_TRANSLATION_BOILERPLATE = new Set([
    'input', 'fact', 'has', 'type', 'bool', 'nat', 'int', 'string',
    'decision', 'output', 'defaulting', 'rule', 'matches', 'whenever',
    'set', 'block', 'force', 'guarantee', 'must', 'never', 'happen',
    'safety', 'only', 'category', 'one', 'can', 'if', 'no', 'to',
    'be', 'is', 'of', 'true', 'false'
  ]);

  function tokenizeDomainMeaning(text, stripSteBoilerplate = false) {
    const raw = String(text || '').toLowerCase().match(/[a-z0-9]{2,}/g) || [];
    const base = [];
    for (const w of raw) {
      if (!STOP_WORDS.has(w) && base.indexOf(w) === -1) base.push(w);
    }
    if (!stripSteBoilerplate) return base;
    const filtered = base.filter(w => !STE_BACK_TRANSLATION_BOILERPLATE.has(w));
    return filtered.length > 0 ? filtered : base;
  }

  function lexicalSteFidelityPct(humanAnchor, formalBackText) {
    const a = new Set(tokenizeDomainMeaning(humanAnchor, true));
    const b = new Set(tokenizeDomainMeaning(formalBackText, true));
    if (!a.size || !b.size) return 0;
    let common = 0;
    for (const tok of a) {
      if (b.has(tok)) common++;
    }
    if (common === 0) return 0;
    const prec = common / a.size;
    const rec = common / b.size;
    return Math.round(((2 * prec * rec) / (prec + rec)) * 100);
  }

  function lexicalGoalContainmentPct(nodeGoalText, coreGoalText) {
    const a = new Set(tokenizeDomainMeaning(nodeGoalText, false));
    const b = new Set(tokenizeDomainMeaning(coreGoalText, false));
    if (!a.size || !b.size) return 0;
    let common = 0;
    for (const tok of a) {
      if (b.has(tok)) common++;
    }
    if (common === 0) return 0;
    const prec = common / a.size;
    const rec = common / b.size;
    const f1 = (2 * prec * rec) / (prec + rec);
    return Math.round((0.65 * prec + 0.35 * f1) * 100);
  }

  function lexicalF1Pct(textA, textB) {
    const a = new Set(tokenizeMeaningful(String(textA || '')));
    const b = new Set(tokenizeMeaningful(String(textB || '')));
    if (!a.size || !b.size) return 0;
    let common = 0;
    for (const tok of a) {
      if (b.has(tok)) common++;
    }
    if (common === 0) return 0;
    const prec = common / a.size;
    const rec = common / b.size;
    return Math.round(((2 * prec * rec) / (prec + rec)) * 100);
  }

  function computeHopDistanceToRoots(state, roomId, rootIdsSet) {
    if (!roomId || !rootIdsSet || rootIdsSet.size === 0) return 999;
    if (rootIdsSet.has(roomId)) return 0;
    const adj = new Map();
    const link = (u, v) => {
      if (!u || !v) return;
      if (!adj.has(u)) adj.set(u, new Set());
      if (!adj.has(v)) adj.set(v, new Set());
      adj.get(u).add(v);
      adj.get(v).add(u);
    };
    const rooms = getRoomsMap(state);
    for (const r of Object.values(rooms)) {
      if (!r || r.state === 'STALE') continue;
      if (r.parent_room_id) link(r.id, r.parent_room_id);
      if (r.derived_from_id) link(r.id, r.derived_from_id);
    }
    for (const e of state.edges || []) {
      if (!e || e.status !== 'approved' || e.type === 'SUPERSEDES') continue;
      link(e.source_id, e.target_id);
    }
    const queue = [];
    const seen = new Set();
    for (const rid of rootIdsSet) {
      queue.push([rid, 0]);
      seen.add(rid);
    }
    while (queue.length) {
      const [cur, d] = queue.shift();
      const nbrs = adj.get(cur);
      if (!nbrs) continue;
      for (const nx of nbrs) {
        if (nx === roomId) return d + 1;
        if (!seen.has(nx)) {
          seen.add(nx);
          queue.push([nx, d + 1]);
        }
      }
    }
    return 999;
  }

  function clampPct(n) {
    const num = Number(n);
    if (!Number.isFinite(num)) return 0;
    return Math.max(0, Math.min(100, Math.round(num)));
  }

  function computeRoomDiagnostics(rawState, roomOrId, opts = {}) {
    const state = (rawState && rawState.rooms && !Array.isArray(rawState.rooms))
      ? rawState
      : ensureConsoleState(rawState);
    const rooms = getRoomsMap(state);
    const room = (roomOrId && typeof roomOrId === 'object') ? roomOrId : rooms[String(roomOrId || '')];
    if (!room) return null;

    const threshold = Number.isFinite(Number(opts.threshold)) ? Number(opts.threshold) : DIAGNOSTIC_THRESHOLD;
    const edges = Array.isArray(state.edges) ? state.edges : [];
    const audit = opts._auditCache || audit_reason_provenance(state, { project_id: room.project_id || opts.project_id });

    const steRaw = String(room.ste_spec || '').trim();
    const parsedSte = steRaw ? parseSteSpec(steRaw) : null;
    const analyzedSte = (parsedSte && parsedSte.ok) ? analyzeSteSpec(parsedSte.ast) : null;
    const steHash = steRaw ? hashSteSpec(steRaw) : null;
    const lv = (room.lean_verification && typeof room.lean_verification === 'object') ? room.lean_verification : null;
    const hasLeanPass = Boolean(lv && lv.status === 'VERIFIED' && lv.backend === 'lean4' && Number(lv.exit_code) === 0);
    const leanHashMatches = !steHash || !lv || !lv.spec_hash || lv.spec_hash === steHash;

    // 1. Semantic Fidelity % (Human Anchor vs Back-Translated Formal Logic)
    const humanAnchor = String(room.intention || room.subject || room.title || '').trim();
    let formalBackText = '';
    let hasFormalLayer = false;
    if (steRaw) {
      const explained = explainSteInPlainEnglish(steRaw);
      if (explained && explained.ok) {
        formalBackText = explained.lines.map(l => l.plain_english).join(' ');
        hasFormalLayer = true;
      }
    }
    if (!formalBackText && lv && lv.ste_back_translation && lv.ste_back_translation.ste_sentence) {
      formalBackText = String(lv.ste_back_translation.ste_sentence);
      hasFormalLayer = true;
    }
    const lc = room.logic_contract || {};
    if (!formalBackText && ((lc.if_inputs && lc.if_inputs.length) || (lc.then_outputs && lc.then_outputs.length) || String(lc.do_action || '').trim())) {
      formalBackText = `${(lc.if_inputs || []).join(' ')} ${lc.do_action || ''} ${(lc.then_outputs || []).join(' ')}`;
      hasFormalLayer = true;
    }
    let semantic_fidelity_pct = 0;
    if (Number.isFinite(Number(opts.semantic_similarity))) {
      semantic_fidelity_pct = clampPct(Number(opts.semantic_similarity) * 100);
    } else if (hasFormalLayer) {
      semantic_fidelity_pct = lexicalSteFidelityPct(humanAnchor, formalBackText);
    } else {
      const activeRuleText = (Array.isArray(room.rules) ? room.rules.filter(x => x && x.status !== 'retired').map(x => `${x.directive} ${x.reason}`).join(' ') : '');
      const fallbackText = `${activeRuleText} ${room.body || ''}`.trim();
      semantic_fidelity_pct = Math.min(50, lexicalF1Pct(humanAnchor, fallbackText));
    }

    // 2. Formal Proof Health % (Lean Metric)
    const activeContradicts = edges.filter(e => e && e.type === 'CONTRADICTS' && e.status === 'approved' && (e.source_id === room.id || e.target_id === room.id));
    const latestAttemptFailed = Boolean(room.last_lean_attempt && room.last_lean_attempt.ok === false);
    let formal_proof_health_pct = 0;
    if (latestAttemptFailed || (room.state === 'CONTESTED' && activeContradicts.length > 0 && !(hasLeanPass && leanHashMatches))) {
      formal_proof_health_pct = 0;
    } else if (steRaw) {
      if (!parsedSte || !parsedSte.ok || !analyzedSte || !analyzedSte.ok) {
        formal_proof_health_pct = 0;
      } else if (hasLeanPass && leanHashMatches) {
        formal_proof_health_pct = 100;
      } else {
        formal_proof_health_pct = 50;
      }
    } else if (hasLeanPass) {
      formal_proof_health_pct = 100;
    } else {
      formal_proof_health_pct = 0;
    }

    // 3. Input Binding %
    const reqInputs = new Set();
    for (const inp of (Array.isArray(lc.if_inputs) ? lc.if_inputs : [])) {
      const t = String(inp || '').trim();
      if (t) reqInputs.add(t);
    }
    if (parsedSte && parsedSte.ok && Array.isArray(parsedSte.ast.inputs)) {
      for (const inp of parsedSte.ast.inputs) {
        if (inp && inp.name) reqInputs.add(String(inp.name));
      }
    }
    let input_binding_pct = 50;
    if (reqInputs.size === 0) {
      input_binding_pct = (room.state === 'VERIFIED_COLLAPSED' || room.room_role === 'architecture') ? 100 : 50;
    } else {
      const unboundList = Array.isArray(lc.unbound_ifs) ? lc.unbound_ifs.map(x => String(x || '').trim()).filter(Boolean) : [];
      const unboundLower = new Set(unboundList.map(x => x.toLowerCase()));
      let unboundCount = 0;
      for (const req of reqInputs) {
        if (unboundLower.has(req.toLowerCase())) unboundCount++;
      }
      // Also account for extra unbound_ifs entries beyond the exact set match
      unboundCount = Math.max(unboundCount, Math.min(reqInputs.size, unboundList.length));
      input_binding_pct = clampPct(((reqInputs.size - unboundCount) / reqInputs.size) * 100);
    }

    // 4. Output Conformance %
    const declOutputs = new Set();
    for (const out of (Array.isArray(lc.then_outputs) ? lc.then_outputs : [])) {
      const t = String(out || '').trim();
      if (t) declOutputs.add(t);
    }
    if (parsedSte && parsedSte.ok && Array.isArray(parsedSte.ast.outputs)) {
      for (const out of parsedSte.ast.outputs) {
        if (out && out.name) declOutputs.add(String(out.name));
      }
    }
    const art = (room.output_artifact && typeof room.output_artifact === 'object') ? room.output_artifact : null;
    const artVerified = Boolean(art && art.verified_conformance && art.verified_conformance.ok === true);
    const certOk = Boolean(room.formal_certificate && room.formal_certificate.accuracy_100_certified === true);
    const hasDownstreamEdge = edges.some(e =>
      e && e.status === 'approved' && e.type !== 'CONTRADICTS' && e.type !== 'SUPERSEDES' &&
      (e.source_id === room.id || (e.type === 'DERIVED_FROM' && e.target_id === room.id))
    );
    let output_conformance_pct = 50;
    if (declOutputs.size === 0) {
      output_conformance_pct = (room.state === 'VERIFIED_COLLAPSED' || artVerified || certOk) ? 100 : 50;
    } else if (artVerified || certOk) {
      output_conformance_pct = 100;
    } else {
      let conformant = 0;
      const artCode = art ? String(art.code || '') : '';
      const hasArtifact = Boolean(artCode.trim());
      for (const outName of declOutputs) {
        const escaped = outName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if ((hasArtifact && new RegExp(`\\b${escaped}\\b`, 'i').test(artCode)) || hasDownstreamEdge) {
          conformant++;
        }
      }
      output_conformance_pct = clampPct((conformant / declOutputs.size) * 100);
    }

    // 5. Constraint Grounding % (Anti-Hallucination)
    const activeRules = Array.isArray(room.rules) ? room.rules.filter(x => x && x.status !== 'retired') : [];
    const orphanRuleIds = new Set(
      []
        .concat(audit && Array.isArray(audit.orphaned_rules) ? audit.orphaned_rules : [])
        .concat(audit && Array.isArray(audit.superseded_rules) ? audit.superseded_rules : [])
        .filter(x => x && x.room_id === room.id)
        .map(x => x.rule_id)
    );
    let constraint_grounding_pct = 0;
    if (activeRules.length === 0) {
      constraint_grounding_pct = String(room.belief || room.reason || '').trim() ? 100 : 0;
    } else {
      let grounded = 0;
      for (const rl of activeRules) {
        if (String(rl.reason || '').trim() && !orphanRuleIds.has(rl.id)) grounded++;
      }
      constraint_grounding_pct = clampPct((grounded / activeRules.length) * 100);
    }

    // 6. Goal Gravity % (Anti-Tangent)
    const proj = (room.project_id && state.projects && state.projects[room.project_id]) ? state.projects[room.project_id] : null;
    const rootIds = new Set();
    if (proj && proj.root_room_id && rooms[proj.root_room_id]) rootIds.add(proj.root_room_id);
    for (const r2 of Object.values(rooms)) {
      if (!r2 || r2.state === 'STALE') continue;
      if (proj && r2.project_id !== proj.id) continue;
      if (r2.arch_tier === 'foundation') rootIds.add(r2.id);
    }
    if (rootIds.size === 0 && rooms['room-general']) rootIds.add('room-general');

    const coreGoalText = opts.core_goal || (proj && (proj.core_goal || proj.description || proj.title)) || Array.from(rootIds).map(id => rooms[id] ? rooms[id].title : '').join(' ');
    const nodeGoalText = String(room.node_goal || `${room.title || ''} ${room.subject || ''}`).trim();
    const lexSim = lexicalGoalContainmentPct(nodeGoalText, coreGoalText);
    const hops = computeHopDistanceToRoots(state, room.id, rootIds);
    const proxScore = hops <= 1 ? 100 : (hops === 2 ? 80 : (hops === 3 ? 60 : 25));
    const goal_gravity_pct = clampPct(0.6 * lexSim + 0.4 * proxScore);

    // 2D Scatter Plot Coordinates & Quadrant Routing
    const x_alignment_pct = clampPct((semantic_fidelity_pct + constraint_grounding_pct + goal_gravity_pct) / 3);
    const y_rigor_pct = clampPct((formal_proof_health_pct + input_binding_pct + output_conformance_pct) / 3);

    let quadrant = 'BOTTOM_LEFT';
    let owner = 'ZONE';
    let quadrant_label = 'Raw Zone Idea';
    if (x_alignment_pct >= threshold && y_rigor_pct >= threshold) {
      quadrant = 'TOP_RIGHT';
      owner = 'COLLAPSE_READY';
      quadrant_label = 'Solid — Ready to Collapse';
    } else if (x_alignment_pct >= threshold && y_rigor_pct < threshold) {
      quadrant = 'BOTTOM_RIGHT';
      owner = 'PENNY';
      quadrant_label = 'Penny Turn (Fix Logic / I/O)';
    } else if (x_alignment_pct < threshold && y_rigor_pct >= threshold) {
      quadrant = 'TOP_LEFT';
      owner = 'HUMAN';
      quadrant_label = 'Human Turn (Clarify Intent / Grounding)';
    }

    const metricEntries = [
      { key: 'semantic_fidelity_pct', label: 'Semantic Fidelity', value: semantic_fidelity_pct, action: 'Human clarifies Intention or compares STE Explainer back-translation.' },
      { key: 'formal_proof_health_pct', label: 'Formal Proof Health', value: formal_proof_health_pct, action: 'Penny reads STE Explainer and revises Formal STE until Lean 4 passes.' },
      { key: 'input_binding_pct', label: 'Input Binding', value: input_binding_pct, action: 'Supply missing unbound_ifs inputs or wire an upstream producer room.' },
      { key: 'output_conformance_pct', label: 'Output Conformance', value: output_conformance_pct, action: 'Tighten STE output spec, verify artifact conformance, or link downstream consumer.' },
      { key: 'constraint_grounding_pct', label: 'Constraint Grounding', value: constraint_grounding_pct, action: 'Human audits rules missing reasons or orphaned/stale provenance.' },
      { key: 'goal_gravity_pct', label: 'Goal Gravity', value: goal_gravity_pct, action: 'Re-anchor node_goal to project core_goal or defer tangent to a side Room.' }
    ];
    const lowest_metric = metricEntries.slice().sort((a, b) => a.value - b.value)[0];

    // Belief Persistence % & Entropy %
    const supersededHypCount = Array.isArray(room.abductive_hypotheses)
      ? room.abductive_hypotheses.filter(h => h && h.status === 'SUPERSEDED').length
      : 0;
    const supersedesTargetingRoom = edges.filter(e => e && e.type === 'SUPERSEDES' && e.status === 'approved' && e.target_id === room.id).length;
    const retiredOrOrphanRules = (Array.isArray(room.rules) ? room.rules.filter(r => r && (r.status === 'retired' || r.status === 'orphaned')).length : 0) + orphanRuleIds.size;
    let beliefRaw = String(room.belief || room.reason || '').trim() ? 100 : 0;
    beliefRaw -= (activeContradicts.length * 25);
    beliefRaw -= ((supersededHypCount + supersedesTargetingRoom) * 15);
    beliefRaw -= (retiredOrOrphanRules * 10);
    const belief_persistence_pct = clampPct(beliefRaw);

    const vals = metricEntries.map(m => m.value);
    const spread = Math.max(...vals) - Math.min(...vals);
    const entropy_pct = clampPct(0.5 * spread + 0.5 * (100 - Math.min(x_alignment_pct, y_rigor_pct, belief_persistence_pct)));

    // Extended Emotion Pillar Percentages (0..100, 100% deterministic)
    const depGraphs = opts._depGraphs || buildProjectDependencyGraphs(state, null, room.project_id || opts.project_id);
    const scopedCount = depGraphs.scopedIds.size;
    const downstreamSet = depGraphs.downstreamTransitive.get(room.id) || new Set();
    const upstreamSet = depGraphs.upstreamDirect.get(room.id) || new Set();

    const blast_radius_pct = scopedCount <= 1 ? 0 : clampPct((downstreamSet.size / (scopedCount - 1)) * 100);

    const parseTsMs = (val) => {
      const n = Date.parse(String(val || ''));
      return Number.isFinite(n) ? n : NaN;
    };
    const isRoomReadyOrVerified = (uRoom) => {
      if (!uRoom) return false;
      if (uRoom.state === 'VERIFIED_COLLAPSED') return true;
      const ulv = uRoom.lean_verification;
      return Boolean(ulv && ulv.status === 'VERIFIED' && ulv.backend === 'lean4' && Number(ulv.exit_code) === 0);
    };
    const roomModStr = String(room.modified_at || room.updated_at || '');
    const roomModMs = parseTsMs(roomModStr);

    let upstream_readiness_pct = 100;
    let upstream_freshness_pct = 100;
    if (upstreamSet.size > 0) {
      let readyCount = 0;
      let freshCount = 0;
      for (const uid of upstreamSet) {
        const uRoom = rooms[uid];
        if (!uRoom) continue;
        if (isRoomReadyOrVerified(uRoom)) readyCount++;
        const uModStr = String(uRoom.modified_at || uRoom.updated_at || '');
        const uModMs = parseTsMs(uModStr);
        const isFresh = (Number.isFinite(uModMs) && Number.isFinite(roomModMs))
          ? (uModMs <= roomModMs)
          : (uModStr <= roomModStr);
        if (isFresh) freshCount++;
      }
      upstream_readiness_pct = clampPct((readyCount / upstreamSet.size) * 100);
      upstream_freshness_pct = clampPct((freshCount / upstreamSet.size) * 100);
    }

    const auditHist = Array.isArray(room.audit_history) ? room.audit_history : [];
    const humanEntries = auditHist.length > 0
      ? auditHist.filter(a => a && String(a.modified_by || '').trim().toLowerCase() === 'human').length
      : (String(room.modified_by || '').trim().toLowerCase() === 'human' ? 1 : 0);
    const humanDenom = auditHist.length > 0 ? auditHist.length : 1;
    const human_signoff_pct = clampPct((humanEntries / humanDenom) * 100);

    const convergence_pct = clampPct(100 - spread);

    const activeHyps = Array.isArray(room.abductive_hypotheses)
      ? room.abductive_hypotheses.filter(h => h && h.status === 'ACTIVE').length
      : 0;
    const confirmedHyps = Array.isArray(room.abductive_hypotheses)
      ? room.abductive_hypotheses.filter(h => h && h.status === 'CONFIRMED').length
      : 0;
    const uncDenom = activeRules.length + confirmedHyps + activeHyps;
    const abductive_uncertainty_pct = uncDenom === 0 ? 0 : clampPct((activeHyps / uncDenom) * 100);

    const supersedesAudits = auditHist.filter(a => a && String(a.action || '').toUpperCase() === 'SUPERSEDES').length;
    const churn_pct = clampPct(((auditHist.length + 2 * (supersedesAudits + supersededHypCount)) / 10) * 100);

    const tokEst = Number.isFinite(Number(room.token_est)) && Number(room.token_est) > 0
      ? Number(room.token_est)
      : estimateTokens(room.body || '');
    const split_pressure_pct = clampPct((tokEst / ROOM_SPLIT_TOKEN_THRESHOLD) * 100);

    let build_readiness_pct = 0;
    if (room.room_role === 'architecture') {
      const childLeaves = (Array.isArray(room.child_room_ids) ? room.child_room_ids : [])
        .map(cid => rooms[cid])
        .filter(cr => cr && cr.state !== 'STALE');
      if (childLeaves.length > 0) {
        const readyLeaves = childLeaves.filter(cr => {
          const hasCode = Boolean(cr.output_artifact && String(cr.output_artifact.code || '').trim());
          return hasCode && isRoomReadyOrVerified(cr);
        }).length;
        build_readiness_pct = clampPct((readyLeaves / childLeaves.length) * 100);
      } else {
        const hasCode = Boolean(art && String(art.code || '').trim());
        const reqList = (art && Array.isArray(art.requires)) ? art.requires : [];
        const allReqValid = reqList.every(rq => rq && rq.from_room_id && rooms[rq.from_room_id] && rooms[rq.from_room_id].state !== 'STALE');
        const c1 = hasCode ? 25 : 0;
        const c2 = (artVerified || certOk || room.state === 'VERIFIED_COLLAPSED') ? 25 : 0;
        const c3 = allReqValid ? 25 : 0;
        const c4 = formal_proof_health_pct === 100 ? 25 : 0;
        build_readiness_pct = c1 + c2 + c3 + c4;
      }
    } else {
      const hasCode = Boolean(art && String(art.code || '').trim());
      const reqList = (art && Array.isArray(art.requires)) ? art.requires : [];
      const allReqValid = reqList.every(rq => rq && rq.from_room_id && rooms[rq.from_room_id] && rooms[rq.from_room_id].state !== 'STALE');
      const c1 = hasCode ? 25 : 0;
      const c2 = (artVerified || certOk || room.state === 'VERIFIED_COLLAPSED') ? 25 : 0;
      const c3 = allReqValid ? 25 : 0;
      const c4 = formal_proof_health_pct === 100 ? 25 : 0;
      build_readiness_pct = c1 + c2 + c3 + c4;
    }

    const extended_metrics = {
      blast_radius_pct,
      upstream_readiness_pct,
      upstream_freshness_pct,
      human_signoff_pct,
      convergence_pct,
      abductive_uncertainty_pct,
      churn_pct,
      split_pressure_pct,
      build_readiness_pct
    };

    return {
      room_id: room.id,
      project_id: room.project_id || '',
      title: room.title,
      state: room.state,
      node_goal: room.node_goal || '',
      intention: room.intention || '',
      belief: room.belief || '',
      origin_pointer: room.origin_pointer ? cloneJson(room.origin_pointer) : null,
      origin_pointer_label: formatOriginPointerLabel(room.origin_pointer, room.derived_from_id),
      origin_user_verbatim: room.origin_user_verbatim || '',
      origin_ai_response: room.origin_ai_response || '',
      grounding_status: room.grounding_status || 'PROBATION',
      salience_base: Number.isFinite(Number(room.salience_base)) ? Number(room.salience_base) : 0.5,
      salience_pct: Math.round((Number.isFinite(Number(room.salience_base)) ? Number(room.salience_base) : 0.5) * 100),
      room_chat_count: (Array.isArray(state && state.messages) ? state.messages.filter(m => m && m.room_id === room.id).length : 0),
      modified_at: room.modified_at || room.updated_at || '',
      modified_by: room.modified_by || 'system',
      active_hypotheses_count: activeHyps,
      superseded_hypotheses_count: supersededHypCount,
      metrics: {
        semantic_fidelity_pct,
        formal_proof_health_pct,
        input_binding_pct,
        output_conformance_pct,
        constraint_grounding_pct,
        goal_gravity_pct
      },
      extended_metrics,
      blast_radius_pct,
      upstream_readiness_pct,
      upstream_freshness_pct,
      human_signoff_pct,
      convergence_pct,
      abductive_uncertainty_pct,
      churn_pct,
      split_pressure_pct,
      build_readiness_pct,
      x_alignment_pct,
      y_rigor_pct,
      quadrant,
      owner,
      quadrant_label,
      lowest_metric,
      belief_persistence_pct,
      entropy_pct
    };
  }

  function buildProjectDependencyGraphs(state, scopedRoomsOpt, projectIdOpt) {
    const rooms = getRoomsMap(state);
    const scope = getProjectScope(state, projectIdOpt);
    const scopedRooms = Array.isArray(scopedRoomsOpt)
      ? scopedRoomsOpt
      : Object.values(rooms).filter(r => r && r.kind !== 'method' && r.id !== 'room-general' && r.state !== 'STALE' && (scope.is_all || scope.room_ids.has(r.id)));
    const scopedIds = new Set(scopedRooms.map(r => r.id));
    const upstreamDirect = new Map();
    const downstreamDirect = new Map();
    const structuralParents = new Map();
    for (const r of scopedRooms) {
      upstreamDirect.set(r.id, new Set());
      downstreamDirect.set(r.id, new Set());
      structuralParents.set(r.id, new Set());
    }
    const addEdge = (u, v, isStructural = false) => {
      if (!u || !v || u === v || !scopedIds.has(u) || !scopedIds.has(v)) return;
      upstreamDirect.get(v).add(u);
      downstreamDirect.get(u).add(v);
      if (isStructural) structuralParents.get(v).add(u);
    };
    for (const r of scopedRooms) {
      if (r.parent_room_id) addEdge(r.parent_room_id, r.id, true);
      if (r.derived_from_id) addEdge(r.derived_from_id, r.id, true);
      const reqs = r.output_artifact && Array.isArray(r.output_artifact.requires) ? r.output_artifact.requires : [];
      for (const rq of reqs) {
        if (rq && rq.from_room_id) addEdge(rq.from_room_id, r.id, true);
      }
    }
    for (const e of state.edges || []) {
      if (!e || e.status !== 'approved') continue;
      if (e.type === 'DERIVED_FROM') addEdge(e.target_id, e.source_id, true);
    }
    const isDownstreamOf = (candidateId, ancestorId) => {
      if (!candidateId || !ancestorId || candidateId === ancestorId) return false;
      const seen = new Set();
      const stack = Array.from(downstreamDirect.get(ancestorId) || []);
      while (stack.length) {
        const cur = stack.pop();
        if (cur === candidateId) return true;
        if (seen.has(cur)) continue;
        seen.add(cur);
        const nx = downstreamDirect.get(cur);
        if (nx) {
          for (const n of nx) {
            if (!seen.has(n)) stack.push(n);
          }
        }
      }
      return false;
    };
    for (const e of state.edges || []) {
      if (!e || e.status !== 'approved') continue;
      if (e.type === 'SUPPORTS' || e.type === 'BRIDGES_TO') {
        const src = e.source_id;
        const dst = e.target_id;
        if (!scopedIds.has(src) || !scopedIds.has(dst)) continue;
        // Skip child -> structural ancestor back-edges (e.g., from add_reason_backed_rule) so cycles cannot falsely poison freshness or blast radius
        if ((structuralParents.get(src) && structuralParents.get(src).has(dst)) || isDownstreamOf(src, dst)) continue;
        addEdge(src, dst, false);
      }
    }
    const downstreamTransitive = new Map();
    for (const r of scopedRooms) {
      const visited = new Set();
      const stack = Array.from(downstreamDirect.get(r.id) || []);
      while (stack.length) {
        const cur = stack.pop();
        if (cur === r.id || visited.has(cur)) continue;
        visited.add(cur);
        const nexts = downstreamDirect.get(cur);
        if (nexts) {
          for (const nx of nexts) {
            if (!visited.has(nx)) stack.push(nx);
          }
        }
      }
      downstreamTransitive.set(r.id, visited);
    }
    return { scopedIds, upstreamDirect, downstreamDirect, downstreamTransitive };
  }

  const EMOTION_LENS_PREDICATES = {
    penny_ready: (it) => it.owner === 'PENNY' && it.upstream_readiness_pct === 100,
    needs_human: (it) => it.human_signoff_pct === 0 || it.convergence_pct < 50,
    silently_outdated: (it) => it.upstream_freshness_pct < 100,
    spinning_wheels: (it) => it.churn_pct >= 60 && it.metrics.formal_proof_health_pct < 100,
    unproven_core: (it) => it.blast_radius_pct >= 40 && it.abductive_uncertainty_pct > 30
  };

  const EMOTION_LENS_DEFAULT_SORT = {
    penny_ready: 'blast_desc',
    needs_human: 'blast_desc',
    silently_outdated: 'freshness_asc',
    spinning_wheels: 'churn_desc',
    unproven_core: 'blast_desc'
  };

  function computeProjectDiagnostics(rawState, opts = {}) {
    return filterAndArrangeFocus(rawState, opts);
  }

  function filterAndArrangeFocus(rawState, filters = {}) {
    const state = (rawState && rawState.rooms && !Array.isArray(rawState.rooms))
      ? rawState
      : ensureConsoleState(rawState);
    const rooms = getRoomsMap(state);
    const scope = getProjectScope(state, filters.project_id);
    const includeStale = Boolean(filters.include_stale);
    const auditCache = audit_reason_provenance(state, { project_id: scope.project_id });
    const proj = (scope.project_id !== 'all' && state.projects && state.projects[scope.project_id]) ? state.projects[scope.project_id] : null;
    const core_goal = proj ? String(proj.core_goal || proj.description || proj.title || '') : '';

    const scopedActiveRooms = Object.values(rooms).filter(r =>
      r && r.kind !== 'method' && r.id !== 'room-general' && r.state !== 'STALE' && (scope.is_all || scope.room_ids.has(r.id))
    );
    const depGraphs = buildProjectDependencyGraphs(state, scopedActiveRooms, scope.project_id);

    const allItems = [];
    for (const r of Object.values(rooms)) {
      if (!r || r.kind === 'method' || r.id === 'room-general') continue;
      if (!includeStale && r.state === 'STALE') continue;
      if (!scope.is_all && !scope.room_ids.has(r.id)) continue;
      const diag = computeRoomDiagnostics(state, r, { _auditCache: auditCache, _depGraphs: depGraphs, core_goal });
      if (!diag) continue;
      const urg = computeRoomUrgency(state, r, null, { project_id: scope.project_id });
      diag.urgency_score = urg ? Number(urg.score || 0) : 0;
      allItems.push(diag);
    }

    const quadCounts = { TOP_RIGHT: 0, BOTTOM_RIGHT: 0, TOP_LEFT: 0, BOTTOM_LEFT: 0 };
    const lens_counts = {
      penny_ready: 0,
      needs_human: 0,
      silently_outdated: 0,
      spinning_wheels: 0,
      unproven_core: 0
    };
    let sumX = 0, sumY = 0, sumEnt = 0, sumBel = 0, highEntropyCount = 0;
    for (const it of allItems) {
      if (quadCounts[it.quadrant] !== undefined) quadCounts[it.quadrant]++;
      sumX += it.x_alignment_pct;
      sumY += it.y_rigor_pct;
      sumEnt += it.entropy_pct;
      sumBel += it.belief_persistence_pct;
      if (it.entropy_pct >= 45) highEntropyCount++;
      for (const [lk, pred] of Object.entries(EMOTION_LENS_PREDICATES)) {
        if (pred(it)) lens_counts[lk]++;
      }
    }
    const total = allItems.length;
    const summary = {
      total,
      quadrants: quadCounts,
      lens_counts,
      avg_x: total ? Math.round(sumX / total) : 0,
      avg_y: total ? Math.round(sumY / total) : 0,
      avg_entropy: total ? Math.round(sumEnt / total) : 0,
      avg_belief_persistence: total ? Math.round(sumBel / total) : 0,
      high_entropy_count: highEntropyCount
    };

    // Deterministic filtering
    let items = allItems.slice();
    const lensKey = String(filters.lens || 'ALL').trim().toLowerCase();
    if (lensKey && lensKey !== 'all' && EMOTION_LENS_PREDICATES[lensKey]) {
      items = items.filter(EMOTION_LENS_PREDICATES[lensKey]);
    }
    const qFilter = String(filters.quadrant || 'ALL').trim().toUpperCase();
    if (qFilter && qFilter !== 'ALL') {
      items = items.filter(it => it.quadrant === qFilter);
    }
    const oFilter = String(filters.owner || 'ALL').trim().toUpperCase();
    if (oFilter && oFilter !== 'ALL') {
      items = items.filter(it => it.owner === oFilter);
    }
    if (filters.min_entropy !== undefined && filters.min_entropy !== null && filters.min_entropy !== '') {
      const minEnt = Number(filters.min_entropy);
      if (Number.isFinite(minEnt)) items = items.filter(it => it.entropy_pct >= minEnt);
    }
    if (filters.max_metric && typeof filters.max_metric === 'object' && filters.max_metric.metric) {
      const mk = String(filters.max_metric.metric);
      const thr = Number(filters.max_metric.threshold);
      if (Number.isFinite(thr)) {
        items = items.filter(it => {
          const val = (it.metrics && it.metrics[mk] !== undefined)
            ? it.metrics[mk]
            : (it.extended_metrics && it.extended_metrics[mk] !== undefined ? it.extended_metrics[mk] : undefined);
          return val !== undefined && Number(val) <= thr;
        });
      }
    }
    const search = String(filters.search || '').trim().toLowerCase();
    if (search) {
      items = items.filter(it =>
        String(it.title || '').toLowerCase().includes(search) ||
        String(it.room_id || '').toLowerCase().includes(search) ||
        String(it.intention || '').toLowerCase().includes(search) ||
        String(it.belief || '').toLowerCase().includes(search) ||
        String(it.modified_by || '').toLowerCase().includes(search)
      );
    }

    // Deterministic sorting
    const QUAD_PRIO = { BOTTOM_RIGHT: 0, TOP_LEFT: 1, BOTTOM_LEFT: 2, TOP_RIGHT: 3 };
    const rawSort = String(filters.sort_by || '').trim().toLowerCase();
    const sortBy = (rawSort && rawSort !== 'focus_priority')
      ? rawSort
      : ((lensKey && EMOTION_LENS_DEFAULT_SORT[lensKey]) ? EMOTION_LENS_DEFAULT_SORT[lensKey] : 'focus_priority');
    items.sort((a, b) => {
      if (sortBy === 'entropy_desc') {
        if (b.entropy_pct !== a.entropy_pct) return b.entropy_pct - a.entropy_pct;
      } else if (sortBy === 'rigor_asc') {
        if (a.y_rigor_pct !== b.y_rigor_pct) return a.y_rigor_pct - b.y_rigor_pct;
      } else if (sortBy === 'alignment_asc') {
        if (a.x_alignment_pct !== b.x_alignment_pct) return a.x_alignment_pct - b.x_alignment_pct;
      } else if (sortBy === 'belief_asc') {
        if (a.belief_persistence_pct !== b.belief_persistence_pct) return a.belief_persistence_pct - b.belief_persistence_pct;
      } else if (sortBy === 'modified_desc') {
        const cmp = String(b.modified_at || '').localeCompare(String(a.modified_at || ''));
        if (cmp !== 0) return cmp;
      } else if (sortBy === 'blast_desc') {
        if (b.blast_radius_pct !== a.blast_radius_pct) return b.blast_radius_pct - a.blast_radius_pct;
        if (b.entropy_pct !== a.entropy_pct) return b.entropy_pct - a.entropy_pct;
      } else if (sortBy === 'freshness_asc') {
        if (a.upstream_freshness_pct !== b.upstream_freshness_pct) return a.upstream_freshness_pct - b.upstream_freshness_pct;
        if (b.blast_radius_pct !== a.blast_radius_pct) return b.blast_radius_pct - a.blast_radius_pct;
      } else if (sortBy === 'human_asc') {
        if (a.human_signoff_pct !== b.human_signoff_pct) return a.human_signoff_pct - b.human_signoff_pct;
        if (b.blast_radius_pct !== a.blast_radius_pct) return b.blast_radius_pct - a.blast_radius_pct;
      } else if (sortBy === 'churn_desc') {
        if (b.churn_pct !== a.churn_pct) return b.churn_pct - a.churn_pct;
      } else if (sortBy === 'convergence_asc') {
        if (a.convergence_pct !== b.convergence_pct) return a.convergence_pct - b.convergence_pct;
      } else if (sortBy === 'uncertainty_desc') {
        if (b.abductive_uncertainty_pct !== a.abductive_uncertainty_pct) return b.abductive_uncertainty_pct - a.abductive_uncertainty_pct;
      } else if (sortBy === 'build_asc') {
        if (a.build_readiness_pct !== b.build_readiness_pct) return a.build_readiness_pct - b.build_readiness_pct;
      } else {
        // focus_priority
        const aHi = a.urgency_score >= 7 ? a.urgency_score : 0;
        const bHi = b.urgency_score >= 7 ? b.urgency_score : 0;
        if (bHi !== aHi) return bHi - aHi;
        const qa = QUAD_PRIO[a.quadrant] !== undefined ? QUAD_PRIO[a.quadrant] : 9;
        const qb = QUAD_PRIO[b.quadrant] !== undefined ? QUAD_PRIO[b.quadrant] : 9;
        if (qa !== qb) return qa - qb;
        if (b.entropy_pct !== a.entropy_pct) return b.entropy_pct - a.entropy_pct;
        const ma = Math.min(a.x_alignment_pct, a.y_rigor_pct);
        const mb = Math.min(b.x_alignment_pct, b.y_rigor_pct);
        if (ma !== mb) return ma - mb;
      }
      return String(a.room_id || '').localeCompare(String(b.room_id || ''));
    });

    return {
      ok: true,
      project_id: scope.project_id,
      core_goal,
      summary,
      items
    };
  }

  function formatDiagnosticsView(rawState, filters = {}) {
    const rep = filterAndArrangeFocus(rawState, filters);
    const s = rep.summary;
    const lc = s.lens_counts || {};
    const lines = [
      `6-Metric Emotion Comparator & Focus Filter (${rep.project_id})`,
      `Totals: ${s.total} room(s) · Solid(TR)=${s.quadrants.TOP_RIGHT} · Penny(BR)=${s.quadrants.BOTTOM_RIGHT} · Human(TL)=${s.quadrants.TOP_LEFT} · Zone(BL)=${s.quadrants.BOTTOM_LEFT}`,
      `Lenses: PennyReady=${lc.penny_ready || 0} · NeedsHuman=${lc.needs_human || 0} · SilentlyOutdated=${lc.silently_outdated || 0} · Spinning=${lc.spinning_wheels || 0} · UnprovenCore=${lc.unproven_core || 0}`,
      `Averages: X(Align)=${s.avg_x}% · Y(Rigor)=${s.avg_y}% · Belief=${s.avg_belief_persistence}% · Entropy=${s.avg_entropy}% (High>=45: ${s.high_entropy_count})`
    ];
    if (!rep.items.length) {
      lines.push('• No rooms match the active diagnostic filters.');
      return lines.join('\n');
    }
    lines.push('');
    for (const it of rep.items.slice(0, 12)) {
      const m = it.metrics;
      lines.push(
        `• [${it.owner} | ${it.quadrant} | X=${it.x_alignment_pct}% Y=${it.y_rigor_pct}% | Ent=${it.entropy_pct}% | Bel=${it.belief_persistence_pct}% | Blast=${it.blast_radius_pct}% UpRdy=${it.upstream_readiness_pct}% Fresh=${it.upstream_freshness_pct}% Human=${it.human_signoff_pct}%] ${it.title} — ` +
        `Sem:${m.semantic_fidelity_pct} Lean:${m.formal_proof_health_pct} In:${m.input_binding_pct} Out:${m.output_conformance_pct} Gnd:${m.constraint_grounding_pct} Goal:${m.goal_gravity_pct} | by:${it.modified_by}`
      );
    }
    return lines.join('\n');
  }

  function ground_room_provenance(state, roomId, opts = {}) {
    const rooms = getRoomsMap(state);
    const target = rooms[roomId || state.active_room_id];
    if (!target) {
      return makeEngineError(ERROR_CODES.ERR_ROOM_NOT_FOUND, `Room "${roomId}" not found.`);
    }
    if (target.state === 'STALE') {
      return makeEngineError(ERROR_CODES.ERR_INV3_STALE_ROOM, `INV_3: Cannot ground STALE room "${target.id}".`);
    }
    const ts = nowIso();
    if (opts && opts.origin_pointer !== undefined) {
      target.origin_pointer = normalizeOriginPointer(opts.origin_pointer, target.derived_from_id || target.parent_room_id, ts);
    } else if (opts && (opts.origin_chat_seq !== undefined || opts.origin_tool_name !== undefined || opts.origin_relation !== undefined)) {
      target.origin_pointer = normalizeOriginPointer(Object.assign({}, target.origin_pointer || {}, {
        relation: opts.origin_relation !== undefined ? opts.origin_relation : (target.origin_pointer && target.origin_pointer.relation),
        chat_seq: opts.origin_chat_seq !== undefined ? opts.origin_chat_seq : (target.origin_pointer && target.origin_pointer.chat_seq),
        message_id: opts.origin_message_id !== undefined ? opts.origin_message_id : (target.origin_pointer && target.origin_pointer.message_id),
        tool_name: opts.origin_tool_name !== undefined ? opts.origin_tool_name : (target.origin_pointer && target.origin_pointer.tool_name),
        captured_at: ts
      }), target.derived_from_id || target.parent_room_id, ts);
    }
    if (opts && opts.origin_user_verbatim !== undefined) {
      target.origin_user_verbatim = String(opts.origin_user_verbatim || '').trim();
    }
    if (opts && opts.origin_ai_response !== undefined) {
      target.origin_ai_response = String(opts.origin_ai_response || '').trim();
    }

    const groundingCheck = evaluateWritePathGrounding(Object.assign({}, target, { grounding_status: 'PROBATION' }));
    if (opts && opts.human_approved === true) {
      target.grounding_status = target.state === 'VERIFIED_COLLAPSED' ? 'VERIFIED_GROUNDED' : 'GROUNDED';
      const unlockedSal = Number.isFinite(Number(opts.salience_base)) ? Number(opts.salience_base) : GROUNDED_SALIENCE_DEFAULT;
      target.salience_base = Math.max(Number(target.salience_base) || 0, unlockedSal);
    } else if (groundingCheck.grounded) {
      target.grounding_status = target.state === 'VERIFIED_COLLAPSED' ? 'VERIFIED_GROUNDED' : 'GROUNDED';
      const unlockedSal = Number.isFinite(Number(opts && opts.salience_base)) ? Number(opts.salience_base) : GROUNDED_SALIENCE_DEFAULT;
      target.salience_base = Math.max(Number(target.salience_base) || 0, unlockedSal);
    } else {
      target.grounding_status = 'PROBATION';
      target.salience_base = Math.min(PROBATION_SALIENCE_CAP, Number(target.salience_base) || PROBATION_SALIENCE_CAP);
    }

    appendRoomAudit(target, {
      modified_by: (opts && opts.modified_by) || (opts && opts.human_approved ? 'human' : 'grounding_check'),
      action: 'ground_room_provenance',
      field: 'grounding_status',
      summary: `Grounding -> ${target.grounding_status} (sal=${target.salience_base.toFixed(2)}, overlap=${groundingCheck.overlap_pct}%)`,
      ts
    });
    target.updated_at = ts;
    target.yaml_spec = renderRoomYamlSpec(target);
    state.updated_at = ts;
    appendTraceEntry(state, {
      kind: 'ground_room_provenance',
      ok: true,
      code: 'OK',
      summary: `Room "${target.title}" grounding=${target.grounding_status} (sal=${target.salience_base.toFixed(2)})`,
      active_room_id: state.active_room_id,
      details: { room_id: target.id, grounding_status: target.grounding_status, overlap_pct: groundingCheck.overlap_pct }
    });
    return {
      ok: true,
      room_id: target.id,
      grounding_status: target.grounding_status,
      salience_base: target.salience_base,
      grounding_check: groundingCheck,
      origin_pointer: target.origin_pointer ? cloneJson(target.origin_pointer) : null,
      origin_pointer_label: formatOriginPointerLabel(target.origin_pointer, target.derived_from_id)
    };
  }

  function pull_room_chat_history(state, opts = {}) {
    const rooms = getRoomsMap(state);
    const rawRoomId = (opts && opts.room_id !== undefined && opts.room_id !== null)
      ? String(opts.room_id).trim()
      : '';
    const filterRoomId = rawRoomId || String((state && state.active_room_id) || 'room-general');
    const isAll = filterRoomId.toLowerCase() === 'all';
    if (!isAll && !rooms[filterRoomId]) {
      return makeEngineError(ERROR_CODES.ERR_ROOM_NOT_FOUND, `Room "${filterRoomId}" not found.`);
    }
    const floorSeq = Math.max(0, Number(state && state.context_floor_seq) || 0);
    const includeCleared = !(opts && opts.include_cleared === false);
    const onlyCleared = Boolean(opts && opts.only_cleared === true);
    const roleFilter = (opts && opts.role) ? String(opts.role).trim().toLowerCase() : '';
    const searchNeedle = (opts && opts.search) ? String(opts.search).trim().toLowerCase() : '';
    const hasAround = opts && opts.around_seq !== undefined && opts.around_seq !== null && Number.isFinite(Number(opts.around_seq)) && Number(opts.around_seq) > 0;
    const aroundSeq = hasAround ? Math.floor(Number(opts.around_seq)) : null;
    const windowSize = (opts && Number.isFinite(Number(opts.window)) && Number(opts.window) >= 0) ? Math.floor(Number(opts.window)) : 5;
    const limit = Math.max(1, Math.min(500, Number.isFinite(Number(opts && opts.limit)) ? Math.floor(Number(opts.limit)) : 100));

    const allMsgs = Array.isArray(state && state.messages) ? state.messages : [];
    const roomMsgs = isAll ? allMsgs.slice() : allMsgs.filter(m => m && m.room_id === filterRoomId);
    let clearedCount = 0;
    let activeCount = 0;
    for (const m of roomMsgs) {
      if (Number(m.seq || 0) <= floorSeq) clearedCount++;
      else activeCount++;
    }

    let filtered = roomMsgs.filter((m) => {
      const seq = Number(m.seq || 0);
      const isCleared = seq <= floorSeq;
      if (onlyCleared && !isCleared) return false;
      if (!includeCleared && isCleared) return false;
      if (roleFilter && String(m.role || '').toLowerCase() !== roleFilter) return false;
      if (aroundSeq !== null && Math.abs(seq - aroundSeq) > windowSize) return false;
      if (searchNeedle && !String(m.text || '').toLowerCase().includes(searchNeedle)) return false;
      return true;
    });

    if (filtered.length > limit) {
      filtered = aroundSeq !== null
        ? filtered.slice(0, limit)
        : filtered.slice(-limit);
    }

    return {
      ok: true,
      room_id: filterRoomId,
      context_floor_seq: floorSeq,
      total_in_room: roomMsgs.length,
      cleared_count: clearedCount,
      active_count: activeCount,
      clear_epochs: Array.isArray(state && state.chat_clear_history) ? state.chat_clear_history.slice(-20) : [],
      messages: filtered.map(m => Object.assign({}, m, { is_cleared: Number(m.seq || 0) <= floorSeq }))
    };
  }

  const _SEARCH_INDEX_CACHE = new WeakMap();

  function tokenizeForSearchIndex(text) {
    const str = String(text || '').toLowerCase();
    if (!str) return [];
    const parts = str.replace(/[^a-z0-9_]+/g, ' ').split(/\s+/);
    const out = [];
    for (let i = 0; i < parts.length; i++) {
      if (parts[i]) out.push(parts[i]);
    }
    return out;
  }

  function addRoomTextTokensToPostings(postings, roomId, text) {
    const toks = tokenizeForSearchIndex(text);
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];
      let set = postings.get(t);
      if (!set) {
        set = new Set();
        postings.set(t, set);
      }
      set.add(roomId);
    }
  }

  function computeSearchIndexSignature(state, rooms) {
    const roomKeys = Object.keys(rooms);
    const roomCount = roomKeys.length;
    const msgs = Array.isArray(state.messages) ? state.messages : [];
    const msgCount = msgs.length;
    const firstKey = roomCount > 0 ? roomKeys[0] : '';
    const lastKey = roomCount > 0 ? roomKeys[roomCount - 1] : '';
    const firstMod = firstKey && rooms[firstKey] ? `${rooms[firstKey].state || ''}:${rooms[firstKey].updated_at || rooms[firstKey].modified_at || ''}` : '';
    const lastMod = lastKey && rooms[lastKey] ? `${rooms[lastKey].state || ''}:${rooms[lastKey].updated_at || rooms[lastKey].modified_at || ''}` : '';
    const lastMsgSeq = msgCount > 0 && msgs[msgCount - 1] ? String(msgs[msgCount - 1].seq || '') : '';
    return `${roomCount}|${msgCount}|${state.updated_at || ''}|${firstKey}:${firstMod}|${lastKey}:${lastMod}|${lastMsgSeq}`;
  }

  function getOrBuildSearchIndex(state, rooms) {
    const sig = computeSearchIndexSignature(state, rooms);
    const cached = _SEARCH_INDEX_CACHE.get(state);
    if (cached && cached.roomsRef === rooms && cached.sig === sig) {
      return cached;
    }
    const postings = new Map();
    const msgsByRoom = new Map();
    const roomEntries = Object.values(rooms);
    for (let i = 0; i < roomEntries.length; i++) {
      const room = roomEntries[i];
      if (!room || !room.id) continue;
      const lc = room.logic_contract || {};
      const ruleText = Array.isArray(room.rules) ? room.rules.map(r => (r && r.directive) || '').join(' ') : '';
      const lcText = [
        ...(Array.isArray(lc.if_inputs) ? lc.if_inputs : []),
        lc.do_action || '',
        ...(Array.isArray(lc.then_outputs) ? lc.then_outputs : [])
      ].join(' ');
      const premText = Array.isArray(room.premises) ? room.premises.join(' ') : '';
      const full = [
        room.id,
        room.title || '',
        room.subject || '',
        room.node_goal || '',
        room.ste_spec || '',
        ruleText,
        lcText,
        room.reason || '',
        room.intention || '',
        room.belief || '',
        premText,
        room.body || '',
        room.origin_user_verbatim || '',
        room.origin_ai_response || ''
      ].join(' ');
      addRoomTextTokensToPostings(postings, room.id, full);
    }
    const msgs = Array.isArray(state.messages) ? state.messages : [];
    for (let i = 0; i < msgs.length; i++) {
      const m = msgs[i];
      if (!m || !m.room_id) continue;
      let arr = msgsByRoom.get(m.room_id);
      if (!arr) {
        arr = [];
        msgsByRoom.set(m.room_id, arr);
      }
      arr.push(m);
      if (m.text) addRoomTextTokensToPostings(postings, m.room_id, m.text);
    }
    const entry = {
      roomsRef: rooms,
      sig,
      postings,
      msgsByRoom,
      vocab: Array.from(postings.keys())
    };
    _SEARCH_INDEX_CACHE.set(state, entry);
    return entry;
  }

  function search_rooms(rawState, opts = {}) {
    const state = (rawState && rawState.rooms && !Array.isArray(rawState.rooms))
      ? rawState
      : ensureConsoleState(rawState);
    const rooms = getRoomsMap(state);
    const queryRaw = String((opts && (opts.query !== undefined ? opts.query : opts.q)) || '').trim();
    const queryLower = queryRaw.toLowerCase();
    const terms = queryLower
      ? Array.from(new Set(queryLower.replace(/[^a-z0-9_]+/g, ' ').split(/\s+/).filter(Boolean)))
      : [];
    const includeStale = Boolean(opts && opts.include_stale === true);
    const includeChat = !(opts && opts.include_chat === false);
    const includeMethods = Boolean(opts && opts.include_methods === true);
    const statesFilter = Array.isArray(opts && opts.states)
      ? new Set(opts.states.map(s => String(s || '').trim().toUpperCase()).filter(Boolean))
      : (typeof (opts && opts.states) === 'string' && opts.states.trim()
        ? new Set(opts.states.split(',').map(s => s.trim().toUpperCase()).filter(Boolean))
        : null);
    const groundingFilter = (opts && opts.grounding_status) ? String(opts.grounding_status).trim().toUpperCase() : '';
    const visibilityFilter = (opts && opts.visibility) ? String(opts.visibility).trim().toUpperCase() : '';
    const limit = Math.max(1, Math.min(100, Number.isFinite(Number(opts && opts.limit)) ? Math.floor(Number(opts.limit)) : 15));
    const scope = getProjectScope(state, opts && opts.project_id);

    const searchIndex = getOrBuildSearchIndex(state, rooms);
    const msgsByRoom = searchIndex.msgsByRoom;

    const escapeReg = (s) => String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const termExactRegexes = terms.map(t => ({
      term: t,
      exactRe: new RegExp(`(?:^|[^a-z0-9_])${escapeReg(t)}(?:$|[^a-z0-9_])`)
    }));
    const phraseExactRe = queryLower.length >= 2
      ? new RegExp(`(?:^|[^a-z0-9_])${escapeReg(queryLower)}(?:$|[^a-z0-9_])`)
      : null;

    // Narrow candidate rooms using inverted token index when query has terms
    let candidateRooms;
    let indexedCandidateCount = 0;
    if (!terms.length) {
      candidateRooms = Object.values(rooms);
      indexedCandidateCount = candidateRooms.length;
    } else {
      const candidateIds = new Set();
      for (let i = 0; i < terms.length; i++) {
        const t = terms[i];
        const exactSet = searchIndex.postings.get(t);
        if (exactSet) {
          for (const rid of exactSet) candidateIds.add(rid);
        }
        // Only do partial-substring vocabulary scan for terms length >= 3
        // so short numeric tokens like "88" never match "#884".
        if (t.length >= 3) {
          const vocab = searchIndex.vocab;
          for (let j = 0; j < vocab.length; j++) {
            const vk = vocab[j];
            if (vk !== t && vk.includes(t)) {
              const pSet = searchIndex.postings.get(vk);
              if (pSet) {
                for (const rid of pSet) candidateIds.add(rid);
              }
            }
          }
        }
      }
      candidateRooms = [];
      for (const rid of candidateIds) {
        const rm = rooms[rid];
        if (rm) candidateRooms.push(rm);
      }
      indexedCandidateCount = candidateRooms.length;
    }

    const countHits = (text) => {
      const hay = String(text || '').toLowerCase();
      if (!hay || !terms.length) return { hits: 0, phraseBonus: 0 };
      let hits = 0;
      for (let i = 0; i < termExactRegexes.length; i++) {
        const { term, exactRe } = termExactRegexes[i];
        if (exactRe.test(hay)) {
          hits += 1.0;
        } else if (term.length >= 3 && hay.includes(term)) {
          hits += 0.15;
        }
      }
      let phraseBonus = 0;
      if (phraseExactRe) {
        if (phraseExactRe.test(hay)) phraseBonus = 1.2;
        else if (queryLower.length >= 3 && hay.includes(queryLower)) phraseBonus = 0.5;
      }
      return { hits, phraseBonus };
    };

    const makeSnippet = (candidates) => {
      for (const raw of candidates) {
        const str = String(raw || '').replace(/\s+/g, ' ').trim();
        if (!str) continue;
        const low = str.toLowerCase();
        const idx = queryLower ? low.indexOf(queryLower) : -1;
        const termIdx = idx >= 0 ? idx : terms.map(t => low.indexOf(t)).find(i => i >= 0);
        if (termIdx !== undefined && termIdx >= 0) {
          const start = Math.max(0, termIdx - 50);
          const end = Math.min(str.length, start + 180);
          const prefix = start > 0 ? '…' : '';
          const suffix = end < str.length ? '…' : '';
          return prefix + str.slice(start, end).trim() + suffix;
        }
      }
      for (const raw of candidates) {
        const str = String(raw || '').replace(/\s+/g, ' ').trim();
        if (str) return str.length > 180 ? str.slice(0, 177).trim() + '…' : str;
      }
      return '';
    };

    let scanned = 0;
    const matches = [];
    for (let cIdx = 0; cIdx < candidateRooms.length; cIdx++) {
      const room = candidateRooms[cIdx];
      if (!room) continue;
      if (!scope.is_all && !scope.room_ids.has(room.id)) continue;
      if (room.kind === 'method' && !includeMethods && (!queryLower || !String(room.title || '').toLowerCase().includes(queryLower))) continue;
      if (room.state === 'STALE' && !includeStale) continue;
      if (statesFilter && !statesFilter.has(String(room.state || '').toUpperCase())) continue;
      if (groundingFilter && String(room.grounding_status || '').toUpperCase() !== groundingFilter) continue;
      if (visibilityFilter && String(room.visibility || '').toUpperCase() !== visibilityFilter) continue;
      scanned++;

      const lc = room.logic_contract || {};
      const ruleText = Array.isArray(room.rules) ? room.rules.map(r => (r && r.directive) || '').join(' ') : '';
      const lcText = [
        ...(Array.isArray(lc.if_inputs) ? lc.if_inputs : []),
        lc.do_action || '',
        ...(Array.isArray(lc.then_outputs) ? lc.then_outputs : [])
      ].join(' ');
      const premText = Array.isArray(room.premises) ? room.premises.join(' ') : '';

      let rawScore = 0;
      const matchedFields = [];
      const snippetCandidates = [];
      const matchedUniqueTerms = new Set();
      let exactPhraseMatched = false;

      const recordMatchedTerms = (val) => {
        if (!val || !terms.length) return;
        const hay = String(val).toLowerCase();
        for (let i = 0; i < termExactRegexes.length; i++) {
          const { term, exactRe } = termExactRegexes[i];
          if (exactRe.test(hay)) matchedUniqueTerms.add(term);
        }
        if (phraseExactRe && phraseExactRe.test(hay)) exactPhraseMatched = true;
      };

      const checkField = (name, val, weight, addSnippet) => {
        if (!val || !terms.length) return;
        const { hits, phraseBonus } = countHits(val);
        if (hits > 0 || phraseBonus > 0) {
          rawScore += hits * weight + phraseBonus * weight;
          matchedFields.push(name);
          recordMatchedTerms(val);
          if (addSnippet) snippetCandidates.push(val);
        }
      };

      if (!terms.length) {
        rawScore = 1;
      } else {
        checkField('title', room.title, 5.0, true);
        checkField('subject', room.subject, 3.5, true);
        checkField('node_goal', room.node_goal, 3.5, true);
        checkField('ste_spec', room.ste_spec, 3.0, true);
        checkField('rules', ruleText, 3.0, true);
        checkField('logic_contract', lcText, 3.0, true);
        checkField('room_id', room.id, 2.5, false);
        checkField('reason', room.reason, 2.0, true);
        checkField('intention', room.intention, 2.0, true);
        checkField('belief', room.belief, 2.0, true);
        checkField('premises', premText, 2.0, true);
        checkField('body', room.body, 1.5, true);
        checkField('origin_user_verbatim', room.origin_user_verbatim, 1.5, true);
        checkField('origin_ai_response', room.origin_ai_response, 1.5, true);
      }

      const matchedChatSeqs = [];
      if (includeChat && terms.length) {
        const roomMsgs = msgsByRoom.get(room.id) || [];
        let chatHits = 0;
        for (const m of roomMsgs) {
          const { hits, phraseBonus } = countHits(m.text);
          if (hits > 0 || phraseBonus > 0) {
            chatHits += hits + (phraseBonus > 0 ? 1 : 0);
            recordMatchedTerms(m.text);
            if (matchedChatSeqs.length < 5) matchedChatSeqs.push(Number(m.seq));
            snippetCandidates.push(m.text);
          }
        }
        if (chatHits > 0) {
          rawScore += Math.min(chatHits, 6) * 1.2;
          matchedFields.push('chat_history');
        }
      }

      if (terms.length && rawScore <= 0) continue;
      if (terms.length > 0) {
        const coverage = matchedUniqueTerms.size / terms.length;
        rawScore *= (0.4 + 0.6 * coverage);
        if (terms.length >= 2 && exactPhraseMatched) {
          rawScore += 10.0;
        }
      }
      const sal = Number.isFinite(Number(room.salience_base)) ? Number(room.salience_base) : 0.5;
      const finalScore = Number((rawScore * (0.5 + sal)).toFixed(3));
      const lv = room.lean_verification || null;
      matches.push({
        room_id: room.id,
        project_id: room.project_id || '',
        title: room.title || room.id,
        subject: clampTextTokens(room.subject || '', 40),
        state: room.state || 'DORMANT',
        visibility: room.visibility || 'PRIVATE_TOKENIZED',
        grounding_status: room.grounding_status || 'PROBATION',
        salience_base: sal,
        salience_pct: Math.round(sal * 100),
        origin_pointer_label: formatOriginPointerLabel(room.origin_pointer, room.derived_from_id),
        score: finalScore,
        matched_fields: matchedFields,
        snippet: makeSnippet(snippetCandidates.length ? snippetCandidates : [room.subject, room.reason, room.body]),
        matched_chat_seqs: matchedChatSeqs,
        has_lean_proof: Boolean(lv && lv.status === 'VERIFIED'),
        token_est: Number(room.token_est) || 0
      });
    }

    matches.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.salience_base !== a.salience_base) return b.salience_base - a.salience_base;
      return String(a.title || '').localeCompare(String(b.title || ''));
    });

    return {
      ok: true,
      query: queryRaw,
      project_id: (opts && opts.project_id) || state.active_project_id || 'all',
      include_stale: includeStale,
      include_chat: includeChat,
      scanned_rooms: scanned,
      indexed_candidates: indexedCandidateCount,
      total_matches: matches.length,
      results: matches.slice(0, limit)
    };
  }

  function formatSearchResultsView(searchRes) {
    const res = searchRes && typeof searchRes === 'object' ? searchRes : { results: [] };
    const list = Array.isArray(res.results) ? res.results : [];
    const lines = [
      `Search: "${res.query || '(all)'}" · ${res.total_matches || 0} match(es) across ${res.scanned_rooms || 0} room(s)${res.include_stale ? ' (including STALE)' : ' (STALE hidden)'}`
    ];
    if (!list.length) {
      lines.push('(No matching nodes found. Try broader keywords or include_stale=true.)');
      return lines.join('\n');
    }
    list.forEach((it, idx) => {
      const chatNote = it.matched_chat_seqs && it.matched_chat_seqs.length ? ` · chat #${it.matched_chat_seqs.join(', #')}` : '';
      const fieldsNote = it.matched_fields && it.matched_fields.length ? ` [${it.matched_fields.join(', ')}]` : '';
      lines.push(`${idx + 1}. ${it.title} (${it.room_id}) — ${it.state} · Sal ${it.salience_pct}% (${it.grounding_status}) · score ${it.score}${fieldsNote}${chatNote}`);
      if (it.origin_pointer_label && it.origin_pointer_label !== '—') lines.push(`   Origin: ${it.origin_pointer_label}`);
      if (it.snippet) lines.push(`   "${it.snippet}"`);
    });
    return lines.join('\n');
  }

  // ==================== GENERAL-PURPOSE INVESTIGATOR & DOMAIN LENS ENGINE ====================

  const INVESTIGATOR_DOMAIN_LENSES = {
    'code-architecture': {
      id: 'code-architecture',
      title: 'Code Architecture & Efficiency Lens',
      description: 'Checks single source of truth, boundary/auth hardening, and formal proof integrity.',
      rules: [
        {
          id: 'CA-1',
          name: 'Single Source of Truth',
          anchorTerms: ['sync', 'parity', 'duplicate', 'cache', 'state', 'mirror', 'copy'],
          requirementTerms: ['canonical', 'atomic', 'sha-256', 'sha256', 'unified', 'single', 'source of truth', 'dedup', 'retired', 'stale'],
          anchorPrompt: 'State synchronization, parity, duplicate helpers, cache, mirrored files, and atomic persistence.'
        },
        {
          id: 'CA-2',
          name: 'Boundary & Auth Hardening',
          anchorTerms: ['server', 'auth', 'token', 'remote', 'worker', 'sandbox', 'http', 'mcp', 'oauth', 'network'],
          requirementTerms: ['guard', 'lock', 'fail-closed', 'zero-egress', 'allowlist', 'verified', 'restrict', 'boundary', 'block', 'reject'],
          anchorPrompt: 'Backend server authentication, tokens, remote sync workers, HTTP endpoints, MCP bridge, and sandbox boundaries.'
        },
        {
          id: 'CA-3',
          name: 'Formal Proof Integrity',
          anchorTerms: ['lean', 'proof', 'theorem', 'ste', 'verify', 'verification', 'compile', 'contract'],
          requirementTerms: ['zero-sorry', 'no sorry', 'kernel', 'real lean', 'certificate', 'deterministic', 'back-translation', 'verified'],
          anchorPrompt: 'Lean 4 verification, Formal STE compilation, theorems, contracts, and proof integrity.'
        }
      ]
    },
    'lab-report': {
      id: 'lab-report',
      title: 'Research & Lab Report Lens',
      description: 'Checks reproducibility/baseline controls and anomaly/falsification tracking.',
      rules: [
        {
          id: 'LR-1',
          name: 'Reproducibility & Baseline Controls',
          anchorTerms: ['audit', 'benchmark', 'test', 'scan', 'run', 'experiment', 'workflow', 'sprint'],
          requirementTerms: ['count', 'metric', 'verified', 'baseline', 'local', 'reproducible', 'total', 'pass', 'rate', 'score'],
          anchorPrompt: 'Audit runs, experiments, scans, benchmarks, test suites, and empirical evaluations.'
        },
        {
          id: 'LR-2',
          name: 'Anomaly & Falsification Tracking',
          anchorTerms: ['rule', 'law', 'invariant', 'finding', 'hypothesis', 'claim', 'scope', 'bypass', 'guardrail'],
          requirementTerms: ['caveat', 'mitigated', 'counterexample', 'evidence', 'line', 'contradict', 'false positive', 'false-positive', 'boundary', 'verified', 'root cause'],
          anchorPrompt: 'Domain rules, invariants, hypotheses, findings, anomalies, and falsification evidence.'
        }
      ]
    },
    'security-4-slot': {
      id: 'security-4-slot',
      title: 'Security 4-Slot Periodic Table Lens',
      description: 'Checks reachability+power auth gates and untrusted input boundary validation.',
      rules: [
        {
          id: 'SEC-1',
          name: 'External Reachability + Power Requires Code Auth Gate',
          anchorTerms: ['trigger', 'issue_comment', 'pull_request_target', 'write', 'secret', 'dispatch', 'workflow_run', 'non-maintainer'],
          requirementTerms: ['author_association', 'maintainer', 'allowlist', 'permission', 'environment', 'fail-closed', 'approval', 'owner', 'member', 'collaborator'],
          anchorPrompt: 'External GitHub Actions triggers, write permissions, secrets, release dispatch, and non-maintainer reachability.'
        },
        {
          id: 'SEC-2',
          name: 'Untrusted Input Boundary Validation',
          anchorTerms: ['untrusted', 'prompt', 'comment', 'body', 'artifact', 'label', 'input', 'discussion', 'tar', 'eval'],
          requirementTerms: ['validate', 'allowlist', 'sanitize', 'regex', 'realpath', 'env', 'escape', 'strip', 'filter', 'hardcode'],
          anchorPrompt: 'Untrusted user inputs, LLM prompts, comments, labels, artifacts, and sanitization boundaries.'
        }
      ]
    }
  };

  function evalInvestigatorLens({ anchorPresent, requirementPresent, lawContradicted } = {}) {
    if (lawContradicted) return 'contradictionAnomaly';
    if (anchorPresent && !requirementPresent) return 'missingElementGap';
    if (anchorPresent && requirementPresent) return 'verifiedSupports';
    return 'notApplicable';
  }

  function list_investigator_lenses() {
    return Object.values(INVESTIGATOR_DOMAIN_LENSES).map(lens => ({
      id: lens.id,
      title: lens.title,
      description: lens.description,
      rule_count: lens.rules.length,
      rule_ids: lens.rules.map(r => r.id)
    }));
  }

  function getInvestigatorRoomFullText(room) {
    const ruleText = Array.isArray(room.rules)
      ? room.rules.map(r => `${r.directive || ''} ${r.reason || ''}`).join(' ')
      : '';
    return [
      room.title || '',
      room.subject || '',
      room.body || '',
      room.reason || '',
      ruleText
    ].join('\n').toLowerCase();
  }

  const INVESTIGATOR_NEGATION_PREFIX_RE = /(?:\b(?:without|no|not|never|lacks|lacking|missing|absent|none|neither|nor|bypass(?:es|ed|ing)?|skip(?:s|ped|ping)?|omits?|omitted)\b(?:\s+[a-z0-9_-]+){0,2}\s*)$/i;

  function findInvestigatorMatchedTerms(text, terms, opts = {}) {
    const rejectNegated = Boolean(opts && opts.rejectNegated);
    const hay = String(text || '').toLowerCase();
    return (Array.isArray(terms) ? terms : []).filter(t => {
      const needle = String(t || '').trim().toLowerCase();
      if (!needle) return false;
      const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const isCompound = needle.includes(' ') || needle.includes('-');
      const re = isCompound
        ? new RegExp(escaped, 'gi')
        : (needle.length <= 4
          ? new RegExp(`\\b${escaped}s?\\b`, 'gi')
          : new RegExp(`\\b${escaped}`, 'gi'));
      let m;
      while ((m = re.exec(hay)) !== null) {
        if (!rejectNegated) return true;
        const startIdx = m.index;
        const rawPrefix = hay.slice(Math.max(0, startIdx - 36), startIdx);
        const clausePrefix = rawPrefix.split(/[.!?;\n]/).pop() || '';
        if (!INVESTIGATOR_NEGATION_PREFIX_RE.test(clausePrefix)) {
          return true;
        }
      }
      return false;
    }).map(t => String(t).trim().toLowerCase());
  }

  function collectContradictedRoomIds(state) {
    const set = new Set();
    for (const edge of (state.edges || [])) {
      if (!edge || edge.type !== 'CONTRADICTS') continue;
      if (edge.status === 'resolved' || edge.status === 'retired' || edge.status === 'declined') continue;
      if (edge.source_id) set.add(edge.source_id);
      if (edge.target_id) set.add(edge.target_id);
    }
    return set;
  }

  function normalizeCustomInvestigatorRules(rawRules) {
    if (!Array.isArray(rawRules)) return [];
    const normalized = [];
    for (let i = 0; i < rawRules.length; i++) {
      const r = rawRules[i];
      if (!r || typeof r !== 'object') continue;
      const anchorTerms = (Array.isArray(r.anchor_terms) ? r.anchor_terms : (Array.isArray(r.anchorTerms) ? r.anchorTerms : []))
        .map(x => String(x || '').trim()).filter(Boolean);
      const requirementTerms = (Array.isArray(r.requirement_terms) ? r.requirement_terms : (Array.isArray(r.requirementTerms) ? r.requirementTerms : []))
        .map(x => String(x || '').trim()).filter(Boolean);
      if (!anchorTerms.length) continue;
      const id = String(r.id || `CUSTOM-${i + 1}`).trim() || `CUSTOM-${i + 1}`;
      const name = String(r.name || r.title || id).trim() || id;
      const anchorPrompt = String(
        r.anchor_prompt || r.anchorPrompt || `${name}. Keywords: ${anchorTerms.join(' ')}`
      ).trim();
      normalized.push({ id, name, anchorTerms, requirementTerms, anchorPrompt });
    }
    return normalized;
  }

  function runInvestigatorRuleWalk(state, rule, projectId, topN, includeStale, contradictedIds) {
    const probeId = `__inv_probe_${String(rule.id || 'rule').toLowerCase().replace(/[^a-z0-9_-]/g, '_')}`;
    const probeRoom = {
      id: probeId,
      project_id: projectId === 'all' ? 'system' : projectId,
      title: `Anchor Probe: ${rule.name}`,
      subject: rule.anchorPrompt,
      body: `${rule.anchorPrompt} Keywords: ${rule.anchorTerms.join(' ')}`,
      reason: `Temporary in-memory salience anchor probe for Domain Lens rule ${rule.id}.`,
      kind: 'topic',
      state: 'BELIEVED',
      rules: [],
      child_room_ids: [],
      message_seqs: [],
      premises: [],
      salience_base: 0.9,
      token_est: 40
    };
    const probeState = Object.assign({}, state, {
      rooms: Object.assign({}, state.rooms, { [probeId]: probeRoom })
    });

    const rel = compute_room_relatedness(probeState, probeId, {
      project_id: projectId,
      limit: topN,
      include_methods: false,
      include_stale: includeStale
    });

    if (!rel || !rel.ok) {
      return {
        rule_id: rule.id,
        rule_name: rule.name,
        total_compared: 0,
        counts: { contradictionAnomaly: 0, missingElementGap: 0, verifiedSupports: 0, notApplicable: 0 },
        error: rel ? rel.error : 'relatedness_failed',
        findings: []
      };
    }

    const findings = [];
    for (const cand of (rel.ranked || [])) {
      if (!cand || cand.room_id === probeId) continue;
      const room = state.rooms[cand.room_id];
      if (!room) continue;
      const text = getInvestigatorRoomFullText(room);
      const matchedAnchors = findInvestigatorMatchedTerms(text, rule.anchorTerms);
      const matchedReqs = findInvestigatorMatchedTerms(text, rule.requirementTerms, { rejectNegated: true });
      const lawContradicted = contradictedIds.has(room.id) || room.state === 'CONTESTED';
      const anchorPresent = matchedAnchors.length > 0;
      const requirementPresent = matchedReqs.length > 0;

      const verdict = evalInvestigatorLens({ anchorPresent, requirementPresent, lawContradicted });
      findings.push({
        room_id: room.id,
        title: room.title || room.id,
        project_id: room.project_id || 'unknown',
        relatedness_pct: cand.relatedness_pct,
        verdict,
        anchor_present: anchorPresent,
        requirement_present: requirementPresent,
        law_contradicted: lawContradicted,
        matched_anchors: matchedAnchors,
        matched_requirements: matchedReqs,
        missing_requirement_hint: (anchorPresent && !requirementPresent && rule.requirementTerms.length)
          ? `Expected one of: ${rule.requirementTerms.slice(0, 6).join(', ')}`
          : ''
      });
    }

    const counts = { contradictionAnomaly: 0, missingElementGap: 0, verifiedSupports: 0, notApplicable: 0 };
    for (const f of findings) counts[f.verdict]++;

    return {
      rule_id: rule.id,
      rule_name: rule.name,
      total_compared: rel.total_compared,
      counts,
      findings
    };
  }

  function findInvestigatorCrossProjectBridges(state, sourceProjectId, limit = 5, minPct = 20, includeStale = false) {
    if (!sourceProjectId || sourceProjectId === 'all') return [];
    const sourceRooms = Object.values(state.rooms || {}).filter(
      r => r && r.project_id === sourceProjectId && (includeStale || r.state !== 'STALE') && r.kind !== 'method'
    );
    const bridges = [];
    for (const src of sourceRooms) {
      const rel = compute_room_relatedness(state, src.id, {
        project_id: 'all',
        limit: 12,
        include_methods: false,
        include_stale: includeStale
      });
      if (!rel || !rel.ok) continue;
      for (const cand of (rel.ranked || [])) {
        const targetRoom = state.rooms[cand.room_id];
        if (!targetRoom || !targetRoom.project_id || targetRoom.project_id === sourceProjectId || targetRoom.project_id === 'system') continue;
        if (Number(cand.relatedness_pct || 0) < minPct) continue;
        bridges.push({
          from_room_id: src.id,
          from_title: src.title,
          from_project: sourceProjectId,
          to_room_id: targetRoom.id,
          to_title: targetRoom.title,
          to_project: targetRoom.project_id,
          relatedness_pct: cand.relatedness_pct
        });
      }
    }
    bridges.sort((a, b) => b.relatedness_pct - a.relatedness_pct);
    const seen = new Set();
    const dedup = [];
    for (const b of bridges) {
      const key = [b.from_room_id, b.to_room_id].sort().join('<>');
      if (seen.has(key)) continue;
      seen.add(key);
      dedup.push(b);
      if (dedup.length >= limit) break;
    }
    return dedup;
  }

  function investigate_rooms(rawState, opts = {}) {
    const o = (opts && typeof opts === 'object') ? opts : {};
    const availableLenses = list_investigator_lenses();
    if (o.list_lenses === true) {
      return {
        ok: true,
        engine: 'penny_investigator_v1 (Lean 4.37.0 evalInvestigatorLens)',
        available_lenses: availableLenses
      };
    }

    const state = (rawState && rawState.rooms && !Array.isArray(rawState.rooms))
      ? rawState
      : ensureConsoleState(rawState);

    const hasCustom = Array.isArray(o.custom_rules) && o.custom_rules.length > 0;
    let lensMeta;
    let activeRules;
    if (hasCustom) {
      activeRules = normalizeCustomInvestigatorRules(o.custom_rules);
      if (!activeRules.length) {
        return {
          ok: false,
          error: 'custom_rules must contain at least one rule object with non-empty anchor_terms.',
          available_lenses: availableLenses
        };
      }
      lensMeta = {
        id: String(o.lens || 'custom').trim() || 'custom',
        title: String(o.custom_lens_title || 'Custom Domain Lens').trim() || 'Custom Domain Lens',
        description: String(o.custom_lens_description || 'Caller-supplied Domain Lens rules evaluated with Lean 4-verified evalInvestigatorLens.').trim(),
        is_custom: true
      };
    } else {
      const lensId = String(o.lens || 'code-architecture').trim() || 'code-architecture';
      const found = INVESTIGATOR_DOMAIN_LENSES[lensId];
      if (!found) {
        return {
          ok: false,
          error: `Unknown lens "${lensId}". Available: ${Object.keys(INVESTIGATOR_DOMAIN_LENSES).join(', ')}`,
          available_lenses: availableLenses
        };
      }
      activeRules = found.rules;
      lensMeta = {
        id: found.id,
        title: found.title,
        description: found.description,
        is_custom: false
      };
    }

    const projectId = String(o.project_id || o.project || 'all').trim() || 'all';
    const rawTop = o.top !== undefined ? o.top : (o.limit !== undefined ? o.limit : 6);
    const topN = Math.max(1, Math.min(25, Number(rawTop) || 6));
    const includeStale = Boolean(o.include_stale);
    const includeBridges = o.include_bridges !== false;
    const bridgeLimit = Math.max(1, Math.min(25, Number(o.bridge_limit) || 5));
    const bridgeMinPct = (o.bridge_min_pct !== undefined && o.bridge_min_pct !== null && o.bridge_min_pct !== '')
      ? Number(o.bridge_min_pct)
      : 20;

    const contradictedIds = collectContradictedRoomIds(state);
    const ruleReports = activeRules.map(rule =>
      runInvestigatorRuleWalk(state, rule, projectId, topN, includeStale, contradictedIds)
    );
    const crossBridges = includeBridges
      ? findInvestigatorCrossProjectBridges(state, projectId, bridgeLimit, bridgeMinPct, includeStale)
      : [];

    const summary = {
      total_rules: ruleReports.length,
      total_findings: 0,
      contradictionAnomaly: 0,
      missingElementGap: 0,
      verifiedSupports: 0,
      notApplicable: 0
    };
    for (const rr of ruleReports) {
      if (rr.counts) {
        summary.contradictionAnomaly += rr.counts.contradictionAnomaly || 0;
        summary.missingElementGap += rr.counts.missingElementGap || 0;
        summary.verifiedSupports += rr.counts.verifiedSupports || 0;
        summary.notApplicable += rr.counts.notApplicable || 0;
      }
      summary.total_findings += Array.isArray(rr.findings) ? rr.findings.length : 0;
    }

    return {
      ok: true,
      engine: 'penny_investigator_v1 (Lean 4.37.0 evalInvestigatorLens)',
      generated_at: nowIso(),
      lens: lensMeta,
      project_id: projectId,
      top: topN,
      available_lenses: availableLenses,
      summary,
      rules: ruleReports,
      cross_project_bridges: crossBridges
    };
  }

  return {
    ROOM_SPLIT_TOKEN_THRESHOLD,
    MAX_ZONE_TOKENS,
    RECENT_TAIL_COUNT,
    MAX_STATE_TRACE_ENTRIES,
    PROBATION_SALIENCE_CAP,
    GROUNDED_SALIENCE_DEFAULT,
    VERIFIED_SALIENCE_DEFAULT,
    ERROR_CODES,
    estimateTokens,
    clampTextTokens,
    createInitialConsoleState,
    ensureConsoleState,
    appendMessage,
    appendTraceEntry,
    precheckLeanContract,
    translateLeanToSteDeterministic,
    evaluateBackTranslationConformance,
    scanSideEffectsAndDrift,
    scanSilentCatches,
    validateBoundarySchema,
    generateContractIoAssertions,
    verifyOutputConformance,
    hashSteSpec,
    parseSteSpec,
    analyzeSteSpec,
    compileSteToLean,
    compileSteToJs,
    generateSteConformanceAssertions,
    evalLeanCertificationGate,
    certifyRoomFormalAccuracy,
    checkCrossRoomSteConsistency,
    compileProjectSteBundleToLean,
    getSteLanguageRulebook,
    formatSteRulebookView,
    explainSteInPlainEnglish,
    buildFormalProofFeedback,
    formatSteView,
    formatCertificationView,
    draftLeanProofStubFromRoom,
    set_room_output,
    set_project_output_blueprint,
    generate_program,
    auditArchitectureToLeafConsistency,
    formatGenerateProgramView,
    assembleProjectBuild,
    synthesizeRoomCodeDesign,
    designProjectCode,
    renderRoomYamlSpec,
    inspect_room_lean,
    mutate_room_spec_and_lean,
    computeVisibilityGradient,
    assembleZonePromptPayload,
    enter_room,
    clear_context_window,
    formatCleanSlateBrief,
    peek_subrooms,
    pull_via_web,
    split_room,
    verify_and_collapse,
    create_fractal_room,
    add_reason_backed_rule,
    audit_reason_provenance,
    stage_builder_proposal,
    runBackgroundGatekeeper,
    resolveProposal,
    mergeConsoleStateLWW,
    ingestDocuments,
    getGrowthStats,
    formatTreeView,
    formatRoomView,
    formatQuestionsView,
    formatFocusView,
    formatTraceView,
    formatLeanStatusView,
    formatReasonAuditView,
    computeRoomUrgency,
    assessRoomFoundationAndBlastRadius,
    computeCompletionPull,
    pull_next_urgent,
    formatUrgencyView,
    analyzeOperationalCompleteness,
    formatCompletenessView,
    formatYamlView,
    formatLeanInspectView,
    getProjectScope,
    list_projects,
    create_project,
    switch_project,
    add_web_edge,
    negotiateBoundaryContract,
    update_room_notes,
    mark_room_stale,
    resolve_contradiction,
    appendRoomAudit,
    update_core_goal,
    update_node_goal,
    update_intention_column,
    update_ste_column,
    record_abductive_hypothesis,
    supersede_hypothesis,
    computeRoomDiagnostics,
    computeProjectDiagnostics,
    filterAndArrangeFocus,
    formatDiagnosticsView,
    classifyEntailmentReasoningMode,
    classifyMemoryQueryMode,
    VALID_ROOM_VISIBILITIES,
    sha256Hex,
    hmacSha256Hex,
    set_room_visibility,
    makeDeterministicGraphBoltToken,
    tokenizeTextGraphBolt,
    detokenizeTextGraphBolt,
    tokenizeRoomPayloadForNetwork,
    detokenizeNetworkResult,
    normalizeOriginPointer,
    formatOriginPointerLabel,
    evaluateWritePathGrounding,
    ground_room_provenance,
    pull_room_chat_history,
    search_rooms,
    formatSearchResultsView,
    extractRoomSymbolSet,
    computeContractRelatedness,
    compute_room_relatedness,
    cluster_contracts_by_relatedness,
    formatRelatednessView,
    INVESTIGATOR_DOMAIN_LENSES,
    evalInvestigatorLens,
    list_investigator_lenses,
    investigate_rooms
  };
}));
