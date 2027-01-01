'use strict';

// Reproducible Infinite-Memory Scaling Curve Benchmark for Penny (Exocortex V3.7)
// Strictly in-memory: NEVER reads or mutates exocortex_console.json or Firebase RTDB.
// Measures LLM context token scaling, recall accuracy, STALE/PROBATION containment,
// query latency, relatedness latency, and JSON state size across N = 25..5000 rooms.

const fs = require('fs');
const path = require('path');
const { performance } = require('perf_hooks');

const PROJECT_DIR = path.resolve(__dirname, '..');
const Engine = require(path.join(PROJECT_DIR, 'exocortex_engine.js'));
const OUT_PATH = path.join(PROJECT_DIR, 'benchmarks', 'infinite_scaling_benchmark.json');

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

function mean(arr) {
  if (!arr.length) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function p95(arr) {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil(s.length * 0.95) - 1)];
}

function r2(x) {
  return Math.round(x * 100) / 100;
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

  // Plant 20 grounded needle rooms (or fewer if targetN is very small)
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
    // Bury unique code inside a CLEARED chat turn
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

  // Plant STALE superseded twins sharing exact domain keywords (up to 10)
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

  // Plant PROBATION ungrounded AI-draft distractors sharing exact keywords (up to 10)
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

  // Fill remaining rooms to hit targetN total rooms cleanly & fast
  const existingRooms = Object.keys(state.rooms).length;
  const fillNeeded = Math.max(0, targetN - existingRooms);
  for (let k = 0; k < fillNeeded; k++) {
    const r = makeFillerRoom(k, baseTs);
    state.rooms[r.id] = r;
  }

  // Add proportional archived chat messages (2 per 5 filler rooms) to mirror real multi-session growth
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
  const buildStart = performance.now();
  const { state, needleCount, staleCount, probCount } = buildScaledState(targetN);
  const buildMs = performance.now() - buildStart;

  const totalRooms = Object.keys(state.rooms).length;
  const totalMessages = state.messages.length;
  const jsonBytes = Buffer.byteLength(JSON.stringify(state), 'utf8');
  const jsonMb = r2(jsonBytes / (1024 * 1024));

  // Total tokens if dumping the entire database into an LLM context window
  let totalRoomTokens = 0;
  for (const r of Object.values(state.rooms)) {
    totalRoomTokens += Engine.estimateTokens(`${r.title}\n${r.subject}\n${r.body}`);
  }
  let totalMsgTokens = 0;
  for (const m of state.messages) {
    totalMsgTokens += Engine.estimateTokens(m.text);
  }
  const controlDumpTokens = totalRoomTokens + totalMsgTokens;

  // Run 20 queries (alternating cleared-chat marker code & topic title)
  const queries = [];
  for (let i = 0; i < needleCount; i++) {
    queries.push({
      idx: i,
      slug: TOPICS[i][0],
      query: i % 2 === 0 ? TOPICS[i][3] : TOPICS[i][1],
      kind: i % 2 === 0 ? 'cleared_code' : 'topic_title'
    });
  }

  let top1Hits = 0;
  let top5Hits = 0;
  let staleLeaks = 0;
  let probationOverrides = 0;
  const trtTokens = [];
  const queryMs = [];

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
    queryMs.push(performance.now() - t0);
    trtTokens.push(Engine.estimateTokens(retrievedText));

    const expectedId = `room-b3-${q.slug}`;
    if (sr.results[0] && sr.results[0].room_id === expectedId) top1Hits++;
    if (sr.results.some(r => r.room_id === expectedId)) top5Hits++;
    if (sr.results.some(r => r.state === 'STALE')) staleLeaks++;
    if (sr.results[0] && String(sr.results[0].room_id || '').startsWith('room-b3-prob-')) probationOverrides++;
  }

  // Measure compute_room_relatedness latency honestly (3 samples per scale)
  const relMs = [];
  const relSamples = targetN >= 2500 ? 1 : 3;
  for (let i = 0; i < relSamples; i++) {
    const t0 = performance.now();
    Engine.compute_room_relatedness(state, `room-b3-${TOPICS[i][0]}`, { limit: 5 });
    relMs.push(performance.now() - t0);
  }

  const avgTrtTok = mean(trtTokens);
  const reductionPct = ((controlDumpTokens - avgTrtTok) / Math.max(1, controlDumpTokens)) * 100;
  const multiplier = controlDumpTokens / Math.max(1, avgTrtTok);

  return {
    target_rooms: targetN,
    total_rooms: totalRooms,
    total_messages: totalMessages,
    planted: { needles: needleCount, stale_twins: staleCount, probation_distractors: probCount },
    build_ms: r2(buildMs),
    json_state_mb: jsonMb,
    control_dump_tokens: Math.round(controlDumpTokens),
    penny_avg_tokens: Math.round(avgTrtTok),
    token_reduction_pct: r2(reductionPct),
    token_savings_multiplier: r2(multiplier),
    top1_accuracy_pct: r2((top1Hits / queries.length) * 100),
    top5_accuracy_pct: r2((top5Hits / queries.length) * 100),
    stale_leak_rate_pct: r2((staleLeaks / queries.length) * 100),
    probation_override_rate_pct: r2((probationOverrides / queries.length) * 100),
    avg_query_ms: r2(mean(queryMs)),
    cold_query_ms: r2(queryMs[0] || 0),
    warm_query_ms: r2(queryMs.length > 1 ? mean(queryMs.slice(1)) : (queryMs[0] || 0)),
    p95_query_ms: r2(p95(queryMs)),
    avg_relatedness_ms: r2(mean(relMs)),
    queries_run: queries.length
  };
}

function main() {
  console.log('Running Penny Infinite-Memory Scaling Curve Benchmark (strictly in-memory)...\n');
  const points = [];
  for (const n of SCALES) {
    const pt = measureScale(n);
    points.push(pt);
    console.log(
      `N=${String(pt.total_rooms).padStart(4)} rooms | ` +
      `msgs=${String(pt.total_messages).padStart(4)} | ` +
      `dump=${String(pt.control_dump_tokens).padStart(7)} tok | ` +
      `penny=${String(pt.penny_avg_tokens).padStart(4)} tok (${String(pt.token_savings_multiplier).padStart(6)}x) | ` +
      `top1=${String(pt.top1_accuracy_pct).padStart(5)}% | ` +
      `stale=${pt.stale_leak_rate_pct}% | ` +
      `prob=${pt.probation_override_rate_pct}% | ` +
      `q=${String(pt.avg_query_ms).padStart(6)}ms (p95 ${pt.p95_query_ms}ms) | ` +
      `rel=${pt.avg_relatedness_ms}ms | ` +
      `${pt.json_state_mb} MB`
    );
  }

  const out = {
    version: 'V3.7-scaling-v1',
    ran_at: new Date().toISOString(),
    node_version: process.version,
    scales: SCALES,
    methodology: '20 grounded needles (10 queried by cleared-chat marker code, 10 by topic title) + up to 10 STALE superseded twins + up to 10 PROBATION ungrounded drafts + realistic overlapping-vocabulary filler rooms and proportional archived chat turns. Strictly in-memory; live exocortex_console.json untouched.',
    points
  };

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, JSON.stringify(out, null, 2), 'utf8');
  console.log(`\nSaved scaling scorecard: ${OUT_PATH}`);
}

main();
