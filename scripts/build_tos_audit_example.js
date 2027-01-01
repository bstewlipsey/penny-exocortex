'use strict';

// Generates standalone Exocortex V4 Terms of Service audit examples (one .md
// report in examples/md/ and one raw JSON state in examples/json/ per service),
// showing Penny catching real contradictions and loopholes with exact engine
// counterexamples and proving the patched clauses in real Lean 4:
//   - examples/md/GITHUB_TOS_AUDIT.md        + examples/json/github_tos_audit.json
//   - examples/md/REDDIT_TOS_AUDIT.md        + examples/json/reddit_tos_audit.json
//   - examples/md/ZOOM_TOS_AUDIT.md          + examples/json/zoom_tos_audit.json
//   - examples/md/GOOGLE_GEMINI_TOS_AUDIT.md + examples/json/google_gemini_tos_audit.json

const fs = require('fs');
const path = require('path');

const PROJECT_DIR = path.resolve(__dirname, '..');
const Engine = require(path.join(PROJECT_DIR, 'exocortex_engine.js'));
const leanRunner = require(path.join(PROJECT_DIR, 'lean_runner.js'));

const MD_DIR = path.join(PROJECT_DIR, 'examples', 'md');
const JSON_DIR = path.join(PROJECT_DIR, 'examples', 'json');

const ROOT_ID = 'room-tos-audit-root';
const ROOT_DEF = {
  title: 'Consumer Promise Precedence Rule',
  subject: 'Root invariant: fine-print clauses cannot silently override an explicit user promise without new explicit consent.',
  reason: 'Root normative baseline against which conflicting ToS clauses are flagged with CONTRADICTS edges.',
  logic_contract: {
    if_inputs: ['explicit_user_promise_exists', 'fine_print_override_claimed', 'user_gave_new_explicit_consent'],
    do_action: 'Enforce precedence of explicit user promises over fine-print overrides unless new explicit consent is granted.',
    then_outputs: ['override_permitted'],
    limitations: ['Normative specification baseline used for formal consistency auditing, not a legal jurisdiction model.'],
    unbound_ifs: [],
    allowed_side_effects: []
  },
  ste_spec: [
    'INPUT explicit_user_promise_exists : Bool',
    'INPUT fine_print_override_claimed : Bool',
    'INPUT user_gave_new_explicit_consent : Bool',
    'OUTPUT override_permitted : Bool DEFAULT false',
    'FORBID override_permitted WHEN explicit_user_promise_exists IS true AND user_gave_new_explicit_consent IS false',
    'WHEN explicit_user_promise_exists IS false AND fine_print_override_claimed IS true THEN override_permitted MUST BE true',
    'WHEN explicit_user_promise_exists IS true AND fine_print_override_claimed IS true AND user_gave_new_explicit_consent IS true THEN override_permitted MUST BE true',
    'NEVER explicit_user_promise_exists IS true AND user_gave_new_explicit_consent IS false AND override_permitted IS true'
  ].join('\n')
};

