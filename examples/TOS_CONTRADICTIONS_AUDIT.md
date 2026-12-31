# Terms of Service — Live Contradiction & Loophole Audit (`proj-tos-contradiction-audit`)

A real-world demonstration of **Penny (Exocortex V3.6)** acting as a deterministic bug-hunter on published policy documents—**catching real contradictions and loopholes with exact counterexample witnesses**, then **proving the patched clauses in real Lean 4**.

> **Disclaimer:** This is a **formal logic / specification analysis** of published Terms of Service clauses (showing where two plain-English rules collide mathematically when reduced to boolean contracts). It is **not legal advice**. Always read the official linked policies directly.

- **Raw JSON state:** [`tos_contradictions_audit.json`](tos_contradictions_audit.json)
- **Rooms:** **9** total (**4** broken ToS drafts rejected as `CONTESTED` → automatically archived to `STALE` via `SUPERSEDES`, **5** `VERIFIED_COLLAPSED` Lean 4 proofs)
- **Web Edges:** **16** typed links (`DERIVED_FROM`, `CONTRADICTS`, `SUPERSEDES`)
- **Verified with:** Lean (version 4.37.0, x86_64-w64-windows-gnu, commit 8ace68f13a4e75a6379035dc8cb6366221ca8c1d, Release) (`exit_code: 0`, zero `sorry`/`admit`)
- **Generator script:** [`scripts/build_tos_audit_example.js`](../scripts/build_tos_audit_example.js)

---

## 1. Scorecard: Caught Errors & Verified Fixes

| Platform & Clauses | Published Conflict | Penny Error Code | Exact Counterexample Witness | Patched Lean 4 Room |
| --- | --- | --- | --- | --- |
| **GitHub Terms of Service** (Sec. D.4 vs. Sec. J.3) | AI Training Opt-Out Conflict | `ERR_STE_CONTRADICTION` | `{"is_public_repo":true,"ai_opt_out_enabled":true}` | `room-tos-github-fixed` |
| **Reddit User Agreement** (Sec. 5 vs. Sec. 15) | Ownership & Deletion vs. Perpetual Sublicense | `ERR_STE_CONTRADICTION` | `{"user_deleted_account":true,"content_created_before_delete":true}` | `room-tos-reddit-fixed` |
| **Zoom Terms of Service** (Sec. 10 vs. Sec. 10.2) | "Service-Generated Data" ML Loophole | `ERR_STE_INVARIANT_VIOLATION` | `{"contains_call_interaction_data":true,"classified_service_generated":true,"user_ai_consent":false}` | `room-tos-zoom-fixed` |
| **Google Gemini Apps (ToS & Privacy Hub)** (Activity Deletion vs. 3-Year Human Review Retention) | Account-Disconnection Deletion Loophole | `ERR_STE_INVARIANT_VIOLATION` | `{"user_deleted_chat":true,"selected_for_human_review":true,"disconnected_from_account":true}` | `room-tos-gemini-fixed` |

---

## 2. GitHub Terms of Service (Sec. D.4 vs. Sec. J.3): AI Training Opt-Out Conflict

