import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { checkProject } from '../src/analyzer/check-project.js';
import { runCli } from '../src/cli.js';
import { generateTypes } from '../src/commands/generate-types.js';
import { initProject } from '../src/commands/init.js';
import { syncExampleFile } from '../src/commands/sync.js';
import { formatReport } from '../src/reporters/formatters.js';

function makeTempDir(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'envpact-cmd-'));
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf8');
  }
  return dir;
}

describe('commands, reporters, and CLI', () => {
  it('sync adds missing variables with smart annotations and optionally prunes unused keys', () => {
    const dir = makeTempDir({
      '.env.example': 'KEEP_ME=1\nOLD_STALE_KEY=2\n',
      'src/server.ts': `
        const a = process.env.KEEP_ME;
        const port = process.env.API_PORT ?? '4000';
        const url = process.env.WEBHOOK_URL;
        const secret = process.env.JWT_SECRET;
      `,
    });

    try {
      const dry = syncExampleFile({ cwd: dir, prune: true, dryRun: true });
      assert.deepEqual(dry.added, ['API_PORT', 'JWT_SECRET', 'WEBHOOK_URL']);
      assert.deepEqual(dry.pruned, ['OLD_STALE_KEY']);
      assert.ok(dry.preview.includes('# @envpact type=port required=false'));
      assert.ok(dry.preview.includes('# @envpact type=url'));
      assert.ok(dry.preview.includes('# @envpact type=secret required=true'));

      // Dry-run should not have mutated the file
      assert.ok(fs.readFileSync(path.join(dir, '.env.example'), 'utf8').includes('OLD_STALE_KEY'));

      syncExampleFile({ cwd: dir, prune: true, dryRun: false });
      const updated = fs.readFileSync(path.join(dir, '.env.example'), 'utf8');
      assert.equal(updated.includes('OLD_STALE_KEY'), false);
      assert.ok(updated.includes('WEBHOOK_URL=https://example.com'));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('generateTypes emits ProcessEnv and ImportMetaEnv declarations', () => {
    const dir = makeTempDir({
      '.env.example': [
        '# @envpact type=enum(dev,prod) required=true',
        'APP_STAGE=dev',
        '# @envpact type=boolean required=false',
        'ENABLE_BETA=false',
        '# @envpact type=url',
        'VITE_API_URL=https://api.example.com',
      ].join('\n'),
    });

    try {
      const res = generateTypes({ cwd: dir, outFile: 'types/env.d.ts' });
      assert.equal(res.variablesCount, 3);
      assert.ok(res.content.includes("APP_STAGE: 'dev' | 'prod';"));
      assert.ok(res.content.includes("ENABLE_BETA?: 'true' | 'false' | '1' | '0' | 'yes' | 'no';"));
      assert.ok(res.content.includes('interface ImportMetaEnv'));
      assert.ok(fs.existsSync(path.join(dir, 'types/env.d.ts')));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('init scaffolds config and .env.example from code', () => {
    const dir = makeTempDir({
      'src/app.ts': 'export const url = process.env.DATABASE_URL;\n',
    });

    try {
      const res = initProject({ cwd: dir });
      assert.equal(res.configCreated, true);
      assert.equal(res.exampleCreated, true);
      assert.deepEqual(res.discoveredVars, ['DATABASE_URL']);
      assert.ok(fs.existsSync(path.join(dir, 'envpact.config.json')));
      assert.ok(fs.existsSync(path.join(dir, '.env.example')));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('produces valid JSON, GitHub, SARIF 2.1.0, Markdown, and Pretty reports', () => {
    const dir = makeTempDir({
      '.env.example': 'EXISTING_KEY=1\n',
      'src/app.ts': 'console.log(process.env.EXISTING_KEY, process.env.MISSING_KEY);\n',
    });

    try {
      const result = checkProject({ cwd: dir });

      const jsonObj = JSON.parse(formatReport(result, 'json')) as {
        tool: string;
        summary: { errors: number };
      };
      assert.equal(jsonObj.tool, 'envpact');
      assert.equal(jsonObj.summary.errors, 1);

      const gh = formatReport(result, 'github');
      assert.ok(gh.startsWith('::error '));
      assert.ok(gh.includes('EP001'));

      const sarif = JSON.parse(formatReport(result, 'sarif')) as {
        version: string;
        runs: Array<{ tool: { driver: { rules: unknown[] } }; results: Array<{ ruleId: string }> }>;
      };
      assert.equal(sarif.version, '2.1.0');
      assert.equal(sarif.runs[0]!.tool.driver.rules.length, 10);
      assert.equal(sarif.runs[0]!.results[0]!.ruleId, 'EP001');

      const md = formatReport(result, 'markdown');
      assert.ok(md.includes('## envpact Report (FAIL)'));
      assert.ok(md.includes('`EP001`'));

      const pretty = formatReport(result, 'pretty', false);
      assert.ok(pretty.includes('EP001'));
      assert.ok(pretty.includes('FAIL'));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('CLI handles rules, explain, version, and check exit codes properly', () => {
    const stdout: string[] = [];
    const stderr: string[] = [];
    const io = {
      stdout: (t: string) => stdout.push(t),
      stderr: (t: string) => stderr.push(t),
      isTTY: false,
    };

    assert.equal(runCli(['--version'], io), 0);
    assert.equal(runCli(['rules'], io), 0);
    assert.ok(stdout.join('\n').includes('EP010'));

    assert.equal(runCli(['explain', 'EP006'], io), 0);
    assert.ok(stdout.join('\n').includes('secret-in-example'));

    assert.equal(runCli(['explain', 'EP999'], io), 2);
    assert.ok(stderr.join('\n').includes('Unknown rule'));
  });
});
