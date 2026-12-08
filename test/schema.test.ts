import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { inferType, parseSchema } from '@maheshmthorat/env-drift';

describe('inferType', () => {
  const cases: Array<[key: string, value: string, type: string]> = [
    ['PORT', '3000', 'port'],
    ['DB_PORT', '5432', 'port'],
    ['PORT_HTTP', '8080', 'port'],
    ['PORT', '', 'port'],
    ['REPORT_COUNT', '5', 'number'],
    ['MAX_RETRIES', '42', 'number'],
    ['RATIO', '3.14', 'number'],
    ['OFFSET', '-1', 'number'],
    ['ZIP_CODE', '01234', 'string'],
    ['SNOWFLAKE_ID', '123456789012345678901', 'string'],
    ['DEBUG', 'true', 'boolean'],
    ['DEBUG', 'FALSE', 'boolean'],
    ['API_URL', 'https://api.example.com', 'url'],
    ['HOME_PAGE', 'http://localhost:3000', 'url'],
    ['DATABASE_URL', 'postgres://user:pass@localhost:5432/db', 'url'],
    ['REDIS_URL', 'redis://localhost:6379', 'url'],
    ['HOST', 'localhost:3000', 'string'],
    ['SUPPORT_EMAIL', 'help@acme.dev', 'email'],
    ['FLAGS', '{"beta":true}', 'json'],
    ['LIST', '[1, 2, 3]', 'json'],
    ['NOT_JSON', '{oops}', 'string'],
    ['API_KEY', '', 'string'],
    ['GREETING', 'hello world', 'string'],
  ];
  for (const [key, value, type] of cases) {
    it(`${key}=${value} → ${type}`, () => assert.equal(inferType(key, value), type));
  }
});

describe('parseSchema', () => {
  it('reads the annotation examples from the docs', () => {
    const schema = parseSchema(
      [
        'PORT=3000 # @type=port',
        'NODE_ENV=development # @type=enum(development,staging,production)',
        'SENTRY_DSN= # @optional @type=url',
      ].join('\n'),
    );
    assert.deepEqual(schema.issues, []);
    const port = schema.vars.get('PORT')!;
    assert.equal(port.type, 'port');
    assert.equal(port.inferred, false);
    assert.equal(port.optional, false);
    assert.deepEqual(schema.vars.get('NODE_ENV')?.values, ['development', 'staging', 'production']);
    const dsn = schema.vars.get('SENTRY_DSN')!;
    assert.equal(dsn.type, 'url');
    assert.equal(dsn.optional, true);
  });

  it('reads annotations from the comment lines directly above a key', () => {
    const schema = parseSchema('# Where errors go\n# @type=url @optional\nSENTRY_DSN=\n\n# @optional\n\nAPI_KEY=\n');
    const dsn = schema.vars.get('SENTRY_DSN')!;
    assert.equal(dsn.type, 'url');
    assert.equal(dsn.optional, true);
    assert.equal(dsn.description, 'Where errors go');
    assert.equal(schema.vars.get('API_KEY')?.optional, false, 'a blank line detaches the comment');
  });

  it('lets the inline comment override the lines above', () => {
    const schema = parseSchema('# @type=number @optional\nTIMEOUT=30 # @type=string @required');
    const rule = schema.vars.get('TIMEOUT')!;
    assert.equal(rule.type, 'string');
    assert.equal(rule.optional, false);
  });

  it('keeps enum values exactly, spaces trimmed', () => {
    const schema = parseSchema('LEVEL=Low # @type=enum(Low, Medium , HIGH)');
    assert.deepEqual(schema.vars.get('LEVEL')?.values, ['Low', 'Medium', 'HIGH']);
  });

  it('compiles @regex in raw and /literal/flags form', () => {
    const schema = parseSchema('SLUG=abc # @regex=^[a-z0-9_]+$\nCODE=AB # @regex=/^[a-z]+$/gi\nSPACED=a b # @regex=^[a-z ]+$ @optional');
    assert.equal(schema.vars.get('SLUG')?.pattern?.source, '^[a-z0-9_]+$');
    assert.equal(schema.vars.get('CODE')?.pattern?.flags, 'i');
    assert.equal(schema.vars.get('SPACED')?.pattern?.source, '^[a-z ]+$');
    assert.equal(schema.vars.get('SPACED')?.optional, true);
    assert.deepEqual(schema.issues, []);
  });

  it('builds descriptions and skips commented-out assignments', () => {
    const schema = parseSchema('# --- Database ---\n# OLD_URL=postgres://x\n# Primary database @type=url\nDB=postgres://localhost/db # read-write');
    assert.equal(schema.vars.get('DB')?.description, 'Database; Primary database; read-write');
    assert.equal(schema.vars.has('OLD_URL'), false);
  });

  it('does not treat an email in a comment as an annotation', () => {
    const schema = parseSchema('OWNER=x # ask admin@example.com');
    assert.deepEqual(schema.issues, []);
    assert.equal(schema.vars.get('OWNER')?.description, 'ask admin@example.com');
  });

  it('warns about unknown annotations and types, with suggestions', () => {
    const schema = parseSchema('LOG_LEVEL=info # @optinal\nPORT=3000 # @type=prot\nMODE=a # @type=enum');
    const messages = schema.issues.map((issue) => issue.message);
    assert.match(messages[0]!, /unknown annotation @optinal \(did you mean @optional\?\)/);
    assert.match(messages[1]!, /unknown type "prot" \(did you mean port\?\)/);
    assert.match(messages[2]!, /needs its values in parentheses/);
    assert.equal(schema.vars.get('PORT')?.type, 'port', 'falls back to inference');
    assert.ok(schema.issues.every((issue) => issue.kind === 'schema' && issue.severity === 'warning'));
  });

  it('warns about invalid regexes and examples that fail their own rule', () => {
    const schema = parseSchema('A=x # @regex=[unclosed\nPORT=abc # @type=port');
    assert.match(schema.issues[0]!.message, /invalid @regex/);
    assert.match(schema.issues[1]!.message, /example value does not pass its own rule: expected a port/);
  });

  it('reports duplicate keys', () => {
    const schema = parseSchema('A=1\nB=2\nA=3\n');
    assert.equal(schema.issues[0]?.kind, 'duplicate');
    assert.equal(schema.issues[0]?.line, 3);
    assert.equal(schema.vars.get('A')?.example, '3');
  });
});
