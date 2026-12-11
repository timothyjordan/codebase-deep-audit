---
name: codebase-deep-audit
description: Orchestrate a multi-stage, multi-agent deep audit of an existing codebase across security, data storage, correctness, architecture, and spec truthfulness. Combines deterministic CLI pre-scans, installed third-party audit skills, coverage-led parallel hunting, fresh adversarial verification, and a human review gate before optionally filing clustered issues to any tracker—or autonomous audit-to-green-PRs remediation when explicitly invoked with 'almost-yolo' (/codebase-deep-audit almost-yolo).
license: Apache-2.0
compatibility: Requires bash, git, and Node.js 18+ for bundled pre-scan, validation, and rendering scripts. Optional CLI scanners (opengrep/semgrep, gitleaks, trivy, zizmor, jscpd, knip, vulture, ruff) are auto-detected.
---

# Codebase Deep Audit (Multi-Stage, Multi-Agent Orchestrator)

Run an **evidence-backed, holistic audit** of an existing repository—ideal for codebases with unreviewed PR history, agentic/AI-generated code, or accumulated design and data-storage debt.

## Execution Modes

- **Default (`standard` or `deep` — read-only):** Run Stages 0–4 read-only and **STOP at Stage 5** (Human Review Gate) before editing code or filing issues.
- **`almost-yolo` (autonomous audit -> priority fixes -> green PRs):** Triggered **only** when the user explicitly passes `almost-yolo` (e.g., `/codebase-deep-audit almost-yolo`, `$codebase-deep-audit almost-yolo`, or asks for `almost-yolo` mode). Read `<skill-dir>/references/almost-yolo.md` **immediately** before Stage 0, run Stages 0–4 read-only without interactive scoping prompts, then skip the Stage 5 stop gate and execute `<skill-dir>/references/almost-yolo.md` (harness-smart multi-agent & persistent loop to fix confirmed issues in priority order, obey repo workflow rules, open PRs and address reviews until green, never merge, and deliver a plain-language <5-sentence PR summary plus merge risks/user-facing changes).

> **Core Invariants**
> 1. **Read-only by default (Stages 0–4):** Never modify tracked repository source files during Stages 0–4. Only enter code remediation/PR creation if the user explicitly invoked `almost-yolo` mode. Write all working state and reports to the audit output directory (default: `<repo>/.audit/<YYYY-MM-DD>-run-<N>/` if `.audit/` is gitignored, otherwise a per-user directory such as `${XDG_CACHE_HOME:-$HOME/.cache}/codebase-deep-audit/<repo-name>/<YYYY-MM-DD>-run-<N>/`, `mktemp -d`, or your session scratch directory—never a predictable shared `/tmp/<fixed-name>` path).
> 2. **Deterministic tools before LLMs:** Run fast static scanners and Git forensics first so agent reasoning focuses on semantic flaws, business logic, data integrity, and architecture.
> 3. **Adversarial separation:** The agent that proposes a finding **must never** be the agent that confirms it.
> 4. **Human gate by default:** In default mode, never auto-file issues into Linear, GitHub, or Jira without first presenting the consolidated report and asking the user which findings to file and where. In explicit `almost-yolo` mode, never merge PRs and never violate repository workflow rules.

---

## Bundled Resources & Harness Portability

Resolve all bundled script and reference paths relative to `<skill-dir>` (the directory containing this `SKILL.md`, e.g., `~/.claude/skills/codebase-deep-audit`, or via your harness's skill-resource reader such as Antigravity's `get_skill_resources`). Do **not** assume the current working directory is `<skill-dir>`—your working directory is the repository under audit.

- `<skill-dir>/scripts/prescan.sh` — Auto-detects repo stack, Git churn hotspots, and installed deterministic CLI scanners; runs them safely (`umask 077`, redacted secrets, separated stderr) and writes structured outputs.
- `<skill-dir>/scripts/validate-findings.mjs` — Zero-dependency Node.js validator for `coverage-ledger.json` and `findings.json`.
- `<skill-dir>/scripts/render-issue-body.mjs` — Zero-dependency universal Markdown issue body renderer shared by all tracker adapters.
- `<skill-dir>/references/lens-prompts.md` — Specialist prompts for all 6 audit lenses (Security, Data Storage & Schema, Correctness & Reliability, Architecture & Code Health, Spec Truthfulness, Retroactive Pattern Sweep).
- `<skill-dir>/references/verifier-and-consolidator.md` — Prompts for the Fresh Adversarial Verifier ("Refute-or-Promote") and Consolidator.
- `<skill-dir>/references/issue-filing-adapters.md` — Tracker-agnostic filing recipes (Linear, GitHub Issues, Jira, Markdown/JSON/CSV export).
- `<skill-dir>/references/almost-yolo.md` — Autonomous audit-to-green-PRs runbook (`almost-yolo` mode), including cross-harness `/teamwork /goal` orchestration equivalents, repo workflow compliance, review/CI green loop, safety boundaries, and final plain-language PR briefing contract.

