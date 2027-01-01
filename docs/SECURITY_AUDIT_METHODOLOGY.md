# Defensive Static Security Auditing Methodology

This document describes Penny's **general, reusable defensive workflow** for auditing CI/CD configurations, permission boundaries, and software architecture using formal verification and read-only static inspection.

> **Responsible Disclosure Policy:** All audits run strictly locally in read-only mode against public source files — zero live requests, comments, pull requests, or workflow triggers are sent against external repositories. Any verified issue discovered through this methodology is reported **privately** to maintainers first and is never published until after a fix is shipped.

---

## 1. Two-Layer Separation (Avoiding "Trash In, Trash Out")

Instead of asking a language model to eyeball a huge codebase in one prompt and guess whether something looks wrong, Penny separates every audit into two distinct layers:

1. **Observed Reality (`Room A` — "What IS"):** Lossless local ingestion of the actual workflow YAML, scripts, and policy boundaries — preserving flaws and contradictions verbatim.
2. **Domain Rules (`Room B` — "What Must NEVER Happen"):** Deterministic rules encoded as Formal STE / Lean 4 theorems and Investigator Domain Lenses (`code-architecture`, `security-4-slot`, or custom rules).

Comparing Layer 1 against Layer 2 mechanically flags mismatches without relying on LLM guesswork.

---

## 2. The 4-Slot Security Lens (`security-4-slot`)

Every externally reachable job or helper function is checked against four plain-English questions:

| Slot | Question | What Good Looks Like |
| --- | --- | --- |
| **1. Who** | Can an unprivileged stranger trigger this? | Maintainer-only / scheduled triggers, or explicit `author_association` / collaborator checks. |
| **2. Power** | What permissions or secrets does it hold? | Least-privilege `contents: read`, scoped short-lived tokens revoked in `finally {}`, no unused write scopes. |
| **3. Authorization** | Is there a **fail-closed** gate before sensitive steps? | Missing permissions abort with non-zero exit code / explicit deny — never silent `return` (exit `0`). |
| **4. Cleanliness** | Does untrusted input cross a dangerous boundary? | No untrusted checkout + build/exec, no raw `${{ github.event... }}` shell injection, strict allowlists on LLM-returned actions/labels. |

---

## 3. Lean 4.37.0 Trust-Boundary Gate & 4-State Investigator

Penny compiles deterministic rules into **Lean 4.37.0** proofs (`exit_code: 0`, zero `sorry`/`admit`) and classifies each inspected component into explicit states:

- **Per-Job Supply-Chain Gate:** `criticalSupplyChainRisk`, `needsReview`, or `safe`.
- **Investigator Domain Lens Verdict (`evalInvestigatorLens`):**
  - `contradictionAnomaly` — active behavior violates an explicit rule.
  - `missingElementGap` — risky anchor is present, required safety control is absent.
  - `verifiedSupports` — anchor and required guardrail are both confirmed (with negation-aware matching and strict word boundaries for short terms `<= 4` chars).
  - `notApplicable` — rule does not apply to this component.

---

## 4. Source-Level Verification Step (Filtering False Positives)

Automated static flags are **leads, not bugs**. Every flagged job is verified manually before logging:

1. Open the exact YAML workflow and any pinned external action or called helper script.
2. Check whether the called script enforces a strict allowlist, token revocation, or fail-closed org check that the outer YAML didn't show.
3. Classify honestly into one of three buckets:
   - **Verified Candidate** — confirmed real gap with exact commit hash, file/line citations, honest caveats, and a minimal defensive patch.
   - **Hardening Note** — defense-in-depth improvement without a realistic unprivileged bypass.
   - **Cleared** — properly gated or safe by design (kept in the audit log so false positives aren't re-reported).

---

## 5. Run the Built-In Investigator Yourself (Read-Only)

You can run Penny's Investigator locally on the bundled self-model with zero API keys or network access:

```bash
node scripts/penny_investigator.js --input examples/json/penny_self_model.json --lens code-architecture
node scripts/penny_investigator.js --input examples/json/penny_self_model.json --lens security-4-slot
```
