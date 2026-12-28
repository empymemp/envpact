import crypto from 'node:crypto';

export interface SecretMatch {
  provider: string;
  confidence: 'high' | 'medium';
  redacted: string;
  fingerprint: string;
}

interface SecretSignature {
  provider: string;
  regex: RegExp;
  confidence: 'high' | 'medium';
}

const SECRET_SIGNATURES: SecretSignature[] = [
  {
    provider: 'AWS Access Key ID',
    regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
    confidence: 'high',
  },
  {
    provider: 'GitHub Personal Access Token',
    regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b/,
    confidence: 'high',
  },
  {
    provider: 'GitHub Fine-Grained Token',
    regex: /\bgithub_pat_[A-Za-z0-9_]{30,}\b/,
    confidence: 'high',
  },
  {
    provider: 'Stripe Live Key',
    regex: /\b(?:sk|rk)_live_[0-9A-Za-z]{20,}\b/,
    confidence: 'high',
  },
  {
    provider: 'OpenAI API Key',
    regex: /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}\b/,
    confidence: 'high',
  },
  {
    provider: 'Anthropic API Key',
    regex: /\bsk-ant-(?:api\d+-)?[A-Za-z0-9_-]{32,}\b/,
    confidence: 'high',
  },
  {
    provider: 'Slack Token',
    regex: /\bxox[baprs]-[0-9]{10,}-[A-Za-z0-9-]{16,}\b/,
    confidence: 'high',
  },
  {
    provider: 'Google API Key',
    regex: /\bAIza[0-9A-Za-z_-]{35}\b/,
    confidence: 'high',
  },
  {
    provider: 'SendGrid API Key',
    regex: /\bSG\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\b/,
    confidence: 'high',
  },
  {
    provider: 'Private Key Material',
    regex: /-----BEGIN\s+(?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/,
    confidence: 'high',
  },
  {
    provider: 'JSON Web Token (JWT)',
    regex: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/,
    confidence: 'medium',
  },
];

const SENSITIVE_KEY_NAME_RE =
  /(?:^|_)(?:SECRET|TOKEN|PASSWORD|PASSWD|PWD|API_KEY|APIKEY|PRIVATE_KEY|PRIVATE|CREDENTIAL|AUTH_KEY|SIGNING_KEY|ENCRYPTION_KEY|MASTER_KEY|ACCESS_KEY|CLIENT_SECRET|SERVICE_ROLE|WEBHOOK_SECRET)(?:$|_)/i;

const CLIENT_SENSITIVE_KEY_RE =
  /(?:^|_)(?:SECRET|PRIVATE|PASSWORD|PASSWD|SERVICE_ROLE|DATABASE_URL|DB_PASSWORD|DB_PASS|JWT_SECRET|SIGNING_KEY|ENCRYPTION_KEY|MASTER_KEY|API_SECRET|CLIENT_SECRET|WEBHOOK_SECRET|AUTH_SECRET|PRIVATE_KEY|ACCESS_KEY_SECRET)(?:$|_)/i;

const PLACEHOLDER_PATTERNS: RegExp[] = [
  /^(?:changeme|change[_-]?me|replace[_-]?me|fixme|todo|tbd|placeholder|example|sample|dummy|test[_-]?value)$/i,
  /^your[_-].*(?:key|secret|token|password|url|host|email|here)$/i,
  /^replace[_-]?(?:with|this)[_-]?/i,
  /^insert[_-]?.*[_-]?here$/i,
  /^<[^>]{2,}>$/,
  /^\{\{[^}]{2,}\}\}$/,
  /^x{4,}$/i,
  /^\*{4,}$/,
  /^\.{3,}$/,
  /^sk[-_](?:test|example|placeholder|xxx)/i,
  /^pk[-_](?:test|example|placeholder|xxx)/i,
];

export function redactValue(value: string): string {
  if (value.length <= 6) return '***';
  return `${value.slice(0, 3)}***${value.slice(-2)} (len=${value.length})`;
}

export function fingerprintValue(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex').slice(0, 12);
}

export function shannonEntropy(input: string): number {
  if (!input.length) return 0;
  const counts = new Map<string, number>();
  for (const ch of input) {
    counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  let entropy = 0;
  for (const count of counts.values()) {
    const p = count / input.length;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

export function isPlaceholderValue(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (PLACEHOLDER_PATTERNS.some((re) => re.test(trimmed))) {
    return true;
  }
  // Check URL credentials like postgres://user:changeme@localhost:5432/db
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
    if (/(?:changeme|replace-me|your_password|your-password|<password>|<secret>)/i.test(trimmed)) {
      return true;
    }
  }
  return false;
}

export function isSensitiveKeyName(key: string): boolean {
  return SENSITIVE_KEY_NAME_RE.test(key);
}

export function detectSecretInValue(key: string, value: string): SecretMatch | null {
  const trimmed = value.trim();
  if (!trimmed || isPlaceholderValue(trimmed)) {
    return null;
  }

  // Ignore obvious local/example URLs without non-local secrets
  for (const sig of SECRET_SIGNATURES) {
    if (sig.regex.test(trimmed)) {
      return {
        provider: sig.provider,
        confidence: sig.confidence,
        redacted: redactValue(trimmed),
        fingerprint: fingerprintValue(trimmed),
      };
    }
  }

  // High-entropy heuristic for sensitive-named keys (avoids flagging normal words/URLs)
  if (
    isSensitiveKeyName(key) &&
    trimmed.length >= 28 &&
    !/\s/.test(trimmed) &&
    !/^https?:\/\//i.test(trimmed) &&
    !/^(?:postgres|mysql|mongodb|redis)(?:\+\w+)?:\/\//i.test(trimmed)
  ) {
    const hasMixedClasses =
      /[a-z]/.test(trimmed) && /[A-Z]/.test(trimmed) && /[0-9]/.test(trimmed);
    const entropy = shannonEntropy(trimmed);
    if (entropy >= 4.2 && (hasMixedClasses || entropy >= 4.6)) {
      return {
        provider: 'High-Entropy Secret',
        confidence: 'medium',
        redacted: redactValue(trimmed),
        fingerprint: fingerprintValue(trimmed),
      };
    }
  }

  return null;
}

export function detectClientSecretExposure(
  key: string,
  publicPrefixes: string[],
  allowPublic = false
): string | null {
  if (allowPublic) return null;
  const matchedPrefix = publicPrefixes.find((prefix) => key.startsWith(prefix));
  if (!matchedPrefix) return null;

  const remainder = key.slice(matchedPrefix.length);
  if (CLIENT_SENSITIVE_KEY_RE.test(remainder)) {
    return matchedPrefix;
  }
  return null;
}
