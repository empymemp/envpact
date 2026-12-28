# Contributing to envpact

Thank you for considering contributing to **envpact**! Every bug report, feature suggestion, documentation improvement, and pull request helps make environment configuration safer for everyone.

## Development Setup

Requirements:
- Node.js `>= 20.0.0`
- npm `>= 10`

```bash
git clone https://github.com/empymemp/envpact.git
cd envpact
npm install
npm run typecheck
npm test
```

## Project Architecture

- `src/parser/` — `.env` parser & `@envpact` annotation directive parser
- `src/scanner/` — `.gitignore` matcher & multi-language source code scanner
- `src/security/` — Secret signature & entropy detector, placeholder detector, client-prefix exposure guard
- `src/analyzer/` — Value type validators and contract analysis engine (`EP001`–`EP010`)
- `src/commands/` — `sync`, `generate-types`, and `init` commands
- `src/reporters/` — Pretty, JSON, GitHub Actions, SARIF 2.1.0, and Markdown formatters
- `src/cli.ts` — Zero-dependency CLI entry logic using `node:util` `parseArgs`
- `test/` — Unit and end-to-end test suite using `node:test`

## Guidelines

1. **Keep zero runtime dependencies.** Prefer Node.js built-ins (`node:fs`, `node:path`, `node:crypto`, `node:util`) so `envpact` stays fast and lightweight.
2. **Never log raw secret values.** Always redact sensitive values and use SHA-256 fingerprints in diagnostics.
3. **Add tests for every rule, language pattern, or bug fix.** Run `npm run typecheck && npm test` before submitting.
4. **Use clear, focused PRs.** Reference any related issue in your PR description.
