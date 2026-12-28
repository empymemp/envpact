# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-28

### Added
- Multi-language environment variable source code scanner (TypeScript, JavaScript, JSX/TSX, Vue/Svelte/Astro, Python, Go, Docker, Docker Compose, Shell) with comment stripping and `.gitignore` support.
- Full `.env` parser supporting multiline quoted strings, escapes, `export`, duplicate key detection, and `# @envpact ...` inline contract annotations.
- 10 built-in contract, validation, hygiene, and security rules (`EP001`–`EP010`), including secret leak detection (`EP006`) and public client-bundle secret exposure guard (`EP010`).
- CLI commands: `check`, `sync`, `generate-types`, `init`, `explain`, and `rules`.
- 5 output reporters: Pretty ANSI, JSON, GitHub Actions annotations, SARIF 2.1.0, and Markdown.
- Composite GitHub Action (`action.yml`) and programmatic TypeScript SDK exports.
