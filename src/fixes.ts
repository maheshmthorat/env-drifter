import type { ParsedDotenv } from './parse.js';
import { sanitizeValue } from './sanitize.js';
import { appendCommand, formatDotenvValue } from './text.js';
import type { Issue, Schema } from './types.js';

export interface FixPlan {
  /** `KEY=value` lines to append to the env file (values are the example defaults). */
  envAppend: string[];
  /** `KEY=value` lines to append to .env.example (values sanitized). */
  exampleAppend: string[];
  /** Keys that will still need a real value after appending (empty default, or empty in .env). */
  needsValue: string[];
  /** Copy-pasteable POSIX shell commands that perform the appends. */
  commands: string[];
}

export interface PlanFixesInput {
  schema: Schema;
  env?: ParsedDotenv | undefined;
  issues: readonly Issue[];
  envPath: string;
  examplePath: string;
}

/** Work out which lines would bring .env and .env.example back in sync. */
export function planFixes(input: PlanFixesInput): FixPlan {
  const envAppend: string[] = [];
  const exampleAppend: string[] = [];
  const needsValue: string[] = [];

  for (const issue of input.issues) {
    if (!issue.key) continue;
    if (issue.kind === 'missing') {
      const rule = input.schema.vars.get(issue.key);
      if (!rule) continue;
      envAppend.push(`${rule.key}=${formatDotenvValue(rule.example)}`);
      if (rule.example.trim() === '') needsValue.push(rule.key);
    } else if (issue.kind === 'empty') {
      needsValue.push(issue.key);
    } else if (issue.kind === 'undocumented') {
      const value = input.env?.values.get(issue.key) ?? '';
      const safe = formatDotenvValue(sanitizeValue(issue.key, value));
      // An empty value in .env means the app runs without it: document it as optional.
      exampleAppend.push(`${issue.key}=${safe}${value.trim() === '' ? ' # @optional' : ''}`);
    }
  }

  const commands: string[] = [];
  if (envAppend.length > 0) {
    commands.push(appendCommand(envAppend, input.envPath, input.env?.endsWithNewline ?? true));
  }
  if (exampleAppend.length > 0) {
    commands.push(appendCommand(exampleAppend, input.examplePath, input.schema.endsWithNewline));
  }
  return { envAppend, exampleAppend, needsValue, commands };
}
