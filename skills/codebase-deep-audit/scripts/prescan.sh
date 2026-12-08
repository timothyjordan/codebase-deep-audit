#!/usr/bin/env bash
# Deterministic, read-only pre-scan & Git forensics collector for codebase-deep-audit.
# Usage: bash prescan.sh [--allow-repo-exec] <repo-root> <output-dir>
set -uo pipefail

# Ensure all audit outputs (including redacted secret scan reports) are owner-only.
umask 077

ALLOW_REPO_EXEC=0
POSITIONAL=()

for arg in "$@"; do
  case "$arg" in
    --allow-repo-exec)
      ALLOW_REPO_EXEC=1
      ;;
    --help|-h)
      echo "Usage: bash prescan.sh [--allow-repo-exec] <repo-root> <output-dir>"
      exit 0
      ;;
    --*)
      echo "ERROR: Unknown option '$arg'. Usage: bash prescan.sh [--allow-repo-exec] <repo-root> <output-dir>" >&2
      exit 2
      ;;
    *)
      POSITIONAL+=("$arg")
      ;;
  esac
done

REPO_ROOT="${POSITIONAL[0]:-.}"
OUT_DIR="${POSITIONAL[1]:-./.audit/pre-scan}"

# Resolve OUT_DIR to an absolute path BEFORE changing directory to REPO_ROOT.
mkdir -p -m 700 "$OUT_DIR" || { echo "ERROR: Cannot create output directory $OUT_DIR" >&2; exit 1; }
OUT_DIR="$(cd "$OUT_DIR" && pwd)" || { echo "ERROR: Cannot resolve $OUT_DIR" >&2; exit 1; }

cd "$REPO_ROOT" || { echo "ERROR: Cannot cd to $REPO_ROOT" >&2; exit 1; }
REPO_ABS="$(pwd)"

