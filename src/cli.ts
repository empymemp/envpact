import { parseArgs } from 'node:util';
import { checkProject } from './analyzer/check-project.js';
import { generateTypes } from './commands/generate-types.js';
import { initProject } from './commands/init.js';
import { syncExampleFile } from './commands/sync.js';
import { formatReport, PACKAGE_VERSION } from './reporters/formatters.js';
import { ALL_RULE_IDS, getRule, RULES } from './rules.js';
import type { ReportFormat } from './types.js';

export interface CliIO {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  isTTY?: boolean;
}

const HELP_TEXT = `
envpact v${PACKAGE_VERSION} — Environment Variable Contract & Secret Guard

Usage:
  envpact <command> [dir] [options]

Commands:
  check [dir]           Validate code, .env.example contract, .env files, and secrets (default)
  sync [dir]            Sync missing env vars from source code into .env.example
  generate-types [dir]  Generate TypeScript env.d.ts from .env.example (alias: types)
  init [dir]            Scaffold envpact.config.json and .env.example for a repo
  explain <rule-id>     Show detailed documentation for a rule (e.g. EP001, EP010)
  rules                 List all built-in rules and default severities

Options (check):
  -e, --env <file>      Target .env file to validate (repeatable)
  -x, --example <file>  Contract/template file path (default: .env.example)
  -c, --config <file>   Explicit path to envpact.config.json
  -f, --format <fmt>    Output format: pretty | json | github | sarif | markdown
  --no-code-scan        Skip scanning source files for env usages
  --strict              Promote warnings to errors
  --fail-on <level>     Exit 1 on "error" (default) or "warn"
  --no-color            Disable ANSI colors

Options (sync):
  --prune               Remove unused keys from .env.example
  --dry-run             Preview changes without writing files

Options (generate-types):
  -o, --out <file>      Output file path (default: env.d.ts)
  --dry-run             Print generated types to stdout without writing

General:
  -h, --help            Show help
  -v, --version         Show version
`.trim();

function isValidFormat(value: string): value is ReportFormat {
  return (
    value === 'pretty' ||
    value === 'json' ||
    value === 'github' ||
    value === 'sarif' ||
    value === 'markdown'
  );
}

