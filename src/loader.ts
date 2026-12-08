import { resolve } from 'node:path';
import { EnvDrifterError, EnvValidationError } from './errors.js';
import { readOptional } from './fs.js';
import { parseDotenv } from './parse.js';
import { formatValidationError } from './report.js';
import { parseSchema } from './schema.js';
import type { Issue } from './types.js';
import { validateEnv } from './validate.js';

export interface LoadEnvOptions {
  /** Env file to load. Default `.env`. A missing file is fine; pass `false` to skip files entirely. */
  envPath?: string | false;
  /** Schema file. Default `.env.example`. It must exist at runtime. */
  examplePath?: string;
  /** Directory the paths are relative to. Default `process.cwd()`. */
  cwd?: string;
  /** Fail on warnings too, e.g. variables in .env that .env.example does not document. Default false. */
  strict?: boolean;
  /** Convert `"3000"` to `3000`, `"true"` to `true`, JSON to objects. Default true. */
  coerce?: boolean;
  /** Where existing values come from and where file values are written. Default `process.env`. */
  processEnv?: Record<string, string | undefined>;
  /** Let .env values win over values already in the environment. Default false, as in dotenv. */
  override?: boolean;
  /** Copy the file's values into `processEnv`, as `dotenv.config()` does. Default true. */
  populate?: boolean;
  /** Called with warnings when validation passes but something looks off. */
  onWarning?: (warnings: readonly Issue[]) => void;
}

/**
 * Load .env, validate it (merged with the real environment) against
 * .env.example and return a frozen object of coerced values. Only variables
 * documented in .env.example are returned; optional ones that are unset or
 * empty are left out. Throws `EnvValidationError` listing every problem.
 *
 * @example
 *   const env = loadEnv<{ PORT: number; DEBUG: boolean; API_URL: string }>();
 */
export function loadEnv<T = Record<string, unknown>>(options: LoadEnvOptions = {}): Readonly<T> {
  const cwd = options.cwd ?? process.cwd();
  const exampleFile = options.examplePath ?? '.env.example';
  const envFile = options.envPath === false ? undefined : (options.envPath ?? '.env');
  const target = options.processEnv ?? process.env;

  const schemaSource = readOptional(resolve(cwd, exampleFile), exampleFile);
  if (schemaSource === undefined) {
    throw new EnvDrifterError(
      'EXAMPLE_NOT_FOUND',
      `env-drifter: ${exampleFile} not found in ${cwd}. loadEnv() validates against it at runtime, ` +
        'so ship it with your app (for example COPY it in your Dockerfile) or pass examplePath.',
    );
  }
  const schema = parseSchema(schemaSource, { file: exampleFile });
  const envSource = envFile === undefined ? undefined : readOptional(resolve(cwd, envFile), envFile);
  const env = envSource === undefined ? undefined : parseDotenv(envSource);

  const result = validateEnv({
    schema,
    env,
    processEnv: target,
    override: options.override ?? false,
    strict: options.strict ?? false,
    coerce: options.coerce ?? true,
    envFile: envFile ?? '.env',
    exampleFile,
  });
  if (!result.ok) throw new EnvValidationError(result.issues, formatValidationError(result.issues, exampleFile));
  if (result.warnings > 0) options.onWarning?.(result.issues.filter((issue) => issue.severity === 'warning'));

  if (env && options.populate !== false) {
    for (const [key, value] of env.values) {
      if (options.override || target[key] === undefined) target[key] = value;
    }
  }
  return Object.freeze(result.values) as Readonly<T>;
}
