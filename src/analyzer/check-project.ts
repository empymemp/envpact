import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../config.js';
import { parseEnvFile } from '../parser/env-parser.js';
import { RULES } from '../rules.js';
import { scanRepository } from '../scanner/code-scanner.js';
import {
  detectClientSecretExposure,
  detectSecretInValue,
  isPlaceholderValue,
} from '../security/secret-detector.js';
import type {
  CheckOptions,
  CheckResult,
  Diagnostic,
  EnvAnnotation,
  EnvpactConfig,
  ParsedEnvFile,
  RuleId,
  ScanResult,
  Severity,
} from '../types.js';
import { validateEnvValue } from './validators.js';

const POSIX_KEY_RE = /^[A-Z][A-Z0-9_]*$/;

function resolveSeverity(
  ruleId: RuleId,
  config: EnvpactConfig
): Exclude<Severity, 'off'> | null {
  const override = config.rules[ruleId];
  if (override === 'off') return null;
  const base = override ?? RULES[ruleId].defaultSeverity;
  if (config.strict && base === 'warn') return 'error';
  return base;
}

function mergeContract(
  key: string,
  annotation: EnvAnnotation | undefined,
  config: EnvpactConfig
): EnvAnnotation {
  const fromConfig = config.contracts[key];
  return {
    ...annotation,
    ...fromConfig,
  };
}

function toRelPosix(cwd: string, fullPath: string): string {
  return path.relative(cwd, fullPath).replace(/\\/g, '/');
}

