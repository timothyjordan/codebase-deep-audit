#!/usr/bin/env node
/**
 * Zero-dependency validator for codebase-deep-audit artifacts.
 * Usage:
 *   node validate-findings.mjs ledger   <path/to/coverage-ledger.json>
 *   node validate-findings.mjs findings <path/to/findings.json>
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const VALID_RISK = new Set(["critical", "high", "medium", "low"]);
const VALID_UNIT_STATUS = new Set(["pending", "in_progress", "covered", "skipped"]);

const VALID_LENSES = new Set([
  "security",
  "data-storage",
  "correctness",
  "architecture",
  "truthfulness",
  "retroactive-sweep",
  "ops",
]);
const VALID_SEVERITY = new Set(["critical", "high", "medium", "low", "none"]);
const VALID_VERDICT = new Set(["confirmed", "needs_validation", "rejected"]);
const VALID_PROOF = new Set([
  "proven_by_test",
  "reproduced",
  "verified_by_source",
  "needs_validation",
  "disproved",
]);
const CONFIRMED_PROOF_RUNGS = new Set([
  "proven_by_test",
  "reproduced",
  "verified_by_source",
]);

export function validateLedger(data) {
  const errors = [];
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return ["Top-level ledger must be a JSON object."];
  }
  if (!data.repo_commit || typeof data.repo_commit !== "string") {
    errors.push("Missing or invalid top-level 'repo_commit' string.");
  }
  if (!Array.isArray(data.units) || data.units.length === 0) {
    errors.push("'units' must be a non-empty array.");
  } else {
    const ids = new Set();
    data.units.forEach((u, i) => {
      const p = `units[${i}]`;
      if (!u || typeof u !== "object") {
        errors.push(`${p}: must be an object.`);
        return;
      }
      if (!u.id || typeof u.id !== "string") errors.push(`${p}: missing string 'id'.`);
      else if (ids.has(u.id)) errors.push(`${p}: duplicate unit id '${u.id}'.`);
      else ids.add(u.id);

      if (!Array.isArray(u.paths) || u.paths.length === 0) {
        errors.push(`${p}: 'paths' must be a non-empty array.`);
      } else {
        u.paths.forEach((entry, j) => {
          if (typeof entry !== "string" || entry.trim().length === 0) {
            errors.push(`${p}.paths[${j}]: must be a non-empty string.`);
          }
        });
      }
      if (!VALID_RISK.has(u.risk_tier)) {
        errors.push(`${p}: 'risk_tier' must be one of critical|high|medium|low.`);
      }
      if (!Array.isArray(u.lenses) || u.lenses.length === 0) {
        errors.push(`${p}: 'lenses' must be a non-empty array.`);
      } else {
        u.lenses.forEach((lens, j) => {
          if (typeof lens !== "string" || !VALID_LENSES.has(lens)) {
            errors.push(`${p}.lenses[${j}]: invalid lens '${lens}'.`);
          }
        });
      }
      if (u.status && !VALID_UNIT_STATUS.has(u.status)) {
        errors.push(`${p}: invalid 'status' '${u.status}'.`);
      }
    });
  }
  return errors;
}

export function validateFindings(data) {
  const errors = [];
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return ["Top-level findings document must be a JSON object."];
  }
  if (!data.repo_commit || typeof data.repo_commit !== "string") {
    errors.push("Missing or invalid top-level 'repo_commit'.");
  }
  if (!Array.isArray(data.findings)) {
    errors.push("Top-level 'findings' must be an array.");
    return errors;
  }

  const ids = new Set();
  data.findings.forEach((f, i) => {
    const p = `findings[${i}] (${f?.id || "no-id"})`;
    if (!f || typeof f !== "object") {
      errors.push(`${p}: must be an object.`);
      return;
    }
    if (!f.id || typeof f.id !== "string") errors.push(`${p}: missing string 'id'.`);
    else if (ids.has(f.id)) errors.push(`${p}: duplicate id '${f.id}'.`);
    else ids.add(f.id);

    if (!f.title || typeof f.title !== "string") errors.push(`${p}: missing 'title'.`);
    if (!VALID_LENSES.has(f.lens)) errors.push(`${p}: invalid 'lens' '${f.lens}'.`);
    if (!VALID_VERDICT.has(f.verdict)) errors.push(`${p}: invalid 'verdict' '${f.verdict}'.`);
    if (!VALID_SEVERITY.has(f.severity)) {
      errors.push(`${p}: invalid 'severity' '${f.severity}' (must be critical|high|medium|low|none).`);
    }
    if (!VALID_PROOF.has(f.proof_rung)) {
      errors.push(`${p}: invalid 'proof_rung' '${f.proof_rung}'.`);
    }

    if (f.verdict === "confirmed") {
      if (f.severity === "none" || !VALID_SEVERITY.has(f.severity)) {
        errors.push(`${p}: confirmed finding must have severity critical|high|medium|low.`);
      }
      if (!CONFIRMED_PROOF_RUNGS.has(f.proof_rung)) {
        errors.push(`${p}: confirmed finding must have proof_rung proven_by_test|reproduced|verified_by_source (got '${f.proof_rung}').`);
      }
      if (!Array.isArray(f.locations) || f.locations.length === 0) {
        errors.push(`${p}: confirmed finding must cite at least one file:line location.`);
      } else {
        f.locations.forEach((loc, j) => {
          if (!loc || !loc.file || !loc.lines) {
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
      if (
        f.plain_language_summary !== undefined &&
        f.plain_language_summary !== null &&
        (typeof f.plain_language_summary !== "string" || f.plain_language_summary.trim().length === 0)
      ) {
        errors.push(`${p}: 'plain_language_summary' must be a non-empty string when provided.`);
      }
      if (
        f.fix_risks_and_user_impact !== undefined &&
        f.fix_risks_and_user_impact !== null &&
        (typeof f.fix_risks_and_user_impact !== "string" || f.fix_risks_and_user_impact.trim().length === 0)
      ) {
        errors.push(`${p}: 'fix_risks_and_user_impact' must be a non-empty string when provided.`);
      }
    }

    if (f.verdict === "needs_validation") {
      if (f.severity !== "none") {
        errors.push(`${p}: needs_validation finding must have severity 'none' (got '${f.severity}').`);
      }
      if (f.proof_rung !== "needs_validation") {
        errors.push(`${p}: needs_validation finding must have proof_rung 'needs_validation' (got '${f.proof_rung}').`);
      }
      if (!f.unresolved_fact || typeof f.unresolved_fact !== "string") {
        errors.push(`${p}: needs_validation finding must state exact 'unresolved_fact'.`);
      }
    }

    if (f.verdict === "rejected") {
      if (f.severity !== "none") {
        errors.push(`${p}: rejected finding must have severity 'none' (got '${f.severity}').`);
      }
      if (f.proof_rung !== "disproved") {
        errors.push(`${p}: rejected finding must have proof_rung 'disproved' (got '${f.proof_rung}').`);
      }
      if (!f.verifier_notes || typeof f.verifier_notes !== "string") {
        errors.push(`${p}: rejected finding must include 'verifier_notes' explaining why it was disproved.`);
      }
    }
  });

  return errors;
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

  const errors = mode === "ledger" ? validateLedger(data) : validateFindings(data);
  if (errors.length > 0) {
    console.error(`VALIDATION FAILED (${errors.length} error(s)):`);
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }

  console.log(`OK: ${mode} at ${filePath} passed validation.`);
}
