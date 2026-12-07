# Tracker-Agnostic Issue Filing Adapters

Only execute an adapter **after** the Stage 5 Human Review Gate, when the user has:
1. Approved which findings to file (e.g., all confirmed, Critical+High only, or specific IDs).
2. Chosen a destination tracker (or local export).

> **Security Rule (Shell Injection Prevention):**
> **Never** interpolate generated issue titles or bodies inside double-quoted shell arguments (e.g., `--body "<markdown>"` or `--description "<markdown>"`). Issue bodies contain Markdown backticks (`` `...` ``) and quoted code from the audited repository—which may be untrusted or contain `$(...)` sequences that a shell would execute inside double quotes. Always pass bodies via an MCP tool argument, a `--body-file`, a single-quoted heredoc (`<<'EOF'`) written to a temporary file, or `execFileSync` with an argv array (no shell).

## Universal Issue Body Template (Self-Contained for Future Fix Chats)
Write each issue body verbatim to a temporary file using a **single-quoted heredoc delimiter** (`<<'EOF'`) or a file-write tool:

```bash
body_file="$(mktemp)"
cat <<'EOF' > "$body_file"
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
EOF
```

---

## Adapter 1: Linear (via Linear MCP or `linear` CLI skill)
1. Look up the `linear` skill (if installed) or use the Linear MCP server directly.
2. Ask the user (if not already given) for: target **Project** (or **Team**) and initial **State** (recommended: `Triage` or `Todo`).
3. Create one **Parent Epic** per audit lens that has approved findings (e.g., `[Codebase Audit] Security & AuthZ`, `[Codebase Audit] Data Storage & Schema`, `[Codebase Audit] Correctness & Reliability`, `[Codebase Audit] Architecture & Cleanup`).
4. **Preferred:** Call the Linear MCP tool directly, passing `title` and `description` as JSON strings (no shell involved).
5. **CLI fallback (no shell expansion):** Write the body to `$body_file` via `cat <<'EOF'` (or read directly from `findings.json` via Node.js `execFileSync` with `shell: false`):
   ```bash
   # Safe: Node.js execFileSync passes argv directly without invoking a shell
   node -e '
     const fs = require("node:fs");
     const { execFileSync } = require("node:child_process");
     const body = fs.readFileSync(process.argv[1], "utf8");
     execFileSync("linear", [
       "create",
       "--project", process.argv[2],
       "--parent", process.argv[3],
       "--title", process.argv[4],
       "--description", body,
       "--state", process.argv[5],
     ], { stdio: "inherit" });
   ' "$body_file" "$PROJECT" "$EPIC_ID" "$TITLE" "$STATE"
   rm -f "$body_file"
   ```
6. Save the returned issue ID (e.g. `ENG-412`) back into `<audit-dir>/findings.json`.

---

## Adapter 2: GitHub Issues (via `github` skill / `gh` CLI)
1. Confirm target `owner/repo` and ensure audit labels exist (`audit`, `severity:critical`, `severity:high`, `lens:security`, `lens:data-storage`, etc.).
2. Optionally create one tracking/meta issue listing all child issues as a task list.
3. For each approved finding, write the body to `$body_file` with `<<'EOF'` and pass `--body-file`:
   ```bash
   gh issue create \
     --repo "$OWNER_REPO" \
     --title "$TITLE" \
     --label "audit,severity:${SEVERITY},lens:${LENS}" \
     --body-file "$body_file"
   rm -f "$body_file"
   ```
4. Save the returned issue number and URL into `<audit-dir>/findings.json`.

---

## Adapter 3: Jira (via Jira MCP / `acli` / `jira` CLI)
1. Confirm target Jira Project Key and Issue Type (e.g., `Epic` for lenses, `Bug` or `Task` for findings).
2. Create lens Epics, then child issues using the universal body template via Jira MCP (preferred) or a CLI `--body-file` / `execFileSync` call—never double-quoted shell interpolation.
3. Map severity -> Jira priority (`critical` -> Highest, `high` -> High, `medium` -> Medium, `low` -> Low) and record created Jira keys into `<audit-dir>/findings.json`.

---

## Adapter 4: Local Export Only (No External Tracker)
Export approved findings to:
- `<audit-dir>/APPROVED-BACKLOG.md` (checkbox-formatted task list grouped by epic/severity)
- `<audit-dir>/approved-findings.csv` (columns: `id,severity,lens,cluster,title,files,impact,recommended_fix`)
So the user can import into any tool or feed directly into a subsequent fixing chat.
