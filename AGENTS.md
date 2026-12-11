# AGENTS.md

> Precedence: closer subdirectory `AGENTS.md` files override root rules for their subtree, and direct user instructions in chat override file rules. Keep this root file as a concise Tier 1 map; place deep domain docs and runbooks in `.agents/references/` or `docs/`. Content outside `<!-- reporig:start -->` and `<!-- reporig:end -->` is owned by maintainers.

## This project

**codebase-deep-audit**: Multi-stage, multi-agent Agent Skill for deep, evidence-backed codebase audits and optional autonomous green-PR remediation. (Package manager: `unknown`)

| Action | Command |
|---|---|
| Unit tests | `node --test skills/codebase-deep-audit/scripts/*.test.mjs` |

## Context map

- **Specs and plans:** Read and write approved specs and implementation plans in `docs/superpowers/specs/` and `docs/superpowers/plans/`.
- **Codebase evaluation research:** `docs/codebase-evaluation-research.md`

## Repo boundaries

- Protected or generated paths: none listed yet (document generated, vendor, or migration directories here).

<!-- reporig:start -->
<!-- Managed by /reporig (.agents/reporig.json). Edit outside this fence or run /reporig to reconfigure. -->

## Workflow rules

1. **Sync first:** Check `git status` and pull the latest default branch from origin before starting new work.

2. **Branching:** Create a focused feature branch from the default branch before editing code; never commit directly to `main`.

3. **Intent and planning:** Write and get user approval on a spec and implementation plan in `docs/superpowers/specs/` and `docs/superpowers/plans/` before non-trivial code changes.

4. **Verification oracle:** Verify against written specs as a black-box oracle rather than mirroring implementation details.

5. **Pre-commit checks:** Run `node --test skills/codebase-deep-audit/scripts/*.test.mjs` and confirm green output before committing.

6. **Commit and push cadence:** Commit atomically after each completed plan task; push the feature branch once all planned tasks and local checks pass.

7. **PR and merge gate:** Push feature branch when automated checks pass, open a PR with step-by-step verification instructions, monitor for roborev feedback, fix any issues, and notify the user with a plain-language summary when green. Never merge without explicit user approval. Confirm GitHub Actions checks pass.

8. **Issue tracking:** Track all work in Linear (project: `codebase-deep-audit`) through `Todo` -> `In Progress` -> `In Review` -> `Done`. Reference exact issue IDs in commits and PRs only when directly addressed.

## Autonomy boundaries

- **Always (autonomous):** Run local read-only repo inspection, linters, typechecks, and test suites.
- **Ask first (human gate):**
  1. Install new third-party dependencies.
  2. Edit applied database migrations or public API contracts.
  3. Modify CI/CD workflows or deployment configurations.
  4. Modify any sibling or external repository.
- **Never (hard stops):**
  1. Commit, print, or expose `.env` files, API keys, tokens, or secrets.
  2. Hand-edit lockfiles or generated directories instead of running the package manager or generator.
  3. Delete or weaken failing spec tests to force a green build without user triage.
  4. Commit directly to `main` or force-push shared branches.

## Tooling & references

- **SDLC providers:** Source: GitHub (`gh` CLI or GitHub MCP). Issues: Linear (project: `codebase-deep-audit`). CI: GitHub Actions.
- **Vendored skills:** Load repository skills from `.agents/skills/` (linked at `.claude/skills/`; run `/reporig` to reconfigure workflows or update vendored packs).
- **Workflow spine:** Follow `obra/superpowers` skills in `.agents/skills/` across discovery, planning, implementation, and review.
- **Craft and domain packs:** Apply `cloudflare/security-audit-skill`, `trailofbits/skills#appsec`, `blader/humanizer`, `vercel-labs/agent-skills#writing-guidelines` from `.agents/skills/`.
- **Linear CLI fallback:** Prefer the connected Linear MCP server; when unavailable in remote sessions, read and follow `.agents/references/linear-cli-shim.md` to bootstrap `.agents/references/linear-cli.mjs` (never hardcode keys).

## Writing style

- Use plain, direct English in specs, code comments, commit messages, PR descriptions, and documentation; avoid filler and buzzwords.
<!-- reporig:end -->
