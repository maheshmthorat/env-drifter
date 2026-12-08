import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { EnvDrifterError } from './errors.js';

/** Read a UTF-8 file, or undefined when it does not exist. Other failures throw. */
export function readOptional(file: string, label: string): string | undefined {
  try {
    return readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw new EnvDrifterError('READ_FAILED', `could not read ${label}: ${(error as Error).message}`, { cause: error });
  }
}

/**
 * Append lines to a file, creating it if needed (with `mode`, e.g. 0o600 for
 * a secrets file). Adds a newline first if the file does not end with one and
 * keeps the file's CRLF line endings.
 */
export function appendLines(file: string, lines: readonly string[], options: { mode?: number } = {}): void {
  if (lines.length === 0) return;
  const current = readOptional(file, file);
  const eol = current?.includes('\r\n') ? '\r\n' : '\n';
  const prefix = current && !current.endsWith('\n') ? eol : '';
  if (current === undefined) mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${prefix}${lines.join(eol)}${eol}`, { mode: options.mode ?? 0o644 });
}
