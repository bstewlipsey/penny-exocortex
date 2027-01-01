# Reddit User Agreement — Formal Audit (`proj-tos-reddit`)

**Sec. 5 vs. Sec. 15: Ownership & Deletion vs. Perpetual Sublicense** — A standalone **Penny (Exocortex V3.6)** audit catching a real clause conflict/loophole with an exact counterexample witness, then proving the patched clause in real Lean 4.

> **Disclaimer:** This is a **formal logic / specification analysis** of published Terms of Service clauses (showing where two plain-English rules collide mathematically when reduced to boolean contracts). It is **not legal advice**. Always read the official linked policy directly.

- **Raw JSON state:** [`reddit_tos_audit.json`](../json/reddit_tos_audit.json)
- **Official Policy:** [https://redditinc.com/policies/user-agreement](https://redditinc.com/policies/user-agreement)
- **Rooms:** **3** total (**1** broken draft rejected as `CONTESTED` → automatically archived to `STALE` via `SUPERSEDES`, **2** `VERIFIED_COLLAPSED` Lean 4 proofs)
- **Web Edges:** **4** typed links (`DERIVED_FROM`, `CONTRADICTS`, `SUPERSEDES`)
- **Verified with:** Lean (version 4.37.0, x86_64-w64-windows-gnu, commit 8ace68f13a4e75a6379035dc8cb6366221ca8c1d, Release) (`exit_code: 0`, zero `sorry`/`admit`)
- **Generator script:** [`scripts/build_tos_audit_example.js`](../../scripts/build_tos_audit_example.js)

---

## 1. Audit Summary

| Official Policy & Clauses | Published Conflict | Penny Error Code | Exact Counterexample Witness | Patched Lean 4 Room |
| --- | --- | --- | --- | --- |
| **Reddit User Agreement** (Sec. 5 vs. Sec. 15) | Ownership & Deletion vs. Perpetual Sublicense | `ERR_STE_CONTRADICTION` | `{"user_deleted_account":true,"content_created_before_delete":true}` | `room-tos-reddit-fixed` |

- **The Promise:** Section 5 states: "You retain any ownership rights you have in Your Content..." and Section 15 permits users to terminate the agreement by deleting their account and content.
- **The Clash / Loophole:** Immediately after that clause, Section 5 requires a "worldwide, royalty-free, perpetual, irrevocable, non-exclusive, transferable, and sublicensable license" (plus an irrevocable waiver of moral rights/attribution), and Section 15 states that Section 5 survives termination.
- **Why It Breaks:** After a user deletes their account and content, termination logic forbids continued sublicensing while the perpetual pre-delete license grant still permits it.
- **V3.7 Causal Relatedness to Root (`room-tos-audit-root`):** **35%** (Sym: 14% · Pipe: 70% · TF-IDF: 24% · shared pipe: `override_permitted`)
- **Origin Verbatim Receipt:** *"Section 5 states: "You retain any ownership rights you have in Your Content..." and Section 15 permits users to terminate the agreement by deleting their account and content. Reconciled patch: Aligns Sec. 5 and Sec. 15 so account deletion halts future commercial/AI sublicensing while leaving active accounts unchanged."*

---

## 2. What Penny Catches (`room-tos-reddit-broken` — rejected as `CONTESTED`, archived `STALE`)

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

---

## 3. How to Fix It (`room-tos-reddit-fixed` — `VERIFIED_COLLAPSED`)

- **Patch applied (modeled & proved below):** Modify Sec. 5 & Sec. 15 so deleting an account revokes **future** commercial and AI-training sublicensing for that user's content (`FORBID platform_may_sublicense WHEN user_deleted_account IS true`).
- **Operational nuance:** Keep a separate, narrowly scoped retention clause for immutable disaster-recovery backups and statutory legal holds so operational compliance does not require a perpetual commercial/AI sublicense.

**Patched Formal STE:**
```text
INPUT user_deleted_account : Bool
INPUT content_created_before_delete : Bool
INPUT override_permitted : Bool
OUTPUT platform_may_sublicense : Bool DEFAULT false
FORBID platform_may_sublicense WHEN user_deleted_account IS true AND override_permitted IS false
WHEN user_deleted_account IS false AND content_created_before_delete IS true THEN platform_may_sublicense MUST BE true
NEVER user_deleted_account IS true AND override_permitted IS false AND platform_may_sublicense IS true
```

<details>
<summary><strong>View Compiled Lean 4 Proof</strong> (<code>Lean (version 4.37.0, x86_64-w64-windows-gnu, commit 8ace68f13a4e75a6379035dc8cb6366221ca8c1d, Release)</code>, <code>exit_code: 0</code>, 1011ms, zero <code>sorry</code>)</summary>

```lean
-- Compiled deterministically from Formal STE (hash: 29fcdb575a0934b4)
structure RoomTosRedditFixedInput where
  user_deleted_account : Bool
  content_created_before_delete : Bool
  override_permitted : Bool
deriving DecidableEq, Repr

structure RoomTosRedditFixedOutput where
  platform_may_sublicense : Bool
deriving DecidableEq, Repr

def room_tos_reddit_fixed_eval (s : RoomTosRedditFixedInput) : RoomTosRedditFixedOutput :=
  {
  platform_may_sublicense := if ((s.user_deleted_account == true) && (s.override_permitted == false)) then false else if ((s.user_deleted_account == false) && (s.content_created_before_delete == true)) then true else false
  }

theorem room_tos_reddit_fixed_disjoint_platform_may_sublicense_1_2 (s : RoomTosRedditFixedInput) :
    (((s.user_deleted_account == true) && (s.override_permitted == false)) && ((s.user_deleted_account == false) && (s.content_created_before_delete == true))) = false := by
  grind

theorem room_tos_reddit_fixed_inv_never_1 (s : RoomTosRedditFixedInput) :
    (((s.user_deleted_account == true) && (s.override_permitted == false)) && ((room_tos_reddit_fixed_eval s).platform_may_sublicense == true)) = false := by
  grind [room_tos_reddit_fixed_eval]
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
- **Zoom Terms of Service** (Sec. 10 vs. Sec. 10.2) — [`ZOOM_TOS_AUDIT.md`](ZOOM_TOS_AUDIT.md) ([JSON](../json/zoom_tos_audit.json))
- **Google Gemini Apps (ToS & Privacy Hub)** (Activity Deletion vs. 3-Year Human Review Retention) — [`GOOGLE_GEMINI_TOS_AUDIT.md`](GOOGLE_GEMINI_TOS_AUDIT.md) ([JSON](../json/google_gemini_tos_audit.json))

## Reproduce Locally

```bash
node scripts/build_tos_audit_example.js
```