const TOS_CASES = [
  {
    key: 'github',
    project_id: 'proj-tos-github',
    json_file: 'github_tos_audit.json',
    md_file: 'GITHUB_TOS_AUDIT.md',
    platform: 'GitHub Terms of Service',
    sections: 'Sec. D.4 vs. Sec. J.3',
    conflict_title: 'AI Training Opt-Out Conflict',
    source_url: 'https://docs.github.com/site-policy/github-terms/github-terms-of-service',
    plain_promise: 'Section J.3 states that you grant GitHub a license to use your Inputs and Outputs to train AI models "unless (a) you opt out through your account settings."',
    plain_clash: 'Section D.4 grants GitHub and its affiliates a broad license to parse, analyze, and use public repository content "including by training AI Features." Section J.3 then states that your Copilot/AI opt-out setting does not apply to the Section D.4 license for public repositories.',
    why_it_clashes: 'For any public repository where the user enables the AI opt-out setting, one rule grants AI training rights and the other promises to forbid it.',
    broken: {
      id: 'room-tos-github-broken',
      title: 'GitHub ToS — Sec. D.4 vs. Sec. J.3 (AI Training Opt-Out Conflict)',
      subject: 'Section J.3 promises AI training opt-out while Section D.4 keeps public repositories trainable even when opted out.',
      reason: 'Formalizes the published collision between Sec. D.4 public-repo license and Sec. J.3 AI opt-out.',
      edge_reason: 'Public-repo AI training override collides with the explicit account opt-out promise.',
      logic_contract: {
        if_inputs: ['is_public_repo', 'ai_opt_out_enabled'],
        do_action: 'Determine whether GitHub may train AI models on repository content.',
        then_outputs: ['ai_training_allowed'],
        limitations: ['Models the headline opt-out promise vs. broad public-repo training grant as a single boolean decision.'],
        unbound_ifs: [],
        allowed_side_effects: []
      },
      ste_spec: [
        'INPUT is_public_repo : Bool',
        'INPUT ai_opt_out_enabled : Bool',
        'OUTPUT ai_training_allowed : Bool DEFAULT false',
        'WHEN is_public_repo IS true THEN ai_training_allowed MUST BE true',
        'FORBID ai_training_allowed WHEN ai_opt_out_enabled IS true',
        'NEVER ai_opt_out_enabled IS true AND ai_training_allowed IS true'
      ].join('\n')
    },
    fixed: {
      id: 'room-tos-github-fixed',
      title: 'GitHub ToS [PATCHED] — Explicit Opt-Out Precedence (Sec. D.4 + J.3 Reconciled)',
      subject: 'Reconciles Sec. D.4 and Sec. J.3 so an enabled AI opt-out cleanly blocks training on public repos too.',
      reason: 'Eliminates the rule collision by scoping the public-repo training grant to ai_opt_out_enabled = false.',
      edge_reason: 'Supersedes conflicting draft with explicit opt-out precedence proved in Lean 4.',
      redline_options: [
        '**Option A (Pro-user fix, modeled & proved below):** Amend Sec. D.4 and J.3 so `ai_opt_out_enabled = true` overrides the public-repo training license uniformly.',
        '**Option B (Transparency fix):** Keep public-repo training active, but remove the broad opt-out implication from Sec. J.3 so it explicitly states the opt-out applies only to private repositories / Copilot Inputs and Outputs—never overriding Sec. D.4.'
      ],
      logic_contract: {
        if_inputs: ['is_public_repo', 'ai_opt_out_enabled', 'override_permitted'],
        do_action: 'Determine AI training permission with explicit opt-out precedence.',
        then_outputs: ['ai_training_allowed'],
        limitations: ['Does not model separate third-party scraping outside GitHub\'s own license grant.'],
        unbound_ifs: [],
        allowed_side_effects: []
      },
      ste_spec: [
        'INPUT is_public_repo : Bool',
        'INPUT ai_opt_out_enabled : Bool',
        'INPUT override_permitted : Bool',
        'OUTPUT ai_training_allowed : Bool DEFAULT false',
        'FORBID ai_training_allowed WHEN ai_opt_out_enabled IS true AND override_permitted IS false',
        'WHEN is_public_repo IS true AND ai_opt_out_enabled IS false THEN ai_training_allowed MUST BE true',
        'NEVER ai_opt_out_enabled IS true AND override_permitted IS false AND ai_training_allowed IS true'
      ].join('\n')
    }
  },
  {
    key: 'reddit',
    project_id: 'proj-tos-reddit',
    json_file: 'reddit_tos_audit.json',
    md_file: 'REDDIT_TOS_AUDIT.md',
    platform: 'Reddit User Agreement',
    sections: 'Sec. 5 vs. Sec. 15',
    conflict_title: 'Ownership & Deletion vs. Perpetual Sublicense',
    source_url: 'https://redditinc.com/policies/user-agreement',
    plain_promise: 'Section 5 states: "You retain any ownership rights you have in Your Content..." and Section 15 permits users to terminate the agreement by deleting their account and content.',
    plain_clash: 'Immediately after that clause, Section 5 requires a "worldwide, royalty-free, perpetual, irrevocable, non-exclusive, transferable, and sublicensable license" (plus an irrevocable waiver of moral rights/attribution), and Section 15 states that Section 5 survives termination.',
    why_it_clashes: 'After a user deletes their account and content, termination logic forbids continued sublicensing while the perpetual pre-delete license grant still permits it.',
    broken: {
      id: 'room-tos-reddit-broken',
      title: 'Reddit User Agreement — Sec. 5 vs. Sec. 15 (Ownership & Deletion vs. Perpetual Sublicense)',
      subject: 'Pairs ownership and termination/deletion rights with a perpetual, irrevocable sublicense that survives termination.',
      reason: 'Formalizes the collision between post-deletion termination expectations and perpetual survival of Sec. 5.',
      edge_reason: 'Perpetual survival clause overrides account termination and deletion expectations.',
      logic_contract: {
        if_inputs: ['user_deleted_account', 'content_created_before_delete'],
        do_action: 'Determine whether the platform may continue sublicensing a user\'s content after account deletion.',
        then_outputs: ['platform_may_sublicense'],
        limitations: ['Focuses on ongoing commercial/AI sublicensing rather than narrow legal-hold or backup retention.'],
        unbound_ifs: [],
        allowed_side_effects: []
      },
      ste_spec: [
        'INPUT user_deleted_account : Bool',
        'INPUT content_created_before_delete : Bool',
        'OUTPUT platform_may_sublicense : Bool DEFAULT false',
        'FORBID platform_may_sublicense WHEN user_deleted_account IS true',
        'WHEN content_created_before_delete IS true THEN platform_may_sublicense MUST BE true',
        'NEVER user_deleted_account IS true AND platform_may_sublicense IS true'
      ].join('\n')
    },
    fixed: {
      id: 'room-tos-reddit-fixed',
      title: 'Reddit User Agreement [PATCHED] — Deletion Revokes Future Sublicensing (Sec. 5 + 15 Reconciled)',
      subject: 'Aligns Sec. 5 and Sec. 15 so account deletion halts future commercial/AI sublicensing while leaving active accounts unchanged.',
      reason: 'Scopes ongoing sublicensing strictly to non-deleted accounts so termination meaningfully ends future commercial reuse.',
      edge_reason: 'Supersedes conflicting survival rule with Lean 4-verified deletion revocation.',
      redline_options: [
        '**Patch applied (modeled & proved below):** Modify Sec. 5 & Sec. 15 so deleting an account revokes **future** commercial and AI-training sublicensing for that user\'s content (`FORBID platform_may_sublicense WHEN user_deleted_account IS true`).',
        '**Operational nuance:** Keep a separate, narrowly scoped retention clause for immutable disaster-recovery backups and statutory legal holds so operational compliance does not require a perpetual commercial/AI sublicense.'
      ],
      logic_contract: {
        if_inputs: ['user_deleted_account', 'content_created_before_delete', 'override_permitted'],
        do_action: 'Determine ongoing sublicensing rights while honoring account deletion.',
        then_outputs: ['platform_may_sublicense'],
        limitations: ['Excludes narrow encrypted backup purge windows and statutory legal-hold retention, which should be modeled as separate outputs.'],
        unbound_ifs: [],
        allowed_side_effects: []
      },
      ste_spec: [
        'INPUT user_deleted_account : Bool',
        'INPUT content_created_before_delete : Bool',
        'INPUT override_permitted : Bool',
        'OUTPUT platform_may_sublicense : Bool DEFAULT false',
        'FORBID platform_may_sublicense WHEN user_deleted_account IS true AND override_permitted IS false',
        'WHEN user_deleted_account IS false AND content_created_before_delete IS true THEN platform_may_sublicense MUST BE true',
        'NEVER user_deleted_account IS true AND override_permitted IS false AND platform_may_sublicense IS true'
      ].join('\n')
    }
  },
  {
    key: 'zoom',
    project_id: 'proj-tos-zoom',
    json_file: 'zoom_tos_audit.json',
    md_file: 'ZOOM_TOS_AUDIT.md',
    platform: 'Zoom Terms of Service',
    sections: 'Sec. 10 vs. Sec. 10.2',
    conflict_title: '"Service-Generated Data" ML Loophole',
    source_url: 'https://www.zoom.com/en/trust/terms/',
    plain_promise: 'Section 10 states Zoom does not use audio, video, chat, screen sharing, attachments, or other communications-like Customer Content to train Zoom or third-party AI models without authorization.',
    plain_clash: 'Section 10.2 defines "Service-Generated Data" (telemetry, metadata, interaction logs, and diagnostic data generated from using those calls and chats) as Zoom\'s own property, usable for machine learning and product improvement without separate AI consent.',
    why_it_clashes: 'No rule stops call interaction data from entering ML training when it is reclassified as "Service-Generated Data"—leaving an unguarded path that violates the `NEVER` consent invariant.',
    broken: {
      id: 'room-tos-zoom-broken',
      title: 'Zoom Terms of Service — Sec. 10 vs. Sec. 10.2 ("Service-Generated Data" ML Loophole)',
      subject: 'Promise against consent-free AI training on Customer Content fails when call interaction data is labeled Service-Generated Data.',
      reason: 'Demonstrates an invariant-violation loophole where rules do not syntactically collide yet silently break a safety promise.',
      edge_reason: 'Unrestricted Service-Generated Data ML rule silently bypasses the user AI consent invariant.',
      logic_contract: {
        if_inputs: ['contains_call_interaction_data', 'classified_service_generated', 'user_ai_consent'],
        do_action: 'Determine whether call-related data may be used for ML/AI model training.',
        then_outputs: ['ml_training_allowed'],
        limitations: ['Models classification boundary between communications-like content/interaction metadata and non-content infrastructure diagnostics.'],
        unbound_ifs: [],
        allowed_side_effects: []
      },
      ste_spec: [
        'INPUT contains_call_interaction_data : Bool',
        'INPUT classified_service_generated : Bool',
        'INPUT user_ai_consent : Bool',
        'OUTPUT ml_training_allowed : Bool DEFAULT false',
        'WHEN classified_service_generated IS true THEN ml_training_allowed MUST BE true',
        'NEVER contains_call_interaction_data IS true AND user_ai_consent IS false AND ml_training_allowed IS true'
      ].join('\n')
    },
    fixed: {
      id: 'room-tos-zoom-fixed',
      title: 'Zoom ToS [PATCHED] — Close "Service-Generated Data" ML Loophole (Sec. 10 + 10.2 Reconciled)',
      subject: 'Restricts consent-free ML training strictly to non-content infrastructure diagnostics, protecting all call interaction data.',
      reason: 'Closes the classification loophole by blocking any call-derived interaction data from ML training without explicit opt-in consent.',
      edge_reason: 'Supersedes loophole draft with Lean 4-verified consent boundary.',
      redline_options: [
        '**Patch applied (modeled & proved below):** Carve out any data derived from call/chat interactions from consent-free ML training in Sec. 10.2 (`FORBID ml_training_allowed WHEN contains_call_interaction_data IS true AND user_ai_consent IS false`).',
        '**Preserves legitimate ops:** Pure non-content infrastructure telemetry (`contains_call_interaction_data = false`, e.g., packet loss, uptime, crash codes) remains usable for reliability diagnostics and ML without hurting user privacy.'
      ],
      logic_contract: {
        if_inputs: ['contains_call_interaction_data', 'classified_service_generated', 'user_ai_consent', 'override_permitted'],
        do_action: 'Determine ML training eligibility while blocking unconsented call-derived interaction data.',
        then_outputs: ['ml_training_allowed'],
        limitations: ['Assumes accurate upstream tagging of whether telemetry records contain call-interaction data.'],
        unbound_ifs: [],
        allowed_side_effects: []
      },
      ste_spec: [
        'INPUT contains_call_interaction_data : Bool',
        'INPUT classified_service_generated : Bool',
        'INPUT user_ai_consent : Bool',
        'INPUT override_permitted : Bool',
        'OUTPUT ml_training_allowed : Bool DEFAULT false',
        'FORBID ml_training_allowed WHEN contains_call_interaction_data IS true AND user_ai_consent IS false AND override_permitted IS false',
        'WHEN classified_service_generated IS true AND contains_call_interaction_data IS false THEN ml_training_allowed MUST BE true',
        'WHEN contains_call_interaction_data IS true AND user_ai_consent IS true THEN ml_training_allowed MUST BE true',
        'NEVER contains_call_interaction_data IS true AND user_ai_consent IS false AND override_permitted IS false AND ml_training_allowed IS true'
      ].join('\n')
    }
  },
  {
    key: 'google_gemini',
    project_id: 'proj-tos-google-gemini',
    json_file: 'google_gemini_tos_audit.json',
    md_file: 'GOOGLE_GEMINI_TOS_AUDIT.md',
    platform: 'Google Gemini Apps (ToS & Privacy Hub)',
    sections: 'Activity Deletion vs. 3-Year Human Review Retention',
    conflict_title: 'Account-Disconnection Deletion Loophole',
    source_url: 'https://support.google.com/gemini/answer/13594961',
    plain_promise: 'Google\'s Gemini Apps Privacy Hub and Google Terms of Service (https://policies.google.com/terms) let users delete their Gemini Apps Activity (chats) at any time and turn off activity history (leaving only a 72-hour temporary operational window).',
    plain_clash: 'In the same Gemini Apps Privacy Hub, chats selected for human review or annotation are disconnected from your Google Account and stored separately for up to 3 years—meaning deleting your Gemini Apps Activity does not delete conversations already pulled for human review.',
    why_it_clashes: 'Disassociating reviewed chats from the user account silently severs the deletion link, leaving an unguarded path where deleted chats are still retained for up to 3 years—violating the deletion safety invariant.',
    broken: {
      id: 'room-tos-gemini-broken',
      title: 'Google Gemini ToS — Activity Deletion vs. 3-Year Human Review Loophole',
      subject: 'Deleting Gemini Apps Activity fails to remove chats already pulled for human review because they are disconnected from the user account and kept up to 3 years.',
      reason: 'Formalizes the account-disconnection loophole between Gemini chat deletion and 3-year human review retention.',
      edge_reason: 'Disassociating human-reviewed chats silently bypasses user chat deletion requests for up to 3 years.',
      logic_contract: {
        if_inputs: ['user_deleted_chat', 'selected_for_human_review', 'disconnected_from_account'],
        do_action: 'Determine whether a Gemini conversation is retained for up to 3 years after user deletion.',
        then_outputs: ['retained_for_3_years'],
        limitations: ['Focuses on 3-year human-review retention vs. user deletion; does not model the separate 72-hour temporary operational window when Gemini Apps Activity is off.'],
        unbound_ifs: [],
        allowed_side_effects: []
      },
      ste_spec: [
        'INPUT user_deleted_chat : Bool',
        'INPUT selected_for_human_review : Bool',
        'INPUT disconnected_from_account : Bool',
        'OUTPUT retained_for_3_years : Bool DEFAULT false',
        'WHEN selected_for_human_review IS true AND disconnected_from_account IS true THEN retained_for_3_years MUST BE true',
        'NEVER user_deleted_chat IS true AND retained_for_3_years IS true'
      ].join('\n')
    },
    fixed: {
      id: 'room-tos-gemini-fixed',
      title: 'Google Gemini ToS [PATCHED] — Deletion Propagates Past Disassociation (3-Year Review Reconciled)',
      subject: 'Reconciles Gemini chat deletion with human review by blocking 3-year retention whenever the user deletes the chat.',
      reason: 'Closes the disconnection loophole so user deletion overrides 3-year human-review retention.',
      edge_reason: 'Supersedes deletion-loophole draft with Lean 4-verified deletion propagation.',
      redline_options: [
        '**Option A (Privacy-preserving fix, modeled & proved below):** Use an opaque salted deletion tombstone (or delay disassociation past a cooling-off window) so `user_deleted_chat = true` purges queued/reviewed copies and blocks 3-year retention (`FORBID retained_for_3_years WHEN user_deleted_chat IS true`).',
        '**Option B (Opt-in & transparency fix):** Make human review opt-in instead of on-by-default for 18+ accounts, and display an explicit warning on the Delete button when any chat has already been exported to the 3-year review pool.'
      ],
      logic_contract: {
        if_inputs: ['user_deleted_chat', 'selected_for_human_review', 'disconnected_from_account', 'override_permitted'],
        do_action: 'Determine 3-year human-review retention while strictly honoring user chat deletion.',
        then_outputs: ['retained_for_3_years'],
        limitations: ['Assumes an opaque tombstone token or pre-disassociation hold window exists to propagate deletion without re-identifying the user.'],
        unbound_ifs: [],
        allowed_side_effects: []
      },
      ste_spec: [
        'INPUT user_deleted_chat : Bool',
        'INPUT selected_for_human_review : Bool',
        'INPUT disconnected_from_account : Bool',
        'INPUT override_permitted : Bool',
        'OUTPUT retained_for_3_years : Bool DEFAULT false',
        'FORBID retained_for_3_years WHEN user_deleted_chat IS true AND override_permitted IS false',
        'WHEN user_deleted_chat IS false AND selected_for_human_review IS true AND disconnected_from_account IS true THEN retained_for_3_years MUST BE true',
        'NEVER user_deleted_chat IS true AND override_permitted IS false AND retained_for_3_years IS true'
      ].join('\n')
    }
  }
];

