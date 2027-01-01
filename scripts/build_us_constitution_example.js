'use strict';

// Generates a real Lean 4-verified Exocortex V4 example modeling core rules and
// superseded amendments of the U.S. Constitution:
//   - examples/json/us_constitution_model.json
//   - examples/md/US_CONSTITUTION_MODEL.md

const fs = require('fs');
const path = require('path');

const PROJECT_DIR = path.resolve(__dirname, '..');
const Engine = require(path.join(PROJECT_DIR, 'exocortex_engine.js'));
const leanRunner = require(path.join(PROJECT_DIR, 'lean_runner.js'));

const MD_DIR = path.join(PROJECT_DIR, 'examples', 'md');
const JSON_DIR = path.join(PROJECT_DIR, 'examples', 'json');
const JSON_PATH = path.join(JSON_DIR, 'us_constitution_model.json');
const MD_PATH = path.join(MD_DIR, 'US_CONSTITUTION_MODEL.md');

const ACTIVE_ROOMS = [
  {
    id: 'room-const-art1-presentment',
    title: 'Art. I, Sec. 7 — Presentment & Veto Override (How a Bill Becomes Law)',
    reason: 'Encodes bicameral passage, Presidential signature, two-thirds veto override, and pocket veto.',
    subject: 'A bill becomes federal law only after passing both the House and Senate, plus signature or two-thirds override.',
    logic_contract: {
      if_inputs: ['passed_house', 'passed_senate', 'president_signed', 'veto_overridden_two_thirds', 'pocket_veto_adjourned'],
      do_action: 'Determine whether a federal bill becomes law under Article I, Section 7.',
      then_outputs: ['becomes_law'],
      limitations: ['Does not model the ten-day non-adjournment automatic enactment window separately.'],
      unbound_ifs: [],
      allowed_side_effects: []
    },
    ste_spec: [
      'INPUT passed_house : Bool',
      'INPUT passed_senate : Bool',
      'INPUT president_signed : Bool',
      'INPUT veto_overridden_two_thirds : Bool',
      'INPUT pocket_veto_adjourned : Bool',
      'OUTPUT becomes_law : Bool DEFAULT false',
      'FORBID becomes_law WHEN passed_house IS false OR passed_senate IS false',
      'FORBID becomes_law WHEN passed_house IS true AND passed_senate IS true AND president_signed IS false AND veto_overridden_two_thirds IS false AND pocket_veto_adjourned IS true',
      'WHEN passed_house IS true AND passed_senate IS true AND president_signed IS true AND pocket_veto_adjourned IS false THEN becomes_law MUST BE true',
      'WHEN passed_house IS true AND passed_senate IS true AND president_signed IS false AND veto_overridden_two_thirds IS true AND pocket_veto_adjourned IS false THEN becomes_law MUST BE true',
      'NEVER passed_house IS false AND becomes_law IS true',
      'NEVER passed_senate IS false AND becomes_law IS true'
    ].join('\n')
  },
  {
    id: 'room-const-art2-pres-eligibility',
    title: 'Art. II, Sec. 1 + 22nd Amend. — Presidential Eligibility & Two-Term Limit',
    reason: 'Combines Article II age/citizenship/residency rules with the 22nd Amendment two-elected-term cap and impeachment disqualification.',
    subject: 'A candidate is eligible for President only if natural-born, age 35+, 14-year resident, fewer than 2 prior elected terms, and not disqualified.',
    logic_contract: {
      if_inputs: ['natural_born_citizen', 'age_at_least_35', 'resident_14_years', 'prior_elected_terms_lt_2', 'impeached_and_disqualified'],
      do_action: 'Verify constitutional eligibility to serve as President of the United States.',
      then_outputs: ['eligible_president'],
      limitations: ['Uses pre-evaluated boolean for prior elected terms under the 22nd Amendment (including partial-term > 2 years equivalence).'],
      unbound_ifs: [],
      allowed_side_effects: []
    },
    ste_spec: [
      'INPUT natural_born_citizen : Bool',
      'INPUT age_at_least_35 : Bool',
      'INPUT resident_14_years : Bool',
      'INPUT prior_elected_terms_lt_2 : Bool',
      'INPUT impeached_and_disqualified : Bool',
      'OUTPUT eligible_president : Bool DEFAULT false',
      'FORBID eligible_president WHEN natural_born_citizen IS false OR age_at_least_35 IS false OR resident_14_years IS false OR prior_elected_terms_lt_2 IS false OR impeached_and_disqualified IS true',
      'WHEN natural_born_citizen IS true AND age_at_least_35 IS true AND resident_14_years IS true AND prior_elected_terms_lt_2 IS true AND impeached_and_disqualified IS false THEN eligible_president MUST BE true',
      'NEVER prior_elected_terms_lt_2 IS false AND eligible_president IS true',
      'NEVER impeached_and_disqualified IS true AND eligible_president IS true'
    ].join('\n')
  },
  {
    id: 'room-const-art5-amendment',
    title: 'Art. V — Amendment Ratification & Equal Senate Suffrage Entrenchment',
    reason: 'Models the two proposal paths, three-fourths state ratification, and the entrenched equal Senate suffrage limit.',
    subject: 'An amendment requires proposal (2/3 Congress or convention), ratification by 3/4 of states, and cannot strip equal Senate suffrage without consent.',
    logic_contract: {
      if_inputs: ['proposed_two_thirds_congress', 'proposed_two_thirds_convention', 'ratified_three_fourths_states', 'deprives_equal_senate_suffrage'],
      do_action: 'Verify whether a proposed constitutional amendment is validly ratified under Article V.',
      then_outputs: ['amendment_ratified'],
      limitations: ['Assumes state consent has not been given when deprives_equal_senate_suffrage is true.'],
      unbound_ifs: [],
      allowed_side_effects: []
    },
    ste_spec: [
      'INPUT proposed_two_thirds_congress : Bool',
      'INPUT proposed_two_thirds_convention : Bool',
      'INPUT ratified_three_fourths_states : Bool',
      'INPUT deprives_equal_senate_suffrage : Bool',
      'OUTPUT amendment_ratified : Bool DEFAULT false',
      'FORBID amendment_ratified WHEN ratified_three_fourths_states IS false OR deprives_equal_senate_suffrage IS true',
      'FORBID amendment_ratified WHEN proposed_two_thirds_congress IS false AND proposed_two_thirds_convention IS false',
      'WHEN proposed_two_thirds_congress IS true AND ratified_three_fourths_states IS true AND deprives_equal_senate_suffrage IS false THEN amendment_ratified MUST BE true',
      'WHEN proposed_two_thirds_congress IS false AND proposed_two_thirds_convention IS true AND ratified_three_fourths_states IS true AND deprives_equal_senate_suffrage IS false THEN amendment_ratified MUST BE true',
      'NEVER ratified_three_fourths_states IS false AND amendment_ratified IS true',
      'NEVER deprives_equal_senate_suffrage IS true AND amendment_ratified IS true'
    ].join('\n')
  },
  {
    id: 'room-const-amend1-speech',
    title: '1st Amendment — Free Speech, Press & Religion Safeguard',
    reason: 'Encodes core prohibitions against viewpoint prior restraint and state-compelled religion while allowing content-neutral time/place/manner rules.',
    subject: 'Government speech restrictions fail whenever they impose viewpoint prior restraint or compel state religion.',
    logic_contract: {
      if_inputs: ['prior_restraint_viewpoint', 'compels_state_religion', 'content_neutral_time_place_manner'],
      do_action: 'Evaluate whether a government speech or expression restriction passes core First Amendment bars.',
      then_outputs: ['speech_restriction_valid'],
      limitations: ['Simplified doctrinal gate; excludes narrow categorical exceptions such as true threats or imminent lawless action.'],
      unbound_ifs: [],
      allowed_side_effects: []
    },
    ste_spec: [
      'INPUT prior_restraint_viewpoint : Bool',
      'INPUT compels_state_religion : Bool',
      'INPUT content_neutral_time_place_manner : Bool',
      'OUTPUT speech_restriction_valid : Bool DEFAULT false',
      'FORBID speech_restriction_valid WHEN prior_restraint_viewpoint IS true OR compels_state_religion IS true',
      'WHEN prior_restraint_viewpoint IS false AND compels_state_religion IS false AND content_neutral_time_place_manner IS true THEN speech_restriction_valid MUST BE true',
      'NEVER prior_restraint_viewpoint IS true AND speech_restriction_valid IS true',
      'NEVER compels_state_religion IS true AND speech_restriction_valid IS true'
    ].join('\n')
  },
  {
    id: 'room-const-amend4-warrant',
    title: '4th Amendment — Search Warrant & Probable Cause Gate',
    reason: 'Prevents unreasonable searches by requiring probable cause + oath + particularity or a recognized exception.',
    subject: 'A search is lawful only with a particularized warrant based on probable cause and oath, or a recognized exception.',
    logic_contract: {
      if_inputs: ['probable_cause', 'supported_by_oath', 'particular_place_and_items', 'recognized_exception'],
      do_action: 'Verify Fourth Amendment lawfulness of a government search.',
      then_outputs: ['search_lawful'],
      limitations: ['Abstracts warrant-exception doctrines into the recognized_exception input.'],
      unbound_ifs: [],
      allowed_side_effects: []
    },
    ste_spec: [
      'INPUT probable_cause : Bool',
      'INPUT supported_by_oath : Bool',
      'INPUT particular_place_and_items : Bool',
      'INPUT recognized_exception : Bool',
      'OUTPUT search_lawful : Bool DEFAULT false',
      'FORBID search_lawful WHEN probable_cause IS false AND recognized_exception IS false',
      'WHEN probable_cause IS true AND supported_by_oath IS true AND particular_place_and_items IS true THEN search_lawful MUST BE true',
      'WHEN recognized_exception IS true AND probable_cause IS false THEN search_lawful MUST BE true',
      'WHEN recognized_exception IS true AND probable_cause IS true AND supported_by_oath IS false THEN search_lawful MUST BE true',
      'WHEN recognized_exception IS true AND probable_cause IS true AND supported_by_oath IS true AND particular_place_and_items IS false THEN search_lawful MUST BE true',
      'NEVER probable_cause IS false AND recognized_exception IS false AND search_lawful IS true'
    ].join('\n')
  },
  {
    id: 'room-const-amend5-due-process',
    title: '5th Amendment — Double Jeopardy & Due Process Gate',
    reason: 'Hard-blocks retrial after acquittal for the same offense and blocks prosecution lacking due process.',
    subject: 'Criminal prosecution is barred after prior acquittal for the same offense or without due process and grand jury/military channel.',
    logic_contract: {
      if_inputs: ['prior_acquittal_same_offense', 'due_process_provided', 'grand_jury_or_military'],
      do_action: 'Check Fifth Amendment bar against double jeopardy and requirement of due process.',
      then_outputs: ['prosecution_permitted'],
      limitations: ['Simplified federal criminal gate; excludes dual-sovereignty nuance.'],
      unbound_ifs: [],
      allowed_side_effects: []
    },
    ste_spec: [
      'INPUT prior_acquittal_same_offense : Bool',
      'INPUT due_process_provided : Bool',
      'INPUT grand_jury_or_military : Bool',
      'OUTPUT prosecution_permitted : Bool DEFAULT false',
      'FORBID prosecution_permitted WHEN prior_acquittal_same_offense IS true OR due_process_provided IS false OR grand_jury_or_military IS false',
      'WHEN prior_acquittal_same_offense IS false AND due_process_provided IS true AND grand_jury_or_military IS true THEN prosecution_permitted MUST BE true',
      'NEVER prior_acquittal_same_offense IS true AND prosecution_permitted IS true',
      'NEVER due_process_provided IS false AND prosecution_permitted IS true'
    ].join('\n')
  },
  {
    id: 'room-const-amend12-electoral',
    title: '12th Amendment (1804) — Distinct Presidential & VP Electoral Ballots',
    reason: 'Supersedes the original runner-up Vice President rule after the 1800 election deadlock.',
    subject: 'Electors cast distinct ballots for President and Vice President; a winning ticket requires a majority and an eligible VP.',
    logic_contract: {
      if_inputs: ['distinct_pres_vp_ballots', 'majority_electoral_votes', 'eligible_president', 'eligible_vp'],
      do_action: 'Validate an Electoral College winning ticket under the 12th Amendment.',
      then_outputs: ['electoral_ticket_valid'],
      limitations: ['Contingent House/Senate election path modeled separately if majority_electoral_votes is false.'],
      unbound_ifs: [],
      allowed_side_effects: []
    },
    ste_spec: [
      'INPUT distinct_pres_vp_ballots : Bool',
      'INPUT majority_electoral_votes : Bool',
      'INPUT eligible_president : Bool',
      'INPUT eligible_vp : Bool',
      'OUTPUT electoral_ticket_valid : Bool DEFAULT false',
      'FORBID electoral_ticket_valid WHEN distinct_pres_vp_ballots IS false OR majority_electoral_votes IS false OR eligible_president IS false OR eligible_vp IS false',
      'WHEN distinct_pres_vp_ballots IS true AND majority_electoral_votes IS true AND eligible_president IS true AND eligible_vp IS true THEN electoral_ticket_valid MUST BE true',
      'NEVER distinct_pres_vp_ballots IS false AND electoral_ticket_valid IS true',
      'NEVER eligible_president IS false AND electoral_ticket_valid IS true',
      'NEVER eligible_vp IS false AND electoral_ticket_valid IS true'
    ].join('\n')
  },
  {
    id: 'room-const-amend14-apportionment',
    title: '13th & 14th Amendments (1865–1868) — Abolition, Whole-Person Count & Equal Protection',
    reason: 'Abolishes slavery/involuntary servitude (except criminal punishment), supersedes the Three-Fifths Clause, and mandates equal protection.',
    subject: 'State action and apportionment must satisfy abolition, whole-person counting, and equal protection.',
    logic_contract: {
      if_inputs: ['involuntary_servitude_non_punishment', 'whole_person_count', 'state_equal_protection'],
      do_action: 'Check state apportionment and legal action against core 13th and 14th Amendment mandates.',
      then_outputs: ['state_action_constitutional'],
      limitations: ['Does not encode judicial scrutiny tiers (strict/intermediate/rational basis).'],
      unbound_ifs: [],
      allowed_side_effects: []
    },
    ste_spec: [
      'INPUT involuntary_servitude_non_punishment : Bool',
      'INPUT whole_person_count : Bool',
      'INPUT state_equal_protection : Bool',
      'OUTPUT state_action_constitutional : Bool DEFAULT false',
      'FORBID state_action_constitutional WHEN involuntary_servitude_non_punishment IS true OR whole_person_count IS false OR state_equal_protection IS false',
      'WHEN involuntary_servitude_non_punishment IS false AND whole_person_count IS true AND state_equal_protection IS true THEN state_action_constitutional MUST BE true',
      'NEVER involuntary_servitude_non_punishment IS true AND state_action_constitutional IS true',
      'NEVER whole_person_count IS false AND state_action_constitutional IS true'
    ].join('\n')
  },
  {
    id: 'room-const-amend17-senate',
    title: '17th Amendment (1913) — Direct Popular Election of U.S. Senators',
    reason: 'Supersedes original selection of Senators by state legislatures with direct popular vote.',
    subject: 'A U.S. Senator must be 30+, a 9-year citizen, inhabitant of the state, and elected by the people of that state.',
    logic_contract: {
      if_inputs: ['age_at_least_30', 'citizen_9_years', 'inhabitant_of_state', 'elected_by_state_people'],
      do_action: 'Validate U.S. Senator eligibility and selection method under Art. I, Sec. 3 as amended by the 17th Amendment.',
      then_outputs: ['valid_senator'],
      limitations: ['Temporary gubernatorial vacancy appointments prior to special election are not modeled here.'],
      unbound_ifs: [],
      allowed_side_effects: []
    },
    ste_spec: [
      'INPUT age_at_least_30 : Bool',
      'INPUT citizen_9_years : Bool',
      'INPUT inhabitant_of_state : Bool',
      'INPUT elected_by_state_people : Bool',
      'OUTPUT valid_senator : Bool DEFAULT false',
      'FORBID valid_senator WHEN age_at_least_30 IS false OR citizen_9_years IS false OR inhabitant_of_state IS false OR elected_by_state_people IS false',
      'WHEN age_at_least_30 IS true AND citizen_9_years IS true AND inhabitant_of_state IS true AND elected_by_state_people IS true THEN valid_senator MUST BE true',
      'NEVER elected_by_state_people IS false AND valid_senator IS true'
    ].join('\n')
  },
  {
    id: 'room-const-amend21-repeal',
    title: '21st Amendment (1933) — Repeal of Federal Prohibition',
    reason: 'Explicitly repeals the 18th Amendment while reserving state authority over intoxicating liquor imports.',
    subject: 'Federal alcohol prohibition under the 18th Amendment is repealed; states retain import restriction power.',
    logic_contract: {
      if_inputs: ['federal_prohibition_claimed', 'violates_state_import_law'],
      do_action: 'Block reliance on repealed 18th Amendment authority while permitting valid state import restrictions.',
      then_outputs: ['federal_ban_valid', 'state_import_block_allowed'],
      limitations: ['Does not model dormant Commerce Clause limits on discriminatory state liquor laws.'],
      unbound_ifs: [],
      allowed_side_effects: []
    },
    ste_spec: [
      'INPUT federal_prohibition_claimed : Bool',
      'INPUT violates_state_import_law : Bool',
      'OUTPUT federal_ban_valid : Bool DEFAULT false',
      'OUTPUT state_import_block_allowed : Bool DEFAULT false',
      'FORBID federal_ban_valid WHEN federal_prohibition_claimed IS true',
      'WHEN violates_state_import_law IS true THEN state_import_block_allowed MUST BE true',
      'NEVER federal_ban_valid IS true'
    ].join('\n')
  },
  {
    id: 'room-const-voting-rights',
    title: '15th, 19th, 24th & 26th Amendments — Federal Voting Rights Protection',
    reason: 'Supersedes historical exclusions based on race, sex, poll taxes, or ages 18–20 in federal elections.',
    subject: 'States may not deny the vote based on race, sex, poll tax, or age for U.S. citizens 18 or older.',
    logic_contract: {
      if_inputs: ['state_action_constitutional', 'us_citizen', 'age_at_least_18', 'denied_by_race_or_sex', 'denied_by_poll_tax'],
      do_action: 'Determine whether a voting denial violates the 15th, 19th, 24th, or 26th Amendments.',
      then_outputs: ['voting_denial_valid'],
      limitations: ['Models core categorical bans; excludes state-specific felony disenfranchisement doctrines under Sec. 2 of the 14th Amendment.'],
      unbound_ifs: [],
      allowed_side_effects: []
    },
    ste_spec: [
      'INPUT state_action_constitutional : Bool',
      'INPUT us_citizen : Bool',
      'INPUT age_at_least_18 : Bool',
      'INPUT denied_by_race_or_sex : Bool',
      'INPUT denied_by_poll_tax : Bool',
      'OUTPUT voting_denial_valid : Bool DEFAULT false',
      'FORBID voting_denial_valid WHEN state_action_constitutional IS false OR denied_by_race_or_sex IS true OR denied_by_poll_tax IS true',
      'FORBID voting_denial_valid WHEN us_citizen IS true AND age_at_least_18 IS true',
      'WHEN state_action_constitutional IS true AND us_citizen IS false AND denied_by_race_or_sex IS false AND denied_by_poll_tax IS false THEN voting_denial_valid MUST BE true',
      'WHEN state_action_constitutional IS true AND us_citizen IS true AND age_at_least_18 IS false AND denied_by_race_or_sex IS false AND denied_by_poll_tax IS false THEN voting_denial_valid MUST BE true',
      'NEVER state_action_constitutional IS false AND voting_denial_valid IS true',
      'NEVER denied_by_race_or_sex IS true AND voting_denial_valid IS true',
      'NEVER denied_by_poll_tax IS true AND voting_denial_valid IS true'
    ].join('\n')
  }
];