export function checkProject(options: CheckOptions): CheckResult {
  const cwd = path.resolve(options.cwd);
  const config = loadConfig(cwd, options.configPath);

  if (options.exampleFile !== undefined) config.exampleFile = options.exampleFile;
  if (options.envFiles !== undefined && options.envFiles.length > 0) {
    config.envFiles = options.envFiles;
  }
  if (options.scanCode !== undefined) config.scanCode = options.scanCode;
  if (options.strict !== undefined) config.strict = options.strict;
  if (options.failOn !== undefined) config.failOn = options.failOn;

  const ignoreVarSet = new Set(config.ignoreVars);
  const diagnostics: Diagnostic[] = [];

  const emit = (
    ruleId: RuleId,
    data: Omit<Diagnostic, 'ruleId' | 'ruleName' | 'severity'>
  ) => {
    const severity = resolveSeverity(ruleId, config);
    if (!severity) return;
    diagnostics.push({
      ruleId,
      ruleName: RULES[ruleId].name,
      severity,
      ...data,
    });
  };

  // 1. Parse contract / .env.example if present
  const exampleFullPath = path.resolve(cwd, config.exampleFile);
  let exampleParsed: ParsedEnvFile | null = null;
  let exampleRel: string | null = null;

  if (fs.existsSync(exampleFullPath) && fs.statSync(exampleFullPath).isFile()) {
    exampleParsed = parseEnvFile(exampleFullPath);
    exampleRel = toRelPosix(cwd, exampleFullPath);

    // EP008: Duplicate keys in .env.example
    for (const dup of exampleParsed.duplicates) {
      emit('EP008', {
        variable: dup.key,
        message: `Duplicate key "${dup.key}" in ${exampleRel} (first declared on line ${dup.firstLine}).`,
        location: { file: exampleRel, line: dup.duplicateLine, column: 1 },
        suggestion: `Remove the duplicate "${dup.key}" entry on line ${dup.duplicateLine}.`,
      });
    }

    // Check every entry in .env.example for hygiene and security
    for (const entry of exampleParsed.entries) {
      const contract = mergeContract(entry.key, entry.annotation, config);

      // EP009: Invalid key name
      if (!POSIX_KEY_RE.test(entry.key)) {
        emit('EP009', {
          variable: entry.key,
          message: `Variable "${entry.key}" does not follow UPPER_SNAKE_CASE POSIX naming.`,
          location: { file: exampleRel, line: entry.line, column: entry.column },
          suggestion: `Rename to "${entry.key.toUpperCase().replace(/[^A-Z0-9_]/g, '_')}".`,
        });
      }

      // EP006: Secret leaked in .env.example
      const secretMatch = detectSecretInValue(entry.key, entry.value);
      if (secretMatch) {
        emit('EP006', {
          variable: entry.key,
          message: `Potential real secret (${secretMatch.provider}) detected in ${exampleRel} for "${entry.key}" [${secretMatch.redacted}, sha256:${secretMatch.fingerprint}].`,
          location: { file: exampleRel, line: entry.line, column: entry.column },
          suggestion:
            'Rotate this credential if real and replace it with an obvious placeholder (e.g. "replace-with-your-secret").',
          fingerprint: secretMatch.fingerprint,
        });
      }

      // EP010: Client-side public prefix with secret-like name
      const exposedPrefix = detectClientSecretExposure(
        entry.key,
        config.publicPrefixes,
        Boolean(contract.allowPublic)
      );
      if (exposedPrefix) {
        emit('EP010', {
          variable: entry.key,
          message: `Sensitive variable "${entry.key}" uses public client prefix "${exposedPrefix}" and may be bundled into browser code.`,
          location: { file: exampleRel, line: entry.line, column: entry.column },
          suggestion: `Remove the "${exposedPrefix}" prefix to keep this server-only, or add "# @envpact allowPublic=true" if intentionally public.`,
        });
      }
    }
  }

  // 2. Multi-language source code scan
  let codeScan: ScanResult | null = null;
  if (config.scanCode) {
    codeScan = scanRepository(cwd, config.ignoreDirs, config.ignoreFiles);

    for (const [key, refs] of codeScan.byKey.entries()) {
      if (ignoreVarSet.has(key)) continue;
      const firstRef = refs[0]!;
      const exampleEntry = exampleParsed?.byKey.get(key);
      const contract = mergeContract(key, exampleEntry?.annotation, config);

      // EP001: Used in code, missing from .env.example
      if (exampleParsed && !exampleEntry) {
        emit('EP001', {
          variable: key,
          message: `Environment variable "${key}" is referenced in ${firstRef.file}:${firstRef.line} (${refs.length} usage${refs.length > 1 ? 's' : ''}) but missing from ${exampleRel}.`,
          location: { file: firstRef.file, line: firstRef.line, column: firstRef.column },
          suggestion: `Add "${key}=" to ${exampleRel} or run "envpact sync".`,
        });
      }

      // EP010: Also catch client secret exposure directly in code if not already flagged via .env.example
      if (!exampleEntry) {
        const exposedPrefix = detectClientSecretExposure(
          key,
          config.publicPrefixes,
          Boolean(contract.allowPublic)
        );
        if (exposedPrefix) {
          emit('EP010', {
            variable: key,
            message: `Sensitive variable "${key}" uses public client prefix "${exposedPrefix}" in ${firstRef.file}:${firstRef.line}.`,
            location: { file: firstRef.file, line: firstRef.line, column: firstRef.column },
            suggestion: `Remove the "${exposedPrefix}" prefix so this credential is never exposed to browser clients.`,
          });
        }
      }
    }

    // EP002: Declared in .env.example, never referenced in code
    if (exampleParsed && exampleRel) {
      for (const entry of exampleParsed.entries) {
        if (ignoreVarSet.has(entry.key)) continue;
        if (!codeScan.byKey.has(entry.key)) {
          emit('EP002', {
            variable: entry.key,
            message: `Variable "${entry.key}" is declared in ${exampleRel} but never referenced in scanned source files.`,
            location: { file: exampleRel, line: entry.line, column: entry.column },
            suggestion: `Remove "${entry.key}" from ${exampleRel} (or run "envpact sync --prune"), or add it to ignoreVars if consumed externally.`,
          });
        }
      }
    }
  }

  // 3. Validate target .env files (auto-detect .env if none explicitly specified and it exists)
  const targetEnvFiles: string[] = [];
  if (config.envFiles.length > 0) {
    for (const rel of config.envFiles) {
      const full = path.resolve(cwd, rel);
      if (fs.existsSync(full) && fs.statSync(full).isFile()) {
        targetEnvFiles.push(full);
      } else {
        emit('EP003', {
          message: `Specified environment file "${rel}" does not exist.`,
          location: { file: rel },
          suggestion: `Create "${rel}" (for example by copying ${config.exampleFile}).`,
        });
      }
    }
  } else {
    const defaultDotEnv = path.resolve(cwd, '.env');
    if (fs.existsSync(defaultDotEnv) && fs.statSync(defaultDotEnv).isFile()) {
      targetEnvFiles.push(defaultDotEnv);
    }
  }

  const checkedEnvRels: string[] = [];

  for (const envFullPath of targetEnvFiles) {
    const envRel = toRelPosix(cwd, envFullPath);
    checkedEnvRels.push(envRel);
    const envParsed = parseEnvFile(envFullPath);

    // EP008: Duplicate keys in target .env
    for (const dup of envParsed.duplicates) {
      emit('EP008', {
        variable: dup.key,
        message: `Duplicate key "${dup.key}" in ${envRel} (first declared on line ${dup.firstLine}).`,
        location: { file: envRel, line: dup.duplicateLine, column: 1 },
        suggestion: `Keep only a single declaration of "${dup.key}" in ${envRel}.`,
      });
    }

    // Check target .env entries against contract + hygiene + placeholders
    for (const entry of envParsed.entries) {
      if (!POSIX_KEY_RE.test(entry.key)) {
        emit('EP009', {
          variable: entry.key,
          message: `Variable "${entry.key}" in ${envRel} does not follow UPPER_SNAKE_CASE POSIX naming.`,
          location: { file: envRel, line: entry.line, column: entry.column },
        });
      }

      // EP007: Placeholder still present in active .env
      if (isPlaceholderValue(entry.value)) {
        emit('EP007', {
          variable: entry.key,
          message: `Variable "${entry.key}" in ${envRel} appears to contain an unreplaced placeholder value.`,
          location: { file: envRel, line: entry.line, column: entry.column },
          suggestion: `Set a real value for "${entry.key}" in ${envRel}.`,
        });
      }

      // EP004: Extra key not documented in .env.example
      if (exampleParsed && !exampleParsed.byKey.has(entry.key) && !ignoreVarSet.has(entry.key)) {
        emit('EP004', {
          variable: entry.key,
          message: `Variable "${entry.key}" exists in ${envRel} but is not documented in ${exampleRel}.`,
          location: { file: envRel, line: entry.line, column: entry.column },
          suggestion: `Document "${entry.key}" in ${exampleRel} or remove it from ${envRel}.`,
        });
      }

      // EP005: Type / constraint validation
      const exampleEntry = exampleParsed?.byKey.get(entry.key);
      const contract = mergeContract(entry.key, exampleEntry?.annotation, config);
      if (entry.value.trim() !== '') {
        const issue = validateEnvValue(entry.value, contract);
        if (issue) {
          emit('EP005', {
            variable: entry.key,
            message: `Invalid value for "${entry.key}" in ${envRel}: ${issue.reason}.`,
            location: { file: envRel, line: entry.line, column: entry.column },
            suggestion: `Update "${entry.key}" in ${envRel} to satisfy the contract.`,
          });
        }
      }
    }

    // EP003: Required keys from contract missing or empty in target .env
    if (exampleParsed) {
      for (const exEntry of exampleParsed.entries) {
        if (ignoreVarSet.has(exEntry.key)) continue;
        const contract = mergeContract(exEntry.key, exEntry.annotation, config);
        const codeRefs = codeScan?.byKey.get(exEntry.key);
        const allCodeRefsHaveFallback =
          Boolean(codeRefs && codeRefs.length > 0 && codeRefs.every((r) => r.hasFallback));

        // Required unless explicitly marked required=false or has a contract default
        const isRequired =
          contract.required !== undefined
            ? contract.required
            : contract.defaultValue === undefined && !allCodeRefsHaveFallback;

        const targetEntry = envParsed.byKey.get(exEntry.key);
        if (!targetEntry) {
          if (isRequired) {
            emit('EP003', {
              variable: exEntry.key,
              message: `Required variable "${exEntry.key}" is missing from ${envRel}.`,
              location: { file: envRel },
              suggestion: `Add "${exEntry.key}" to ${envRel}, or mark it optional with "# @envpact required=false" in ${exampleRel}.`,
            });
          }
        } else if (targetEntry.value.trim() === '' && isRequired) {
          emit('EP003', {
            variable: exEntry.key,
            message: `Required variable "${exEntry.key}" is empty in ${envRel}.`,
            location: { file: envRel, line: targetEntry.line, column: targetEntry.column },
            suggestion: `Provide a non-empty value for "${exEntry.key}" in ${envRel}.`,
          });
        }
      }
    }
  }

  // Deterministic ordering: errors first, then warnings, then info, then file & line
  const sevRank: Record<Exclude<Severity, 'off'>, number> = { error: 0, warn: 1, info: 2 };
  diagnostics.sort((a, b) => {
    const s = sevRank[a.severity] - sevRank[b.severity];
    if (s !== 0) return s;
    const f = (a.location?.file ?? '').localeCompare(b.location?.file ?? '');
    if (f !== 0) return f;
    const l = (a.location?.line ?? 0) - (b.location?.line ?? 0);
    if (l !== 0) return l;
    return a.ruleId.localeCompare(b.ruleId);
  });

  const errors = diagnostics.filter((d) => d.severity === 'error').length;
  const warnings = diagnostics.filter((d) => d.severity === 'warn').length;
  const infos = diagnostics.filter((d) => d.severity === 'info').length;
  const passed = config.failOn === 'warn' ? errors === 0 && warnings === 0 : errors === 0;

  return {
    cwd,
    exampleFile: exampleRel,
    envFiles: checkedEnvRels,
    diagnostics,
    summary: {
      errors,
      warnings,
      infos,
      filesScanned: codeScan?.filesScanned ?? 0,
      codeVarsCount: codeScan?.byKey.size ?? 0,
      contractVarsCount: exampleParsed?.byKey.size ?? 0,
      envFilesChecked: checkedEnvRels,
      passed,
    },
    codeScan,
    exampleParsed,
  };
}
