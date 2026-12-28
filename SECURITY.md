# Security Policy

## Supported Versions

| Version | Supported |
| --- | --- |
| `0.1.x` | Yes |

## Security Design Principles

- `envpact` operates purely locally on your workspace files and makes **zero network calls**.
- `envpact` **never outputs raw secret values** when reporting `EP006` findings; values are always redacted and identified by a truncated SHA-256 fingerprint.
- `envpact` ships with **zero runtime npm dependencies** to minimize supply-chain risk.

## Reporting a Vulnerability

If you discover a security vulnerability (such as secret leakage in reporter output, ReDoS in regex matching, or path traversal), please do **not** open a public issue.

Instead, report it privately via **GitHub Security Advisories** ("Report a vulnerability" under the repository's Security tab). Please include:
- A clear description of the vulnerability and potential impact
- Minimal reproduction steps or sample input
- Affected version(s)

We aim to acknowledge reports within 48 hours and provide a fix promptly.
