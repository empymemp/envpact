import fs from 'node:fs';
import path from 'node:path';

/**
 * Converts a simple glob pattern (*, **, ?) into a RegExp.
 */
export function globToRegex(pattern: string): RegExp {
  const normalized = pattern.replace(/\\/g, '/').trim();
  let regexStr = '';
  let i = 0;

  while (i < normalized.length) {
    const ch = normalized[i]!;
    if (ch === '*') {
      if (normalized[i + 1] === '*') {
        if (normalized[i + 2] === '/') {
          regexStr += '(?:.*/)?';
          i += 3;
        } else {
          regexStr += '.*';
          i += 2;
        }
      } else {
        regexStr += '[^/]*';
        i++;
      }
    } else if (ch === '?') {
      regexStr += '[^/]';
      i++;
    } else if ('.+^${}()|[]\\'.includes(ch)) {
      regexStr += '\\' + ch;
      i++;
    } else {
      regexStr += ch;
      i++;
    }
  }

  return new RegExp(`^${regexStr}$`);
}

export interface IgnoreMatcher {
  isIgnored(relativePosixPath: string, isDir: boolean): boolean;
}

interface IgnoreRule {
  negated: boolean;
  dirOnly: boolean;
  hasSlash: boolean;
  regex: RegExp;
}

function compileRule(rawLine: string): IgnoreRule | null {
  let line = rawLine.trim();
  if (!line || line.startsWith('#')) return null;

  let negated = false;
  if (line.startsWith('!')) {
    negated = true;
    line = line.slice(1);
  }

  let dirOnly = false;
  if (line.endsWith('/')) {
    dirOnly = true;
    line = line.slice(0, -1);
  }

  if (line.startsWith('/')) {
    line = line.slice(1);
    return {
      negated,
      dirOnly,
      hasSlash: true,
      regex: globToRegex(line),
    };
  }

  const hasSlash = line.includes('/');
  return {
    negated,
    dirOnly,
    hasSlash,
    regex: globToRegex(line),
  };
}

export function createIgnoreMatcher(
  cwd: string,
  ignoreDirs: string[],
  ignoreFiles: string[]
): IgnoreMatcher {
  const dirSet = new Set(ignoreDirs);
  const fileRegexes = ignoreFiles.map((pattern) => ({
    hasSlash: pattern.includes('/'),
    regex: globToRegex(pattern),
  }));

  const gitignoreRules: IgnoreRule[] = [];
  const gitignorePath = path.join(cwd, '.gitignore');
  if (fs.existsSync(gitignorePath) && fs.statSync(gitignorePath).isFile()) {
    const content = fs.readFileSync(gitignorePath, 'utf8');
    for (const line of content.split(/\r?\n/)) {
      const rule = compileRule(line);
      if (rule) gitignoreRules.push(rule);
    }
  }

  return {
    isIgnored(relativePosixPath: string, isDir: boolean): boolean {
      const segments = relativePosixPath.split('/');
      const baseName = segments[segments.length - 1] ?? '';

      if (isDir && dirSet.has(baseName)) {
        return true;
      }

      for (const seg of segments) {
        if (dirSet.has(seg)) return true;
      }

      if (!isDir) {
        for (const fRule of fileRegexes) {
          const target = fRule.hasSlash ? relativePosixPath : baseName;
          if (fRule.regex.test(target)) return true;
        }
      }

      let ignored = false;
      for (const rule of gitignoreRules) {
        if (rule.dirOnly && !isDir) {
          // Check if any ancestor directory matched
          const ancestorMatched = segments.slice(0, -1).some((seg) => rule.regex.test(seg));
          if (ancestorMatched) {
            ignored = !rule.negated;
          }
          continue;
        }
        const target = rule.hasSlash ? relativePosixPath : baseName;
        if (rule.regex.test(target)) {
          ignored = !rule.negated;
        }
      }

      return ignored;
    },
  };
}
