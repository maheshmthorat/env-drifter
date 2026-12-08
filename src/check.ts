import { resolve } from 'node:path';
import { EnvDrifterError } from './errors.js';
import { planFixes, type FixPlan } from './fixes.js';
import { readOptional } from './fs.js';
import { parseDotenv } from './parse.js';
import { parseSchema } from './schema.js';
import type { Schema } from './types.js';
import { validateEnv, type ValidationResult } from './validate.js';
import { RUN } from './version.js';

export interface CheckOptions {
  /** Env file to check. Default `.env`. */
  envPath?: string;
  /** Schema file. Default `.env.example`. */
  examplePath?: string;
  /** Directory the paths are relative to. Default `process.cwd()`. */
  cwd?: string;
  /** Treat warnings, such as undocumented keys, as errors. */
  strict?: boolean;
  /** Also take values from here (e.g. `process.env` in CI, where there is no .env file). */
  processEnv?: Record<string, string | undefined> | undefined;
}

export interface CheckReport extends ValidationResult {
  envPath: string;
  examplePath: string;
  envExists: boolean;
  schema: Schema;
  fixes: FixPlan;
}

/**
 * Compare an env file with its example and plan the fixes. A missing env
 * file counts as empty; a missing example file throws `EXAMPLE_NOT_FOUND`.
 */
export function checkEnv(options: CheckOptions = {}): CheckReport {
  const cwd = options.cwd ?? process.cwd();
  const envPath = options.envPath ?? '.env';
  const examplePath = options.examplePath ?? '.env.example';
  const schema = loadSchema(examplePath, cwd);
  const envSource = readOptional(resolve(cwd, envPath), envPath);
  const env = envSource === undefined ? undefined : parseDotenv(envSource);
  const result = validateEnv({
    schema,
    env,
    processEnv: options.processEnv,
    strict: options.strict ?? false,
    envFile: envPath,
    exampleFile: examplePath,
  });
  const fixes = planFixes({ schema, env, issues: result.issues, envPath, examplePath });
  return { ...result, envPath, examplePath, envExists: env !== undefined, schema, fixes };
}

/** Read and parse a .env.example file. */
export function loadSchema(examplePath = '.env.example', cwd = process.cwd()): Schema {
  const source = readOptional(resolve(cwd, examplePath), examplePath);
  if (source === undefined) {
    throw new EnvDrifterError(
      'EXAMPLE_NOT_FOUND',
      `${examplePath} not found in ${cwd}. It is the schema env-drifter checks against; create one from your .env with "${RUN} init".`,
    );
  }
  return parseSchema(source, { file: examplePath });
}
