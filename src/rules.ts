import type { RuleId, Severity } from './types.js';

export interface RuleDefinition {
  id: RuleId;
  name: string;
  defaultSeverity: Exclude<Severity, 'off'>;
  shortDescription: string;
  fullDescription: string;
  remediation: string;
  category: 'contract' | 'validation' | 'security' | 'hygiene';
}

export const RULES: Record<RuleId, RuleDefinition> = {
  EP001: {
    id: 'EP001',
    name: 'undocumented-var',
    defaultSeverity: 'error',
    category: 'contract',
    shortDescription: 'Environment variable used in source code is missing from .env.example.',
    fullDescription:
      'Source code references an environment variable that is not declared in the contract file (.env.example). New contributors and CI pipelines can miss required configuration.',
    remediation:
      'Add the variable to .env.example (or run `envpact sync`), or add it to `ignoreVars` in envpact.config.json if it is provided implicitly by the platform.',
  },
  EP002: {
    id: 'EP002',
    name: 'unused-var',
    defaultSeverity: 'warn',
    category: 'contract',
    shortDescription: 'Environment variable declared in .env.example is never referenced in source code.',
    fullDescription:
      'A variable exists in .env.example but no usage was detected across scanned source files. Stale variables add configuration bloat and confuse operators.',
    remediation:
      'Remove the unused variable from .env.example (or run `envpact sync --prune`), or keep it documented if consumed externally by infrastructure tooling.',
  },
  EP003: {
    id: 'EP003',
    name: 'missing-in-env',
    defaultSeverity: 'error',
    category: 'contract',
    shortDescription: 'Required contract variable is missing or empty in the target .env file.',
    fullDescription:
      'A variable declared as required in .env.example (or envpact.config.json) is absent or empty in an active environment file.',
    remediation:
      'Provide a valid value in the target .env file, or mark the variable as optional with `# @envpact required=false` in .env.example.',
  },
  EP004: {
    id: 'EP004',
    name: 'extra-in-env',
    defaultSeverity: 'warn',
    category: 'contract',
    shortDescription: 'Target .env file contains a variable not documented in .env.example.',
    fullDescription:
      'An active .env file defines a key that does not exist in .env.example, causing configuration drift between environments.',
    remediation:
      'Document the variable in .env.example with a safe sample value, or remove it if obsolete.',
  },
  EP005: {
    id: 'EP005',
    name: 'type-mismatch',
    defaultSeverity: 'error',
    category: 'validation',
    shortDescription: 'Variable value does not satisfy its contract type or constraint.',
    fullDescription:
      'The value in the target .env file violates the type, enum, regex, or length constraints specified via `# @envpact ...` annotations or envpact.config.json.',
    remediation:
      'Update the variable value to match its declared contract type (e.g., port 1-65535, valid URL, boolean, enum member, or minimum secret length).',
  },
  EP006: {
    id: 'EP006',
    name: 'secret-in-example',
    defaultSeverity: 'error',
    category: 'security',
    shortDescription: 'Potential real secret or credential detected in a committed template file.',
    fullDescription:
      'A value in .env.example matches known credential signatures (AWS, GitHub, Stripe, OpenAI, private keys, JWTs) or high-entropy secret patterns. Template files are committed to version control and must never contain real credentials.',
    remediation:
      'Rotate the exposed credential immediately if it is real, and replace the value in .env.example with an obvious placeholder such as `replace-with-your-api-key`.',
  },
  EP007: {
    id: 'EP007',
    name: 'placeholder-in-env',
    defaultSeverity: 'warn',
    category: 'validation',
    shortDescription: 'Placeholder or template value is still present in an active .env file.',
    fullDescription:
      'An active .env file appears to contain an unreplaced placeholder (such as `changeme`, `your_api_key_here`, `TODO`, or `replace-me`).',
    remediation:
      'Replace the placeholder with an actual environment-appropriate value before running or deploying.',
  },
  EP008: {
    id: 'EP008',
    name: 'duplicate-key',
    defaultSeverity: 'error',
    category: 'hygiene',
    shortDescription: 'Environment variable key is declared more than once in the same file.',
    fullDescription:
      'Duplicate keys in a .env file cause silent overrides whose behavior varies across dotenv parsers.',
    remediation:
      'Remove the duplicate declaration so each key is defined exactly once per file.',
  },
  EP009: {
    id: 'EP009',
    name: 'invalid-key-name',
    defaultSeverity: 'warn',
    category: 'hygiene',
    shortDescription: 'Environment variable name does not follow POSIX UPPER_SNAKE_CASE convention.',
    fullDescription:
      'Non-standard environment variable names (containing lowercase characters, hyphens, or leading digits) can fail across POSIX shells, Docker, and cloud runtimes.',
    remediation:
      'Rename the key to match `^[A-Z][A-Z0-9_]*$` (UPPER_SNAKE_CASE).',
  },
  EP010: {
    id: 'EP010',
    name: 'client-secret-exposure',
    defaultSeverity: 'error',
    category: 'security',
    shortDescription: 'Secret-like variable uses a public client-bundle prefix.',
    fullDescription:
      'Variables prefixed with NEXT_PUBLIC_, VITE_, REACT_APP_, NUXT_PUBLIC_, or PUBLIC_ are embedded into browser JavaScript bundles. Combining a public prefix with a sensitive name (SECRET, PRIVATE, PASSWORD, SERVICE_ROLE, DATABASE_URL, API_SECRET, etc.) leaks credentials to end users.',
    remediation:
      'Remove the public prefix and access this secret exclusively on the server side. If this variable is genuinely non-sensitive (e.g., a public publishable key), add `# @envpact allowPublic=true` above its declaration.',
  },
};

export const ALL_RULE_IDS = Object.keys(RULES) as RuleId[];

export function getRule(id: string): RuleDefinition | undefined {
  const normalized = id.toUpperCase() as RuleId;
  return RULES[normalized];
}
