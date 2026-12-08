# Deep Research: Evaluating Existing, Unreviewed Codebases at Scale

> **Scenario:** A repository with a history of unreviewed PRs (including agentic/AI-assisted or duplicated code) where newly adopted code review consistently surfaces bugs. You cannot rewind Git history to re-review every PR, so you need a repeatable, high-signal way to audit the *entire* existing codebase—covering security, bugs, architecture, design trade-offs, and data storage—and pipe the results into **Linear** for triage and remediation in separate sessions.

---

## 1. Executive Summary & Core Research Findings

Auditing an existing repository holistically is fundamentally different from reviewing a PR diff. Recent 2025–2026 research and production harnesses (Cloudflare, Trail of Bits, Anthropic, CybeDefend, and the *Refute-or-Promote* multi-agent study) converge on five key lessons:

1. **Single-pass LLM reviews fail at codebase scale.** A single prompt asking an agent to "review the whole repo for bugs, security, and architecture" suffers from *plausibility bias* (LLMs are rewarded for sounding thorough, causing false-positive floods), *attention dilution* across large contexts, and low recall. Cloudflare's benchmarks on its own multi-phase harness showed that **a single run finds roughly ~50% of the vulnerabilities** that additive multi-run sweeps uncover.
2. **Deterministic scanners must run *before* LLMs.** Pattern scanners (Opengrep/Semgrep, CodeQL, Gitleaks, Trivy, Knip, jscpd) find known CVEs, secrets, dead code, and copy-paste clones in seconds with near-zero cost. Feeding their output into the LLM lets the model spend its reasoning budget on what scanners cannot see: **broken authorization, cross-tenant data leaks, flawed business logic, bad schema/transaction design, and architectural drift**.
3. **The agent that finds an issue must never be the agent that confirms it.** The highest-leverage false-positive filter is **adversarial verification** (a fresh-context challenger agent tasked with *disproving* each candidate finding) combined with **empirical proof** (running a reproducer or failing unit test).
4. **Prevent Linear backlog explosion via systemic clustering and a human gate.** Dumping 150 raw LLM findings directly into Linear creates "cry-wolf" fatigue. Findings should first land in a schema-validated `findings.json` + Markdown summary, get **clustered by root cause** (e.g., 1 parent epic + child issues, or 1 systemic issue listing all 12 affected endpoints), and pass a quick human approval gate before batch-filing to Linear.
5. **Turn recent PR review findings into retroactive sweeps.** Every bug you've recently caught in PR reviews is a *prior* for what lurks in older unreviewed code. Using those patterns to seed a "retroactive sweep" ("fix the disease, not the symptom") yields the highest immediate ROI.

---

## 2. Taxonomy of Codebase Evaluation Methods

There is no single silver-bullet method. Production-grade codebase audits layer **six complementary methods**:

```mermaid
flowchart TD
    A["Stage 0: Deterministic Pre-Scan\n(SAST, SCA, Secrets, Clones, Git Hotspots)"] --> B["Stage 1: Recon & Coverage Ledger\n(Architecture Map + Module Partitioning)"]
    B --> C1["Lens 1: Security & Trust Boundaries"]
    B --> C2["Lens 2: Correctness & Concurrency"]
    B --> C3["Lens 3: Data Storage & Schema"]
    B --> C4["Lens 4: Architecture & Design Debt"]
    B --> C5["Lens 5: Spec Truthfulness & Logic"]
    C1 & C2 & C3 & C4 & C5 --> D["Stage 2: Adversarial Verifier\n(Fresh Context Refute-or-Promote + PoC Tests)"]
    D --> E["Stage 3: Deduplicate & Cluster\n(findings.json + Human Gate)"]
    E --> F["Stage 4: Batch-File to Linear\n(Epics + Scoped Issues in Triage)"]
    F --> G["Stage 5: Separate Fix Chats\n(1 Issue -> Failing Test -> Fix -> PR)"]
```

