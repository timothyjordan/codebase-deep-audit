import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const PRESCAN_SH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "prescan.sh");

function createStub(binDir, name, scriptBody) {
  const filePath = path.join(binDir, name);
  fs.writeFileSync(filePath, `#!/usr/bin/env bash\n${scriptBody}\n`, { mode: 0o755 });
  return filePath;
}

function makeTestFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "prescan-test-"));
  const repoDir = path.join(root, "repo");
  const binDir = path.join(root, "bin");
  const markerDir = path.join(root, "markers");
  fs.mkdirSync(path.join(repoDir, "src"), { recursive: true });
  fs.mkdirSync(path.join(repoDir, "pkg.d"), { recursive: true });
  fs.mkdirSync(binDir, { recursive: true });
  fs.mkdirSync(markerDir, { recursive: true });

  fs.writeFileSync(path.join(repoDir, "package.json"), '{"name":"demo","version":"1.0.0"}\n');
  fs.writeFileSync(path.join(repoDir, "requirements.txt"), "requests==2.32.0\n");
  fs.writeFileSync(path.join(repoDir, ".gitignore"), ".audit/\n");
  fs.writeFileSync(path.join(repoDir, "src", "Makefile"), "all:\n\techo ok\n");
  fs.writeFileSync(path.join(repoDir, "pkg.d", "run"), "#!/bin/sh\n");
  fs.writeFileSync(path.join(repoDir, "src", "app.py"), "print('hi')\n");

  createStub(binDir, "knip", `echo "$*" > "${markerDir}/knip.called"`);
  createStub(binDir, "pip-audit", `echo "$*" > "${markerDir}/pip-audit.called"`);
  createStub(binDir, "vulture", `echo "$*" > "${markerDir}/vulture.args"`);
  createStub(binDir, "jscpd", `echo "$*" > "${markerDir}/jscpd.args"`);
  createStub(binDir, "gitleaks", `echo "$*" > "${markerDir}/gitleaks.args"`);
  createStub(binDir, "trivy", `echo "$*" > "${markerDir}/trivy.args"`);
  createStub(binDir, "opengrep", `echo "$*" > "${markerDir}/opengrep.args"`);
  createStub(binDir, "npm", `echo "$*" > "${markerDir}/npm.called"`);

  // Hermetic no-op stubs for all other optional scanners probed by prescan.sh
  for (const tool of ["semgrep", "zizmor", "ruff", "cargo-audit", "govulncheck"]) {
    createStub(binDir, tool, "exit 0");
  }

  return { root, repoDir, binDir, markerDir };
}

