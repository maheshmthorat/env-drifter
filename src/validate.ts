import { fileIssues, type ParsedDotenv } from './parse.js';
import { preview } from './redact.js';
import { describeType, validateValue } from './rules.js';
import type { Issue, Schema } from './types.js';

export interface ValidateOptions {
  schema: Schema;
  /** The parsed env file, or undefined when there is none. */
  env?: ParsedDotenv | undefined;
  /** Values from the real environment. They win over the file unless `override` is set. */
  processEnv?: Record<string, string | undefined> | undefined;
  /** Let values from the env file win over `processEnv`. Default false. */
  override?: boolean | undefined;
  /** Treat every warning (undocumented keys, duplicates, bad annotations) as an error. */
  strict?: boolean | undefined;
  /** Convert values to numbers, booleans and parsed JSON. Default true. */
  coerce?: boolean | undefined;
  /** Display names used in issue locations. */
  envFile?: string | undefined;
  exampleFile?: string | undefined;
}

export interface ValidationResult {
  /** True when there are no errors. Warnings do not fail unless `strict`. */
  ok: boolean;
  issues: Issue[];
  /** Valid, non-empty values of the variables in the schema, coerced unless `coerce: false`. */
  values: Record<string, unknown>;
  errors: number;
  warnings: number;
  /** Number of variables in the schema. */
  checked: number;
}

/** Check values against a schema. Pure: reads no files and changes nothing. */
export function validateEnv(options: ValidateOptions): ValidationResult {
  const { schema, env, processEnv } = options;
  const envFile = options.envFile ?? '.env';
  const exampleFile = options.exampleFile ?? '.env.example';
  const where = processEnv ? `${envFile} or the environment` : envFile;
  let issues: Issue[] = [...schema.issues];
  if (env) issues.push(...fileIssues(env, envFile));
  const values: Record<string, unknown> = {};

  for (const rule of schema.vars.values()) {
    const fileValue = env?.values.get(rule.key);
    const processValue = processEnv?.[rule.key];
    const fromFile = fileValue !== undefined && (options.override === true || processValue === undefined);
    const raw = fromFile ? fileValue : processValue;
    const location = fromFile ? { file: envFile, line: env?.lines.get(rule.key) } : { file: 'process.env' };
    const expected = describeType(rule);

    if (raw === undefined) {
      if (!rule.optional) {
        issues.push({
          kind: 'missing',
          severity: 'error',
          key: rule.key,
          message: `missing from ${where} (expects ${expected})`,
          file: exampleFile,
          line: rule.line,
          expected,
        });
      }
      continue;
    }
    if (raw.trim() === '') {
      if (!rule.optional) {
        issues.push({
          kind: 'empty',
          severity: 'error',
          key: rule.key,
          message: `is empty (expects ${expected})`,
          ...location,
          expected,
        });
      }
      continue;
    }
    const result = validateValue(rule, raw);
    if (!result.ok) {
      issues.push({
        kind: 'invalid',
        severity: 'error',
        key: rule.key,
        message: `${result.reason} (got ${preview(rule.key, raw)})`,
        ...location,
        expected,
      });
      continue;
    }
    values[rule.key] = options.coerce === false ? raw : result.value;
  }

  if (env) {
    for (const key of env.values.keys()) {
      if (schema.vars.has(key)) continue;
      issues.push({
        kind: 'undocumented',
        severity: 'warning',
        key,
        message: `not documented in ${exampleFile}`,
        file: envFile,
        line: env.lines.get(key),
      });
    }
  }

  if (options.strict) {
    issues = issues.map((issue) => (issue.severity === 'warning' ? { ...issue, severity: 'error' } : issue));
  }
  const errors = issues.filter((issue) => issue.severity === 'error').length;
  return {
    ok: errors === 0,
    issues,
    values,
    errors,
    warnings: issues.length - errors,
    checked: schema.vars.size,
  };
}
