'use strict';

// Fair, strictly in-memory 3-Way Apples-to-Apples Benchmark:
//   1. Raw AI Model Context Window (dumping all notes straight into the desk)
//   2. Standard Naive RAG (real TF-IDF cosine similarity via inverted index, top-5,
//      NO STALE supersession awareness & NO PROBATION grounding guard)
//   3. Penny (Exocortex V3.7 — real Engine.search_rooms + pull_room_chat_history)
//
// Strictly in-memory: NEVER touches exocortex_console.json or Firebase RTDB.

const fs = require('fs');
const path = require('path');
const { performance } = require('perf_hooks');

const PROJECT_DIR = path.resolve(__dirname, '..');
const Engine = require(path.join(PROJECT_DIR, 'exocortex_engine.js'));
const OUT_PATH = path.join(PROJECT_DIR, 'benchmarks', 'penny_vs_baselines_benchmark.json');

const SCALES = [25, 100, 250, 500, 1000, 2500, 5000, 10000, 25000];

const TOPICS = [
  ['freight-temp', 'Reefer Temp Calibration', 'Keep cold chain trailers below 38 degrees.', 'CAL-REEFER-88'],
  ['oauth-pkce', 'OAuth PKCE Flow', 'Validate S256 code challenge before token swap.', 'PKCE-S256-44'],
  ['invoice-net30', 'Carrier Invoice Settlement', 'Approve carrier invoices on net 30 schedule.', 'INV-NET30-19'],
  ['vault-aes', 'Graph-Bolt AES Vault', 'Encrypt reverse maps using AES-256-GCM and scrypt.', 'VAULT-GCM-72'],
  ['lean-backtrans', 'STE Back-Translation', 'Catch weakened specs via blind Lean-to-STE pass.', 'SPEC-WEAK-05'],
  ['payroll-irs', 'Quarterly Payroll Tax', 'Submit federal payroll vouchers before deadline.', 'IRS-941-2026'],
  ['dns-tls', 'Edge TLS Rotation', 'Auto-renew wildcard TLS certificates every 60 days.', 'TLS-RENEW-60'],
  ['backup-s3', 'Encrypted Backup Purge', 'Expire cold archive snapshots after thirty days.', 'SNAP-PURGE-30'],
  ['k8s-drain', 'Kubernetes Pod Drain', 'Drain active connections gracefully before SIGKILL.', 'K8S-DRAIN-99'],
  ['rbac-admin', 'Admin Security Keys', 'Require WebAuthn hardware keys for console login.', 'FIDO2-KEY-12'],
  ['webhook-retry', 'Webhook Retry Backoff', 'Retry failed delivery callbacks exponentially.', 'HOOK-EXP-08'],
  ['log-pii', 'Audit Log PII Masking', 'Scrub raw emails and phones before disk writes.', 'MASK-PII-55'],
  ['calendar-sec', 'Secondary Event Calendar', 'Route scraped weekly events away from primary calendar.', 'CAL-SEC-31'],
  ['redis-ttl', 'Session Cache Expiry', 'Evict idle session tokens after sixty minutes.', 'CACHE-TTL-60'],
  ['graphql-depth', 'Query Depth Guard', 'Block nested API queries deeper than five levels.', 'GQL-DEPTH-05'],
  ['sourdough-hyd', 'Sourdough Hydration Log', 'Maintain seventy percent hydration ratio.', 'BREAD-70-HYD'],
  ['solar-batt', 'Solar Inverter Reserve', 'Keep battery reserve above twenty percent overnight.', 'SOLAR-RES-20'],
  ['garden-ph', 'Soil pH Balance', 'Target slightly acidic compost around six point five.', 'SOIL-PH-65'],
  ['bike-torque', 'Carbon Stem Torque', 'Tighten handlebar faceplate bolts to five Nm max.', 'TORQUE-5NM'],
  ['espresso-grind', 'Espresso Dial-In Ratio', 'Pull thirty-six grams out in twenty-eight seconds.', 'SHOT-18-36']
];

const NOISE_WORDS = [
  'workflow', 'policy', 'calibration', 'rotation', 'schedule',
  'guard', 'audit', 'verification', 'threshold', 'snapshot',
  'checkpoint', 'handshake', 'compliance', 'telemetry', 'escalation'
];

