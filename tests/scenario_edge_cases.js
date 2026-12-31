'use strict';

const assert = require('assert');
const path = require('path');

const PROJECT_DIR = path.resolve(__dirname, '..');
const Engine = require(path.join(PROJECT_DIR, 'exocortex_engine.js'));
const ServerMod = require(path.join(PROJECT_DIR, 'server.js'));
const PcWorker = require(path.join(PROJECT_DIR, 'pc_worker.js'));

async function runScenarioWalkthrough() {
  const results = [];
  const state = Engine.createInitialConsoleState();

  function record(id, name, status, detail, extra = {}) {
    results.push({ id, name, status, detail, ...extra });
  }

  // 1. Nested Rooms & Focus Limits (INV_1 + INV_2)
  let vaultRoom, keyDoorRoom, sceneARoom, sceneBRoom;
  try {
    const rVault = Engine.create_fractal_room(state, {
      title: 'Vault Game',
      subject: 'Locked Vault puzzle game design and invariants.',
      body: 'Secret Vault Game specification.',
      parent_room_id: 'room-general',
      reason: 'Isolate the Vault Game project in its own Fractal Room.'
    });
    assert.strictEqual(rVault.ok, true);
    vaultRoom = rVault.room;

    const rKeyDoor = Engine.create_fractal_room(state, {
      title: 'Key & Door Rules',
      subject: 'Vault door unlocking rules and invariants.',
      body: 'Only the Brass Key unlocks the main vault door.',
      parent_room_id: vaultRoom.id,
      reason: 'Separate security door logic from room narrative.'
    });
    assert.strictEqual(rKeyDoor.ok, true);
    keyDoorRoom = rKeyDoor.room;

    const rSceneA = Engine.create_fractal_room(state, {
      title: 'Scene A: Entry Hall',
      subject: 'Opening hallway where Brass Key is found.',
      body: 'Guard stands near the entry pedestal holding the Brass Key.',
      parent_room_id: vaultRoom.id,
      reason: 'Hold Scene A layout without crowding Key & Door rules.'
    });
    assert.strictEqual(rSceneA.ok, true);
    sceneARoom = rSceneA.room;

    const rSceneB = Engine.create_fractal_room(state, {
      title: 'Scene B: Diplomatic Wing',
      subject: 'Optional diplomatic wing side quest.',
      body: 'Ambassadors debate vault access protocols.',
      parent_room_id: vaultRoom.id,
      reason: 'Keep diplomatic wing narrative separate from entry hall.'
    });
    assert.strictEqual(rSceneB.ok, true);
    sceneBRoom = rSceneB.room;

    const enterRes = Engine.enter_room(state, keyDoorRoom.id);
    assert.strictEqual(enterRes.ok, true);
    const activeZones = Object.values(state.rooms).filter(r => r.state === 'ACTIVE_ZONE');
    assert.strictEqual(activeZones.length, 1);
    assert.strictEqual(activeZones[0].id, keyDoorRoom.id);

    const peek = Engine.peek_subrooms(state, vaultRoom.id);
    assert.strictEqual(peek.ok, true);
    assert.strictEqual(peek.subrooms.length, 3);
    for (const sub of peek.subrooms) {
      assert.strictEqual(sub.body, undefined, 'INV_2: peek_subrooms must not expose child body');
    }

    const fakeEnter = Engine.enter_room(state, 'room-does-not-exist');
    assert.strictEqual(fakeEnter.ok, false);
    assert.strictEqual(fakeEnter.code, Engine.ERROR_CODES.ERR_ROOM_NOT_FOUND);

    record(1, 'Nested Rooms & Focus Limits (INV_1 + INV_2)', 'PASS', '3 subrooms created; 1 ACTIVE_ZONE enforced; peek hides bodies; fake room rejected (ERR_ROOM_NOT_FOUND).');
  } catch (err) {
    record(1, 'Nested Rooms & Focus Limits (INV_1 + INV_2)', 'FAIL', err.message);
  }

  // 2. No Rules or Rooms Without a Reason (Provenance Guard)
  try {
    const noReasonRoom = Engine.create_fractal_room(state, {
      title: 'Unexplained Room',
      parent_room_id: vaultRoom.id,
      reason: ''
    });
    assert.strictEqual(noReasonRoom.ok, false);
    assert.strictEqual(noReasonRoom.code, Engine.ERROR_CODES.ERR_REASON_REQUIRED);

    const noReasonRule = Engine.add_reason_backed_rule(state, keyDoorRoom.id, {
      directive: 'Always require Brass Key',
      reason: ''
    });
    assert.strictEqual(noReasonRule.ok, false);
    assert.strictEqual(noReasonRule.code, Engine.ERROR_CODES.ERR_REASON_REQUIRED);

    const orphanRule = Engine.add_reason_backed_rule(state, keyDoorRoom.id, {
      directive: 'Always require Brass Key',
      reason: 'Prevents unauthorized entry.',
      derived_from_id: 'room-missing-origin'
    });
    assert.strictEqual(orphanRule.ok, false);
    assert.strictEqual(orphanRule.code, Engine.ERROR_CODES.ERR_DERIVED_SOURCE_NOT_FOUND);

    const goodRule = Engine.add_reason_backed_rule(state, keyDoorRoom.id, {
      directive: 'Always require the Brass Key to unlock the vault door',
      reason: 'Enforces locked-vault security invariant.',
      derived_from_id: vaultRoom.id
    });
    assert.strictEqual(goodRule.ok, true);

    const audit = Engine.audit_reason_provenance(state);
    assert.strictEqual(audit.ok, true);
    record(2, 'No Rules or Rooms Without a Reason', 'PASS', 'Blocked empty-reason room/rule (ERR_REASON_REQUIRED) & missing origin (ERR_DERIVED_SOURCE_NOT_FOUND); valid rule passed provenance audit.');
  } catch (err) {
    record(2, 'No Rules or Rooms Without a Reason', 'FAIL', err.message);
  }

  // 3. Contradiction Detection & Human Approval Gate (+ Semantic Gap Probe)
  try {
    const stagedBogus = Engine.stage_builder_proposal(state, {
      kind: 'create_room',
      room_id: keyDoorRoom.id,
      title: 'Add Backdoor Bypass Room',
      reason: 'Test proposal decline path.',
      payload: {
        title: 'Backdoor Bypass',
        parent_room_id: vaultRoom.id,
        reason: 'Bypass door check.'
      }
    });
    assert.strictEqual(stagedBogus.ok, true);
    const decl = Engine.resolveProposal(state, stagedBogus.proposal.id, 'declined');
    assert.strictEqual(decl.ok, true);
    assert.strictEqual(Object.values(state.rooms).some(r => r.title === 'Backdoor Bypass'), false);

    // Direct contradiction via Gatekeeper
    const u1 = Engine.appendMessage(state, { role: 'user', text: 'Always require the Brass Key to unlock the vault door.' });
    const a1 = Engine.appendMessage(state, { role: 'assistant', text: 'Saved Brass Key requirement.' });
    Engine.runBackgroundGatekeeper(state, u1, a1, {
      key_premise: 'Always require the Brass Key to unlock the vault door.'
    });

    const u2 = Engine.appendMessage(state, { role: 'user', text: 'Never require the Brass Key to unlock the vault door.' });
    const a2 = Engine.appendMessage(state, { role: 'assistant', text: 'Noted.' });
    const gate2 = Engine.runBackgroundGatekeeper(state, u2, a2, {
      suggested_room_title: 'Override Key Rule',
      key_premise: 'Never require the Brass Key to unlock the vault door.'
    });
    assert.ok(gate2.contradictions_found >= 1, 'Expected polarity contradiction to be flagged');
    const cProp = state.proposals.find(p => p.status === 'pending' && p.kind === 'CONTRADICTION');
    assert.ok(cProp, 'Expected pending CONTRADICTION proposal');

    const approvedClash = Engine.resolveProposal(state, cProp.id, 'approved');
    assert.strictEqual(approvedClash.ok, true);
    assert.strictEqual(state.rooms[state.active_room_id].state, 'CONTESTED');
    assert.ok(state.edges.some(e => e.type === 'BRIDGES_TO' && e.target_id === 'room-method-scientific'));

    // Probe A: cue word 'without' (no 'always'/'never')
    const subtleState = Engine.createInitialConsoleState();
    const su1 = Engine.appendMessage(subtleState, { role: 'user', text: 'Always require the Brass Key to unlock the vault door.' });
    const sa1 = Engine.appendMessage(subtleState, { role: 'assistant', text: 'Saved.' });
    Engine.runBackgroundGatekeeper(subtleState, su1, sa1, {
      key_premise: 'Always require the Brass Key to unlock the vault door.'
    });
    const su2 = Engine.appendMessage(subtleState, { role: 'user', text: 'The guard opens the vault door without any key.' });
    const sa2 = Engine.appendMessage(subtleState, { role: 'assistant', text: 'Ok.' });
    const subtleCueGate = Engine.runBackgroundGatekeeper(subtleState, su2, sa2, {
      suggested_room_title: 'Guard Shortcut',
      key_premise: 'The guard opens the vault door without any key.'
    });

    // Probe B: purely implicit clash (no negative cue word at all)
    const implicitState = Engine.createInitialConsoleState();
    const iu1 = Engine.appendMessage(implicitState, { role: 'user', text: 'Only the Brass Key unlocks the vault door.' });
    const ia1 = Engine.appendMessage(implicitState, { role: 'assistant', text: 'Saved.' });
    Engine.runBackgroundGatekeeper(implicitState, iu1, ia1, {
      key_premise: 'Only the Brass Key unlocks the vault door.'
    });
    const iu2 = Engine.appendMessage(implicitState, { role: 'user', text: 'A 4-digit keypad code unlocks the vault door.' });
    const ia2 = Engine.appendMessage(implicitState, { role: 'assistant', text: 'Ok.' });
    const implicitGate = Engine.runBackgroundGatekeeper(implicitState, iu2, ia2, {
      suggested_room_title: 'Keypad Entry',
      key_premise: 'A 4-digit keypad code unlocks the vault door.'
    });

    record(3, 'Contradiction Detection & Approval Gate', 'PASS', 'Declined bogus proposal cleanly; flagged & approved explicit clash -> CONTESTED + Scientific Method bridge.', {
      without_cue_probe: subtleCueGate.contradictions_found >= 1 ? 'CAUGHT ("without" cue caught offline)' : 'missed',
      gap_probe_implicit_wording: implicitGate.contradictions_found === 0 ? 'GAP_CONFIRMED: offline checker relies on cue words; implicit semantic clashes need AI/Lean gate' : 'caught'
    });
  } catch (err) {
    record(3, 'Contradiction Detection & Approval Gate', 'FAIL', err.message);
  }

  // 4. Real Lean 4 Proof Gate & Verified Collapse (+ Section 10 Gap Probe)
  let validLeanJobResult = null;
  try {
    // Cheat A: sorry
    const sorryRes = await ServerMod.runRealLean4Verify('theorem vault_cheat (k d : Prop) : d := by sorry');
    assert.strictEqual(sorryRes.ok, false);
    assert.strictEqual(sorryRes.code, Engine.ERROR_CODES.ERR_LEAN_SORRY_DETECTED);

    // Cheat B: wrong logic / type mismatch
    const badLogicRes = await ServerMod.runRealLean4Verify('theorem unlock_without_key (has_key can_unlock : Prop) (h : ¬has_key) : can_unlock := by exact h');
    assert.strictEqual(badLogicRes.ok, false);
    assert.strictEqual(badLogicRes.code, Engine.ERROR_CODES.ERR_LEAN_COMPILE_FAIL);

    // Cheat C: collapse without running Lean
    const unverifiedCollapse = Engine.verify_and_collapse(state, keyDoorRoom.id, {
      lean_code: 'theorem key_unlocks_door (has_key : Prop) (h : has_key) : has_key := by exact h'
    });
    assert.strictEqual(unverifiedCollapse.ok, false);
    assert.strictEqual(unverifiedCollapse.code, Engine.ERROR_CODES.ERR_LEAN_RUNNER_UNAVAILABLE);

    // Real valid proof through PC Cloud Worker processJobData
    const jobEvents = [];
    let workerStateCopy = Engine.ensureConsoleState(JSON.parse(JSON.stringify(state)));
    const mockRtdb = {
      patch: async (p, body) => { jobEvents.push({ p, status: body.status }); return body; },
      put: async () => ({ ok: true }),
      syncConsoleWithCloud: async () => ({ ok: true })
    };
    const workerDeps = {
      findLocalLeanBinary: ServerMod.findLocalLeanBinary,
      runRealLean4Verify: ServerMod.runRealLean4Verify,
      readConsoleStateSafe: () => workerStateCopy,
      writeConsoleStateSafe: (s) => { workerStateCopy = Engine.ensureConsoleState(s); return workerStateCopy; }
    };
    validLeanJobResult = await PcWorker.processJobData('job-vault-ok', {
      id: 'job-vault-ok',
      type: 'verify_lean',
      status: 'pending',
      payload: { lean_code: 'theorem key_unlocks_door (has_key : Prop) (h : has_key) : has_key := by exact h' }
    }, workerDeps, mockRtdb);
    assert.strictEqual(validLeanJobResult.status, 'done');
    assert.strictEqual(validLeanJobResult.ok, true);
    assert.strictEqual(validLeanJobResult.result.verification.exit_code, 0);
    assert.strictEqual(validLeanJobResult.result.verification.engine, 'local_lean4');
    assert.deepStrictEqual(jobEvents.map(e => e.status), ['running', 'done']);

    const collapseRes = Engine.verify_and_collapse(state, keyDoorRoom.id, {
      lean_code: 'theorem key_unlocks_door (has_key : Prop) (h : has_key) : has_key := by exact h',
      lean_verification: validLeanJobResult.result.verification,
      verified_rule: 'has_key -> has_key'
    });
    assert.strictEqual(collapseRes.ok, true);
    assert.strictEqual(state.rooms[keyDoorRoom.id].state, 'VERIFIED_COLLAPSED');

    // Section 10 check: vacuous theorem (1 = 1) AND unrelated theorem (apple) must BOTH be blocked (ERR_SPEC_WEAKENED)
    const bioProbe = Engine.create_fractal_room(state, {
      title: 'Biometric Lock Rule Probe',
      subject: 'Requires fingerprint scan to open inner vault.',
      parent_room_id: vaultRoom.id,
      reason: 'Verify Section 10 blocks unrelated or vacuous proofs.',
      logic_contract: {
        if_inputs: ['fingerprint_valid'],
        do_action: 'unlock inner vault',
        then_outputs: ['inner_vault_open']
      }
    });
    assert.strictEqual(bioProbe.ok, true);
    Engine.add_reason_backed_rule(state, bioProbe.room.id, {
      directive: 'Require valid fingerprint scan for inner vault',
      reason: 'Blocks bypass of biometric scanner.',
      derived_from_id: vaultRoom.id
    });

    const unrelatedLean = await ServerMod.runRealLean4Verify('theorem unrelated_ok : 1 = 1 := rfl');
    assert.strictEqual(unrelatedLean.ok, true);
    const vacuousBlocked = Engine.verify_and_collapse(state, bioProbe.room.id, {
      lean_code: 'theorem unrelated_ok : 1 = 1 := rfl',
      lean_verification: unrelatedLean
    });
    assert.strictEqual(vacuousBlocked.ok, false);
    assert.strictEqual(vacuousBlocked.code, Engine.ERROR_CODES.ERR_SPEC_WEAKENED);

    const appleLean = await ServerMod.runRealLean4Verify('theorem apple_ok (apple : Prop) (h : apple) : apple := by exact h');
    assert.strictEqual(appleLean.ok, true);
    const mismatchBlocked = Engine.verify_and_collapse(state, bioProbe.room.id, {
      lean_code: 'theorem apple_ok (apple : Prop) (h : apple) : apple := by exact h',
      lean_verification: appleLean
    });
    assert.strictEqual(mismatchBlocked.ok, false);
    assert.strictEqual(mismatchBlocked.code, Engine.ERROR_CODES.ERR_SPEC_WEAKENED);

    record(4, 'Real Lean 4 Proof Gate & Section 10 Meaning Check', 'PASS', 'Blocked sorry, type mismatch, unverified collapse, vacuous 1=1 (ERR_SPEC_WEAKENED), and unrelated apple theorem (ERR_SPEC_WEAKENED); PC worker ran Lean 4.37.0 and collapsed Key & Door Rules.');
  } catch (err) {
    record(4, 'Real Lean 4 Proof Gate & Verified Collapse', 'FAIL', err.message);
  }

  // 5. Superseding Old Rules & Stale Suppression (INV_3 + Auto-Retire)
  try {
    const childFromSceneA = Engine.create_fractal_room(state, {
      title: 'Scene A Guard Patrol',
      parent_room_id: vaultRoom.id,
      derived_from_id: sceneARoom.id,
      reason: 'Patrol timing derived from Scene A layout.'
    });
    assert.strictEqual(childFromSceneA.ok, true);
    const ruleFromSceneA = Engine.add_reason_backed_rule(state, childFromSceneA.room.id, {
      directive: 'Guard carries Brass Key in Entry Hall',
      reason: 'Matches Scene A pedestal setup.',
      derived_from_id: sceneARoom.id
    });
    assert.strictEqual(ruleFromSceneA.ok, true);

    const v2Room = Engine.create_fractal_room(state, {
      title: 'Biometric Lock V2',
      subject: 'Replaces Entry Hall Brass Key flow with biometric lock.',
      parent_room_id: vaultRoom.id,
      reason: 'Upgrade vault entry to biometric verification.'
    });
    assert.strictEqual(v2Room.ok, true);
    const v2Lean = await ServerMod.runRealLean4Verify('theorem bio_v2 (scan : Prop) (h : scan) : scan := by exact h');
    assert.strictEqual(v2Lean.ok, true);

    const v2Collapse = Engine.verify_and_collapse(state, v2Room.room.id, {
      lean_code: 'theorem bio_v2 (scan : Prop) (h : scan) : scan := by exact h',
      lean_verification: v2Lean,
      supersede_room_ids: [sceneARoom.id]
    });
    assert.strictEqual(v2Collapse.ok, true);
    assert.strictEqual(state.rooms[sceneARoom.id].state, 'STALE');

    const enterStale = Engine.enter_room(state, sceneARoom.id);
    assert.strictEqual(enterStale.ok, false);
    assert.strictEqual(enterStale.code, Engine.ERROR_CODES.ERR_INV3_STALE_ROOM);

    const bridgeToStale = {
      id: 'edge-bridge-stale-probe',
      source_id: state.active_room_id,
      target_id: sceneARoom.id,
      type: 'BRIDGES_TO',
      salience_weight: 0.5,
      reason: 'Probe pull_via_web stale suppression.',
      status: 'approved',
      updated_at: new Date().toISOString()
    };
    state.edges.push(bridgeToStale);
    const pullStale = Engine.pull_via_web(state, bridgeToStale.id, 'Brass Key');
    assert.strictEqual(pullStale.ok, false);
    assert.strictEqual(pullStale.code, Engine.ERROR_CODES.ERR_INV3_STALE_ROOM);

    const staleAudit = Engine.audit_reason_provenance(state, { autoRetireSuperseded: true });
    assert.strictEqual(staleAudit.ok, false);
    assert.ok(staleAudit.superseded_rules.some(r => r.retired === true && r.derived_from_id === sceneARoom.id));

    record(5, 'Superseding Old Rules & Stale Suppression (INV_3)', 'PASS', 'Superseded Scene A -> STALE; blocked enter & pull_via_web (ERR_INV3_STALE_ROOM); auto-retired dependent rule.');
  } catch (err) {
    record(5, 'Superseding Old Rules & Stale Suppression (INV_3)', 'FAIL', err.message);
  }

  // 6. Oversized Room Split & Duplicate Guard (INV_4)
  try {
    const tinyRoom = Engine.create_fractal_room(state, {
      title: 'Tiny Note Room',
      body: 'Single short line.',
      parent_room_id: vaultRoom.id,
      reason: 'Verify tiny rooms do not split.'
    });
    assert.strictEqual(tinyRoom.ok, true);
    const tinySplit = Engine.split_room(state, tinyRoom.room.id);
    assert.strictEqual(tinySplit.ok, false);
    assert.strictEqual(tinySplit.code, Engine.ERROR_CODES.ERR_INV4_SPLIT_TOO_SMALL);

    Engine.enter_room(state, sceneBRoom.id);
    for (let i = 1; i <= 6; i++) {
      Engine.appendMessage(state, {
        role: i % 2 ? 'user' : 'assistant',
        room_id: sceneBRoom.id,
        text: `Diplomatic Wing protocol clause ${i}: ` + 'Ambassador credential verification rule. '.repeat(20)
      });
    }
    const split1 = Engine.split_room(state, sceneBRoom.id);
    assert.strictEqual(split1.ok, true);
    assert.strictEqual(split1.children.length, 2);

    const split2 = Engine.split_room(state, sceneBRoom.id);
    assert.strictEqual(split2.ok, false);
    assert.strictEqual(split2.code, Engine.ERROR_CODES.ERR_INV4_SPLIT_DUPLICATE);

    record(6, 'Oversized Room Split & Duplicate Guard (INV_4)', 'PASS', 'Blocked tiny split (ERR_INV4_SPLIT_TOO_SMALL); split oversized Scene B into 2 children; blocked duplicate split (ERR_INV4_SPLIT_DUPLICATE).');
  } catch (err) {
    record(6, 'Oversized Room Split & Duplicate Guard (INV_4)', 'FAIL', err.message);
  }

  // 7. Visibility Gradient & Scrolled-Up Context Recall
  try {
    const vgState = Engine.createInitialConsoleState();
    const clueRoom = Engine.create_fractal_room(vgState, {
      title: 'Earlier Clues',
      subject: 'Early notes from entry sequence.',
      parent_room_id: 'room-general',
      reason: 'Store early clue separately so INV_2 keeps it dormant later.'
    });
    assert.strictEqual(clueRoom.ok, true);
    Engine.enter_room(vgState, clueRoom.room.id);
    Engine.appendMessage(vgState, { role: 'user', room_id: clueRoom.room.id, text: 'Routine early setup turn #1' });
    Engine.appendMessage(vgState, { role: 'user', room_id: clueRoom.room.id, text: 'Remember clue: SILVER_LOCKET_CLUE_77 opens the side panel.' });

    // Switch back to room-general and add 12 turns so clueRoom becomes dormant and turn #2 ages out of tail
    Engine.enter_room(vgState, 'room-general');
    for (let i = 3; i <= 14; i++) {
      Engine.appendMessage(vgState, {
        role: i % 2 ? 'user' : 'assistant',
        room_id: 'room-general',
        text: `Routine vault turn #${i}`
      });
    }
    const withoutScroll = Engine.assembleZonePromptPayload(vgState, {
      userMessage: 'What is our current status?',
      viewportMessageSeqs: []
    });
    assert.strictEqual(withoutScroll.prompt.includes('SILVER_LOCKET_CLUE_77'), false);
    assert.ok(withoutScroll.receipt.faded_message_count > 0);

    const withScroll = Engine.assembleZonePromptPayload(vgState, {
      userMessage: 'What opens the side panel?',
      viewportMessageSeqs: [2]
    });
    assert.strictEqual(withScroll.prompt.includes('SILVER_LOCKET_CLUE_77'), true);
    assert.ok(withScroll.receipt.viewport_boosted_seqs.includes(2));
    assert.ok(withScroll.receipt.faded_message_count > 0);

    record(7, 'Visibility Gradient & Scrolled-Up Context Recall', 'PASS', `Aged turn #2 in dormant room out of tail (${withoutScroll.receipt.faded_message_count} faded, hidden by INV_2), then recalled SILVER_LOCKET_CLUE_77 cleanly when scrolled into viewport.`);
  } catch (err) {
    record(7, 'Visibility Gradient & Scrolled-Up Context Recall', 'FAIL', err.message);
  }

  // 8. Two-Device Sync Merge (Phone + PC Offline Edits)
  try {
    const base = Engine.createInitialConsoleState();
    const phoneState = Engine.ensureConsoleState(JSON.parse(JSON.stringify(base)));
    const pcState = Engine.ensureConsoleState(JSON.parse(JSON.stringify(base)));

    Engine.appendMessage(phoneState, {
      id: 'msg-phone-vault',
      role: 'user',
      text: 'Phone note: Vault keypad has 4 digits',
      ts: '2026-12-15T12:00:01.000Z',
      device_id: 'mobile'
    });
    Engine.appendMessage(pcState, {
      id: 'msg-pc-vault',
      role: 'user',
      text: 'PC note: Backup generator overrides alarm',
      ts: '2026-12-15T12:00:02.000Z',
      device_id: 'pc'
    });

    const merged = Engine.mergeConsoleStateLWW(phoneState, pcState);
    const texts = merged.messages.map(m => m.text);
    assert.ok(texts.includes('Phone note: Vault keypad has 4 digits'));
    assert.ok(texts.includes('PC note: Backup generator overrides alarm'));

    record(8, 'Two-Device Sync Merge (Phone + PC)', 'PASS', 'Merged independent Phone and PC edits with zero message loss.');
  } catch (err) {
    record(8, 'Two-Device Sync Merge (Phone + PC)', 'FAIL', err.message);
  }

  // 9. Urgency & Completion Pull
  try {
    const uState = Engine.createInitialConsoleState();
    const uVault = Engine.create_fractal_room(uState, {
      title: 'Vault Completion Blocker',
      subject: 'Final vault latch rule awaiting proof.',
      parent_room_id: 'room-general',
      reason: 'Verify latch rule pulls Penny toward completion.',
      logic_contract: { if_inputs: ['latch_closed'], do_action: 'seal vault', then_outputs: ['sealed'] }
    });
    assert.strictEqual(uVault.ok, true);
    Engine.add_reason_backed_rule(uState, uVault.room.id, {
      directive: 'Seal vault only when latch_closed is true',
      reason: 'Prevents half-open vault lock.',
      derived_from_id: 'room-general'
    });

    const pullBefore = Engine.computeCompletionPull(uState);
    assert.strictEqual(pullBefore.top_blocker.room_id, uVault.room.id);
    assert.ok(pullBefore.top_blocker.score >= 7);

    const jump = Engine.pull_next_urgent(uState);
    assert.strictEqual(jump.completed, false);
    assert.strictEqual(uState.active_room_id, uVault.room.id);

    const promptPayload = Engine.assembleZonePromptPayload(uState, { userMessage: 'What is next?' });
    assert.ok(promptPayload.prompt.includes('=== [COMPLETION PULL — TOP BLOCKERS] ==='));
    assert.ok(promptPayload.prompt.includes('Vault Completion Blocker'));

    const latchLean = await ServerMod.runRealLean4Verify('theorem latch_ok (latch_closed : Prop) (h : latch_closed) : latch_closed := by exact h');
    assert.strictEqual(latchLean.ok, true);
    const collapsed = Engine.verify_and_collapse(uState, uVault.room.id, {
      lean_code: 'theorem latch_ok (latch_closed : Prop) (h : latch_closed) : latch_closed := by exact h',
      lean_verification: latchLean
    });
    assert.strictEqual(collapsed.ok, true);

    const pullAfter = Engine.computeCompletionPull(uState);
    assert.strictEqual(pullAfter.blocker_count, 0);
    assert.strictEqual(pullAfter.completion_pct, 100);

    record(9, 'Urgency & Completion Pull', 'PASS', 'Ranked unverified vault rule #1 (score 7), jumped straight to it, injected top blocker into Penny context, and dropped blockers to 0 after Lean 4 lock.');
  } catch (err) {
    record(9, 'Urgency & Completion Pull', 'FAIL', err.message);
  }

  // 10. 1-Tap Proof Draft + Final Build Pass (Sec 11 Silent-Catch Ban & Verified Assembly)
  try {
    const bState = Engine.createInitialConsoleState();
    const bRoom = Engine.create_fractal_room(bState, {
      title: 'Vault Pin Validator',
      subject: 'Validates 4-digit vault PIN code.',
      parent_room_id: 'room-general',
      reason: 'Assemble verified code artifact.',
      logic_contract: {
        if_inputs: ['pin_code'],
        do_action: 'validate pin',
        then_outputs: ['valid'],
        output_schema: { type: 'object', required: ['valid'], properties: { valid: { type: 'boolean' } } },
        io_cases: [
          { fn_name: 'checkPin', input: ['1234'], expected_output: { valid: true }, label: '4 digits valid' },
          { fn_name: 'checkPin', input: ['12'], expected_output: { valid: false }, label: '2 digits invalid' }
        ]
      }
    }).room;

    const draftedProof = Engine.draftLeanProofStubFromRoom(bRoom);
    const leanRes = await ServerMod.runRealLean4Verify(draftedProof);
    assert.strictEqual(leanRes.ok, true);
    const col = Engine.verify_and_collapse(bState, bRoom.id, { lean_code: draftedProof, lean_verification: leanRes });
    assert.strictEqual(col.ok, true);

    // Confirm silent catch is blocked
    Engine.set_room_output(bState, bRoom.id, {
      filename: 'vault_validator.js',
      code: 'function checkPin(p) { try { return { valid: /^\\d{4}$/.test(p) }; } catch (e) {} }'
    });
    const badBuild = Engine.assembleProjectBuild(bState, { verifiedOnly: true, runSandboxFn: ServerMod.runZeroEgressSandbox });
    assert.strictEqual(badBuild.ok, false);
    assert.strictEqual(badBuild.code, Engine.ERROR_CODES.ERR_SILENT_CATCH_DETECTED);

    // Replace with clean code and assemble verified build
    Engine.set_room_output(bState, bRoom.id, {
      filename: 'vault_validator.js',
      code: 'function checkPin(p) { return { valid: /^\\d{4}$/.test(String(p || "")) }; }'
    });
    const goodBuild = Engine.assembleProjectBuild(bState, { verifiedOnly: true, runSandboxFn: ServerMod.runZeroEgressSandbox });
    assert.strictEqual(goodBuild.ok, true);
    assert.strictEqual(goodBuild.rooms_built, 1);
    assert.ok(goodBuild.total_assertions >= 4);

    record(10, '1-Tap Proof Draft + Final Build Pass', 'PASS', `Drafted proof compiled (Lean 4.37.0), locked room, blocked silent catch (ERR_SILENT_CATCH_DETECTED), and assembled verified vault_validator.js (${goodBuild.total_assertions} checks).`);
  } catch (err) {
    record(10, '1-Tap Proof Draft + Final Build Pass', 'FAIL', err.message);
  }

  const passed = results.filter(r => r.status === 'PASS').length;
  const failed = results.filter(r => r.status === 'FAIL').length;
  console.log(JSON.stringify({ ok: failed === 0, passed, failed, scenarios: results }, null, 2));
  process.exit(failed === 0 ? 0 : 1);
}

runScenarioWalkthrough().catch((err) => {
  console.error(err);
  process.exit(1);
});
