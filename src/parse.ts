import type { Issue } from './types.js';

export interface DotenvEntry {
  key: string;
  /** The value with quotes removed and escapes (in double quotes) applied. */
  value: string;
  /** 1-based line where the assignment starts. */
  line: number;
  /** Last line of the assignment (differs from `line` for multi-line quoted values). */
  endLine: number;
  /** Written as `export KEY=value`. */
  exported: boolean;
  quote: '"' | "'" | '`' | undefined;
  /** Text of the comment after the value on the same line, without `#`. */
  comment: string | undefined;
  /** Full-line comments directly above (no blank line between), without `#`. */
  leadingComments: string[];
}

export interface DotenvSyntaxError {
  line: number;
  message: string;
}

export interface ParsedDotenv {
  /** Every assignment in file order, duplicates included. */
  entries: DotenvEntry[];
  /** Effective values: the last definition of a key wins. */
  values: Map<string, string>;
  /** Line of each key's effective definition. */
  lines: Map<string, number>;
  errors: DotenvSyntaxError[];
  endsWithNewline: boolean;
  eol: '\n' | '\r\n';
}

const ASSIGNMENT = /^[ \t]*(export[ \t]+)?([A-Za-z_][A-Za-z0-9_.-]*)[ \t]*=[ \t]*/;
const KEY_ONLY = /^[ \t]*(?:export[ \t]+)?([A-Za-z_][A-Za-z0-9_.-]*)[ \t]*$/;
const SUSPICIOUS_CONTINUATION = /^[ \t]*(?:export[ \t]+)?[A-Z_][A-Z0-9_]*=/;
const DOUBLE_QUOTE_ESCAPES: Record<string, string> = { n: '\n', r: '\r', t: '\t', '"': '"', '\\': '\\' };

/**
 * Parse dotenv text. Supports `export`, single/double/backtick quotes,
 * multi-line quoted values, escapes in double quotes, CRLF and a BOM.
 * In unquoted values `#` starts a comment only at the start or after
 * whitespace, so `URL=https://x/#anchor` keeps its anchor.
 */
export function parseDotenv(source: string): ParsedDotenv {
  const text = source.charCodeAt(0) === 0xfeff ? source.slice(1) : source;
  const lines = text.split(/\r?\n/);
  const entries: DotenvEntry[] = [];
  const errors: DotenvSyntaxError[] = [];
  let pending: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i] ?? '';
    const trimmed = raw.trim();
    if (trimmed === '') {
      pending = [];
      continue;
    }
    if (trimmed.startsWith('#')) {
      pending.push(trimmed.replace(/^#+/, '').trim());
      continue;
    }

    const match = ASSIGNMENT.exec(raw);
    if (!match) {
      const keyOnly = KEY_ONLY.exec(raw);
      errors.push({
        line: i + 1,
        message: keyOnly ? `"${keyOnly[1]}" has no "=" and is ignored` : 'not a KEY=value line; ignored',
      });
      pending = [];
      continue;
    }

    const startLine = i + 1;
    const rest = raw.slice(match[0].length);
    const first = rest[0];
    let value: string;
    let comment: string | undefined;
    let quote: DotenvEntry['quote'];

    if (first === '"' || first === "'" || first === '`') {
      let body = rest.slice(1);
      let close = findClosingQuote(body, first, false);
      let last = i;
      // A value that continues onto later lines must end with a quote that
      // closes its line, so a stray quote further down cannot swallow the file.
      while (close === -1 && last + 1 < lines.length) {
        last++;
        const text = lines[last] ?? '';
        const at = findClosingQuote(text, first, true);
        body += `\n${text}`;
        if (at !== -1) close = body.length - text.length + at;
      }
      if (close === -1) {
        errors.push({ line: startLine, message: `unterminated ${first} quote; value read up to the end of the line` });
        ({ value, comment } = splitUnquoted(rest));
      } else {
        if (lines.slice(i + 1, last).some((text) => SUSPICIOUS_CONTINUATION.test(text))) {
          errors.push({
            line: startLine,
            message: `quoted value spans lines ${startLine}–${last + 1} and contains lines that look like KEY=value; is a closing quote missing?`,
          });
        }
        i = last;
        quote = first;
        const inner = body.slice(0, close);
        value = first === '"' ? inner.replace(/\\([nrt"\\])/g, (_m, c: string) => DOUBLE_QUOTE_ESCAPES[c] ?? c) : inner;
        const after = body.slice(close + 1).trim();
        if (after.startsWith('#')) comment = after.replace(/^#+/, '').trim();
        else if (after !== '') errors.push({ line: i + 1, message: 'unexpected characters after the closing quote; ignored' });
      }
    } else {
      ({ value, comment } = splitUnquoted(rest));
    }

    entries.push({
      key: match[2]!,
      value,
      line: startLine,
      endLine: i + 1,
      exported: match[1] !== undefined,
      quote,
      comment: comment || undefined,
      leadingComments: pending,
    });
    pending = [];
  }

  const values = new Map<string, string>();
  const lineOf = new Map<string, number>();
  for (const entry of entries) {
    values.set(entry.key, entry.value);
    lineOf.set(entry.key, entry.line);
  }

  return {
    entries,
    values,
    lines: lineOf,
    errors,
    endsWithNewline: text === '' || text.endsWith('\n'),
    eol: text.includes('\r\n') ? '\r\n' : '\n',
  };
}

/**
 * Index of the quote that closes a value in `text`, or -1. Backslash escapes
 * apply inside double quotes. With `mustEndLine`, only a quote followed by
 * nothing but whitespace or a comment counts.
 */
function findClosingQuote(text: string, quote: string, mustEndLine: boolean): number {
  for (let k = 0; k < text.length; k++) {
    const char = text[k];
    if (quote === '"' && char === '\\') {
      k++;
      continue;
    }
    if (char === quote && (!mustEndLine || /^\s*(#.*)?$/.test(text.slice(k + 1)))) return k;
  }
  return -1;
}

function splitUnquoted(rest: string): { value: string; comment: string | undefined } {
  const hash = /(^|\s)#/.exec(rest);
  if (!hash) return { value: rest.trim(), comment: undefined };
  return {
    value: rest.slice(0, hash.index).trim(),
    comment: rest.slice(hash.index + hash[0].length).trim(),
  };
}

/** Syntax errors and duplicate keys in a parsed file, as warnings. */
export function fileIssues(parsed: ParsedDotenv, file: string): Issue[] {
  const issues: Issue[] = parsed.errors.map((error) => ({
    kind: 'syntax' as const,
    severity: 'warning' as const,
    message: error.message,
    file,
    line: error.line,
  }));
  const seen = new Map<string, number[]>();
  for (const entry of parsed.entries) {
    const lines = seen.get(entry.key);
    if (lines) lines.push(entry.line);
    else seen.set(entry.key, [entry.line]);
  }
  for (const [key, lines] of seen) {
    if (lines.length < 2) continue;
    const last = lines[lines.length - 1]!;
    issues.push({
      kind: 'duplicate',
      severity: 'warning',
      key,
      message: `defined ${lines.length} times (lines ${lines.join(', ')}); line ${last} wins`,
      file,
      line: last,
    });
  }
  return issues;
}
