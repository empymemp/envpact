import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_PUBLIC_PREFIXES } from '../src/config.js';
import {
  detectClientSecretExposure,
  detectSecretInValue,
  isPlaceholderValue,
  redactValue,
} from '../src/security/secret-detector.js';

describe('secret-detector', () => {
  it('detects provider credentials and never exposes raw secret in redacted output', () => {
    const fakeAws = 'AKIA' + 'IOSFODNN7EXAMPLE';
    const awsMatch = detectSecretInValue('AWS_ACCESS_KEY_ID', fakeAws);
    assert.ok(awsMatch);
    assert.equal(awsMatch.provider, 'AWS Access Key ID');
    assert.equal(awsMatch.redacted.includes(fakeAws), false);
    assert.equal(awsMatch.fingerprint.length, 12);

    const fakeGh = 'ghp_' + 'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8';
    const ghMatch = detectSecretInValue('GITHUB_TOKEN', fakeGh);
    assert.ok(ghMatch);
    assert.equal(ghMatch.provider, 'GitHub Personal Access Token');
    assert.equal(ghMatch.redacted.includes(fakeGh), false);

    const fakeOpenAi = 'sk-proj-' + 'AbCdEf1234567890GhIjKlMnOpQrStUvWxYz123456';
    const oaMatch = detectSecretInValue('OPENAI_API_KEY', fakeOpenAi);
    assert.ok(oaMatch);
    assert.equal(oaMatch.provider, 'OpenAI API Key');
  });

  it('does not flag placeholders or safe example URLs as real secrets', () => {
    assert.equal(detectSecretInValue('OPENAI_API_KEY', 'replace-with-your-api-key'), null);
    assert.equal(detectSecretInValue('JWT_SECRET', 'changeme'), null);
    assert.equal(detectSecretInValue('API_URL', 'https://api.example.com/v1'), null);
  });

  it('detects placeholder values in active .env files', () => {
    assert.equal(isPlaceholderValue('changeme'), true);
    assert.equal(isPlaceholderValue('your_api_key_here'), true);
    assert.equal(isPlaceholderValue('<insert-token>'), true);
    assert.equal(isPlaceholderValue('postgres://user:changeme@localhost:5432/db'), true);
    assert.equal(isPlaceholderValue('https://api.myapp.io'), false);
    assert.equal(isPlaceholderValue('3000'), false);
  });

  it('redacts values safely', () => {
    assert.equal(redactValue('short'), '***');
    const r = redactValue('super-secret-value-1234');
    assert.ok(r.startsWith('sup***34'));
    assert.equal(r.includes('secret'), false);
  });

  it('flags sensitive variables exposed with client public prefixes (EP010)', () => {
    assert.equal(
      detectClientSecretExposure('NEXT_PUBLIC_JWT_SECRET', DEFAULT_PUBLIC_PREFIXES),
      'NEXT_PUBLIC_'
    );
    assert.equal(
      detectClientSecretExposure('VITE_DATABASE_URL', DEFAULT_PUBLIC_PREFIXES),
      'VITE_'
    );
    assert.equal(
      detectClientSecretExposure('NEXT_PUBLIC_API_URL', DEFAULT_PUBLIC_PREFIXES),
      null
    );
    assert.equal(
      detectClientSecretExposure('NEXT_PUBLIC_JWT_SECRET', DEFAULT_PUBLIC_PREFIXES, true),
      null
    );
  });
});
