# Almost-YOLO Mode: Autonomous Audit-to-Green-PRs Runbook

Use this runbook **only** when the user explicitly invokes `almost-yolo` mode (for example: `/codebase-deep-audit almost-yolo`, `$codebase-deep-audit almost-yolo`, or requesting `almost-yolo` mode in chat).

> **Why "Almost" YOLO?**
> This mode runs the full evidence-backed audit, fixes every confirmed finding in priority order, respects all repository workflow rules, opens PRs when allowed, and iterates on CI and code reviews until they are green—**but never merges PRs, never pushes directly to protected default branches, and never bypasses repository governance rules.** Every PR lands green and review-ready with a concise plain-language briefing so a human makes the final merge decision.

---

## 1. Harness-Smart Orchestration (`/teamwork /goal` & Cross-Harness Equivalents)

Agents cannot type user-only chat slash commands (such as `/teamwork` or `/goal`) on the user's behalf once a skill has started. Instead, **activate this harness's native multi-agent delegation and persistent completion mechanics** immediately:

| Coding Harness | Multi-Agent Delegation ("Teamwork" Equivalent) | Persistent Autonomous Loop ("Goal" Equivalent) | Optional Outer User Wrapper |
| :--- | :--- | :--- | :--- |
| **Antigravity** | Fan out parallel read-only `research` subagents via `invoke_subagent` (Stage 2 hunters), fresh `research`/`self` subagents (Stage 3 verifiers), and isolated `self` fixers in separate `git worktree`s for disjoint fixes (Stage 6). If the `teamwork` subagent is available and 4+ independent PRs are queued, you may delegate sentinel progress tracking to `teamwork`; otherwise orchestrate directly. | Persist state in `<audit-dir>/almost-yolo-progress.json`. Do not stop after partial progress; monitor CI/reviews via `gh pr checks --watch` or `create_trigger` follow-ups until every eligible PR is green or explicitly blocked. | `/teamwork /goal /codebase-deep-audit almost-yolo` |
| **Claude Code** | Use **Agent Teams** (when enabled) or parallel `Agent` subagents (`Explore` for read-only Stage 2 hunters, fresh subagents for Stage 3 verifiers, and `Agent` with `isolation: "worktree"` for disjoint Stage 6 fix PRs). | Persist state in `<audit-dir>/almost-yolo-progress.json` and loop through all confirmed findings and PR review/CI cycles until every eligible PR is green or explicitly blocked. | `/goal /codebase-deep-audit almost-yolo` (or `/ralph-loop`) |
| **OpenAI Codex** | Use parallel subagents / `/agent` worker threads backed by isolated `git worktree` checkouts per disjoint fix branch. | Persist state in `<audit-dir>/almost-yolo-progress.json` and keep iterating across all priority findings and PR check/review loops until complete. | `/goal $codebase-deep-audit almost-yolo` |
| **Cursor, VS Code Copilot, OpenCode, Gemini CLI & Others** | Use native parallel subagents / background agents with per-fix `git worktree`s when supported; otherwise run clean-context sequential passes on dedicated branches. | Checkpoint every finding and PR status in `<audit-dir>/almost-yolo-progress.json` so progress survives context compactions and never stops prematurely. | Harness-native autonomous/background loop if available |

**Core Orchestration Rules (All Harnesses):**
- Keep Stage 2 hunters and Stage 3 verifiers in **separate, fresh subagent contexts** (preserve adversarial separation).
- Never let two concurrent fixer subagents edit the same working tree—always isolate concurrent fixers in separate `git worktree`s and only parallelize fixes whose touched files and interfaces are completely disjoint.

---

## 2. Run Full Read-Only Audit First (Stages 0–4)

Do **not** skip or shortcut the audit methodology:
1. **Stage 0 (Non-blocking scope):** Do not pause for scoping questions. Default to **whole repository** and **`standard` depth** (or `deep` if the user also requested `deep`), run `<skill-dir>/scripts/prescan.sh`, and discover installed third-party audit skills.
2. **Stages 1–4 (Strictly read-only):** Keep the repository working tree clean through Stage 4. Build `architecture.md` and `coverage-ledger.json`, fan out parallel multi-lens hunters, run fresh adversarial verifiers (*Refute-or-Promote*), consolidate/cluster findings, validate with `node <skill-dir>/scripts/validate-findings.mjs findings <audit-dir>/findings.json`, and write `<audit-dir>/AUDIT-REPORT.md`.
3. **Skip Stage 5's stop gate:** Do not stop to ask about filing tracker issues—proceed directly to Section 3 below. (Only create tracker issues if the repository's own workflow rules explicitly require a linked ticket before opening a PR.)
4. **Zero confirmed findings:** If `findings.json` has zero `confirmed` findings, stop cleanly and present the audit summary (including any `needs_validation` items).

