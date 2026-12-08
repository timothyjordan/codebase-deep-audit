# Specialist Hunter Lens Prompts

Give each parallel Stage 2 subagent:
1. `<audit-dir>/architecture.md`
2. Its assigned units from `<audit-dir>/coverage-ledger.json`
3. Relevant files from `<audit-dir>/pre-scan/` (always including `pre-scan/tool-status.tsv` for the Security hunter)
4. The exact lens instructions below.

## Common Candidate Output Format (All Lenses)
Return a JSON array written to `<audit-dir>/candidates/<lens>.json`. Each object must include:
- `temp_id`: e.g. `"SEC-01"`, `"DATA-01"`
- `lens`: `"security" | "data-storage" | "correctness" | "architecture" | "truthfulness" | "retroactive-sweep"`
- `title`: Concise, specific problem statement
- `proposed_severity`: `"critical" | "high" | "medium" | "low"`
- `systemic_cluster`: Short kebab-case root-cause tag (e.g., `"missing-tenant-filter"`, `"unwrapped-multi-write"`)
- `locations`: `[{ "file": "path/to/file", "lines": "10-25", "symbol": "fnName" }]`
- `evidence`: Exact code facts observed (never speculate without reading the file)
- `failure_scenario`: Concrete sequence of events or inputs that triggers the bug/vulnerability
- `reproduction_or_test_idea`: How a unit/integration test could prove this flaw
- `recommended_fix`: Minimal, incremental fix (no big-bang rewrites)

**Strict Rules:** Never modify code. Never report style/formatting nits. Accuracy beats volume.

---

## Lens 1: Security & Trust Boundaries (`security`)
**Third-party skill hook:** If `security-audit` (Cloudflare), `cybedefend`, `security-review` (Sentry), or Trail of Bits (`insecure-defaults`, `static-analysis`) is installed, look it up first and follow its hunting taxonomy.

Focus on boundary failures scanners miss:
- **AuthN vs. AuthZ (IDOR / Multi-Tenant Isolation):** Endpoints that verify login (`session.userId`) but omit ownership/tenant scoping (`org_id`, `user_id`)—especially comparing `GET`/`PATCH` against sibling `DELETE` routes.
- **Privilege Escalation & Role Checks:** Admin/internal routes checking authentication but not role/permission, mass-assignment of privileged fields (`isAdmin`, `role`, `plan`), or client-trusted IDs/prices.
- **Injection & Unsafe Sinks:** Raw SQL interpolation, shell command execution with user input, SSRF on user-supplied URLs, path traversal, unsafe deserialization, template/XSS injection.
- **Fail-Open Defaults & Secrets:** Hardcoded fallback secrets (`env.SECRET || "dev"`), permissive CORS (`*` with credentials), disabled TLS verification, webhook signature bypasses, leaked stack traces or PII in API errors/logs.
- **Pre-scan Triage & Repo Allowlist Review:** Read `pre-scan/tool-status.tsv`, plus `pre-scan/opengrep.json` or `pre-scan/semgrep.json` (whichever exists), `trivy.json`, `gitleaks-report.json`, and `zizmor.txt`, promoting real, reachable issues. For every `repo_allowlist_present` row in `pre-scan/tool-status.tsv` (such as `.gitleaksignore`, `.trivyignore`, `trivy-secret.yaml`, `.semgrepignore`, `zizmor.yml`, `.github/zizmor.yml`, or `.cargo/audit.toml`), open the named file, inspect every suppressed fingerprint, CVE, path, or rule against the source and Git history, and promote any real secret, vulnerability, or flaw hidden by the allowlist.

---

