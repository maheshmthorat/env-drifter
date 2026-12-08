import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EnvdriftError, EnvValidationError, loadEnv, type Issue } from '@maheshmthorat/env-drift';
import { project } from './helpers.ts';

const EXAMPLE = [
  'PORT=3000',
  'DEBUG=false',
  'API_URL=https://api.example.com',
  'FEATURES={}',
  'SENTRY_DSN= # @optional @type=url',
  '',
].join('\n');

const VALID_ENV = 'PORT=8080\nDEBUG=true\nAPI_URL=https://x.dev\nFEATURES={"beta":true}\n';

interface Env {
  PORT: number;
  DEBUG: boolean;
  API_URL: string;
  FEATURES: { beta: boolean };
  SENTRY_DSN?: string;
}

describe('loadEnv', () => {
  it('loads, validates and coerces into a frozen, typed object', () => {
    const p = project({ '.env.example': EXAMPLE, '.env': VALID_ENV });
    const target: Record<string, string | undefined> = {};
    const env = loadEnv<Env>({ cwd: p.dir, processEnv: target });

    assert.equal(env.PORT, 8080);
    assert.equal(env.DEBUG, true);
    assert.equal(env.API_URL, 'https://x.dev');
    assert.deepEqual(env.FEATURES, { beta: true });
    assert.equal('SENTRY_DSN' in env, false);
    assert.ok(Object.isFrozen(env));
    assert.throws(() => {
      // @ts-expect-error the result is read-only
      env.PORT = 1;
    }, TypeError);
    assert.equal(target.PORT, '8080', 'file values are copied into the environment');
  });

  it('throws one EnvValidationError listing every problem', () => {
    const p = project({ '.env.example': EXAMPLE, '.env': 'PORT=abc\nAPI_URL=localhost:3000\nFEATURES={"beta":true}\n' });
    assert.throws(
      () => loadEnv({ cwd: p.dir, processEnv: {} }),
      (error: unknown) => {
        assert.ok(error instanceof EnvValidationError);
        assert.ok(error instanceof EnvdriftError);
        assert.equal(error.code, 'ENV_INVALID');
        assert.match(error.message, /invalid environment \(3 problems\)/);
        assert.match(error.message, /PORT\s+\.env:1\s+expected a port/);
        assert.match(error.message, /DEBUG\s+\.env\.example:2\s+missing from \.env or the environment/);
        assert.match(error.message, /API_URL\s+\.env:2\s+expected a URL with a scheme/);
        assert.doesNotMatch(error.message, /\u001b\[/, 'no colors in log output');
        assert.deepEqual(
          error.issues.map((issue) => issue.key),
          ['PORT', 'DEBUG', 'API_URL'],
        );
        return true;
      },
    );
  });

  it('lets the environment win over the file unless override is set', () => {
    const p = project({ '.env.example': EXAMPLE, '.env': VALID_ENV });
    const target = { PORT: '9999' };
    assert.equal(loadEnv<Env>({ cwd: p.dir, processEnv: { ...target } }).PORT, 9999);
    const overridden: Record<string, string | undefined> = { ...target };
    assert.equal(loadEnv<Env>({ cwd: p.dir, processEnv: overridden, override: true }).PORT, 8080);
    assert.equal(overridden.PORT, '8080');
  });

  it('works without a .env file, from the environment alone', () => {
    const p = project({ '.env.example': EXAMPLE });
    const env = loadEnv<Env>({
      cwd: p.dir,
      processEnv: { PORT: '80', DEBUG: 'false', API_URL: 'https://prod.dev', FEATURES: '[]' },
    });
    assert.equal(env.PORT, 80);
    assert.deepEqual(env.FEATURES, []);
    assert.equal(loadEnv<Env>({ cwd: p.dir, envPath: false, processEnv: { PORT: '81', DEBUG: '0', API_URL: 'https://a.b', FEATURES: '{}' } }).PORT, 81);
  });

  it('warns about undocumented variables, and fails on them when strict', () => {
    const p = project({ '.env.example': EXAMPLE, '.env': `${VALID_ENV}LEGACY=1\n` });
    let warnings: readonly Issue[] = [];
    loadEnv({ cwd: p.dir, processEnv: {}, onWarning: (w) => (warnings = w) });
    assert.deepEqual(
      warnings.map((w) => `${w.kind}:${w.key}`),
      ['undocumented:LEGACY'],
    );
    assert.throws(() => loadEnv({ cwd: p.dir, processEnv: {}, strict: true }), /LEGACY\s+\.env:5\s+not documented/);
  });

  it('returns strings when coerce is false', () => {
    const p = project({ '.env.example': EXAMPLE, '.env': VALID_ENV });
    const env = loadEnv<Record<string, string>>({ cwd: p.dir, processEnv: {}, coerce: false });
    assert.equal(env.PORT, '8080');
    assert.equal(env.DEBUG, 'true');
  });

  it('leaves the environment alone when populate is false', () => {
    const p = project({ '.env.example': EXAMPLE, '.env': `${VALID_ENV}EXTRA=1\n` });
    const target: Record<string, string | undefined> = {};
    loadEnv({ cwd: p.dir, processEnv: target, populate: false });
    assert.deepEqual(target, {});
  });

  it('explains a missing .env.example', () => {
    const p = project({ '.env': VALID_ENV });
    assert.throws(
      () => loadEnv({ cwd: p.dir, processEnv: {} }),
      (error: unknown) => error instanceof EnvdriftError && error.code === 'EXAMPLE_NOT_FOUND' && /ship it with your app/.test(error.message),
    );
  });
});
