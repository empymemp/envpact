import fs from 'node:fs';
import path from 'node:path';
import type { EnvpactConfig, RuleId, Severity } from './types.js';

export const DEFAULT_IGNORE_DIRS = [
  '.git',
  'node_modules',
  'dist',
  'build',
  '.next',
  '.nuxt',
  '.svelte-kit',
  '.output',
  '.turbo',
  '.cache',
  'coverage',
  '__pycache__',
  '.venv',
  'venv',
  'target',
  'vendor',
  '.test-dist',
  'out',
];

export const DEFAULT_IGNORE_VARS = [
  'NODE_ENV',
  'CI',
  'TZ',
  'PATH',
  'HOME',
  'USER',
  'PWD',
  'SHELL',
  'TERM',
  'LANG',
  'LC_ALL',
  'NO_COLOR',
  'FORCE_COLOR',
  'DEBUG',
  'GITHUB_ACTIONS',
  'GITHUB_STEP_SUMMARY',
  'GITHUB_WORKSPACE',
  'GITHUB_SHA',
  'GITHUB_REF',
  'GITHUB_REPOSITORY',
  'RUNNER_OS',
  'VERCEL',
  'VERCEL_ENV',
  'VERCEL_URL',
  'NETLIFY',
  'MODE',
  'DEV',
  'PROD',
  'SSR',
  'BASE_URL',
];

export const DEFAULT_PUBLIC_PREFIXES = [
  'NEXT_PUBLIC_',
  'VITE_',
  'REACT_APP_',
  'NUXT_PUBLIC_',
  'PUBLIC_',
  'EXPO_PUBLIC_',
  'GATSBY_',
  'ASTRO_PUBLIC_',
];

export const DEFAULT_CONFIG: EnvpactConfig = {
  exampleFile: '.env.example',
  envFiles: [],
  scanCode: true,
  ignoreDirs: [...DEFAULT_IGNORE_DIRS],
  ignoreFiles: ['*.test.*', '*.spec.*', '*.d.ts', '*.min.js', '*.map'],
  ignoreVars: [...DEFAULT_IGNORE_VARS],
  publicPrefixes: [...DEFAULT_PUBLIC_PREFIXES],
  rules: {},
  contracts: {},
  strict: false,
  failOn: 'error',
};

const CONFIG_CANDIDATES = ['envpact.config.json', '.envpactrc.json', '.envpact.json'];

export function findConfigFile(cwd: string, explicitPath?: string): string | null {
  if (explicitPath) {
    const resolved = path.resolve(cwd, explicitPath);
    if (!fs.existsSync(resolved)) {
      throw new Error(`Config file not found: ${resolved}`);
    }
    return resolved;
  }

  for (const candidate of CONFIG_CANDIDATES) {
    const full = path.join(cwd, candidate);
    if (fs.existsSync(full) && fs.statSync(full).isFile()) {
      return full;
    }
  }
  return null;
}

export function loadConfig(cwd: string, explicitPath?: string): EnvpactConfig {
  const configFile = findConfigFile(cwd, explicitPath);
  if (!configFile) {
    return {
      ...DEFAULT_CONFIG,
      ignoreDirs: [...DEFAULT_CONFIG.ignoreDirs],
      ignoreFiles: [...DEFAULT_CONFIG.ignoreFiles],
      ignoreVars: [...DEFAULT_CONFIG.ignoreVars],
      publicPrefixes: [...DEFAULT_CONFIG.publicPrefixes],
      rules: {},
      contracts: {},
    };
  }

  const raw = fs.readFileSync(configFile, 'utf8');
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(raw) as Record<string, unknown>;
  } catch (err) {
    throw new Error(
      `Invalid JSON in config file ${path.relative(cwd, configFile)}: ${(err as Error).message}`
    );
  }

  const mergeUnique = (base: string[], extra: unknown): string[] => {
    if (!Array.isArray(extra)) return [...base];
    const items = extra.filter((x): x is string => typeof x === 'string');
    return Array.from(new Set([...base, ...items]));
  };

  const rules: Partial<Record<RuleId, Severity>> = {};
  if (parsed.rules && typeof parsed.rules === 'object' && !Array.isArray(parsed.rules)) {
    for (const [k, v] of Object.entries(parsed.rules as Record<string, unknown>)) {
      if (v === 'error' || v === 'warn' || v === 'info' || v === 'off') {
        rules[k.toUpperCase() as RuleId] = v;
      }
    }
  }

  return {
    exampleFile:
      typeof parsed.exampleFile === 'string' ? parsed.exampleFile : DEFAULT_CONFIG.exampleFile,
    envFiles: Array.isArray(parsed.envFiles)
      ? parsed.envFiles.filter((x): x is string => typeof x === 'string')
      : [],
    scanCode: typeof parsed.scanCode === 'boolean' ? parsed.scanCode : DEFAULT_CONFIG.scanCode,
    ignoreDirs: mergeUnique(DEFAULT_CONFIG.ignoreDirs, parsed.ignoreDirs),
    ignoreFiles: mergeUnique(DEFAULT_CONFIG.ignoreFiles, parsed.ignoreFiles),
    ignoreVars: mergeUnique(DEFAULT_CONFIG.ignoreVars, parsed.ignoreVars),
    publicPrefixes: mergeUnique(DEFAULT_CONFIG.publicPrefixes, parsed.publicPrefixes),
    rules,
    contracts:
      parsed.contracts && typeof parsed.contracts === 'object' && !Array.isArray(parsed.contracts)
        ? (parsed.contracts as EnvpactConfig['contracts'])
        : {},
    strict: typeof parsed.strict === 'boolean' ? parsed.strict : DEFAULT_CONFIG.strict,
    failOn: parsed.failOn === 'warn' ? 'warn' : DEFAULT_CONFIG.failOn,
  };
}
