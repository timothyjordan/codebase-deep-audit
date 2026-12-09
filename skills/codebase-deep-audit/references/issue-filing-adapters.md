# Tracker-Agnostic Issue Filing Adapters

Only execute an adapter **after** the Stage 5 Human Review Gate, when the user has:
1. Approved which findings to file (e.g., all confirmed, Critical+High only, or specific IDs).
2. Chosen a destination tracker (or local export).

> **Security Rule (Shell & Heredoc Injection Prevention):**
> **Never** assemble generated issue titles or bodies inside shell commands—neither inside double-quoted arguments (`--body "..."`) nor inside shell heredocs (`cat <<'EOF'`). Issue bodies quote code from the audited repository (shell scripts, Dockerfiles, CI YAML), which may contain backticks, `$(...)`, or a literal `EOF` line that terminates a heredoc early and executes subsequent lines as shell commands. Always render issue bodies using `<skill-dir>/scripts/render-issue-body.mjs` directly from `findings.json` and pass them via an MCP tool, `--body-file`, or `execFileSync` (`shell: false`).

## Single Source of Truth: `<skill-dir>/scripts/render-issue-body.mjs`
All adapters use the bundled renderer `<skill-dir>/scripts/render-issue-body.mjs` so Linear, GitHub Issues, Jira, and local exports always emit the exact same self-contained Markdown body (Summary with `proof_rung`/`repo_commit`/`systemic_cluster`, optional Plain-Language Summary with Risks & User-Facing Changes when either field is present in `findings.json`, Affected Locations, Evidence & Impact, Verification / Reproduction Test, Recommended Minimal Fix, and Verifier Notes):

```bash
# Render one finding to stdout or an owner-only (0600) file:
node <skill-dir>/scripts/render-issue-body.mjs "$FINDINGS_JSON" "$FINDING_ID" --out "$BODY_FILE"
```

---

## Adapter 1: Linear (via Linear MCP or `linear` CLI skill)
1. Look up the `linear` skill (if installed) or use the Linear MCP server directly.
2. Ask the user (if not already given) for: target **Project** (or **Team**) and initial **State** (recommended: `Triage` or `Todo`).
3. Create one **Parent Epic** per audit lens that has approved findings (e.g., `[Codebase Audit] Security & AuthZ`, `[Codebase Audit] Data Storage & Schema`, `[Codebase Audit] Correctness & Reliability`, `[Codebase Audit] Architecture & Cleanup`).
4. **Preferred:** Call the Linear MCP tool directly, passing `title` and the output of `renderIssueBody(doc, f)` as JSON strings (no shell involved).
5. **CLI fallback (zero shell interpolation):** Invoke `<skill-dir>/scripts/render-issue-body.mjs` and `linear` via Node.js `execFileSync` (`shell: false`):
   ```bash
   node -e '
     const fs = require("node:fs");
     const { execFileSync } = require("node:child_process");
     const [renderScript, findingsPath, findingId, project, epicId, state] = process.argv.slice(1);
     const doc = JSON.parse(fs.readFileSync(findingsPath, "utf8"));
     const f = doc.findings.find((x) => x && x.id === findingId);
     if (!f) throw new Error(`Finding not found: ${findingId}`);
     const body = execFileSync(process.execPath, [renderScript, findingsPath, findingId], { encoding: "utf8" });
     execFileSync("linear", [
       "create", "--project", project, "--parent", epicId,
       "--title", `[${f.severity.toUpperCase()}] ${f.title}`,
       "--description", body, "--state", state,
     ], { stdio: "inherit" });
   ' "<skill-dir>/scripts/render-issue-body.mjs" "$FINDINGS_JSON" "$FINDING_ID" "$PROJECT" "$EPIC_ID" "$STATE"
   ```
6. Save the returned issue ID (e.g. `ENG-412`) back into `<audit-dir>/findings.json`.

---

## Adapter 2: GitHub Issues (via `github` skill / `gh` CLI)
1. Confirm target `owner/repo` and ensure audit labels exist (`audit`, `severity:critical`, `severity:high`, `lens:security`, `lens:data-storage`, etc.).
2. Optionally create one tracking/meta issue listing all child issues as a task list.
3. Render the body via `<skill-dir>/scripts/render-issue-body.mjs --out` into an owner-only temp file and pass `--body-file` to `gh` via `execFileSync`:
   ```bash
   node -e '
     const fs = require("node:fs");
     const os = require("node:os");
     const path = require("node:path");
     const { execFileSync } = require("node:child_process");
     const [renderScript, findingsPath, findingId, ownerRepo] = process.argv.slice(1);
     const doc = JSON.parse(fs.readFileSync(findingsPath, "utf8"));
     const f = doc.findings.find((x) => x && x.id === findingId);
     if (!f) throw new Error(`Finding not found: ${findingId}`);
     const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "audit-gh-"));
     const bodyFile = path.join(tmpDir, "body.md");
     try {
       execFileSync(process.execPath, [renderScript, findingsPath, findingId, "--out", bodyFile], { stdio: "inherit" });
       execFileSync("gh", [
         "issue", "create", "--repo", ownerRepo,
         "--title", `[${f.severity.toUpperCase()}] ${f.title}`,
         "--label", `audit,severity:${f.severity},lens:${f.lens}`,
         "--body-file", bodyFile,
       ], { stdio: "inherit" });
     } finally {
       fs.rmSync(tmpDir, { recursive: true, force: true });
     }
   ' "<skill-dir>/scripts/render-issue-body.mjs" "$FINDINGS_JSON" "$FINDING_ID" "$OWNER_REPO"
   ```
4. Save the returned issue number and URL into `<audit-dir>/findings.json`.

---

## Adapter 3: Jira (via Jira MCP / `acli` / `jira` CLI)
1. Confirm target Jira Project Key and Issue Type (e.g., `Epic` for lenses, `Bug` or `Task` for findings).
2. Create lens Epics, then render each child issue body with `<skill-dir>/scripts/render-issue-body.mjs` and pass it via Jira MCP (preferred) or `execFileSync` (e.g., `acli jira workitem create --from-file` / `jira issue create --body-file`)—never shell interpolation or heredocs.
3. Map severity -> Jira priority (`critical` -> Highest, `high` -> High, `medium` -> Medium, `low` -> Low) and record created Jira keys into `<audit-dir>/findings.json`.

---

## Adapter 4: Local Export Only (No External Tracker)
Export approved findings to:
- `<audit-dir>/APPROVED-BACKLOG.md` (checkbox-formatted task list grouped by epic/severity, using `<skill-dir>/scripts/render-issue-body.mjs` for full sections)
- `<audit-dir>/approved-findings.csv` (columns: `id,severity,lens,cluster,title,files,impact,recommended_fix`)
So the user can import into any tool or feed directly into a subsequent fixing chat.