**Per-harness equivalents for orchestration steps:**
- *List installed skills:* Antigravity `list_skills`; Claude Code / Codex / Cursor inspect installed skill directories or available slash commands.
- *Spawn isolated parallel subagents:* Antigravity `invoke_subagent` (read-only `research` for code hunters, `self` when running external scanner skills or isolated fixers); Claude Code `Agent` tool (`Explore` for hunters, `isolation: "worktree"` for fixers, or Agent Teams); Codex/Cursor parallel subagents with `git worktree` isolation, or sequential clean-context passes if parallel subagents are unavailable.

---

## Stage 0: Scope, Skill Discovery & Deterministic Pre-Scan

1. **Discover installed third-party skills:**
   List installed skills available in this environment to check for specialized third-party audit skills—for example:
   - Security: `security-audit` (Cloudflare), `security-review` (Sentry / Anthropic), `cybedefend`, `static-analysis` (CodeQL/Semgrep) / `insecure-defaults` / `fp-check` / `differential-review` / `supply-chain-risk-auditor` (Trail of Bits)
   - Logic / Architecture: `logical-codebase-audit`, `codebase-audit`, `reversa`
   - Issue trackers: `linear`, `github`, `jira`
   Record any matches in `<audit-dir>/discovered-skills.json` so Stage 2 and Stage 5 delegate to them where appropriate.

2. **Quick scoping check (ask at most once, only if unspecified):**
   If the user has not already specified:
   - **Target scope:** Whole repository vs. specific directories/services.
   - **Retroactive seeds (optional):** Any 2–5 bugs recently caught in PR reviews that should trigger a repo-wide *Retroactive Pattern Sweep*.
   - **Execution depth:** `standard` (all 5 core lenses + adversarial verifier) vs. `deep` (adds Git differential review of high-risk historical commits + empirical reproducer checks).
   If the user said "run a full audit" without constraints—or explicitly invoked `almost-yolo` mode—default to **whole repo, `standard` depth** (or `deep` if requested) and proceed immediately without blocking.

3. **Run deterministic pre-scan & Git forensics:**
   Execute `bash <skill-dir>/scripts/prescan.sh <repo-root> <audit-dir>/pre-scan` (or `bash <skill-dir>/scripts/prescan.sh --allow-repo-exec <repo-root> <audit-dir>/pre-scan` **only** on trusted repos or inside an isolated sandbox to enable tools like `knip` and `pip-audit -r requirements.txt` that can execute repository code/config).
   - Captures: Git commit SHA, language/framework inventory, top 30 high-churn files, recent commit history, and outputs from whichever static/parsing CLIs are installed (`opengrep`/`semgrep`, `gitleaks --redact`, `trivy`, `zizmor`, `jscpd`, `vulture`, `ruff`, `npm audit`/`cargo audit`, `govulncheck`, plus opt-in `knip` and `pip-audit`).
   - Do **not** fail if optional CLIs are missing; `prescan.sh` records every tool's status in `<audit-dir>/pre-scan/tool-status.tsv` so the final report transparently notes scanner coverage.

---

## Stage 1: Reconnaissance & Coverage Ledger

Inspect the repository layout, build/config manifests, schema/migration files, and `pre-scan/` outputs, then produce two files in `<audit-dir>/`:

1. **`architecture.md`** — Concise map of:
   - Entry points (HTTP/GraphQL/gRPC routes, CLI commands, cron/workers, webhooks)
   - AuthN/AuthZ boundaries and tenant/user scoping model
   - Data stores, ORM/schemas, migrations, caches, queues, blob storage
   - External third-party integrations and trust boundaries
   - High-churn hotspots from `pre-scan/git-hotspots.txt`

