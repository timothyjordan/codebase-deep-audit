# Security Policy

## Reporting a Vulnerability

Please **do not** report security vulnerabilities through public GitHub issues.

Instead, use GitHub's **Private Vulnerability Reporting** ("Report a vulnerability" in the repository's **Security** tab) to send a private report with:

- A description of the vulnerability and its impact (for example, command/shell injection in `prescan.sh` or issue adapters, unsafe file handling, or prompt-injection bypasses in `almost-yolo`).
- Minimal steps to reproduce.

We will acknowledge reports and coordinate a fix before public disclosure.

## Trust Model & Safety Boundaries

- **Default read-only audit (Stages 0–4):** Designed to treat the audited repository as untrusted. `prescan.sh` isolates scanner configs, uses `umask 077` for outputs, redacts secret reports, and skips tools that execute repository config/code (`knip`, `pip-audit`, `npm audit` with repo `.npmrc`) unless `--allow-repo-exec` is explicitly passed.
- **Opt-in `almost-yolo` mode (Stage 6) and `--allow-repo-exec`:** Executing repository test/build/lint commands or config-importing tools runs code controlled by the audited repository. Only enable these on trusted repositories or inside an isolated sandbox without sensitive host credentials.
