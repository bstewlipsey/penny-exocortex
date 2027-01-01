# Zoom Terms of Service — Formal Audit (`proj-tos-zoom`)

**Sec. 10 vs. Sec. 10.2: "Service-Generated Data" ML Loophole** — A standalone **Penny (Exocortex V3.6)** audit catching a real clause conflict/loophole with an exact counterexample witness, then proving the patched clause in real Lean 4.

> **Disclaimer:** This is a **formal logic / specification analysis** of published Terms of Service clauses (showing where two plain-English rules collide mathematically when reduced to boolean contracts). It is **not legal advice**. Always read the official linked policy directly.

- **Raw JSON state:** [`zoom_tos_audit.json`](../json/zoom_tos_audit.json)
- **Official Policy:** [https://www.zoom.com/en/trust/terms/](https://www.zoom.com/en/trust/terms/)
- **Rooms:** **3** total (**1** broken draft rejected as `CONTESTED` → automatically archived to `STALE` via `SUPERSEDES`, **2** `VERIFIED_COLLAPSED` Lean 4 proofs)
- **Web Edges:** **4** typed links (`DERIVED_FROM`, `CONTRADICTS`, `SUPERSEDES`)
- **Verified with:** Lean (version 4.37.0, x86_64-w64-windows-gnu, commit 8ace68f13a4e75a6379035dc8cb6366221ca8c1d, Release) (`exit_code: 0`, zero `sorry`/`admit`)
- **Generator script:** [`scripts/build_tos_audit_example.js`](../../scripts/build_tos_audit_example.js)

---

## 1. Audit Summary

| Official Policy & Clauses | Published Conflict | Penny Error Code | Exact Counterexample Witness | Patched Lean 4 Room |
| --- | --- | --- | --- | --- |
| **Zoom Terms of Service** (Sec. 10 vs. Sec. 10.2) | "Service-Generated Data" ML Loophole | `ERR_STE_INVARIANT_VIOLATION` | `{"contains_call_interaction_data":true,"classified_service_generated":true,"user_ai_consent":false}` | `room-tos-zoom-fixed` |

- **The Promise:** Section 10 states Zoom does not use audio, video, chat, screen sharing, attachments, or other communications-like Customer Content to train Zoom or third-party AI models without authorization.
- **The Clash / Loophole:** Section 10.2 defines "Service-Generated Data" (telemetry, metadata, interaction logs, and diagnostic data generated from using those calls and chats) as Zoom's own property, usable for machine learning and product improvement without separate AI consent.
- **Why It Breaks:** No rule stops call interaction data from entering ML training when it is reclassified as "Service-Generated Data"—leaving an unguarded path that violates the `NEVER` consent invariant.
- **V3.7 Causal Relatedness to Root (`room-tos-audit-root`):** **37%** (Sym: 13% · Pipe: 70% · TF-IDF: 29% · shared pipe: `override_permitted`)
- **Origin Verbatim Receipt:** *"Section 10 states Zoom does not use audio, video, chat, screen sharing, attachments, or other communications-like Customer Content to train Zoom or third-party AI models without authorization. Reconciled patch: Restricts consent-free ML training strictly to non-content infrastructure diagnostics, protecting all call interaction data."*

---

## 2. What Penny Catches (`room-tos-zoom-broken` — rejected as `CONTESTED`, archived `STALE`)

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

---

## 3. How to Fix It (`room-tos-zoom-fixed` — `VERIFIED_COLLAPSED`)

- **Patch applied (modeled & proved below):** Carve out any data derived from call/chat interactions from consent-free ML training in Sec. 10.2 (`FORBID ml_training_allowed WHEN contains_call_interaction_data IS true AND user_ai_consent IS false`).
- **Preserves legitimate ops:** Pure non-content infrastructure telemetry (`contains_call_interaction_data = false`, e.g., packet loss, uptime, crash codes) remains usable for reliability diagnostics and ML without hurting user privacy.

**Patched Formal STE:**
```text
INPUT contains_call_interaction_data : Bool
INPUT classified_service_generated : Bool
INPUT user_ai_consent : Bool
INPUT override_permitted : Bool
OUTPUT ml_training_allowed : Bool DEFAULT false
FORBID ml_training_allowed WHEN contains_call_interaction_data IS true AND user_ai_consent IS false AND override_permitted IS false
WHEN classified_service_generated IS true AND contains_call_interaction_data IS false THEN ml_training_allowed MUST BE true
WHEN contains_call_interaction_data IS true AND user_ai_consent IS true THEN ml_training_allowed MUST BE true
NEVER contains_call_interaction_data IS true AND user_ai_consent IS false AND override_permitted IS false AND ml_training_allowed IS true
```

<details>
<summary><strong>View Compiled Lean 4 Proof</strong> (<code>Lean (version 4.37.0, x86_64-w64-windows-gnu, commit 8ace68f13a4e75a6379035dc8cb6366221ca8c1d, Release)</code>, <code>exit_code: 0</code>, 4104ms, zero <code>sorry</code>)</summary>

```lean
-- Compiled deterministically from Formal STE (hash: 41f959de697b15a3)
structure RoomTosZoomFixedInput where
  contains_call_interaction_data : Bool
  classified_service_generated : Bool
  user_ai_consent : Bool
  override_permitted : Bool
deriving DecidableEq, Repr

structure RoomTosZoomFixedOutput where
  ml_training_allowed : Bool
deriving DecidableEq, Repr

def room_tos_zoom_fixed_eval (s : RoomTosZoomFixedInput) : RoomTosZoomFixedOutput :=
  {
  ml_training_allowed := if (((s.contains_call_interaction_data == true) && (s.user_ai_consent == false)) && (s.override_permitted == false)) then false else if ((s.classified_service_generated == true) && (s.contains_call_interaction_data == false)) then true else if ((s.contains_call_interaction_data == true) && (s.user_ai_consent == true)) then true else false
  }

theorem room_tos_zoom_fixed_disjoint_ml_training_allowed_1_2 (s : RoomTosZoomFixedInput) :
    ((((s.contains_call_interaction_data == true) && (s.user_ai_consent == false)) && (s.override_permitted == false)) && ((s.classified_service_generated == true) && (s.contains_call_interaction_data == false))) = false := by
  grind

theorem room_tos_zoom_fixed_disjoint_ml_training_allowed_1_3 (s : RoomTosZoomFixedInput) :
    ((((s.contains_call_interaction_data == true) && (s.user_ai_consent == false)) && (s.override_permitted == false)) && ((s.contains_call_interaction_data == true) && (s.user_ai_consent == true))) = false := by
  grind

theorem room_tos_zoom_fixed_inv_never_1 (s : RoomTosZoomFixedInput) :
    ((((s.contains_call_interaction_data == true) && (s.user_ai_consent == false)) && (s.override_permitted == false)) && ((room_tos_zoom_fixed_eval s).ml_training_allowed == true)) = false := by
  grind [room_tos_zoom_fixed_eval]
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
- **Google Gemini Apps (ToS & Privacy Hub)** (Activity Deletion vs. 3-Year Human Review Retention) — [`GOOGLE_GEMINI_TOS_AUDIT.md`](GOOGLE_GEMINI_TOS_AUDIT.md) ([JSON](../json/google_gemini_tos_audit.json))

## Reproduce Locally

```bash
node scripts/build_tos_audit_example.js
```
