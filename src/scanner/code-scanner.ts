import fs from 'node:fs';
import path from 'node:path';
import type { CodeReference, ScanResult, SourceLanguage } from '../types.js';
import { createIgnoreMatcher } from './gitignore.js';

const JS_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.jsx']);
const TS_EXTENSIONS = new Set(['.ts', '.mts', '.cts', '.tsx', '.vue', '.svelte', '.astro']);
const PY_EXTENSIONS = new Set(['.py']);
const GO_EXTENSIONS = new Set(['.go']);
const SHELL_EXTENSIONS = new Set(['.sh', '.bash', '.zsh']);

const MAX_FILE_BYTES = 1_048_576; // 1 MB safety limit per source file

export function detectLanguage(filePath: string): SourceLanguage | null {
  const base = path.basename(filePath);
  const lowerBase = base.toLowerCase();
  const ext = path.extname(lowerBase);

  if (lowerBase === 'dockerfile' || lowerBase.startsWith('dockerfile.')) {
    return 'docker';
  }
  if (
    /^(docker-)?compose(\.[^.]+)?\.ya?ml$/.test(lowerBase)
  ) {
    return 'compose';
  }
  if (TS_EXTENSIONS.has(ext)) return 'typescript';
  if (JS_EXTENSIONS.has(ext)) return 'javascript';
  if (PY_EXTENSIONS.has(ext)) return 'python';
  if (GO_EXTENSIONS.has(ext)) return 'go';
  if (SHELL_EXTENSIONS.has(ext)) return 'shell';

  return null;
}

/**
 * Replaces comments with spaces while preserving newlines so line/column numbers stay exact.
 */
function stripCStyleComments(source: string): string {
  const out: string[] = [];
  let i = 0;
  let quote: '"' | "'" | '`' | null = null;

  while (i < source.length) {
    const ch = source[i]!;
    const next = source[i + 1];

    if (quote) {
      out.push(ch);
      if (ch === '\\' && next !== undefined) {
        out.push(next);
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i++;
      continue;
    }

    if (ch === '/' && next === '/') {
      out.push(' ', ' ');
      i += 2;
      while (i < source.length && source[i] !== '\n') {
        out.push(' ');
        i++;
      }
      continue;
    }

    if (ch === '/' && next === '*') {
      out.push(' ', ' ');
      i += 2;
      while (i < source.length) {
        if (source[i] === '*' && source[i + 1] === '/') {
          out.push(' ', ' ');
          i += 2;
          break;
        }
        out.push(source[i] === '\n' ? '\n' : ' ');
        i++;
      }
      continue;
    }

    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
    }
    out.push(ch);
    i++;
  }

  return out.join('');
}

function stripHashComments(source: string): string {
  return source
    .split('\n')
    .map((line) => {
      let quote: '"' | "'" | null = null;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i]!;
        if (quote) {
          if (ch === '\\') {
            i++;
            continue;
          }
          if (ch === quote) quote = null;
        } else if (ch === '"' || ch === "'") {
          quote = ch;
        } else if (ch === '#') {
          return line.slice(0, i) + ' '.repeat(line.length - i);
        }
      }
      return line;
    })
    .join('\n');
}

function buildLineStarts(content: string): number[] {
  const starts = [0];
  for (let i = 0; i < content.length; i++) {
    if (content[i] === '\n') starts.push(i + 1);
  }
  return starts;
}

function offsetToLineCol(starts: number[], offset: number): { line: number; column: number } {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (starts[mid]! <= offset) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  const lineIdx = Math.max(0, hi);
  return {
    line: lineIdx + 1,
    column: offset - starts[lineIdx]! + 1,
  };
}

function hasJsFallbackAfter(source: string, endIndex: number): boolean {
  const tail = source.slice(endIndex, endIndex + 24);
  return /^\s*(?:\?\?|\|\|)/.test(tail);
}

