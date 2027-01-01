# U.S. Constitution — Formal Governance Graph Example (`proj-us-constitution`)

A public, browsable example of **Penny (Exocortex V3.6)** modeling core constitutional decision rules in **Formal STE → Lean 4** while preserving repealed/amended clauses as **`STALE` rooms linked by `SUPERSEDES` edges (`INV_3`)**—no download required.

- **Raw JSON state:** [`us_constitution_model.json`](../json/us_constitution_model.json)
- **Rooms:** **18** total (**12** `VERIFIED_COLLAPSED` with real Lean 4 proofs, **6** `STALE` repealed/amended clauses)
- **Web Edges:** **23** typed links (`DERIVED_FROM`, `SUPERSEDES`)
- **Verified with:** Lean (version 4.37.0, x86_64-w64-windows-gnu, commit 8ace68f13a4e75a6379035dc8cb6366221ca8c1d, Release) (`exit_code: 0`, zero `sorry`/`admit`)
- **Generator script:** [`scripts/build_us_constitution_example.js`](../../scripts/build_us_constitution_example.js)

*(Note: This is an educational software-modeling example of core constitutional rules, not legal advice. Simplified boolean abstractions are listed under each clause's limitations.)*

---

## 1. Amendment Revision History (`SUPERSEDES` → `STALE`)

| Superseded Clause (`STALE`, `salience = 0`) | Superseded By (Active Lean 4 Room) | Reason |
| --- | --- | --- |
| [SUPERSEDED] Art. I, Sec. 2, Cl. 3 — Three-Fifths Apportionment Clause | `room-const-amend14-apportionment` | 13th Amendment abolished slavery and 14th Amendment Sec. 2 mandated whole-person apportionment (1865–1868). |
| [SUPERSEDED] Art. I, Sec. 3, Cl. 1 — Senate Chosen by State Legislatures | `room-const-amend17-senate` | 17th Amendment (1913) replaced legislature selection with direct election by the people of each state. |
| [SUPERSEDED] Art. II, Sec. 1, Cl. 3 — Electoral Runner-Up Becomes VP | `room-const-amend12-electoral` | 12th Amendment (1804) required separate ballots for President and Vice President. |
| [SUPERSEDED] Art. II (1789) — Unlimited Presidential Re-Election | `room-const-art2-pres-eligibility` | 22nd Amendment (1951) capped Presidents at two elected terms. |
| [SUPERSEDED] 18th Amendment (1919) — Federal Prohibition of Alcohol | `room-const-amend21-repeal` | 21st Amendment (1933) expressly repealed the 18th Amendment. |
| [SUPERSEDED] Pre-Amendment Voting Exclusions (Race, Sex, Poll Tax, Age 21) | `room-const-voting-rights` | 15th (1870), 19th (1920), 24th (1964), and 26th (1971) Amendments outlawed these denials. |

---

## 2. All Rooms (+ V3.7 Provenance)

| Room ID | Title | State | Sal% | Origin Pointer | STE | Lean 4 |
| --- | --- | --- | --- | --- | --- | --- |
| `room-u-s-constitution-formal-governance-graph` | U.S. Constitution — Supremacy & Amendment Framework | `VERIFIED_COLLAPSED` | 85% | `room-u-s-constitution-formal-governance-graph · build_us_constitution_example` | Yes | Verified |
| `room-const-amend12-electoral` | 12th Amendment (1804) — Distinct Presidential & VP Electoral Ballots | `VERIFIED_COLLAPSED` | 85% | `room-u-s-constitution-formal-governance-graph @ #7 · build_us_constitution_example` | Yes | Verified |
| `room-const-amend14-apportionment` | 13th & 14th Amendments (1865–1868) — Abolition, Whole-Person Count & Equal Protection | `VERIFIED_COLLAPSED` | 85% | `room-u-s-constitution-formal-governance-graph @ #8 · build_us_constitution_example` | Yes | Verified |
| `room-const-voting-rights` | 15th, 19th, 24th & 26th Amendments — Federal Voting Rights Protection | `VERIFIED_COLLAPSED` | 85% | `room-u-s-constitution-formal-governance-graph @ #11 · build_us_constitution_example` | Yes | Verified |
| `room-const-amend17-senate` | 17th Amendment (1913) — Direct Popular Election of U.S. Senators | `VERIFIED_COLLAPSED` | 85% | `room-u-s-constitution-formal-governance-graph @ #9 · build_us_constitution_example` | Yes | Verified |
| `room-const-amend1-speech` | 1st Amendment — Free Speech, Press & Religion Safeguard | `VERIFIED_COLLAPSED` | 85% | `room-u-s-constitution-formal-governance-graph @ #4 · build_us_constitution_example` | Yes | Verified |
| `room-const-amend21-repeal` | 21st Amendment (1933) — Repeal of Federal Prohibition | `VERIFIED_COLLAPSED` | 85% | `room-u-s-constitution-formal-governance-graph @ #10 · build_us_constitution_example` | Yes | Verified |
| `room-const-amend4-warrant` | 4th Amendment — Search Warrant & Probable Cause Gate | `VERIFIED_COLLAPSED` | 85% | `room-u-s-constitution-formal-governance-graph @ #5 · build_us_constitution_example` | Yes | Verified |
| `room-const-amend5-due-process` | 5th Amendment — Double Jeopardy & Due Process Gate | `VERIFIED_COLLAPSED` | 85% | `room-u-s-constitution-formal-governance-graph @ #6 · build_us_constitution_example` | Yes | Verified |
| `room-const-art1-presentment` | Art. I, Sec. 7 — Presentment & Veto Override (How a Bill Becomes Law) | `VERIFIED_COLLAPSED` | 85% | `room-u-s-constitution-formal-governance-graph @ #1 · build_us_constitution_example` | Yes | Verified |
| `room-const-art2-pres-eligibility` | Art. II, Sec. 1 + 22nd Amend. — Presidential Eligibility & Two-Term Limit | `VERIFIED_COLLAPSED` | 85% | `room-u-s-constitution-formal-governance-graph @ #2 · build_us_constitution_example` | Yes | Verified |
| `room-const-art5-amendment` | Art. V — Amendment Ratification & Equal Senate Suffrage Entrenchment | `VERIFIED_COLLAPSED` | 85% | `room-u-s-constitution-formal-governance-graph @ #3 · build_us_constitution_example` | Yes | Verified |
| `room-const-legacy-18th-prohibition` | [SUPERSEDED] 18th Amendment (1919) — Federal Prohibition of Alcohol | `STALE` | 0% | `room-u-s-constitution-formal-governance-graph @ #11 · create_fractal_room` | — | — |
| `room-const-legacy-three-fifths` | [SUPERSEDED] Art. I, Sec. 2, Cl. 3 — Three-Fifths Apportionment Clause | `STALE` | 0% | `room-u-s-constitution-formal-governance-graph @ #11 · create_fractal_room` | — | — |
| `room-const-legacy-senate-legislatures` | [SUPERSEDED] Art. I, Sec. 3, Cl. 1 — Senate Chosen by State Legislatures | `STALE` | 0% | `room-u-s-constitution-formal-governance-graph @ #11 · create_fractal_room` | — | — |
| `room-const-legacy-no-term-limit` | [SUPERSEDED] Art. II (1789) — Unlimited Presidential Re-Election | `STALE` | 0% | `room-u-s-constitution-formal-governance-graph @ #11 · create_fractal_room` | — | — |
| `room-const-legacy-runnerup-vp` | [SUPERSEDED] Art. II, Sec. 1, Cl. 3 — Electoral Runner-Up Becomes VP | `STALE` | 0% | `room-u-s-constitution-formal-governance-graph @ #11 · create_fractal_room` | — | — |
| `room-const-legacy-pre-amendment-suffrage` | [SUPERSEDED] Pre-Amendment Voting Exclusions (Race, Sex, Poll Tax, Age 21) | `STALE` | 0% | `room-u-s-constitution-formal-governance-graph @ #11 · create_fractal_room` | — | — |

---

## 2b. V3.7 Causal Relatedness Map (`THEN -> IF` Constitutional Pipes)

| Room A | Top Related Room B | Total % | Sym% | Pipe% | TF-IDF% | Shared Causal Pipe Vars |
| --- | --- | --- | --- | --- | --- | --- |
| `room-const-art2-pres-eligibility` | `room-const-amend12-electoral` | **33%** | 10% | 70% | 22% | `eligible_president` |
| `room-const-amend12-electoral` | `room-const-art2-pres-eligibility` | **33%** | 10% | 70% | 22% | `eligible_president` |
| `room-const-amend14-apportionment` | `room-const-voting-rights` | **33%** | 11% | 70% | 22% | `state_action_constitutional` |
| `room-const-voting-rights` | `room-const-amend14-apportionment` | **33%** | 11% | 70% | 22% | `state_action_constitutional` |
| `room-u-s-constitution-formal-governance-graph` | `room-const-art1-presentment` | **32%** | 10% | 70% | 21% | `becomes_law` |
| `room-const-art1-presentment` | `room-u-s-constitution-formal-governance-graph` | **32%** | 10% | 70% | 21% | `becomes_law` |

---

## 3. Clauses, Formal STE & Compiled Lean 4 Proofs (Expandable)

<details>
<summary><strong>U.S. Constitution — Supremacy & Amendment Framework</strong> — <code>VERIFIED</code> (<code>room-u-s-constitution-formal-governance-graph</code>)</summary>

- **Summary:** Art. VI Supremacy Clause root: federal statutes and state laws conflicting with the Constitution are invalid.
- **Reason:** Root invariant for the constitutional governance graph.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (85%) · **Origin:** `room-u-s-constitution-formal-governance-graph · build_us_constitution_example`
- **Origin Verbatim Receipt:** *"This Constitution, and the Laws of the United States which shall be made in Pursuance thereof... shall be the supreme Law of the Land (Art. VI, Cl. 2)."*
- **Contract:** IF `[conflicts_with_constitution, is_federal_law, becomes_law, authorized_by_constitution]` → DO `Enforce Article VI Supremacy Clause validity check across federal and state laws.` → THEN `[law_valid_under_supremacy]`
- **Limitations:** Structural constitutional supremacy gate; specific rights/clauses live in child Rooms.

**Formal STE Spec:**
```text
INPUT conflicts_with_constitution : Bool
INPUT is_federal_law : Bool
INPUT becomes_law : Bool
INPUT authorized_by_constitution : Bool
OUTPUT law_valid_under_supremacy : Bool DEFAULT false
FORBID law_valid_under_supremacy WHEN conflicts_with_constitution IS true
FORBID law_valid_under_supremacy WHEN is_federal_law IS true AND becomes_law IS false
FORBID law_valid_under_supremacy WHEN is_federal_law IS true AND authorized_by_constitution IS false
WHEN conflicts_with_constitution IS false AND is_federal_law IS true AND becomes_law IS true AND authorized_by_constitution IS true THEN law_valid_under_supremacy MUST BE true
WHEN conflicts_with_constitution IS false AND is_federal_law IS false THEN law_valid_under_supremacy MUST BE true
NEVER conflicts_with_constitution IS true AND law_valid_under_supremacy IS true
NEVER is_federal_law IS true AND becomes_law IS false AND law_valid_under_supremacy IS true
```

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: 713c2df6eddfffcf)
structure RoomUSConstitutionFormalGovInput where
  conflicts_with_constitution : Bool
  is_federal_law : Bool
  becomes_law : Bool
  authorized_by_constitution : Bool
