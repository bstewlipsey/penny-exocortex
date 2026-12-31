'use strict';

const fs = require('fs');
const https = require('https');
const os = require('os');
const path = require('path');
const readline = require('readline');
const ExocortexEngine = require('./exocortex_engine.js');
const pennyIo = require('./penny_io.js');

const AUTH_FILE_PATH = path.join(__dirname, '.pc_worker_auth.json');
const DEFAULT_DB_URL = String(process.env.FIREBASE_DB_URL || '').trim();
const OWNER_FIREBASE_UID = String(process.env.PENNY_OWNER_FIREBASE_UID || '').trim();
const HEARTBEAT_INTERVAL_MS = 20000;
const CONSOLE_SYNC_INTERVAL_MS = 15000;
const FALLBACK_SWEEP_INTERVAL_MS = 5000;
const MAX_JOB_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_KEPT_FINISHED_JOBS = 25;

function loadWorkerAuth(authPath = AUTH_FILE_PATH) {
  try {
    if (!fs.existsSync(authPath)) return null;
    const raw = fs.readFileSync(authPath, 'utf8');
    const parsed = JSON.parse(raw || '{}');
    if (!parsed || !parsed.refreshToken || !parsed.apiKey) return null;
    return {
      email: String(parsed.email || ''),
      uid: String(parsed.uid || ''),
      apiKey: String(parsed.apiKey || '').trim(),
      dbUrl: String(parsed.dbUrl || DEFAULT_DB_URL).trim().replace(/\/+$/, ''),
      refreshToken: String(parsed.refreshToken || '').trim(),
      idToken: String(parsed.idToken || ''),
      expiresAt: Number(parsed.expiresAt || 0)
    };
  } catch (_) {
    return null;
  }
}

function saveWorkerAuth(cfg, authPath = AUTH_FILE_PATH) {
  if (!cfg || !cfg.refreshToken || !cfg.apiKey) {
    throw new Error('refreshToken and apiKey are required.');
  }
  const clean = {
    email: String(cfg.email || ''),
    uid: String(cfg.uid || ''),
    apiKey: String(cfg.apiKey || '').trim(),
    dbUrl: String(cfg.dbUrl || DEFAULT_DB_URL).trim().replace(/\/+$/, ''),
    refreshToken: String(cfg.refreshToken || '').trim(),
    idToken: String(cfg.idToken || ''),
    expiresAt: Number(cfg.expiresAt || 0),
    updatedAt: new Date().toISOString()
  };
  pennyIo.writeJsonAtomic(authPath, clean, { mode: 0o600, trailingNewline: true });
  return clean;
}

function hasWorkerAuth(authPath = AUTH_FILE_PATH) {
  return Boolean(loadWorkerAuth(authPath));
}

function httpsRequestRaw(urlStr, options = {}, bodyStr = '') {
  return pennyIo.httpRequestRaw(urlStr, {
    method: options.method || 'GET',
    headers: options.headers || {},
    body: bodyStr || undefined,
    timeoutMs: options.timeoutMs || 15000
  });
}