# Compute AUDIT_EXCLUDE_REL only when OUT_DIR lives inside the audited repo:
# - Default to exact OUT_REL.
# - Widen to parent of `pre-scan` only when that parent has NO tracked git files (in git repos)
#   and NO unexpected foreign files (outside git, only `pre-scan` and `discovered-skills.json`).
# - Widen to `.audit` only when in a git repo where `.audit/` is gitignored and has NO tracked files.
OUT_REL=""
AUDIT_EXCLUDE_REL=""
case "$OUT_DIR" in
  "$REPO_ABS"/*)
    OUT_REL="${OUT_DIR#"$REPO_ABS"/}"
    AUDIT_EXCLUDE_REL="$OUT_REL"
    if [ "${OUT_REL%/pre-scan}" != "$OUT_REL" ] && [ -n "${OUT_REL%/pre-scan}" ]; then
      _parent="${OUT_REL%/pre-scan}"
      _foreign="$(find "./$_parent" -mindepth 1 -maxdepth 1 ! -name 'pre-scan' ! -name 'discovered-skills.json' 2>/dev/null | head -n 1)"
      if [ -z "$_foreign" ] && { ! git rev-parse --is-inside-work-tree >/dev/null 2>&1 || [ -z "$(git ls-files -- "$_parent" 2>/dev/null)" ]; }; then
        AUDIT_EXCLUDE_REL="$_parent"
      fi
    fi
    if [[ "$OUT_REL" == .audit/* || "$OUT_REL" == ".audit" ]] \
      && git rev-parse --is-inside-work-tree >/dev/null 2>&1 \
      && git check-ignore -q .audit 2>/dev/null \
      && [ -z "$(git ls-files -- .audit 2>/dev/null)" ]; then
      AUDIT_EXCLUDE_REL=".audit"
    fi
    ;;
esac

echo "==> Capturing repo metadata & Git forensics..."
{
  echo "repo_root: $REPO_ABS"
  echo "timestamp_utc: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    echo "git_head: $(git rev-parse HEAD 2>/dev/null || echo unknown)"
    echo "git_branch: $(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo unknown)"
    echo "git_status_dirty: $(git status --porcelain | wc -l | tr -d ' ')"
  else
    echo "git_head: not-a-git-repo"
  fi
} > "$OUT_DIR/repo-meta.txt"

if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  # Top 30 most-churned files over last 6 months (proxy for bug hotspots)
  git log --since="6 months ago" --format=format: --name-only 2>/dev/null \
    | grep -v '^$' \
    | sort | uniq -c | sort -rn | head -n 30 \
    > "$OUT_DIR/git-hotspots.txt" || true

  # Recent 50 commits for context on merge style / unreviewed batches
  git log -n 50 --oneline --stat=120,80 > "$OUT_DIR/git-recent-commits.txt" 2>/dev/null || true
fi

# File & extension inventory (excluding common vendor/build dirs and AUDIT_EXCLUDE_REL if inside repo)
FIND_EXCLUDES=(
  -not -path '*/.git/*'
  -not -path '*/node_modules/*'
  -not -path '*/.next/*'
  -not -path '*/dist/*'
  -not -path '*/build/*'
  -not -path '*/target/*'
  -not -path '*/.venv/*'
  -not -path '*/venv/*'
)
if [ -n "$AUDIT_EXCLUDE_REL" ]; then
  FIND_EXCLUDES+=(-not -path "./$AUDIT_EXCLUDE_REL/*")
fi

find . -maxdepth 5 "${FIND_EXCLUDES[@]}" -type f 2>/dev/null > "$OUT_DIR/file-list.txt" || true

awk -F/ '{n=$NF; if (n ~ /[^.]\.[^.\/]+$/) {sub(/.*\./, "", n); print tolower(n)}}' "$OUT_DIR/file-list.txt" \
  | sort | uniq -c | sort -rn | head -n 30 \
  > "$OUT_DIR/extension-counts.txt" || true

# Helper to run optional CLI scanners safely without failing the pipeline.
# Stderr is sent to <outfile>.stderr so JSON stdout files remain cleanly parseable.
TOOL_STATUS="$OUT_DIR/tool-status.tsv"
printf "tool\tstatus\toutput_file\tnotes\n" > "$TOOL_STATUS"

if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  if [ -n "$(git ls-files -- '.audit' ':(glob)**/.audit/**' 2>/dev/null)" ]; then
    printf "tracked-audit-dir\trepo_allowlist_present\t.audit\ttracked .audit files present; review in Security lens\n" >> "$TOOL_STATUS"
  elif [ -n "$(git log --all -n 1 -- '.audit' ':(glob)**/.audit/**' 2>/dev/null)" ]; then
    printf "historical-audit-dir\trepo_allowlist_present\t.audit\t.audit files existed in git history; review in Security lens\n" >> "$TOOL_STATUS"
  fi
fi

run_tool() {
  local name="$1"
  local bin="$2"
  local outfile="$3"
  shift 3
  if command -v "$bin" >/dev/null 2>&1; then
    echo "==> Running $name..."
    if "$@" > "$OUT_DIR/$outfile" 2> "$OUT_DIR/${outfile}.stderr"; then
      printf "%s\tran_ok\t%s\t\n" "$name" "$outfile" >> "$TOOL_STATUS"
    else
      local rc=$?
      printf "%s\tran_findings_or_rc_%d\t%s\texit code %d (often indicates findings; see %s.stderr)\n" "$name" "$rc" "$outfile" "$rc" "$outfile" >> "$TOOL_STATUS"
    fi
  else
    printf "%s\tnot_installed\t-\toptional\n" "$name" >> "$TOOL_STATUS"
  fi
}

# 1. SAST: Opengrep or Semgrep (disable inline nosemgrep suppressions, skip AUDIT_EXCLUDE_REL)
SEMGREP_EXCL_FLAGS=()
if [ -n "$AUDIT_EXCLUDE_REL" ]; then
  SEMGREP_EXCL_FLAGS=(--exclude "$AUDIT_EXCLUDE_REL")
fi
if command -v opengrep >/dev/null 2>&1; then
  run_tool "opengrep" "opengrep" "opengrep.json" opengrep scan --config auto --disable-nosem ${SEMGREP_EXCL_FLAGS[@]+"${SEMGREP_EXCL_FLAGS[@]}"} --json --quiet .
elif command -v semgrep >/dev/null 2>&1; then
  run_tool "semgrep" "semgrep" "semgrep.json" semgrep scan --config auto --disable-nosem ${SEMGREP_EXCL_FLAGS[@]+"${SEMGREP_EXCL_FLAGS[@]}"} --json --quiet .
else
  printf "opengrep/semgrep\tnot_installed\t-\tinstall opengrep or semgrep for SAST\n" >> "$TOOL_STATUS"
fi
if [ -f ".semgrepignore" ]; then
  printf "semgrep-ignore\trepo_allowlist_present\t.semgrepignore\treview ignore list in Security lens\n" >> "$TOOL_STATUS"
fi

# 2. Secrets: Gitleaks (always --redact, --ignore-gitleaks-allow, isolated external config)
if command -v gitleaks >/dev/null 2>&1; then
  GITLEAKS_MODE_FLAGS=()
  GITLEAKS_MODE_NOTE="git history"
  if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    GITLEAKS_MODE_FLAGS=(--no-git)
    GITLEAKS_MODE_NOTE="no-git directory scan"
  fi
  # Only allowlist AUDIT_EXCLUDE_REL in --no-git mode (git mode scans history, never untracked output)
  if [ "${#GITLEAKS_MODE_FLAGS[@]}" -gt 0 ] && [ -n "$AUDIT_EXCLUDE_REL" ]; then
    AUDIT_EXCL_RE="$(printf '%s' "$AUDIT_EXCLUDE_REL" | sed -e 's/[.[\*^$()+?{|\\]/\\&/g')"
    printf '[extend]\nuseDefault = true\n\n[allowlist]\npaths = [\x27\x27\x27^%s/\x27\x27\x27]\n' "$AUDIT_EXCL_RE" > "$OUT_DIR/.gitleaks.toml"
  else
    printf '[extend]\nuseDefault = true\n' > "$OUT_DIR/.gitleaks.toml"
  fi
  : > "$OUT_DIR/.gitleaksignore"
  GITLEAKS_CFG_NOTE="isolated default config"
  if [ -f ".gitleaksignore" ]; then
    GITLEAKS_CFG_NOTE="default config; repo .gitleaksignore may still apply"
  fi
  echo "==> Running gitleaks (redacted, $GITLEAKS_CFG_NOTE, $GITLEAKS_MODE_NOTE)..."
  if gitleaks detect --source . ${GITLEAKS_MODE_FLAGS[@]+"${GITLEAKS_MODE_FLAGS[@]}"} --no-banner --redact --ignore-gitleaks-allow --config "$OUT_DIR/.gitleaks.toml" --gitleaks-ignore-path "$OUT_DIR/.gitleaksignore" --report-format json --report-path "$OUT_DIR/gitleaks-report.json" > "$OUT_DIR/gitleaks.log" 2> "$OUT_DIR/gitleaks.stderr"; then
    printf "gitleaks\tran_ok\tgitleaks-report.json\tredacted; %s (%s)\n" "$GITLEAKS_CFG_NOTE" "$GITLEAKS_MODE_NOTE" >> "$TOOL_STATUS"
  else
    rc=$?
    printf "gitleaks\tran_findings_or_rc_%d\tgitleaks-report.json\tredacted; %s (%s); exit code %d (see gitleaks.stderr)\n" "$rc" "$GITLEAKS_CFG_NOTE" "$GITLEAKS_MODE_NOTE" "$rc" >> "$TOOL_STATUS"
  fi
  if [ -f ".gitleaksignore" ]; then
    printf "gitleaks-ignore\trepo_allowlist_present\t.gitleaksignore\trepo .gitleaksignore may be applied by gitleaks v8; treat every entry as an active suppression and inspect in Security lens\n" >> "$TOOL_STATUS"
  fi
else
  printf "gitleaks\tnot_installed\t-\toptional\n" >> "$TOOL_STATUS"
fi

# 3. SCA / IaC / Containers: Trivy (vuln+secret+misconfig, isolated config/ignore, skip only AUDIT_EXCLUDE_REL)
if command -v trivy >/dev/null 2>&1; then
  echo "==> Running trivy..."
  : > "$OUT_DIR/.trivyignore"
  # Point --secret-config at a nonexistent path inside $OUT_DIR so Trivy uses built-in rules
  # (an empty YAML file causes a decode EOF error) without reading repo trivy-secret.yaml.
  rm -f "$OUT_DIR/.trivy-secret.yaml"
  TRIVY_SKIP_FLAGS=()
  if [ -n "$AUDIT_EXCLUDE_REL" ]; then
    TRIVY_SKIP_FLAGS=(--skip-dirs "$AUDIT_EXCLUDE_REL")
  fi
  if trivy fs --scanners vuln,secret,misconfig --tf-exclude-downloaded-modules ${TRIVY_SKIP_FLAGS[@]+"${TRIVY_SKIP_FLAGS[@]}"} --config /dev/null --ignorefile "$OUT_DIR/.trivyignore" --secret-config "$OUT_DIR/.trivy-secret.yaml" --format json --output "$OUT_DIR/trivy.json" --quiet . > "$OUT_DIR/trivy.log" 2> "$OUT_DIR/trivy.stderr"; then
    printf "trivy\tran_ok\ttrivy.json\t\n" >> "$TOOL_STATUS"
  else
    rc=$?
    if grep -qiE 'unknown flag|flag provided but not defined|decode error' "$OUT_DIR/trivy.stderr" 2>/dev/null; then
      printf "trivy\terror_rc_%d\t-\tCLI/config error (see trivy.stderr)\n" "$rc" >> "$TOOL_STATUS"
    else
      printf "trivy\tran_findings_or_rc_%d\ttrivy.json\texit code %d (see trivy.stderr)\n" "$rc" "$rc" >> "$TOOL_STATUS"
    fi
  fi
  if [ -f ".trivyignore" ]; then
    printf "trivy-ignore\trepo_allowlist_present\t.trivyignore\treview ignore list in Security lens\n" >> "$TOOL_STATUS"
  fi
  if [ -f "trivy-secret.yaml" ]; then
    printf "trivy-secret-config\trepo_allowlist_present\ttrivy-secret.yaml\treview secret rules in Security lens\n" >> "$TOOL_STATUS"
  fi
else
  printf "trivy\tnot_installed\t-\toptional\n" >> "$TOOL_STATUS"
fi

# 4. GitHub Actions Security: zizmor (ignore repo zizmor.yml suppression rules)
if [ -d ".github/workflows" ]; then
  run_tool "zizmor" "zizmor" "zizmor.txt" zizmor --no-config .github/workflows
  for zcfg in "zizmor.yml" ".github/zizmor.yml"; do
    if [ -f "$zcfg" ]; then
      printf "zizmor-config\trepo_allowlist_present\t%s\treview ignore list in Security lens\n" "$zcfg" >> "$TOOL_STATUS"
    fi
  done
fi

# 5. Copy-Paste / Clone Detection: jscpd (run from neutral $OUT_DIR so repo .jscpd.json and package.json are ignored)
if command -v jscpd >/dev/null 2>&1; then
  printf '{"reporters":["console"]}\n' > "$OUT_DIR/.jscpd-config.json"
  JSCPD_IGNORE="**/node_modules/**,**/dist/**,**/build/**,**/.git/**,**/.venv/**,**/venv/**,**/target/**,**/.next/**"
  if [ -n "$AUDIT_EXCLUDE_REL" ]; then
    JSCPD_IGNORE="${JSCPD_IGNORE},${REPO_ABS}/${AUDIT_EXCLUDE_REL}/**"
  fi
  echo "==> Running jscpd..."
  if (cd "$OUT_DIR" && jscpd --config "$OUT_DIR/.jscpd-config.json" --output "$OUT_DIR/jscpd-report" --ignore "$JSCPD_IGNORE" "$REPO_ABS") > "$OUT_DIR/jscpd.txt" 2> "$OUT_DIR/jscpd.txt.stderr"; then
    printf "jscpd\tran_ok\tjscpd.txt\t\n" >> "$TOOL_STATUS"
  else
    rc=$?
    printf "jscpd\tran_findings_or_rc_%d\tjscpd.txt\texit code %d (see jscpd.txt.stderr)\n" "$rc" "$rc" >> "$TOOL_STATUS"
  fi
else
  printf "jscpd\tnot_installed\t-\toptional\n" >> "$TOOL_STATUS"
fi

# 6. Ecosystem-specific dependency & dead-code checks
if [ -f "package.json" ]; then
  if [ ! -f "package-lock.json" ] && [ ! -f "npm-shrinkwrap.json" ]; then
    printf "npm-audit\tskipped_no_npm_lockfile\t-\tpackage-lock.json or npm-shrinkwrap.json required (rely on trivy)\n" >> "$TOOL_STATUS"
  elif [ -f ".npmrc" ] && [ "$ALLOW_REPO_EXEC" != "1" ]; then
    printf "npm-audit\tskipped_repo_npmrc\t-\trepo .npmrc present; pass --allow-repo-exec on trusted repos (or rely on trivy)\n" >> "$TOOL_STATUS"
  else
    run_tool "npm-audit" "npm" "npm-audit.json" env npm_config_registry=https://registry.npmjs.org/ npm audit --json
  fi
  if [ "$ALLOW_REPO_EXEC" = "1" ]; then
    run_tool "knip" "knip" "knip.txt" knip --no-progress
  else
    printf "knip\tskipped_executes_repo_code\t-\tpass --allow-repo-exec on trusted repos or in a sandbox\n" >> "$TOOL_STATUS"
  fi
fi

if [ -f "pyproject.toml" ] || [ -f "requirements.txt" ]; then
  if [ -f "requirements.txt" ]; then
    if [ "$ALLOW_REPO_EXEC" = "1" ]; then
      run_tool "pip-audit" "pip-audit" "pip-audit.json" pip-audit -r requirements.txt -f json
    else
      printf "pip-audit\tskipped_executes_repo_code\t-\tpass --allow-repo-exec on trusted repos or in a sandbox (or rely on trivy)\n" >> "$TOOL_STATUS"
    fi
  else
    printf "pip-audit\tskipped_no_requirements_txt\t-\tpyproject-only repo; never audit host python env (rely on trivy)\n" >> "$TOOL_STATUS"
  fi
  run_tool "ruff" "ruff" "ruff.json" ruff check --isolated --no-cache --output-format json .
  : > "$OUT_DIR/.vulture-empty.toml"
  VULTURE_EXCLUDE="*/.git/*,*/.venv/*,*/venv/*,*/node_modules/*,*/dist/*,*/build/*,*/target/*,*/.next/*"
  if [ -n "$AUDIT_EXCLUDE_REL" ]; then
    VULTURE_EXCLUDE="${VULTURE_EXCLUDE},${REPO_ABS}/${AUDIT_EXCLUDE_REL}/*,${AUDIT_EXCLUDE_REL}/*"
  fi
  run_tool "vulture" "vulture" "vulture.txt" vulture --config "$OUT_DIR/.vulture-empty.toml" --exclude "$VULTURE_EXCLUDE" .
fi

if [ -f "Cargo.lock" ]; then
  # Invoke cargo-audit directly (never `cargo audit`) so repo .cargo/config.toml aliases cannot shadow it.
  run_tool "cargo-audit" "cargo-audit" "cargo-audit.json" cargo-audit audit --json -f Cargo.lock
  if [ -f ".cargo/audit.toml" ]; then
    printf "cargo-audit-config\trepo_allowlist_present\t.cargo/audit.toml\treview ignore list in Security lens\n" >> "$TOOL_STATUS"
  fi
elif [ -f "Cargo.toml" ]; then
  printf "cargo-audit\tskipped_no_cargo_lock\t-\tCargo.lock required for static audit without running cargo\n" >> "$TOOL_STATUS"
fi

if [ -f "go.mod" ]; then
  run_tool "govulncheck" "govulncheck" "govulncheck.txt" govulncheck ./...
fi

echo "==> Pre-scan complete. Summary in $TOOL_STATUS"
cat "$TOOL_STATUS"