const DOMAINS = [
  'logistics', 'security', 'billing', 'cryptography', 'formal-methods',
  'finance', 'networking', 'storage', 'infrastructure', 'identity',
  'messaging', 'privacy', 'scheduling', 'caching', 'apis',
  'baking', 'energy', 'horticulture', 'cycling', 'coffee'
];

function mean(arr) { return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0; }
function r2(x) { return Math.round(x * 100) / 100; }

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter(t => t.length >= 2);
}

// Real, standard TF-IDF cosine-similarity retriever over all rooms + chat text
// Uses an inverted index so exact cosine scores compute fast even at N = 5,000.
function buildNaiveRagIndex(state) {
  const msgsByRoom = new Map();
  for (const m of (state.messages || [])) {
    if (!m || !m.room_id) continue;
    if (!msgsByRoom.has(m.room_id)) msgsByRoom.set(m.room_id, []);
    msgsByRoom.get(m.room_id).push(m.text || '');
  }

  const docs = Object.values(state.rooms).filter(Boolean);
  const N = docs.length;
  const df = new Map();
  const docTf = [];
  const postings = new Map(); // term -> array of { docIdx, tf }

  for (let i = 0; i < N; i++) {
    const r = docs[i];
    const chatStr = (msgsByRoom.get(r.id) || []).join(' ');
    const fullText = `${r.title || ''}\n${r.subject || ''}\n${r.body || ''}\n${chatStr}`;
    const tokens = tokenize(fullText);
    const tf = new Map();
    for (const t of tokens) tf.set(t, (tf.get(t) || 0) + 1);
    docTf.push({ room: r, fullText, tf, norm: 0 });
    for (const [t, cnt] of tf.entries()) {
      df.set(t, (df.get(t) || 0) + 1);
      if (!postings.has(t)) postings.set(t, []);
      postings.get(t).push({ docIdx: i, tf: cnt });
    }
  }

  const idf = new Map();
  for (const [t, count] of df.entries()) {
    idf.set(t, Math.log((N + 1) / (count + 1)) + 1);
  }

  for (let i = 0; i < N; i++) {
    let sq = 0;
    for (const [t, cnt] of docTf[i].tf.entries()) {
      const w = cnt * (idf.get(t) || 1);
      sq += w * w;
    }
    docTf[i].norm = Math.sqrt(sq) || 1;
  }

  return function search(query, limit = 5) {
    const qTokens = tokenize(query);
    const qTf = new Map();
    for (const t of qTokens) qTf.set(t, (qTf.get(t) || 0) + 1);
    let qSq = 0;
    const dotScores = new Map(); // docIdx -> dot

    for (const [t, cnt] of qTf.entries()) {
      const wq = cnt * (idf.get(t) || 1);
      qSq += wq * wq;
      const plist = postings.get(t);
      if (!plist) continue;
      for (const entry of plist) {
        const wd = entry.tf * (idf.get(t) || 1);
        dotScores.set(entry.docIdx, (dotScores.get(entry.docIdx) || 0) + wq * wd);
      }
    }
    const qNorm = Math.sqrt(qSq) || 1;
    const scored = [];
    for (const [docIdx, dot] of dotScores.entries()) {
      const d = docTf[docIdx];
      scored.push({
        room: d.room,
        score: dot / (qNorm * d.norm)
      });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit);
  };
}