2. **`coverage-ledger.json`** — Explicit partition of the codebase into disjoint audit units:
   ```json
   {
     "repo_commit": "<sha>",
     "run_id": "<run-id>",
     "units": [
       {
         "id": "unit-auth",
         "paths": ["src/auth/**", "src/middleware/auth.ts"],
         "risk_tier": "critical",
         "hotspots": ["src/middleware/auth.ts"],
         "lenses": ["security", "correctness", "architecture"],
         "status": "pending"
       }
     ]
   }
   ```
   - **Additive runs:** If a previous `<audit-dir>` exists for this repo, inspect its `coverage-ledger.json` and `findings.json` to prioritize uncovered units and files changed since the prior `repo_commit`.
   - Validate with: `node <skill-dir>/scripts/validate-findings.mjs ledger <audit-dir>/coverage-ledger.json`.

---

## Stage 2: Parallel Multi-Lens Hunting (Multi-Agent Fan-Out)

Read `<skill-dir>/references/lens-prompts.md` and spawn **isolated parallel specialist subagents** (read-only code hunters, or full-tool subagents when executing third-party scanner skills).

Launch one subagent per applicable lens (and shard large modules across multiple subagents if a unit exceeds ~15k LOC):
1. **Security & Trust Boundaries Hunter**
   - *Third-party skill hook:* If `security-audit` (Cloudflare), `cybedefend`, `security-review` (Sentry), or Trail of Bits `insecure-defaults` / `static-analysis` is installed, instruct the hunter to load and follow that skill's hunting rules in addition to the lens checklist.
   - *Pre-scan & allowlist handoff:* Pass `<audit-dir>/pre-scan/tool-status.tsv` and all security scanner outputs so the hunter inspects every `repo_allowlist_present` suppression file (`.gitleaksignore`, `.trivyignore`, `.semgrepignore`, `.cargo/audit.toml`, `zizmor.yml`, etc.) and promotes any real secret or CVE hidden by it.
2. **Data Storage, Schema & Persistence Hunter**
   - Audits schemas, migrations, transaction boundaries, constraints/FKs/indexes, N+1 queries, race conditions on writes, cache/DB desync, unbounded growth, and PII/deletion lifecycles.
3. **Correctness, Concurrency & Reliability Hunter**
   - Audits business logic invariants, TOCTOU/race conditions, silent error swallowing, unhandled async rejections, non-idempotent retries, missing timeouts, and edge cases.
4. **Architecture, Duplication & Maintainability Hunter**
   - Uses `pre-scan/` clone/dead-code output + `architecture.md` to find copy-paste drift from unreviewed PRs, god modules, circular dependencies, leaky boundaries, and dead/placeholder code.
5. **Spec Truthfulness & Logic Hunter**
   - *Third-party skill hook:* If `logical-codebase-audit` or `reversa` is installed, apply it. Otherwise verifies whether code actually delivers what comments, API contracts, UI labels, and READMEs claim (catching stubbed or silently no-op implementations).
6. **Retroactive Pattern Sweeper** *(run whenever the user supplied recent PR review findings or when high-risk unreviewed PRs appear in Git history)*
   - Sweeps the *entire* codebase for every historical occurrence of previously caught bug classes ("fix the disease, not the symptom").

**Strict Output Contract for Every Hunter:**
Each subagent writes candidate findings to `<audit-dir>/candidates/<lens>.json` (array of candidate objects with exact `file:line`, symbol, concrete failure scenario, and `evidence` quote). No style/formatting nitpicks.

---

## Stage 3: Adversarial Verification — "Refute-or-Promote"

Read `<skill-dir>/references/verifier-and-consolidator.md`.

1. **Spawn fresh verifier subagent(s)** (separate conversation context from all Stage 2 hunters).
2. Partition candidate findings by lens or severity and give every verifier an explicit **kill mandate**:
   - Verify that every cited `file:line` exists and says what the hunter claimed.
   - Actively try to **disprove** each candidate by checking callers, middleware, framework auto-protections (ORM parameterization, CSRF/XSS escaping, DB RLS/constraints), and existing tests.
   - Assign a verdict, severity, and proof rung:
     - `confirmed` (`proven_by_test` | `reproduced` | `verified_by_source`, severity `critical|high|medium|low`) — Concrete failure path proven in current source.
     - `needs_validation` (`proof_rung: "needs_validation"`, `severity: "none"`) — Plausible, source-grounded lead blocked by an exact unresolved runtime/environment fact.
     - `rejected` (`proof_rung: "disproved"`, `severity: "none"`) — Disproved; record brief `verifier_notes` so future runs don't re-report it.