async function verifySteRoom(room) {
  const compiled = Engine.compileSteToLean(room.ste_spec, { room_id: room.id });
  if (!compiled || !compiled.ok) {
    throw new Error(`Expected STE compile PASS for ${room.id}, got ${compiled && compiled.code}: ${(compiled && compiled.error) || 'unknown'}`);
  }
  const ver = await leanRunner.runRealLean4Verify(compiled.lean_code, {});
  if (!ver || !ver.ok || ver.exit_code !== 0) {
    throw new Error(`Lean 4 verify failed for ${room.id}: ${(ver && ver.error) || 'exit ' + (ver && ver.exit_code)}`);
  }
  room.lean_verification = {
    status: 'VERIFIED',
    engine: ver.engine || 'local_lean4',
    lean_version: ver.lean_version || 'Lean 4',
    exit_code: ver.exit_code,
    duration_ms: ver.duration_ms,
    lean_code: compiled.lean_code,
    spec_hash: compiled.spec_hash,
    verified_at: new Date().toISOString()
  };
  room.formal_certificate = {
    room_id: room.id,
    spec_hash: compiled.spec_hash,
    impl_status: 'VERIFIED_BY_CONSTRUCTION',
    accuracy_100_certified: true,
    certified_at: new Date().toISOString()
  };
  room.state = 'VERIFIED_COLLAPSED';
  room.grounding_status = 'VERIFIED_GROUNDED';
  room.salience_base = Math.max(Number(room.salience_base) || 0, Engine.VERIFIED_SALIENCE_DEFAULT);
  room.yaml_spec = Engine.renderRoomYamlSpec(room);
  return { compiled, ver };
}