deriving DecidableEq, Repr

structure RoomUSConstitutionFormalGovOutput where
  law_valid_under_supremacy : Bool
deriving DecidableEq, Repr

def room_u_s_constitution_formal_gov_eval (s : RoomUSConstitutionFormalGovInput) : RoomUSConstitutionFormalGovOutput :=
  {
  law_valid_under_supremacy := if (s.conflicts_with_constitution == true) then false else if ((s.is_federal_law == true) && (s.becomes_law == false)) then false else if ((s.is_federal_law == true) && (s.authorized_by_constitution == false)) then false else if ((((s.conflicts_with_constitution == false) && (s.is_federal_law == true)) && (s.becomes_law == true)) && (s.authorized_by_constitution == true)) then true else if ((s.conflicts_with_constitution == false) && (s.is_federal_law == false)) then true else false
  }

theorem room_u_s_constitution_formal_gov_disjoint_law_valid_under_suprem (s : RoomUSConstitutionFormalGovInput) :
    ((s.conflicts_with_constitution == true) && ((((s.conflicts_with_constitution == false) && (s.is_federal_law == true)) && (s.becomes_law == true)) && (s.authorized_by_constitution == true))) = false := by
  grind

theorem room_u_s_constitution_formal_gov_disjoint_law_valid_under_supr_2 (s : RoomUSConstitutionFormalGovInput) :
    ((s.conflicts_with_constitution == true) && ((s.conflicts_with_constitution == false) && (s.is_federal_law == false))) = false := by
  grind

theorem room_u_s_constitution_formal_gov_disjoint_law_valid_under_supr_3 (s : RoomUSConstitutionFormalGovInput) :
    (((s.is_federal_law == true) && (s.becomes_law == false)) && ((((s.conflicts_with_constitution == false) && (s.is_federal_law == true)) && (s.becomes_law == true)) && (s.authorized_by_constitution == true))) = false := by
  grind

theorem room_u_s_constitution_formal_gov_disjoint_law_valid_under_supr_4 (s : RoomUSConstitutionFormalGovInput) :
    (((s.is_federal_law == true) && (s.becomes_law == false)) && ((s.conflicts_with_constitution == false) && (s.is_federal_law == false))) = false := by
  grind

theorem room_u_s_constitution_formal_gov_disjoint_law_valid_under_supr_5 (s : RoomUSConstitutionFormalGovInput) :
    (((s.is_federal_law == true) && (s.authorized_by_constitution == false)) && ((((s.conflicts_with_constitution == false) && (s.is_federal_law == true)) && (s.becomes_law == true)) && (s.authorized_by_constitution == true))) = false := by
  grind

theorem room_u_s_constitution_formal_gov_disjoint_law_valid_under_supr_6 (s : RoomUSConstitutionFormalGovInput) :
    (((s.is_federal_law == true) && (s.authorized_by_constitution == false)) && ((s.conflicts_with_constitution == false) && (s.is_federal_law == false))) = false := by
  grind

theorem room_u_s_constitution_formal_gov_inv_never_1 (s : RoomUSConstitutionFormalGovInput) :
    ((s.conflicts_with_constitution == true) && ((room_u_s_constitution_formal_gov_eval s).law_valid_under_supremacy == true)) = false := by
  grind [room_u_s_constitution_formal_gov_eval]

theorem room_u_s_constitution_formal_gov_inv_never_2 (s : RoomUSConstitutionFormalGovInput) :
    (((s.is_federal_law == true) && (s.becomes_law == false)) && ((room_u_s_constitution_formal_gov_eval s).law_valid_under_supremacy == true)) = false := by
  grind [room_u_s_constitution_formal_gov_eval]
```

</details>

<details>
<summary><strong>12th Amendment (1804) — Distinct Presidential & VP Electoral Ballots</strong> — <code>VERIFIED</code> (<code>room-const-amend12-electoral</code>)</summary>

- **Summary:** Electors cast distinct ballots for President and Vice President; a winning ticket requires a majority and an eligible VP.
- **Reason:** Supersedes the original runner-up Vice President rule after the 1800 election deadlock.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (85%) · **Origin:** `room-u-s-constitution-formal-governance-graph @ #7 · build_us_constitution_example`
- **Origin Verbatim Receipt:** *"12th Amendment (1804) — Distinct Presidential & VP Electoral Ballots: Electors cast distinct ballots for President and Vice President; a winning ticket requires a majority and an eligible VP."*
- **Contract:** IF `[distinct_pres_vp_ballots, majority_electoral_votes, eligible_president, eligible_vp]` → DO `Validate an Electoral College winning ticket under the 12th Amendment.` → THEN `[electoral_ticket_valid]`
- **Limitations:** Contingent House/Senate election path modeled separately if majority_electoral_votes is false.

