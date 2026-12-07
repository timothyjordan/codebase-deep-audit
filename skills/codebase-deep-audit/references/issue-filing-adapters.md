# Tracker-Agnostic Issue Filing Adapters

Only execute an adapter **after** the Stage 5 Human Review Gate, when the user has:
1. Approved which findings to file (e.g., all confirmed, Critical+High only, or specific IDs).
2. Chosen a destination tracker (or local export).

> **Security Rule (Shell & Heredoc Injection Prevention):**
> **Never** assemble generated issue titles or bodies inside shell commands—neither inside double-quoted arguments (`--body "..."`) nor inside shell heredocs (`cat <<'EOF'`). Issue bodies quote code from the audited repository (shell scripts, Dockerfiles, CI YAML), which may contain backticks, `$(...)`, or a literal `EOF` line that terminates a heredoc early and executes subsequent lines as shell commands. Always generate issue bodies directly from `findings.json` in Node.js (or via your agent's file-write tool) and pass them via an MCP tool, `--body-file`, or `execFileSync` with an argv array (`shell: false`).

## Shared Universal Issue Body Renderer (Used by All Adapters)
Every filed issue—whether Linear, GitHub Issues, Jira, or local export—MUST render the exact same self-contained Markdown body so a future fixing chat has full context, including the reproduction test idea:

```js
// Shared helper used by the CLI snippets below (ensures zero drift across trackers)
function renderIssueBody(doc, f) {
  const locs = f.locations
    .map((l) => `- \`${l.file}:${l.lines}\`${l.symbol ? ` (\`${l.symbol}\`)` : ""}`)
    .join("\n");
  return [
    "## Summary",
    `- **Audit ID:** \`${f.id}\` | **Severity:** \`${f.severity}\` | **Lens:** \`${f.lens}\` | **Proof:** \`${f.proof_rung}\``,
    `- **Repo Commit:** \`${doc.repo_commit}\` | **Cluster:** \`${f.systemic_cluster || "none"}\``,
    "",
    "## Affected Locations",
    locs,
    "",
    "## Evidence & Impact",
    f.evidence,
    "",
    `**Impact:** ${f.impact}`,
    "",
    "## Verification / Reproduction Test",
    f.reproduction_or_test_idea || "Add a regression test covering the failure path.",
    "",
    "## Recommended Minimal Fix",
    f.recommended_fix,
    "",
    "## Verifier Notes",
    f.verifier_notes,
    "",
  ].join("\n");
}
```

---

## Adapter 1: Linear (via Linear MCP or `linear` CLI skill)
1. Look up the `linear` skill (if installed) or use the Linear MCP server directly.
2. Ask the user (if not already given) for: target **Project** (or **Team**) and initial **State** (recommended: `Triage` or `Todo`).
3. Create one **Parent Epic** per audit lens that has approved findings (e.g., `[Codebase Audit] Security & AuthZ`, `[Codebase Audit] Data Storage & Schema`, `[Codebase Audit] Correctness & Reliability`, `[Codebase Audit] Architecture & Cleanup`).
4. **Preferred:** Call the Linear MCP tool directly, passing `title` and `renderIssueBody(doc, f)` as JSON strings (no shell involved).
5. **CLI fallback (zero shell interpolation):** Read directly from `<audit-dir>/findings.json` in Node.js, render with `renderIssueBody(doc, f)`, and invoke `linear` with `execFileSync` (`shell: false`):
   ```bash
   node -e '
     const fs = require("node:fs");
     const { execFileSync } = require("node:child_process");
     const [findingsPath, findingId, project, epicId, state] = process.argv.slice(1);
     const doc = JSON.parse(fs.readFileSync(findingsPath, "utf8"));
     const f = doc.findings.find((x) => x.id === findingId);
     if (!f) throw new Error(`Finding not found: ${findingId}`);
     const locs = f.locations.map((l) => `- \`${l.file}:${l.lines}\`${l.symbol ? ` (\`${l.symbol}\`)` : ""}`).join("\n");
     const body = [
       "## Summary",
       `- **Audit ID:** \`${f.id}\` | **Severity:** \`${f.severity}\` | **Lens:** \`${f.lens}\` | **Proof:** \`${f.proof_rung}\``,
       `- **Repo Commit:** \`${doc.repo_commit}\` | **Cluster:** \`${f.systemic_cluster || "none"}\``,
       "", "## Affected Locations", locs,
       "", "## Evidence & Impact", f.evidence, "", `**Impact:** ${f.impact}`,
       "", "## Verification / Reproduction Test", f.reproduction_or_test_idea || "Add a regression test covering the failure path.",
       "", "## Recommended Minimal Fix", f.recommended_fix,
       "", "## Verifier Notes", f.verifier_notes, "",
     ].join("\n");
     execFileSync("linear", [
       "create", "--project", project, "--parent", epicId,
       "--title", `[${f.severity.toUpperCase()}] ${f.title}`,
       "--description", body, "--state", state,
     ], { stdio: "inherit" });
   ' "$FINDINGS_JSON" "$FINDING_ID" "$PROJECT" "$EPIC_ID" "$STATE"
   ```
6. Save the returned issue ID (e.g. `ENG-412`) back into `<audit-dir>/findings.json`.

---

## Adapter 2: GitHub Issues (via `github` skill / `gh` CLI)
1. Confirm target `owner/repo` and ensure audit labels exist (`audit`, `severity:critical`, `severity:high`, `lens:security`, `lens:data-storage`, etc.).
2. Optionally create one tracking/meta issue listing all child issues as a task list.
3. Render the exact same full body from `<audit-dir>/findings.json` to an owner-only temporary file in Node.js and pass `--body-file` via `execFileSync`:
   ```bash
   node -e '
     const fs = require("node:fs");
     const os = require("node:os");
     const path = require("node:path");
     const { execFileSync } = require("node:child_process");
     const [findingsPath, findingId, ownerRepo] = process.argv.slice(1);
     const doc = JSON.parse(fs.readFileSync(findingsPath, "utf8"));
     const f = doc.findings.find((x) => x.id === findingId);
     if (!f) throw new Error(`Finding not found: ${findingId}`);
     const locs = f.locations.map((l) => `- \`${l.file}:${l.lines}\`${l.symbol ? ` (\`${l.symbol}\`)` : ""}`).join("\n");
     const body = [
       "## Summary",
       `- **Audit ID:** \`${f.id}\` | **Severity:** \`${f.severity}\` | **Lens:** \`${f.lens}\` | **Proof:** \`${f.proof_rung}\``,
       `- **Repo Commit:** \`${doc.repo_commit}\` | **Cluster:** \`${f.systemic_cluster || "none"}\``,
       "", "## Affected Locations", locs,
       "", "## Evidence & Impact", f.evidence, "", `**Impact:** ${f.impact}`,
       "", "## Verification / Reproduction Test", f.reproduction_or_test_idea || "Add a regression test covering the failure path.",
       "", "## Recommended Minimal Fix", f.recommended_fix,
       "", "## Verifier Notes", f.verifier_notes, "",
     ].join("\n");
     const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "audit-gh-"));
     const bodyFile = path.join(tmpDir, "body.md");
     try {
       fs.writeFileSync(bodyFile, body, { mode: 0o600 });
       execFileSync("gh", [
         "issue", "create", "--repo", ownerRepo,
         "--title", `[${f.severity.toUpperCase()}] ${f.title}`,
         "--label", `audit,severity:${f.severity},lens:${f.lens}`,
         "--body-file", bodyFile,
       ], { stdio: "inherit" });
     } finally {
       fs.rmSync(tmpDir, { recursive: true, force: true });
     }
   ' "$FINDINGS_JSON" "$FINDING_ID" "$OWNER_REPO"
   ```
4. Save the returned issue number and URL into `<audit-dir>/findings.json`.

---

## Adapter 3: Jira (via Jira MCP / `acli` / `jira` CLI)
1. Confirm target Jira Project Key and Issue Type (e.g., `Epic` for lenses, `Bug` or `Task` for findings).
2. Create lens Epics, then child issues using `renderIssueBody(doc, f)` via Jira MCP (preferred) or Node.js `execFileSync` reading directly from `findings.json`—never shell interpolation or heredocs.
3. Map severity -> Jira priority (`critical` -> Highest, `high` -> High, `medium` -> Medium, `low` -> Low) and record created Jira keys into `<audit-dir>/findings.json`.

---

## Adapter 4: Local Export Only (No External Tracker)
Export approved findings to:
- `<audit-dir>/APPROVED-BACKLOG.md` (checkbox-formatted task list grouped by epic/severity)
- `<audit-dir>/approved-findings.csv` (columns: `id,severity,lens,cluster,title,files,impact,recommended_fix`)
So the user can import into any tool or feed directly into a subsequent fixing chat.