const VALID_ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const STRICT_UPPER_KEY_RE = /^[A-Z][A-Z0-9_]{1,}$/;

export function scanSourceCode(
  source: string,
  relativeFile: string,
  language: SourceLanguage
): CodeReference[] {
  const normalized = source.replace(/\r\n/g, '\n');
  const refs: CodeReference[] = [];
  const lineStarts = buildLineStarts(normalized);

  const pushRef = (
    key: string,
    offset: number,
    expression: string,
    hasFallback: boolean,
    requireUpper = false
  ) => {
    if (!VALID_ENV_KEY_RE.test(key)) return;
    if (requireUpper && !STRICT_UPPER_KEY_RE.test(key)) return;
    const pos = offsetToLineCol(lineStarts, offset);
    refs.push({
      key,
      file: relativeFile,
      line: pos.line,
      column: pos.column,
      language,
      hasFallback,
      expression: expression.trim(),
    });
  };

  if (language === 'javascript' || language === 'typescript') {
    const cleaned = stripCStyleComments(normalized);

    // 1. Direct property access: process.env.FOO, process.env?.FOO, import.meta.env.FOO, Bun.env.FOO
    const dotRe = /\b(?:process\.env|import\.meta\.env|Bun\.env)\s*(?:\?\.|\.)\s*([A-Za-z_][A-Za-z0-9_]*)\b/g;
    let m: RegExpExecArray | null;
    while ((m = dotRe.exec(cleaned)) !== null) {
      const key = m[1]!;
      const end = m.index + m[0].length;
      pushRef(key, m.index, m[0], hasJsFallbackAfter(cleaned, end));
    }

    // 2. Bracket access: process.env['FOO'], import.meta.env["FOO"], Bun.env['FOO']
    const bracketRe =
      /\b(?:process\.env|import\.meta\.env|Bun\.env)\s*(?:\?\.)?\[\s*(['"`])([A-Za-z_][A-Za-z0-9_]*)\1\s*\]/g;
    while ((m = bracketRe.exec(cleaned)) !== null) {
      const key = m[2]!;
      const end = m.index + m[0].length;
      pushRef(key, m.index, m[0], hasJsFallbackAfter(cleaned, end));
    }

    // 3. Deno.env.get('FOO')
    const denoRe = /\bDeno\.env\.get\s*\(\s*(['"`])([A-Za-z_][A-Za-z0-9_]*)\1\s*\)/g;
    while ((m = denoRe.exec(cleaned)) !== null) {
      const key = m[2]!;
      const end = m.index + m[0].length;
      pushRef(key, m.index, m[0], hasJsFallbackAfter(cleaned, end));
    }

    // 4. Destructuring: const { API_KEY, PORT = '3000', DB_URL: dbUrl } = process.env
    const destructRe =
      /(?:const|let|var)\s*\{([\s\S]*?)\}\s*=\s*(?:process\.env|import\.meta\.env|Bun\.env)\b/g;
    while ((m = destructRe.exec(cleaned)) !== null) {
      const inner = m[1]!;
      const innerStartOffset = m.index + m[0].indexOf('{') + 1;
      // Split by top-level commas (ignore commas inside nested parens/brackets)
      let depth = 0;
      let segStart = 0;
      const segments: Array<{ text: string; offset: number }> = [];
      for (let i = 0; i <= inner.length; i++) {
        const ch = inner[i];
        if (ch === '(' || ch === '[' || ch === '{') depth++;
        else if (ch === ')' || ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
        else if ((ch === ',' || i === inner.length) && depth === 0) {
          segments.push({ text: inner.slice(segStart, i), offset: innerStartOffset + segStart });
          segStart = i + 1;
        }
      }

      for (const seg of segments) {
        const trimmed = seg.text.trim();
        if (!trimmed || trimmed.startsWith('...')) continue;
        const propMatch = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)(?:\s*:\s*[A-Za-z_$][A-Za-z0-9_$]*)?(\s*=\s*[\s\S]+)?$/);
        if (propMatch) {
          const key = propMatch[1]!;
          const hasFallback = Boolean(propMatch[2]);
          const leadingSpaces = seg.text.length - seg.text.trimStart().length;
          pushRef(key, seg.offset + leadingSpaces, `${trimmed} (from env)`, hasFallback);
        }
      }
    }
  } else if (language === 'python') {
    const cleaned = stripHashComments(normalized);

    // os.environ['FOO'] or os.environ["FOO"]
    const pyBracketRe = /\bos\.environ\s*\[\s*(['"])([A-Za-z_][A-Za-z0-9_]*)\1\s*\]/g;
    let m: RegExpExecArray | null;
    while ((m = pyBracketRe.exec(cleaned)) !== null) {
      pushRef(m[2]!, m.index, m[0], false);
    }

    // os.getenv('FOO'[, default]) or os.environ.get('FOO'[, default])
    const pyGetRe =
      /\b(?:os\.getenv|os\.environ\.get)\s*\(\s*(['"])([A-Za-z_][A-Za-z0-9_]*)\1\s*(,\s*[^)]+)?\)/g;
    while ((m = pyGetRe.exec(cleaned)) !== null) {
      pushRef(m[2]!, m.index, m[0], Boolean(m[3]));
    }
  } else if (language === 'go') {
    const cleaned = stripCStyleComments(normalized);
    const goRe = /\bos\.(?:Getenv|LookupEnv)\s*\(\s*"([A-Za-z_][A-Za-z0-9_]*)"\s*\)/g;
    let m: RegExpExecArray | null;
    while ((m = goRe.exec(cleaned)) !== null) {
      pushRef(m[1]!, m.index, m[0], m[0].includes('LookupEnv'));
    }
  } else if (language === 'compose' || language === 'shell' || language === 'docker') {
    const cleaned = stripHashComments(normalized);
    // ${FOO} or ${FOO:-default} or ${FOO-default}
    const braceRe = /\$\{([A-Z][A-Z0-9_]{1,})(?:(:?-|:?\+)[^}]*)?\}/g;
    let m: RegExpExecArray | null;
    while ((m = braceRe.exec(cleaned)) !== null) {
      const hasFallback = Boolean(m[2]?.startsWith('-') || m[2]?.startsWith(':-'));
      pushRef(m[1]!, m.index, m[0], hasFallback, true);
    }
  }

  return refs;
}

export function scanRepository(
  cwd: string,
  ignoreDirs: string[],
  ignoreFiles: string[]
): ScanResult {
  const matcher = createIgnoreMatcher(cwd, ignoreDirs, ignoreFiles);
  const references: CodeReference[] = [];
  const byKey = new Map<string, CodeReference[]>();
  let filesScanned = 0;

  const walk = (dir: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      const relPosix = path.relative(cwd, fullPath).replace(/\\/g, '/');

      if (entry.isDirectory()) {
        if (matcher.isIgnored(relPosix, true)) continue;
        walk(fullPath);
      } else if (entry.isFile()) {
        if (matcher.isIgnored(relPosix, false)) continue;
        const lang = detectLanguage(fullPath);
        if (!lang) continue;

        try {
          const stat = fs.statSync(fullPath);
          if (stat.size > MAX_FILE_BYTES) continue;
          const content = fs.readFileSync(fullPath, 'utf8');
          filesScanned++;
          const fileRefs = scanSourceCode(content, relPosix, lang);
          for (const ref of fileRefs) {
            references.push(ref);
            const list = byKey.get(ref.key);
            if (list) list.push(ref);
            else byKey.set(ref.key, [ref]);
          }
        } catch {
          // Skip unreadable files gracefully
        }
      }
    }
  };

  walk(cwd);

  return {
    filesScanned,
    references,
    byKey,
  };
}