**Formal STE Spec:**
```text
INPUT distinct_pres_vp_ballots : Bool
INPUT majority_electoral_votes : Bool
INPUT eligible_president : Bool
INPUT eligible_vp : Bool
OUTPUT electoral_ticket_valid : Bool DEFAULT false
FORBID electoral_ticket_valid WHEN distinct_pres_vp_ballots IS false OR majority_electoral_votes IS false OR eligible_president IS false OR eligible_vp IS false
WHEN distinct_pres_vp_ballots IS true AND majority_electoral_votes IS true AND eligible_president IS true AND eligible_vp IS true THEN electoral_ticket_valid MUST BE true
NEVER distinct_pres_vp_ballots IS false AND electoral_ticket_valid IS true
NEVER eligible_president IS false AND electoral_ticket_valid IS true
NEVER eligible_vp IS false AND electoral_ticket_valid IS true
```

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: e6adaca81be6844e)
structure RoomConstAmend12ElectoralInput where
  distinct_pres_vp_ballots : Bool
  majority_electoral_votes : Bool
  eligible_president : Bool
  eligible_vp : Bool
deriving DecidableEq, Repr

structure RoomConstAmend12ElectoralOutput where
  electoral_ticket_valid : Bool
deriving DecidableEq, Repr

def room_const_amend12_electoral_eval (s : RoomConstAmend12ElectoralInput) : RoomConstAmend12ElectoralOutput :=
  {
  electoral_ticket_valid := if ((((s.distinct_pres_vp_ballots == false) || (s.majority_electoral_votes == false)) || (s.eligible_president == false)) || (s.eligible_vp == false)) then false else if ((((s.distinct_pres_vp_ballots == true) && (s.majority_electoral_votes == true)) && (s.eligible_president == true)) && (s.eligible_vp == true)) then true else false
  }

theorem room_const_amend12_electoral_disjoint_electoral_ticket_valid_1_2 (s : RoomConstAmend12ElectoralInput) :
    (((((s.distinct_pres_vp_ballots == false) || (s.majority_electoral_votes == false)) || (s.eligible_president == false)) || (s.eligible_vp == false)) && ((((s.distinct_pres_vp_ballots == true) && (s.majority_electoral_votes == true)) && (s.eligible_president == true)) && (s.eligible_vp == true))) = false := by
  grind

theorem room_const_amend12_electoral_inv_never_1 (s : RoomConstAmend12ElectoralInput) :
    ((s.distinct_pres_vp_ballots == false) && ((room_const_amend12_electoral_eval s).electoral_ticket_valid == true)) = false := by
  grind [room_const_amend12_electoral_eval]

theorem room_const_amend12_electoral_inv_never_2 (s : RoomConstAmend12ElectoralInput) :
    ((s.eligible_president == false) && ((room_const_amend12_electoral_eval s).electoral_ticket_valid == true)) = false := by
  grind [room_const_amend12_electoral_eval]

theorem room_const_amend12_electoral_inv_never_3 (s : RoomConstAmend12ElectoralInput) :
    ((s.eligible_vp == false) && ((room_const_amend12_electoral_eval s).electoral_ticket_valid == true)) = false := by
  grind [room_const_amend12_electoral_eval]
```

</details>

<details>
<summary><strong>13th & 14th Amendments (1865–1868) — Abolition, Whole-Person Count & Equal Protection</strong> — <code>VERIFIED</code> (<code>room-const-amend14-apportionment</code>)</summary>

- **Summary:** State action and apportionment must satisfy abolition, whole-person counting, and equal protection.
- **Reason:** Abolishes slavery/involuntary servitude (except criminal punishment), supersedes the Three-Fifths Clause, and mandates equal protection.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (85%) · **Origin:** `room-u-s-constitution-formal-governance-graph @ #8 · build_us_constitution_example`
- **Origin Verbatim Receipt:** *"13th & 14th Amendments (1865–1868) — Abolition, Whole-Person Count & Equal Protection: State action and apportionment must satisfy abolition, whole-person counting, and equal protection."*
- **Contract:** IF `[involuntary_servitude_non_punishment, whole_person_count, state_equal_protection]` → DO `Check state apportionment and legal action against core 13th and 14th Amendment mandates.` → THEN `[state_action_constitutional]`
- **Limitations:** Does not encode judicial scrutiny tiers (strict/intermediate/rational basis).

**Formal STE Spec:**
```text
INPUT involuntary_servitude_non_punishment : Bool
INPUT whole_person_count : Bool
INPUT state_equal_protection : Bool
OUTPUT state_action_constitutional : Bool DEFAULT false
FORBID state_action_constitutional WHEN involuntary_servitude_non_punishment IS true OR whole_person_count IS false OR state_equal_protection IS false
WHEN involuntary_servitude_non_punishment IS false AND whole_person_count IS true AND state_equal_protection IS true THEN state_action_constitutional MUST BE true
NEVER involuntary_servitude_non_punishment IS true AND state_action_constitutional IS true
NEVER whole_person_count IS false AND state_action_constitutional IS true
```

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: 187cdbae7d1299f6)
structure RoomConstAmend14ApportionmentInput where
  involuntary_servitude_non_punishment : Bool
  whole_person_count : Bool
  state_equal_protection : Bool
deriving DecidableEq, Repr

structure RoomConstAmend14ApportionmentOutput where
  state_action_constitutional : Bool
deriving DecidableEq, Repr

def room_const_amend14_apportionment_eval (s : RoomConstAmend14ApportionmentInput) : RoomConstAmend14ApportionmentOutput :=
  {
  state_action_constitutional := if (((s.involuntary_servitude_non_punishment == true) || (s.whole_person_count == false)) || (s.state_equal_protection == false)) then false else if (((s.involuntary_servitude_non_punishment == false) && (s.whole_person_count == true)) && (s.state_equal_protection == true)) then true else false
  }

theorem room_const_amend14_apportionment_disjoint_state_action_constitut (s : RoomConstAmend14ApportionmentInput) :
    ((((s.involuntary_servitude_non_punishment == true) || (s.whole_person_count == false)) || (s.state_equal_protection == false)) && (((s.involuntary_servitude_non_punishment == false) && (s.whole_person_count == true)) && (s.state_equal_protection == true))) = false := by
  grind

theorem room_const_amend14_apportionment_inv_never_1 (s : RoomConstAmend14ApportionmentInput) :
    ((s.involuntary_servitude_non_punishment == true) && ((room_const_amend14_apportionment_eval s).state_action_constitutional == true)) = false := by
  grind [room_const_amend14_apportionment_eval]

theorem room_const_amend14_apportionment_inv_never_2 (s : RoomConstAmend14ApportionmentInput) :
    ((s.whole_person_count == false) && ((room_const_amend14_apportionment_eval s).state_action_constitutional == true)) = false := by
  grind [room_const_amend14_apportionment_eval]
```

</details>

<details>
<summary><strong>15th, 19th, 24th & 26th Amendments — Federal Voting Rights Protection</strong> — <code>VERIFIED</code> (<code>room-const-voting-rights</code>)</summary>

- **Summary:** States may not deny the vote based on race, sex, poll tax, or age for U.S. citizens 18 or older.
- **Reason:** Supersedes historical exclusions based on race, sex, poll taxes, or ages 18–20 in federal elections.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (85%) · **Origin:** `room-u-s-constitution-formal-governance-graph @ #11 · build_us_constitution_example`
- **Origin Verbatim Receipt:** *"15th, 19th, 24th & 26th Amendments — Federal Voting Rights Protection: States may not deny the vote based on race, sex, poll tax, or age for U.S. citizens 18 or older."*
- **Contract:** IF `[state_action_constitutional, us_citizen, age_at_least_18, denied_by_race_or_sex, denied_by_poll_tax]` → DO `Determine whether a voting denial violates the 15th, 19th, 24th, or 26th Amendments.` → THEN `[voting_denial_valid]`
- **Limitations:** Models core categorical bans; excludes state-specific felony disenfranchisement doctrines under Sec. 2 of the 14th Amendment.

