import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { describe, it } from 'node:test';
import { checkEnv, generateExample, parseDotenv, sanitizeValue } from '@maheshmthorat/env-drift';
import { project } from './helpers.ts';

describe('sanitizeValue', () => {
  const cases: Array<[key: string, value: string, expected: string]> = [
    ['DEBUG', 'TRUE', 'true'],
    ['PORT', '8080', '8080'],
    ['MAX_RETRIES', '3', '3'],
    ['NODE_ENV', 'production', 'production'],
    ['AWS_REGION', 'us-east-1', 'us-east-1'],
    ['DATABASE_URL', 'postgres://admin:hunter2@db.internal:5432/prod', 'postgres://user:password@db.internal:5432/prod'],
    ['REDIS_URL', 'redis://:s3cret@cache:6379', 'redis://:password@cache:6379'],
    ['SENTRY_DSN', 'https://abc123@o1.ingest.sentry.io/42', 'https://user@o1.ingest.sentry.io/42'],
    ['SLACK_WEBHOOK_URL', 'https://hooks.slack.com/services/T0AB12CD3/B0AB12CD3/xyzXYZ123456', 'https://hooks.slack.com'],
    ['API_URL', 'https://api.example.com/v1?key=secret#x', 'https://api.example.com/v1'],
    ['STRIPE_SECRET', 'sk_live_abc', ''],
    ['API_KEY', '12345', ''],
    ['APP_NAME', 'Some Display Name', ''],
    ['CONFIG', '{"token":"abc"}', '{}'],
    ['GOOGLE_CREDENTIALS', '{"private_key":"..."}', '{}'],
    ['ALLOWED_IPS', '["10.0.0.1"]', '[]'],
    ['ADMIN_EMAIL', 'me@corp.com', 'user@example.com'],
    ['PRIVATE_KEY', '-----BEGIN-----\nabc', ''],
  ];
  for (const [key, value, expected] of cases) {
    it(`${key}`, () => assert.equal(sanitizeValue(key, value), expected));
  }
});

describe('generateExample', () => {
  it('strips secrets but keeps layout, comments and structure', () => {
    const env = [
      '# Server',
      'PORT=8080',
      'export DEBUG=true',
      '',
      '# Secrets',
      'API_KEY=sk_live_123 # from 1password',
      '# OLD_TOKEN=abc123',
      'DATABASE_URL="postgres://admin:hunter2@db:5432/app"',
      'SENTRY_DSN=',
      'CERT="-----BEGIN-----',
      'secretbody',
      '-----END-----"',
      'JUNK LINE',
      'PORT=9090',
    ].join('\n');
    const { content, variables, changed } = generateExample(env);

    assert.doesNotMatch(content, /sk_live|hunter2|abc123|secretbody|JUNK/);
    assert.match(content, /^# Server$/m);
    assert.match(content, /^export DEBUG=true$/m);
    assert.match(content, /^API_KEY= # from 1password$/m);
    assert.match(content, /^# OLD_TOKEN=$/m);
    assert.match(content, /^DATABASE_URL=postgres:\/\/user:password@db:5432\/app$/m);
    assert.match(content, /^SENTRY_DSN= # @optional$/m);
    assert.match(content, /^CERT=$/m);
    assert.deepEqual(content.match(/^PORT=.*$/gm), ['PORT=9090'], 'only the effective definition');
    assert.equal(variables, 6);
    assert.equal(changed, 3);
    assert.ok(content.endsWith('\n') && !content.endsWith('\n\n'));
  });

  it('produces an example that the source .env passes without warnings', () => {
    const p = project({
      '.env': [
        'PORT=8080',
        'DEBUG=yes',
        'RETRIES=3',
        'ZIP=01234',
        'API_URL=https://api.dev/v2',
        'DATABASE_URL=postgres://a:b@db:5432/x',
        'BAD_URL=http//oops',
        'ADMIN=me@corp.com',
        'FLAGS={"a":1}',
        'API_KEY=sk_live_x',
        'EMPTY=',
        'NAME=Hello World',
        '',
      ].join('\n'),
    });
    p.write('.env.example', generateExample(p.read('.env')).content);
    const report = checkEnv({ cwd: p.dir });
    assert.deepEqual(report.issues, []);
  });
});

describe('fix commands', () => {
  it('are valid shell that brings the files back in sync', { skip: process.platform === 'win32' }, () => {
    const p = project({
      '.env.example': [
        'PORT=3000',
        `GREETING="it's $HOME"`,
        'PERCENT=100% %s',
        'JSON={"a":1}',
        'TOKEN=',
        '',
      ].join('\n'),
      // no trailing newline on purpose
      '.env': 'PORT=3000\nNEW_FLAG=true\nNEW_EMPTY=\nNEW_SECRET=abc123',
    });
    const before = checkEnv({ cwd: p.dir });
    assert.match(before.fixes.commands[0]!, /^\{ echo; printf/, 'adds a newline before appending');
    assert.deepEqual(before.fixes.needsValue, ['TOKEN']);
    for (const command of before.fixes.commands) execFileSync('sh', ['-c', command], { cwd: p.dir });

    const env = parseDotenv(p.read('.env')).values;
    assert.equal(env.get('GREETING'), "it's $HOME");
    assert.equal(env.get('PERCENT'), '100% %s');
    assert.equal(env.get('JSON'), '{"a":1}');
    assert.equal(env.get('NEW_SECRET'), 'abc123');
    const example = p.read('.env.example');
    assert.match(example, /^NEW_FLAG=true$/m);
    assert.match(example, /^NEW_EMPTY= # @optional$/m);
    assert.match(example, /^NEW_SECRET=$/m);

    const after = checkEnv({ cwd: p.dir });
    assert.deepEqual(
      after.issues.map((issue) => `${issue.kind}:${issue.key}`),
      ['empty:TOKEN'],
    );
  });
});
