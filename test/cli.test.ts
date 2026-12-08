import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { describe, it } from 'node:test';
import { VERSION } from '@maheshmthorat/env-drift';
import { cli, project } from './helpers.ts';

const EXAMPLE = [
  '# Server',
  'PORT=3000',
  'NODE_ENV=development # @type=enum(development,production)',
  'API_URL=https://api.example.com',
  'API_KEY=',
  'SENTRY_DSN= # @optional @type=url',
  '',
].join('\n');
const VALID = 'PORT=8080\nNODE_ENV=production\nAPI_URL=https://x.dev\nAPI_KEY=k\n';
const ANSI = /\u001b\[/;

describe('env-drift check', () => {
  it('exits 0 when .env matches', () => {
    const p = project({ '.env.example': EXAMPLE, '.env': VALID });
    const result = cli([], { cwd: p.dir });
    assert.equal(result.code, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /✔ \.env matches \.env\.example · 5 variables checked/);
    assert.doesNotMatch(result.stdout, ANSI);
  });

  it('exits 1 with grouped problems and copy-pasteable fixes', () => {
    const p = project({ '.env.example': EXAMPLE, '.env': 'PORT=abc\nNODE_ENV=prod\nAPI_KEY=\nLEGACY=1\n' });
    const result = cli(['check'], { cwd: p.dir });
    assert.equal(result.code, 1);
    assert.match(result.stdout, /✖ Missing \(2\)/);
    assert.match(result.stdout, /API_URL\s+\.env\.example:4\s+missing from \.env \(expects url\)/);
    assert.match(result.stdout, /API_KEY\s+\.env:3\s+is empty \(expects string\)/);
    assert.match(result.stdout, /✖ Invalid values \(2\)/);
    assert.match(result.stdout, /PORT\s+\.env:1\s+expected a port \(integer 1–65535\) \(got "abc"\)/);
    assert.match(result.stdout, /⚠ Undocumented \(1\)/);
    assert.match(result.stdout, /printf '%s\\n' 'API_URL=https:\/\/api\.example\.com' >> \.env/);
    assert.match(result.stdout, /printf '%s\\n' 'LEGACY=1' >> \.env\.example/);
    assert.match(result.stdout, /set real values for: API_KEY/);
    assert.match(result.stdout, /or run: npx @maheshmthorat\/env-drift fix\n/);
  });

  it('treats undocumented variables as warnings unless --strict', () => {
    const p = project({ '.env.example': EXAMPLE, '.env': `${VALID}LEGACY=1\n` });
    const loose = cli([], { cwd: p.dir });
    assert.equal(loose.code, 0);
    assert.match(loose.stdout, /✔ no errors · 1 warning/);
    const strict = cli(['--strict'], { cwd: p.dir });
    assert.equal(strict.code, 1);
    assert.match(strict.stdout, /✖ Undocumented \(1\)/);
  });

  it('supports custom paths and repeats them in the suggested fix command', () => {
    const p = project({ 'config/example.env': 'A=1\n', 'config/local.env': '' });
    const result = cli(['--env', 'config/local.env', '--example=config/example.env'], { cwd: p.dir });
    assert.equal(result.code, 1);
    assert.match(result.stdout, />> config\/local\.env/);
    assert.match(result.stdout, /npx @maheshmthorat\/env-drift fix --env config\/local\.env --example config\/example\.env/);
  });

  it('prints machine-readable JSON with --json', () => {
    const p = project({ '.env.example': EXAMPLE, '.env': 'PORT=abc\nAPI_KEY=sk_live_secret\n' });
    const result = cli(['--json'], { cwd: p.dir, env: { FORCE_COLOR: '1', NO_COLOR: '' } });
    assert.equal(result.code, 1);
    assert.doesNotMatch(result.stdout, ANSI);
    assert.doesNotMatch(result.stdout, /sk_live_secret/);
    const json = JSON.parse(result.stdout) as Record<string, any>;
    assert.equal(json.ok, false);
    assert.deepEqual(json.summary, { errors: 3, warnings: 0, checked: 5 });
    assert.deepEqual(
      json.issues.map((issue: { kind: string; key: string }) => `${issue.kind}:${issue.key}`),
      ['invalid:PORT', 'missing:NODE_ENV', 'missing:API_URL'],
    );
    assert.equal(json.fixes.commands.length, 1);
    assert.equal(json.variables.find((v: { key: string }) => v.key === 'NODE_ENV').type, 'enum');
  });

  it('reads the real environment with --process-env', () => {
    const p = project({ '.env.example': EXAMPLE });
    const env = { PORT: '80', NODE_ENV: 'production', API_URL: 'https://x.dev', API_KEY: 'k' };
    assert.equal(cli([], { cwd: p.dir, env }).code, 1, 'ignored without the flag');
    assert.equal(cli(['--process-env'], { cwd: p.dir, env }).code, 0);
  });

  it('treats a missing .env as empty', () => {
    const p = project({ '.env.example': EXAMPLE });
    const result = cli([], { cwd: p.dir });
    assert.equal(result.code, 1);
    assert.match(result.stdout, /\.env does not exist yet/);
  });

  it('exits 2 when .env.example is missing', () => {
    const p = project({ '.env': VALID });
    const result = cli([], { cwd: p.dir });
    assert.equal(result.code, 2);
    assert.match(result.stderr, /\.env\.example not found .*npx @maheshmthorat\/env-drift init/);
    const json = cli(['--json'], { cwd: p.dir });
    assert.equal(JSON.parse(json.stdout).error.code, 'EXAMPLE_NOT_FOUND');
  });

  it('uses colors only when allowed', () => {
    const p = project({ '.env.example': EXAMPLE, '.env': VALID });
    assert.match(cli([], { cwd: p.dir, env: { FORCE_COLOR: '1', NO_COLOR: '' } }).stdout, ANSI);
    assert.doesNotMatch(cli(['--no-color'], { cwd: p.dir, env: { FORCE_COLOR: '1', NO_COLOR: '' } }).stdout, ANSI);
    assert.match(cli(['--color'], { cwd: p.dir }).stdout, ANSI);
  });
});

describe('env-drift fix', () => {
  it('--yes appends missing variables and documents new ones', () => {
    const p = project({ '.env.example': EXAMPLE, '.env': 'PORT=8080\nAPI_KEY=k\nLEGACY=true' });
    const result = cli(['fix', '--yes'], { cwd: p.dir });
    assert.equal(result.code, 0, result.stdout);
    assert.match(result.stdout, /✔ Appended 2 variables to \.env/);
    assert.match(result.stdout, /✔ Documented 1 variable in \.env\.example/);
    assert.match(p.read('.env'), /LEGACY=true\nNODE_ENV=development\nAPI_URL=https:\/\/api\.example\.com\n$/);
    assert.match(p.read('.env.example'), /\nLEGACY=true\n$/);
    assert.equal(cli([], { cwd: p.dir }).code, 0);
  });

  it('exits 1 when values still need filling in', () => {
    const p = project({ '.env.example': EXAMPLE, '.env': 'PORT=8080\n' });
    const result = cli(['fix', '-y'], { cwd: p.dir });
    assert.equal(result.code, 1);
    assert.match(result.stdout, /API_KEY\s+\S+\s+is empty/);
  });

  it('--dry-run writes nothing', () => {
    const p = project({ '.env.example': EXAMPLE, '.env': 'PORT=8080\n' });
    const result = cli(['fix', '--dry-run'], { cwd: p.dir });
    assert.match(result.stdout, /\+ NODE_ENV=development/);
    assert.match(result.stdout, /Dry run: nothing was written/);
    assert.equal(p.read('.env'), 'PORT=8080\n');
  });

  it('refuses to prompt when stdin is not a terminal', () => {
    const p = project({ '.env.example': EXAMPLE, '.env': 'PORT=8080\n' });
    const result = cli(['fix'], { cwd: p.dir });
    assert.equal(result.code, 2);
    assert.match(result.stderr, /--yes/);
    assert.equal(p.read('.env'), 'PORT=8080\n');
  });

  it('creates a missing .env readable only by its owner', { skip: process.platform === 'win32' }, () => {
    const p = project({ '.env.example': 'PORT=3000\n' });
    assert.equal(cli(['fix', '--yes'], { cwd: p.dir }).code, 0);
    assert.equal(p.read('.env'), 'PORT=3000\n');
    assert.equal(statSync(p.path('.env')).mode & 0o777, 0o600);
  });

  it('reports when there is nothing to append', () => {
    const p = project({ '.env.example': EXAMPLE, '.env': VALID });
    const result = cli(['fix'], { cwd: p.dir });
    assert.equal(result.code, 0);
    assert.match(result.stdout, /Nothing to append/);
  });
});

describe('env-drift init', () => {
  it('creates .env.example and will not overwrite it without --force', () => {
    const p = project({ '.env': 'PORT=8080\nAPI_KEY=sk_live_123\nDEBUG=true\n' });
    const first = cli(['init'], { cwd: p.dir });
    assert.equal(first.code, 0, first.stderr);
    assert.match(first.stdout, /Created \.env\.example with 3 variables/);
    assert.match(p.read('.env.example'), /^PORT=8080\nAPI_KEY=\nDEBUG=true\n$/m);

    const again = cli(['init'], { cwd: p.dir });
    assert.equal(again.code, 2);
    assert.match(again.stderr, /already exists/);
    assert.equal(cli(['init', '--force'], { cwd: p.dir }).code, 0);
    assert.equal(cli([], { cwd: p.dir }).code, 0, 'the generated example accepts the .env');
  });

  it('prints instead of writing with --dry-run', () => {
    const p = project({ '.env': 'TOKEN=abc\n' });
    const result = cli(['init', '--dry-run'], { cwd: p.dir });
    assert.match(result.stdout, /^TOKEN=$/m);
    assert.throws(() => p.read('.env.example'));
  });

  it('fails clearly when .env is missing', () => {
    const p = project();
    const result = cli(['init'], { cwd: p.dir });
    assert.equal(result.code, 2);
    assert.match(result.stderr, /\.env not found/);
  });
});

describe('env-drift types', () => {
  it('prints a TypeScript interface', () => {
    const p = project({ '.env.example': `${EXAMPLE}FLAGS={}\nweird.key-name=1\n` });
    const result = cli(['types'], { cwd: p.dir });
    assert.equal(result.code, 0);
    assert.match(result.stdout, /export interface Env \{/);
    assert.match(result.stdout, /\/\*\* Server · port \*\/\n {2}PORT: number;/);
    assert.match(result.stdout, / {2}NODE_ENV: "development" \| "production";/);
    assert.match(result.stdout, / {2}SENTRY_DSN\?: string;/);
    assert.match(result.stdout, / {2}FLAGS: unknown;/);
    assert.match(result.stdout, / {2}"weird\.key-name": number;/);
  });

  it('writes to --out', () => {
    const p = project({ '.env.example': EXAMPLE });
    const result = cli(['types', '--out', 'src/env.d.ts'], { cwd: p.dir });
    assert.match(result.stdout, /Wrote src\/env\.d\.ts \(5 variables\)/);
    assert.match(p.read('src/env.d.ts'), /API_KEY: string;/);
  });
});

describe('usage', () => {
  it('prints help and version', () => {
    const p = project();
    const help = cli(['--help'], { cwd: p.dir });
    assert.equal(help.code, 0);
    assert.match(help.stdout, /Usage\n {2}env-drift \[command\] \[options\]/);
    assert.equal(cli(['-v'], { cwd: p.dir }).stdout.trim(), VERSION);
  });

  it('rejects unknown commands and options with suggestions', () => {
    const p = project();
    const command = cli(['chekc'], { cwd: p.dir });
    assert.equal(command.code, 2);
    assert.match(command.stderr, /unknown command "chekc"; did you mean "check"\?/);
    assert.match(cli(['--strcit'], { cwd: p.dir }).stderr, /did you mean --strict\?/);
    assert.match(cli(['--env'], { cwd: p.dir }).stderr, /--env needs a value/);
    assert.match(cli(['--json=yes'], { cwd: p.dir }).stderr, /--json does not take a value/);
  });
});