**Formal STE Spec:**
```text
INPUT state_action_constitutional : Bool
INPUT us_citizen : Bool
INPUT age_at_least_18 : Bool
INPUT denied_by_race_or_sex : Bool
INPUT denied_by_poll_tax : Bool
OUTPUT voting_denial_valid : Bool DEFAULT false
FORBID voting_denial_valid WHEN state_action_constitutional IS false OR denied_by_race_or_sex IS true OR denied_by_poll_tax IS true
FORBID voting_denial_valid WHEN us_citizen IS true AND age_at_least_18 IS true
WHEN state_action_constitutional IS true AND us_citizen IS false AND denied_by_race_or_sex IS false AND denied_by_poll_tax IS false THEN voting_denial_valid MUST BE true
WHEN state_action_constitutional IS true AND us_citizen IS true AND age_at_least_18 IS false AND denied_by_race_or_sex IS false AND denied_by_poll_tax IS false THEN voting_denial_valid MUST BE true
NEVER state_action_constitutional IS false AND voting_denial_valid IS true
NEVER denied_by_race_or_sex IS true AND voting_denial_valid IS true
NEVER denied_by_poll_tax IS true AND voting_denial_valid IS true
```

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: a102d26077d8a6f3)
structure RoomConstVotingRightsInput where
  state_action_constitutional : Bool
  us_citizen : Bool
  age_at_least_18 : Bool
  denied_by_race_or_sex : Bool
  denied_by_poll_tax : Bool
deriving DecidableEq, Repr

structure RoomConstVotingRightsOutput where
  voting_denial_valid : Bool
deriving DecidableEq, Repr

def room_const_voting_rights_eval (s : RoomConstVotingRightsInput) : RoomConstVotingRightsOutput :=
  {
  voting_denial_valid := if (((s.state_action_constitutional == false) || (s.denied_by_race_or_sex == true)) || (s.denied_by_poll_tax == true)) then false else if ((s.us_citizen == true) && (s.age_at_least_18 == true)) then false else if ((((s.state_action_constitutional == true) && (s.us_citizen == false)) && (s.denied_by_race_or_sex == false)) && (s.denied_by_poll_tax == false)) then true else if (((((s.state_action_constitutional == true) && (s.us_citizen == true)) && (s.age_at_least_18 == false)) && (s.denied_by_race_or_sex == false)) && (s.denied_by_poll_tax == false)) then true else false
  }

theorem room_const_voting_rights_disjoint_voting_denial_valid_1_3 (s : RoomConstVotingRightsInput) :
    ((((s.state_action_constitutional == false) || (s.denied_by_race_or_sex == true)) || (s.denied_by_poll_tax == true)) && ((((s.state_action_constitutional == true) && (s.us_citizen == false)) && (s.denied_by_race_or_sex == false)) && (s.denied_by_poll_tax == false))) = false := by
  grind

theorem room_const_voting_rights_disjoint_voting_denial_valid_1_4 (s : RoomConstVotingRightsInput) :
    ((((s.state_action_constitutional == false) || (s.denied_by_race_or_sex == true)) || (s.denied_by_poll_tax == true)) && (((((s.state_action_constitutional == true) && (s.us_citizen == true)) && (s.age_at_least_18 == false)) && (s.denied_by_race_or_sex == false)) && (s.denied_by_poll_tax == false))) = false := by
  grind

theorem room_const_voting_rights_disjoint_voting_denial_valid_2_3 (s : RoomConstVotingRightsInput) :
    (((s.us_citizen == true) && (s.age_at_least_18 == true)) && ((((s.state_action_constitutional == true) && (s.us_citizen == false)) && (s.denied_by_race_or_sex == false)) && (s.denied_by_poll_tax == false))) = false := by
  grind

theorem room_const_voting_rights_disjoint_voting_denial_valid_2_4 (s : RoomConstVotingRightsInput) :
    (((s.us_citizen == true) && (s.age_at_least_18 == true)) && (((((s.state_action_constitutional == true) && (s.us_citizen == true)) && (s.age_at_least_18 == false)) && (s.denied_by_race_or_sex == false)) && (s.denied_by_poll_tax == false))) = false := by
  grind

theorem room_const_voting_rights_inv_never_1 (s : RoomConstVotingRightsInput) :
    ((s.state_action_constitutional == false) && ((room_const_voting_rights_eval s).voting_denial_valid == true)) = false := by
  grind [room_const_voting_rights_eval]

theorem room_const_voting_rights_inv_never_2 (s : RoomConstVotingRightsInput) :
    ((s.denied_by_race_or_sex == true) && ((room_const_voting_rights_eval s).voting_denial_valid == true)) = false := by
  grind [room_const_voting_rights_eval]

theorem room_const_voting_rights_inv_never_3 (s : RoomConstVotingRightsInput) :
    ((s.denied_by_poll_tax == true) && ((room_const_voting_rights_eval s).voting_denial_valid == true)) = false := by
  grind [room_const_voting_rights_eval]
```

</details>

<details>
<summary><strong>17th Amendment (1913) — Direct Popular Election of U.S. Senators</strong> — <code>VERIFIED</code> (<code>room-const-amend17-senate</code>)</summary>

- **Summary:** A U.S. Senator must be 30+, a 9-year citizen, inhabitant of the state, and elected by the people of that state.
- **Reason:** Supersedes original selection of Senators by state legislatures with direct popular vote.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (85%) · **Origin:** `room-u-s-constitution-formal-governance-graph @ #9 · build_us_constitution_example`
- **Origin Verbatim Receipt:** *"17th Amendment (1913) — Direct Popular Election of U.S. Senators: A U.S. Senator must be 30+, a 9-year citizen, inhabitant of the state, and elected by the people of that state."*
- **Contract:** IF `[age_at_least_30, citizen_9_years, inhabitant_of_state, elected_by_state_people]` → DO `Validate U.S. Senator eligibility and selection method under Art. I, Sec. 3 as amended by the 17th Amendment.` → THEN `[valid_senator]`
- **Limitations:** Temporary gubernatorial vacancy appointments prior to special election are not modeled here.

**Formal STE Spec:**
```text
INPUT age_at_least_30 : Bool
INPUT citizen_9_years : Bool
INPUT inhabitant_of_state : Bool
INPUT elected_by_state_people : Bool
OUTPUT valid_senator : Bool DEFAULT false
FORBID valid_senator WHEN age_at_least_30 IS false OR citizen_9_years IS false OR inhabitant_of_state IS false OR elected_by_state_people IS false
WHEN age_at_least_30 IS true AND citizen_9_years IS true AND inhabitant_of_state IS true AND elected_by_state_people IS true THEN valid_senator MUST BE true
NEVER elected_by_state_people IS false AND valid_senator IS true
```

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: 53acfb23bacfd690)
structure RoomConstAmend17SenateInput where
  age_at_least_30 : Bool
  citizen_9_years : Bool
  inhabitant_of_state : Bool
  elected_by_state_people : Bool
deriving DecidableEq, Repr

structure RoomConstAmend17SenateOutput where
  valid_senator : Bool
deriving DecidableEq, Repr

def room_const_amend17_senate_eval (s : RoomConstAmend17SenateInput) : RoomConstAmend17SenateOutput :=
  {
  valid_senator := if ((((s.age_at_least_30 == false) || (s.citizen_9_years == false)) || (s.inhabitant_of_state == false)) || (s.elected_by_state_people == false)) then false else if ((((s.age_at_least_30 == true) && (s.citizen_9_years == true)) && (s.inhabitant_of_state == true)) && (s.elected_by_state_people == true)) then true else false
  }

theorem room_const_amend17_senate_disjoint_valid_senator_1_2 (s : RoomConstAmend17SenateInput) :
    (((((s.age_at_least_30 == false) || (s.citizen_9_years == false)) || (s.inhabitant_of_state == false)) || (s.elected_by_state_people == false)) && ((((s.age_at_least_30 == true) && (s.citizen_9_years == true)) && (s.inhabitant_of_state == true)) && (s.elected_by_state_people == true))) = false := by
  grind

theorem room_const_amend17_senate_inv_never_1 (s : RoomConstAmend17SenateInput) :
    ((s.elected_by_state_people == false) && ((room_const_amend17_senate_eval s).valid_senator == true)) = false := by
  grind [room_const_amend17_senate_eval]
