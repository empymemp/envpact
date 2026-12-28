import fs from 'node:fs';
import type {
  DuplicateKeyOccurrence,
  EnvAnnotation,
  EnvEntry,
  EnvValueType,
  ParsedEnvFile,
} from '../types.js';

const VALID_TYPES = new Set<EnvValueType>([
  'string',
  'number',
  'integer',
  'port',
  'boolean',
  'url',
  'email',
  'json',
  'secret',
  'enum',
  'regex',
]);

/**
 * Parse a `# @envpact ...` annotation line into structured contract metadata.
 * Supported tokens:
 *   type=url | type=port | type=enum(dev,staging,prod) | type=regex(^[a-z]+$)
 *   required=true|false | optional=true|false
 *   minLength=16 | maxLength=128 | default=3000
 *   allowPublic=true | deprecated="Use NEW_KEY" | description="API endpoint"
 */
export function parseAnnotationDirective(line: string, target: EnvAnnotation): void {
  const match = line.match(/^\s*#\s*@envpact\b(.*)$/i);
  if (!match) return;

  const body = (match[1] ?? '').trim();
  if (!body) return;

  // Tokenize respecting quoted strings and parenthesized args like enum(a,b,c) or regex(...)
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let parenDepth = 0;

  for (let i = 0; i < body.length; i++) {
    const ch = body[i]!;
    if (quote) {
      if (ch === '\\' && i + 1 < body.length) {
        current += body[i + 1]!;
        i++;
        continue;
      }
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '(') {
      parenDepth++;
      current += ch;
    } else if (ch === ')') {
      if (parenDepth > 0) parenDepth--;
      current += ch;
    } else if (/\s/.test(ch) && parenDepth === 0) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current.length > 0) tokens.push(current);

  for (const token of tokens) {
    const eqIdx = token.indexOf('=');
    if (eqIdx === -1) {
      const flag = token.toLowerCase();
      if (flag === 'required') target.required = true;
      else if (flag === 'optional') target.required = false;
      else if (flag === 'allowpublic') target.allowPublic = true;
      else if (flag === 'secret') target.type = 'secret';
      continue;
    }

    const k = token.slice(0, eqIdx).trim().toLowerCase();
    const v = token.slice(eqIdx + 1).trim();

    if (k === 'type') {
      const enumMatch = v.match(/^enum\((.+)\)$/i);
      if (enumMatch) {
        target.type = 'enum';
        target.enumValues = enumMatch[1]!
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        continue;
      }
      const regexMatch = v.match(/^regex\((.+)\)$/i);
      if (regexMatch) {
        target.type = 'regex';
        target.regexPattern = regexMatch[1]!;
        continue;
      }
      const lowerType = v.toLowerCase() as EnvValueType;
      if (VALID_TYPES.has(lowerType)) {
        target.type = lowerType;
      }
    } else if (k === 'required') {
      target.required = v.toLowerCase() !== 'false' && v !== '0';
    } else if (k === 'optional') {
      target.required = v.toLowerCase() === 'false' || v === '0';
    } else if (k === 'minlength' || k === 'min') {
      const num = Number.parseInt(v, 10);
      if (!Number.isNaN(num) && num >= 0) target.minLength = num;
    } else if (k === 'maxlength' || k === 'max') {
      const num = Number.parseInt(v, 10);
      if (!Number.isNaN(num) && num >= 0) target.maxLength = num;
    } else if (k === 'default') {
      target.defaultValue = v;
    } else if (k === 'description' || k === 'desc') {
      target.description = v;
    } else if (k === 'deprecated') {
      target.deprecated = v;
    } else if (k === 'allowpublic' || k === 'public') {
      target.allowPublic = v.toLowerCase() !== 'false' && v !== '0';
    }
  }
}

function unescapeDoubleQuoted(raw: string): string {
  return raw.replace(/\\([nrt"'\\$])/g, (_match, ch: string) => {
    switch (ch) {
      case 'n':
        return '\n';
      case 'r':
        return '\r';
      case 't':
        return '\t';
      case '"':
        return '"';
      case "'":
        return "'";
      case '\\':
        return '\\';
      case '$':
        return '$';
      default:
        return ch;
    }
  });
}

export function parseEnvContent(content: string, filePath = '.env'): ParsedEnvFile {
  const normalized = content.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');

  const entries: EnvEntry[] = [];
  const byKey = new Map<string, EnvEntry>();
  const duplicates: DuplicateKeyOccurrence[] = [];

  let pendingAnnotation: EnvAnnotation = {};
  let pendingCommentLines: string[] = [];

  let i = 0;
  while (i < lines.length) {
    const rawLine = lines[i]!;
    const lineNum = i + 1;
    const trimmed = rawLine.trim();

    if (trimmed === '') {
      // Blank line resets pending comments/annotations attached to next entry
      pendingAnnotation = {};
      pendingCommentLines = [];
      i++;
      continue;
    }

    if (trimmed.startsWith('#')) {
      if (/^#\s*@envpact\b/i.test(trimmed)) {
        parseAnnotationDirective(trimmed, pendingAnnotation);
      } else {
        const text = trimmed.replace(/^#+\s*/, '').trim();
        if (text) pendingCommentLines.push(text);
      }
      i++;
      continue;
    }

    // Match optional `export ` prefix + key + `=` + value
    const kvMatch = rawLine.match(/^(\s*)(export\s+)?([^=\s#]+)\s*=(.*)$/);
    if (!kvMatch) {
      // Unrecognized line; reset pending annotations
      pendingAnnotation = {};
      pendingCommentLines = [];
      i++;
      continue;
    }

    const leadingWs = kvMatch[1] ?? '';
    const hasExport = Boolean(kvMatch[2]);
    const key = kvMatch[3]!.trim();
    const column = leadingWs.length + (kvMatch[2]?.length ?? 0) + 1;
    const afterEq = kvMatch[4] ?? '';
    const trimmedValStart = afterEq.trimStart();

    let value = '';
    let quoted: EnvEntry['quoted'] = 'none';

    if (
      trimmedValStart.startsWith('"') ||
      trimmedValStart.startsWith("'") ||
      trimmedValStart.startsWith('`')
    ) {
      const qChar = trimmedValStart[0] as '"' | "'" | '`';
      quoted = qChar === '"' ? 'double' : qChar === "'" ? 'single' : 'backtick';

      let acc = '';
      let rest = trimmedValStart.slice(1);
      let closed = false;

      while (true) {
        let escaped = false;
        for (let j = 0; j < rest.length; j++) {
          const ch = rest[j]!;
          if (qChar === '"' && escaped) {
            acc += '\\' + ch;
            escaped = false;
            continue;
          }
          if (qChar === '"' && ch === '\\') {
            escaped = true;
            continue;
          }
          if (ch === qChar) {
            closed = true;
            break;
          }
          acc += ch;
        }

        if (closed || i + 1 >= lines.length) {
          break;
        }
        // Multiline quoted value continues on next line
        acc += '\n';
        i++;
        rest = lines[i]!;
      }

      value = qChar === '"' ? unescapeDoubleQuoted(acc) : acc;
    } else {
      // Unquoted value: strip trailing inline comment preceded by whitespace
      const inlineCommentIdx = trimmedValStart.search(/\s+#/);
      value = (
        inlineCommentIdx === -1 ? trimmedValStart : trimmedValStart.slice(0, inlineCommentIdx)
      ).trim();
    }

    const annotation: EnvAnnotation = { ...pendingAnnotation };
    if (!annotation.description && pendingCommentLines.length > 0) {
      annotation.description = pendingCommentLines.join(' ');
    }

    const entry: EnvEntry = {
      key,
      value,
      rawLine,
      line: lineNum,
      column,
      quoted,
      hasExport,
      comment: pendingCommentLines.length > 0 ? pendingCommentLines.join('\n') : undefined,
      annotation,
    };

    const existing = byKey.get(key);
    if (existing) {
      duplicates.push({
        key,
        firstLine: existing.line,
        duplicateLine: lineNum,
      });
      // Preserve contract annotations from the earlier declaration when a duplicate lacks them
      entry.annotation = {
        ...existing.annotation,
        ...entry.annotation,
      };
    }

    entries.push(entry);
    byKey.set(key, entry);

    pendingAnnotation = {};
    pendingCommentLines = [];
    i++;
  }

  return {
    filePath,
    entries,
    byKey,
    duplicates,
  };
}

export function parseEnvFile(filePath: string): ParsedEnvFile {
  const content = fs.readFileSync(filePath, 'utf8');
  return parseEnvContent(content, filePath);
}
