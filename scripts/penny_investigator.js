'use strict';

// Thin CLI wrapper around Engine.investigate_rooms()
// (Lean 4.37.0-verified evalInvestigatorLens + Anchor-first Salience-Cluster Walk).
// Strictly read-only on exocortex_console.json (never mutates live state).

const fs = require('fs');
const path = require('path');

const PROJECT_DIR = path.resolve(__dirname, '..');
const CONSOLE_PATH = path.join(PROJECT_DIR, 'exocortex_console.json');
const AUDITS_DIR = path.join(PROJECT_DIR, 'audits');
const Engine = require(path.join(PROJECT_DIR, 'exocortex_engine.js'));

function parseArgs(argv) {
  const opts = { lens: 'code-architecture', project: 'all', top: 6, save: false, input: '', includeStale: false, listLenses: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--lens' && argv[i + 1]) opts.lens = argv[++i];
    else if (a === '--project' && argv[i + 1]) opts.project = argv[++i];
    else if (a === '--top' && argv[i + 1]) opts.top = Math.max(1, Math.min(25, Number(argv[++i]) || 6));
    else if (a === '--input' && argv[i + 1]) opts.input = argv[++i];
    else if (a === '--include-stale') opts.includeStale = true;
    else if (a === '--list-lenses') opts.listLenses = true;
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

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.listLenses) {
    const lenses = Engine.list_investigator_lenses();
    console.log('\n=== Built-In Penny Investigator Domain Lenses ===');
    for (const l of lenses) {
      console.log(`  - ${l.id}: ${l.title} (${l.rule_count} rules: ${l.rule_ids.join(', ')})`);
      console.log(`    ${l.description}`);
    }
    return;
  }

  const inputPath = resolveInputPath(opts.input);
  if (!fs.existsSync(inputPath)) {
    console.error(`Console state file not found: ${inputPath}`);
    process.exit(1);
  }

  const rawState = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
  const report = Engine.investigate_rooms(rawState, {
    lens: opts.lens,
    project_id: opts.project,
    top: opts.top,
    include_stale: opts.includeStale
  });

  if (!report || !report.ok) {
    console.error(report && report.error ? report.error : 'Investigation failed.');
    process.exit(1);
  }

  console.log(`\n=== Penny Investigator Lab Report ===`);
  console.log(`Lens   : ${report.lens.title} (${report.lens.id})`);
  console.log(`Project: ${report.project_id} (top ${report.top} salience-ranked rooms per rule)\n`);

  for (const rr of report.rules) {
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
  if (!report.cross_project_bridges || !report.cross_project_bridges.length) {
    console.log('  (None above 20% relatedness threshold for this scope.)');
  } else {
    for (const b of report.cross_project_bridges) {
      console.log(`  ${Number(b.relatedness_pct).toFixed(1)}% | [${b.from_project}] ${b.from_title}  <-->  [${b.to_project}] ${b.to_title}`);
    }
  }

  if (opts.save) {
    if (!fs.existsSync(AUDITS_DIR)) fs.mkdirSync(AUDITS_DIR, { recursive: true });
    const outFile = path.join(AUDITS_DIR, `investigator_lab_report_${report.lens.id}_${report.project_id}.json`);
    fs.writeFileSync(outFile, JSON.stringify(report, null, 2), 'utf8');
    console.log(`\nSaved Lab Report JSON: ${outFile}`);
  }
}

main();