```

</details>

<details>
<summary><strong>1st Amendment — Free Speech, Press & Religion Safeguard</strong> — <code>VERIFIED</code> (<code>room-const-amend1-speech</code>)</summary>

- **Summary:** Government speech restrictions fail whenever they impose viewpoint prior restraint or compel state religion.
- **Reason:** Encodes core prohibitions against viewpoint prior restraint and state-compelled religion while allowing content-neutral time/place/manner rules.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (85%) · **Origin:** `room-u-s-constitution-formal-governance-graph @ #4 · build_us_constitution_example`
- **Origin Verbatim Receipt:** *"1st Amendment — Free Speech, Press & Religion Safeguard: Government speech restrictions fail whenever they impose viewpoint prior restraint or compel state religion."*
- **Contract:** IF `[prior_restraint_viewpoint, compels_state_religion, content_neutral_time_place_manner]` → DO `Evaluate whether a government speech or expression restriction passes core First Amendment bars.` → THEN `[speech_restriction_valid]`
- **Limitations:** Simplified doctrinal gate; excludes narrow categorical exceptions such as true threats or imminent lawless action.

**Formal STE Spec:**
```text
INPUT prior_restraint_viewpoint : Bool
INPUT compels_state_religion : Bool
INPUT content_neutral_time_place_manner : Bool
OUTPUT speech_restriction_valid : Bool DEFAULT false
FORBID speech_restriction_valid WHEN prior_restraint_viewpoint IS true OR compels_state_religion IS true
WHEN prior_restraint_viewpoint IS false AND compels_state_religion IS false AND content_neutral_time_place_manner IS true THEN speech_restriction_valid MUST BE true
NEVER prior_restraint_viewpoint IS true AND speech_restriction_valid IS true
NEVER compels_state_religion IS true AND speech_restriction_valid IS true
```

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: 703a9acaa52da353)
structure RoomConstAmend1SpeechInput where
  prior_restraint_viewpoint : Bool
  compels_state_religion : Bool
  content_neutral_time_place_manner : Bool
deriving DecidableEq, Repr

structure RoomConstAmend1SpeechOutput where
  speech_restriction_valid : Bool
deriving DecidableEq, Repr

def room_const_amend1_speech_eval (s : RoomConstAmend1SpeechInput) : RoomConstAmend1SpeechOutput :=
  {
  speech_restriction_valid := if ((s.prior_restraint_viewpoint == true) || (s.compels_state_religion == true)) then false else if (((s.prior_restraint_viewpoint == false) && (s.compels_state_religion == false)) && (s.content_neutral_time_place_manner == true)) then true else false
  }

theorem room_const_amend1_speech_disjoint_speech_restriction_valid_1_2 (s : RoomConstAmend1SpeechInput) :
    (((s.prior_restraint_viewpoint == true) || (s.compels_state_religion == true)) && (((s.prior_restraint_viewpoint == false) && (s.compels_state_religion == false)) && (s.content_neutral_time_place_manner == true))) = false := by
  grind

theorem room_const_amend1_speech_inv_never_1 (s : RoomConstAmend1SpeechInput) :
    ((s.prior_restraint_viewpoint == true) && ((room_const_amend1_speech_eval s).speech_restriction_valid == true)) = false := by
  grind [room_const_amend1_speech_eval]

theorem room_const_amend1_speech_inv_never_2 (s : RoomConstAmend1SpeechInput) :
    ((s.compels_state_religion == true) && ((room_const_amend1_speech_eval s).speech_restriction_valid == true)) = false := by
  grind [room_const_amend1_speech_eval]
```

</details>

<details>
<summary><strong>21st Amendment (1933) — Repeal of Federal Prohibition</strong> — <code>VERIFIED</code> (<code>room-const-amend21-repeal</code>)</summary>

- **Summary:** Federal alcohol prohibition under the 18th Amendment is repealed; states retain import restriction power.
- **Reason:** Explicitly repeals the 18th Amendment while reserving state authority over intoxicating liquor imports.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (85%) · **Origin:** `room-u-s-constitution-formal-governance-graph @ #10 · build_us_constitution_example`
- **Origin Verbatim Receipt:** *"21st Amendment (1933) — Repeal of Federal Prohibition: Federal alcohol prohibition under the 18th Amendment is repealed; states retain import restriction power."*
- **Contract:** IF `[federal_prohibition_claimed, violates_state_import_law]` → DO `Block reliance on repealed 18th Amendment authority while permitting valid state import restrictions.` → THEN `[federal_ban_valid, state_import_block_allowed]`
- **Limitations:** Does not model dormant Commerce Clause limits on discriminatory state liquor laws.

**Formal STE Spec:**
```text
INPUT federal_prohibition_claimed : Bool
INPUT violates_state_import_law : Bool
OUTPUT federal_ban_valid : Bool DEFAULT false
OUTPUT state_import_block_allowed : Bool DEFAULT false
FORBID federal_ban_valid WHEN federal_prohibition_claimed IS true
WHEN violates_state_import_law IS true THEN state_import_block_allowed MUST BE true
NEVER federal_ban_valid IS true
```

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: 03abcf18da265291)
structure RoomConstAmend21RepealInput where
  federal_prohibition_claimed : Bool
  violates_state_import_law : Bool
deriving DecidableEq, Repr

structure RoomConstAmend21RepealOutput where
  federal_ban_valid : Bool
  state_import_block_allowed : Bool
deriving DecidableEq, Repr

def room_const_amend21_repeal_eval (s : RoomConstAmend21RepealInput) : RoomConstAmend21RepealOutput :=
  {
  federal_ban_valid := if (s.federal_prohibition_claimed == true) then false else false,
  state_import_block_allowed := if (s.violates_state_import_law == true) then true else false
  }

theorem room_const_amend21_repeal_inv_never_1 (s : RoomConstAmend21RepealInput) :
    ((room_const_amend21_repeal_eval s).federal_ban_valid == true) = false := by
  grind [room_const_amend21_repeal_eval]
```

</details>

<details>
<summary><strong>4th Amendment — Search Warrant & Probable Cause Gate</strong> — <code>VERIFIED</code> (<code>room-const-amend4-warrant</code>)</summary>

- **Summary:** A search is lawful only with a particularized warrant based on probable cause and oath, or a recognized exception.
- **Reason:** Prevents unreasonable searches by requiring probable cause + oath + particularity or a recognized exception.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (85%) · **Origin:** `room-u-s-constitution-formal-governance-graph @ #5 · build_us_constitution_example`
- **Origin Verbatim Receipt:** *"4th Amendment — Search Warrant & Probable Cause Gate: A search is lawful only with a particularized warrant based on probable cause and oath, or a recognized exception."*
- **Contract:** IF `[probable_cause, supported_by_oath, particular_place_and_items, recognized_exception]` → DO `Verify Fourth Amendment lawfulness of a government search.` → THEN `[search_lawful]`
- **Limitations:** Abstracts warrant-exception doctrines into the recognized_exception input.

**Formal STE Spec:**
```text
INPUT probable_cause : Bool
INPUT supported_by_oath : Bool
INPUT particular_place_and_items : Bool
INPUT recognized_exception : Bool
OUTPUT search_lawful : Bool DEFAULT false
FORBID search_lawful WHEN probable_cause IS false AND recognized_exception IS false
WHEN probable_cause IS true AND supported_by_oath IS true AND particular_place_and_items IS true THEN search_lawful MUST BE true
WHEN recognized_exception IS true AND probable_cause IS false THEN search_lawful MUST BE true
WHEN recognized_exception IS true AND probable_cause IS true AND supported_by_oath IS false THEN search_lawful MUST BE true
WHEN recognized_exception IS true AND probable_cause IS true AND supported_by_oath IS true AND particular_place_and_items IS false THEN search_lawful MUST BE true
NEVER probable_cause IS false AND recognized_exception IS false AND search_lawful IS true
```

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: 6323b2157929e8ee)
structure RoomConstAmend4WarrantInput where
  probable_cause : Bool
  supported_by_oath : Bool
  particular_place_and_items : Bool
  recognized_exception : Bool
deriving DecidableEq, Repr

structure RoomConstAmend4WarrantOutput where
  search_lawful : Bool
deriving DecidableEq, Repr

def room_const_amend4_warrant_eval (s : RoomConstAmend4WarrantInput) : RoomConstAmend4WarrantOutput :=
  {
  search_lawful := if ((s.probable_cause == false) && (s.recognized_exception == false)) then false else if (((s.probable_cause == true) && (s.supported_by_oath == true)) && (s.particular_place_and_items == true)) then true else if ((s.recognized_exception == true) && (s.probable_cause == false)) then true else if (((s.recognized_exception == true) && (s.probable_cause == true)) && (s.supported_by_oath == false)) then true else if ((((s.recognized_exception == true) && (s.probable_cause == true)) && (s.supported_by_oath == true)) && (s.particular_place_and_items == false)) then true else false
  }