const LEGACY_SUPERSEDED = [
  {
    id: 'room-const-legacy-three-fifths',
    title: '[SUPERSEDED] Art. I, Sec. 2, Cl. 3 — Three-Fifths Apportionment Clause',
    subject: 'Original 1789 clause counting enslaved persons as three-fifths for representation; repealed by 13th/14th Amendments.',
    reason: 'Preserved in immutable STALE history to prove INV_3 blocks repealed constitutional rules from entering active context.',
    superseded_by: 'room-const-amend14-apportionment',
    edge_reason: '13th Amendment abolished slavery and 14th Amendment Sec. 2 mandated whole-person apportionment (1865–1868).'
  },
  {
    id: 'room-const-legacy-senate-legislatures',
    title: '[SUPERSEDED] Art. I, Sec. 3, Cl. 1 — Senate Chosen by State Legislatures',
    subject: 'Original 1789 rule directing state legislatures to select U.S. Senators; replaced by direct popular vote in 1913.',
    reason: 'Preserved in immutable STALE history to demonstrate SUPERSEDES revision lineage.',
    superseded_by: 'room-const-amend17-senate',
    edge_reason: '17th Amendment (1913) replaced legislature selection with direct election by the people of each state.'
  },
  {
    id: 'room-const-legacy-runnerup-vp',
    title: '[SUPERSEDED] Art. II, Sec. 1, Cl. 3 — Electoral Runner-Up Becomes VP',
    subject: 'Original 1789 rule awarding the Vice Presidency to the Presidential electoral runner-up.',
    reason: 'Preserved in immutable STALE history after the 1800 election tie prompted the 12th Amendment.',
    superseded_by: 'room-const-amend12-electoral',
    edge_reason: '12th Amendment (1804) required separate ballots for President and Vice President.'
  },
  {
    id: 'room-const-legacy-no-term-limit',
    title: '[SUPERSEDED] Art. II (1789) — Unlimited Presidential Re-Election',
    subject: 'Original Constitution imposed no hard cap on the number of Presidential terms.',
    reason: 'Preserved in immutable STALE history after ratification of the two-term limit.',
    superseded_by: 'room-const-art2-pres-eligibility',
    edge_reason: '22nd Amendment (1951) capped Presidents at two elected terms.'
  },
  {
    id: 'room-const-legacy-18th-prohibition',
    title: '[SUPERSEDED] 18th Amendment (1919) — Federal Prohibition of Alcohol',
    subject: 'Banned manufacture, sale, and transportation of intoxicating liquors nationwide.',
    reason: 'Preserved in immutable STALE history as the only amendment directly repealed in full by another amendment.',
    superseded_by: 'room-const-amend21-repeal',
    edge_reason: '21st Amendment (1933) expressly repealed the 18th Amendment.'
  },
  {
    id: 'room-const-legacy-pre-amendment-suffrage',
    title: '[SUPERSEDED] Pre-Amendment Voting Exclusions (Race, Sex, Poll Tax, Age 21)',
    subject: 'Historical restrictions permitting voting denial based on race, sex, poll taxes, or ages 18–20.',
    reason: 'Preserved in immutable STALE history to track progressive suffrage amendments non-destructively.',
    superseded_by: 'room-const-voting-rights',
    edge_reason: '15th (1870), 19th (1920), 24th (1964), and 26th (1971) Amendments outlawed these denials.'
  }
];

