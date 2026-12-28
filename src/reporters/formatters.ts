import { ALL_RULE_IDS, RULES } from '../rules.js';
import type { CheckResult, Diagnostic, ReportFormat } from '../types.js';

export const PACKAGE_VERSION = '0.1.0';

function ansi(code: string, text: string, enabled: boolean): string {
  return enabled ? `\x1b[${code}m${text}\x1b[0m` : text;
}

export function formatPretty(result: CheckResult, useColor = true): string {
  const lines: string[] = [];
  const bold = (s: string) => ansi('1', s, useColor);
  const dim = (s: string) => ansi('2', s, useColor);
  const red = (s: string) => ansi('31', s, useColor);
  const yellow = (s: string) => ansi('33', s, useColor);
  const cyan = (s: string) => ansi('36', s, useColor);
  const green = (s: string) => ansi('32', s, useColor);

  lines.push('');
  lines.push(bold(`envpact v${PACKAGE_VERSION}`));
  lines.push(
    dim(
      `Contract: ${result.exampleFile ?? '(none)'} | Env files: ${
        result.envFiles.length > 0 ? result.envFiles.join(', ') : '(none)'
      } | Scanned: ${result.summary.filesScanned} file(s)`
    )
  );
  lines.push('');

  if (result.diagnostics.length === 0) {
    lines.push(green('PASS') + ' No environment contract or secret issues detected.');
    lines.push('');
    return lines.join('\n');
  }

  for (const diag of result.diagnostics) {
    const badge =
      diag.severity === 'error'
        ? red(bold('ERROR'))
        : diag.severity === 'warn'
          ? yellow(bold('WARN '))
          : cyan(bold('INFO '));

    const loc = diag.location
      ? diag.location.line
        ? `${diag.location.file}:${diag.location.line}${
            diag.location.column ? `:${diag.location.column}` : ''
          }`
        : diag.location.file
      : '';

    lines.push(
      `  ${badge} ${bold(diag.ruleId)} ${dim(`(${diag.ruleName})`)}${loc ? ` ${cyan(loc)}` : ''}`
    );
    lines.push(`        ${diag.message}`);
    if (diag.suggestion) {
      lines.push(`        ${dim('Hint: ' + diag.suggestion)}`);
    }
    lines.push('');
  }

  const statusLabel = result.summary.passed ? green(bold('PASS')) : red(bold('FAIL'));
  lines.push(
    `${statusLabel} ${result.summary.errors} error(s), ${result.summary.warnings} warning(s), ${result.summary.infos} info(s)`
  );
  lines.push('');

  return lines.join('\n');
}

export function formatJson(result: CheckResult): string {
  return JSON.stringify(
    {
      tool: 'envpact',
      version: PACKAGE_VERSION,
      exampleFile: result.exampleFile,
      envFiles: result.envFiles,
      summary: result.summary,
      diagnostics: result.diagnostics,
    },
    null,
    2
  );
}

function escapeGithubCommandValue(value: string): string {
  return value.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

export function formatGithub(result: CheckResult): string {
  const lines: string[] = [];
  for (const diag of result.diagnostics) {
    const level =
      diag.severity === 'error' ? 'error' : diag.severity === 'warn' ? 'warning' : 'notice';
    const props: string[] = [`title=${diag.ruleId} (${diag.ruleName})`];
    if (diag.location?.file) props.push(`file=${diag.location.file}`);
    if (diag.location?.line) props.push(`line=${diag.location.line}`);
    if (diag.location?.column) props.push(`col=${diag.location.column}`);

    lines.push(`::${level} ${props.join(',')}::${escapeGithubCommandValue(diag.message)}`);
  }
  return lines.join('\n');
}

export function formatSarif(result: CheckResult): string {
  const sarifRules = ALL_RULE_IDS.map((id) => {
    const rule = RULES[id];
    return {
      id: rule.id,
      name: rule.name,
      shortDescription: { text: rule.shortDescription },
      fullDescription: { text: rule.fullDescription },
      help: { text: rule.remediation },
      defaultConfiguration: {
        level:
          rule.defaultSeverity === 'error'
            ? 'error'
            : rule.defaultSeverity === 'warn'
              ? 'warning'
              : 'note',
      },
      properties: {
        category: rule.category,
        tags: ['env', 'configuration', rule.category],
      },
    };
  });

  const sarifResults = result.diagnostics.map((diag: Diagnostic) => {
    const level =
      diag.severity === 'error' ? 'error' : diag.severity === 'warn' ? 'warning' : 'note';

    const locations = diag.location?.file
      ? [
          {
            physicalLocation: {
              artifactLocation: { uri: diag.location.file },
              ...(diag.location.line
                ? {
                    region: {
                      startLine: diag.location.line,
                      startColumn: diag.location.column ?? 1,
                    },
                  }
                : {}),
            },
          },
        ]
      : [];

    return {
      ruleId: diag.ruleId,
      level,
      message: { text: diag.message },
      locations,
      ...(diag.fingerprint
        ? { partialFingerprints: { primaryLocationLineHash: diag.fingerprint } }
        : {}),
    };
  });

  const sarif = {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'envpact',
            version: PACKAGE_VERSION,
            informationUri: 'https://github.com/empymemp/envpact',
            rules: sarifRules,
          },
        },
        results: sarifResults,
      },
    ],
  };

  return JSON.stringify(sarif, null, 2);
}

export function formatMarkdown(result: CheckResult): string {
  const lines: string[] = [];
  const icon = result.summary.passed ? 'PASS' : 'FAIL';

  lines.push(`## envpact Report (${icon})`);
  lines.push('');
  lines.push(
    `- **Contract file:** \`${result.exampleFile ?? 'none'}\``
  );
  lines.push(
    `- **Env files checked:** ${
      result.envFiles.length > 0 ? result.envFiles.map((f) => `\`${f}\``).join(', ') : '_none_'
    }`
  );
  lines.push(
    `- **Source files scanned:** ${result.summary.filesScanned} (${result.summary.codeVarsCount} unique env var(s) detected)`
  );
  lines.push(
    `- **Findings:** **${result.summary.errors}** error(s), **${result.summary.warnings}** warning(s), **${result.summary.infos}** info(s)`
  );
  lines.push('');

  if (result.diagnostics.length === 0) {
    lines.push('No environment contract or secret issues detected.');
    return lines.join('\n');
  }

  lines.push('| Severity | Rule | Location | Message |');
  lines.push('| --- | --- | --- | --- |');
  for (const d of result.diagnostics) {
    const loc = d.location?.file
      ? `\`${d.location.file}${d.location.line ? `:${d.location.line}` : ''}\``
      : '-';
    const safeMsg = d.message.replace(/\|/g, '\\|');
    lines.push(`| ${d.severity.toUpperCase()} | \`${d.ruleId}\` | ${loc} | ${safeMsg} |`);
  }

  return lines.join('\n');
}

export function formatReport(
  result: CheckResult,
  format: ReportFormat,
  useColor = true
): string {
  switch (format) {
    case 'json':
      return formatJson(result);
    case 'github':
      return formatGithub(result);
    case 'sarif':
      return formatSarif(result);
    case 'markdown':
      return formatMarkdown(result);
    case 'pretty':
    default:
      return formatPretty(result, useColor);
  }
}