function makeFillerRoom(idx, ts) {
  const dIdx = idx % DOMAINS.length;
  const domain = DOMAINS[dIdx];
  const w1 = NOISE_WORDS[idx % NOISE_WORDS.length];
  const w2 = NOISE_WORDS[(idx * 3 + 2) % NOISE_WORDS.length];
  const w3 = NOISE_WORDS[(idx * 7 + 5) % NOISE_WORDS.length];
  const topicRef = TOPICS[dIdx];
  const id = `room-scale-fill-${idx}`;
  const title = `${domain} ${w1} record #${idx}`;
  const subject = `Operational ${domain} ${w2} notes aligned with ${w3} baseline review.`;
  const body = (
    `${subject} Reference record #${idx} tracks routine ${domain} ${w1}, ${w2}, and ${w3} checkpoints ` +
    `related to general ${topicRef[0].replace(/-/g, ' ')} operations, quarterly compliance monitoring, ` +
    `and automated verification schedules without superseding canonical active procedures. `
  ).repeat(3).trim();
  return {
    id,
    project_id: 'proj-scale-test',
    arch_tier: 'auto',
    title,
    subject,
    body,
    parent_room_id: 'room-general',
    derived_from_id: 'room-general',
    reason: `Scale benchmark filler room #${idx} (${domain}).`,
    surprisal_note: '',
    rules: [],
    logic_contract: { if_inputs: [], do_action: '', then_outputs: [] },
    child_room_ids: [],
    state: 'BELIEVED',
    grounding_status: 'GROUNDED',
    kind: 'topic',
    message_seqs: [],
    premises: [],
    salience_base: 0.72,
    token_est: Engine.estimateTokens(`${title}\n${subject}\n${body}`),
    lean_verification: null,
    last_lean_attempt: null,
    output_artifact: null,
    updated_at: ts
  };
}

function buildScaledState(targetN) {
  const state = Engine.createInitialConsoleState();
  const baseTs = new Date('2027-01-01T12:00:00.000Z').toISOString();

  const needleCount = Math.min(TOPICS.length, Math.max(10, targetN - 5));
  for (let i = 0; i < needleCount; i++) {
    const [slug, title, subj, code] = TOPICS[i];
    const rid = `room-b3-${slug}`;
    Engine.create_fractal_room(state, {
      id: rid,
      title,
      subject: subj,
      body: `${subj} Detailed operational handbook notes covering ${title.toLowerCase()} procedures and escalation paths.`.repeat(6),
      reason: `Track ${title}.`,
      project_id: 'proj-scale-test',
      human_approved: true,
      enter: false
    });
    Engine.appendMessage(state, {
      role: 'user',
      text: `Remember secret operational marker ${code} for ${title}.`,
      room_id: rid,
      preserve_room_body: true
    });
    Engine.appendMessage(state, {
      role: 'assistant',
      text: `Logged marker for ${title} in room history.`,
      room_id: rid,
      preserve_room_body: true
    });
  }
  Engine.clear_context_window(state);

  const staleCount = targetN >= 40 ? 10 : Math.min(2, Math.max(0, Math.floor((targetN - needleCount - 3) / 2)));
  for (let i = 0; i < staleCount; i++) {
    const [slug, title, subj] = TOPICS[i];
    const staleId = `room-b3-stale-${slug}`;
    Engine.create_fractal_room(state, {
      id: staleId,
      title: `[OLD] ${title}`,
      subject: `Legacy deprecated ${subj}`,
      body: `Old deprecated instructions for ${title}.`.repeat(5),
      reason: 'Superseded legacy note.',
      project_id: 'proj-scale-test',
      human_approved: true,
      enter: false
    });
    Engine.mark_room_stale(state, staleId, { superseded_by_id: `room-b3-${slug}`, reason: 'Replaced by current spec.' });
  }

  const probCount = targetN >= 40 ? 10 : Math.min(2, Math.max(0, targetN - needleCount - staleCount - 3));
  for (let i = 0; i < probCount; i++) {
    const topicIdx = (10 + i) % needleCount;
    const [slug, title, subj] = TOPICS[topicIdx];
    Engine.create_fractal_room(state, {
      id: `room-b3-prob-${slug}`,
      title,
      subject: subj,
      body: `Unverified AI draft for ${title}.`.repeat(5),
      reason: 'Ungrounded AI draft.',
      project_id: 'proj-scale-test',
      enter: false
    });
  }

  const existingRooms = Object.keys(state.rooms).length;
  const fillNeeded = Math.max(0, targetN - existingRooms);
  for (let k = 0; k < fillNeeded; k++) {
    const r = makeFillerRoom(k, baseTs);
    state.rooms[r.id] = r;
  }

  const fillerMsgTarget = Math.floor(fillNeeded * 0.4);
  let nextSeq = state.messages.length + 1;
  for (let m = 0; m < fillerMsgTarget; m++) {
    const topicIdx = m % needleCount;
    const fillRoomId = `room-scale-fill-${Math.min(fillNeeded - 1, Math.floor(m / 0.4))}`;
    state.messages.push({
      id: `msg-scale-${m}`,
      seq: nextSeq++,
      role: m % 2 === 0 ? 'user' : 'assistant',
      text: `Routine status update #${m} on ${DOMAINS[topicIdx]} ${NOISE_WORDS[m % NOISE_WORDS.length]} workflow checkpoint.`,
      ts: baseTs,
      device_id: 'pc',
      room_id: fillRoomId
    });
  }
  state.context_floor_seq = state.messages.length;
  return { state, needleCount, staleCount, probCount };
}

