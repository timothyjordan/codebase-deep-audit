#!/usr/bin/env node
/**
 * Zero-dependency validator for codebase-deep-audit artifacts.
 * Usage:
 *   node validate-findings.mjs ledger   <path/to/coverage-ledger.json>
 *   node validate-findings.mjs findings <path/to/findings.json>
 */
import fs from "node:fs";

const [, , mode, filePath] = process.argv;

if (!mode || !filePath || !["ledger", "findings"].includes(mode)) {
  console.error("Usage: node validate-findings.mjs <ledger|findings> <json-file>");
  process.exit(2);
}

let data;
try {
  data = JSON.parse(fs.readFileSync(filePath, "utf8"));
} catch (err) {
  console.error(`FAIL: Could not read/parse JSON at ${filePath}: ${err.message}`);
  process.exit(1);
}

const errors = [];

if (mode === "ledger") {
  if (!data.repo_commit || typeof data.repo_commit !== "string") {
    errors.push("Missing or invalid top-level 'repo_commit' string.");
  }
  if (!Array.isArray(data.units) || data.units.length === 0) {
    errors.push("'units' must be a non-empty array.");
  } else {
    const ids = new Set();
    const validRisk = new Set(["critical", "high", "medium", "low"]);
    const validStatus = new Set(["pending", "in_progress", "covered", "skipped"]);
    data.units.forEach((u, i) => {
      const p = `units[${i}]`;
      if (!u.id || typeof u.id !== "string") errors.push(`${p}: missing string 'id'.`);
      else if (ids.has(u.id)) errors.push(`${p}: duplicate unit id '${u.id}'.`);
      else ids.add(u.id);

      if (!Array.isArray(u.paths) || u.paths.length === 0) {
        errors.push(`${p}: 'paths' must be a non-empty array.`);
      }
      if (!validRisk.has(u.risk_tier)) {
        errors.push(`${p}: 'risk_tier' must be one of critical|high|medium|low.`);
      }
      if (!Array.isArray(u.lenses) || u.lenses.length === 0) {
        errors.push(`${p}: 'lenses' must be a non-empty array.`);
      }
      if (u.status && !validStatus.has(u.status)) {
        errors.push(`${p}: invalid 'status' '${u.status}'.`);
      }
    });
  }
}

if (mode === "findings") {
  const validLenses = new Set([
    "security",
    "data-storage",
    "correctness",
    "architecture",
    "truthfulness",
    "retroactive-sweep",
    "ops",
  ]);
  const validSeverity = new Set(["critical", "high", "medium", "low", "none"]);
  const validVerdict = new Set(["confirmed", "needs_validation", "rejected"]);
  const validProof = new Set([
    "proven_by_test",
    "reproduced",
    "verified_by_source",
    "needs_validation",
    "disproved",
  ]);

  if (!data.repo_commit || typeof data.repo_commit !== "string") {
    errors.push("Missing or invalid top-level 'repo_commit'.");
  }
  if (!Array.isArray(data.findings)) {
    errors.push("Top-level 'findings' must be an array.");
  } else {
    const ids = new Set();
    data.findings.forEach((f, i) => {
      const p = `findings[${i}] (${f.id || "no-id"})`;
      if (!f.id || typeof f.id !== "string") errors.push(`${p}: missing string 'id'.`);
      else if (ids.has(f.id)) errors.push(`${p}: duplicate id '${f.id}'.`);
      else ids.add(f.id);

      if (!f.title || typeof f.title !== "string") errors.push(`${p}: missing 'title'.`);
      if (!validLenses.has(f.lens)) errors.push(`${p}: invalid 'lens' '${f.lens}'.`);
      if (!validVerdict.has(f.verdict)) errors.push(`${p}: invalid 'verdict' '${f.verdict}'.`);
      if (!validProof.has(f.proof_rung)) errors.push(`${p}: invalid 'proof_rung' '${f.proof_rung}'.`);

      if (f.verdict === "confirmed") {
        if (!validSeverity.has(f.severity) || f.severity === "none") {
          errors.push(`${p}: confirmed finding must have severity critical|high|medium|low.`);
        }
        if (!Array.isArray(f.locations) || f.locations.length === 0) {
          errors.push(`${p}: confirmed finding must cite at least one file:line location.`);
        } else {
          f.locations.forEach((loc, j) => {
            if (!loc.file || !loc.lines) {
              errors.push(`${p}.locations[${j}]: must include 'file' and 'lines'.`);
            }
          });
        }
        if (!f.evidence || !f.impact || !f.recommended_fix) {
          errors.push(`${p}: confirmed finding must include 'evidence', 'impact', and 'recommended_fix'.`);
        }
        if (!f.verifier_notes) {
          errors.push(`${p}: confirmed finding must include 'verifier_notes' from adversarial review.`);
        }
      }

      if (f.verdict === "needs_validation" && !f.unresolved_fact) {
        errors.push(`${p}: needs_validation finding must state exact 'unresolved_fact'.`);
      }
    });
  }
}

if (errors.length > 0) {
  console.error(`VALIDATION FAILED (${errors.length} error(s)):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log(`OK: ${mode} at ${filePath} passed validation.`);
