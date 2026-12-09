import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { renderIssueBody } from "./render-issue-body.mjs";

const sampleDoc = () => ({
  repo_commit: "deadbeef",
  findings: [
    {
      id: "AUD-001",
      title: "Missing tenant filter",
      lens: "security",
      severity: "high",
      verdict: "confirmed",
      proof_rung: "verified_by_source",
      systemic_cluster: "tenant-isolation",
      locations: [{ file: "src/api/invoices.ts", lines: "42-68", symbol: "getInvoice" }],
      evidence: "Code contains `backticks`, $(curl evil), and\nEOF\ninside evidence.",
      impact: "Cross-tenant read.",
      reproduction_or_test_idea: "Request org B invoice with org A token; expect 403.",
      recommended_fix: "Filter query by session.orgId.",
      verifier_notes: "Middleware only checks JWT.",
    },
  ],
});

test("renderIssueBody includes all required sections and preserves special shell tokens verbatim", () => {
  const doc = sampleDoc();
  const body = renderIssueBody(doc, doc.findings[0]);
  assert.match(body, /Audit ID:\*\* `AUD-001`/);
  assert.match(body, /Proof:\*\* `verified_by_source`/);
  assert.match(body, /Repo Commit:\*\* `deadbeef`/);
  assert.match(body, /Cluster:\*\* `tenant-isolation`/);
  assert.match(body, /## Verification \/ Reproduction Test/);
  assert.match(body, /Request org B invoice with org A token/);
  assert.ok(body.includes("$(curl evil)"));
  assert.ok(body.includes("\nEOF\n"));
  assert.doesNotMatch(body, /## Plain-Language Summary/);
});

test("renderIssueBody renders plain_language_summary and fix_risks_and_user_impact when present", () => {
  const doc = sampleDoc();
  doc.findings[0].plain_language_summary =
    "Users in one organization can read another organization's invoices by guessing an invoice ID. Scoping the database lookup by the logged-in user's organization ID closes the leak.";
  doc.findings[0].fix_risks_and_user_impact =
    "Low risk; legitimate requests are unaffected, while cross-org invoice links will now return 403/404.";
  const body = renderIssueBody(doc, doc.findings[0]);
  assert.match(body, /## Plain-Language Summary/);
  assert.match(body, /Users in one organization can read another organization's invoices/);
  assert.match(body, /\*\*Risks & User-Facing Changes:\*\* Low risk; legitimate requests are unaffected/);
});

test("CLI writes owner-only output file via symlinked script path", () => {
  const scriptPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "render-issue-body.mjs");
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "render-issue-body-test-"));
  try {
    const symlinkPath = path.join(tmpDir, "render-issue-body.mjs");
    const findingsFile = path.join(tmpDir, "findings.json");
    const outFile = path.join(tmpDir, "body.md");
    fs.symlinkSync(scriptPath, symlinkPath);
    fs.writeFileSync(findingsFile, JSON.stringify(sampleDoc()));

    const res = spawnSync(process.execPath, [symlinkPath, findingsFile, "AUD-001", "--out", outFile], {
      encoding: "utf8",
    });
    assert.equal(res.status, 0, res.stderr);
    const written = fs.readFileSync(outFile, "utf8");
    assert.match(written, /## Verification \/ Reproduction Test/);
    assert.equal(fs.statSync(outFile).mode & 0o777, 0o600);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
