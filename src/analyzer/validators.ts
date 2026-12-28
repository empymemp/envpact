import type { EnvAnnotation } from '../types.js';

export interface ValidationIssue {
  reason: string;
}

const BOOLEAN_VALUES = new Set(['true', 'false', '1', '0', 'yes', 'no']);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEnvValue(value: string, contract: EnvAnnotation): ValidationIssue | null {
  const trimmed = value.trim();

  if (contract.minLength !== undefined && trimmed.length < contract.minLength) {
    return {
      reason: `value length (${trimmed.length}) is less than minLength=${contract.minLength}`,
    };
  }

  if (contract.maxLength !== undefined && trimmed.length > contract.maxLength) {
    return {
      reason: `value length (${trimmed.length}) exceeds maxLength=${contract.maxLength}`,
    };
  }

  if (!contract.type || contract.type === 'string' || contract.type === 'secret') {
    return null;
  }

  switch (contract.type) {
    case 'number': {
      if (trimmed === '' || Number.isNaN(Number(trimmed)) || !Number.isFinite(Number(trimmed))) {
        return { reason: `expected a finite number, got "${trimmed}"` };
      }
      return null;
    }

    case 'integer': {
      if (!/^-?\d+$/.test(trimmed)) {
        return { reason: `expected an integer, got "${trimmed}"` };
      }
      return null;
    }

    case 'port': {
      if (!/^\d+$/.test(trimmed)) {
        return { reason: `expected a TCP/UDP port (1-65535), got "${trimmed}"` };
      }
      const port = Number.parseInt(trimmed, 10);
      if (port < 1 || port > 65535) {
        return { reason: `port ${port} is out of valid range (1-65535)` };
      }
      return null;
    }

    case 'boolean': {
      if (!BOOLEAN_VALUES.has(trimmed.toLowerCase())) {
        return {
          reason: `expected a boolean (true, false, 1, 0, yes, no), got "${trimmed}"`,
        };
      }
      return null;
    }

    case 'url': {
      try {
        const parsed = new URL(trimmed);
        if (!parsed.protocol) {
          return { reason: `expected a valid URL with protocol, got "${trimmed}"` };
        }
        return null;
      } catch {
        return { reason: `expected a valid URL, got "${trimmed}"` };
      }
    }

    case 'email': {
      if (!EMAIL_RE.test(trimmed)) {
        return { reason: `expected a valid email address, got "${trimmed}"` };
      }
      return null;
    }

    case 'json': {
      try {
        JSON.parse(trimmed);
        return null;
      } catch (err) {
        return { reason: `expected valid JSON (${(err as Error).message})` };
      }
    }

    case 'enum': {
      const allowed = contract.enumValues ?? [];
      if (allowed.length > 0 && !allowed.includes(trimmed)) {
        return {
          reason: `expected one of [${allowed.join(', ')}], got "${trimmed}"`,
        };
      }
      return null;
    }

    case 'regex': {
      if (!contract.regexPattern) return null;
      try {
        const re = new RegExp(contract.regexPattern);
        if (!re.test(trimmed)) {
          return {
            reason: `value does not match pattern /${contract.regexPattern}/`,
          };
        }
        return null;
      } catch (err) {
        return {
          reason: `invalid contract regex /${contract.regexPattern}/: ${(err as Error).message}`,
        };
      }
    }

    default:
      return null;
  }
}
