#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const readline = require('readline');
const ExocortexEngine = require('./exocortex_engine.js');
const pennyIo = require('./penny_io.js');

// Load .env without overwriting explicit environment variables
for (const envPath of [path.join(__dirname, '.env'), path.resolve(__dirname, '..', '.env')]) {
  try {
    if (fs.existsSync(envPath)) {
      const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eq = trimmed.indexOf('=');
        if (eq <= 0) continue;
        const k = trimmed.slice(0, eq).trim();
        const v = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
        if (k && process.env[k] === undefined) process.env[k] = v;
      }
    }
  } catch (_) {}
}

const DATA_DIR = process.env.PENNY_DATA_DIR ? path.resolve(process.env.PENNY_DATA_DIR) : __dirname;
const CONSOLE_PATH = path.join(DATA_DIR, 'exocortex_console.json');
const LOCAL_TOKEN_PATH = path.join(DATA_DIR, 'exocortex_local_token.txt');
const DEFAULT_SERVER_URL = (process.env.PENNY_SERVER_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const DEFAULT_GEMINI_KEY = '';

function printHelp() {
  console.log(`Penny Infinite Console CLI (Exocortex V4)

Usage:
  penny                         Launch interactive full-screen TUI console
  penny --plain                 Launch plain readline REPL console
  penny --upload <path>         Upload a note file or project folder into Penny
  penny "your message"          Send a one-shot message and print Penny's reply
  penny --ask "msg" [--look 10-15] [--offline]
  penny --help                  Show this help

Scroll & Viewport Attention (TUI):
  PgUp / PgDn / Mouse Wheel     Scroll up to pull older messages into Penny's active Zone
  Home / End                    Jump to top or latest tail (returns to tail mode)

Slash Commands:
  /tree                         Show full memory tree (topics, notes, open questions)
  /project [list|switch|create] Manage isolated projects
  /room                         Inspect current topic, saved rules, and connections
  /ste                          Inspect/compile active room Formal STE spec
  /rulebook                     Read Formal STE <-> Lean 4 Language Rulebook (AI + Human)
  /certify                      Check cross-room STE consistency & batch Lean 4 certification
  /generate [step|all]          Step through or assemble project output via generate_program
  /urgent | /next               Rank blockers (foundation-first) or jump to #1 blocker
  /missing                      Check operational completeness & missing details
  /questions                    List open questions and clashes
  /focus                        Show what Penny sees right now
  /upload <path>                Ingest a note file or project folder
  /rooms | /enter <room_id>     List or switch topics
  /peek [room_id]               Peek sub-topic titles without loading bodies
  /split | /collapse [summary]  Split large topic or verify with Lean 4 & collapse
  /look <seq|start-end>         Pull older messages into next turn's Zone
  /pin <seq> | /unpin [seq]     Pin or unpin a message in The Zone
  /approve | /decline           Resolve latest pending question/clash
  /resolve-clash [room] <why>   Retire solved clash edge & clear CONTESTED state
  /quit                         Exit console`);
}

function parseCliArgs(argv) {
  const opts = {
    help: false,
    plain: false,
    offline: false,
    uploadPath: '',
    lookSeqs: [],
    ask: '',
    positional: []
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--plain') opts.plain = true;
    else if (a === '--offline') opts.offline = true;
    else if (a === '--upload' && argv[i + 1]) {
      opts.uploadPath = String(argv[++i]);
    } else if (a === '--look' && argv[i + 1]) {
      opts.lookSeqs.push(...parseSeqSpec(argv[++i]));
    } else if (a === '--ask' && argv[i + 1]) {
      opts.ask = String(argv[++i]);
    } else if (!a.startsWith('-')) {
      opts.positional.push(a);
    }
  }
  if (!opts.ask && opts.positional.length) {
    opts.ask = opts.positional.join(' ');
  }
  return opts;
}

function parseSeqSpec(spec) {
  const out = [];
  for (const part of String(spec || '').split(',')) {
    const p = part.trim();
    const range = p.match(/^(\d+)\s*-\s*(\d+)$/);
    if (range) {
      const s = Math.min(Number(range[1]), Number(range[2]));
      const e = Math.max(Number(range[1]), Number(range[2]));
      for (let k = s; k <= e && out.length < 40; k++) out.push(k);
    } else if (/^\d+$/.test(p)) {
      out.push(Number(p));
    }
  }
  return Array.from(new Set(out));
}

function readLocalToken() {
  try {
    if (fs.existsSync(LOCAL_TOKEN_PATH)) return fs.readFileSync(LOCAL_TOKEN_PATH, 'utf8').trim();
  } catch (_) {}
  return '';
}

function readLocalConsoleState() {
  return pennyIo.readConsoleStateFile(CONSOLE_PATH, ExocortexEngine, { createIfMissing: true });
}

function writeLocalConsoleState(cState) {
  return pennyIo.writeConsoleStateFile(CONSOLE_PATH, cState, ExocortexEngine);
}

function httpRequestJson(urlStr, method, headers, bodyObj, timeoutMs = 25000) {
  return pennyIo.httpRequestJson(urlStr, {
    method,
    headers: headers || {},
    body: bodyObj,
    timeoutMs,
    timeoutMessage: 'HTTP_TIMEOUT'
  }).then(r => ({ status: r.status, json: r.json }));
}

function callGeminiDirect(apiKey, model, systemInstruction, prompt) {
  return new Promise((resolve, reject) => {
    const cleanKey = String(apiKey || '').trim();
    if (!cleanKey) { reject(new Error('NO_API_KEY')); return; }
    const modelName = String(model || 'gemini-2.5-flash').replace(/[^a-zA-Z0-9._-]/g, '');
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`;
    httpRequestJson(url, 'POST', { 'X-goog-api-key': cleanKey }, {
      systemInstruction: systemInstruction ? { parts: [{ text: systemInstruction }] } : undefined,
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.3 }
    }, 25000).then(res => {
      if (res.status < 200 || res.status >= 300) {
        reject(new Error(`GEMINI_HTTP_${res.status}`));
        return;
      }
      const rawText = String(res.json?.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
      const cleaned = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
      if (cleaned.startsWith('{') && cleaned.endsWith('}')) {
        try {
          const parsed = JSON.parse(cleaned);
          if (parsed && typeof parsed.reply === 'string') { resolve(parsed); return; }
        } catch (_) {}
      }
      resolve({ reply: rawText || 'Logged.' });
    }).catch(reject);
  });
}

class PennyBackendClient {
  constructor(opts = {}) {
    this.offlineFlag = Boolean(opts.offline);
    this.serverOnline = false;
    this.state = readLocalConsoleState();
    this.lastReceipt = null;
    this.lastGradient = null;
  }

  authHeaders() {
    const tok = readLocalToken();
    return tok ? { Authorization: `LocalToken ${tok}`, 'X-Penny-User': 'cli' } : {};
  }

  async init() {
    if (this.offlineFlag) {
      this.serverOnline = false;
      this.state = readLocalConsoleState();
      return;
    }
    try {
      const res = await httpRequestJson(`${DEFAULT_SERVER_URL}/api/console/state`, 'GET', this.authHeaders(), undefined, 1500);
      if (res.status === 200 && res.json && res.json.ok && res.json.state) {
        this.serverOnline = true;
        this.state = ExocortexEngine.ensureConsoleState(res.json.state);
        return;
      }
    } catch (_) {}
    this.serverOnline = false;
    this.state = readLocalConsoleState();
  }

  async refreshState() {
    if (!this.serverOnline) {
      this.state = readLocalConsoleState();
      return this.state;
    }
    try {
      const res = await httpRequestJson(`${DEFAULT_SERVER_URL}/api/console/state`, 'GET', this.authHeaders(), undefined, 2500);
      if (res.status === 200 && res.json && res.json.state) {
        this.state = ExocortexEngine.ensureConsoleState(res.json.state);
      }
    } catch (_) {}
    return this.state;
  }

  async sendChat(message, viewportSeqs = []) {
    if (this.serverOnline) {
      try {
        const res = await httpRequestJson(`${DEFAULT_SERVER_URL}/api/console/chat`, 'POST', this.authHeaders(), {
          message,
          viewport_message_seqs: viewportSeqs,
          pinned_seqs: this.state.pinned_seqs,
          active_room_id: this.state.active_room_id,
          device_id: 'cli',
          offline: this.offlineFlag
        }, 30000);
        if (res.status === 200 && res.json && res.json.ok) {
          this.state = ExocortexEngine.ensureConsoleState(res.json.state);
          this.lastReceipt = res.json.receipt;
          this.lastGradient = res.json.gradient;
          return res.json;
        }
      } catch (_) {
        this.serverOnline = false;
      }
    }

    // In-process fallback (works even when server.js is stopped)
    const cState = readLocalConsoleState();
    const assembled = ExocortexEngine.assembleZonePromptPayload(cState, {
      userMessage: message,
      viewportMessageSeqs: viewportSeqs,
      pinnedSeqs: cState.pinned_seqs,
      activeRoomId: cState.active_room_id
    });
    const userMessage = ExocortexEngine.appendMessage(cState, {
      role: 'user',
      text: message,
      device_id: 'cli',
      room_id: cState.active_room_id,
      viewport_snapshot: viewportSeqs
    });

    const apiKey = this.offlineFlag ? '' : String(process.env.GEMINI_API_KEY || DEFAULT_GEMINI_KEY || '').trim();
    let llmMeta = {};
    let replyText = '';
    let usedGemini = false;
    if (apiKey) {
      try {
        const parsed = await callGeminiDirect(apiKey, 'gemini-2.5-flash', assembled.systemInstruction, assembled.prompt);
        if (parsed && parsed.reply) {
          replyText = parsed.reply.trim();
          llmMeta = parsed;
          usedGemini = true;
        }
      } catch (_) {}
    }

    if (!replyText) {
      const room = cState.rooms[cState.active_room_id];
      const pulled = assembled.receipt.viewport_boosted_seqs.length
        ? ` Pulled scrolled-up #${assembled.receipt.viewport_boosted_seqs.join(', #')} into Zone.`
        : '';
      replyText = `[Offline Gatekeeper · ${room ? room.title : cState.active_room_id}] Saved.${pulled} (${assembled.receipt.zone_tokens_est} Zone tok / ${assembled.receipt.faded_message_count} faded).`;
    }

    const assistantMessage = ExocortexEngine.appendMessage(cState, {
      role: 'assistant',
      text: replyText,
      device_id: 'cli',
      room_id: cState.active_room_id,
      context_receipt: Object.assign({}, assembled.receipt, { usedGemini })
    });
    const gate = ExocortexEngine.runBackgroundGatekeeper(cState, userMessage, assistantMessage, llmMeta);
    this.state = writeLocalConsoleState(cState);
    this.lastReceipt = assembled.receipt;
    this.lastGradient = assembled.gradient;
    return {
      ok: true,
      usedGemini,
      userMessage,
      assistantMessage,
      receipt: assembled.receipt,
      gradient: assembled.gradient,
      proposals: gate.pending_proposals,
      state: this.state
    };
  }

  async controller(action, params = {}) {
    if (this.serverOnline) {
      try {
        const res = await httpRequestJson(`${DEFAULT_SERVER_URL}/api/console/controller`, 'POST', this.authHeaders(), Object.assign({ action }, params), 10000);
        if (res.status === 200 && res.json && res.json.ok) {
          this.state = ExocortexEngine.ensureConsoleState(res.json.state);
          return res.json.result;
        }
        return { ok: false, error: (res.json && res.json.error) || `HTTP ${res.status}` };
      } catch (_) {
        this.serverOnline = false;
      }
    }

    const cState = readLocalConsoleState();
    let result = { ok: false, error: `Unknown action "${action}"` };
    if (action === 'enter_room') result = ExocortexEngine.enter_room(cState, params.room_id);
    else if (action === 'peek_subrooms') result = ExocortexEngine.peek_subrooms(cState, params.room_id);
    else if (action === 'pull_via_web') result = ExocortexEngine.pull_via_web(cState, params.edge_id, params.query_constraint || '');
    else if (action === 'split_room') result = ExocortexEngine.split_room(cState, params.room_id);
    else if (action === 'verify_and_collapse') result = ExocortexEngine.verify_and_collapse(cState, params.room_id, params.proof_payload || {});
    else if (action === 'resolve_proposal') result = ExocortexEngine.resolveProposal(cState, params.proposal_id, params.decision);
    else if (action === 'list_projects') result = ExocortexEngine.list_projects(cState);
    else if (action === 'create_project') result = ExocortexEngine.create_project(cState, params);
    else if (action === 'switch_project') result = ExocortexEngine.switch_project(cState, params.project_id);
    else if (action === 'get_urgency') result = { ok: true, urgency: ExocortexEngine.computeCompletionPull(cState, { project_id: params.project_id }) };
    else if (action === 'pull_next_urgent') result = ExocortexEngine.pull_next_urgent(cState, { skip_room_id: params.skip_room_id || null });
    else if (action === 'check_completeness') result = { ok: true, completeness: ExocortexEngine.analyzeOperationalCompleteness(cState, { project_id: params.project_id }) };
    else if (action === 'resolve_contradiction') result = ExocortexEngine.resolve_contradiction(cState, params);
    else if (action === 'pin_seq') {
      const seq = Number(params.seq);
      if (Number.isFinite(seq) && seq > 0 && !cState.pinned_seqs.includes(seq)) cState.pinned_seqs.push(seq);
      result = { ok: true, pinned_seqs: cState.pinned_seqs };
    } else if (action === 'unpin_seq') {
      const seq = Number(params.seq);
      cState.pinned_seqs = Number.isFinite(seq) ? cState.pinned_seqs.filter(s => s !== seq) : [];
      result = { ok: true, pinned_seqs: cState.pinned_seqs };
    }
    if (result.ok) this.state = writeLocalConsoleState(cState);
    return result;
  }

  async verifyAndCollapseActiveRoom(opts = {}) {
    const cState = readLocalConsoleState();
    const roomId = opts.room_id || (this.state && this.state.active_room_id) || cState.active_room_id;
    const rooms = (this.state && this.state.rooms) || cState.rooms || {};
    const room = rooms[roomId] || cState.rooms[roomId];
    if (!room) return { ok: false, code: 'ERR_ROOM_NOT_FOUND', error: `Room "${roomId}" not found.` };

    let leanCode = String(opts.lean_code || '').trim();
    if (!leanCode && room.lean_verification && room.lean_verification.lean_code) {
      leanCode = String(room.lean_verification.lean_code).trim();
    }
    if (!leanCode) {
      leanCode = ExocortexEngine.draftLeanProofStubFromRoom(room);
    }

    if (this.serverOnline) {
      try {
        const res = await httpRequestJson(`${DEFAULT_SERVER_URL}/api/lean/verify`, 'POST', this.authHeaders(), {
          lean_code: leanCode,
          room_id: room.id,
          collapse_on_pass: true,
          summary: opts.summary || undefined,
          apiKey: this.offlineFlag ? '' : String(process.env.GEMINI_API_KEY || DEFAULT_GEMINI_KEY || '').trim()
        }, 35000);
        if (res.json && res.json.state) {
          this.state = ExocortexEngine.ensureConsoleState(res.json.state);
        }
        const ver = res.json && res.json.verification;
        const col = res.json && res.json.collapse_result;
        if (res.status === 200 && res.json && res.json.ok && col && col.ok) {
          return { ok: true, verification: ver, collapse_result: col };
        }
        return {
          ok: false,
          code: (col && col.code) || (ver && ver.code) || (res.json && res.json.code) || 'ERR_LEAN_COMPILE_FAIL',
          error: (col && col.error) || (ver && ver.error) || (res.json && res.json.error) || `HTTP ${res.status}`
        };
      } catch (_) {
        this.serverOnline = false;
      }
    }

    const { runRealLean4Verify } = require('./server.js');
    const ver = await runRealLean4Verify(leanCode);
    if (!ver || !ver.ok) {
      return {
        ok: false,
        code: (ver && ver.code) || 'ERR_LEAN_COMPILE_FAIL',
        error: (ver && ver.error) || 'Lean 4 verification failed.'
      };
    }
    const freshState = readLocalConsoleState();
    const col = ExocortexEngine.verify_and_collapse(freshState, room.id, {
      lean_code: leanCode,
      lean_verification: ver,
      summary: opts.summary || undefined
    });
    if (col && col.ok) {
      this.state = writeLocalConsoleState(freshState);
      return { ok: true, verification: ver, collapse_result: col };
    }
    return col || { ok: false, code: 'ERR_COLLAPSE_FAILED', error: 'Collapse failed.' };
  }

  async ingestFiles(files, projectTitle = '') {
    if (this.serverOnline) {
      try {
        const res = await httpRequestJson(`${DEFAULT_SERVER_URL}/api/console/ingest`, 'POST', this.authHeaders(), {
          files,
          projectTitle,
          device_id: 'cli'
        }, 20000);
        if (res.status === 200 && res.json && res.json.ok) {
          this.state = ExocortexEngine.ensureConsoleState(res.json.state);
          return res.json.ingest;
        }
        return { ok: false, error: (res.json && res.json.error) || `HTTP ${res.status}` };
      } catch (_) {
        this.serverOnline = false;
      }
    }
    const cState = readLocalConsoleState();
    const res = ExocortexEngine.ingestDocuments(cState, files, { projectTitle, device_id: 'cli' });
    if (res.ok) this.state = writeLocalConsoleState(cState);
    return res;
  }
}

const CLI_ALLOWED_EXT = /\.(txt|md|markdown|js|ts|jsx|tsx|py|gs|html|css|json|csv|yaml|yml|log)$/i;
const CLI_IGNORED_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.firebase', '__pycache__']);

function collectUploadFilesFromDisk(targetPath) {
  const resolved = path.resolve(String(targetPath || '').replace(/^["']|["']$/g, '').trim());
  if (!resolved || !fs.existsSync(resolved)) {
    return { ok: false, error: `Path not found: ${resolved}` };
  }
  const files = [];
  const stat = fs.statSync(resolved);
  const rootName = path.basename(resolved);

  const tryReadFile = (fullPath, relPath) => {
    if (files.length >= 40) return;
    if (!CLI_ALLOWED_EXT.test(fullPath)) return;
    try {
      const st = fs.statSync(fullPath);
      if (!st.isFile() || st.size <= 0 || st.size > 150 * 1024) return;
      const content = fs.readFileSync(fullPath, 'utf8');
      if (!/\u0000/.test(content.slice(0, 1024)) && content.trim().length > 0) {
        files.push({ name: path.basename(fullPath), relativePath: relPath.replace(/\\/g, '/'), content });
      }
    } catch (_) {}
  };

  if (stat.isFile()) {
    tryReadFile(resolved, rootName);
    return files.length ? { ok: true, files, projectTitle: '' } : { ok: false, error: 'File is empty, binary, >150 KB, or unsupported type.' };
  }

  const walk = (dir) => {
    if (files.length >= 40) return;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (files.length >= 40) break;
      if (ent.isDirectory()) {
        if (!CLI_IGNORED_DIRS.has(ent.name) && !ent.name.startsWith('.')) {
          walk(path.join(dir, ent.name));
        }
      } else if (ent.isFile()) {
        const full = path.join(dir, ent.name);
        const rel = path.join(rootName, path.relative(resolved, full));
        tryReadFile(full, rel);
      }
    }
  };
  walk(resolved);
  return files.length
    ? { ok: true, files, projectTitle: rootName }
    : { ok: false, error: `No readable note/code files found inside ${resolved}` };
}

async function handleSlashCommand(backend, raw, manualLookSet) {
  const parts = raw.slice(1).trim().split(/\s+/);
  const cmd = (parts[0] || '').toLowerCase();
  const arg1 = parts[1] || '';
  const rest = parts.slice(1).join(' ');

  if (cmd === 'quit' || cmd === 'exit' || cmd === 'q') return { exit: true };
  if (cmd === 'help') {
    return {
      output: 'Commands: /tree, /project [list|switch|create], /room, /ste, /rulebook, /certify, /generate [step|all], /urgent, /next, /missing, /questions, /focus, /upload <path>, /rooms, /enter <id>, /peek [id], /split, /collapse [--file path | summary], /look <seq|a-b>, /pin <seq>, /unpin [seq], /approve, /decline, /resolve-clash [room_id] <reason>, /quit',
      multiline: true
    };
  }
  if (cmd === 'project' || cmd === 'projects') {
    const sub = (arg1 || 'list').toLowerCase();
    if (sub === 'list' || !arg1) {
      const lp = await backend.controller('list_projects');
      if (!lp.ok) return { output: `Error: ${lp.error}` };
      const lines = (lp.projects || []).map(p =>
        `${p.is_active ? '* ' : '  '}[${p.id}] ${p.title} (${p.room_count} rooms, ${p.verified_count}/${p.total_topics} verified, ${p.blocker_count} blockers)`
      );
      return { output: `Projects (active: ${lp.active_project_id}):\n${lines.join('\n') || '  (none)'}`, multiline: true };
    }
    if (sub === 'switch' || sub === 'use') {
      const targetPid = parts[2] || '';
      if (!targetPid) return { output: 'Usage: /project switch <project_id>' };
      const sw = await backend.controller('switch_project', { project_id: targetPid });
      return { output: sw.ok ? `Switched to project [${sw.active_project_id}] (active room: ${sw.active_room_id})` : `Error: [${sw.code || 'ERR'}] ${sw.error}` };
    }
    if (sub === 'create' || sub === 'new') {
      const rawArgs = parts.slice(2).join(' ');
      if (!rawArgs) return { output: 'Usage: /project create <title> [--reason <why>]' };
      const reasonSplit = rawArgs.split(/\s+--reason\s+/i);
      const title = reasonSplit[0].trim();
      const reason = (reasonSplit[1] || '').trim() || `Created project "${title}" via Penny CLI.`;
      const cr = await backend.controller('create_project', { title, reason });
      return { output: cr.ok ? `Created project [${cr.project.id}] "${cr.project.title}" (active room: ${cr.active_room_id})` : `Error: [${cr.code || 'ERR'}] ${cr.error}` };
    }
    return { output: 'Usage: /project [list | switch <project_id> | create <title> [--reason <why>]]' };
  }
  if (cmd === 'urgent' || cmd === 'blockers') {
    return { output: ExocortexEngine.formatUrgencyView(backend.state), multiline: true };
  }
  if (cmd === 'next') {
    const r = await backend.controller('pull_next_urgent', {});
    if (!r.ok) return { output: `Error: ${r.error}` };
    if (r.completed || !r.target) return { output: 'All clear — no open blockers right now.' };
    return { output: `Entered #1 blocker [${r.target.score}/10 ${r.target.label}] ${r.target.title} (${r.target.room_id}) — ${r.target.reason}` };
  }
  if (cmd === 'missing' || cmd === 'whats-next' || cmd === 'completeness') {
    return { output: ExocortexEngine.formatCompletenessView(backend.state), multiline: true };
  }
  if (cmd === 'tree') {
    return { output: ExocortexEngine.formatTreeView(backend.state), multiline: true };
  }
  if (cmd === 'room' || cmd === 'topic') {
    return { output: ExocortexEngine.formatRoomView(backend.state, arg1 || null), multiline: true };
  }
  if (cmd === 'generate' || cmd === 'generate-program') {
    const isAll = !arg1 || arg1.toLowerCase() === 'all';
    const stepIdx = /^\d+$/.test(arg1) ? Number(arg1) : 0;
    const reqPayload = {
      project_id: backend.state.active_project_id,
      mode: isAll ? 'assemble_all' : 'step',
      step_index: stepIdx
    };
    if (backend.serverOnline) {
      try {
        const res = await httpRequestJson(`${DEFAULT_SERVER_URL}/api/console/generate-program`, 'POST', backend.authHeaders(), reqPayload, 30000);
        if (res.json && typeof res.json.ok === 'boolean') {
          return { output: ExocortexEngine.formatGenerateProgramView(res.json), multiline: true };
        }
      } catch (_) {}
    }
    const localGen = ExocortexEngine.generate_program(backend.state, reqPayload);
    return { output: ExocortexEngine.formatGenerateProgramView(localGen), multiline: true };
  }
  if (cmd === 'rulebook' || cmd === 'ste-rules') {
    return { output: ExocortexEngine.formatSteRulebookView(), multiline: true };
  }
  if (cmd === 'ste') {
    const rid = arg1 || backend.state.active_room_id;
    const room = backend.state.rooms && backend.state.rooms[rid];
    if (!room) return { output: `Room "${rid}" not found.` };
    const ste = String(room.ste_spec || '').trim();
    if (backend.serverOnline && ste) {
      try {
        const res = await httpRequestJson(`${DEFAULT_SERVER_URL}/api/ste/compile-verify`, 'POST', backend.authHeaders(), { room_id: rid, save_to_room: true }, 30000);
        if (res.json && res.json.formal_certificate) {
          return { output: `${ExocortexEngine.formatSteView(backend.state, rid)}\n\nCertificate: ${res.json.formal_certificate.verdict}`, multiline: true };
        }
      } catch (_) {}
    }
    if (ste) {
      const comp = ExocortexEngine.compileSteToLean(ste, { room_id: rid });
      const extra = comp.ok ? `Tier-0 OK (${comp.analysis.states_checked} states, ${comp.theorem_names.length} theorem(s), hash ${comp.spec_hash})` : `Tier-0 FAIL [${comp.code}]: ${comp.error}`;
      return { output: `${ExocortexEngine.formatSteView(backend.state, rid)}\n\n${extra}`, multiline: true };
    }
    return { output: ExocortexEngine.formatSteView(backend.state, rid), multiline: true };
  }
  if (cmd === 'certify') {
    if (backend.serverOnline) {
      try {
        const res = await httpRequestJson(`${DEFAULT_SERVER_URL}/api/ste/certify-project`, 'POST', backend.authHeaders(), { project_id: backend.state.active_project_id, verify_lean: true }, 45000);
        if (res.json && res.json.cross_room_consistency) {
          return { output: ExocortexEngine.formatCertificationView(res.json), multiline: true };
        }
      } catch (_) {}
    }
    const cross = ExocortexEngine.checkCrossRoomSteConsistency(backend.state, backend.state.active_project_id);
    return {
      output: ExocortexEngine.formatCertificationView({
        ok: cross.ok,
        project_id: cross.project_id,
        cross_room_consistency: cross,
        batch_lean_verification: null,
        room_certificates: [],
        accuracy_100_certified: false
      }),
      multiline: true
    };
  }
  if (cmd === 'questions' || cmd === 'clashes') {
    return { output: ExocortexEngine.formatQuestionsView(backend.state), multiline: true };
  }
  if (cmd === 'focus') {
    return { output: ExocortexEngine.formatFocusView(backend.state, Array.from(manualLookSet)), multiline: true };
  }
  if (cmd === 'upload') {
    if (!rest) return { output: 'Usage: /upload <file-or-folder-path>' };
    const collected = collectUploadFilesFromDisk(rest);
    if (!collected.ok) return { output: collected.error };
    const ingestRes = await backend.ingestFiles(collected.files, collected.projectTitle);
    if (!ingestRes.ok) return { output: `Upload error: ${ingestRes.error}` };
    return {
      output: `${ingestRes.summary}\n\n${ExocortexEngine.formatTreeView(backend.state)}`,
      multiline: true
    };
  }
  if (cmd === 'rooms') {
    const rooms = Object.values(backend.state.rooms || {});
    const lines = rooms.map(r => `${r.id === backend.state.active_room_id ? '* ' : '  '}[${r.id}] ${r.title} (${r.state}, ${r.message_seqs.length} msgs, ~${r.token_est} tok)`);
    return { output: 'Fractal Rooms:\n' + lines.join('\n') };
  }
  if (cmd === 'enter') {
    if (!arg1) return { output: 'Usage: /enter <room_id>' };
    const r = await backend.controller('enter_room', { room_id: arg1 });
    return { output: r.ok ? `Entered room [${r.room.id}] ${r.room.title}` : `Error: ${r.error}` };
  }
  if (cmd === 'peek') {
    const r = await backend.controller('peek_subrooms', { room_id: arg1 || backend.state.active_room_id });
    if (!r.ok) return { output: `Error: ${r.error}` };
    const subs = (r.subrooms || []).map(s => `  - [${s.id}] ${s.title} (${s.state})`).join('\n') || '  (no subrooms)';
    return { output: `Subrooms of ${r.parent_title} (Level-1 only, INV_2):\n${subs}` };
  }
  if (cmd === 'split') {
    const r = await backend.controller('split_room', { room_id: arg1 || backend.state.active_room_id });
    return { output: r.ok ? `Split ${r.parent_id} -> ${r.children.map(c => c.id).join(', ')}` : `Error: ${r.error}` };
  }
  if (cmd === 'collapse') {
    let leanCode = '';
    let summaryText = rest;
    if (arg1 === '--file' && parts[2]) {
      const leanPath = path.resolve(parts[2].replace(/^["']|["']$/g, ''));
      if (!fs.existsSync(leanPath)) return { output: `Error: Lean file not found: ${leanPath}` };
      leanCode = fs.readFileSync(leanPath, 'utf8');
      summaryText = parts.slice(3).join(' ');
    }
    const r = await backend.verifyAndCollapseActiveRoom({ lean_code: leanCode, summary: summaryText });
    if (!r.ok) return { output: `Collapse blocked [${r.code || 'ERR'}]: ${r.error}` };
    const col = r.collapse_result;
    const ver = r.verification || {};
    return { output: `Verified (${ver.lean_version || ver.engine || 'lean4'}) & collapsed [${col.collapsed_room_id}] -> active [${col.active_room_id}]` };
  }
  if (cmd === 'look') {
    manualLookSet.clear();
    if (arg1 && arg1 !== 'clear') {
      for (const s of parseSeqSpec(rest)) manualLookSet.add(s);
    }
    return { output: manualLookSet.size ? `Next turn will pull #${Array.from(manualLookSet).join(', #')} into Zone.` : 'Cleared manual /look pull.' };
  }
  if (cmd === 'pin') {
    const r = await backend.controller('pin_seq', { seq: Number(arg1) });
    return { output: r.ok ? `Pinned: ${r.pinned_seqs.map(s => '#' + s).join(', ')}` : `Error: ${r.error}` };
  }
  if (cmd === 'unpin') {
    const r = await backend.controller('unpin_seq', { seq: arg1 ? Number(arg1) : null });
    return { output: r.ok ? 'Updated pinned messages.' : `Error: ${r.error}` };
  }
  if (cmd === 'zone') {
    const preview = ExocortexEngine.assembleZonePromptPayload(backend.state, {
      viewportMessageSeqs: Array.from(manualLookSet),
      pinnedSeqs: backend.state.pinned_seqs
    });
    const rc = preview.receipt;
    return {
      output: `Zone Budget: ~${rc.zone_tokens_est}/${rc.max_zone_tokens} tok | Active: ${rc.active_room_id} | Full Rooms: ${rc.full_room_ids.join(', ')} | Dim: ${rc.dim_room_ids.join(', ') || 'none'} | Runes: ${rc.rune_count} | Faded Msgs: ${rc.faded_message_count}`
    };
  }
  if (cmd === 'approve' || cmd === 'decline') {
    const pending = (backend.state.proposals || []).filter(p => p.status === 'pending');
    if (!pending.length) return { output: 'No pending Gatekeeper proposals.' };
    const target = pending[pending.length - 1];
    const r = await backend.controller('resolve_proposal', {
      proposal_id: target.id,
      decision: cmd === 'approve' ? 'approved' : 'declined'
    });
    return { output: r.ok ? `${cmd.toUpperCase()}D [${target.kind}] ${target.title}` : `Error: ${r.error}` };
  }
  if (cmd === 'resolve-clash') {
    if (!rest) return { output: 'Usage: /resolve-clash [room_id] <reason>' };
    const hasExplicitRoom = Boolean(arg1 && backend.state.rooms && backend.state.rooms[arg1]);
    const roomId = hasExplicitRoom ? arg1 : backend.state.active_room_id;
    const reason = (hasExplicitRoom ? parts.slice(2).join(' ') : rest).trim();
    const r = await backend.controller('resolve_contradiction', { room_id: roomId, reason });
    return {
      output: r.ok
        ? `Retired ${r.retired_edge_ids.length} clash edge(s), resolved ${r.resolved_proposal_ids.length} proposal(s), updated: ${r.updated_room_ids.join(', ') || 'none'}`
        : `Error: [${r.code || 'ERR'}] ${r.error}`
    };
  }
  return { output: `Unknown command "${raw}". Type /help.` };
}

// ==================== FULL-SCREEN TUI WITH VIRTUAL VIEWPORT ====================

function wrapText(text, width) {
  const w = Math.max(20, width);
  const out = [];
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    if (!rawLine) { out.push(''); continue; }
    let rest = rawLine;
    while (rest.length > w) {
      let cut = rest.lastIndexOf(' ', w);
      if (cut < Math.floor(w * 0.4)) cut = w;
      out.push(rest.slice(0, cut));
      rest = rest.slice(cut).trimStart();
    }
    out.push(rest);
  }
  return out;
}

async function runInteractiveTui(backend) {
  let cleanedUp = false;
  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    try {
      if (process.stdin.isTTY) process.stdin.setRawMode(false);
      process.stdout.write('\x1b[?1000l\x1b[?1006l\x1b[?25h\x1b[?1049l');
    } catch (_) {}
  };

  process.on('exit', cleanup);
  process.on('SIGINT', () => { cleanup(); process.exit(0); });
  process.on('SIGTERM', () => { cleanup(); process.exit(0); });

  process.stdout.write('\x1b[?1049h\x1b[?1000h\x1b[?1006h');
  if (process.stdin.isTTY) process.stdin.setRawMode(true);
  process.stdin.resume();

  let inputBuf = '';
  let cursorPos = 0;
  let scrollOffsetFromBottom = 0; // 0 = pinned to latest tail
  let statusBanner = '';
  let overlayLines = null;
  let busy = false;
  const manualLookSet = new Set();

  function buildRenderedLines(cols) {
    const lines = [];
    const msgs = backend.state.messages || [];
    const rooms = backend.state.rooms || {};
    if (!msgs.length) {
      lines.push({ seq: null, text: '  Welcome to Penny Infinite Console (Exocortex V4).' });
      lines.push({ seq: null, text: '  Type below to chat. PgUp/Wheel scrolls history and pulls it into The Zone.' });
      lines.push({ seq: null, text: '  Type /help for Room & Controller commands, /quit to exit.' });
      return lines;
    }
    for (const m of msgs) {
      const roleTag = m.role === 'assistant' ? '\x1b[36mPenny\x1b[0m' : (m.role === 'system' ? '\x1b[33mGatekeeper\x1b[0m' : '\x1b[32mYou\x1b[0m');
      const rTitle = (rooms[m.room_id] && rooms[m.room_id].title) || m.room_id;
      lines.push({ seq: m.seq, text: `\x1b[90m#${m.seq}\x1b[0m ${roleTag} \x1b[90m[${rTitle}]\x1b[0m` });
      for (const wl of wrapText(m.text, cols - 4)) {
        lines.push({ seq: m.seq, text: `  ${wl}` });
      }
      if (m.context_receipt && m.role === 'assistant') {
        const rc = m.context_receipt;
        const pulled = (rc.viewport_boosted_seqs && rc.viewport_boosted_seqs.length)
          ? ` | pulled #${rc.viewport_boosted_seqs.join(',#')}`
          : '';
        lines.push({ seq: m.seq, text: `  \x1b[90m(Zone ${rc.zone_tokens_est || 0} tok · ${rc.faded_message_count || 0} faded${pulled})\x1b[0m` });
      }
      lines.push({ seq: m.seq, text: '' });
    }
    return lines;
  }

  function getViewportSlice() {
    const cols = process.stdout.columns || 100;
    const rows = process.stdout.rows || 28;
    const pending = (backend.state.proposals || []).filter(p => p.status === 'pending');
    const reservedBottom = (pending.length ? 1 : 0) + (statusBanner ? 1 : 0) + 3;
    const headerRows = 2;
    const feedHeight = Math.max(4, rows - headerRows - reservedBottom);

    const allLines = buildRenderedLines(cols);
    const maxOffset = Math.max(0, allLines.length - feedHeight);
    scrollOffsetFromBottom = Math.max(0, Math.min(maxOffset, scrollOffsetFromBottom));

    const endIdx = allLines.length - scrollOffsetFromBottom;
    const startIdx = Math.max(0, endIdx - feedHeight);
    const visibleLines = allLines.slice(startIdx, endIdx);

    const msgs = backend.state.messages || [];
    const tailFloor = Math.max(1, msgs.length - ExocortexEngine.RECENT_TAIL_COUNT + 1);
    const viewportSeqs = scrollOffsetFromBottom > 0
      ? Array.from(new Set(visibleLines.map(l => l.seq).filter(s => s && s < tailFloor))).sort((a, b) => a - b)
      : [];

    return { cols, rows, feedHeight, maxOffset, visibleLines, viewportSeqs, pending };
  }

  function render() {
    const { cols, feedHeight, visibleLines, viewportSeqs, pending } = getViewportSlice();
    const rooms = backend.state.rooms || {};
    const activeRoom = rooms[backend.state.active_room_id];
    const stats = ExocortexEngine.getGrowthStats(backend.state);
    const modeLabel = backend.serverOnline ? 'Live' : 'Local';
    const combinedLook = Array.from(new Set([...viewportSeqs, ...manualLookSet])).sort((a, b) => a - b);

    const vpText = combinedLook.length
      ? `\x1b[36mPulling #${combinedLook[0]}..#${combinedLook[combinedLook.length - 1]} (End=latest)\x1b[0m`
      : (scrollOffsetFromBottom > 0 ? '\x1b[36m[Scrolled Up]\x1b[0m' : `\x1b[90m${stats.topicCount} topics · ${stats.noteCount} notes · ${stats.openQuestionCount} questions\x1b[0m`);

    let out = '\x1b[H\x1b[2J';
    const hdr1 = ` Penny (${modeLabel}) | Topic: ${activeRoom ? activeRoom.title : backend.state.active_room_id} | ${vpText}`;
    out += hdr1.slice(0, cols + 20) + '\n';
    out += '\x1b[90m' + '-'.repeat(Math.max(20, cols)) + '\x1b[0m\n';

    if (overlayLines) {
      for (let i = 0; i < feedHeight; i++) {
        const ln = overlayLines[i];
        out += (ln !== undefined ? `  ${ln}` : '') + '\n';
      }
    } else {
      for (let i = 0; i < feedHeight; i++) {
        const ln = visibleLines[i];
        out += (ln ? ln.text : '') + '\n';
      }
    }

    if (pending.length) {
      const p = pending[pending.length - 1];
      out += `\x1b[33m⚡ ${p.kind}: ${p.title} (/approve or /decline)\x1b[0m\n`;
    }
    if (statusBanner) {
      out += `\x1b[35m${statusBanner}\x1b[0m\n`;
    }
    out += '\x1b[90m' + '-'.repeat(Math.max(20, cols)) + '\x1b[0m\n';
    const promptPrefix = busy ? ' ... ' : ' > ';
    const visibleInput = inputBuf.slice(Math.max(0, cursorPos - (cols - 8)));
    out += `${promptPrefix}${visibleInput}`;
    process.stdout.write(out);
  }

  async function submitInput() {
    const raw = inputBuf.trim();
    inputBuf = '';
    cursorPos = 0;
    statusBanner = '';
    if (!raw || busy) { render(); return; }

    if (raw.startsWith('/')) {
      const res = await handleSlashCommand(backend, raw, manualLookSet);
      if (res.exit) { cleanup(); process.exit(0); }
      if (res.multiline && res.output) {
        const cols = process.stdout.columns || 100;
        overlayLines = [...wrapText(res.output, cols - 4), '', '\x1b[90m(Press Enter or Esc to return to chat)\x1b[0m'];
        statusBanner = '';
      } else {
        overlayLines = null;
        statusBanner = String(res.output || '').split('\n')[0];
      }
      render();
      return;
    }
    overlayLines = null;

    const { viewportSeqs } = getViewportSlice();
    const combinedPull = Array.from(new Set([...viewportSeqs, ...manualLookSet])).sort((a, b) => a - b);
    manualLookSet.clear();
    busy = true;
    render();
    try {
      await backend.sendChat(raw, combinedPull);
      scrollOffsetFromBottom = 0;
    } catch (err) {
      statusBanner = `Error: ${err.message}`;
    } finally {
      busy = false;
      render();
    }
  }

  render();

  process.stdin.on('data', (buf) => {
    const s = buf.toString('utf8');
    // SGR mouse wheel
    const mouseMatch = s.match(/^\x1b\[<(\d+);(\d+);(\d+)[Mm]/);
    if (mouseMatch) {
      const btn = Number(mouseMatch[1]);
      if (btn === 64) { scrollOffsetFromBottom += 3; render(); }
      else if (btn === 65) { scrollOffsetFromBottom = Math.max(0, scrollOffsetFromBottom - 3); render(); }
      return;
    }
    if (s === '\x03') { cleanup(); process.exit(0); } // Ctrl+C
    if (s === '\x1b[5~' || s === '\x15') { // PgUp or Ctrl+U
      scrollOffsetFromBottom += 8;
      render();
      return;
    }
    if (s === '\x1b[6~' || s === '\x04') { // PgDn or Ctrl+D
      scrollOffsetFromBottom = Math.max(0, scrollOffsetFromBottom - 8);
      render();
      return;
    }
    if (s === '\x1b[H' || s === '\x1b[1~') { // Home
      scrollOffsetFromBottom = 999999;
      render();
      return;
    }
    if (s === '\x1b[F' || s === '\x1b[4~') { // End
      scrollOffsetFromBottom = 0;
      render();
      return;
    }
    if (s === '\x1b[A') { scrollOffsetFromBottom += 2; render(); return; } // Up
    if (s === '\x1b[B') { scrollOffsetFromBottom = Math.max(0, scrollOffsetFromBottom - 2); render(); return; } // Down
    if (s === '\x1b[D') { cursorPos = Math.max(0, cursorPos - 1); render(); return; } // Left
    if (s === '\x1b[C') { cursorPos = Math.min(inputBuf.length, cursorPos + 1); render(); return; } // Right

    if (s === '\x1b') {
      overlayLines = null;
      render();
      return;
    }
    if (s === '\r' || s === '\n') {
      if (overlayLines && !inputBuf.trim()) {
        overlayLines = null;
        render();
        return;
      }
      submitInput();
      return;
    }
    if (s === '\x7f' || s === '\b') {
      if (cursorPos > 0) {
        inputBuf = inputBuf.slice(0, cursorPos - 1) + inputBuf.slice(cursorPos);
        cursorPos--;
        render();
      }
      return;
    }
    if (!s.startsWith('\x1b')) {
      const printable = s.replace(/[\x00-\x1f\x7f]/g, '');
      if (printable) {
        inputBuf = inputBuf.slice(0, cursorPos) + printable + inputBuf.slice(cursorPos);
        cursorPos += printable.length;
        render();
      }
    }
  });
}

// ==================== PLAIN REPL MODE ====================

async function runPlainRepl(backend) {
  const manualLookSet = new Set();
  const activeRoom = backend.state.rooms[backend.state.active_room_id];
  console.log(`Penny Console (${backend.serverOnline ? 'Live Server' : 'Standalone'}) | Room: ${activeRoom ? activeRoom.title : backend.state.active_room_id}`);
  console.log('Type /help for commands, /look <seq> to pull older messages into Zone, /quit to exit.\n');

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: '> ' });
  rl.prompt();
  rl.on('line', async (line) => {
    const raw = String(line || '').trim();
    if (!raw) { rl.prompt(); return; }
    if (raw.startsWith('/')) {
      const res = await handleSlashCommand(backend, raw, manualLookSet);
      if (res.output) console.log(res.output);
      if (res.exit) { rl.close(); return; }
      rl.prompt();
      return;
    }
    const pulled = Array.from(manualLookSet);
    manualLookSet.clear();
    const out = await backend.sendChat(raw, pulled);
    console.log(`\n[#${out.assistantMessage.seq} Penny]: ${out.assistantMessage.text}`);
    if (out.receipt) {
      const pulledTxt = out.receipt.viewport_boosted_seqs.length ? ` | pulled #${out.receipt.viewport_boosted_seqs.join(',#')}` : '';
      console.log(`  (Zone ${out.receipt.zone_tokens_est} tok · ${out.receipt.faded_message_count} faded${pulledTxt})\n`);
    }
    rl.prompt();
  });
  rl.on('close', () => process.exit(0));
}

// ==================== MAIN ====================

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }

  const backend = new PennyBackendClient({ offline: opts.offline });
  await backend.init();

  if (opts.uploadPath) {
    const collected = collectUploadFilesFromDisk(opts.uploadPath);
    if (!collected.ok) {
      console.error(collected.error);
      process.exit(1);
    }
    const ingestRes = await backend.ingestFiles(collected.files, collected.projectTitle);
    if (!ingestRes.ok) {
      console.error(ingestRes.error || 'Upload failed.');
      process.exit(1);
    }
    console.log(ingestRes.summary);
    console.log('');
    console.log(ExocortexEngine.formatTreeView(backend.state));
    return;
  }

  if (opts.ask) {
    const out = await backend.sendChat(opts.ask, opts.lookSeqs);
    console.log(out.assistantMessage.text);
    if (out.receipt) {
      const pulledTxt = out.receipt.viewport_boosted_seqs.length ? ` | pulled #${out.receipt.viewport_boosted_seqs.join(',#')}` : '';
      console.log(`[Zone ${out.receipt.zone_tokens_est}/${out.receipt.max_zone_tokens} tok | room=${out.receipt.active_room_id} | faded=${out.receipt.faded_message_count}${pulledTxt}]`);
    }
    return;
  }

  if (process.stdin.isTTY && process.stdout.isTTY && !opts.plain) {
    await runInteractiveTui(backend);
  } else {
    await runPlainRepl(backend);
  }
}

main().catch(err => {
  console.error('[Penny CLI Error]', err);
  process.exit(1);
});
