# envpact

**Zero-dependency environment variable contract validator, secret leak guard, and TypeScript type generator for polyglot repositories.**

`envpact` keeps your source code, `.env.example` contract, and `.env` files in sync—catching undocumented variables, invalid config types, real credentials accidentally committed to `.env.example`, and sensitive secrets accidentally prefixed with `NEXT_PUBLIC_` / `VITE_` before they ever reach production.

---

## Why envpact?

- **Zero runtime dependencies** — instant CLI startup, minimal supply-chain footprint.
- **Polyglot source code scanner** — detects env usages across **TypeScript / JavaScript** (`process.env`, `import.meta.env`, `Bun.env`, `Deno.env.get`, destructuring & defaults), **Python** (`os.environ`, `os.getenv`), **Go** (`os.Getenv`, `os.LookupEnv`), **Docker / Compose / Shell** (`${VAR}`), while ignoring comments and respecting `.gitignore`.
- **Inline contract annotations** — define types (`url`, `port`, `boolean`, `integer`, `email`, `json`, `enum(...)`, `regex(...)`, `secret`), `minLength`, and `required=false` right inside `.env.example`.
- **Security-first checks** — catches leaked AWS/GitHub/Stripe/OpenAI/Anthropic/Slack/Google/PEM/JWT secrets in `.env.example` (never prints raw secrets; always redacts with SHA-256 fingerprint) and flags browser-exposed secrets (`NEXT_PUBLIC_JWT_SECRET`, `VITE_DATABASE_URL`, etc.).
- **Auto-sync & TypeScript codegen** — run `envpact sync` to update `.env.example` from code, and `envpact generate-types` to emit strongly typed `env.d.ts` (`NodeJS.ProcessEnv` + `ImportMetaEnv`).
- **Built for CI & GitHub Code Scanning** — outputs Pretty ANSI, JSON, GitHub Actions annotations, Markdown summaries, and **SARIF 2.1.0**.

---

## Quick Start

```bash
# Run a full audit on the current repository
npx envpact check

# Validate a specific .env file against .env.example and source code
npx envpact check --env .env.production --strict

# Sync newly discovered variables from source code into .env.example
npx envpact sync

# Generate TypeScript declarations (env.d.ts) from .env.example
npx envpact generate-types --out src/env.d.ts

# Scaffold envpact.config.json + .env.example
npx envpact init
```

Or install as a dev dependency:

```bash
npm install -D envpact
```

---

## Inline Contract Annotations (`.env.example`)

Annotate variables in `.env.example` using `# @envpact ...` comments:

```dotenv
# Primary Postgres connection string
# @envpact type=url required=true
DATABASE_URL=postgres://postgres:changeme@localhost:5432/app

# @envpact type=port default=3000
PORT=3000

# @envpact type=enum(development,staging,production)
APP_STAGE=development

# @envpact type=secret minLength=32 required=true
JWT_SECRET=replace-with-32-char-secret

# @envpact type=boolean required=false
ENABLE_METRICS=false

# @envpact type=url
NEXT_PUBLIC_API_URL=https://api.example.com
```

### Supported Annotation Attributes

| Attribute | Example | Description |
| --- | --- | --- |
| `type` | `type=port`, `type=url`, `type=enum(a,b)`, `type=regex(^v\d+$)` | Built-in types: `string`, `number`, `integer`, `port`, `boolean`, `url`, `email`, `json`, `secret`, `enum(...)`, `regex(...)` |
| `required` | `required=true` / `required=false` | Whether the variable must be present and non-empty in target `.env` files |
| `optional` | `optional` / `optional=true` | Shorthand for `required=false` |
| `minLength` / `maxLength` | `minLength=32` | Minimum / maximum character length |
| `default` | `default=3000` | Marks variable as having a default value (optional in `.env` and `env.d.ts`) |
| `allowPublic` | `allowPublic=true` | Explicitly allows a client-prefixed variable that matches a sensitive naming heuristic |
| `deprecated` | `deprecated="Use NEW_API_URL"` | Emits `@deprecated` JSDoc in generated TypeScript types |

---

## Built-in Rules

Run `envpact rules` to list all rules, or `envpact explain <RULE_ID>` for details.

| Rule | Name | Default | Category | Description |
| --- | --- | --- | --- | --- |
| `EP001` | `undocumented-var` | `error` | Contract | Env var referenced in code is missing from `.env.example` |
| `EP002` | `unused-var` | `warn` | Contract | Env var declared in `.env.example` is never referenced in code |
| `EP003` | `missing-in-env` | `error` | Contract | Required contract variable is missing or empty in target `.env` |
| `EP004` | `extra-in-env` | `warn` | Contract | Target `.env` defines an undocumented variable |
| `EP005` | `type-mismatch` | `error` | Validation | Value in target `.env` violates its contract type/constraints |
| `EP006` | `secret-in-example` | `error` | Security | Likely real secret/credential detected in `.env.example` |
| `EP007` | `placeholder-in-env` | `warn` | Validation | Unreplaced placeholder (`changeme`, `TODO`, etc.) left in `.env` |
| `EP008` | `duplicate-key` | `error` | Hygiene | Duplicate key declared in the same `.env` file |
| `EP009` | `invalid-key-name` | `warn` | Hygiene | Key does not follow POSIX `UPPER_SNAKE_CASE` convention |
| `EP010` | `client-secret-exposure` | `error` | Security | Secret-like variable uses a public client prefix (`NEXT_PUBLIC_`, `VITE_`, etc.) |

---

## Configuration (`envpact.config.json`)

Optional project-level configuration:

```json
{
  "exampleFile": ".env.example",
  "envFiles": [],
  "scanCode": true,
  "strict": false,
  "failOn": "error",
  "ignoreVars": ["CUSTOM_RUNTIME_VAR"],
  "ignoreDirs": ["generated"],
  "rules": {
    "EP002": "off"
  },
  "contracts": {
    "API_PORT": {
      "type": "port",
      "required": true
    }
  }
}
```

---

## GitHub Action & SARIF Code Scanning

Add `envpact` to your CI workflow in a few lines:

```yaml
name: Env Contract Check
on: [push, pull_request]

jobs:
  envpact:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      security-events: write
    steps:
      - uses: actions/checkout@v4
      - uses: empymemp/envpact@v0.1.0
        with:
          example-file: .env.example
          format: github
          sarif-file: envpact.sarif
      - uses: github/codeql-action/upload-sarif@v3
        if: always()
        with:
          sarif_file: envpact.sarif
```

---

## Programmatic TypeScript SDK

```ts
import { checkProject, formatReport, generateTypes } from 'envpact';

const result = checkProject({
  cwd: process.cwd(),
  exampleFile: '.env.example',
  envFiles: ['.env'],
});

console.log(formatReport(result, 'pretty'));

if (!result.summary.passed) {
  process.exit(1);
}

generateTypes({ cwd: process.cwd(), outFile: 'src/env.d.ts' });
```

---

## Contributing

Contributions, bug reports, and new language/secret detectors are welcome! Please read [CONTRIBUTING.md](./CONTRIBUTING.md) before opening a pull request.

## Security

Please review [SECURITY.md](./SECURITY.md) for responsible disclosure guidelines.

## License

[MIT](./LICENSE)
