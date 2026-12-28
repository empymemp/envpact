import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseEnvContent } from '../src/parser/env-parser.js';

describe('parseEnvContent', () => {
  it('parses basic, quoted, escaped, export, and inline-comment entries', () => {
    const content = [
      '# Database connection',
      '# @envpact type=url required=true',
      'DATABASE_URL="postgres://user:pass@localhost:5432/app"',
      '',
      'export PORT=3000 # local dev port',
      "SINGLE_QUOTED='hello # not a comment'",
      'ESCAPED="line1\\nline2"',
      'MULTILINE="first',
      'second"',
    ].join('\n');

    const parsed = parseEnvContent(content, '.env.example');
    assert.equal(parsed.entries.length, 5);
    assert.equal(parsed.duplicates.length, 0);

    const db = parsed.byKey.get('DATABASE_URL');
    assert.ok(db);
    assert.equal(db.value, 'postgres://user:pass@localhost:5432/app');
    assert.equal(db.annotation.type, 'url');
    assert.equal(db.annotation.required, true);
    assert.equal(db.annotation.description, 'Database connection');

    const port = parsed.byKey.get('PORT');
    assert.ok(port);
    assert.equal(port.value, '3000');
    assert.equal(port.hasExport, true);

    assert.equal(parsed.byKey.get('SINGLE_QUOTED')?.value, 'hello # not a comment');
    assert.equal(parsed.byKey.get('ESCAPED')?.value, 'line1\nline2');
    assert.equal(parsed.byKey.get('MULTILINE')?.value, 'first\nsecond');
  });

  it('parses enum, regex, minLength, default, optional, and allowPublic annotations', () => {
    const content = [
      '# @envpact type=enum(development,staging,production) default=development',
      'APP_ENV=development',
      '',
      '# @envpact type=regex(^v[0-9]+$) optional',
      'API_VERSION=v1',
      '',
      '# @envpact type=secret minLength=32 maxLength=128 allowPublic=true deprecated="Use NEW_KEY"',
      'NEXT_PUBLIC_TOKEN_HINT=placeholder',
    ].join('\n');

    const parsed = parseEnvContent(content);
    const appEnv = parsed.byKey.get('APP_ENV')!;
    assert.equal(appEnv.annotation.type, 'enum');
    assert.deepEqual(appEnv.annotation.enumValues, ['development', 'staging', 'production']);
    assert.equal(appEnv.annotation.defaultValue, 'development');

    const apiVer = parsed.byKey.get('API_VERSION')!;
    assert.equal(apiVer.annotation.type, 'regex');
    assert.equal(apiVer.annotation.regexPattern, '^v[0-9]+$');
    assert.equal(apiVer.annotation.required, false);

    const token = parsed.byKey.get('NEXT_PUBLIC_TOKEN_HINT')!;
    assert.equal(token.annotation.type, 'secret');
    assert.equal(token.annotation.minLength, 32);
    assert.equal(token.annotation.maxLength, 128);
    assert.equal(token.annotation.allowPublic, true);
    assert.equal(token.annotation.deprecated, 'Use NEW_KEY');
  });

  it('detects duplicate keys with exact line numbers', () => {
    const content = ['FOO=1', 'BAR=2', 'FOO=3'].join('\n');
    const parsed = parseEnvContent(content);
    assert.equal(parsed.duplicates.length, 1);
    assert.deepEqual(parsed.duplicates[0], {
      key: 'FOO',
      firstLine: 1,
      duplicateLine: 3,
    });
  });
});