theorem room_const_amend4_warrant_disjoint_search_lawful_1_2 (s : RoomConstAmend4WarrantInput) :
    (((s.probable_cause == false) && (s.recognized_exception == false)) && (((s.probable_cause == true) && (s.supported_by_oath == true)) && (s.particular_place_and_items == true))) = false := by
  grind

theorem room_const_amend4_warrant_disjoint_search_lawful_1_3 (s : RoomConstAmend4WarrantInput) :
    (((s.probable_cause == false) && (s.recognized_exception == false)) && ((s.recognized_exception == true) && (s.probable_cause == false))) = false := by
  grind

theorem room_const_amend4_warrant_disjoint_search_lawful_1_4 (s : RoomConstAmend4WarrantInput) :
    (((s.probable_cause == false) && (s.recognized_exception == false)) && (((s.recognized_exception == true) && (s.probable_cause == true)) && (s.supported_by_oath == false))) = false := by
  grind

theorem room_const_amend4_warrant_disjoint_search_lawful_1_5 (s : RoomConstAmend4WarrantInput) :
    (((s.probable_cause == false) && (s.recognized_exception == false)) && ((((s.recognized_exception == true) && (s.probable_cause == true)) && (s.supported_by_oath == true)) && (s.particular_place_and_items == false))) = false := by
  grind

theorem room_const_amend4_warrant_inv_never_1 (s : RoomConstAmend4WarrantInput) :
    (((s.probable_cause == false) && (s.recognized_exception == false)) && ((room_const_amend4_warrant_eval s).search_lawful == true)) = false := by
  grind [room_const_amend4_warrant_eval]
```

</details>

<details>
<summary><strong>5th Amendment — Double Jeopardy & Due Process Gate</strong> — <code>VERIFIED</code> (<code>room-const-amend5-due-process</code>)</summary>

- **Summary:** Criminal prosecution is barred after prior acquittal for the same offense or without due process and grand jury/military channel.
- **Reason:** Hard-blocks retrial after acquittal for the same offense and blocks prosecution lacking due process.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (85%) · **Origin:** `room-u-s-constitution-formal-governance-graph @ #6 · build_us_constitution_example`
- **Origin Verbatim Receipt:** *"5th Amendment — Double Jeopardy & Due Process Gate: Criminal prosecution is barred after prior acquittal for the same offense or without due process and grand jury/military channel."*
- **Contract:** IF `[prior_acquittal_same_offense, due_process_provided, grand_jury_or_military]` → DO `Check Fifth Amendment bar against double jeopardy and requirement of due process.` → THEN `[prosecution_permitted]`
- **Limitations:** Simplified federal criminal gate; excludes dual-sovereignty nuance.

**Formal STE Spec:**
```text
INPUT prior_acquittal_same_offense : Bool
INPUT due_process_provided : Bool
INPUT grand_jury_or_military : Bool
OUTPUT prosecution_permitted : Bool DEFAULT false
FORBID prosecution_permitted WHEN prior_acquittal_same_offense IS true OR due_process_provided IS false OR grand_jury_or_military IS false
WHEN prior_acquittal_same_offense IS false AND due_process_provided IS true AND grand_jury_or_military IS true THEN prosecution_permitted MUST BE true
NEVER prior_acquittal_same_offense IS true AND prosecution_permitted IS true
NEVER due_process_provided IS false AND prosecution_permitted IS true
```

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: 647a19b01d43ff9b)
structure RoomConstAmend5DueProcessInput where
  prior_acquittal_same_offense : Bool
  due_process_provided : Bool
  grand_jury_or_military : Bool
deriving DecidableEq, Repr

structure RoomConstAmend5DueProcessOutput where
  prosecution_permitted : Bool
deriving DecidableEq, Repr

def room_const_amend5_due_process_eval (s : RoomConstAmend5DueProcessInput) : RoomConstAmend5DueProcessOutput :=
  {
  prosecution_permitted := if (((s.prior_acquittal_same_offense == true) || (s.due_process_provided == false)) || (s.grand_jury_or_military == false)) then false else if (((s.prior_acquittal_same_offense == false) && (s.due_process_provided == true)) && (s.grand_jury_or_military == true)) then true else false
  }

theorem room_const_amend5_due_process_disjoint_prosecution_permitted_1_2 (s : RoomConstAmend5DueProcessInput) :
    ((((s.prior_acquittal_same_offense == true) || (s.due_process_provided == false)) || (s.grand_jury_or_military == false)) && (((s.prior_acquittal_same_offense == false) && (s.due_process_provided == true)) && (s.grand_jury_or_military == true))) = false := by
  grind

theorem room_const_amend5_due_process_inv_never_1 (s : RoomConstAmend5DueProcessInput) :
    ((s.prior_acquittal_same_offense == true) && ((room_const_amend5_due_process_eval s).prosecution_permitted == true)) = false := by
  grind [room_const_amend5_due_process_eval]

theorem room_const_amend5_due_process_inv_never_2 (s : RoomConstAmend5DueProcessInput) :
    ((s.due_process_provided == false) && ((room_const_amend5_due_process_eval s).prosecution_permitted == true)) = false := by
  grind [room_const_amend5_due_process_eval]
```

</details>

<details>
<summary><strong>Art. I, Sec. 7 — Presentment & Veto Override (How a Bill Becomes Law)</strong> — <code>VERIFIED</code> (<code>room-const-art1-presentment</code>)</summary>

- **Summary:** A bill becomes federal law only after passing both the House and Senate, plus signature or two-thirds override.
- **Reason:** Encodes bicameral passage, Presidential signature, two-thirds veto override, and pocket veto.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (85%) · **Origin:** `room-u-s-constitution-formal-governance-graph @ #1 · build_us_constitution_example`
- **Origin Verbatim Receipt:** *"Art. I, Sec. 7 — Presentment & Veto Override (How a Bill Becomes Law): A bill becomes federal law only after passing both the House and Senate, plus signature or two-thirds override."*
- **Contract:** IF `[passed_house, passed_senate, president_signed, veto_overridden_two_thirds, pocket_veto_adjourned]` → DO `Determine whether a federal bill becomes law under Article I, Section 7.` → THEN `[becomes_law]`
- **Limitations:** Does not model the ten-day non-adjournment automatic enactment window separately.

**Formal STE Spec:**
```text
INPUT passed_house : Bool
INPUT passed_senate : Bool
INPUT president_signed : Bool
INPUT veto_overridden_two_thirds : Bool
INPUT pocket_veto_adjourned : Bool
OUTPUT becomes_law : Bool DEFAULT false
FORBID becomes_law WHEN passed_house IS false OR passed_senate IS false
FORBID becomes_law WHEN passed_house IS true AND passed_senate IS true AND president_signed IS false AND veto_overridden_two_thirds IS false AND pocket_veto_adjourned IS true
WHEN passed_house IS true AND passed_senate IS true AND president_signed IS true AND pocket_veto_adjourned IS false THEN becomes_law MUST BE true
WHEN passed_house IS true AND passed_senate IS true AND president_signed IS false AND veto_overridden_two_thirds IS true AND pocket_veto_adjourned IS false THEN becomes_law MUST BE true
NEVER passed_house IS false AND becomes_law IS true
NEVER passed_senate IS false AND becomes_law IS true
```

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: 9cced28fbf5c0181)
structure RoomConstArt1PresentmentInput where
  passed_house : Bool
  passed_senate : Bool
  president_signed : Bool
  veto_overridden_two_thirds : Bool
  pocket_veto_adjourned : Bool
deriving DecidableEq, Repr

structure RoomConstArt1PresentmentOutput where
  becomes_law : Bool
deriving DecidableEq, Repr

def room_const_art1_presentment_eval (s : RoomConstArt1PresentmentInput) : RoomConstArt1PresentmentOutput :=
  {
  becomes_law := if ((s.passed_house == false) || (s.passed_senate == false)) then false else if (((((s.passed_house == true) && (s.passed_senate == true)) && (s.president_signed == false)) && (s.veto_overridden_two_thirds == false)) && (s.pocket_veto_adjourned == true)) then false else if ((((s.passed_house == true) && (s.passed_senate == true)) && (s.president_signed == true)) && (s.pocket_veto_adjourned == false)) then true else if (((((s.passed_house == true) && (s.passed_senate == true)) && (s.president_signed == false)) && (s.veto_overridden_two_thirds == true)) && (s.pocket_veto_adjourned == false)) then true else false
  }