export function runCli(argv: string[], io?: CliIO): number {
  const out: CliIO = io ?? {
    stdout: (t) => process.stdout.write(t + '\n'),
    stderr: (t) => process.stderr.write(t + '\n'),
    isTTY: Boolean(process.stdout.isTTY),
  };

  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        help: { type: 'boolean', short: 'h', default: false },
        version: { type: 'boolean', short: 'v', default: false },
        env: { type: 'string', short: 'e', multiple: true },
        example: { type: 'string', short: 'x' },
        config: { type: 'string', short: 'c' },
        format: { type: 'string', short: 'f', default: 'pretty' },
        out: { type: 'string', short: 'o' },
        strict: { type: 'boolean', default: false },
        'fail-on': { type: 'string' },
        'no-code-scan': { type: 'boolean', default: false },
        'no-color': { type: 'boolean', default: false },
        prune: { type: 'boolean', default: false },
        'dry-run': { type: 'boolean', default: false },
        force: { type: 'boolean', default: false },
      },
    });
  } catch (err) {
    out.stderr(`Argument error: ${(err as Error).message}`);
    out.stderr('Run "envpact --help" for usage.');
    return 2;
  }

  const { values, positionals } = parsed;

  if (values.version) {
    out.stdout(PACKAGE_VERSION);
    return 0;
  }

  if (values.help) {
    out.stdout(HELP_TEXT);
    return 0;
  }

  const knownCommands = new Set([
    'check',
    'sync',
    'generate-types',
    'types',
    'init',
    'explain',
    'rules',
  ]);

  let command = 'check';
  let rest = [...positionals];
  if (positionals[0] && knownCommands.has(positionals[0])) {
    command = positionals[0];
    rest = positionals.slice(1);
  }

  try {
    if (command === 'rules') {
      const lines = ALL_RULE_IDS.map((id) => {
        const r = RULES[id];
        return `${r.id}  [${r.defaultSeverity.padEnd(5)}]  ${r.name.padEnd(23)}  ${r.shortDescription}`;
      });
      out.stdout(lines.join('\n'));
      return 0;
    }

    if (command === 'explain') {
      const ruleArg = rest[0];
      if (!ruleArg) {
        out.stderr('Usage: envpact explain <rule-id> (e.g. envpact explain EP001)');
        return 2;
      }
      const rule = getRule(ruleArg);
      if (!rule) {
        out.stderr(`Unknown rule "${ruleArg}". Run "envpact rules" to see all available rules.`);
        return 2;
      }
      out.stdout(
        [
          `${rule.id} (${rule.name})`,
          `Category: ${rule.category} | Default severity: ${rule.defaultSeverity}`,
          '',
          rule.fullDescription,
          '',
          `How to fix: ${rule.remediation}`,
        ].join('\n')
      );
      return 0;
    }

    const targetDir = rest[0] ?? process.cwd();

    if (command === 'init') {
      const res = initProject({ cwd: targetDir, force: values.force });
      out.stdout(
        [
          `Initialized envpact in ${targetDir}:`,
          `  - ${res.configPath}: ${res.configCreated ? 'created' : 'already exists (skipped)'}`,
          `  - ${res.examplePath}: ${
            res.exampleCreated
              ? `created (${res.discoveredVars.length} variable(s) discovered from code)`
              : 'already exists (skipped)'
          }`,
        ].join('\n')
      );
      return 0;
    }

    if (command === 'sync') {
      const res = syncExampleFile({
        cwd: targetDir,
        configPath: values.config,
        exampleFile: values.example,
        prune: values.prune,
        dryRun: values['dry-run'],
      });
      if (values['dry-run']) {
        out.stdout(res.preview || '(no changes)');
      } else {
        out.stdout(
          `Synced ${res.exampleFile}: +${res.added.length} added, -${res.pruned.length} pruned.`
        );
        if (res.added.length > 0) out.stdout(`  Added:  ${res.added.join(', ')}`);
        if (res.pruned.length > 0) out.stdout(`  Pruned: ${res.pruned.join(', ')}`);
      }
      return 0;
    }

    if (command === 'generate-types' || command === 'types') {
      const res = generateTypes({
        cwd: targetDir,
        configPath: values.config,
        exampleFile: values.example,
        outFile: values.out,
        dryRun: values['dry-run'],
      });
      if (values['dry-run']) {
        out.stdout(res.content);
      } else {
        out.stdout(`Generated ${res.outFile} with ${res.variablesCount} environment variable(s).`);
      }
      return 0;
    }

    // Default command: check
    const fmt = values.format ?? 'pretty';
    if (!isValidFormat(fmt)) {
      out.stderr(`Invalid format "${fmt}". Expected: pretty | json | github | sarif | markdown.`);
      return 2;
    }

    const failOnArg = values['fail-on'];
    if (failOnArg && failOnArg !== 'error' && failOnArg !== 'warn') {
      out.stderr(`Invalid --fail-on value "${failOnArg}". Expected: error | warn.`);
      return 2;
    }

    const result = checkProject({
      cwd: targetDir,
      configPath: values.config,
      exampleFile: values.example,
      envFiles: values.env,
      scanCode: values['no-code-scan'] ? false : undefined,
      strict: values.strict || undefined,
      failOn: failOnArg as 'error' | 'warn' | undefined,
    });

    const useColor =
      !values['no-color'] && !process.env.NO_COLOR && Boolean(out.isTTY);

    out.stdout(formatReport(result, fmt, useColor));
    return result.summary.passed ? 0 : 1;
  } catch (err) {
    out.stderr(`envpact error: ${(err as Error).message}`);
    return 2;
  }
}