### Method 1: Deterministic Static Analysis & Code Forensics (The Floor)
Run fast, deterministic tools first and save their outputs (ideally SARIF/JSON) as context for the AI audit:
* **SAST / Pattern Bugs:** [Opengrep](https://github.com/opengrep/opengrep) / Semgrep, CodeQL
* **Dependencies & Containers (SCA):** Trivy, `npm audit` / `pip-audit` / `cargo audit`
* **Secrets & CI/CD:** Gitleaks, zizmor (GitHub Actions security)
* **Duplication & Dead Code (critical for unreviewed/AI repos):** `jscpd` (copy-paste detector), `knip` (unused TS/JS files, exports, deps), `vulture` (Python dead code), SonarQube / Ruff / Biome
* **Git Forensics (Hotspot Analysis):** Identify files with the highest **churn × complexity** (`git log --format=format: --name-only | sort | uniq -c | sort -rn`) and files touched in the unreviewed PR window. High-churn files disproportionately harbor bugs and architectural decay.

### Method 2: Coverage-Led Multi-Phase Auditing (The Cloudflare Pattern)
Instead of letting an agent wander randomly through files, enforce a **Coverage Ledger**:
1. **Reconnaissance:** Generate `architecture.md` (entry points, trust boundaries, data stores, external calls) and `coverage-ledger.json` (an explicit manifest of every module/unit to audit).
2. **Partitioned Hunting:** Assign isolated subagents to specific ledger units so no file is skipped and context windows stay sharp.
3. **Coverage Critic:** A separate pass inspects the ledger for unexamined surfaces or shallow reviews.
4. **Additive Re-runs:** Subsequent runs read the prior ledger to target gaps and newly changed code rather than starting from scratch.

### Method 3: Adversarial "Refute-or-Promote" Verification
Drawn from [Cloudflare's `security-audit-skill`](https://github.com/cloudflare/security-audit-skill) and the 2026 paper [*Refute-or-Promote: Adversarial Stage-Gated Multi-Agent Review*](https://arxiv.org/pdf/2604.19049):
* Every candidate finding is handed to a **fresh verifier agent** (ideally a different model or clean context) with an explicit **kill mandate**: try to disprove the claim by tracing callers, framework protections, and runtime invariants.
* Findings are classified on **Four Rungs of Proof** (from CybeDefend's 2026 taxonomy):
  1. *Reported* — model claim (lowest trust; never auto-file as High/Critical).
  2. *Adversarially Verified* — survived a fresh challenger agent's refutation attempt.
  3. *Reproduced* — demonstrated empirically in a sandbox/CLI run.
  4. *Failing Test* — proven by a concrete test in the repo's own test suite (highest trust; doubles as a regression guard once fixed).
* Unprovable leads are tagged `needs_validation` with the exact unresolved question—never inflated into confirmed bugs.

### Method 4: Domain-Specialized Parallel Lenses
Do **not** mix security, data modeling, and readability in one prompt. Models exhibit far higher recall when each subagent wears one focused hat:

| Audit Lens | Primary Questions Answered | Key Artifacts Examined |
| :--- | :--- | :--- |
| **1. Security & Trust Boundaries** | Can User A access User B's data (IDOR)? Missing authz on sibling routes? Injection, SSRF, fail-open defaults, leaked stack traces? | Routes, middleware, auth guards, serializers, env/config |
| **2. Correctness & Reliability** | Race conditions (TOCTOU), unhandled promise/error paths, silent `catch {}` swallowing, non-idempotent retries, off-by-one/timezone/float-money bugs? | Core business logic, async workers, webhooks, state transitions |
| **3. Data Storage & Persistence** | Missing DB transactions for multi-step writes? Missing foreign keys/unique constraints/indexes? N+1 queries? Destructive or non-reversible migrations? Unbounded table growth, PII/deletion lifecycle, cache/DB desync? | Schemas, ORM models, migrations, raw SQL, Redis/blob usage |
| **4. Architecture & Maintainability** | God modules, circular dependencies, leaky abstractions, copy-pasted/divergent logic across PRs, dead/placeholder code, inconsistent patterns? | Directory graph, imports, shared utils, service boundaries |
| **5. Truthfulness & Spec Alignment** | Does the code actually do what comments, UI labels, API contracts, and READMEs claim (e.g., "atomic", "real-time", "encrypted", "audited")? | Docs/comments vs. actual implementation |
| **6. Ops, Supply Chain & Tests** | Missing timeouts on external HTTP calls, unvalidated env vars, hallucinated/unmaintained packages, mocked-out tests that test nothing? | `package.json`/lockfiles, Docker/CI, HTTP clients, test suite |

### Method 5: Retroactive Pattern Sweeps (Seeded by Your Recent Reviews)
Since you have already started finding issues in recent PR reviews:
1. Extract a list of **anti-pattern signatures** from the bugs you recently caught (e.g., *"forgot tenant ID filter in query"*, *"non-atomic balance update"*, *"swallowed error returning 200 OK"*).
2. Run a dedicated **Retroactive Sweep** across the entire codebase specifically hunting for every historical occurrence of those exact classes of flaws.
3. Also review `git log` for the unreviewed date range to identify large, high-risk merged PRs (e.g., PRs touching auth, billing, migrations, or core state) and run a targeted **differential review** on those commits.

### Method 6: Full-Context Single-Pass (1M-Token Window)
For repositories under ~50k–100k LOC, loading the repo (minus lockfiles/assets) into a 1M-context session is uniquely strong at **cross-module architectural review** (spotting duplicated subsystems, inconsistent data models, or conflicting conventions across distant folders). However, it should still be paired with Method 3 (adversarial verification) before filing issues.

---

## 3. What Actually Breaks in Unreviewed & AI-Assisted Codebases

Research into unreviewed and AI-generated repositories (GitClear 2025, Cubic/Critique/VibeEval 2026) highlights recurring failure modes your audit prompts should explicitly target:

* **Authentication without Authorization (IDOR / Multi-tenant leaks):** The route checks `if (!session)` (who you are) but omits `WHERE org_id = session.orgId` (what you own)—especially on `GET` or `PATCH` endpoints when `DELETE` has the check.
* **Duplicated & Divergent Logic ("Copy-Paste Drift"):** Unreviewed PRs frequently re-implement helpers (validation, date formatting, pricing, permission checks) slightly differently in 3 places; fixing a bug in one leaves the other two broken.
* **Data Storage & Transaction Anti-Patterns:**
  * Multi-table writes without a database transaction (leaving partial/corrupted state on error).
  * Missing unique constraints or optimistic locking, causing duplicate records under concurrent requests.
  * Schema-as-JSON-blob dumping ground where relational integrity or indexes are needed.
  * N+1 queries inside loops and unbounded `SELECT *` without pagination.
  * Missing cascade/soft-delete consistency (orphaned records or PII surviving account deletion).
* **Silent Error Swallowing & Optimistic Fallbacks:** `try { ... } catch (e) { console.log(e); return []; }`—code looks clean and "never crashes," while silently corrupting state or hiding failures.
* **Plausible Stubs & "Lying" Code:** Functions, feature flags, or retry/rate-limit wrappers that look implemented on the surface but short-circuit, hardcode defaults, or silently no-op.
* **Fail-Open Configuration & Missing External Guardrails:** Missing timeouts/circuit breakers on third-party API calls, permissive CORS/RLS defaults, or hardcoded fallback secrets (`process.env.JWT_SECRET || "dev-secret"`).

---

## 4. Curated Catalog: Existing Agent Skills & Prompt Templates

These are real, open-source, battle-tested **Agent Skills (`SKILL.md`)** and **Prompt Templates** you can install or adapt today.

### Comparison Matrix

| Resource | Maintainer / License | Scope | Runs Scanners? | False-Positive Control | Best Use in Your Workflow |
| :--- | :--- | :--- | :---: | :--- | :--- |
| **[`cloudflare/security-audit-skill`](https://github.com/cloudflare/security-audit-skill)** | Cloudflare (MIT) | Full-repo security + data isolation & lifecycle (12 domain guides) | No | **6-phase pipeline**: coverage ledger + independent adversarial verifier + JSON schema validator | **Gold standard architecture** to model your entire audit harness on (and use directly for the Security & Data-Isolation lens). |
| **[`trailofbits/skills`](https://github.com/trailofbits/skills)** | Trail of Bits (CC BY-SA 4.0) | 47 plugins: `static-analysis`, `differential-review`, `insecure-defaults`, `supply-chain-risk-auditor`, `fp-check` | **Yes** (CodeQL, Semgrep) | `fp-check` builds unit-test PoCs; `insecure-defaults` uses a refuting verifier | Best for **combining real SAST + PoC verification** and running retroactive `differential-review` on risky historical commits. |
| **[`CybeDefend/cybedefend`](https://www.cybedefend.com/en/blog/security-audit-skills-for-coding-agents)** | CybeDefend (Open Source) | Full-repo AppSec + business logic + multi-tenant flaws | **Yes** (Opengrep, Trivy, Gitleaks, zizmor) | Proves each AI finding with a **failing exploit test** in your suite | Best one-command **scanner + business-logic + test-proof** security pass. |
| **[`getsentry/skills` (`security-review`)](https://www.cybedefend.com/en/blog/security-audit-skills-for-coding-agents)** | Sentry (Apache-2.0) | Codebase-aware security review | No | Framework-aware false-positive suppression + separate "Needs Verification" bucket | Strong reference guides for avoiding noisy framework false positives (ORM parameterization, auto-escaping). |
| **[`PostHog/posthog` (`security-audit`)](https://www.cybedefend.com/en/blog/security-audit-skills-for-coding-agents)** | PostHog (MIT) | Threat-model-first security audit | No | Requires concrete exploit request + local reproducer test | Great template for enforcing "no reproducer, no confirmed bug." |
| **[`anthropics/claude-code-security-review`](https://github.com/anthropics/claude-code-security-review)** | Anthropic (MIT) | PR/branch diff security review | No | `>80%` exploitability bar + parallel sub-task FP filter (drops `<8/10`) | Good for **ongoing PRs going forward**, not whole-repo retroactive audits. |
| **[`kevinpatrickrobbins/codebase-audit`](https://github.com/kevinpatrickrobbins/codebase-audit)** | Community | **27-module holistic audit**: security, deps, devops, architecture, performance, compliance, UX | Optional | Evidence-and-inference protocol (file-based proof required) | Closest off-the-shelf **all-dimensions playbook** (not just security). |
| **[`LadsonDavid/Logical-codebase-audit-skill`](https://github.com/LadsonDavid/Logical-codebase-audit-skill)** | Community | 12-phase truthfulness & logic audit ("does code match claims?") | No (uses `grep`/`git log`) | Pure code-evidence verification | Unique lens for catching **stubbed, half-wired, or misleading AI code**. |
| **[`shauryagangrade/awesome-ai-prompts` (`codebase-audit-prompt.md`)](https://github.com/shauryagangrade/awesome-ai-prompts/blob/main/code-review/codebase-audit-prompt.md)** | Community | **Architecture, modularity, smells, tech debt** (14-dimension 0–10 scorecard) | No | Strictly read-only; requires `file:line` or measured evidence for every claim | Excellent **architecture & structural debt** prompt template. |
| **[`markoverano/codebase-review-prompts`](https://github.com/markoverano/codebase-review-prompts/blob/main/codebase-code-review-prompt.md)** | Community | **Performance, N+1/DB, cognitive load, code smells, best practices** | No | Structured severity + concrete snippet + fix template | Great **performance, DB query & maintainability** prompt template. |
| **[`sandeco/reversa`](https://github.com/sandeco/reversa)** | Community | Legacy / vibe-coded repo -> extracted specs & module contracts | No | Traceable code-to-spec extraction | Useful **before** refactoring so fixing agents know what invariants they must not break. |

> [!TIP]
> **Notice the gap in the ecosystem:** Security audit skills are very mature (Cloudflare, Trail of Bits, CybeDefend), while **Data Storage / Schema** and **Holistic Architecture + Linear Pipeline** skills are mostly standalone prompts. Combining Cloudflare's *multi-phase coverage-ledger + adversarial verifier* engine with domain checklists for **Data Storage, Correctness, and Architecture** gives you the best of all worlds.

---

## 5. Recommended End-to-End Workflow: Audit → Linear → Triage & Fix

To make this something you can **set in motion** and cleanly hand off to Linear without polluting your issue tracker, use a **5-stage pipeline**:

### Stage 0: Pre-Scan & Baseline (5 minutes, Deterministic)
Run fast local tools and save outputs to a scratch directory (e.g., `.audit/pre-scan/`):
* Git hotspots (top 30 churned files + list of PRs/commits from the unreviewed era)
* Static analysis / linter / typecheck / dead-code (`knip` / `vulture`) / clone detection (`jscpd`)
* Dependency & secret scans (`trivy fs .`, `gitleaks detect`, `opengrep`)

### Stage 1: Recon & Coverage Ledger (1 Agent)
Produce two files in `.audit/`:
* `architecture.md`: Tech stack, entry points, auth boundaries, data stores/schemas, background jobs, external integrations.
* `coverage-ledger.json`: Partition the repository into logical units (e.g., `auth`, `billing`, `api-routes`, `db-schema-migrations`, `workers`, `frontend-state`) so parallel reviewers have disjoint, complete coverage.

### Stage 2: Parallel Multi-Lens Audit + Adversarial Verification
Spawn isolated specialist reviewers (one per lens, or sharded by module):
1. **Security & Trust Boundary Auditor** (modeled on Cloudflare `security-audit-skill`)
2. **Data Storage, Schema & Query Auditor** (migrations, transactions, constraints, indexes, N+1, retention/PII)
3. **Correctness, Concurrency & Error-Handling Auditor** (race conditions, silent catches, state machines, edge cases)
4. **Architecture, Duplication & Maintainability Auditor** (god modules, leaky boundaries, copy-paste drift, dead code)
5. **Retroactive Pattern Sweeper** (seeded with the exact bugs you already caught in recent PR reviews)

Then run a **Fresh Verifier Pass** over all candidate findings:
* Must verify every `file:line` citation exists and accurately describes the code.
* Must try to **disprove** the finding (checking callers, middleware, framework defaults, DB constraints).
* Assigns `verdict`: `confirmed` | `needs_validation` | `rejected`.
* Drops `rejected` items; separates `needs_validation` so they don't clog high-priority Linear queues.

### Stage 3: Deduplicate, Cluster & Human Gate (Crucial!)
Before touching Linear, run a **Consolidator** step that:
* Merges duplicate findings discovered by multiple lenses.
* **Clusters systemic issues** so you don't create 40 tiny tickets for the same mistake (e.g., *"Missing `org_id` tenant filter in 9 API handlers"* becomes **1 issue or 1 parent epic**, not 9 separate noisy tickets).
* Outputs:
  * `.audit/findings.json` (machine-readable, schema-validated)
  * `.audit/EXECUTIVE-SUMMARY.md` (table of proposed Linear Epics & Issues with severity, confidence, and estimated blast radius)
* **Human Gate:** You skim the summary table (takes 3–5 minutes), strike out anything out of scope or accepted tech debt, and say *"File approved findings to Linear."*

### Stage 4: Batch-File to Linear
Using your `linear` CLI connector:
1. Create a dedicated **Linear Project** (or Parent Epics per audit lens, e.g., `[Audit] Security & AuthZ`, `[Audit] Data Storage & Schema`, `[Audit] Core Bugs & Reliability`, `[Audit] Architecture & Cleanup`).
2. Create child issues linked via `--parent <EPIC-ID>` in the **`Triage`** or **`Todo`** state so they stay cleanly separated from active feature work.
3. Every Linear issue description should be **self-contained for a future fixing chat**:
   * Exact `file:line` links and affected symbols
   * Evidence / failure scenario (how it breaks or is exploited)
   * Root cause & systemic scope (other files with the same pattern)
   * Concrete, minimal recommended fix + **verification criteria** (the test to write to prove the bug and verify the fix).

### Stage 5: Triage & Fix in Separate Chats
In a fresh chat session, you can simply tell the agent:
> *"Pull the highest-priority `Todo` issues from Linear project `Codebase Audit` (start with Security & Data Integrity). For each issue: move it to `In Progress`, write a failing test that reproduces the issue first, implement the minimal fix, run the test suite, open a PR referencing the Linear ID, and move the issue to `In Review`."*

---

## 6. Ready-to-Use Templates & Shipped Skill Reference

> [!NOTE]
> The templates below were the initial research drafts that seeded the shipped skill in this repository. For live execution, use the authoritative bundled files:
> - **Skill orchestrator:** [`skills/codebase-deep-audit/SKILL.md`](../skills/codebase-deep-audit/SKILL.md)
> - **Canonical `findings.json` schema & validator:** [`skills/codebase-deep-audit/references/verifier-and-consolidator.md`](../skills/codebase-deep-audit/references/verifier-and-consolidator.md) and [`skills/codebase-deep-audit/scripts/validate-findings.mjs`](../skills/codebase-deep-audit/scripts/validate-findings.mjs)
> - **Tracker-agnostic filing adapters:** [`skills/codebase-deep-audit/references/issue-filing-adapters.md`](../skills/codebase-deep-audit/references/issue-filing-adapters.md)

### A. Canonical `findings.json` Schema (Validated by `validate-findings.mjs`)

```json
{
  "audit_id": "2026-12-07-full-audit",
  "repo_commit": "<git-sha>",
  "tools_run": ["opengrep", "gitleaks", "jscpd"],
  "third_party_skills_used": [],
  "findings": [
    {
      "id": "AUD-001",
      "title": "Missing tenant ownership check on invoice export endpoints",
      "lens": "security | data-storage | correctness | architecture | truthfulness | retroactive-sweep | ops",
      "severity": "critical | high | medium | low | none",
      "verdict": "confirmed | needs_validation | rejected",
      "proof_rung": "proven_by_test | reproduced | verified_by_source | needs_validation | disproved",
      "systemic_cluster": "authz-tenant-isolation",
      "locations": [
        { "file": "src/api/invoices/export.ts", "lines": "42-68", "symbol": "exportInvoiceHandler" }
      ],
      "evidence": "Handler authenticates session.userId but queries Invoice by req.params.id without filtering by session.orgId.",
      "impact": "Any authenticated user can download another organization's invoices by guessing or iterating IDs.",
      "reproduction_or_test_idea": "Call GET /api/invoices/:orgBInvoiceId with User A's token; assert HTTP 403/404 (currently returns 200).",
      "recommended_fix": "Scope query by { id, orgId: session.orgId } and extract a shared requireTenantResource() guard.",
      "verifier_notes": "Checked middleware in src/middleware/auth.ts:12-30; only validates JWT signature, no org-level RLS in DB.",
      "unresolved_fact": null,
      "external_issue_id": null,
      "external_issue_url": null
    }
  ]
}
```

### B. Initial Research Draft: Master Codebase Audit Prompt

*(Historical research draft — use [`skills/codebase-deep-audit/SKILL.md`](../skills/codebase-deep-audit/SKILL.md) rather than saving this condensed draft as a skill.)*

```markdown
---
name: codebase-deep-audit
description: Run a multi-phase, adversarially verified full-codebase audit across security, correctness, data storage, and architecture, outputting Linear-ready findings.
---

# Full-Codebase Deep Audit Protocol

You are orchestrating a **read-only, evidence-backed deep audit** of this repository. Do NOT modify application code during the audit. All outputs go to `.audit/<YYYY-MM-DD>/`.

## Phase 0: Deterministic Pre-Scan & Git Forensics
1. Record current `git rev-parse HEAD` and tech stack.
2. Run available deterministic checks (lint, typecheck, test suite status, dependency audit, secret scan, copy-paste/dead-code checks if installed). Save raw outputs to `.audit/pre-scan/`.
3. Run Git hotspot analysis (top 25 most-churned files over the past 6 months) to prioritize high-risk areas.

## Phase 1: Reconnaissance & Coverage Ledger
1. Map the repository into `.audit/architecture.md`:
   - Entry points (HTTP routes, CLI, jobs, webhooks)
   - Authentication & authorization boundaries
   - Data stores, schemas, migrations, caches, external APIs
2. Partition the codebase into explicit modules in `.audit/coverage-ledger.json`.

## Phase 2: Multi-Lens Parallel Hunting
Delegate to isolated subagents (one per lens) so each operates with a clean context and strict focus:
1. **Security & Trust Boundaries:** AuthN vs AuthZ (IDOR/tenant isolation), injection, SSRF, secrets, fail-open configs, sensitive error leakage.
2. **Data Storage & Persistence:** Missing transactions on multi-step writes, missing constraints/indexes/FKs, N+1 queries, unsafe migrations, race conditions on writes, cache/DB desync, unbounded growth, PII/deletion lifecycle.
3. **Correctness & Reliability:** Silent error swallowing, unhandled async/edge cases, state-machine bypasses, non-idempotent retries, missing timeouts on external I/O, stubbed/incomplete logic that contradicts comments or UI.
4. **Architecture & Code Health:** Copy-pasted/divergent logic from unreviewed PRs, god modules, circular dependencies, leaky abstractions, dead/obsolete code, test gaps on critical paths.
5. **Retroactive Pattern Sweep (if user supplies past PR review bugs):** Hunt the entire repo for every other instance of those specific anti-patterns.

**Hard Rule for Hunters:** Every candidate finding MUST cite exact `file:line`, explain the concrete failure scenario, and never nitpick formatting/style.

## Phase 3: Adversarial Verification ("Refute-or-Promote")
For every candidate finding, spawn a **fresh verifier subagent** that did NOT generate the finding. Its mandate is to **disprove** the finding by reading callers, middleware, DB constraints, and framework defaults.
- Mark `confirmed` only if the failure path is concretely traced in current source.
- Mark `needs_validation` with the exact unresolved question if runtime/env info is missing.
- Mark `rejected` if disproved (do not include in Linear filing).

## Phase 4: Consolidate, Cluster & Present Gate
1. Deduplicate overlapping findings across lenses.
2. Cluster repeated instances of the same root cause into a single systemic finding (listing all affected `file:line` locations).
3. Write `.audit/findings.json` (valid JSON) and `.audit/EXECUTIVE-SUMMARY.md` with:
   - Scorecard by dimension
   - Grouped table of proposed Linear Epics and Issues (sorted by Severity -> Impact)
   - Separate section for `needs_validation` items
4. **STOP and ask the user** which findings/epics to file into Linear before creating any tickets.

## Phase 5: Batch-File Approved Findings to Linear
Once the user approves:
1. Create parent epics per lens (or use the user's target Linear project).
2. File each approved finding as a child issue (`--parent <EPIC-ID>`) with full evidence, affected files, reproduction/test idea, and minimal fix steps so a separate chat can immediately triage and fix it.
3. Update `.audit/findings.json` with the created `linear_issue_id`s.
```

### C. Batch-Filing Approved Findings via Linear MCP or `linear` CLI

Once `.audit/findings.json` is approved, prefer the Linear MCP tool directly (which passes strings without a shell). When using the `linear` CLI, **never** interpolate Markdown bodies inside shell strings or heredocs (quoted repo code can contain backticks, `$(...)`, or a literal `EOF` line). Instead, render the body using the bundled `<skill-dir>/scripts/render-issue-body.mjs` script and invoke `linear` via `execFileSync` (no shell):

```bash
# 1. Create a parent epic for each audit category
linear create \
  --project "$PROJECT" \
  --title "[Codebase Audit] Data Storage & Schema Integrity" \
  --description "Parent epic tracking verified data-layer findings from full codebase audit." \
  --state "Todo"

# 2. Render the full self-contained issue body via render-issue-body.mjs and pass via argv
node -e '
  const fs = require("node:fs");
  const { execFileSync } = require("node:child_process");
  const [renderScript, findingsPath, findingId, project, epicId] = process.argv.slice(1);
  const doc = JSON.parse(fs.readFileSync(findingsPath, "utf8"));
  const f = doc.findings.find((x) => x && x.id === findingId);
  if (!f) throw new Error(`Finding not found: ${findingId}`);
  const body = execFileSync(process.execPath, [renderScript, findingsPath, findingId], { encoding: "utf8" });
  execFileSync("linear", [
    "create", "--project", project, "--parent", epicId,
    "--title", `[${f.severity.toUpperCase()}] ${f.title}`,
    "--description", body, "--state", "Todo",
  ], { stdio: "inherit" });
' "<skill-dir>/scripts/render-issue-body.mjs" "$FINDINGS_JSON" "AUD-001" "$PROJECT" "$EPIC_ID"
```

---

## 7. Practical Tips for Running This Successfully

* **Don't run everything in one giant chat if the repo is large (>50k LOC).** Use `/teamwork` or subagent sharding (or run one lens per session writing to the same `.audit/` directory) so each reviewer stays sharp and within context limits.
* **Start with Security + Data Storage + Retroactive Pattern Sweep first.** Those three lenses catch the highest-severity silent damage (data corruption, cross-tenant leaks, broken invariants) before you spend cycles on architectural cleanup.
* **Treat the first run as ~50–70% recall.** Keep `.audit/coverage-ledger.json` committed (or in a scratch folder) so a second pass a week later can audit remaining modules or re-check areas after major refactors.
* **Pin third-party skills before installing.** If you install external skills from GitHub (`cloudflare/security-audit-skill`, `trailofbits/skills`), inspect their `SKILL.md` and `allowed-tools` first and pin to a commit SHA.
