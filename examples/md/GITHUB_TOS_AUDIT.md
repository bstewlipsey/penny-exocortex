# GitHub Terms of Service — Formal Audit (`proj-tos-github`)

**Sec. D.4 vs. Sec. J.3: AI Training Opt-Out Conflict** — A standalone **Penny (Exocortex V3.6)** audit catching a real clause conflict/loophole with an exact counterexample witness, then proving the patched clause in real Lean 4.

> **Disclaimer:** This is a **formal logic / specification analysis** of published Terms of Service clauses (showing where two plain-English rules collide mathematically when reduced to boolean contracts). It is **not legal advice**. Always read the official linked policy directly.

- **Raw JSON state:** [`github_tos_audit.json`](../json/github_tos_audit.json)
- **Official Policy:** [https://docs.github.com/site-policy/github-terms/github-terms-of-service](https://docs.github.com/site-policy/github-terms/github-terms-of-service)
- **Rooms:** **3** total (**1** broken draft rejected as `CONTESTED` → automatically archived to `STALE` via `SUPERSEDES`, **2** `VERIFIED_COLLAPSED` Lean 4 proofs)
- **Web Edges:** **4** typed links (`DERIVED_FROM`, `CONTRADICTS`, `SUPERSEDES`)
- **Verified with:** Lean (version 4.37.0, x86_64-w64-windows-gnu, commit 8ace68f13a4e75a6379035dc8cb6366221ca8c1d, Release) (`exit_code: 0`, zero `sorry`/`admit`)
- **Generator script:** [`scripts/build_tos_audit_example.js`](../../scripts/build_tos_audit_example.js)

---

## 1. Audit Summary

| Official Policy & Clauses | Published Conflict | Penny Error Code | Exact Counterexample Witness | Patched Lean 4 Room |
| --- | --- | --- | --- | --- |
| **GitHub Terms of Service** (Sec. D.4 vs. Sec. J.3) | AI Training Opt-Out Conflict | `ERR_STE_CONTRADICTION` | `{"is_public_repo":true,"ai_opt_out_enabled":true}` | `room-tos-github-fixed` |

- **The Promise:** Section J.3 states that you grant GitHub a license to use your Inputs and Outputs to train AI models "unless (a) you opt out through your account settings."
- **The Clash / Loophole:** Section D.4 grants GitHub and its affiliates a broad license to parse, analyze, and use public repository content "including by training AI Features." Section J.3 then states that your Copilot/AI opt-out setting does not apply to the Section D.4 license for public repositories.
- **Why It Breaks:** For any public repository where the user enables the AI opt-out setting, one rule grants AI training rights and the other promises to forbid it.
- **V3.7 Causal Relatedness to Root (`room-tos-audit-root`):** **38%** (Sym: 14% · Pipe: 70% · TF-IDF: 32% · shared pipe: `override_permitted`)
- **Origin Verbatim Receipt:** *"Section J.3 states that you grant GitHub a license to use your Inputs and Outputs to train AI models "unless (a) you opt out through your account settings." Reconciled patch: Reconciles Sec. D.4 and Sec. J.3 so an enabled AI opt-out cleanly blocks training on public repos too."*

---

## 2. What Penny Catches (`room-tos-github-broken` — rejected as `CONTESTED`, archived `STALE`)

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

---

## 3. How to Fix It (`room-tos-github-fixed` — `VERIFIED_COLLAPSED`)

- **Option A (Pro-user fix, modeled & proved below):** Amend Sec. D.4 and J.3 so `ai_opt_out_enabled = true` overrides the public-repo training license uniformly.
- **Option B (Transparency fix):** Keep public-repo training active, but remove the broad opt-out implication from Sec. J.3 so it explicitly states the opt-out applies only to private repositories / Copilot Inputs and Outputs—never overriding Sec. D.4.

**Patched Formal STE:**
```text
INPUT is_public_repo : Bool
INPUT ai_opt_out_enabled : Bool
INPUT override_permitted : Bool
OUTPUT ai_training_allowed : Bool DEFAULT false
FORBID ai_training_allowed WHEN ai_opt_out_enabled IS true AND override_permitted IS false
WHEN is_public_repo IS true AND ai_opt_out_enabled IS false THEN ai_training_allowed MUST BE true
NEVER ai_opt_out_enabled IS true AND override_permitted IS false AND ai_training_allowed IS true
```

<details>
<summary><strong>View Compiled Lean 4 Proof</strong> (<code>Lean (version 4.37.0, x86_64-w64-windows-gnu, commit 8ace68f13a4e75a6379035dc8cb6366221ca8c1d, Release)</code>, <code>exit_code: 0</code>, 1030ms, zero <code>sorry</code>)</summary>

```lean
-- Compiled deterministically from Formal STE (hash: 771b660705a6364f)
structure RoomTosGithubFixedInput where
  is_public_repo : Bool
  ai_opt_out_enabled : Bool
  override_permitted : Bool
deriving DecidableEq, Repr

structure RoomTosGithubFixedOutput where
  ai_training_allowed : Bool
deriving DecidableEq, Repr

def room_tos_github_fixed_eval (s : RoomTosGithubFixedInput) : RoomTosGithubFixedOutput :=
  {
  ai_training_allowed := if ((s.ai_opt_out_enabled == true) && (s.override_permitted == false)) then false else if ((s.is_public_repo == true) && (s.ai_opt_out_enabled == false)) then true else false
  }

theorem room_tos_github_fixed_disjoint_ai_training_allowed_1_2 (s : RoomTosGithubFixedInput) :
    (((s.ai_opt_out_enabled == true) && (s.override_permitted == false)) && ((s.is_public_repo == true) && (s.ai_opt_out_enabled == false))) = false := by
  grind

theorem room_tos_github_fixed_inv_never_1 (s : RoomTosGithubFixedInput) :
    (((s.ai_opt_out_enabled == true) && (s.override_permitted == false)) && ((room_tos_github_fixed_eval s).ai_training_allowed == true)) = false := by
  grind [room_tos_github_fixed_eval]
```

</details>

---

## 4. Root Invariant (`room-tos-audit-root`)

The broken draft above was rejected as `CONTESTED`, linked to this baseline rule via a `CONTRADICTS` edge, and archived to `STALE` (`salience = 0`) when superseded by its Lean 4-verified patch:

<details>
<summary><strong>Consumer Promise Precedence Rule</strong> — <code>VERIFIED</code> (<code>room-tos-audit-root</code>, 1167ms)</summary>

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

- **Reddit User Agreement** (Sec. 5 vs. Sec. 15) — [`REDDIT_TOS_AUDIT.md`](REDDIT_TOS_AUDIT.md) ([JSON](../json/reddit_tos_audit.json))
- **Zoom Terms of Service** (Sec. 10 vs. Sec. 10.2) — [`ZOOM_TOS_AUDIT.md`](ZOOM_TOS_AUDIT.md) ([JSON](../json/zoom_tos_audit.json))
- **Google Gemini Apps (ToS & Privacy Hub)** (Activity Deletion vs. 3-Year Human Review Retention) — [`GOOGLE_GEMINI_TOS_AUDIT.md`](GOOGLE_GEMINI_TOS_AUDIT.md) ([JSON](../json/google_gemini_tos_audit.json))

## Reproduce Locally

```bash
node scripts/build_tos_audit_example.js
```
