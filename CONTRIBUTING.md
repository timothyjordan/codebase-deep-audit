# Contributing to codebase-deep-audit

Contributions are welcome, whether they are bug reports, prompt or lens improvements, script hardening, or documentation fixes.

## Ways to Contribute

- **Report a bug or suggest an improvement:** Open a [GitHub Issue](https://github.com/timothyjordan/codebase-deep-audit/issues) with the coding harness you used, what happened, and how to reproduce it.
- **Submit a pull request:** Fork the repository, create a focused branch from `main`, and open a PR with clear verification steps.

## Local Setup & Checks

The bundled scripts have zero external runtime dependencies and require only `bash`, `git`, and Node.js 18+.

Run the checks before committing or opening a PR:

```bash
# Run unit tests for prescan, validator, and issue renderer
node --test skills/codebase-deep-audit/scripts/*.test.mjs

# Verify shell script syntax
bash -n skills/codebase-deep-audit/scripts/prescan.sh
```

## Guidelines

- **Follow the Agent Skills specification:** Keep [`skills/codebase-deep-audit/SKILL.md`](skills/codebase-deep-audit/SKILL.md) frontmatter restricted to standard [Agent Skills](https://agentskills.io/specification) fields (`name`, `description`, `license`, `compatibility`, `metadata`, `allowed-tools`) and keep detailed playbooks in `references/`.
- **Keep scripts zero-dependency and safe on untrusted repos:** Default audit scripts (`prescan.sh`, `validate-findings.mjs`, `render-issue-body.mjs`) must not require `npm install`, must avoid shell interpolation of untrusted repository text, and must not execute repo-controlled code unless explicitly gated behind `--allow-repo-exec`.
- **Preserve the read-only default:** Stages 0–4 must never modify tracked source files. Autonomous edits belong strictly behind explicit `almost-yolo` opt-in.
- **Update tests with script changes:** Add or update tests in `skills/codebase-deep-audit/scripts/*.test.mjs` for any behavior change.
- **Keep PRs focused:** One logical change per pull request, with plain, direct descriptions and passing CI checks.

## License

By contributing to this repository, you agree that your contributions will be licensed under the [Apache License, Version 2.0](LICENSE) (see Section 5 of the license).
