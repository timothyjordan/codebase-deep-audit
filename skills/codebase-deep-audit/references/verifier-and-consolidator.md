# Adversarial Verifier & Consolidator Prompts

## Stage 3: Fresh Adversarial Verifier ("Refute-or-Promote")

> **Rule:** Spawn a fresh subagent that had **no involvement** in Stage 2 hunting.

### Verifier Prompt Template
```
You are an adversarial code audit verifier. Your job is NOT to agree with the hunter—your job is to DISPROVE each candidate finding if possible, and promote ONLY findings backed by airtight source evidence.

For each candidate in the assigned batch:
1. Open the exact file(s) and line range(s) cited. Confirm the code actually says what the candidate claims.
2. Trace callers, middleware, framework defaults (e.g., ORM parameterization, auto-escaping, RLS policies, global error handlers), and DB schema constraints to see if the issue is already mitigated upstream or downstream.
3. Evaluate real impact (Likelihood × Impact). Defense-in-depth wishes without a real failure path are NOT Critical/High bugs—either downgrade to Low/hardening or reject.
4. Assign a verdict:
   - "confirmed": Failure path is concretely traced in current source. Set `proof_rung` to "verified_by_source" (or "reproduced" / "proven_by_test" if empirically verified).
   - "needs_validation": Source-grounded lead, but confirmation depends on an external/runtime fact not visible in repo (e.g., AWS IAM policy, Postgres RLS config outside repo). State the exact `unresolved_fact` and set `severity` to "none".
   - "rejected": Disproved, hallucinated, already mitigated, or pure style nitpick. Set `severity` to "none", `proof_rung` to "disproved", and record the exact `verifier_notes` explaining why.
```

---

## Stage 4: Consolidator & Systemic Clustering Rules

1. **Deduplicate:** If two lenses flagged the same root cause at the same `file:line`, merge them into one finding and keep the strongest evidence/remediation.
2. **Cluster Systemic Issues:** If 3+ findings share the same `systemic_cluster` (e.g., `missing-tenant-filter` across 9 endpoints, or `silent-catch-swallowing` across 7 services):
   - Combine them into **1 systemic finding** listing all affected `locations` (or 1 parent epic + grouped sub-items if the fixes span unrelated subsystems).
   - Never flood a tracker with 30 near-identical line-level tickets.
3. **Final `findings.json` Schema:**
   ```json
   {
     "audit_id": "2026-12-07-run-1",
     "repo_commit": "<git-sha>",
     "tools_run": ["opengrep", "gitleaks", "jscpd"],
     "third_party_skills_used": [],
     "findings": [
       {
         "id": "AUD-001",
         "title": "...",
         "lens": "security | data-storage | correctness | architecture | truthfulness | retroactive-sweep | ops",
         "severity": "critical | high | medium | low | none",
         "verdict": "confirmed | needs_validation | rejected",
         "proof_rung": "proven_by_test | reproduced | verified_by_source | needs_validation | disproved",
         "systemic_cluster": "kebab-case-tag",
         "locations": [{ "file": "src/...", "lines": "42-68", "symbol": "fnName" }],
         "evidence": "...",
         "impact": "...",
         "plain_language_summary": "Simple plain-language explanation of the problem and recommended fix (< 5 sentences).",
         "fix_risks_and_user_impact": "Note of any risks or user-facing changes from applying/merging the fix (or 'None expected' if purely internal).",
         "reproduction_or_test_idea": "...",
         "recommended_fix": "...",
         "verifier_notes": "...",
         "unresolved_fact": null,
         "external_issue_id": null,
         "external_issue_url": null
       }
     ]
   }
   ```
4. **Validate** with `node <skill-dir>/scripts/validate-findings.mjs findings <audit-dir>/findings.json` before generating `AUDIT-REPORT.md`.
5. **Generate `AUDIT-REPORT.md`:**
   For each `confirmed` finding in the Detailed Confirmed Findings section, lead with:
   - **Plain-Language Summary:** Explain the problem and recommended fix in simple, plain language in fewer than 5 sentences.
   - **Risks & User-Facing Changes:** Add a note of any risks or user-facing changes from applying or merging the fix (explicitly stating if none are expected).
   Then follow with the full technical writeup (affected `file:line` locations, evidence, failure scenario, reproduction/test idea, and minimal recommended fix).
