import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { checkProject } from '../src/analyzer/check-project.js';

function createTempProject(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'envpact-test-'));
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf8');
  }
  return dir;
}

describe('checkProject (EP001–EP010)', () => {
  it('passes cleanly on a well-configured repository', () => {
    const dir = createTempProject({
      '.env.example': [
        '# @envpact type=url required=true',
        'DATABASE_URL=postgres://user:pass@localhost:5432/app',
        '# @envpact type=port default=3000',
        'PORT=3000',
        '# @envpact type=enum(dev,prod)',
        'APP_STAGE=dev',
        '# @envpact type=url',
        'NEXT_PUBLIC_API_URL=https://api.example.com',
      ].join('\n'),
      '.env': [
        'DATABASE_URL=postgres://user:s3cure@db.internal:5432/app',
        'PORT=8080',
        'APP_STAGE=prod',
        'NEXT_PUBLIC_API_URL=https://api.myapp.com',
      ].join('\n'),
      'src/index.ts': `
        export const cfg = {
          db: process.env.DATABASE_URL,
          port: process.env.PORT ?? '3000',
          stage: process.env.APP_STAGE,
          api: process.env.NEXT_PUBLIC_API_URL,
        };
      `,
    });

    try {
      const result = checkProject({ cwd: dir });
      assert.equal(result.summary.passed, true);
      assert.equal(result.diagnostics.length, 0);
      assert.equal(result.summary.filesScanned, 1);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('triggers EP001..EP010 accurately when violations exist', () => {
    const fakeSecret = 'ghp_' + 'Z9y8X7w6V5u4T3s2R1q0P9o8N7m6L5k4J3i2';
    const dir = createTempProject({
      '.env.example': [
        '# @envpact type=port required=true',
        'APP_PORT=3000',
        '# @envpact type=url required=true',
        'MISSING_IN_ENV_URL=https://example.com',
        'UNUSED_KEY=hello',
        `LEAKED_TOKEN=${fakeSecret}`,
        'bad_lowercase_key=1',
        'NEXT_PUBLIC_DATABASE_URL=postgres://localhost/db',
        'APP_PORT=4000',
      ].join('\n'),
      '.env': [
        'APP_PORT=not-a-port',
        'EXTRA_UNDOCUMENTED=123',
        'LEAKED_TOKEN=changeme',
        'UNUSED_KEY=still-here',
        'bad_lowercase_key=1',
        'NEXT_PUBLIC_DATABASE_URL=postgres://localhost/db',
      ].join('\n'),
      'src/app.ts': `
        const a = process.env.APP_PORT;
        const b = process.env.MISSING_IN_ENV_URL;
        const c = process.env.UNDOCUMENTED_CODE_VAR;
        const d = process.env.LEAKED_TOKEN;
        const e = process.env.bad_lowercase_key;
        const f = process.env.NEXT_PUBLIC_DATABASE_URL;
      `,
    });

    try {
      const result = checkProject({ cwd: dir });
      const ruleIds = new Set(result.diagnostics.map((d) => d.ruleId));

      assert.equal(result.summary.passed, false);
      assert.equal(ruleIds.has('EP001'), true, 'Expected EP001 undocumented-var');
      assert.equal(ruleIds.has('EP002'), true, 'Expected EP002 unused-var');
      assert.equal(ruleIds.has('EP003'), true, 'Expected EP003 missing-in-env');
      assert.equal(ruleIds.has('EP004'), true, 'Expected EP004 extra-in-env');
      assert.equal(ruleIds.has('EP005'), true, 'Expected EP005 type-mismatch');
      assert.equal(ruleIds.has('EP006'), true, 'Expected EP006 secret-in-example');
      assert.equal(ruleIds.has('EP007'), true, 'Expected EP007 placeholder-in-env');
      assert.equal(ruleIds.has('EP008'), true, 'Expected EP008 duplicate-key');
      assert.equal(ruleIds.has('EP009'), true, 'Expected EP009 invalid-key-name');
      assert.equal(ruleIds.has('EP010'), true, 'Expected EP010 client-secret-exposure');

      // Ensure raw secret never leaks into any diagnostic message
      for (const diag of result.diagnostics) {
        assert.equal(diag.message.includes(fakeSecret), false);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('respects envpact.config.json rule overrides and strict mode', () => {
    const dir = createTempProject({
      'envpact.config.json': JSON.stringify({
        rules: { EP002: 'off' },
      }),
      '.env.example': 'UNUSED_OK=1\nUSED_VAR=2\n',
      'src/app.ts': 'export const x = process.env.USED_VAR;\n',
    });

    try {
      const result = checkProject({ cwd: dir, strict: true });
      assert.equal(result.summary.passed, true);
      assert.equal(result.diagnostics.length, 0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