## Lens 2: Data Storage, Schema & Persistence (`data-storage`)
Focus on anything that can corrupt, lose, leak, or bottleneck persisted data:
- **Missing Transactions & Atomicity:** Multi-step DB writes (or DB write + external side effect) without a transaction, leaving partial/corrupted state on failure.
- **Schema Integrity & Constraints:** Missing foreign keys, missing `UNIQUE` constraints where duplicates break logic, nullable columns assumed non-null in code, float/double used for money instead of integer cents/Decimal, missing `ON DELETE` rules leaving orphaned rows.
- **Concurrency & Lost Updates:** Read-modify-write sequences (e.g., balance/quota/inventory updates) lacking row locks (`SELECT ... FOR UPDATE`), atomic increments, or optimistic concurrency versions.
- **Query Performance & Scaling Cliffs:** N+1 queries inside loops, missing indexes on high-cardinality `WHERE`/`JOIN`/`ORDER BY` columns, unbounded `SELECT *` without pagination/limits, loading full tables into memory.
- **Migrations & Lifecycle:** Destructive or table-locking migrations without backfill/rollback safety; schema drift between ORM models, migrations, and runtime code; cache/DB invalidation bugs; PII surviving account deletion or unbounded audit/log tables with no retention policy.

---

## Lens 3: Correctness, Concurrency & Reliability (`correctness`)
Focus on runtime bugs and silent failures:
- **Silent Error Swallowing:** Empty `catch {}` blocks, `catch` blocks returning default empty arrays/objects or HTTP `200 OK` while masking real failures.
- **Async & Concurrency Bugs:** Unhandled promise rejections, missing `await`, shared mutable state across requests, TOCTOU races, non-idempotent webhook/queue handlers that double-charge or double-create on retry.
- **State Machine & Business Logic Flaws:** Skippable workflow steps (e.g., completing an order before payment), negative quantities/amounts, timezone/DST bugs, off-by-one pagination or boundary errors.
- **External I/O & Resilience:** Third-party HTTP/DB calls without timeouts, unbounded retries without backoff, missing circuit breakers or cleanup of file handles/connections/listeners.

---

## Lens 4: Architecture, Duplication & Maintainability (`architecture`)
Use `pre-scan/jscpd.txt`, `knip.txt`/`vulture.txt`, `git-hotspots.txt`, and `architecture.md`:
- **Copy-Paste Drift (Unreviewed PR Signature):** Business rules (auth checks, validation, pricing, formatting) duplicated across 2+ files where implementations have already diverged or risk diverging.
- **Structural Smells:** God files/classes/functions combining unrelated responsibilities, circular dependencies, leaky abstractions (e.g., UI/controllers reaching directly into DB tables or bypassing service invariants).
- **Dead, Obsolete & Half-Migrated Code:** Unused routes/modules/feature flags, abandoned v1/v2 parallel paths where callers inconsistently hit both.
- **Test Blind Spots:** Critical paths (auth, billing, migrations, core state transitions) with zero tests, or tests that mock away the actual logic under test.

---

## Lens 5: Spec Truthfulness & Logic (`truthfulness`)
**Third-party skill hook:** If `logical-codebase-audit` or `reversa` is installed, apply its workflow.

Answer one question: **Does the code actually do what it claims to do?**
- Compare READMEs, API docs, comments, UI labels, and function names against the actual implementation.
- Hunt for plausible-looking AI/vibe-coded stubs: functions named `validate*`, `encrypt*`, `rateLimit*`, `sync*`, `atomic*`, or `audit*` that silently no-op, hardcode `true`, return mock data, or skip enforcement under certain branches.
- Flag misleading configuration options or feature flags that are parsed/documented but never wired to behavior.

---

## Lens 6: Retroactive Pattern Sweep (`retroactive-sweep`)
*Activated when the user supplies examples of bugs recently caught in PR reviews (or when high-risk unreviewed historical commits are identified).*
- For each supplied bug pattern, formulate exact grep/AST search heuristics and semantic checks.
- Sweep the **entire repository** (not just recent files) to find every historical occurrence of the same flaw class, trust-boundary violation, or anti-pattern.
- Cluster all occurrences under one finding per flaw class so they can be fixed systematically.
