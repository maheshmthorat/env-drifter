import type { Issue } from './types.js';

/** Base class for every error env-drifter throws on purpose. */
export class EnvDrifterError extends Error {
  /** Stable machine-readable code, e.g. `EXAMPLE_NOT_FOUND`. */
  readonly code: string;

  constructor(code: string, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'EnvDrifterError';
    this.code = code;
  }
}

/** Thrown by `loadEnv()` when the environment does not satisfy .env.example. */
export class EnvValidationError extends EnvDrifterError {
  /** Every problem found, errors and warnings. Values of secret-looking keys are redacted. */
  readonly issues: readonly Issue[];

  constructor(issues: readonly Issue[], message: string) {
    super('ENV_INVALID', message);
    this.name = 'EnvValidationError';
    this.issues = issues;
  }
}
