#!/usr/bin/env node
/**
 * Zero-dependency universal issue body renderer for codebase-deep-audit.
 * Ensures Linear, GitHub Issues, Jira, and local exports never drift in format.
 *
 * Usage:
 *   node render-issue-body.mjs <findings.json> <finding-id> [--out <path>]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function renderIssueBody(doc, f) {
  if (!doc || typeof doc !== "object") {
    throw new Error("Invalid findings document.");
  }
  if (!f || typeof f !== "object") {
    throw new Error("Invalid finding object.");
  }
  const locations = Array.isArray(f.locations) ? f.locations : [];
  const locs =
    locations.length > 0
      ? locations
          .map((l) => `- \`${l.file}:${l.lines}\`${l.symbol ? ` (\`${l.symbol}\`)` : ""}`)
          .join("\n")
      : "- (no file locations recorded)";

  const sections = [
    "## Summary",
    `- **Audit ID:** \`${f.id}\` | **Severity:** \`${f.severity}\` | **Lens:** \`${f.lens}\` | **Proof:** \`${f.proof_rung}\``,
    `- **Repo Commit:** \`${doc.repo_commit}\` | **Cluster:** \`${f.systemic_cluster || "none"}\``,
    "",
  ];

  if (f.plain_language_summary || f.fix_risks_and_user_impact) {
    sections.push("## Plain-Language Summary");
    if (f.plain_language_summary) {
      sections.push(f.plain_language_summary, "");
    }
    if (f.fix_risks_and_user_impact) {
      sections.push(`**Risks & User-Facing Changes:** ${f.fix_risks_and_user_impact}`, "");
    }
  }

  sections.push(
    "## Affected Locations",
    locs,
    "",
    "## Evidence & Impact",
    f.evidence || "(none)",
    "",
    `**Impact:** ${f.impact || "(none)"}`,
    "",
    "## Verification / Reproduction Test",
    f.reproduction_or_test_idea || "Add a regression test covering the failure path.",
    "",
    "## Recommended Minimal Fix",
    f.recommended_fix || "(none)",
    "",
    "## Verifier Notes",
    f.verifier_notes || "(none)",
    "",
  );

  return sections.join("\n");
}

let isMain = false;
if (process.argv[1]) {
  try {
    isMain = fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    isMain = path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
}

if (isMain) {
  const args = process.argv.slice(2);
  let outPath = null;
  const positional = [];

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--out") {
      if (i + 1 >= args.length) {
        console.error("ERROR: --out requires a file path.");
        process.exit(2);
      }
      outPath = args[++i];
    } else if (args[i].startsWith("--")) {
      console.error(`ERROR: Unknown option '${args[i]}'.`);
      process.exit(2);
    } else {
      positional.push(args[i]);
    }
  }

  const [findingsPath, findingId] = positional;
  if (!findingsPath || !findingId) {
    console.error("Usage: node render-issue-body.mjs <findings.json> <finding-id> [--out <path>]");
    process.exit(2);
  }

  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(findingsPath, "utf8"));
  } catch (err) {
    console.error(`ERROR: Could not read/parse ${findingsPath}: ${err.message}`);
    process.exit(1);
  }

  const finding = Array.isArray(doc.findings)
    ? doc.findings.find((x) => x && x.id === findingId)
    : null;
  if (!finding) {
    console.error(`ERROR: Finding '${findingId}' not found in ${findingsPath}`);
    process.exit(1);
  }

  const body = renderIssueBody(doc, finding);
  if (outPath) {
    fs.writeFileSync(outPath, body, { mode: 0o600 });
  } else {
    process.stdout.write(body);
  }
}
