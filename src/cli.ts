#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createInterface, type Interface } from 'node:readline/promises';
import { checkEnv, loadSchema, type CheckReport } from './check.js';
import { createPalette, supportsColor, type Palette } from './color.js';
import { EnvDrifterError } from './errors.js';
import { appendLines } from './fs.js';
import { formatReport, reportToJson } from './report.js';
import { generateExample } from './sanitize.js';
import { closest, plural } from './text.js';
import { generateTypes } from './typegen.js';
import { VERSION } from './version.js';

const COMMANDS = ['check', 'fix', 'init', 'types'] as const;
type Command = (typeof COMMANDS)[number];

const FLAGS = [
  'env', 'example', 'out', 'strict', 'json', 'color', 'no-color', 'yes', 'dry-run', 'force', 'process-env', 'help', 'version',
];

const HELP = `env-drifter ${VERSION} — keep .env in sync with .env.example

Usage
  env-drifter [command] [options]

Commands
  check   Compare .env with .env.example: missing, invalid and undocumented
          variables, plus copy-pasteable fixes (default)
  fix     Append missing variables to .env and document new ones in .env.example
  init    Create .env.example from .env, stripping secret values
  types   Print a TypeScript interface for the variables in .env.example

Options
  --env <path>       env file                         (default: .env)
  --example <path>   schema file                      (default: .env.example)
  --strict           treat warnings, such as undocumented variables, as errors
  --process-env      check: also read values from the current environment (CI)
  --json             machine-readable output
  --no-color         disable colors (NO_COLOR is honored too)
  -y, --yes          fix: apply without asking
  --dry-run          fix, init: show what would change and write nothing
  -f, --force        init: overwrite an existing example file
  -o, --out <path>   types: write to a file instead of stdout
  -h, --help         show this help
  -v, --version      print the version

Exit codes
  0  no errors   1  errors found   2  bad usage or unreadable files   130  cancelled

Annotations in .env.example
  PORT=3000                 # @type=port
  NODE_ENV=development      # @type=enum(development,staging,production)
  SENTRY_DSN=               # @optional @type=url
  SLUG=my-app               # @regex=^[a-z0-9-]+$
`;

interface CliArgs {
  command: Command;
  env: string;
  example: string;
  out: string | undefined;
  strict: boolean;
  json: boolean;
  color: boolean | undefined;
  yes: boolean;
  dryRun: boolean;
  force: boolean;
  processEnv: boolean;
  help: boolean;
  version: boolean;
}

class UsageError extends Error {}

function parseArgs(argv: readonly string[]): CliArgs {
  const args: CliArgs = {
    command: 'check',
    env: '.env',
    example: '.env.example',
    out: undefined,
    strict: false,
    json: false,
    color: undefined,
    yes: false,
    dryRun: false,
    force: false,
    processEnv: false,
    help: false,
    version: false,
  };
  let sawCommand = false;

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]!;
    if (!token.startsWith('-') || token === '-') {
      if (sawCommand) throw new UsageError(`unexpected argument "${token}"`);
      if (!(COMMANDS as readonly string[]).includes(token)) {
        const hint = closest(token, COMMANDS);
        throw new UsageError(`unknown command "${token}"${hint ? `; did you mean "${hint}"?` : ''}`);
      }
      args.command = token as Command;
      sawCommand = true;
      continue;
    }

    const eq = token.indexOf('=');
    const name = eq === -1 ? token : token.slice(0, eq);
    const inline = eq === -1 ? undefined : token.slice(eq + 1);
    const value = (): string => {
      if (inline !== undefined) {
        if (inline === '') throw new UsageError(`${name} needs a value`);
        return inline;
      }
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('-')) throw new UsageError(`${name} needs a value`);
      i++;
      return next;
    };
    const flag = (): true => {
      if (inline !== undefined) throw new UsageError(`${name} does not take a value`);
      return true;
    };

    switch (name) {
      case '--env': args.env = value(); break;
      case '--example': args.example = value(); break;
      case '--out': case '-o': args.out = value(); break;
      case '--strict': args.strict = flag(); break;
      case '--json': args.json = flag(); break;
      case '--color': args.color = flag(); break;
      case '--no-color': flag(); args.color = false; break;
      case '--yes': case '-y': args.yes = flag(); break;
      case '--dry-run': args.dryRun = flag(); break;
      case '--force': case '-f': args.force = flag(); break;
      case '--process-env': args.processEnv = flag(); break;
      case '--help': case '-h': args.help = flag(); break;
      case '--version': case '-v': args.version = flag(); break;
      default: {
        const hint = closest(name.replace(/^-+/, ''), FLAGS);
        throw new UsageError(`unknown option ${name}${hint ? `; did you mean --${hint}?` : ''}`);
      }
    }
  }
  return args;
}