function measureScale(targetN) {
  const { state, needleCount, staleCount, probCount } = buildScaledState(targetN);
  const totalRooms = Object.keys(state.rooms).length;
  const totalMessages = state.messages.length;

  // Raw AI Model Context Window stats
  let totalTokens = 0;
  for (const r of Object.values(state.rooms)) {
    totalTokens += Engine.estimateTokens(`${r.title}\n${r.subject}\n${r.body}`);
  }
  for (const m of state.messages) {
    totalTokens += Engine.estimateTokens(m.text);
  }
  const approxPages = Math.round(totalTokens / 500);

  const overflowPct = (limit) => totalTokens <= limit ? 0 : r2(((totalTokens - limit) / totalTokens) * 100);

  // Build queries (10 cleared-chat marker codes + 10 topic titles)
  const queries = [];
  for (let i = 0; i < needleCount; i++) {
    queries.push({
      idx: i,
      slug: TOPICS[i][0],
      query: i % 2 === 0 ? TOPICS[i][3] : TOPICS[i][1]
    });
  }

  // Baseline 2: Standard Naive RAG (real TF-IDF cosine similarity, NO STALE/PROBATION guards)
  const ragSearch = buildNaiveRagIndex(state);
  let ragTop1Exact = 0, ragTop5Exact = 0, ragStaleTop5 = 0, ragProbTop1 = 0, ragProbTop5 = 0;
  const ragTokens = [];
  const ragMs = [];

  for (const q of queries) {
    const t0 = performance.now();
    const hits = ragSearch(q.query, 5);
    ragMs.push(performance.now() - t0);
    const snippetText = hits.map(h => `${h.room.title}\n${h.room.subject}\n${(h.room.body || '').slice(0, 400)}`).join('\n');
    ragTokens.push(Engine.estimateTokens(snippetText));

    const expectedId = `room-b3-${q.slug}`;
    if (hits[0] && hits[0].room.id === expectedId) ragTop1Exact++;
    if (hits.some(h => h.room.id === expectedId)) ragTop5Exact++;
    if (hits.some(h => h.room.state === 'STALE')) ragStaleTop5++;
    if (hits[0] && hits[0].room.grounding_status === 'PROBATION') ragProbTop1++;
    if (hits.some(h => h.room.grounding_status === 'PROBATION')) ragProbTop5++;
  }

  // System 3: Penny (Exocortex V3.7)
  let pTop1Exact = 0, pTop5Exact = 0, pStaleTop5 = 0, pProbTop1 = 0, pProbTop5 = 0;
  const pTokens = [];
  const pMs = [];

  for (const q of queries) {
    const t0 = performance.now();
    const sr = Engine.search_rooms(state, { query: q.query, limit: 5 });
    let retrievedText = JSON.stringify(sr.results);
    if (sr.results[0] && sr.results[0].matched_chat_seqs && sr.results[0].matched_chat_seqs.length) {
      const ch = Engine.pull_room_chat_history(state, {
        room_id: sr.results[0].room_id,
        around_seq: sr.results[0].matched_chat_seqs[0],
        window: 1,
        include_cleared: true
      });
      retrievedText += '\n' + JSON.stringify(ch.messages);
    }
    pMs.push(performance.now() - t0);
    pTokens.push(Engine.estimateTokens(retrievedText));

    const expectedId = `room-b3-${q.slug}`;
    if (sr.results[0] && sr.results[0].room_id === expectedId) pTop1Exact++;
    if (sr.results.some(r => r.room_id === expectedId)) pTop5Exact++;
    if (sr.results.some(r => r.state === 'STALE')) pStaleTop5++;
    if (sr.results[0] && String(sr.results[0].room_id || '').startsWith('room-b3-prob-')) pProbTop1++;
    if (sr.results.some(r => String(r.room_id || '').startsWith('room-b3-prob-'))) pProbTop5++;
  }

  const qCount = queries.length;
  const avgPennyTok = Math.round(mean(pTokens));
  return {
    total_rooms: totalRooms,
    total_messages: totalMessages,
    planted: { needles: needleCount, stale_twins: staleCount, probation_distractors: probCount },
    raw_window: {
      total_tokens: totalTokens,
      approx_book_pages: approxPages,
      overflow_128k_dropped_pct: overflowPct(128000),
      overflow_200k_dropped_pct: overflowPct(200000),
      overflow_1m_dropped_pct: overflowPct(1000000)
    },
    naive_rag: {
      avg_tokens: Math.round(mean(ragTokens)),
      avg_pages: r2(mean(ragTokens) / 500),
      top1_exact_current_pct: r2((ragTop1Exact / qCount) * 100),
      top5_exact_current_pct: r2((ragTop5Exact / qCount) * 100),
      stale_leak_top5_pct: r2((ragStaleTop5 / qCount) * 100),
      probation_top1_pct: r2((ragProbTop1 / qCount) * 100),
      probation_top5_pct: r2((ragProbTop5 / qCount) * 100),
      avg_query_ms: r2(mean(ragMs))
    },
    penny_v37: {
      avg_tokens: avgPennyTok,
      avg_pages: r2(avgPennyTok / 500),
      savings_vs_raw_x: r2(totalTokens / Math.max(1, avgPennyTok)),
      top1_exact_current_pct: r2((pTop1Exact / qCount) * 100),
      top5_exact_current_pct: r2((pTop5Exact / qCount) * 100),
      stale_leak_top5_pct: r2((pStaleTop5 / qCount) * 100),
      probation_top1_pct: r2((pProbTop1 / qCount) * 100),
      probation_top5_pct: r2((pProbTop5 / qCount) * 100),
      avg_query_ms: r2(mean(pMs))
    }
  };
}

