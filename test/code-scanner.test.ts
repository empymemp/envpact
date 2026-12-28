import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { detectLanguage, scanSourceCode } from '../src/scanner/code-scanner.js';

describe('scanSourceCode', () => {
  it('scans JS/TS dot, bracket, destructuring, Vite, Bun, Deno, and ignores comments', () => {
    const code = `
      // process.env.COMMENTED_OUT_VAR
      /* process.env.BLOCK_COMMENT_VAR */
      const db = process.env.DATABASE_URL;
      const port = process.env.PORT ?? '3000';
      const secret = process.env['JWT_SECRET'];
      const opt = process.env?.OPTIONAL_FLAG || 'false';
      const vite = import.meta.env.VITE_API_URL;
      const bunKey = Bun.env.BUN_API_KEY;
      const denoKey = Deno.env.get('DENO_TOKEN');
      const { STRIPE_KEY, REDIS_URL = 'redis://localhost', SMTP_HOST: mailHost } = process.env;
    `;

    const refs = scanSourceCode(code, 'src/config.ts', 'typescript');
    const byKey = new Map(refs.map((r) => [r.key, r]));

    assert.equal(byKey.has('COMMENTED_OUT_VAR'), false);
    assert.equal(byKey.has('BLOCK_COMMENT_VAR'), false);

    assert.equal(byKey.get('DATABASE_URL')?.hasFallback, false);
    assert.equal(byKey.get('PORT')?.hasFallback, true);
    assert.equal(byKey.get('JWT_SECRET')?.hasFallback, false);
    assert.equal(byKey.get('OPTIONAL_FLAG')?.hasFallback, true);
    assert.equal(byKey.get('VITE_API_URL')?.hasFallback, false);
    assert.equal(byKey.get('BUN_API_KEY')?.hasFallback, false);
    assert.equal(byKey.get('DENO_TOKEN')?.hasFallback, false);
    assert.equal(byKey.get('STRIPE_KEY')?.hasFallback, false);
    assert.equal(byKey.get('REDIS_URL')?.hasFallback, true);
    assert.equal(byKey.get('SMTP_HOST')?.hasFallback, false);
  });

  it('scans Python os.environ and os.getenv usages while ignoring comments', () => {
    const py = `
# os.getenv("IGNORED_PY")
import os
db = os.environ["DATABASE_URL"]
cache = os.getenv("REDIS_URL", "redis://localhost")
mode = os.environ.get('LOG_LEVEL')
`;
    const refs = scanSourceCode(py, 'app/settings.py', 'python');
    const keys = refs.map((r) => r.key).sort();
    assert.deepEqual(keys, ['DATABASE_URL', 'LOG_LEVEL', 'REDIS_URL']);
    assert.equal(refs.find((r) => r.key === 'REDIS_URL')?.hasFallback, true);
    assert.equal(refs.find((r) => r.key === 'DATABASE_URL')?.hasFallback, false);
  });

  it('scans Go os.Getenv and os.LookupEnv', () => {
    const go = `
package main
import "os"
// os.Getenv("IGNORED_GO")
func load() {
  _ = os.Getenv("SERVICE_PORT")
  _, _ = os.LookupEnv("FEATURE_X")
}
`;
    const refs = scanSourceCode(go, 'main.go', 'go');
    assert.deepEqual(
      refs.map((r) => r.key),
      ['SERVICE_PORT', 'FEATURE_X']
    );
    assert.equal(refs.find((r) => r.key === 'FEATURE_X')?.hasFallback, true);
  });

  it('scans docker-compose and shell ${VAR} expressions', () => {
    const compose = `
services:
  api:
    environment:
      - DATABASE_URL=\${DATABASE_URL}
      - PORT=\${API_PORT:-8080}
      # - IGNORED=\${COMMENTED_VAR}
`;
    assert.equal(detectLanguage('docker-compose.yml'), 'compose');
    const refs = scanSourceCode(compose, 'docker-compose.yml', 'compose');
    assert.deepEqual(
      refs.map((r) => r.key),
      ['DATABASE_URL', 'API_PORT']
    );
    assert.equal(refs.find((r) => r.key === 'API_PORT')?.hasFallback, true);
  });
});
