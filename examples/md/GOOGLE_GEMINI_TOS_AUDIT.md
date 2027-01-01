# Google Gemini Apps (ToS & Privacy Hub) — Formal Audit (`proj-tos-google-gemini`)

**Activity Deletion vs. 3-Year Human Review Retention: Account-Disconnection Deletion Loophole** — A standalone **Penny (Exocortex V3.6)** audit catching a real clause conflict/loophole with an exact counterexample witness, then proving the patched clause in real Lean 4.

> **Disclaimer:** This is a **formal logic / specification analysis** of published Terms of Service clauses (showing where two plain-English rules collide mathematically when reduced to boolean contracts). It is **not legal advice**. Always read the official linked policy directly.

- **Raw JSON state:** [`google_gemini_tos_audit.json`](../json/google_gemini_tos_audit.json)
- **Official Policy:** [https://support.google.com/gemini/answer/13594961](https://support.google.com/gemini/answer/13594961)
- **Rooms:** **3** total (**1** broken draft rejected as `CONTESTED` → automatically archived to `STALE` via `SUPERSEDES`, **2** `VERIFIED_COLLAPSED` Lean 4 proofs)
- **Web Edges:** **4** typed links (`DERIVED_FROM`, `CONTRADICTS`, `SUPERSEDES`)
- **Verified with:** Lean (version 4.37.0, x86_64-w64-windows-gnu, commit 8ace68f13a4e75a6379035dc8cb6366221ca8c1d, Release) (`exit_code: 0`, zero `sorry`/`admit`)
- **Generator script:** [`scripts/build_tos_audit_example.js`](../../scripts/build_tos_audit_example.js)

---

## 1. Audit Summary

| Official Policy & Clauses | Published Conflict | Penny Error Code | Exact Counterexample Witness | Patched Lean 4 Room |
| --- | --- | --- | --- | --- |
| **Google Gemini Apps (ToS & Privacy Hub)** (Activity Deletion vs. 3-Year Human Review Retention) | Account-Disconnection Deletion Loophole | `ERR_STE_INVARIANT_VIOLATION` | `{"user_deleted_chat":true,"selected_for_human_review":true,"disconnected_from_account":true}` | `room-tos-gemini-fixed` |

- **The Promise:** Google's Gemini Apps Privacy Hub and Google Terms of Service (https://policies.google.com/terms) let users delete their Gemini Apps Activity (chats) at any time and turn off activity history (leaving only a 72-hour temporary operational window).
- **The Clash / Loophole:** In the same Gemini Apps Privacy Hub, chats selected for human review or annotation are disconnected from your Google Account and stored separately for up to 3 years—meaning deleting your Gemini Apps Activity does not delete conversations already pulled for human review.
- **Why It Breaks:** Disassociating reviewed chats from the user account silently severs the deletion link, leaving an unguarded path where deleted chats are still retained for up to 3 years—violating the deletion safety invariant.
- **V3.7 Causal Relatedness to Root (`room-tos-audit-root`):** **36%** (Sym: 13% · Pipe: 70% · TF-IDF: 27% · shared pipe: `override_permitted`)
- **Origin Verbatim Receipt:** *"Google's Gemini Apps Privacy Hub and Google Terms of Service (https://policies.google.com/terms) let users delete their Gemini Apps Activity (chats) at any time and turn off activity history (leaving only a 72-hour temporary operational window). Reconciled patch: Reconciles Gemini chat deletion with human review by blocking 3-year retention whenever the user deletes the chat."*

---

## 2. What Penny Catches (`room-tos-gemini-broken` — rejected as `CONTESTED`, archived `STALE`)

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

---

## 3. How to Fix It (`room-tos-gemini-fixed` — `VERIFIED_COLLAPSED`)

- **Option A (Privacy-preserving fix, modeled & proved below):** Use an opaque salted deletion tombstone (or delay disassociation past a cooling-off window) so `user_deleted_chat = true` purges queued/reviewed copies and blocks 3-year retention (`FORBID retained_for_3_years WHEN user_deleted_chat IS true`).
- **Option B (Opt-in & transparency fix):** Make human review opt-in instead of on-by-default for 18+ accounts, and display an explicit warning on the Delete button when any chat has already been exported to the 3-year review pool.

**Patched Formal STE:**
```text
INPUT user_deleted_chat : Bool
INPUT selected_for_human_review : Bool
INPUT disconnected_from_account : Bool
INPUT override_permitted : Bool
OUTPUT retained_for_3_years : Bool DEFAULT false
FORBID retained_for_3_years WHEN user_deleted_chat IS true AND override_permitted IS false
WHEN user_deleted_chat IS false AND selected_for_human_review IS true AND disconnected_from_account IS true THEN retained_for_3_years MUST BE true
NEVER user_deleted_chat IS true AND override_permitted IS false AND retained_for_3_years IS true
```

<details>
<summary><strong>View Compiled Lean 4 Proof</strong> (<code>Lean (version 4.37.0, x86_64-w64-windows-gnu, commit 8ace68f13a4e75a6379035dc8cb6366221ca8c1d, Release)</code>, <code>exit_code: 0</code>, 1110ms, zero <code>sorry</code>)</summary>

```lean
-- Compiled deterministically from Formal STE (hash: 2e0932e2b97e3ab2)
structure RoomTosGeminiFixedInput where
  user_deleted_chat : Bool
  selected_for_human_review : Bool
  disconnected_from_account : Bool
  override_permitted : Bool
deriving DecidableEq, Repr

structure RoomTosGeminiFixedOutput where
  retained_for_3_years : Bool
deriving DecidableEq, Repr

def room_tos_gemini_fixed_eval (s : RoomTosGeminiFixedInput) : RoomTosGeminiFixedOutput :=
  {
  retained_for_3_years := if ((s.user_deleted_chat == true) && (s.override_permitted == false)) then false else if (((s.user_deleted_chat == false) && (s.selected_for_human_review == true)) && (s.disconnected_from_account == true)) then true else false
  }

theorem room_tos_gemini_fixed_disjoint_retained_for_3_years_1_2 (s : RoomTosGeminiFixedInput) :
    (((s.user_deleted_chat == true) && (s.override_permitted == false)) && (((s.user_deleted_chat == false) && (s.selected_for_human_review == true)) && (s.disconnected_from_account == true))) = false := by
  grind

theorem room_tos_gemini_fixed_inv_never_1 (s : RoomTosGeminiFixedInput) :
    (((s.user_deleted_chat == true) && (s.override_permitted == false)) && ((room_tos_gemini_fixed_eval s).retained_for_3_years == true)) = false := by
  grind [room_tos_gemini_fixed_eval]
```

</details>

---

## 4. Root Invariant (`room-tos-audit-root`)

The broken draft above was rejected as `CONTESTED`, linked to this baseline rule via a `CONTRADICTS` edge, and archived to `STALE` (`salience = 0`) when superseded by its Lean 4-verified patch:

<details>
<summary><strong>Consumer Promise Precedence Rule</strong> — <code>VERIFIED</code> (<code>room-tos-audit-root</code>, 0ms)</summary>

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

## Other Terms of Service Audits

- **GitHub Terms of Service** (Sec. D.4 vs. Sec. J.3) — [`GITHUB_TOS_AUDIT.md`](GITHUB_TOS_AUDIT.md) ([JSON](../json/github_tos_audit.json))
- **Reddit User Agreement** (Sec. 5 vs. Sec. 15) — [`REDDIT_TOS_AUDIT.md`](REDDIT_TOS_AUDIT.md) ([JSON](../json/reddit_tos_audit.json))
- **Zoom Terms of Service** (Sec. 10 vs. Sec. 10.2) — [`ZOOM_TOS_AUDIT.md`](ZOOM_TOS_AUDIT.md) ([JSON](../json/zoom_tos_audit.json))

## Reproduce Locally

```bash
node scripts/build_tos_audit_example.js
```
