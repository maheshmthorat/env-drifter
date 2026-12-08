import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseDotenv, parseSchema, validateEnv, validateValue, type EnvType } from '@maheshmthorat/env-drift';

describe('validateValue', () => {
  it('coerces numbers, ports, booleans and JSON', () => {
    assert.deepEqual(validateValue({ type: 'number' }, '3.5'), { ok: true, value: 3.5 });
    assert.deepEqual(validateValue({ type: 'port' }, ' 8080 '), { ok: true, value: 8080 });
    for (const [raw, value] of [['true', true], ['YES', true], ['1', true], ['on', true], ['false', false], ['No', false], ['0', false], ['OFF', false]] as const) {
      assert.deepEqual(validateValue({ type: 'boolean' }, raw), { ok: true, value }, raw);
    }
    assert.deepEqual(validateValue({ type: 'json' }, '{"a":[1]}'), { ok: true, value: { a: [1] } });
    assert.deepEqual(validateValue({ type: 'string' }, '  kept  '), { ok: true, value: '  kept  ' });
    assert.deepEqual(validateValue({ type: 'enum', values: ['a', 'b'] }, 'b'), { ok: true, value: 'b' });
  });

  it('rejects values that do not fit the type', () => {
    const bad: Array<[type: EnvType, raw: string, values?: readonly string[]]> = [
      ['port', '0'],
      ['port', '65536'],
      ['port', '80.5'],
      ['port', 'abc'],
      ['number', '12abc'],
      ['number', '1e999'],
      ['boolean', 'maybe'],
      ['url', 'not-a-url'],
      ['url', 'localhost:3000'],
      ['url', 'http://'],
      ['email', 'a@b'],
      ['json', '{bad'],
      ['enum', 'c', ['a', 'b']],
    ];
    for (const [type, raw, values] of bad) {
      assert.equal(validateValue({ type, values }, raw).ok, false, `${type} should reject ${raw}`);
    }
  });

  it('explains a URL without a scheme', () => {
    const result = validateValue({ type: 'url' }, 'localhost:3000');
    assert.ok(!result.ok && /scheme/.test(result.reason));
  });

  it('applies @regex after the type check', () => {
    const pattern = /^[a-z]+$/;
    assert.equal(validateValue({ type: 'string', pattern }, 'abc').ok, true);
    assert.equal(validateValue({ type: 'string', pattern }, 'ABC').ok, false);
  });
});

describe('validateEnv', () => {
  const schema = parseSchema(
    [
      'PORT=3000',
      'DEBUG=false',
      'API_KEY=',
      'API_URL=https://api.example.com',
      'SENTRY_DSN= # @optional @type=url',
      'TRACING= # @optional',
    ].join('\n'),
  );

  it('flags missing, empty, invalid and undocumented variables', () => {
    const env = parseDotenv('PORT=abc\nAPI_KEY=\nEXTRA=1\nSENTRY_DSN=nope\n');
    const result = validateEnv({ schema, env });
    assert.deepEqual(
      result.issues.map((issue) => `${issue.severity}:${issue.kind}:${issue.key}`),
      [
        'error:invalid:PORT',
        'error:missing:DEBUG',
        'error:empty:API_KEY',
        'error:missing:API_URL',
        'error:invalid:SENTRY_DSN',
        'warning:undocumented:EXTRA',
      ],
    );
    assert.equal(result.ok, false);
    assert.equal(result.errors, 5);
    assert.equal(result.warnings, 1);
    assert.equal(result.checked, 6);
    const port = result.issues[0]!;
    assert.equal(port.file, '.env');
    assert.equal(port.line, 1);
    assert.equal(port.expected, 'port');
    assert.equal(result.issues[1]?.file, '.env.example', 'missing keys point at the example');
  });

  it('accepts optional variables that are missing or empty, and leaves them out of values', () => {
    const env = parseDotenv('PORT=1\nDEBUG=true\nAPI_KEY=k\nAPI_URL=https://x.dev\nTRACING=\n');
    const result = validateEnv({ schema, env });
    assert.equal(result.ok, true);
    assert.deepEqual(result.values, { PORT: 1, DEBUG: true, API_KEY: 'k', API_URL: 'https://x.dev' });
  });

  it('passes with warnings, and fails on them in strict mode', () => {
    const env = parseDotenv('PORT=1\nDEBUG=true\nAPI_KEY=k\nAPI_URL=https://x.dev\nEXTRA=1\n');
    assert.equal(validateEnv({ schema, env }).ok, true);
    const strict = validateEnv({ schema, env, strict: true });
    assert.equal(strict.ok, false);
    assert.equal(strict.issues[0]?.severity, 'error');
    assert.equal(schema.issues.length, 0, 'strict mode does not mutate the schema');
  });

  it('prefers values from the environment unless override is set', () => {
    const env = parseDotenv('PORT=1\nDEBUG=true\nAPI_KEY=k\nAPI_URL=https://x.dev\n');
    assert.equal(validateEnv({ schema, env, processEnv: { PORT: '2' } }).values.PORT, 2);
    assert.equal(validateEnv({ schema, env, processEnv: { PORT: '2' }, override: true }).values.PORT, 1);
    const fromProcess = validateEnv({ schema, processEnv: { PORT: 'x', DEBUG: '1', API_KEY: 'k', API_URL: 'https://x.dev' } });
    assert.equal(fromProcess.issues[0]?.file, 'process.env');
  });

  it('returns raw strings when coerce is false', () => {
    const env = parseDotenv('PORT=1\nDEBUG=true\nAPI_KEY=k\nAPI_URL=https://x.dev\n');
    assert.deepEqual(validateEnv({ schema, env, coerce: false }).values, {
      PORT: '1',
      DEBUG: 'true',
      API_KEY: 'k',
      API_URL: 'https://x.dev',
    });
  });

  it('never puts secret values in messages', () => {
    const secrets = parseSchema('DB_PASSWORD=x # @regex=^.{16,}$\nDATABASE_URL=postgres://a@h/db # @regex=prod');
    const env = parseDotenv('DB_PASSWORD=hunter2\nDATABASE_URL=postgres://admin:hunter2@db/app\n');
    const text = JSON.stringify(validateEnv({ schema: secrets, env }).issues);
    assert.doesNotMatch(text, /hunter2/);
    assert.match(text, /\[redacted\]/);
    assert.match(text, /admin:\*\*\*\*@db/);
  });
});