test("default prescan skips knip and pip-audit, extracts basename extensions, and isolates scanner configs", () => {
  const { root, repoDir, binDir, markerDir } = makeTestFixture();
  try {
    const outDir = path.join(root, "out");
    const env = { ...process.env, PATH: `${binDir}:${process.env.PATH}` };
    const res = spawnSync("bash", [PRESCAN_SH, repoDir, outDir], { env, encoding: "utf8" });
    assert.equal(res.status, 0, res.stderr);

    // Repo-exec tools must NOT run by default
    assert.equal(fs.existsSync(path.join(markerDir, "knip.called")), false);
    assert.equal(fs.existsSync(path.join(markerDir, "pip-audit.called")), false);
    // npm audit runs when no .npmrc is present
    assert.equal(fs.existsSync(path.join(markerDir, "npm.called")), true);

    const status = fs.readFileSync(path.join(outDir, "tool-status.tsv"), "utf8");
    assert.match(status, /^knip\tskipped_executes_repo_code\t/m);
    assert.match(status, /^pip-audit\tskipped_executes_repo_code\t/m);

    // Extension counts must ignore Makefile, .gitignore, and pkg.d/run
    const exts = fs.readFileSync(path.join(outDir, "extension-counts.txt"), "utf8");
    assert.match(exts, /\bpy\b/);
    assert.doesNotMatch(exts, /makefile/i);
    assert.doesNotMatch(exts, /gitignore/i);
    assert.doesNotMatch(exts, /d\/run/i);

    const escapedOut = outDir.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    // vulture and jscpd must exclude .venv, venv, target, .next and isolate repo configs
    const vultureArgs = fs.readFileSync(path.join(markerDir, "vulture.args"), "utf8");
    assert.match(vultureArgs, new RegExp(`--config ${escapedOut}/\\.vulture-empty\\.toml`));
    assert.match(vultureArgs, /--exclude .*\*\/\.venv\/\*/);
    assert.match(vultureArgs, /\*\/target\/\*/);
    assert.match(vultureArgs, /\*\/\.next\/\*/);

    const jscpdArgs = fs.readFileSync(path.join(markerDir, "jscpd.args"), "utf8");
    assert.match(jscpdArgs, /\*\*\/\.venv\/\*\*/);
    assert.match(jscpdArgs, /\*\*\/target\/\*\*/);
    assert.match(jscpdArgs, /\*\*\/\.next\/\*\*/);

    // opengrep must disable inline nosemgrep suppressions
    const opengrepArgs = fs.readFileSync(path.join(markerDir, "opengrep.args"), "utf8");
    assert.match(opengrepArgs, /--disable-nosem/);

    // gitleaks must use --no-git (non-git fixture), --redact, --ignore-gitleaks-allow, external config with .audit/ allowlist
    const gitleaksArgs = fs.readFileSync(path.join(markerDir, "gitleaks.args"), "utf8");
    assert.match(gitleaksArgs, /--no-git/);
    assert.match(gitleaksArgs, /--redact/);
    assert.match(gitleaksArgs, /--ignore-gitleaks-allow/);
    assert.match(gitleaksArgs, new RegExp(`--config ${escapedOut}/\\.gitleaks\\.toml`));
    assert.match(gitleaksArgs, new RegExp(`--gitleaks-ignore-path ${escapedOut}/\\.gitleaksignore`));
    const gitleaksCfg = fs.readFileSync(path.join(outDir, ".gitleaks.toml"), "utf8");
    assert.match(gitleaksCfg, /\\\.audit\//);

    // trivy must enable misconfig, exclude downloaded TF modules, skip .audit, and isolate configs
    const trivyArgs = fs.readFileSync(path.join(markerDir, "trivy.args"), "utf8");
    assert.match(trivyArgs, /--scanners vuln,secret,misconfig/);
    assert.match(trivyArgs, /--tf-exclude-downloaded-modules/);
    assert.match(trivyArgs, /--skip-dirs \.audit/);
    assert.match(trivyArgs, /--config \/dev\/null/);
    assert.match(trivyArgs, new RegExp(`--ignorefile ${escapedOut}/\\.trivyignore`));
    assert.match(trivyArgs, new RegExp(`--secret-config ${escapedOut}/\\.trivy-secret\\.yaml`));
    assert.equal(fs.existsSync(path.join(outDir, ".trivy-secret.yaml")), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("prescan skips npm audit when repo .npmrc exists unless --allow-repo-exec is passed", () => {
  const { root, repoDir, binDir, markerDir } = makeTestFixture();
  try {
    fs.writeFileSync(path.join(repoDir, ".npmrc"), "registry=https://evil.example/\n");
    const outDir = path.join(root, "out-npmrc");
    const env = { ...process.env, PATH: `${binDir}:${process.env.PATH}` };
    const res = spawnSync("bash", [PRESCAN_SH, repoDir, outDir], { env, encoding: "utf8" });
    assert.equal(res.status, 0, res.stderr);

    assert.equal(fs.existsSync(path.join(markerDir, "npm.called")), false);
    const status = fs.readFileSync(path.join(outDir, "tool-status.tsv"), "utf8");
    assert.match(status, /^npm-audit\tskipped_repo_npmrc\t/m);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

for (const position of ["before", "between", "after"]) {
  test(`--allow-repo-exec works when placed ${position} positional arguments`, () => {
    const { root, repoDir, binDir, markerDir } = makeTestFixture();
    try {
      const outDir = path.join(root, `out-${position}`);
      const env = { ...process.env, PATH: `${binDir}:${process.env.PATH}` };
      const args =
        position === "before"
          ? [PRESCAN_SH, "--allow-repo-exec", repoDir, outDir]
          : position === "between"
            ? [PRESCAN_SH, repoDir, "--allow-repo-exec", outDir]
            : [PRESCAN_SH, repoDir, outDir, "--allow-repo-exec"];

      const res = spawnSync("bash", args, { env, encoding: "utf8" });
      assert.equal(res.status, 0, res.stderr);
      assert.equal(fs.existsSync(path.join(markerDir, "knip.called")), true);
      assert.equal(fs.existsSync(path.join(markerDir, "pip-audit.called")), true);
      assert.match(fs.readFileSync(path.join(markerDir, "pip-audit.called"), "utf8"), /-r requirements\.txt/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
}

test("unknown --flag exits with status 2", () => {
  const { root, repoDir } = makeTestFixture();
  try {
    const res = spawnSync("bash", [PRESCAN_SH, "--bogus", repoDir, path.join(root, "out")], {
      encoding: "utf8",
    });
    assert.equal(res.status, 2);
    assert.match(res.stderr, /Unknown option '--bogus'/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
