'use strict';

// General-Purpose Investigator & Domain Lens Prototype for Penny (Exocortex)
// Implements the Lean 4.37.0-verified evalInvestigatorLens(o) verdict classifier
// and Anchor-first Salience-Cluster Walk via Engine.compute_room_relatedness().
// Strictly read-only on exocortex_console.json (never mutates live state).

const fs = require('fs');
const path = require('path');

const PROJECT_DIR = path.resolve(__dirname, '..');
const CONSOLE_PATH = path.join(PROJECT_DIR, 'exocortex_console.json');
const AUDITS_DIR = path.join(PROJECT_DIR, 'audits');
const Engine = require(path.join(PROJECT_DIR, 'exocortex_engine.js'));

// Matches Lean 4.37.0 verified theorem in leaf room:
//   Leaf: Anchor-Requirement-Contradiction Investigator Gate
function evalInvestigatorLens({ anchorPresent, requirementPresent, lawContradicted }) {
  if (lawContradicted) return 'contradictionAnomaly';
  if (anchorPresent && !requirementPresent) return 'missingElementGap';
  if (anchorPresent && requirementPresent) return 'verifiedSupports';
  return 'notApplicable';
}

const DOMAIN_LENSES = {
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

function parseArgs(argv) {
  const opts = { lens: 'code-architecture', project: 'all', top: 6, save: false, input: '' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--lens' && argv[i + 1]) opts.lens = argv[++i];
    else if (a === '--project' && argv[i + 1]) opts.project = argv[++i];
    else if (a === '--top' && argv[i + 1]) opts.top = Math.max(1, Math.min(25, Number(argv[++i]) || 6));
    else if (a === '--input' && argv[i + 1]) opts.input = argv[++i];
    else if (a === '--save') opts.save = true;
    else if (a === '--no-save') opts.save = false;
  }
  return opts;
}

function resolveInputPath(inputArg) {
  if (!inputArg) return CONSOLE_PATH;
  if (path.isAbsolute(inputArg)) return inputArg;
  const fromCwd = path.resolve(process.cwd(), inputArg);
  if (fs.existsSync(fromCwd)) return fromCwd;
  return path.resolve(PROJECT_DIR, inputArg);
}

function getRoomFullText(room) {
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

function findMatchedTerms(text, terms) {
  return terms.filter(t => {
    const needle = String(t).toLowerCase();
    if (needle.includes(' ') || needle.includes('-')) return text.includes(needle);
    const re = new RegExp(`\\b${needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i');
    return re.test(text);
  });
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

function runLensRule(baseState, rule, projectId, topN, contradictedIds) {
  // Deep clone strictly in memory — never mutate live console JSON
  const cloned = JSON.parse(JSON.stringify(baseState));
  const probeId = `__inv_probe_${rule.id.toLowerCase()}`;
  cloned.rooms[probeId] = {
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

  const rel = Engine.compute_room_relatedness(cloned, probeId, {
    project_id: projectId,
    limit: topN,
    include_methods: false,
    include_stale: false
  });

  if (!rel || !rel.ok) {
    return { rule_id: rule.id, rule_name: rule.name, error: rel ? rel.error : 'relatedness_failed', findings: [] };
  }

  const findings = [];
  for (const cand of (rel.ranked || [])) {
    if (cand.room_id === probeId) continue;
    const room = baseState.rooms[cand.room_id];
    if (!room) continue;
    const text = getRoomFullText(room);
    const matchedAnchors = findMatchedTerms(text, rule.anchorTerms);
    const matchedReqs = findMatchedTerms(text, rule.requirementTerms);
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
      missing_requirement_hint: (anchorPresent && !requirementPresent)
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

function findCrossProjectBridges(baseState, sourceProjectId, limit = 5) {
  if (!sourceProjectId || sourceProjectId === 'all') return [];
  const sourceRooms = Object.values(baseState.rooms || {}).filter(
    r => r && r.project_id === sourceProjectId && r.state !== 'STALE' && r.kind !== 'method'
  );
  const bridges = [];
  for (const src of sourceRooms) {
    const rel = Engine.compute_room_relatedness(baseState, src.id, {
      project_id: 'all',
      limit: 12,
      include_methods: false,
      include_stale: false
    });
    if (!rel || !rel.ok) continue;
    for (const cand of (rel.ranked || [])) {
      const targetRoom = baseState.rooms[cand.room_id];
      if (!targetRoom || !targetRoom.project_id || targetRoom.project_id === sourceProjectId || targetRoom.project_id === 'system') continue;
      if (cand.relatedness_pct < 20) continue;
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

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const lens = DOMAIN_LENSES[opts.lens];
  if (!lens) {
    console.error(`Unknown lens "${opts.lens}". Available: ${Object.keys(DOMAIN_LENSES).join(', ')}`);
    process.exit(1);
  }
  const inputPath = resolveInputPath(opts.input);
  if (!fs.existsSync(inputPath)) {
    console.error(`Console state file not found: ${inputPath}`);
    process.exit(1);
  }

  const rawState = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
  const baseState = Engine.ensureConsoleState(rawState);
  const contradictedIds = collectContradictedRoomIds(baseState);

  const ruleReports = lens.rules.map(rule => runLensRule(baseState, rule, opts.project, opts.top, contradictedIds));
  const crossBridges = findCrossProjectBridges(baseState, opts.project, 5);

  const report = {
    generated_at: new Date().toISOString(),
    engine: 'penny_investigator_v1 (Lean 4.37.0 evalInvestigatorLens)',
    lens: { id: lens.id, title: lens.title, description: lens.description },
    project_id: opts.project,
    top_n: opts.top,
    rules: ruleReports,
    cross_project_bridges: crossBridges
  };

  console.log(`\n=== Penny Investigator Lab Report ===`);
  console.log(`Lens   : ${lens.title} (${lens.id})`);
  console.log(`Project: ${opts.project} (top ${opts.top} salience-ranked rooms per rule)\n`);

  for (const rr of ruleReports) {
    if (rr.error) {
      console.log(`[${rr.rule_id}] ${rr.rule_name} -> ERROR: ${rr.error}`);
      continue;
    }
    console.log(`[${rr.rule_id}] ${rr.rule_name} (compared ${rr.total_compared} rooms) | contra=${rr.counts.contradictionAnomaly} gap=${rr.counts.missingElementGap} ok=${rr.counts.verifiedSupports} n/a=${rr.counts.notApplicable}`);
    for (const f of rr.findings) {
      const pct = Number(f.relatedness_pct || 0).toFixed(1).padStart(5, ' ');
      console.log(`  ${pct}% | ${f.verdict.padEnd(20, ' ')} | ${f.title} (${f.room_id})`);
      if (f.matched_anchors.length || f.matched_requirements.length) {
        console.log(`         anchors=[${f.matched_anchors.join(', ')}] reqs=[${f.matched_requirements.join(', ')}]`);
      }
      if (f.missing_requirement_hint) {
        console.log(`         GAP: ${f.missing_requirement_hint}`);
      }
    }
    console.log('');
  }

  console.log(`--- Cross-Project BRIDGES_TO Candidates (Structural Analogy Hints) ---`);
  if (!crossBridges.length) {
    console.log('  (None above 20% relatedness threshold for this scope.)');
  } else {
    for (const b of crossBridges) {
      console.log(`  ${Number(b.relatedness_pct).toFixed(1)}% | [${b.from_project}] ${b.from_title}  <-->  [${b.to_project}] ${b.to_title}`);
    }
  }

  if (opts.save) {
    if (!fs.existsSync(AUDITS_DIR)) fs.mkdirSync(AUDITS_DIR, { recursive: true });
    const outFile = path.join(AUDITS_DIR, `investigator_lab_report_${lens.id}_${opts.project}.json`);
    fs.writeFileSync(outFile, JSON.stringify(report, null, 2), 'utf8');
    console.log(`\nSaved Lab Report JSON: ${outFile}`);
  }
}

main();