- **Official Policy:** [https://docs.github.com/site-policy/github-terms/github-terms-of-service](https://docs.github.com/site-policy/github-terms/github-terms-of-service)
- **The Promise:** Section J.3 states that you grant GitHub a license to use your Inputs and Outputs to train AI models "unless (a) you opt out through your account settings."
- **The Clash / Loophole:** Section D.4 grants GitHub and its affiliates a broad license to parse, analyze, and use public repository content "including by training AI Features." Section J.3 then states that your Copilot/AI opt-out setting does not apply to the Section D.4 license for public repositories.
- **Why It Breaks:** For any public repository where the user enables the AI opt-out setting, one rule grants AI training rights and the other promises to forbid it.

### What Penny Catches (`room-tos-github-broken` — rejected as `CONTESTED`, archived `STALE`)

**Broken Formal STE:**
```text
INPUT is_public_repo : Bool
INPUT ai_opt_out_enabled : Bool
OUTPUT ai_training_allowed : Bool DEFAULT false
WHEN is_public_repo IS true THEN ai_training_allowed MUST BE true
FORBID ai_training_allowed WHEN ai_opt_out_enabled IS true
NEVER ai_opt_out_enabled IS true AND ai_training_allowed IS true
```

**Live Engine Rejection:**
```json
{
  "ok": false,
  "code": "ERR_STE_CONTRADICTION",
  "error": "Rule conflict on \"ai_training_allowed\": assigns both true and false for state {\"is_public_repo\":true,\"ai_opt_out_enabled\":true}.",
  "conflicts": [
    {
      "output": "ai_training_allowed",
      "rule_a": "WHEN is_public_repo IS true THEN ai_training_allowed MUST BE true",
      "value_a": "true",
      "rule_b": "FORBID ai_training_allowed WHEN ai_opt_out_enabled IS true",
      "value_b": "false",
      "counterexample": {
        "is_public_repo": true,
        "ai_opt_out_enabled": true
      }
    }
  ],
  "invariant_failures": [
    {
      "invariant": "inv_never_1",
      "kind": "NEVER",
      "rule": "NEVER ai_opt_out_enabled IS true AND ai_training_allowed IS true",
      "counterexample": {
        "is_public_repo": true,
        "ai_opt_out_enabled": true
      },
      "output_at_counterexample": {
        "ai_training_allowed": true
      }
    }
  ]
}
```

**Exact Failing State Witness:** `{"is_public_repo":true,"ai_opt_out_enabled":true}`

**Resulting Output at Counterexample:** `{"ai_training_allowed":true}` (violates `NEVER ai_opt_out_enabled IS true AND ai_training_allowed IS true`)

### How to Fix It (`room-tos-github-fixed` — `VERIFIED_COLLAPSED`)

- **Option A (Pro-user fix, modeled & proved below):** Amend Sec. D.4 and J.3 so `ai_opt_out_enabled = true` overrides the public-repo training license uniformly.
- **Option B (Transparency fix):** Keep public-repo training active, but remove the broad opt-out implication from Sec. J.3 so it explicitly states the opt-out applies only to private repositories / Copilot Inputs and Outputs—never overriding Sec. D.4.

**Patched Formal STE:**
```text
INPUT is_public_repo : Bool
INPUT ai_opt_out_enabled : Bool
OUTPUT ai_training_allowed : Bool DEFAULT false
FORBID ai_training_allowed WHEN ai_opt_out_enabled IS true
WHEN is_public_repo IS true AND ai_opt_out_enabled IS false THEN ai_training_allowed MUST BE true
NEVER ai_opt_out_enabled IS true AND ai_training_allowed IS true
```

<details>
<summary><strong>View Compiled Lean 4 Proof</strong> (<code>Lean (version 4.37.0, x86_64-w64-windows-gnu, commit 8ace68f13a4e75a6379035dc8cb6366221ca8c1d, Release)</code>, <code>exit_code: 0</code>, 1032ms, zero <code>sorry</code>)</summary>

```lean
-- Compiled deterministically from Formal STE (hash: d578ea647bc8c3a8)
structure RoomTosGithubFixedInput where
  is_public_repo : Bool
  ai_opt_out_enabled : Bool
deriving DecidableEq, Repr

structure RoomTosGithubFixedOutput where
  ai_training_allowed : Bool
deriving DecidableEq, Repr

def room_tos_github_fixed_eval (s : RoomTosGithubFixedInput) : RoomTosGithubFixedOutput :=
  {
  ai_training_allowed := if (s.ai_opt_out_enabled == true) then false else if ((s.is_public_repo == true) && (s.ai_opt_out_enabled == false)) then true else false
  }

theorem room_tos_github_fixed_disjoint_ai_training_allowed_1_2 (s : RoomTosGithubFixedInput) :
    ((s.ai_opt_out_enabled == true) && ((s.is_public_repo == true) && (s.ai_opt_out_enabled == false))) = false := by
  grind

theorem room_tos_github_fixed_inv_never_1 (s : RoomTosGithubFixedInput) :
    ((s.ai_opt_out_enabled == true) && ((room_tos_github_fixed_eval s).ai_training_allowed == true)) = false := by
  grind [room_tos_github_fixed_eval]
```

</details>

---

## 3. Reddit User Agreement (Sec. 5 vs. Sec. 15): Ownership & Deletion vs. Perpetual Sublicense

- **Official Policy:** [https://redditinc.com/policies/user-agreement](https://redditinc.com/policies/user-agreement)
- **The Promise:** Section 5 states: "You retain any ownership rights you have in Your Content..." and Section 15 permits users to terminate the agreement by deleting their account and content.
- **The Clash / Loophole:** Immediately after that clause, Section 5 requires a "worldwide, royalty-free, perpetual, irrevocable, non-exclusive, transferable, and sublicensable license" (plus an irrevocable waiver of moral rights/attribution), and Section 15 states that Section 5 survives termination.
- **Why It Breaks:** After a user deletes their account and content, termination logic forbids continued sublicensing while the perpetual pre-delete license grant still permits it.

### What Penny Catches (`room-tos-reddit-broken` — rejected as `CONTESTED`, archived `STALE`)

**Broken Formal STE:**
```text
INPUT user_deleted_account : Bool
INPUT content_created_before_delete : Bool
OUTPUT platform_may_sublicense : Bool DEFAULT false
FORBID platform_may_sublicense WHEN user_deleted_account IS true
WHEN content_created_before_delete IS true THEN platform_may_sublicense MUST BE true
NEVER user_deleted_account IS true AND platform_may_sublicense IS true
```

**Live Engine Rejection:**
```json
{
  "ok": false,
  "code": "ERR_STE_CONTRADICTION",
  "error": "Rule conflict on \"platform_may_sublicense\": assigns both false and true for state {\"user_deleted_account\":true,\"content_created_before_delete\":true}.",
  "conflicts": [
    {
      "output": "platform_may_sublicense",
      "rule_a": "FORBID platform_may_sublicense WHEN user_deleted_account IS true",
      "value_a": "false",
      "rule_b": "WHEN content_created_before_delete IS true THEN platform_may_sublicense MUST BE true",
      "value_b": "true",
      "counterexample": {
        "user_deleted_account": true,
        "content_created_before_delete": true
      }
    }
  ],
  "invariant_failures": []
}
```

**Exact Failing State Witness:** `{"user_deleted_account":true,"content_created_before_delete":true}`

### How to Fix It (`room-tos-reddit-fixed` — `VERIFIED_COLLAPSED`)

- **Patch applied (modeled & proved below):** Modify Sec. 5 & Sec. 15 so deleting an account revokes **future** commercial and AI-training sublicensing for that user's content (`FORBID platform_may_sublicense WHEN user_deleted_account IS true`).
- **Operational nuance:** Keep a separate, narrowly scoped retention clause for immutable disaster-recovery backups and statutory legal holds so operational compliance does not require a perpetual commercial/AI sublicense.

**Patched Formal STE:**
```text
INPUT user_deleted_account : Bool
INPUT content_created_before_delete : Bool
OUTPUT platform_may_sublicense : Bool DEFAULT false
FORBID platform_may_sublicense WHEN user_deleted_account IS true
WHEN user_deleted_account IS false AND content_created_before_delete IS true THEN platform_may_sublicense MUST BE true
NEVER user_deleted_account IS true AND platform_may_sublicense IS true
```

<details>
<summary><strong>View Compiled Lean 4 Proof</strong> (<code>Lean (version 4.37.0, x86_64-w64-windows-gnu, commit 8ace68f13a4e75a6379035dc8cb6366221ca8c1d, Release)</code>, <code>exit_code: 0</code>, 936ms, zero <code>sorry</code>)</summary>

```lean
-- Compiled deterministically from Formal STE (hash: 808993840b616c1b)
structure RoomTosRedditFixedInput where
  user_deleted_account : Bool
  content_created_before_delete : Bool
deriving DecidableEq, Repr

structure RoomTosRedditFixedOutput where
  platform_may_sublicense : Bool
deriving DecidableEq, Repr

def room_tos_reddit_fixed_eval (s : RoomTosRedditFixedInput) : RoomTosRedditFixedOutput :=
  {
  platform_may_sublicense := if (s.user_deleted_account == true) then false else if ((s.user_deleted_account == false) && (s.content_created_before_delete == true)) then true else false
  }

theorem room_tos_reddit_fixed_disjoint_platform_may_sublicense_1_2 (s : RoomTosRedditFixedInput) :
    ((s.user_deleted_account == true) && ((s.user_deleted_account == false) && (s.content_created_before_delete == true))) = false := by
  grind

theorem room_tos_reddit_fixed_inv_never_1 (s : RoomTosRedditFixedInput) :
    ((s.user_deleted_account == true) && ((room_tos_reddit_fixed_eval s).platform_may_sublicense == true)) = false := by
  grind [room_tos_reddit_fixed_eval]
```

</details>

---

## 4. Zoom Terms of Service (Sec. 10 vs. Sec. 10.2): "Service-Generated Data" ML Loophole

- **Official Policy:** [https://www.zoom.com/en/trust/terms/](https://www.zoom.com/en/trust/terms/)
- **The Promise:** Section 10 states Zoom does not use audio, video, chat, screen sharing, attachments, or other communications-like Customer Content to train Zoom or third-party AI models without authorization.
- **The Clash / Loophole:** Section 10.2 defines "Service-Generated Data" (telemetry, metadata, interaction logs, and diagnostic data generated from using those calls and chats) as Zoom's own property, usable for machine learning and product improvement without separate AI consent.
- **Why It Breaks:** No rule stops call interaction data from entering ML training when it is reclassified as "Service-Generated Data"—leaving an unguarded path that violates the `NEVER` consent invariant.

### What Penny Catches (`room-tos-zoom-broken` — rejected as `CONTESTED`, archived `STALE`)

**Broken Formal STE:**
```text
INPUT contains_call_interaction_data : Bool
INPUT classified_service_generated : Bool
INPUT user_ai_consent : Bool
OUTPUT ml_training_allowed : Bool DEFAULT false
WHEN classified_service_generated IS true THEN ml_training_allowed MUST BE true
NEVER contains_call_interaction_data IS true AND user_ai_consent IS false AND ml_training_allowed IS true
```

**Live Engine Rejection:**
```json
{
  "ok": false,
  "code": "ERR_STE_INVARIANT_VIOLATION",
  "error": "Invariant \"inv_never_1\" violated (NEVER contains_call_interaction_data IS true AND user_ai_consent IS false AND ml_training_allowed IS true) for state {\"contains_call_interaction_data\":true,\"classified_service_generated\":true,\"user_ai_consent\":false}.",
  "conflicts": [],
  "invariant_failures": [
    {
      "invariant": "inv_never_1",
      "kind": "NEVER",
      "rule": "NEVER contains_call_interaction_data IS true AND user_ai_consent IS false AND ml_training_allowed IS true",
      "counterexample": {
        "contains_call_interaction_data": true,
        "classified_service_generated": true,
        "user_ai_consent": false
      },
      "output_at_counterexample": {
        "ml_training_allowed": true
      }
    }
  ]
}
```

**Exact Failing State Witness:** `{"contains_call_interaction_data":true,"classified_service_generated":true,"user_ai_consent":false}`

**Resulting Output at Counterexample:** `{"ml_training_allowed":true}` (violates `NEVER contains_call_interaction_data IS true AND user_ai_consent IS false AND ml_training_allowed IS true`)

### How to Fix It (`room-tos-zoom-fixed` — `VERIFIED_COLLAPSED`)

- **Patch applied (modeled & proved below):** Carve out any data derived from call/chat interactions from consent-free ML training in Sec. 10.2 (`FORBID ml_training_allowed WHEN contains_call_interaction_data IS true AND user_ai_consent IS false`).
- **Preserves legitimate ops:** Pure non-content infrastructure telemetry (`contains_call_interaction_data = false`, e.g., packet loss, uptime, crash codes) remains usable for reliability diagnostics and ML without hurting user privacy.

**Patched Formal STE:**
```text
INPUT contains_call_interaction_data : Bool
INPUT classified_service_generated : Bool
INPUT user_ai_consent : Bool
OUTPUT ml_training_allowed : Bool DEFAULT false
FORBID ml_training_allowed WHEN contains_call_interaction_data IS true AND user_ai_consent IS false
WHEN classified_service_generated IS true AND contains_call_interaction_data IS false THEN ml_training_allowed MUST BE true
WHEN contains_call_interaction_data IS true AND user_ai_consent IS true THEN ml_training_allowed MUST BE true
NEVER contains_call_interaction_data IS true AND user_ai_consent IS false AND ml_training_allowed IS true
```

<details>
<summary><strong>View Compiled Lean 4 Proof</strong> (<code>Lean (version 4.37.0, x86_64-w64-windows-gnu, commit 8ace68f13a4e75a6379035dc8cb6366221ca8c1d, Release)</code>, <code>exit_code: 0</code>, 945ms, zero <code>sorry</code>)</summary>

```lean
-- Compiled deterministically from Formal STE (hash: 74994733c31fe3f2)
structure RoomTosZoomFixedInput where
  contains_call_interaction_data : Bool
  classified_service_generated : Bool
  user_ai_consent : Bool
deriving DecidableEq, Repr

structure RoomTosZoomFixedOutput where
  ml_training_allowed : Bool
deriving DecidableEq, Repr

def room_tos_zoom_fixed_eval (s : RoomTosZoomFixedInput) : RoomTosZoomFixedOutput :=
  {
  ml_training_allowed := if ((s.contains_call_interaction_data == true) && (s.user_ai_consent == false)) then false else if ((s.classified_service_generated == true) && (s.contains_call_interaction_data == false)) then true else if ((s.contains_call_interaction_data == true) && (s.user_ai_consent == true)) then true else false
  }

theorem room_tos_zoom_fixed_disjoint_ml_training_allowed_1_2 (s : RoomTosZoomFixedInput) :
    (((s.contains_call_interaction_data == true) && (s.user_ai_consent == false)) && ((s.classified_service_generated == true) && (s.contains_call_interaction_data == false))) = false := by
  grind

theorem room_tos_zoom_fixed_disjoint_ml_training_allowed_1_3 (s : RoomTosZoomFixedInput) :
    (((s.contains_call_interaction_data == true) && (s.user_ai_consent == false)) && ((s.contains_call_interaction_data == true) && (s.user_ai_consent == true))) = false := by
  grind

theorem room_tos_zoom_fixed_inv_never_1 (s : RoomTosZoomFixedInput) :
    (((s.contains_call_interaction_data == true) && (s.user_ai_consent == false)) && ((room_tos_zoom_fixed_eval s).ml_training_allowed == true)) = false := by
  grind [room_tos_zoom_fixed_eval]
```

</details>

---

## 5. Google Gemini Apps (ToS & Privacy Hub) (Activity Deletion vs. 3-Year Human Review Retention): Account-Disconnection Deletion Loophole

- **Official Policy:** [https://support.google.com/gemini/answer/13594961](https://support.google.com/gemini/answer/13594961)
- **The Promise:** Google's Gemini Apps Privacy Hub and Google Terms of Service (https://policies.google.com/terms) let users delete their Gemini Apps Activity (chats) at any time and turn off activity history (leaving only a 72-hour temporary operational window).
- **The Clash / Loophole:** In the same Gemini Apps Privacy Hub, chats selected for human review or annotation are disconnected from your Google Account and stored separately for up to 3 years—meaning deleting your Gemini Apps Activity does not delete conversations already pulled for human review.
- **Why It Breaks:** Disassociating reviewed chats from the user account silently severs the deletion link, leaving an unguarded path where deleted chats are still retained for up to 3 years—violating the deletion safety invariant.

### What Penny Catches (`room-tos-gemini-broken` — rejected as `CONTESTED`, archived `STALE`)

**Broken Formal STE:**
```text
INPUT user_deleted_chat : Bool
INPUT selected_for_human_review : Bool
INPUT disconnected_from_account : Bool
OUTPUT retained_for_3_years : Bool DEFAULT false
WHEN selected_for_human_review IS true AND disconnected_from_account IS true THEN retained_for_3_years MUST BE true
NEVER user_deleted_chat IS true AND retained_for_3_years IS true
```

**Live Engine Rejection:**
```json
{
  "ok": false,
  "code": "ERR_STE_INVARIANT_VIOLATION",
  "error": "Invariant \"inv_never_1\" violated (NEVER user_deleted_chat IS true AND retained_for_3_years IS true) for state {\"user_deleted_chat\":true,\"selected_for_human_review\":true,\"disconnected_from_account\":true}.",
  "conflicts": [],
  "invariant_failures": [
    {
      "invariant": "inv_never_1",
      "kind": "NEVER",
      "rule": "NEVER user_deleted_chat IS true AND retained_for_3_years IS true",
      "counterexample": {
        "user_deleted_chat": true,
        "selected_for_human_review": true,
        "disconnected_from_account": true
      },
      "output_at_counterexample": {
        "retained_for_3_years": true
      }
    }
  ]
}
```

**Exact Failing State Witness:** `{"user_deleted_chat":true,"selected_for_human_review":true,"disconnected_from_account":true}`

**Resulting Output at Counterexample:** `{"retained_for_3_years":true}` (violates `NEVER user_deleted_chat IS true AND retained_for_3_years IS true`)

### How to Fix It (`room-tos-gemini-fixed` — `VERIFIED_COLLAPSED`)

- **Option A (Privacy-preserving fix, modeled & proved below):** Use an opaque salted deletion tombstone (or delay disassociation past a cooling-off window) so `user_deleted_chat = true` purges queued/reviewed copies and blocks 3-year retention (`FORBID retained_for_3_years WHEN user_deleted_chat IS true`).
- **Option B (Opt-in & transparency fix):** Make human review opt-in instead of on-by-default for 18+ accounts, and display an explicit warning on the Delete button when any chat has already been exported to the 3-year review pool.

**Patched Formal STE:**
```text
INPUT user_deleted_chat : Bool
INPUT selected_for_human_review : Bool
INPUT disconnected_from_account : Bool
OUTPUT retained_for_3_years : Bool DEFAULT false
FORBID retained_for_3_years WHEN user_deleted_chat IS true
WHEN user_deleted_chat IS false AND selected_for_human_review IS true AND disconnected_from_account IS true THEN retained_for_3_years MUST BE true
NEVER user_deleted_chat IS true AND retained_for_3_years IS true
```

<details>
<summary><strong>View Compiled Lean 4 Proof</strong> (<code>Lean (version 4.37.0, x86_64-w64-windows-gnu, commit 8ace68f13a4e75a6379035dc8cb6366221ca8c1d, Release)</code>, <code>exit_code: 0</code>, 982ms, zero <code>sorry</code>)</summary>

```lean
-- Compiled deterministically from Formal STE (hash: 3a47fc01d1153017)
structure RoomTosGeminiFixedInput where
  user_deleted_chat : Bool
  selected_for_human_review : Bool
  disconnected_from_account : Bool
deriving DecidableEq, Repr

structure RoomTosGeminiFixedOutput where
  retained_for_3_years : Bool
deriving DecidableEq, Repr

def room_tos_gemini_fixed_eval (s : RoomTosGeminiFixedInput) : RoomTosGeminiFixedOutput :=
  {
  retained_for_3_years := if (s.user_deleted_chat == true) then false else if (((s.user_deleted_chat == false) && (s.selected_for_human_review == true)) && (s.disconnected_from_account == true)) then true else false
  }

theorem room_tos_gemini_fixed_disjoint_retained_for_3_years_1_2 (s : RoomTosGeminiFixedInput) :
    ((s.user_deleted_chat == true) && (((s.user_deleted_chat == false) && (s.selected_for_human_review == true)) && (s.disconnected_from_account == true))) = false := by
  grind

theorem room_tos_gemini_fixed_inv_never_1 (s : RoomTosGeminiFixedInput) :
    ((s.user_deleted_chat == true) && ((room_tos_gemini_fixed_eval s).retained_for_3_years == true)) = false := by
  grind [room_tos_gemini_fixed_eval]
```

</details>

---

## 6. Root Invariant (`room-tos-audit-root`)

Every broken draft above was rejected as `CONTESTED`, linked to this baseline rule via a `CONTRADICTS` edge, and then moved to `STALE` (`salience = 0`) when superseded by its Lean 4-verified patch:

<details>
<summary><strong>Consumer Promise Precedence Rule</strong> — <code>VERIFIED</code> (<code>room-tos-audit-root</code>, 4085ms)</summary>

- **Summary:** Root invariant: fine-print clauses cannot silently override an explicit user promise without new explicit consent.
- **Contract:** IF `[explicit_user_promise_exists, fine_print_override_claimed, user_gave_new_explicit_consent]` → DO `Enforce precedence of explicit user promises over fine-print overrides unless new explicit consent is granted.` → THEN `[override_permitted]`

**Formal STE Spec:**
```text
INPUT explicit_user_promise_exists : Bool
INPUT fine_print_override_claimed : Bool
INPUT user_gave_new_explicit_consent : Bool
OUTPUT override_permitted : Bool DEFAULT false
FORBID override_permitted WHEN explicit_user_promise_exists IS true AND user_gave_new_explicit_consent IS false
WHEN explicit_user_promise_exists IS false AND fine_print_override_claimed IS true THEN override_permitted MUST BE true
WHEN explicit_user_promise_exists IS true AND fine_print_override_claimed IS true AND user_gave_new_explicit_consent IS true THEN override_permitted MUST BE true
NEVER explicit_user_promise_exists IS true AND user_gave_new_explicit_consent IS false AND override_permitted IS true
```

**Compiled Lean 4 Proof (`exit_code: 0`, zero `sorry`):**
```lean
-- Compiled deterministically from Formal STE (hash: 7da7627254116fc8)
structure RoomTosAuditRootInput where
  explicit_user_promise_exists : Bool
  fine_print_override_claimed : Bool
  user_gave_new_explicit_consent : Bool
deriving DecidableEq, Repr

structure RoomTosAuditRootOutput where
  override_permitted : Bool
deriving DecidableEq, Repr

def room_tos_audit_root_eval (s : RoomTosAuditRootInput) : RoomTosAuditRootOutput :=
  {
  override_permitted := if ((s.explicit_user_promise_exists == true) && (s.user_gave_new_explicit_consent == false)) then false else if ((s.explicit_user_promise_exists == false) && (s.fine_print_override_claimed == true)) then true else if (((s.explicit_user_promise_exists == true) && (s.fine_print_override_claimed == true)) && (s.user_gave_new_explicit_consent == true)) then true else false
  }

theorem room_tos_audit_root_disjoint_override_permitted_1_2 (s : RoomTosAuditRootInput) :
    (((s.explicit_user_promise_exists == true) && (s.user_gave_new_explicit_consent == false)) && ((s.explicit_user_promise_exists == false) && (s.fine_print_override_claimed == true))) = false := by
  grind

theorem room_tos_audit_root_disjoint_override_permitted_1_3 (s : RoomTosAuditRootInput) :
    (((s.explicit_user_promise_exists == true) && (s.user_gave_new_explicit_consent == false)) && (((s.explicit_user_promise_exists == true) && (s.fine_print_override_claimed == true)) && (s.user_gave_new_explicit_consent == true))) = false := by
  grind

theorem room_tos_audit_root_inv_never_1 (s : RoomTosAuditRootInput) :
    (((s.explicit_user_promise_exists == true) && (s.user_gave_new_explicit_consent == false)) && ((room_tos_audit_root_eval s).override_permitted == true)) = false := by
  grind [room_tos_audit_root_eval]
```

</details>

---

## Reproduce Locally

```bash
node scripts/build_tos_audit_example.js
```

*(Note: witness formatting in JSON above was generated live against `ExocortexEngine.compileSteToLean` and `lean_runner.runRealLean4Verify`.)*
