# Tracker-Agnostic Issue Filing Adapters

Only execute an adapter **after** the Stage 5 Human Review Gate, when the user has:
1. Approved which findings to file (e.g., all confirmed, Critical+High only, or specific IDs).
2. Chosen a destination tracker (or local export).

## Universal Issue Body Template (Self-Contained for Future Fix Chats)
Every filed issue—regardless of tracker—should contain:

```markdown
## Summary
- **Audit ID:** `<AUD-XXX>` | **Severity:** `<severity>` | **Lens:** `<lens>` | **Proof:** `<proof_rung>`
- **Repo Commit:** `<repo_commit>` | **Cluster:** `<systemic_cluster>`

## Affected Locations
- `path/to/file.ts:42-68` (`symbolName`)

## Evidence & Impact
<evidence>

**Impact:** <impact>

## Verification / Reproduction Test
<reproduction_or_test_idea>

## Recommended Minimal Fix
<recommended_fix>

## Verifier Notes
<verifier_notes>
```

---

## Adapter 1: Linear (via `linear` skill or Linear MCP)
1. Look up the `linear` skill (if installed) to confirm exact CLI/MCP commands.
2. Ask the user (if not already given) for: target **Project** (or **Team**) and initial **State** (recommended: `Triage` or `Todo`).
3. Create one **Parent Epic** per audit lens that has approved findings (e.g., `[Codebase Audit] Security & AuthZ`, `[Codebase Audit] Data Storage & Schema`, `[Codebase Audit] Correctness & Reliability`, `[Codebase Audit] Architecture & Cleanup`).
4. For each approved finding, create a child issue linked to its lens epic:
   ```bash
   linear create \
     --project "<PROJECT>" \
     --parent "<EPIC_ID>" \
     --title "[<SEVERITY>] <finding.title>" \
     --description "<universal issue body>" \
     --state "<STATE>"
   ```
5. Save the returned issue ID (e.g. `ENG-412`) back into `<audit-dir>/findings.json`.

---

## Adapter 2: GitHub Issues (via `github` skill / `gh` CLI)
1. Confirm target `owner/repo` and ensure audit labels exist (`audit`, `severity:critical`, `severity:high`, `lens:security`, `lens:data-storage`, etc.).
2. Optionally create one tracking/meta issue listing all child issues as a task list.
3. For each approved finding:
   ```bash
   gh issue create \
     --repo "<owner/repo>" \
     --title "[<SEVERITY>] <finding.title>" \
     --label "audit,severity:<severity>,lens:<lens>" \
     --body "<universal issue body>"
   ```
4. Save the returned issue number and URL into `<audit-dir>/findings.json`.

---

## Adapter 3: Jira (via Jira MCP / `acli` / `jira` CLI)
1. Confirm target Jira Project Key and Issue Type (e.g., `Epic` for lenses, `Bug` or `Task` for findings).
2. Create lens Epics, then child issues using the universal body template and map severity -> Jira priority (`critical` -> Highest, `high` -> High, `medium` -> Medium, `low` -> Low).
3. Record created Jira keys into `<audit-dir>/findings.json`.

---

## Adapter 4: Local Export Only (No External Tracker)
Export approved findings to:
- `<audit-dir>/APPROVED-BACKLOG.md` (checkbox-formatted task list grouped by epic/severity)
- `<audit-dir>/approved-findings.csv` (columns: `id,severity,lens,cluster,title,files,impact,recommended_fix`)
So the user can import into any tool or feed directly into a subsequent fixing chat.