function print(text: string): void {
  process.stdout.write(text.endsWith('\n') ? text : `${text}\n`);
}

function printJson(value: unknown): void {
  print(JSON.stringify(value, null, 2));
}

function check(args: CliArgs): CheckReport {
  return checkEnv({
    envPath: args.env,
    examplePath: args.example,
    strict: args.strict,
    processEnv: args.processEnv ? process.env : undefined,
  });
}

function runCheck(args: CliArgs, p: Palette): number {
  const report = check(args);
  if (args.json) printJson(reportToJson(report));
  else print(formatReport(report, p));
  return report.ok ? 0 : 1;
}

async function confirm(rl: Interface, signal: AbortSignal, question: string): Promise<boolean> {
  const answer = (await rl.question(`${question} [Y/n] `, { signal })).trim().toLowerCase();
  return answer === '' || answer === 'y' || answer === 'yes';
}

async function ask(questions: ReadonlyArray<{ text: string; enabled: boolean }>): Promise<boolean[]> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const controller = new AbortController();
  rl.on('SIGINT', () => rl.close());
  rl.on('close', () => controller.abort());
  try {
    const answers: boolean[] = [];
    for (const question of questions) {
      answers.push(question.enabled ? await confirm(rl, controller.signal, question.text) : false);
    }
    return answers;
  } catch (error) {
    if ((error as Error).name === 'AbortError') {
      process.stdout.write('\n');
      throw new EnvDrifterError('CANCELLED', 'Cancelled. Nothing was changed.');
    }
    throw error;
  } finally {
    rl.close();
  }
}

async function runFix(args: CliArgs, p: Palette): Promise<number> {
  const report = check(args);
  const { envAppend, exampleAppend } = report.fixes;

  if (envAppend.length === 0 && exampleAppend.length === 0) {
    if (args.json) {
      printJson({ ok: report.ok, applied: { env: [], example: [] }, report: reportToJson(report) });
    } else {
      print(p.green(`✔ Nothing to append: ${args.env} and ${args.example} define the same variables.`));
      if (!report.ok || report.warnings > 0) print(`\n${formatReport(report, p)}`);
    }
    return report.ok ? 0 : 1;
  }

  if (!args.json) {
    const out = [p.dim(`env-drifter fix · ${args.env} vs ${args.example}`), ''];
    if (envAppend.length > 0) {
      out.push(p.bold(`Append to ${args.env} (defaults from ${args.example}):`));
      for (const line of envAppend) out.push(p.green(`  + ${line}`));
    }
    if (exampleAppend.length > 0) {
      out.push(p.bold(`Document in ${args.example} (values sanitized):`));
      for (const line of exampleAppend) out.push(p.green(`  + ${line}`));
    }
    print(`${out.join('\n')}\n`);
  }

  if (args.dryRun) {
    if (args.json) printJson({ ok: report.ok, dryRun: true, planned: { env: envAppend, example: exampleAppend }, report: reportToJson(report) });
    else print(p.dim('Dry run: nothing was written.'));
    return report.ok ? 0 : 1;
  }

  let applyEnv = envAppend.length > 0;
  let applyExample = exampleAppend.length > 0;
  if (!args.yes) {
    if (args.json || !process.stdin.isTTY) {
      throw new EnvDrifterError(
        'NOT_INTERACTIVE',
        'fix asks before writing, but this is not an interactive terminal. Re-run with --yes to apply, or --dry-run to preview.',
      );
    }
    [applyEnv = false, applyExample = false] = await ask([
      { text: `Append ${plural(envAppend.length, 'variable')} to ${args.env}?`, enabled: applyEnv },
      { text: `Document ${plural(exampleAppend.length, 'variable')} in ${args.example}?`, enabled: applyExample },
    ]);
  }

  // A new env file may hold secrets, so only the owner can read it.
  if (applyEnv) appendLines(resolve(args.env), envAppend, { mode: 0o600 });
  if (applyExample) appendLines(resolve(args.example), exampleAppend);
  const after = check(args);

  if (args.json) {
    printJson({
      ok: after.ok,
      applied: { env: applyEnv ? envAppend : [], example: applyExample ? exampleAppend : [] },
      report: reportToJson(after),
    });
    return after.ok ? 0 : 1;
  }
  if (applyEnv) print(p.green(`✔ Appended ${plural(envAppend.length, 'variable')} to ${args.env}`));
  if (applyExample) print(p.green(`✔ Documented ${plural(exampleAppend.length, 'variable')} in ${args.example}`));
  if (!applyEnv && !applyExample) print(p.dim('Nothing was changed.'));
  print(`\n${formatReport(after, p)}`);
  return after.ok ? 0 : 1;
}