theorem room_const_art1_presentment_disjoint_becomes_law_1_3 (s : RoomConstArt1PresentmentInput) :
    (((s.passed_house == false) || (s.passed_senate == false)) && ((((s.passed_house == true) && (s.passed_senate == true)) && (s.president_signed == true)) && (s.pocket_veto_adjourned == false))) = false := by
  grind

theorem room_const_art1_presentment_disjoint_becomes_law_1_4 (s : RoomConstArt1PresentmentInput) :
    (((s.passed_house == false) || (s.passed_senate == false)) && (((((s.passed_house == true) && (s.passed_senate == true)) && (s.president_signed == false)) && (s.veto_overridden_two_thirds == true)) && (s.pocket_veto_adjourned == false))) = false := by
  grind

theorem room_const_art1_presentment_disjoint_becomes_law_2_3 (s : RoomConstArt1PresentmentInput) :
    ((((((s.passed_house == true) && (s.passed_senate == true)) && (s.president_signed == false)) && (s.veto_overridden_two_thirds == false)) && (s.pocket_veto_adjourned == true)) && ((((s.passed_house == true) && (s.passed_senate == true)) && (s.president_signed == true)) && (s.pocket_veto_adjourned == false))) = false := by
  grind

theorem room_const_art1_presentment_disjoint_becomes_law_2_4 (s : RoomConstArt1PresentmentInput) :
    ((((((s.passed_house == true) && (s.passed_senate == true)) && (s.president_signed == false)) && (s.veto_overridden_two_thirds == false)) && (s.pocket_veto_adjourned == true)) && (((((s.passed_house == true) && (s.passed_senate == true)) && (s.president_signed == false)) && (s.veto_overridden_two_thirds == true)) && (s.pocket_veto_adjourned == false))) = false := by
  grind

theorem room_const_art1_presentment_inv_never_1 (s : RoomConstArt1PresentmentInput) :
    ((s.passed_house == false) && ((room_const_art1_presentment_eval s).becomes_law == true)) = false := by
  grind [room_const_art1_presentment_eval]

theorem room_const_art1_presentment_inv_never_2 (s : RoomConstArt1PresentmentInput) :
    ((s.passed_senate == false) && ((room_const_art1_presentment_eval s).becomes_law == true)) = false := by
  grind [room_const_art1_presentment_eval]
```

</details>

<details>
<summary><strong>Art. II, Sec. 1 + 22nd Amend. — Presidential Eligibility & Two-Term Limit</strong> — <code>VERIFIED</code> (<code>room-const-art2-pres-eligibility</code>)</summary>

- **Summary:** A candidate is eligible for President only if natural-born, age 35+, 14-year resident, fewer than 2 prior elected terms, and not disqualified.
- **Reason:** Combines Article II age/citizenship/residency rules with the 22nd Amendment two-elected-term cap and impeachment disqualification.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (85%) · **Origin:** `room-u-s-constitution-formal-governance-graph @ #2 · build_us_constitution_example`
- **Origin Verbatim Receipt:** *"Art. II, Sec. 1 + 22nd Amend. — Presidential Eligibility & Two-Term Limit: A candidate is eligible for President only if natural-born, age 35+, 14-year resident, fewer than 2 prior elected terms, and not disqualified."*
- **Contract:** IF `[natural_born_citizen, age_at_least_35, resident_14_years, prior_elected_terms_lt_2, impeached_and_disqualified]` → DO `Verify constitutional eligibility to serve as President of the United States.` → THEN `[eligible_president]`
- **Limitations:** Uses pre-evaluated boolean for prior elected terms under the 22nd Amendment (including partial-term > 2 years equivalence).

**Formal STE Spec:**
```text
INPUT natural_born_citizen : Bool
INPUT age_at_least_35 : Bool
INPUT resident_14_years : Bool
INPUT prior_elected_terms_lt_2 : Bool
INPUT impeached_and_disqualified : Bool
OUTPUT eligible_president : Bool DEFAULT false
FORBID eligible_president WHEN natural_born_citizen IS false OR age_at_least_35 IS false OR resident_14_years IS false OR prior_elected_terms_lt_2 IS false OR impeached_and_disqualified IS true
WHEN natural_born_citizen IS true AND age_at_least_35 IS true AND resident_14_years IS true AND prior_elected_terms_lt_2 IS true AND impeached_and_disqualified IS false THEN eligible_president MUST BE true
NEVER prior_elected_terms_lt_2 IS false AND eligible_president IS true
NEVER impeached_and_disqualified IS true AND eligible_president IS true
```

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: e388916ce947f5fe)
structure RoomConstArt2PresEligibilityInput where
  natural_born_citizen : Bool
  age_at_least_35 : Bool
  resident_14_years : Bool
  prior_elected_terms_lt_2 : Bool
  impeached_and_disqualified : Bool
deriving DecidableEq, Repr

structure RoomConstArt2PresEligibilityOutput where
  eligible_president : Bool
deriving DecidableEq, Repr

def room_const_art2_pres_eligibility_eval (s : RoomConstArt2PresEligibilityInput) : RoomConstArt2PresEligibilityOutput :=
  {
  eligible_president := if (((((s.natural_born_citizen == false) || (s.age_at_least_35 == false)) || (s.resident_14_years == false)) || (s.prior_elected_terms_lt_2 == false)) || (s.impeached_and_disqualified == true)) then false else if (((((s.natural_born_citizen == true) && (s.age_at_least_35 == true)) && (s.resident_14_years == true)) && (s.prior_elected_terms_lt_2 == true)) && (s.impeached_and_disqualified == false)) then true else false
  }

theorem room_const_art2_pres_eligibility_disjoint_eligible_president_1_2 (s : RoomConstArt2PresEligibilityInput) :
    ((((((s.natural_born_citizen == false) || (s.age_at_least_35 == false)) || (s.resident_14_years == false)) || (s.prior_elected_terms_lt_2 == false)) || (s.impeached_and_disqualified == true)) && (((((s.natural_born_citizen == true) && (s.age_at_least_35 == true)) && (s.resident_14_years == true)) && (s.prior_elected_terms_lt_2 == true)) && (s.impeached_and_disqualified == false))) = false := by
  grind

theorem room_const_art2_pres_eligibility_inv_never_1 (s : RoomConstArt2PresEligibilityInput) :
    ((s.prior_elected_terms_lt_2 == false) && ((room_const_art2_pres_eligibility_eval s).eligible_president == true)) = false := by
  grind [room_const_art2_pres_eligibility_eval]

theorem room_const_art2_pres_eligibility_inv_never_2 (s : RoomConstArt2PresEligibilityInput) :
    ((s.impeached_and_disqualified == true) && ((room_const_art2_pres_eligibility_eval s).eligible_president == true)) = false := by
  grind [room_const_art2_pres_eligibility_eval]
```

</details>

<details>
<summary><strong>Art. V — Amendment Ratification & Equal Senate Suffrage Entrenchment</strong> — <code>VERIFIED</code> (<code>room-const-art5-amendment</code>)</summary>

- **Summary:** An amendment requires proposal (2/3 Congress or convention), ratification by 3/4 of states, and cannot strip equal Senate suffrage without consent.
- **Reason:** Models the two proposal paths, three-fourths state ratification, and the entrenched equal Senate suffrage limit.
- **Grounding & Salience:** `VERIFIED_GROUNDED` (85%) · **Origin:** `room-u-s-constitution-formal-governance-graph @ #3 · build_us_constitution_example`
- **Origin Verbatim Receipt:** *"Art. V — Amendment Ratification & Equal Senate Suffrage Entrenchment: An amendment requires proposal (2/3 Congress or convention), ratification by 3/4 of states, and cannot strip equal Senate suffrage without consent."*
- **Contract:** IF `[proposed_two_thirds_congress, proposed_two_thirds_convention, ratified_three_fourths_states, deprives_equal_senate_suffrage]` → DO `Verify whether a proposed constitutional amendment is validly ratified under Article V.` → THEN `[amendment_ratified]`
- **Limitations:** Assumes state consent has not been given when deprives_equal_senate_suffrage is true.