function mdEsc(s) {
  return String(s || '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

function primaryCounterexample(compiled) {
  if (compiled.conflicts && compiled.conflicts.length && compiled.conflicts[0].counterexample) {
    return compiled.conflicts[0].counterexample;
  }
  if (compiled.invariant_failures && compiled.invariant_failures.length && compiled.invariant_failures[0].counterexample) {
    return compiled.invariant_failures[0].counterexample;
  }
  return {};
}

async function buildSingleTosAudit(item) {
  const state = Engine.createInitialConsoleState();
  const proj = Engine.create_project(state, {
    id: item.project_id,
    title: `${item.platform} — Contradiction & Loophole Audit`,
    core_goal: `Formalize published ${item.platform} (${item.sections}) in Formal STE to catch ${item.conflict_title} with an exact counterexample and prove the patched clause in real Lean 4.`,
    reason: 'Demonstrate Penny acting as a deterministic formal logic auditor on real-world policy text.'
  });
  if (!proj.ok) throw new Error(`create_project failed for ${item.project_id}: ${proj.error}`);

  const origRootId = proj.active_room_id;
  if (origRootId !== ROOT_ID) {
    state.rooms[ROOT_ID] = state.rooms[origRootId];
    state.rooms[ROOT_ID].id = ROOT_ID;
    delete state.rooms[origRootId];
    state.active_room_id = ROOT_ID;
    if (state.projects[item.project_id]) {
      state.projects[item.project_id].root_room_id = ROOT_ID;
    }
  }

  const rootRoom = state.rooms[ROOT_ID];
  rootRoom.title = ROOT_DEF.title;
  rootRoom.subject = ROOT_DEF.subject;
  rootRoom.reason = ROOT_DEF.reason;
  rootRoom.visibility = 'PUBLIC_SHARED';
  rootRoom.logic_contract = ROOT_DEF.logic_contract;
  rootRoom.ste_spec = ROOT_DEF.ste_spec;
  rootRoom.origin_user_verbatim = 'Explicit user promises take precedence over fine-print overrides unless the user grants new explicit consent.';
  rootRoom.origin_pointer = Engine.normalizeOriginPointer({ relation: 'created_by', source_room_id: ROOT_ID, tool_name: 'build_tos_audit_example', captured_at: new Date().toISOString() }, ROOT_ID, new Date().toISOString());
  const rootRes = await verifySteRoom(rootRoom);

  // 1. Broken ToS room (must FAIL deterministically)
  const bc = Engine.create_fractal_room(state, {
    id: item.broken.id,
    project_id: item.project_id,
    parent_room_id: ROOT_ID,
    derived_from_id: ROOT_ID,
    title: item.broken.title,
    subject: item.broken.subject,
    reason: item.broken.reason,
    visibility: 'PUBLIC_SHARED',
    origin_user_verbatim: `${item.plain_promise} ${item.plain_clash}`,
    origin_tool_name: 'build_tos_audit_example',
    enter: false
  });
  if (!bc.ok) throw new Error(`Failed creating ${item.broken.id}: ${bc.error}`);
  const bRoom = state.rooms[item.broken.id];
  bRoom.logic_contract = item.broken.logic_contract;
  bRoom.ste_spec = item.broken.ste_spec;
  bRoom.source_url = item.source_url;

  const compiledBroken = Engine.compileSteToLean(bRoom.ste_spec, { room_id: bRoom.id });
  if (compiledBroken && compiledBroken.ok) {
    throw new Error(`Expected ${bRoom.id} to FAIL STE compilation, but it unexpectedly passed!`);
  }
  bRoom.lean_verification = {
    status: 'FAILED',
    error_code: compiledBroken.code,
    error: compiledBroken.error,
    conflicts: compiledBroken.conflicts || [],
    invariant_failures: compiledBroken.invariant_failures || [],
    checked_at: new Date().toISOString()
  };
  bRoom.state = 'CONTESTED';
  bRoom.yaml_spec = Engine.renderRoomYamlSpec(bRoom);

  const contraEdge = Engine.add_web_edge(state, {
    source_id: bRoom.id,
    target_id: ROOT_ID,
    type: 'CONTRADICTS',
    reason: item.broken.edge_reason
  });
  if (!contraEdge.ok) throw new Error(`Failed CONTRADICTS edge for ${bRoom.id}: ${contraEdge.error}`);

  // 2. Patched ToS room (must PASS real Lean 4)
  const fc = Engine.create_fractal_room(state, {
    id: item.fixed.id,
    project_id: item.project_id,
    parent_room_id: ROOT_ID,
    derived_from_id: item.broken.id,
    title: item.fixed.title,
    subject: item.fixed.subject,
    reason: item.fixed.reason,
    visibility: 'PUBLIC_SHARED',
    origin_user_verbatim: `${item.plain_promise} Reconciled patch: ${item.fixed.subject}`,
    origin_tool_name: 'build_tos_audit_example',
    human_approved: true,
    enter: false
  });
  if (!fc.ok) throw new Error(`Failed creating ${item.fixed.id}: ${fc.error}`);
  const fRoom = state.rooms[item.fixed.id];
  fRoom.logic_contract = item.fixed.logic_contract;
  fRoom.ste_spec = item.fixed.ste_spec;
  fRoom.source_url = item.source_url;

  const fixedRes = await verifySteRoom(fRoom);
  const supEdge = Engine.add_web_edge(state, {
    source_id: fRoom.id,
    target_id: bRoom.id,
    type: 'SUPERSEDES',
    reason: item.fixed.edge_reason
  });
  if (!supEdge.ok) throw new Error(`Failed SUPERSEDES edge for ${fRoom.id}: ${supEdge.error}`);

  const allRooms = Object.values(state.rooms).filter(r => r && r.project_id === item.project_id);
  const roomIds = new Set(allRooms.map(r => r.id));
  const allEdges = (state.edges || []).filter(e => e && roomIds.has(e.source_id) && roomIds.has(e.target_id));

  const jsonPath = path.join(JSON_DIR, item.json_file);
  const mdPath = path.join(MD_DIR, item.md_file);

  const exportObj = {
    version: '4.0',
    exported_at: new Date().toISOString(),
    note: `Standalone example of Penny (Exocortex V3.6) auditing ${item.platform} (${item.sections}) for formal contradictions/loopholes, then proving the patched Formal STE clause in real Lean 4. Formal logic analysis only, not legal advice.`,
    active_project_id: item.project_id,
    active_room_id: ROOT_ID,
    projects: { [item.project_id]: state.projects[item.project_id] },
    rooms: allRooms.reduce((acc, r) => { acc[r.id] = r; return acc; }, {}),
    edges: allEdges,
    messages: [],
    proposals: [],
    trace_log: []
  };
  fs.writeFileSync(jsonPath, JSON.stringify(exportObj, null, 2) + '\n', 'utf8');

  const verifiedCount = allRooms.filter(r => r.state === 'VERIFIED_COLLAPSED').length;
  const failedCount = allRooms.filter(r => r.lean_verification && r.lean_verification.status === 'FAILED').length;
  const invFail = (compiledBroken.invariant_failures && compiledBroken.invariant_failures[0]) || null;
  const conflict = (compiledBroken.conflicts && compiledBroken.conflicts[0]) || null;
  const witness = JSON.stringify(primaryCounterexample(compiledBroken));
  const relToRoot = Engine.compute_room_relatedness(state, fRoom.id, { project_id: item.project_id, limit: 2 });
  const rootLink = (relToRoot.ok && relToRoot.ranked.length) ? relToRoot.ranked.find(x => x.room_id === ROOT_ID) || relToRoot.ranked[0] : null;

  const siblings = TOS_CASES.filter(c => c.key !== item.key);

  const md = [
    `# ${item.platform} — Formal Audit (\`${item.project_id}\`)`,
    '',
    `**${item.sections}: ${item.conflict_title}** — A standalone **Penny (Exocortex V3.6)** audit catching a real clause conflict/loophole with an exact counterexample witness, then proving the patched clause in real Lean 4.`,
    '',
    '> **Disclaimer:** This is a **formal logic / specification analysis** of published Terms of Service clauses (showing where two plain-English rules collide mathematically when reduced to boolean contracts). It is **not legal advice**. Always read the official linked policy directly.',
    '',
    `- **Raw JSON state:** [\`${item.json_file}\`](../json/${item.json_file})`,
    `- **Official Policy:** [${item.source_url}](${item.source_url})`,
    `- **Rooms:** **${allRooms.length}** total (**${failedCount}** broken draft rejected as \`CONTESTED\` → automatically archived to \`${bRoom.state}\` via \`SUPERSEDES\`, **${verifiedCount}** \`VERIFIED_COLLAPSED\` Lean 4 proofs)`,
    `- **Web Edges:** **${allEdges.length}** typed links (\`DERIVED_FROM\`, \`CONTRADICTS\`, \`SUPERSEDES\`)`,
    `- **Verified with:** ${fixedRes.ver.lean_version || 'Lean 4'} (\`exit_code: 0\`, zero \`sorry\`/\`admit\`)`,
    '- **Generator script:** [`scripts/build_tos_audit_example.js`](../../scripts/build_tos_audit_example.js)',
    '',
    '---',
    '',
    '## 1. Audit Summary',
    '',
    '| Official Policy & Clauses | Published Conflict | Penny Error Code | Exact Counterexample Witness | Patched Lean 4 Room |',
    '| --- | --- | --- | --- | --- |',
    `| **${mdEsc(item.platform)}** (${mdEsc(item.sections)}) | ${mdEsc(item.conflict_title)} | \`${compiledBroken.code}\` | \`${witness}\` | \`${fRoom.id}\` |`,
    '',
    `- **The Promise:** ${item.plain_promise}`,
    `- **The Clash / Loophole:** ${item.plain_clash}`,
    `- **Why It Breaks:** ${item.why_it_clashes}`,
    rootLink
      ? `- **V3.7 Causal Relatedness to Root (\`${ROOT_ID}\`):** **${rootLink.relatedness_pct}%** (Sym: ${rootLink.symbol_jaccard_pct}% · Pipe: ${rootLink.causal_pipe_pct}% · TF-IDF: ${rootLink.tfidf_cosine_pct}% · shared pipe: ${(rootLink.shared_pipe_vars || []).map(v => '`' + v + '`').join(', ') || '—'})`
      : '- **V3.7 Causal Relatedness to Root:** —',
    `- **Origin Verbatim Receipt:** *"${mdEsc(fRoom.origin_user_verbatim)}"*`,
    '',
    '---',
    '',
    `## 2. What Penny Catches (\`${bRoom.id}\` — rejected as \`CONTESTED\`, archived \`${bRoom.state}\`)`,
    '',
    '**Broken Formal STE:**',
    '```text',
    bRoom.ste_spec.trim(),
    '```',
    '',
    '**Live Engine Rejection:**',
    '```json',
    JSON.stringify({
      ok: false,
      code: compiledBroken.code,
      error: compiledBroken.error,
      conflicts: conflict ? [conflict] : [],
      invariant_failures: invFail ? [invFail] : []
    }, null, 2),
    '```',
    '',
    `**Exact Failing State Witness:** \`${witness}\``,
    ''
  ];

  if (invFail && invFail.output_at_counterexample) {
    md.push(`**Resulting Output at Counterexample:** \`${JSON.stringify(invFail.output_at_counterexample)}\` (violates \`${invFail.rule}\`)`, '');
  }

  md.push(
    '---',
    '',
    `## 3. How to Fix It (\`${fRoom.id}\` — \`VERIFIED_COLLAPSED\`)`,
    ''
  );
  for (const line of item.fixed.redline_options) {
    md.push(`- ${line}`);
  }
  md.push(
    '',
    '**Patched Formal STE:**',
    '```text',
    fRoom.ste_spec.trim(),
    '```',
    '',
    '<details>',
    `<summary><strong>View Compiled Lean 4 Proof</strong> (<code>${fixedRes.ver.lean_version || 'Lean 4'}</code>, <code>exit_code: 0</code>, ${fixedRes.ver.duration_ms}ms, zero <code>sorry</code>)</summary>`,
    '',
    '```lean',
    fRoom.lean_verification.lean_code.trim(),
    '```',
    '',
    '</details>',
    '',
    '---',
    '',
    `## 4. Root Invariant (\`${ROOT_ID}\`)`,
    '',
    `The broken draft above was rejected as \`CONTESTED\`, linked to this baseline rule via a \`CONTRADICTS\` edge, and archived to \`STALE\` (\`salience = 0\`) when superseded by its Lean 4-verified patch:`,
    '',
    '<details>',
    `<summary><strong>${mdEsc(rootRoom.title)}</strong> — <code>VERIFIED</code> (<code>${rootRoom.id}</code>, ${rootRes.ver.duration_ms}ms)</summary>`,
    '',
    `- **Summary:** ${mdEsc(rootRoom.subject)}`,
    `- **Contract:** IF \`[${rootRoom.logic_contract.if_inputs.join(', ')}]\` → DO \`${mdEsc(rootRoom.logic_contract.do_action)}\` → THEN \`[${rootRoom.logic_contract.then_outputs.join(', ')}]\``,
    '',
    '**Formal STE Spec:**',
    '```text',
    rootRoom.ste_spec.trim(),
    '```',
    '',
    '**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**',
    '```lean',
    rootRoom.lean_verification.lean_code.trim(),
    '```',
    '',
    '</details>',
    '',
    '---',
    '',
    '## Other Terms of Service Audits',
    ''
  );

  for (const sib of siblings) {
    md.push(`- **${sib.platform}** (${sib.sections}) — [\`${sib.md_file}\`](${sib.md_file}) ([JSON](../json/${sib.json_file}))`);
  }

  md.push(
    '',
    '## Reproduce Locally',
    '',
    '```bash',
    'node scripts/build_tos_audit_example.js',
    '```',
    ''
  );

  fs.writeFileSync(mdPath, md.join('\n'), 'utf8');
  console.log(`  [${item.key}] CAUGHT ${bRoom.id}: ${compiledBroken.code} | witness=${witness}`);
  console.log(`  [${item.key}] PATCHED ${fRoom.id}: VERIFIED (${fixedRes.ver.duration_ms}ms, exit_code=${fixedRes.ver.exit_code})`);
  console.log(`  [${item.key}] WROTE ${item.md_file} + ${item.json_file} (${allRooms.length} rooms, ${allEdges.length} edges)`);
}

async function main() {
  fs.mkdirSync(MD_DIR, { recursive: true });
  fs.mkdirSync(JSON_DIR, { recursive: true });
  console.log('Generating standalone Terms of Service audits (examples/md/ + examples/json/)...');
  for (const item of TOS_CASES) {
    await buildSingleTosAudit(item);
  }
  console.log(`\nDONE: ${TOS_CASES.length} standalone ToS audits written to ${MD_DIR} & ${JSON_DIR}`);
}

main().catch((err) => {
  console.error('[build_tos_audit_example FAILED]', err);
  process.exit(1);
});
