import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { validateLedger, validateFindings } from "./validate-findings.mjs";

const baseConfirmedFinding = () => ({
  id: "AUD-001",
  title: "Missing tenant ownership check",
  lens: "security",
  severity: "high",
  verdict: "confirmed",
  proof_rung: "verified_by_source",
  locations: [{ file: "src/api/invoices.ts", lines: "42-68", symbol: "getInvoice" }],
  evidence: "Queries Invoice by id without orgId filter.",
  impact: "Cross-tenant data access.",
  recommended_fix: "Scope query by session.orgId.",
  verifier_notes: "Checked auth middleware; only validates JWT signature.",
});

test("accepts valid ledger", () => {
  const errors = validateLedger({
    repo_commit: "abc1234",
    units: [
      {
        id: "unit-auth",
        paths: ["src/auth/**"],
        risk_tier: "critical",
        lenses: ["security", "correctness"],
        status: "pending",
      },
    ],
  });
  assert.deepEqual(errors, []);
});

test("accepts valid confirmed, needs_validation, and rejected findings", () => {
  const errors = validateFindings({
    repo_commit: "abc1234",
    findings: [
      baseConfirmedFinding(),
      {
        id: "AUD-002",
        title: "Potential missing Postgres RLS policy",
        lens: "data-storage",
        severity: "none",
        verdict: "needs_validation",
        proof_rung: "needs_validation",
        unresolved_fact: "RLS policies are managed outside this repo in Terraform.",
      },
      {
        id: "AUD-003",
        title: "Suspected SQL injection in search",
        lens: "security",
        severity: "none",
        verdict: "rejected",
        proof_rung: "disproved",
        verifier_notes: "Query uses parameterized Prisma template literal.",
      },
    ],
  });
  assert.deepEqual(errors, []);
});

test("rejects invalid severity on non-confirmed finding", () => {
  const errors = validateFindings({
    repo_commit: "abc1234",
    findings: [
      {
        id: "AUD-004",
        title: "Bogus severity",
        lens: "security",
        severity: "banana",
        verdict: "rejected",
        proof_rung: "disproved",
        verifier_notes: "Disproved.",
      },
    ],
  });
  assert.ok(errors.some((e) => e.includes("invalid 'severity'")));
});

test("rejects needs_validation finding with high or critical severity", () => {
  const errors = validateFindings({
    repo_commit: "abc1234",
    findings: [
      {
        id: "AUD-005",
        title: "Unverified critical lead",
        lens: "security",
        severity: "critical",
        verdict: "needs_validation",
        proof_rung: "needs_validation",
        unresolved_fact: "Need to check IAM policy.",
      },
    ],
  });
  assert.ok(errors.some((e) => e.includes("needs_validation finding must have severity 'none'")));
});

test("rejects confirmed finding with disproved or needs_validation proof_rung", () => {
  const f = baseConfirmedFinding();
  f.proof_rung = "disproved";
  const errors = validateFindings({ repo_commit: "abc1234", findings: [f] });
  assert.ok(errors.some((e) => e.includes("confirmed finding must have proof_rung")));
});

test("rejects rejected finding without disproved proof_rung or verifier_notes", () => {
  const errors = validateFindings({
    repo_commit: "abc1234",
    findings: [
      {
        id: "AUD-006",
        title: "Bad rejected record",
        lens: "correctness",
        severity: "low",
        verdict: "rejected",
        proof_rung: "verified_by_source",
      },
    ],
  });
  assert.ok(errors.some((e) => e.includes("rejected finding must have severity 'none'")));
  assert.ok(errors.some((e) => e.includes("rejected finding must have proof_rung 'disproved'")));
  assert.ok(errors.some((e) => e.includes("rejected finding must include 'verifier_notes'")));
});

test("CLI rejects invalid findings when invoked via a symlinked script path", () => {
  const scriptPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "validate-findings.mjs");
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "validate-findings-symlink-"));
  try {
    const symlinkPath = path.join(tmpDir, "validate-findings.mjs");
    const invalidFile = path.join(tmpDir, "invalid-findings.json");
    fs.symlinkSync(scriptPath, symlinkPath);
    fs.writeFileSync(
      invalidFile,
      JSON.stringify({ repo_commit: "abc1234", findings: [{ id: "BAD-1", verdict: "confirmed", severity: "banana" }] }),
    );
    const res = spawnSync(process.execPath, [symlinkPath, "findings", invalidFile], { encoding: "utf8" });
    assert.notEqual(res.status, 0, "expected non-zero exit code for invalid findings via symlink");
    assert.match(res.stderr, /VALIDATION FAILED/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("validateLedger rejects unknown lens names and non-string or empty paths", () => {
  const errors = validateLedger({
    repo_commit: "abc1234",
    units: [
      {
        id: "unit-bad",
        paths: ["src/db/**", 123, ""],
        risk_tier: "high",
        lenses: ["security", "data_storage"],
        status: "pending",
      },
    ],
  });
  assert.ok(errors.some((e) => e.includes("invalid lens 'data_storage'")));
  assert.ok(errors.some((e) => e.includes("paths[1]: must be a non-empty string")));
  assert.ok(errors.some((e) => e.includes("paths[2]: must be a non-empty string")));
});

test("validateFindings accepts valid plain_language_summary and fix_risks_and_user_impact and rejects empty or non-string values", () => {
  const valid = baseConfirmedFinding();
  valid.plain_language_summary = "Users can access invoices from other orgs. Filtering by orgId fixes it.";
  valid.fix_risks_and_user_impact = "None expected for valid same-org users.";
  assert.deepEqual(validateFindings({ repo_commit: "abc1234", findings: [valid] }), []);

  const invalid = baseConfirmedFinding();
  invalid.plain_language_summary = "   ";
  invalid.fix_risks_and_user_impact = ["not a string"];
  const errors = validateFindings({ repo_commit: "abc1234", findings: [invalid] });
  assert.ok(errors.some((e) => e.includes("'plain_language_summary' must be a non-empty string")));
  assert.ok(errors.some((e) => e.includes("'fix_risks_and_user_impact' must be a non-empty string")));
});