---

## 3. Discover & Obey Repository Workflow Rules (Mandatory Gate Before Editing)

Before creating any branch, editing any tracked file, or opening any PR, read the repository's workflow, governance, and CI configuration:
- Agent/contributor rules: `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `.agents/rules/**`, `.cursor/rules/**`, `.github/copilot-instructions.md`, `CONTRIBUTING.md`, `CODEOWNERS`
- PR & CI config: `.github/PULL_REQUEST_TEMPLATE*`, `.github/workflows/**`, `.gitlab-ci.yml`, `.pre-commit-config.yaml`, `.husky/**`, `Makefile`, `package.json` / `pyproject.toml` / `Cargo.toml` / `go.mod` scripts
- Forge & remote access: `git remote -v`, `gh auth status` (or the repo's forge CLI/MCP), and branch-protection rules if readable.

Determine and strictly enforce:
1. **PR policy:** Do the repo's workflow rules allow opening PRs? Are only Draft PRs allowed? Is a linked issue required first? Are specific paths/files off-limits?
2. **Git & commit rules:** Required branch naming convention, Conventional Commits, DCO sign-off (`-s`), linear history/rebase vs. merge, squash preferences.
3. **Required verification checks:** Exact test, lint, typecheck, format, and build commands that CI enforces.
4. **Review ecosystem:** Automated reviewers (e.g., CodeRabbit, Copilot Review, roborev, CI security checks) and human review expectations.

**If workflow rules disallow opening PRs (or push/PR access is unavailable):**
- **Obey the rule strictly.** Never push or open PRs when forbidden.
- Perform the highest permitted action instead:
  - Open **Draft PRs** if only draft PRs are allowed;
  - Prepare clean, tested **local fix branches** (one per priority finding/cluster) if remote pushes or PRs are disallowed;
  - Stop with a prioritized remediation plan if automated code edits are disallowed.
- Record the exact workflow rule that constrained PR creation and state it clearly in the final briefing.

---

## 4. Priority Queue, PR Grouping & Durable Progress Ledger

Build `<audit-dir>/almost-yolo-progress.json` from validated `<audit-dir>/findings.json`:

1. **Confirmed findings only:** Queue **only** findings with `verdict: "confirmed"`. Never edit code speculatively for `needs_validation` or `rejected` findings (report `needs_validation` leads separately in the final briefing).
2. **Priority ordering:**
   - Primary: `critical` -> `high` -> `medium` -> `low`
   - Secondary (within same severity): `security` -> `data-storage` -> `correctness` -> `truthfulness` -> `retroactive-sweep` -> `architecture` -> `ops`
3. **PR grouping:** Aim for **1 focused PR per confirmed finding or per `systemic_cluster`**. Never combine unrelated issues into one mega-PR.
4. **Parallelism vs. serialization:**
   - Only work on multiple PRs concurrently (each in its own `git worktree`) when their affected files, schemas, and public interfaces are disjoint.
   - Serialize fixes that touch overlapping files or depend on an earlier fix (branching or rebasing cleanly as needed).
5. **Progress ledger schema (`<audit-dir>/almost-yolo-progress.json`):**
   Update after every state transition so long runs remain resumable and auditable:
   ```json
   {
     "audit_id": "2026-12-09-run-1",
     "base_branch": "main",
     "base_commit": "<sha>",
     "workflow_rules_summary": "PRs allowed on feature branches; npm test + lint required; Conventional Commits.",
     "prs_allowed": true,
     "items": [
       {
         "priority": 1,
         "finding_id": "AUD-001",
         "severity": "critical",
         "lens": "security",
         "systemic_cluster": "missing-tenant-filter",
         "branch": "fix/audit-aud-001-tenant-isolation",
         "status": "pending | in_progress | pr_open | addressing_review | pr_green | local_branch_ready | deferred | blocked",
         "pr_number": null,
         "pr_url": null,
         "review_rounds": 0,
         "plain_language_summary": "...",
         "fix_risks_and_user_impact": "...",
         "notes": ""
       }
     ]
   }
   ```

---

## 5. Per-Issue Remediation & PR Creation Discipline

Work through queued items in strict priority order:

1. **Clean branch isolation:** Create a fresh branch from the latest default branch (`origin/<base_branch>`)—using an isolated `git worktree` when running concurrent fixers—following the repo's branch naming rules.
2. **Re-verify & reproduce first:** Confirm the issue on current `HEAD` and write a failing test reproducing it first whenever testable in the repository's test suite.
3. **Minimal, clean fix:** Fix the root cause cleanly without unrelated refactors, style churn, or weakening existing tests, linters, typechecks, or security scanners.
4. **Full local verification:** Run every check required by the repository's workflow rules and CI (tests, linters, typechecks, builds). Verify `git status` contains zero audit scratch files or untracked clutter.
5. **Commit cleanly:** Follow repository commit conventions (e.g., Conventional Commits, DCO sign-off if required).
6. **Open PR (when allowed by workflow rules):**
   - Follow `.github/PULL_REQUEST_TEMPLATE*` if present.
   - Lead the PR body with:
     - **Plain-Language Summary** (problem and fix in simple plain language in **fewer than 5 sentences**),
     - **Risks & User-Facing Changes** (any merge/rollout risks or user-facing changes, or `"None expected"`),
     - Followed by technical details (audit finding ID, affected locations, root cause, and verification run).
   - **Shell-injection safety rule:** Never interpolate PR titles or bodies containing quoted repo code inside double-quoted shell strings or shell heredocs (`cat <<'EOF'`). Write the PR body to an owner-only (`0600`) file (e.g., via a file-write tool or Node `fs.writeFileSync(..., { mode: 0o600 })`) and pass it via `--body-file` with `execFileSync` (`shell: false`) or a forge MCP tool.

---

## 6. Review & CI Green Loop

For every opened PR, do not declare it done at creation time—drive it to green:

1. **Wait for checks & reviews:** Watch CI checks (e.g., `gh pr checks <num> --watch`) and inspect PR reviews, inline review threads, and automated reviewer comments (`gh pr view`, `gh api` review comments/threads).
2. **Address every failing check & valid review comment:**
   - Reproduce CI failures locally and fix the root cause (never skip/disable failing checks).
   - Evaluate each automated or human review comment critically against the actual code:
     - If valid: implement the fix, add/update tests, re-run local checks, push a follow-up commit (or follow the repo's squash/amend rules), and reply concisely to the thread noting the fix commit.
     - If factually incorrect or out of scope: reply briefly with concrete code evidence explaining why no change was made.
3. **Iterate until green:** Repeat until **all required CI checks pass** and **all actionable review feedback is resolved**, then mark the item `pr_green` in `almost-yolo-progress.json`.
4. **Circuit breaker (avoid infinite loops):** Cap automated fix cycles at **5 rounds per PR** (unless the user specifies otherwise). If a PR is blocked by an external constraint—missing CI secret, flaky third-party runner outage, required human approval, or ambiguous product trade-off—stop retrying that PR, mark it `blocked` with the exact blocker, and continue working through the remaining priority queue.

---

## 7. Hard Safety Boundaries

Even in `almost-yolo` mode, enforce these non-negotiable guardrails:
1. **NEVER merge PRs.** Leave every PR open and green for human review and merge.
2. **NEVER push directly to or force-push `main`, `master`, or any protected branch.**
3. **NEVER commit secrets, credentials, or audit working directories (`.audit/`).**
4. **NEVER silence or weaken tests, linters, typecheckers, or security scanners** just to turn CI green.
5. **High-blast-radius changes** (destructive database/data migrations, breaking public API/wire-format changes, or security/billing behavior changes that could break existing callers):
   - If the repository's workflow rules forbid autonomous PRs for these changes, mark the finding `deferred` with a concrete recommendation instead of editing.
   - If PRs are permitted, open as a **Draft PR** (when supported) and highlight the risk prominently in both the PR description and final briefing.

---

## 8. Final User Briefing (Required Output Contract)

When the priority queue finishes (every item is `pr_green`, `local_branch_ready`, `deferred`, or `blocked`), present the final summary directly in chat:

1. **Run Summary:** Audited commit SHA, repository workflow rules followed, and counts of `confirmed` findings, PRs green, drafts/blocked/deferred items, and `needs_validation` leads.
2. **PR List (Ordered by Priority):** List every opened PR (or local branch if repo workflow rules disallowed opening PRs). For **each PR**, include:
   - **PR Link & Status:** `#<num>` + clickable link, finding ID & severity, and status (`Green`, `Draft — Green`, or `Blocked: <reason>`).
   - **Problem & Fix (Plain Language, <5 sentences):** Explain both what was wrong and how the PR fixes it in simple, plain language in **fewer than 5 sentences** (1–4 sentences, accessible without reading the diff).
   - **Risks & User-Facing Changes:** A concise separate note detailing any merge/rollout risks, migration steps, or user-facing behavior changes (or explicitly `"None expected."` if purely internal).
3. **Remaining Items (If Any):**
   - **Deferred / Blocked Findings:** Why each was not auto-PRed or could not turn green, plus the exact next decision needed from the user.
   - **Needs Validation:** Any `needs_validation` audit leads with the exact unresolved question.
   - **Workflow Constraints:** If the repository's workflow rules disallowed opening PRs, quote the governing rule and list the ready local branches/commits.