function parseRtdbSseChunk(bufferStr, incomingChunk) {
  let combined = String(bufferStr || '') + String(incomingChunk || '');
  combined = combined.replace(/\r\n/g, '\n');
  const events = [];
  let idx;
  while ((idx = combined.indexOf('\n\n')) !== -1) {
    const frame = combined.slice(0, idx);
    combined = combined.slice(idx + 2);
    if (!frame.trim()) continue;
    let eventName = 'message';
    const dataLines = [];
    for (const line of frame.split('\n')) {
      if (!line || line.startsWith(':')) continue;
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    const rawData = dataLines.join('\n');
    let data = rawData;
    if (rawData && rawData !== 'null') {
      try { data = JSON.parse(rawData); } catch (_) {}
    } else if (rawData === 'null') {
      data = null;
    }
    events.push({ event: eventName, data, rawData });
  }
  return { events, remainder: combined };
}

function isWorkerStatusFresh(statusObj, nowMs = Date.now(), maxAgeMs = 60000) {
  if (!statusObj || typeof statusObj !== 'object') return false;
  if (statusObj.online !== true) return false;
  const lastSeen = Number(statusObj.last_seen || 0);
  if (!Number.isFinite(lastSeen) || lastSeen <= 0) return false;
  return (nowMs - lastSeen) < maxAgeMs;
}

async function processJobData(jobId, job, deps, rtdb) {
  if (!job || typeof job !== 'object' || job.status !== 'pending') {
    return { skipped: true, reason: 'not_pending' };
  }

  await rtdb.patch(`/exocortex_v36/jobs/${encodeURIComponent(jobId)}.json`, {
    status: 'running',
    started_at: Date.now(),
    worker_host: os.hostname()
  });

  const payload = (job.payload && typeof job.payload === 'object') ? job.payload : {};
  const jobType = String(job.type || '').trim();

  try {
    if (jobType === 'verify_lean' || jobType === 'verify_and_collapse') {
      const leanCode = String(payload.lean_code || '');
      const verification = await deps.runRealLean4Verify(leanCode, {
        remoteVerifierUrl: payload.remote_verifier_url || ''
      });
      let collapseResult = null;
      const shouldCollapse = jobType === 'verify_and_collapse' || Boolean(payload.collapse_on_pass);
      if (typeof rtdb.syncConsoleWithCloud === 'function') {
        await rtdb.syncConsoleWithCloud();
      }
      const cState = deps.readConsoleStateSafe();
      const targetRoomId = payload.room_id || cState.active_room_id;
      const targetRoom = cState.rooms && cState.rooms[targetRoomId];
      if (targetRoom) {
        targetRoom.last_lean_attempt = {
          ok: Boolean(verification && verification.ok),
          code: (verification && verification.code) || ((verification && verification.ok) ? 'OK' : 'ERR_LEAN_COMPILE_FAIL'),
          error: String((verification && verification.error) || ''),
          diagnostics: Array.isArray(verification && verification.diagnostics) ? verification.diagnostics.slice(0, 8) : [],
          exit_code: (verification && verification.exit_code !== undefined) ? verification.exit_code : null,
          engine: (verification && verification.engine) || 'local_lean4',
          lean_code_preview: leanCode.slice(0, 400),
          ts: new Date().toISOString()
        };
      }
      if (shouldCollapse && verification && verification.ok) {
        collapseResult = ExocortexEngine.verify_and_collapse(cState, targetRoomId, {
          lean_code: leanCode,
          lean_verification: verification,
          summary: payload.summary || '',
          verified_rule: payload.verified_rule || ''
        });
      }
      ExocortexEngine.appendTraceEntry(cState, {
        kind: 'lean_verify',
        ok: Boolean(verification && verification.ok),
        code: (verification && verification.code) || ((verification && verification.ok) ? 'OK' : 'ERR_LEAN_COMPILE_FAIL'),
        summary: (verification && verification.ok)
          ? `Cloud job ${jobId} verified (${verification.engine || 'local_lean4'})`
          : `Cloud job ${jobId} rejected: ${(verification && verification.error) || 'Lean compile failed'}`,
        active_room_id: targetRoomId,
        details: {
          engine: verification && verification.engine,
          exit_code: verification && verification.exit_code,
          latency_ms: verification && verification.duration_ms,
          collapse_on_pass: shouldCollapse,
          collapsed: Boolean(collapseResult && collapseResult.ok)
        }
      });
      const saved = deps.writeConsoleStateSafe(cState);
      await rtdb.put('/exocortex_v36/console.json', saved);
      if (typeof deps.broadcastServerStateEvent === 'function') {
        deps.broadcastServerStateEvent('console_update', {
          action: 'cloud_lean_verify',
          activeRoomId: saved.active_room_id
        });
      }
      const resultPayload = {
        status: 'done',
        finished_at: Date.now(),
        ok: Boolean(verification && verification.ok),
        result: { verification, collapse_result: collapseResult }
      };
      await rtdb.patch(`/exocortex_v36/jobs/${encodeURIComponent(jobId)}.json`, resultPayload);
      return resultPayload;
    }

    if (jobType === 'sync_console') {
      const syncOut = (typeof rtdb.syncConsoleWithCloud === 'function')
        ? await rtdb.syncConsoleWithCloud()
        : { ok: false, error: 'syncConsoleWithCloud unavailable' };
      const donePayload = {
        status: 'done',
        finished_at: Date.now(),
        ok: Boolean(syncOut && syncOut.ok),
        result: syncOut
      };
      await rtdb.patch(`/exocortex_v36/jobs/${encodeURIComponent(jobId)}.json`, donePayload);
      return donePayload;
    }

    if (jobType === 'mutate_room_spec') {
      if (typeof rtdb.syncConsoleWithCloud === 'function') {
        await rtdb.syncConsoleWithCloud();
      }
      const cState = deps.readConsoleStateSafe();
      const targetId = payload.room_id || cState.active_room_id;
      const targetRoom = cState.rooms && cState.rooms[targetId];
      if (!targetRoom) {
        const missRes = { status: 'done', finished_at: Date.now(), ok: false, result: { ok: false, code: ExocortexEngine.ERROR_CODES.ERR_ROOM_NOT_FOUND, error: `Room "${targetId}" not found.` } };
        await rtdb.patch(`/exocortex_v36/jobs/${encodeURIComponent(jobId)}.json`, missRes);
        return missRes;
      }
      const hasExplicitLean = payload.lean_code !== undefined;
      const existingLean = String((targetRoom.lean_verification && targetRoom.lean_verification.lean_code) || '');
      const effectiveLean = hasExplicitLean ? String(payload.lean_code || '') : existingLean;
      let leanVerification = null;
      if (hasExplicitLean || (effectiveLean.trim() && payload.yaml_patch)) {
        leanVerification = await deps.runRealLean4Verify(effectiveLean, { remoteVerifierUrl: payload.remote_verifier_url || '' });
      }
      const mutRes = ExocortexEngine.mutate_room_spec_and_lean(cState, targetId, {
        yaml_patch: payload.yaml_patch || null,
        lean_code: hasExplicitLean ? payload.lean_code : undefined,
        lean_verification: leanVerification,
        back_translation: payload.back_translation || null,
        auto_collapse: Boolean(payload.auto_collapse),
        runSandboxFn: typeof deps.runZeroEgressSandbox === 'function' ? deps.runZeroEgressSandbox : null
      });
      if (mutRes.ok) {
        const saved = deps.writeConsoleStateSafe(cState);
        await rtdb.put('/exocortex_v36/console.json', saved);
        if (typeof deps.broadcastServerStateEvent === 'function') {
          deps.broadcastServerStateEvent('console_update', { action: 'cloud_mutate_spec', activeRoomId: saved.active_room_id });
        }
      }
      const donePayload = { status: 'done', finished_at: Date.now(), ok: Boolean(mutRes && mutRes.ok), result: mutRes };
      await rtdb.patch(`/exocortex_v36/jobs/${encodeURIComponent(jobId)}.json`, donePayload);
      return donePayload;
    }

    if (jobType === 'draft_lean_proof') {
      if (typeof rtdb.syncConsoleWithCloud === 'function') {
        await rtdb.syncConsoleWithCloud();
      }
      const cState = deps.readConsoleStateSafe();
      const targetId = payload.room_id || cState.active_room_id;
      const room = (cState.rooms && cState.rooms[targetId]) ? cState.rooms[targetId] : null;
      if (!room) {
        const missingRes = { status: 'done', finished_at: Date.now(), ok: false, result: { ok: false, code: ExocortexEngine.ERROR_CODES.ERR_ROOM_NOT_FOUND, error: `Room "${targetId}" not found.` } };
        await rtdb.patch(`/exocortex_v36/jobs/${encodeURIComponent(jobId)}.json`, missingRes);
        return missingRes;
      }
      const drafted = typeof deps.draftLeanProofForRoom === 'function'
        ? await deps.draftLeanProofForRoom(room, payload.apiKey || '')
        : { ok: true, lean_code: ExocortexEngine.draftLeanProofStubFromRoom(room), source: 'deterministic_stub', room_id: room.id };
      const donePayload = { status: 'done', finished_at: Date.now(), ok: Boolean(drafted && drafted.ok), result: drafted };
      await rtdb.patch(`/exocortex_v36/jobs/${encodeURIComponent(jobId)}.json`, donePayload);
      return donePayload;
    }

    if (jobType === 'build_project') {
      if (typeof rtdb.syncConsoleWithCloud === 'function') {
        await rtdb.syncConsoleWithCloud();
      }
      const cState = deps.readConsoleStateSafe();
      if (payload.auto_generate && payload.apiKey && typeof deps.generateRoomCodeForBuild === 'function') {
        const targetRoom = cState.rooms && cState.rooms[payload.room_id || cState.active_room_id];
        if (targetRoom && (!targetRoom.output_artifact || !String(targetRoom.output_artifact.code || '').trim())) {
          const genCode = await deps.generateRoomCodeForBuild(targetRoom, payload.apiKey);
          if (genCode) {
            ExocortexEngine.set_room_output(cState, targetRoom.id, { code: genCode, filename: 'penny_build.js', language: 'javascript' });
          }
        }
      }
      const build = ExocortexEngine.assembleProjectBuild(cState, {
        project_id: payload.project_id,
        verifiedOnly: Boolean(payload.verified_only),
        runSandboxFn: typeof deps.runZeroEgressSandbox === 'function' ? deps.runZeroEgressSandbox : null
      });
      const saved = deps.writeConsoleStateSafe(cState);
      await rtdb.put('/exocortex_v36/console.json', saved);
      const donePayload = { status: 'done', finished_at: Date.now(), ok: Boolean(build && build.ok), result: { ok: Boolean(build && build.ok), build } };
      await rtdb.patch(`/exocortex_v36/jobs/${encodeURIComponent(jobId)}.json`, donePayload);
      return donePayload;
    }

    if (jobType === 'check_conformance') {
      const code = String(payload.code || '');
      const logicContract = (payload.logic_contract && typeof payload.logic_contract === 'object') ? payload.logic_contract : {};
      const conf = ExocortexEngine.verifyOutputConformance(
        code,
        logicContract,
        typeof deps.runZeroEgressSandbox === 'function' ? deps.runZeroEgressSandbox : null
      );
      const donePayload = {
        status: 'done',
        finished_at: Date.now(),
        ok: Boolean(conf && conf.ok),
        result: conf
      };
      await rtdb.patch(`/exocortex_v36/jobs/${encodeURIComponent(jobId)}.json`, donePayload);
      return donePayload;
    }

    if (jobType === 'compile_ste') {
      if (typeof rtdb.syncConsoleWithCloud === 'function') {
        await rtdb.syncConsoleWithCloud();
      }
      const cState = deps.readConsoleStateSafe();
      const targetId = payload.room_id || cState.active_room_id;
      const targetRoom = cState.rooms && cState.rooms[targetId];
      if (!targetRoom) {
        const missRes = { status: 'done', finished_at: Date.now(), ok: false, result: { ok: false, code: ExocortexEngine.ERROR_CODES.ERR_ROOM_NOT_FOUND, error: `Room "${targetId}" not found.` } };
        await rtdb.patch(`/exocortex_v36/jobs/${encodeURIComponent(jobId)}.json`, missRes);
        return missRes;
      }
      const steText = payload.ste_spec !== undefined ? String(payload.ste_spec || '') : String(targetRoom.ste_spec || '');
      const compiled = ExocortexEngine.compileSteToLean(steText, { room_id: targetId });
      if (!compiled.ok) {
        const fb = ExocortexEngine.buildFormalProofFeedback(compiled, { source_text: steText, stage: 'ste_tier0' });
        if (payload.save_to_room !== false) {
          targetRoom.last_lean_attempt = {
            ok: false, stage: 'ste_tier0', code: compiled.code, category: fb.category,
            error: String(compiled.error || ''), diagnostics: fb.diagnostics || [], feedback: fb,
            source_preview: steText.slice(0, 400), ts: new Date().toISOString()
          };
          const savedFail = deps.writeConsoleStateSafe(cState);
          await rtdb.put('/exocortex_v36/console.json', savedFail);
        }
        const failRes = { status: 'done', finished_at: Date.now(), ok: false, result: { ok: false, stage: 'ste_tier0', code: compiled.code, error: compiled.error, feedback: fb, compiled } };
        await rtdb.patch(`/exocortex_v36/jobs/${encodeURIComponent(jobId)}.json`, failRes);
        return failRes;
      }
      const verification = await deps.runRealLean4Verify(compiled.lean_code, {
        remoteVerifierUrl: payload.remote_verifier_url || '',
        bypassCache: Boolean(payload.bypass_cache)
      });
      let emittedJs = null;
      if (verification.ok && payload.emit_verified_js === true) {
        emittedJs = ExocortexEngine.compileSteToJs(compiled.ast, { room_id: targetId, fn_name: payload.fn_name });
      }
      const ts = new Date().toISOString();
      const candidateRoom = Object.assign({}, targetRoom, {
        ste_spec: compiled.canonical_ste,
        lean_verification: verification.ok ? {
          status: 'VERIFIED',
          backend: 'lean4',
          engine: String(verification.engine || 'local_lean4'),
          lean_version: String(verification.lean_version || ''),
          exit_code: 0,
          verified_at: ts,
          lean_code: compiled.lean_code,
          spec_hash: compiled.spec_hash,
          diagnostics: []
        } : null,
        output_artifact: emittedJs && emittedJs.ok ? {
          filename: emittedJs.filename,
          language: 'javascript',
          code: emittedJs.code,
          anchors: (targetRoom.output_artifact && Array.isArray(targetRoom.output_artifact.anchors)) ? targetRoom.output_artifact.anchors : [],
          generated_from_ste_hash: emittedJs.spec_hash,
          verified_conformance: null,
          updated_at: ts
        } : targetRoom.output_artifact
      });
      const formalCertificate = ExocortexEngine.certifyRoomFormalAccuracy(candidateRoom, {
        code: payload.verify_output_code !== undefined ? String(payload.verify_output_code || '') : undefined,
        fn_name: payload.fn_name,
        runSandboxFn: typeof deps.runZeroEgressSandbox === 'function' ? deps.runZeroEgressSandbox : null
      });
      let feedback = null;
      if (!verification.ok) {
        feedback = ExocortexEngine.buildFormalProofFeedback(verification, { source_text: compiled.lean_code, stage: 'lean4' });
      } else if (formalCertificate.impl_status === 'FAILED') {
        feedback = ExocortexEngine.buildFormalProofFeedback(formalCertificate, { source_text: String(payload.verify_output_code || (candidateRoom.output_artifact && candidateRoom.output_artifact.code) || ''), stage: 'impl_conformance' });
      }
      const shouldSave = payload.save_to_room !== false && verification.ok && formalCertificate.impl_status !== 'FAILED';
      if (shouldSave) {
        targetRoom.ste_spec = compiled.canonical_ste;
        targetRoom.lean_verification = candidateRoom.lean_verification;
        targetRoom.last_lean_attempt = { ok: true, stage: 'ste_lean4', code: 'OK', ts };
        if (emittedJs && emittedJs.ok) targetRoom.output_artifact = candidateRoom.output_artifact;
        if (payload.auto_collapse === true) targetRoom.state = 'VERIFIED_COLLAPSED';
        targetRoom.formal_certificate = formalCertificate;
        targetRoom.updated_at = ts;
        targetRoom.yaml_spec = ExocortexEngine.renderRoomYamlSpec(targetRoom);
        const saved = deps.writeConsoleStateSafe(cState);
        await rtdb.put('/exocortex_v36/console.json', saved);
        if (typeof deps.broadcastServerStateEvent === 'function') {
          deps.broadcastServerStateEvent('console_update', { action: 'cloud_compile_ste', activeRoomId: saved.active_room_id });
        }
      } else if (payload.save_to_room !== false && feedback) {
        targetRoom.last_lean_attempt = {
          ok: false, stage: feedback.stage, code: feedback.code, category: feedback.category,
          error: feedback.plain_english, diagnostics: feedback.diagnostics || [], feedback,
          source_preview: steText.slice(0, 400), ts
        };
        const savedFail = deps.writeConsoleStateSafe(cState);
        await rtdb.put('/exocortex_v36/console.json', savedFail);
      }
      const ok = Boolean(verification.ok && formalCertificate.impl_status !== 'FAILED');
      const donePayload = {
        status: 'done',
        finished_at: Date.now(),
        ok,
        result: {
          ok,
          code: !verification.ok ? (verification.code || 'ERR_LEAN_COMPILE_FAIL') : formalCertificate.code,
          room_id: targetId,
          saved: shouldSave,
          compiled,
          verification,
          emitted_js: emittedJs,
          formal_certificate: formalCertificate,
          human_translation: ExocortexEngine.explainSteInPlainEnglish(compiled.canonical_ste),
          feedback
        }
      };
      await rtdb.patch(`/exocortex_v36/jobs/${encodeURIComponent(jobId)}.json`, donePayload);
      return donePayload;
    }

    if (jobType === 'certify_project') {
      if (typeof rtdb.syncConsoleWithCloud === 'function') {
        await rtdb.syncConsoleWithCloud();
      }
      const cState = deps.readConsoleStateSafe();
      const projectId = payload.project_id !== undefined ? payload.project_id : cState.active_project_id;
      const cross = ExocortexEngine.checkCrossRoomSteConsistency(cState, projectId);
      const bundle = ExocortexEngine.compileProjectSteBundleToLean(cState, projectId);
      let batchLean = null;
      if (payload.verify_lean !== false && bundle.ok && bundle.compiled_rooms.length > 0) {
        batchLean = await deps.runRealLean4Verify(bundle.lean_code, {
          remoteVerifierUrl: payload.remote_verifier_url || '',
          bypassCache: Boolean(payload.bypass_cache)
        });
      }
      const roomCertificates = [];
      for (const cr of bundle.compiled_rooms) {
        const room = cState.rooms && cState.rooms[cr.room_id];
        if (!room) continue;
        const lvForCert = (batchLean && batchLean.ok) ? {
          status: 'VERIFIED',
          backend: 'lean4',
          engine: String(batchLean.engine || 'local_lean4'),
          lean_version: String(batchLean.lean_version || ''),
          exit_code: 0,
          spec_hash: cr.spec_hash
        } : room.lean_verification;
        roomCertificates.push(ExocortexEngine.certifyRoomFormalAccuracy(room, {
          lean_verification: lvForCert,
          runSandboxFn: typeof deps.runZeroEgressSandbox === 'function' ? deps.runZeroEgressSandbox : null
        }));
      }
      const allCertified = Boolean(
        cross.ok &&
        bundle.ok &&
        roomCertificates.length > 0 &&
        (!batchLean || batchLean.ok) &&
        roomCertificates.every(rc => rc.accuracy_100_certified)
      );
      const ok = Boolean(cross.ok && bundle.ok && (!batchLean || batchLean.ok));
      const donePayload = {
        status: 'done',
        finished_at: Date.now(),
        ok,
        result: {
          ok,
          project_id: cross.project_id,
          cross_room_consistency: cross,
          batch_lean_verification: batchLean,
          room_certificates: roomCertificates,
          accuracy_100_certified: allCertified,
          summary: allCertified
            ? `100% formally certified across ${roomCertificates.length} STE room(s).`
            : `Not yet 100% certified (${roomCertificates.filter(r => r.accuracy_100_certified).length}/${roomCertificates.length} certified, ${cross.conflicts.length} cross-room conflict(s)).`
        }
      };
      await rtdb.patch(`/exocortex_v36/jobs/${encodeURIComponent(jobId)}.json`, donePayload);
      return donePayload;
    }

    if (jobType === 'generate_program') {
      if (typeof rtdb.syncConsoleWithCloud === 'function') {
        await rtdb.syncConsoleWithCloud();
      }
      const cState = deps.readConsoleStateSafe();
      const out = ExocortexEngine.generate_program(cState, {
        project_id: payload.project_id !== undefined ? payload.project_id : cState.active_project_id,
        room_id: payload.room_id ? String(payload.room_id) : undefined,
        mode: payload.mode || 'step',
        step_index: payload.step_index !== undefined ? Number(payload.step_index) : 0,
        verified_only: Boolean(payload.verified_only),
        allow_contested: Boolean(payload.allow_contested),
        auto_emit_ste: payload.auto_emit_ste !== false,
        runSandboxFn: typeof deps.runZeroEgressSandbox === 'function' ? deps.runZeroEgressSandbox : null
      });
      const donePayload = {
        status: 'done',
        finished_at: Date.now(),
        ok: Boolean(out && out.ok),
        result: out
      };
      await rtdb.patch(`/exocortex_v36/jobs/${encodeURIComponent(jobId)}.json`, donePayload);
      return donePayload;
    }

    if (jobType === 'audit_architecture') {
      if (typeof rtdb.syncConsoleWithCloud === 'function') {
        await rtdb.syncConsoleWithCloud();
      }
      const cState = deps.readConsoleStateSafe();
      const projectId = payload.project_id !== undefined ? payload.project_id : cState.active_project_id;
      const audit = ExocortexEngine.auditArchitectureToLeafConsistency(cState, projectId);
      const donePayload = {
        status: 'done',
        finished_at: Date.now(),
        ok: Boolean(audit && audit.ok),
        result: audit
      };
      await rtdb.patch(`/exocortex_v36/jobs/${encodeURIComponent(jobId)}.json`, donePayload);
      return donePayload;
    }

    if (jobType === 'run_suite') {
      const { runAllTests } = require(path.join(__dirname, 'tests', 'run_all.js'));
      const report = await runAllTests();
      const summary = {
        ok: Boolean(report && report.ok),
        passed: Number(report && report.passed || 0),
        failed: Number(report && report.failed || 0),
        duration_ms: Number(report && report.duration_ms || 0),
        warnings: Array.isArray(report && report.warnings) ? report.warnings : [],
        error_codes: Array.isArray(report && report.error_codes) ? report.error_codes : []
      };
      const donePayload = {
        status: 'done',
        finished_at: Date.now(),
        ok: summary.ok,
        result: summary
      };
      await rtdb.patch(`/exocortex_v36/jobs/${encodeURIComponent(jobId)}.json`, donePayload);
      return donePayload;
    }

    const unknownPayload = {
      status: 'error',
      finished_at: Date.now(),
      ok: false,
      error: `Unknown job type: ${jobType || '(empty)'}`
    };
    await rtdb.patch(`/exocortex_v36/jobs/${encodeURIComponent(jobId)}.json`, unknownPayload);
    return unknownPayload;
  } catch (err) {
    const errPayload = {
      status: 'error',
      finished_at: Date.now(),
      ok: false,
      error: err && err.message ? err.message : String(err)
    };
    await rtdb.patch(`/exocortex_v36/jobs/${encodeURIComponent(jobId)}.json`, errPayload).catch(() => {});
    return errPayload;
  }
}

function createWorker(deps = {}, options = {}) {
  const authPath = options.authPath || AUTH_FILE_PATH;
  let authCfg = options.authCfg || loadWorkerAuth(authPath);
  let refreshPromise = null;
  let running = false;
  let sseReq = null;
  let reconnectTimer = null;
  let heartbeatTimer = null;
  let syncTimer = null;
  let sweepTimer = null;
  let reconnectDelayMs = 2000;
  let jobChain = Promise.resolve();
  let lastHeartbeat = null;
  let lastSyncAt = null;
  let lastError = '';

  async function refreshIdToken(force = false) {
    if (!authCfg) authCfg = loadWorkerAuth(authPath);
    if (!authCfg || !authCfg.refreshToken || !authCfg.apiKey) return null;
    if (!force && authCfg.idToken && Date.now() < (Number(authCfg.expiresAt || 0) - 120000)) {
      return authCfg.idToken;
    }
    if (refreshPromise) return refreshPromise;
    refreshPromise = (async () => {
      try {
        const body = `grant_type=refresh_token&refresh_token=${encodeURIComponent(authCfg.refreshToken)}`;
        const resp = await httpsRequestRaw(
          `https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(authCfg.apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
          },
          body
        );
        if (!resp.ok || !resp.json || !resp.json.id_token) {
          throw new Error(`Token refresh failed (HTTP ${resp.status})`);
        }
        const expiresSec = Math.max(60, Number(resp.json.expires_in || 3600));
        authCfg = saveWorkerAuth({
          ...authCfg,
          uid: resp.json.user_id || authCfg.uid || '',
          idToken: resp.json.id_token,
          refreshToken: resp.json.refresh_token || authCfg.refreshToken,
          expiresAt: Date.now() + expiresSec * 1000
        }, authPath);
        lastError = '';
        return authCfg.idToken;
      } catch (err) {
        lastError = err.message;
        return null;
      } finally {
        refreshPromise = null;
      }
    })();
    return refreshPromise;
  }

  async function rtdbRequest(method, rtdbPath, bodyObj = undefined) {
    const dbUrl = (authCfg && authCfg.dbUrl) || DEFAULT_DB_URL;
    let token = await refreshIdToken(false);
    if (!token) throw new Error('PC worker is not paired with Firebase auth.');
    const bodyStr = bodyObj !== undefined ? JSON.stringify(bodyObj) : '';
    const buildUrl = (t) => `${dbUrl}${rtdbPath}?auth=${encodeURIComponent(t)}`;
    const reqOpts = {
      method,
      headers: bodyObj !== undefined ? { 'Content-Type': 'application/json' } : {}
    };
    let resp = await httpsRequestRaw(buildUrl(token), reqOpts, bodyStr);
    if (resp.status === 401) {
      token = await refreshIdToken(true);
      if (!token) throw new Error('Firebase token refresh failed after 401.');
      resp = await httpsRequestRaw(buildUrl(token), reqOpts, bodyStr);
    }
    if (!resp.ok) {
      throw new Error(`RTDB ${method} ${rtdbPath} failed (HTTP ${resp.status})`);
    }
    return resp.json;
  }

  async function syncConsoleWithCloudNow() {
    try {
      const remote = await rtdbRequest('GET', '/exocortex_v36/console.json');
      const runMergeWrite = async () => {
        // Re-read fresh local state AFTER the network round-trip so local/MCP edits
        // made while waiting for Firebase RTDB are never overwritten.
        const freshLocal = deps.readConsoleStateSafe();
        if (remote && typeof remote === 'object') {
          const merged = ExocortexEngine.mergeConsoleStateLWW(freshLocal, remote);
          const saved = deps.writeConsoleStateSafe(merged);
          return { freshLocal, saved };
        }
        return { freshLocal, saved: freshLocal };
      };
      const { freshLocal, saved } = (typeof deps.withConsoleLock === 'function')
        ? await deps.withConsoleLock(runMergeWrite)
        : await runMergeWrite();

      if (remote && typeof remote === 'object') {
        const remoteMsgCount = Array.isArray(remote.messages) ? remote.messages.length : 0;
        const remoteRoomCount = remote.rooms ? Object.keys(remote.rooms).length : 0;
        const mergedRoomCount = saved.rooms ? Object.keys(saved.rooms).length : 0;
        if (
          saved.updated_at !== remote.updated_at ||
          saved.messages.length !== remoteMsgCount ||
          mergedRoomCount !== remoteRoomCount
        ) {
          await rtdbRequest('PUT', '/exocortex_v36/console.json', saved);
        }
        if (typeof deps.broadcastServerStateEvent === 'function' && saved.updated_at !== freshLocal.updated_at) {
          deps.broadcastServerStateEvent('console_update', {
            action: 'cloud_sync',
            activeRoomId: saved.active_room_id
          });
        }
        lastSyncAt = new Date().toISOString();
        return { ok: true, synced_at: lastSyncAt };
      }
      await rtdbRequest('PUT', '/exocortex_v36/console.json', freshLocal);
      lastSyncAt = new Date().toISOString();
      return { ok: true, synced_at: lastSyncAt };
    } catch (err) {
      lastError = err.message;
      return { ok: false, error: err.message };
    }
  }

  let syncInFlight = null;
  function syncConsoleWithCloud() {
    if (syncInFlight) return syncInFlight;
    syncInFlight = syncConsoleWithCloudNow().finally(() => { syncInFlight = null; });
    return syncInFlight;
  }

  function scheduledSyncConsoleWithCloud() {
    jobChain = jobChain.then(() => {
      if (!running) return null;
      return syncConsoleWithCloud();
    });
    return jobChain;
  }

  async function publishHeartbeat(online = true) {
    try {
      const lean = typeof deps.findLocalLeanBinary === 'function'
        ? deps.findLocalLeanBinary()
        : { found: false, version: '' };
      const now = Date.now();
      const payload = {
        online: Boolean(online),
        host: os.hostname(),
        platform: process.platform,
        last_seen: now,
        last_seen_iso: new Date(now).toISOString(),
        lean_installed: Boolean(lean && lean.found),
        lean_version: (lean && lean.version) || '',
        capabilities: ['verify_lean', 'verify_and_collapse', 'sync_console', 'run_suite', 'check_conformance', 'draft_lean_proof', 'build_project', 'mutate_room_spec', 'compile_ste', 'certify_project', 'generate_program', 'audit_architecture']
      };
      await rtdbRequest('PUT', '/exocortex_v36/worker_status.json', payload);
      lastHeartbeat = payload;
      return payload;
    } catch (err) {
      lastError = err.message;
      return null;
    }
  }

  async function pruneOldJobs(jobsMap) {
    if (!jobsMap || typeof jobsMap !== 'object') return;
    const now = Date.now();
    const finished = [];
    for (const [jid, j] of Object.entries(jobsMap)) {
      if (!j || typeof j !== 'object') continue;
      if (j.status === 'done' || j.status === 'error') {
        const ts = Number(j.finished_at || j.created_at || 0);
        if (ts > 0 && (now - ts) > MAX_JOB_AGE_MS) {
          await rtdbRequest('DELETE', `/exocortex_v36/jobs/${encodeURIComponent(jid)}.json`).catch(() => {});
        } else {
          finished.push({ jid, ts });
        }
      }
    }
    if (finished.length > MAX_KEPT_FINISHED_JOBS) {
      finished.sort((a, b) => a.ts - b.ts);
      const toRemove = finished.slice(0, finished.length - MAX_KEPT_FINISHED_JOBS);
      for (const item of toRemove) {
        await rtdbRequest('DELETE', `/exocortex_v36/jobs/${encodeURIComponent(item.jid)}.json`).catch(() => {});
      }
    }
  }

  const rtdbAdapter = {
    patch: (p, body) => rtdbRequest('PATCH', p, body),
    put: (p, body) => rtdbRequest('PUT', p, body),
    get: (p) => rtdbRequest('GET', p),
    del: (p) => rtdbRequest('DELETE', p),
    syncConsoleWithCloud
  };

  function sweepPendingJobs() {
    jobChain = jobChain.then(async () => {
      if (!running) return;
      try {
        const jobs = await rtdbRequest('GET', '/exocortex_v36/jobs.json');
        if (!jobs || typeof jobs !== 'object') return;
        const entries = Object.entries(jobs)
          .filter(([, j]) => j && j.status === 'pending')
          .sort((a, b) => Number(a[1].created_at || 0) - Number(b[1].created_at || 0));
        for (const [jid, job] of entries) {
          if (!running) break;
          await processJobData(jid, job, deps, rtdbAdapter);
        }
        await pruneOldJobs(jobs);
      } catch (err) {
        lastError = err.message;
      }
    });
    return jobChain;
  }

  function scheduleReconnect(forceRefresh = false) {
    if (!running || reconnectTimer) return;
    const delay = reconnectDelayMs;
    reconnectDelayMs = Math.min(15000, Math.round(reconnectDelayMs * 1.5));
    reconnectTimer = setTimeout(async () => {
      reconnectTimer = null;
      if (!running) return;
      if (forceRefresh) await refreshIdToken(true);
      startJobsStream();
    }, delay);
  }

  async function startJobsStream() {
    if (!running) return;
    if (sseReq) {
      try { sseReq.destroy(); } catch (_) {}
      sseReq = null;
    }
    const token = await refreshIdToken(false);
    if (!token) {
      scheduleReconnect(false);
      return;
    }
    const dbUrl = (authCfg && authCfg.dbUrl) || DEFAULT_DB_URL;
    const u = new URL(`${dbUrl}/exocortex_v36/jobs.json?auth=${encodeURIComponent(token)}`);
    let sseBuffer = '';

    sseReq = https.request({
      hostname: u.hostname,
      port: u.port || 443,
      path: u.pathname + u.search,
      method: 'GET',
      headers: { Accept: 'text/event-stream' }
    }, (resp) => {
      if (resp.statusCode !== 200) {
        resp.resume();
        scheduleReconnect(resp.statusCode === 401);
        return;
      }
      reconnectDelayMs = 2000;
      resp.setEncoding('utf8');
      resp.on('data', (chunk) => {
        const parsed = parseRtdbSseChunk(sseBuffer, chunk);
        sseBuffer = parsed.remainder;
        for (const ev of parsed.events) {
          if (ev.event === 'put' || ev.event === 'patch') {
            sweepPendingJobs();
          } else if (ev.event === 'auth_revoked' || ev.event === 'cancel') {
            try { sseReq.destroy(); } catch (_) {}
            scheduleReconnect(true);
            return;
          }
        }
      });
      resp.on('end', () => {
        sseReq = null;
        scheduleReconnect(false);
      });
      resp.on('error', () => {
        sseReq = null;
        scheduleReconnect(false);
      });
    });

    sseReq.on('error', (err) => {
      lastError = err.message;
      sseReq = null;
      scheduleReconnect(false);
    });
    sseReq.end();
  }

  async function start(newAuthCfg = null) {
    if (newAuthCfg) {
      authCfg = saveWorkerAuth(newAuthCfg, authPath);
    } else {
      authCfg = loadWorkerAuth(authPath);
    }
    if (!authCfg) return { ok: false, error: 'Missing worker auth config.' };
    if (running) {
      await publishHeartbeat(true);
      await sweepPendingJobs();
      return { ok: true, running: true, alreadyRunning: true };
    }
    running = true;
    await publishHeartbeat(true);
    await syncConsoleWithCloud();
    await sweepPendingJobs();
    startJobsStream();

    heartbeatTimer = setInterval(() => { publishHeartbeat(true); }, HEARTBEAT_INTERVAL_MS);
    syncTimer = setInterval(() => { scheduledSyncConsoleWithCloud(); }, CONSOLE_SYNC_INTERVAL_MS);
    sweepTimer = setInterval(() => { sweepPendingJobs(); }, FALLBACK_SWEEP_INTERVAL_MS);
    if (heartbeatTimer.unref) heartbeatTimer.unref();
    if (syncTimer.unref) syncTimer.unref();
    if (sweepTimer.unref) sweepTimer.unref();
    return { ok: true, running: true };
  }

  async function stop() {
    running = false;
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
    if (syncTimer) { clearInterval(syncTimer); syncTimer = null; }
    if (sweepTimer) { clearInterval(sweepTimer); sweepTimer = null; }
    if (sseReq) {
      try { sseReq.destroy(); } catch (_) {}
      sseReq = null;
    }
    if (authCfg) {
      await publishHeartbeat(false).catch(() => {});
    }
  }

  function getStatus() {
    return {
      paired: Boolean(authCfg || hasWorkerAuth(authPath)),
      running,
      last_heartbeat: lastHeartbeat,
      last_sync_at: lastSyncAt,
      last_error: lastError
    };
  }

  return {
    start,
    stop,
    getStatus,
    sweepPendingJobs,
    syncConsoleWithCloud,
    publishHeartbeat
  };
}

function promptText(question, hidden = false) {
  return new Promise((resolve) => {
    if (!hidden) {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      rl.question(question, (ans) => {
        rl.close();
        resolve(ans);
      });
      return;
    }
    process.stdout.write(question);
    const stdin = process.stdin;
    const wasRaw = Boolean(stdin.isRaw);
    if (stdin.isTTY) stdin.setRawMode(true);
    stdin.resume();
    let value = '';
    const onData = (ch) => {
      const s = ch.toString('utf8');
      if (s === '\r' || s === '\n' || s === '\u0004') {
        if (stdin.isTTY) stdin.setRawMode(wasRaw);
        stdin.pause();
        stdin.removeListener('data', onData);
        process.stdout.write('\n');
        resolve(value);
      } else if (s === '\u0003') {
        process.exit(1);
      } else if (s === '\u007f' || s === '\b') {
        if (value.length > 0) value = value.slice(0, -1);
      } else {
        value += s;
      }
    };
    stdin.on('data', onData);
  });
}

async function resolveFirebaseWebConfig() {
  let apiKey = String(process.env.FIREBASE_WEB_API_KEY || '').trim();
  let dbUrl = String(process.env.FIREBASE_DB_URL || DEFAULT_DB_URL).trim();
  try {
    const sessPath = path.join(__dirname, 'exocortex_sessions.json');
    if (fs.existsSync(sessPath)) {
      const sess = JSON.parse(fs.readFileSync(sessPath, 'utf8') || '{}');
      if (sess._global) {
        if (!apiKey && sess._global.firebaseWebApiKey) apiKey = String(sess._global.firebaseWebApiKey).trim();
        if (sess._global.firebaseDbUrl) dbUrl = String(sess._global.firebaseDbUrl).trim();
      }
    }
  } catch (_) {}
  const hostingUrl = String(process.env.PENNY_FIREBASE_HOSTING_URL || '').trim().replace(/\/+$/, '');
  if (!apiKey && hostingUrl) {
    try {
      const resp = await httpsRequestRaw(`${hostingUrl}/__/firebase/init.json`);
      if (resp.ok && resp.json) {
        if (resp.json.apiKey) apiKey = String(resp.json.apiKey).trim();
        if (resp.json.databaseURL) dbUrl = String(resp.json.databaseURL).trim();
      }
    } catch (_) {}
  }
  return { apiKey, dbUrl: dbUrl.replace(/\/+$/, '') || DEFAULT_DB_URL };
}

async function runCliLogin() {
  const cfg = await resolveFirebaseWebConfig();
  if (!cfg.apiKey) {
    console.error('[PC Processor] Could not resolve Firebase Web API Key.');
    process.exit(1);
  }
  const email = String(await promptText('Penny Firebase Email: ', false)).trim();
  const password = await promptText('Penny Firebase Password: ', true);
  if (!email || !password) {
    console.error('[PC Processor] Email and password are required.');
    process.exit(1);
  }
  const resp = await httpsRequestRaw(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(cfg.apiKey)}`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' } },
    JSON.stringify({ email, password, returnSecureToken: true })
  );
  if (!resp.ok || !resp.json || !resp.json.refreshToken) {
    console.error(`[PC Processor] Sign-in failed: ${(resp.json && resp.json.error && resp.json.error.message) || 'HTTP ' + resp.status}`);
    process.exit(1);
  }
  if (resp.json.localId !== OWNER_FIREBASE_UID) {
    console.error('[PC Processor] Signed-in account does not match owner UID.');
    process.exit(1);
  }
  const expiresSec = Math.max(60, Number(resp.json.expiresIn || 3600));
  saveWorkerAuth({
    email: resp.json.email || email,
    uid: resp.json.localId,
    apiKey: cfg.apiKey,
    dbUrl: cfg.dbUrl,
    refreshToken: resp.json.refreshToken,
    idToken: resp.json.idToken,
    expiresAt: Date.now() + expiresSec * 1000
  });
  console.log('[PC Processor] Paired successfully. Starting cloud mailbox listener...');
}

if (require.main === module) {
  (async () => {
    if (process.argv.includes('--login')) {
      await runCliLogin();
    }
    if (!hasWorkerAuth()) {
      console.error('[PC Processor] Not paired yet. Run "node pc_worker.js --login" or open http://localhost:3000/console while signed in.');
      process.exit(1);
    }
    const {
      findLocalLeanBinary,
      runRealLean4Verify,
      readConsoleStateSafe,
      writeConsoleStateSafe,
      broadcastServerStateEvent,
      runZeroEgressSandbox,
      draftLeanProofForRoom,
      generateRoomCodeForBuild,
      withConsoleLock
    } = require('./server.js');
    const worker = createWorker({
      findLocalLeanBinary,
      runRealLean4Verify,
      readConsoleStateSafe,
      writeConsoleStateSafe,
      broadcastServerStateEvent,
      runZeroEgressSandbox,
      draftLeanProofForRoom,
      generateRoomCodeForBuild,
      withConsoleLock
    });
    const res = await worker.start();
    if (!res.ok) {
      console.error('[PC Processor] Failed to start:', res.error);
      process.exit(1);
    }
    const lean = findLocalLeanBinary();
    console.log(`[PC Processor] Connected to Firebase RTDB cloud mailbox (Lean 4: ${lean.found ? lean.version : 'not found'})`);
    const shutdown = async () => {
      await worker.stop();
      process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  })().catch((err) => {
    console.error('[PC Processor Error]', err.message);
    process.exit(1);
  });
}

module.exports = {
  createWorker,
  parseRtdbSseChunk,
  isWorkerStatusFresh,
  processJobData,
  loadWorkerAuth,
  saveWorkerAuth,
  hasWorkerAuth
};