function runInit(args: CliArgs, p: Palette): number {
  const envFile = resolve(args.env);
  if (!existsSync(envFile)) {
    throw new EnvDrifterError('ENV_NOT_FOUND', `${args.env} not found. init builds ${args.example} from an existing env file.`);
  }
  const result = generateExample(readFileSync(envFile, 'utf8'), { sourceName: args.env });
  const exampleFile = resolve(args.example);
  const exists = existsSync(exampleFile);

  if (args.dryRun) {
    if (args.json) printJson({ ok: true, dryRun: true, file: args.example, variables: result.variables, changed: result.changed, content: result.content });
    else print(result.content);
    return 0;
  }
  if (exists && !args.force) {
    throw new EnvDrifterError(
      'EXAMPLE_EXISTS',
      `${args.example} already exists. Use --force to overwrite it, or "env-drifter fix" to add only what is missing.`,
    );
  }
  writeFileSync(exampleFile, result.content);
  if (args.json) {
    printJson({ ok: true, file: args.example, overwritten: exists, variables: result.variables, changed: result.changed });
  } else {
    print(p.green(`✔ ${exists ? 'Overwrote' : 'Created'} ${args.example} with ${plural(result.variables, 'variable')}`));
    print(p.dim(`  ${plural(result.changed, 'value')} emptied or generalized. Secrets are detected by key name and value`));
    print(p.dim('  shape, so read the file before committing it.'));
  }
  return 0;
}

function runTypes(args: CliArgs, p: Palette): number {
  const schema = loadSchema(args.example);
  const content = generateTypes(schema, { source: args.example });
  if (args.out) {
    const file = resolve(args.out);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  if (args.json) printJson({ ok: true, file: args.out, variables: schema.vars.size, content });
  else if (args.out) print(p.green(`✔ Wrote ${args.out} (${plural(schema.vars.size, 'variable')})`));
  else print(content);
  return 0;
}

async function main(argv: readonly string[]): Promise<number> {
  let args: CliArgs;
  try {
    args = parseArgs(argv);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    process.stderr.write(`env-drifter: ${error.message}\nRun "env-drifter --help" for usage.\n`);
    return 2;
  }
  if (args.help) {
    print(HELP);
    return 0;
  }
  if (args.version) {
    print(VERSION);
    return 0;
  }

  const color = args.json ? false : (args.color ?? supportsColor(process.stdout, process.env));
  const p = createPalette(color);
  try {
    switch (args.command) {
      case 'check': return runCheck(args, p);
      case 'fix': return await runFix(args, p);
      case 'init': return runInit(args, p);
      case 'types': return runTypes(args, p);
    }
  } catch (error) {
    if (!(error instanceof EnvDrifterError)) throw error;
    if (args.json) printJson({ ok: false, error: { code: error.code, message: error.message } });
    else process.stderr.write(`${createPalette(args.color ?? supportsColor(process.stderr, process.env)).red('✖')} ${error.message}\n`);
    return error.code === 'CANCELLED' ? 130 : 2;
  }
}

process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EPIPE') process.exit(0); // e.g. `env-drifter check | head`
  throw error;
});

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    process.stderr.write(`env-drifter: unexpected error\n${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
    process.exitCode = 2;
  },
);