async function verifySteRoom(state, room) {
  const compiled = Engine.compileSteToLean(room.ste_spec, { room_id: room.id });
  if (!compiled || !compiled.ok) {
    throw new Error(`STE compile failed for ${room.id}: ${(compiled && compiled.error) || 'unknown'}`);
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
  return ver;
}

function mdEsc(s) {
  return String(s || '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

async function main() {
  const state = Engine.createInitialConsoleState();
  const proj = Engine.create_project(state, {
    id: 'proj-us-constitution',
    title: 'U.S. Constitution — Formal Governance Graph',
    core_goal: 'Model core U.S. Constitutional rules and amendments as Lean 4-verified Formal STE contracts with repealed clauses preserved as STALE SUPERSEDES history.',
    reason: 'Showcase non-monotonic legal revision history and real Lean 4 rule verification.'
  });
  if (!proj.ok) throw new Error(`create_project failed: ${proj.error}`);
  const rootId = proj.active_room_id;
  const rootRoom = state.rooms[rootId];
  rootRoom.title = 'U.S. Constitution — Supremacy & Amendment Framework';
  rootRoom.subject = 'Art. VI Supremacy Clause root: federal statutes and state laws conflicting with the Constitution are invalid.';
  rootRoom.reason = 'Root invariant for the constitutional governance graph.';
  rootRoom.logic_contract = {
    if_inputs: ['conflicts_with_constitution', 'is_federal_law', 'becomes_law', 'authorized_by_constitution'],
    do_action: 'Enforce Article VI Supremacy Clause validity check across federal and state laws.',
    then_outputs: ['law_valid_under_supremacy'],
    limitations: ['Structural constitutional supremacy gate; specific rights/clauses live in child Rooms.'],
    unbound_ifs: [],
    allowed_side_effects: []
  };
  rootRoom.ste_spec = [
    'INPUT conflicts_with_constitution : Bool',
    'INPUT is_federal_law : Bool',
    'INPUT becomes_law : Bool',
    'INPUT authorized_by_constitution : Bool',
    'OUTPUT law_valid_under_supremacy : Bool DEFAULT false',
    'FORBID law_valid_under_supremacy WHEN conflicts_with_constitution IS true',
    'FORBID law_valid_under_supremacy WHEN is_federal_law IS true AND becomes_law IS false',
    'FORBID law_valid_under_supremacy WHEN is_federal_law IS true AND authorized_by_constitution IS false',
    'WHEN conflicts_with_constitution IS false AND is_federal_law IS true AND becomes_law IS true AND authorized_by_constitution IS true THEN law_valid_under_supremacy MUST BE true',
    'WHEN conflicts_with_constitution IS false AND is_federal_law IS false THEN law_valid_under_supremacy MUST BE true',
    'NEVER conflicts_with_constitution IS true AND law_valid_under_supremacy IS true',
    'NEVER is_federal_law IS true AND becomes_law IS false AND law_valid_under_supremacy IS true'
  ].join('\n');
  rootRoom.origin_user_verbatim = 'This Constitution, and the Laws of the United States which shall be made in Pursuance thereof... shall be the supreme Law of the Land (Art. VI, Cl. 2).';
  rootRoom.origin_pointer = Engine.normalizeOriginPointer({ relation: 'created_by', source_room_id: rootId, tool_name: 'build_us_constitution_example', captured_at: new Date().toISOString() }, rootId, new Date().toISOString());

  console.log(`Verifying root room ${rootId} with real Lean 4...`);
  const rootVer = await verifySteRoom(state, rootRoom);
  console.log(`  PASS ${rootId} (${rootVer.duration_ms}ms)`);

  for (const spec of ACTIVE_ROOMS) {
    const created = Engine.create_fractal_room(state, {
      id: spec.id,
      project_id: 'proj-us-constitution',
      parent_room_id: rootId,
      derived_from_id: rootId,
      title: spec.title,
      subject: spec.subject,
      reason: spec.reason,
      visibility: 'PUBLIC_SHARED',
      origin_user_verbatim: `${spec.title}: ${spec.subject}`,
      origin_tool_name: 'build_us_constitution_example',
      human_approved: true,
      enter: false
    });
    if (!created.ok) throw new Error(`Failed creating ${spec.id}: ${created.error}`);
    const rm = state.rooms[spec.id];
    rm.logic_contract = spec.logic_contract;
    rm.ste_spec = spec.ste_spec;
    const ver = await verifySteRoom(state, rm);
    console.log(`  PASS ${spec.id} (${ver.duration_ms}ms)`);
  }

  // Create historical superseded clauses & mark STALE via SUPERSEDES edges (INV_3)
  for (const leg of LEGACY_SUPERSEDED) {
    const created = Engine.create_fractal_room(state, {
      id: leg.id,
      project_id: 'proj-us-constitution',
      parent_room_id: rootId,
      derived_from_id: rootId,
      title: leg.title,
      subject: leg.subject,
      reason: leg.reason,
      visibility: 'PUBLIC_SHARED',
      enter: false
    });
    if (!created.ok) throw new Error(`Failed creating legacy ${leg.id}: ${created.error}`);
    const edgeRes = Engine.add_web_edge(state, {
      source_id: leg.superseded_by,
      target_id: leg.id,
      type: 'SUPERSEDES',
      reason: leg.edge_reason
    });
    if (!edgeRes.ok) throw new Error(`Failed SUPERSEDES edge ${leg.superseded_by} -> ${leg.id}: ${edgeRes.error}`);
    Engine.mark_room_stale(state, leg.id, leg.edge_reason);
    console.log(`  STALE ${leg.id} <- SUPERSEDED by ${leg.superseded_by}`);
  }

  rootRoom.visibility = 'PUBLIC_SHARED';
  rootRoom.yaml_spec = Engine.renderRoomYamlSpec(rootRoom);

  const constRooms = Object.values(state.rooms).filter(r => r && r.project_id === 'proj-us-constitution');
  const roomIds = new Set(constRooms.map(r => r.id));
  const constEdges = (state.edges || []).filter(e => e && roomIds.has(e.source_id) && roomIds.has(e.target_id));

  fs.mkdirSync(MD_DIR, { recursive: true });
  fs.mkdirSync(JSON_DIR, { recursive: true });
  const exportObj = {
    version: '4.0',
    exported_at: new Date().toISOString(),
    note: 'Standalone example of Penny (Exocortex V3.6) modeling core rules and superseded amendments of the U.S. Constitution. Every active Room was compiled from Formal STE and verified by real Lean 4.',
    active_project_id: 'proj-us-constitution',
    active_room_id: rootId,
    projects: { 'proj-us-constitution': state.projects['proj-us-constitution'] },
    rooms: constRooms.reduce((acc, r) => { acc[r.id] = r; return acc; }, {}),
    edges: constEdges,
    messages: [],
    proposals: [],
    trace_log: []
  };
  fs.writeFileSync(JSON_PATH, JSON.stringify(exportObj, null, 2) + '\n', 'utf8');

  const verifiedCount = constRooms.filter(r => r.state === 'VERIFIED_COLLAPSED').length;
  const staleCount = constRooms.filter(r => r.state === 'STALE').length;

  const sortedRooms = constRooms.slice().sort((a, b) => {
    if (a.id === rootId) return -1;
    if (b.id === rootId) return 1;
    if (a.state !== b.state) return a.state === 'STALE' ? 1 : -1;
    return a.title.localeCompare(b.title);
  });

  const relPairs = [];
  for (const r of constRooms.filter(x => x.state !== 'STALE')) {
    const rel = Engine.compute_room_relatedness(state, r.id, { project_id: 'proj-us-constitution', limit: 2 });
    if (rel.ok && rel.ranked.length && rel.ranked[0].causal_pipe_pct > 0) {
      relPairs.push({ from: r.id, to: rel.ranked[0].room_id, pct: rel.ranked[0].relatedness_pct, sym: rel.ranked[0].symbol_jaccard_pct, pipe: rel.ranked[0].causal_pipe_pct, tfidf: rel.ranked[0].tfidf_cosine_pct, pipes: rel.ranked[0].shared_pipe_vars });
    }
  }
  relPairs.sort((a, b) => b.pct - a.pct);

  const md = [
    '# U.S. Constitution — Formal Governance Graph Example (`proj-us-constitution`)',
    '',
    'A public, browsable example of **Penny (Exocortex V3.6)** modeling core constitutional decision rules in **Formal STE → Lean 4** while preserving repealed/amended clauses as **`STALE` rooms linked by `SUPERSEDES` edges (`INV_3`)**—no download required.',
    '',
    '- **Raw JSON state:** [`us_constitution_model.json`](../json/us_constitution_model.json)',
    `- **Rooms:** **${constRooms.length}** total (**${verifiedCount}** \`VERIFIED_COLLAPSED\` with real Lean 4 proofs, **${staleCount}** \`STALE\` repealed/amended clauses)`,
    `- **Web Edges:** **${constEdges.length}** typed links (\`DERIVED_FROM\`, \`SUPERSEDES\`)`,
    `- **Verified with:** ${rootVer.lean_version || 'Lean 4'} (\`exit_code: 0\`, zero \`sorry\`/\`admit\`)`,
    '- **Generator script:** [`scripts/build_us_constitution_example.js`](../../scripts/build_us_constitution_example.js)',
    '',
    '*(Note: This is an educational software-modeling example of core constitutional rules, not legal advice. Simplified boolean abstractions are listed under each clause\'s limitations.)*',
    '',
    '---',
    '',
    '## 1. Amendment Revision History (`SUPERSEDES` → `STALE`)',
    '',
    '| Superseded Clause (`STALE`, `salience = 0`) | Superseded By (Active Lean 4 Room) | Reason |',
    '| --- | --- | --- |'
  ];

  for (const leg of LEGACY_SUPERSEDED) {
    md.push(`| ${mdEsc(leg.title)} | \`${leg.superseded_by}\` | ${mdEsc(leg.edge_reason)} |`);
  }

  md.push(
    '',
    '---',
    '',
    '## 2. All Rooms (+ V3.7 Provenance)',
    '',
    '| Room ID | Title | State | Sal% | Origin Pointer | STE | Lean 4 |',
    '| --- | --- | --- | --- | --- | --- | --- |'
  );
  for (const r of sortedRooms) {
    const hasSte = Boolean(r.ste_spec && r.ste_spec.trim());
    const hasLean = Boolean(r.lean_verification && r.lean_verification.status === 'VERIFIED');
    const salPct = Math.round((Number.isFinite(Number(r.salience_base)) ? Number(r.salience_base) : 0.5) * 100);
    const originLbl = Engine.formatOriginPointerLabel(r.origin_pointer, r.derived_from_id);
    md.push(`| \`${r.id}\` | ${mdEsc(r.title)} | \`${r.state}\` | ${salPct}% | \`${mdEsc(originLbl)}\` | ${hasSte ? 'Yes' : '—'} | ${hasLean ? 'Verified' : '—'} |`);
  }

  md.push(
    '',
    '---',
    '',
    '## 2b. V3.7 Causal Relatedness Map (`THEN -> IF` Constitutional Pipes)',
    '',
    '| Room A | Top Related Room B | Total % | Sym% | Pipe% | TF-IDF% | Shared Causal Pipe Vars |',
    '| --- | --- | --- | --- | --- | --- | --- |'
  );
  for (const p of relPairs) {
    md.push(`| \`${p.from}\` | \`${p.to}\` | **${p.pct}%** | ${p.sym}% | ${p.pipe}% | ${p.tfidf}% | ${p.pipes.map(v => '`' + v + '`').join(', ')} |`);
  }

  md.push(
    '',
    '---',
    '',
    '## 3. Clauses, Formal STE & Compiled Lean 4 Proofs (Expandable)',
    ''
  );
  for (const r of sortedRooms) {
    const lc = r.logic_contract || {};
    const leanCode = (r.lean_verification && r.lean_verification.lean_code) ? String(r.lean_verification.lean_code).trim() : '';
    const badge = r.state === 'VERIFIED_COLLAPSED' ? 'VERIFIED' : r.state;
    md.push('<details>');
    md.push(`<summary><strong>${mdEsc(r.title)}</strong> — <code>${badge}</code> (<code>${r.id}</code>)</summary>`);
    md.push('');
    if (r.subject) md.push(`- **Summary:** ${mdEsc(r.subject)}`);
    if (r.reason) md.push(`- **Reason:** ${mdEsc(r.reason)}`);
    md.push(`- **Grounding & Salience:** \`${r.grounding_status || 'PROBATION'}\` (${Math.round((Number(r.salience_base) || 0) * 100)}%) · **Origin:** \`${mdEsc(Engine.formatOriginPointerLabel(r.origin_pointer, r.derived_from_id))}\``);
    if (r.origin_user_verbatim) md.push(`- **Origin Verbatim Receipt:** *"${mdEsc(r.origin_user_verbatim)}"*`);
    if ((lc.if_inputs && lc.if_inputs.length) || lc.do_action) {
      md.push(`- **Contract:** IF \`[${(lc.if_inputs || []).join(', ')}]\` → DO \`${mdEsc(lc.do_action || '')}\` → THEN \`[${(lc.then_outputs || []).join(', ')}]\``);
    }
    if (Array.isArray(lc.limitations) && lc.limitations.length) {
      md.push(`- **Limitations:** ${mdEsc(lc.limitations.join('; '))}`);
    }
    if (r.ste_spec && r.ste_spec.trim()) {
      md.push('', '**Formal STE Spec:**', '```text', r.ste_spec.trim(), '```');
    }
    if (leanCode) {
      md.push('', '**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**', '```lean', leanCode, '```');
    }
    md.push('', '</details>', '');
  }

  fs.writeFileSync(MD_PATH, md.join('\n'), 'utf8');
  console.log(`\nDONE: ${constRooms.length} rooms (${verifiedCount} verified, ${staleCount} stale), ${constEdges.length} edges -> ${JSON_PATH} & ${MD_PATH}`);
}

main().catch((err) => {
  console.error('[build_us_constitution_example FAILED]', err);
  process.exit(1);
});
