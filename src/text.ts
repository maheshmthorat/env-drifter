/** `1 variable`, `2 variables`. */
export function plural(count: number, noun: string): string {
  return `${count} ${count === 1 ? noun : `${noun}s`}`;
}

/**
 * Serialize a value so that a dotenv parser reads it back unchanged:
 * bare when safe, single-quoted when it has spaces or special characters,
 * double-quoted with escapes when it contains a single quote or a newline.
 */
export function formatDotenvValue(value: string): string {
  if (value === '') return '';
  if (/^[^\s'"`#\\$]+$/.test(value)) return value;
  if (!/['\n\r]/.test(value)) return `'${value}'`;
  const escaped = value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r');
  return `"${escaped}"`;
}

/** Quote any string for a POSIX shell. */
export function quoteArg(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/** Quote a path for a POSIX shell only when it needs it. */
export function quotePath(path: string): string {
  return /^[\w./@%+=:,-]+$/.test(path) ? path : quoteArg(path);
}

/**
 * A shell command that appends lines to a file. `printf '%s\n'` with quoted
 * arguments is safe for values containing `%`, `$`, quotes or backslashes.
 */
export function appendCommand(lines: readonly string[], file: string, endsWithNewline: boolean): string {
  const printf = `printf '%s\\n' ${lines.map(quoteArg).join(' ')}`;
  const target = quotePath(file);
  return endsWithNewline ? `${printf} >> ${target}` : `{ echo; ${printf}; } >> ${target}`;
}

/** The candidate closest to `input`, if it is close enough to be a likely typo. */
export function closest(input: string, candidates: readonly string[]): string | undefined {
  const needle = input.toLowerCase();
  let best: string | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const candidate of candidates) {
    if (needle.length >= 3 && candidate.startsWith(needle)) return candidate;
    const distance = editDistance(needle, candidate);
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return bestDistance <= Math.max(2, Math.floor(needle.length / 3)) ? best : undefined;
}

function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(previous[j]! + 1, current[j - 1]! + 1, previous[j - 1]! + cost);
    }
    previous = current;
  }
  return previous[b.length]!;
}