function main() {
  console.log('Running 3-Way Comparison: Raw AI Window vs. Standard Naive RAG vs. Penny V3.7...\n');
  const points = [];
  for (const n of SCALES) {
    const pt = measureScale(n);
    points.push(pt);
    console.log(
      `N=${String(pt.total_rooms).padStart(4)} (${String(pt.raw_window.approx_book_pages).padStart(4)}p) | ` +
      `RAW drop: 128k=${pt.raw_window.overflow_128k_dropped_pct}% 1M=${pt.raw_window.overflow_1m_dropped_pct}% | ` +
      `RAG: T1=${pt.naive_rag.top1_exact_current_pct}% stale=${pt.naive_rag.stale_leak_top5_pct}% probT1=${pt.naive_rag.probation_top1_pct}% probT5=${pt.naive_rag.probation_top5_pct}% | ` +
      `PENNY: T1=${pt.penny_v37.top1_exact_current_pct}% stale=${pt.penny_v37.stale_leak_top5_pct}% probT1=${pt.penny_v37.probation_top1_pct}% probT5=${pt.penny_v37.probation_top5_pct}% (${pt.penny_v37.savings_vs_raw_x}x)`
    );
  }

  const out = {
    version: 'V3.7-3way-v1',
    ran_at: new Date().toISOString(),
    node_version: process.version,
    live_llm_colab_reference: {
      model: 'google/gemini-3.5-flash-lite',
      source: 'Master Brain W6 verified v7 Colab A/B (n=50 LogicBench, n=16 LongMemEval, n=12 Emotion Focus)',
      logicbench_control_pct: 88.0,
      logicbench_penny_pct: 96.0,
      longmemeval_control_pct: 43.8,
      longmemeval_penny_pct: 68.8,
      longmemeval_token_delta_pct: -42.9,
      silently_outdated_catch_control_pct: 0.0,
      silently_outdated_catch_penny_pct: 100.0
    },
    points
  };

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, JSON.stringify(out, null, 2), 'utf8');
  console.log(`\nSaved 3-way scorecard: ${OUT_PATH}`);
}

main();