**Formal STE Spec:**
```text
INPUT proposed_two_thirds_congress : Bool
INPUT proposed_two_thirds_convention : Bool
INPUT ratified_three_fourths_states : Bool
INPUT deprives_equal_senate_suffrage : Bool
OUTPUT amendment_ratified : Bool DEFAULT false
FORBID amendment_ratified WHEN ratified_three_fourths_states IS false OR deprives_equal_senate_suffrage IS true
FORBID amendment_ratified WHEN proposed_two_thirds_congress IS false AND proposed_two_thirds_convention IS false
WHEN proposed_two_thirds_congress IS true AND ratified_three_fourths_states IS true AND deprives_equal_senate_suffrage IS false THEN amendment_ratified MUST BE true
WHEN proposed_two_thirds_congress IS false AND proposed_two_thirds_convention IS true AND ratified_three_fourths_states IS true AND deprives_equal_senate_suffrage IS false THEN amendment_ratified MUST BE true
NEVER ratified_three_fourths_states IS false AND amendment_ratified IS true
NEVER deprives_equal_senate_suffrage IS true AND amendment_ratified IS true
```

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: 6fddf41cb84dde6f)
structure RoomConstArt5AmendmentInput where
  proposed_two_thirds_congress : Bool
  proposed_two_thirds_convention : Bool
  ratified_three_fourths_states : Bool
  deprives_equal_senate_suffrage : Bool
deriving DecidableEq, Repr

structure RoomConstArt5AmendmentOutput where
  amendment_ratified : Bool
deriving DecidableEq, Repr

def room_const_art5_amendment_eval (s : RoomConstArt5AmendmentInput) : RoomConstArt5AmendmentOutput :=
  {
  amendment_ratified := if ((s.ratified_three_fourths_states == false) || (s.deprives_equal_senate_suffrage == true)) then false else if ((s.proposed_two_thirds_congress == false) && (s.proposed_two_thirds_convention == false)) then false else if (((s.proposed_two_thirds_congress == true) && (s.ratified_three_fourths_states == true)) && (s.deprives_equal_senate_suffrage == false)) then true else if ((((s.proposed_two_thirds_congress == false) && (s.proposed_two_thirds_convention == true)) && (s.ratified_three_fourths_states == true)) && (s.deprives_equal_senate_suffrage == false)) then true else false
  }

theorem room_const_art5_amendment_disjoint_amendment_ratified_1_3 (s : RoomConstArt5AmendmentInput) :
    (((s.ratified_three_fourths_states == false) || (s.deprives_equal_senate_suffrage == true)) && (((s.proposed_two_thirds_congress == true) && (s.ratified_three_fourths_states == true)) && (s.deprives_equal_senate_suffrage == false))) = false := by
  grind

theorem room_const_art5_amendment_disjoint_amendment_ratified_1_4 (s : RoomConstArt5AmendmentInput) :
    (((s.ratified_three_fourths_states == false) || (s.deprives_equal_senate_suffrage == true)) && ((((s.proposed_two_thirds_congress == false) && (s.proposed_two_thirds_convention == true)) && (s.ratified_three_fourths_states == true)) && (s.deprives_equal_senate_suffrage == false))) = false := by
  grind

theorem room_const_art5_amendment_disjoint_amendment_ratified_2_3 (s : RoomConstArt5AmendmentInput) :
    (((s.proposed_two_thirds_congress == false) && (s.proposed_two_thirds_convention == false)) && (((s.proposed_two_thirds_congress == true) && (s.ratified_three_fourths_states == true)) && (s.deprives_equal_senate_suffrage == false))) = false := by
  grind

theorem room_const_art5_amendment_disjoint_amendment_ratified_2_4 (s : RoomConstArt5AmendmentInput) :
    (((s.proposed_two_thirds_congress == false) && (s.proposed_two_thirds_convention == false)) && ((((s.proposed_two_thirds_congress == false) && (s.proposed_two_thirds_convention == true)) && (s.ratified_three_fourths_states == true)) && (s.deprives_equal_senate_suffrage == false))) = false := by
  grind

theorem room_const_art5_amendment_inv_never_1 (s : RoomConstArt5AmendmentInput) :
    ((s.ratified_three_fourths_states == false) && ((room_const_art5_amendment_eval s).amendment_ratified == true)) = false := by
  grind [room_const_art5_amendment_eval]

theorem room_const_art5_amendment_inv_never_2 (s : RoomConstArt5AmendmentInput) :
    ((s.deprives_equal_senate_suffrage == true) && ((room_const_art5_amendment_eval s).amendment_ratified == true)) = false := by
  grind [room_const_art5_amendment_eval]
```

</details>

<details>
<summary><strong>[SUPERSEDED] 18th Amendment (1919) — Federal Prohibition of Alcohol</strong> — <code>STALE</code> (<code>room-const-legacy-18th-prohibition</code>)</summary>

- **Summary:** Banned manufacture, sale, and transportation of intoxicating liquors nationwide.
- **Reason:** Preserved in immutable STALE history as the only amendment directly repealed in full by another amendment.
- **Grounding & Salience:** `PROBATION` (0%) · **Origin:** `room-u-s-constitution-formal-governance-graph @ #11 · create_fractal_room`

</details>

<details>
<summary><strong>[SUPERSEDED] Art. I, Sec. 2, Cl. 3 — Three-Fifths Apportionment Clause</strong> — <code>STALE</code> (<code>room-const-legacy-three-fifths</code>)</summary>

- **Summary:** Original 1789 clause counting enslaved persons as three-fifths for representation; repealed by 13th/14th Amendments.
- **Reason:** Preserved in immutable STALE history to prove INV_3 blocks repealed constitutional rules from entering active context.
- **Grounding & Salience:** `PROBATION` (0%) · **Origin:** `room-u-s-constitution-formal-governance-graph @ #11 · create_fractal_room`

</details>

<details>
<summary><strong>[SUPERSEDED] Art. I, Sec. 3, Cl. 1 — Senate Chosen by State Legislatures</strong> — <code>STALE</code> (<code>room-const-legacy-senate-legislatures</code>)</summary>

- **Summary:** Original 1789 rule directing state legislatures to select U.S. Senators; replaced by direct popular vote in 1913.
- **Reason:** Preserved in immutable STALE history to demonstrate SUPERSEDES revision lineage.
- **Grounding & Salience:** `PROBATION` (0%) · **Origin:** `room-u-s-constitution-formal-governance-graph @ #11 · create_fractal_room`

</details>

<details>
<summary><strong>[SUPERSEDED] Art. II (1789) — Unlimited Presidential Re-Election</strong> — <code>STALE</code> (<code>room-const-legacy-no-term-limit</code>)</summary>

- **Summary:** Original Constitution imposed no hard cap on the number of Presidential terms.
- **Reason:** Preserved in immutable STALE history after ratification of the two-term limit.
- **Grounding & Salience:** `PROBATION` (0%) · **Origin:** `room-u-s-constitution-formal-governance-graph @ #11 · create_fractal_room`

</details>

<details>
<summary><strong>[SUPERSEDED] Art. II, Sec. 1, Cl. 3 — Electoral Runner-Up Becomes VP</strong> — <code>STALE</code> (<code>room-const-legacy-runnerup-vp</code>)</summary>

- **Summary:** Original 1789 rule awarding the Vice Presidency to the Presidential electoral runner-up.
- **Reason:** Preserved in immutable STALE history after the 1800 election tie prompted the 12th Amendment.
- **Grounding & Salience:** `PROBATION` (0%) · **Origin:** `room-u-s-constitution-formal-governance-graph @ #11 · create_fractal_room`

</details>

<details>
<summary><strong>[SUPERSEDED] Pre-Amendment Voting Exclusions (Race, Sex, Poll Tax, Age 21)</strong> — <code>STALE</code> (<code>room-const-legacy-pre-amendment-suffrage</code>)</summary>

- **Summary:** Historical restrictions permitting voting denial based on race, sex, poll taxes, or ages 18–20.
- **Reason:** Preserved in immutable STALE history to track progressive suffrage amendments non-destructively.
- **Grounding & Salience:** `PROBATION` (0%) · **Origin:** `room-u-s-constitution-formal-governance-graph @ #11 · create_fractal_room`

</details>