3. **Optional empirical proof (Deep mode or Critical/High findings):**
   If Trail of Bits `fp-check` is installed—or if the repo has a safe, isolated local test suite—spawn a verifier to confirm exploitability/reproducibility via a read-only check or temporary test (reverted before completion so the working tree stays clean).

---

## Stage 4: Consolidation, Systemic Clustering & Validation

1. **Deduplicate & Cluster:**
   Merge overlapping findings across lenses. When the same root cause appears in multiple places (e.g., 8 endpoints missing tenant filtering, or 6 handlers swallowing errors), **cluster them into a single systemic finding** listing all affected `file:line` locations and a shared `systemic_cluster` key.
2. **Write & Validate `findings.json`:**
   Save the consolidated output to `<audit-dir>/findings.json` and run:
   ```bash
   node <skill-dir>/scripts/validate-findings.mjs findings <audit-dir>/findings.json
   ```
   Fix any schema or missing-evidence errors before proceeding.
3. **Generate `AUDIT-REPORT.md`:**
   Write `<audit-dir>/AUDIT-REPORT.md` (and if running in an environment with user-facing artifacts, surface it as a readable Markdown artifact) containing:
   - **Audit Metadata & Coverage:** Commit SHA, modules covered, deterministic tools run (from `pre-scan/tool-status.tsv`), third-party skills used.
   - **Health Scorecard (0–10 per dimension)** backed by measured evidence.
   - **Proposed Issue Backlog (Grouped by Theme/Epic):** Summary table of all `confirmed` findings sorted by Severity (`critical` -> `high` -> `medium` -> `low`), showing ID, Title, Lens, Proof Rung, Affected File Count, and Systemic Cluster.
   - **Detailed Confirmed Findings:** Self-contained writeups. For each confirmed finding, lead with:
     - **Plain-Language Summary:** Explain the problem and recommended fix in simple, plain language in fewer than 5 sentences.
     - **Risks & User-Facing Changes:** Note any risks or user-facing changes from applying or merging the fix (or state explicitly if none are expected).
     - **Technical Details:** Affected `file:line` locations, evidence, failure scenario, reproduction/test idea, and minimal recommended fix.
   - **Needs Validation (Separate Section):** Unresolved leads with the exact question needed to confirm or dismiss them.
   - **Rejected Candidates Summary:** Count + brief note (proving false-positive filtering occurred).

---

## Stage 5: Human Review Gate & Tracker-Agnostic Filing *(Default Read-Only Mode)*

> **If running in explicit `almost-yolo` mode:** Skip this stop gate and proceed directly to **Stage 6** (Sections 6.1–6.7) in `<skill-dir>/references/almost-yolo.md` (do not create external tracker issues unless the repository's own workflow rules require a linked issue before opening a PR).

**STOP after presenting `AUDIT-REPORT.md`.** Do **not** create external tickets automatically.

Prompt the user with two clear decisions:
1. **Selection:** Which findings should be filed? (e.g., *All Confirmed*, *Critical + High only*, *specific IDs*, or *skip specific accepted-debt items*).
2. **Destination:** Where should the approved issues be filed?
   - **Linear** (via Linear MCP or installed `linear` skill — ask for target Project/Team and initial state such as `Triage` or `Todo`)
   - **GitHub Issues** (via `gh` CLI — ask for target repo and labels)
   - **Jira** (via Jira MCP/CLI — ask for project key and issue type)
   - **Local Export** (Markdown task checklist, CSV, or JSON only — no external tracker)

Once the user confirms, read `<skill-dir>/references/issue-filing-adapters.md` and execute the chosen adapter (never interpolating issue bodies inside double-quoted shell arguments):
- Group issues cleanly under **Parent Epics / Labels by Audit Lens** (e.g., `[Audit] Security & AuthZ`, `[Audit] Data Storage & Schema`, `[Audit] Correctness & Reliability`, `[Audit] Architecture & Cleanup`).
- Make every filed issue **self-contained for a future fixing chat** (file:line citations, root cause, reproduction test idea, and minimal fix steps).
- Write the created external issue IDs/URLs back into `<audit-dir>/findings.json` (`external_issue_id`, `external_issue_url`) for traceability.
