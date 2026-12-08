# env-drift

`@maheshmthorat/env-drift`

Catch `.env` drift before it crashes your app.

`env-drift` treats `.env.example` as the single source of truth. It infers a type for every variable from the example values (plus optional `# @type=…` annotations), then checks your `.env` against it: in the terminal and in CI with `npx env-drift`, and at startup with `loadEnv()`.

- **Missing variables:** documented in `.env.example`, absent or empty in `.env`
- **Invalid values:** `PORT=abc`, `API_URL=localhost:3000`, `NODE_ENV=prod` when only `development|production` are allowed
- **Undocumented variables:** set in `.env` but never added to `.env.example`
- **Copy-pasteable fixes:** shell commands that bring both files back in sync
- **Typed runtime loader:** `"3000"` → `3000`, `"true"` → `true`, JSON → objects, with a full TypeScript generic
- **Zero dependencies.** ESM and CommonJS. Node.js 20+.

```text
$ npx env-drift
env-drift · .env vs .env.example

✖ Missing (2)
  REDIS_URL    .env.example:9  missing from .env (expects url)
  API_KEY      .env:6          is empty (expects string)

✖ Invalid values (3)
  PORT         .env:1          expected a port (integer 1–65535) (got "abc")
  NODE_ENV     .env:2          expected one of development, staging, production (got "prod")
  API_URL      .env:3          expected a URL with a scheme, like https:// (got "localhost:3000")

⚠ Undocumented (1)
  LEGACY_FLAG  .env:12         not documented in .env.example

✖ 5 errors · 1 warning · 13 variables checked

Fix it:
  printf '%s\n' 'REDIS_URL=redis://localhost:6379' >> .env
  printf '%s\n' 'LEGACY_FLAG=1' >> .env.example
  then set real values for: API_KEY
  or run: npx @maheshmthorat/env-drift fix
```

## Install

The package is published to GitHub Packages, which asks for a GitHub token even to install. Create a classic personal access token with the `read:packages` scope, export it as `GITHUB_TOKEN`, and add this `.npmrc` to your project (npm fills in `${GITHUB_TOKEN}` itself, so the file holds no secret):

```ini
@maheshmthorat:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${GITHUB_TOKEN}
```

```sh
npm install --save-dev @maheshmthorat/env-drift   # or as a dependency if you use loadEnv() at runtime
```

Once it is installed, the command is `env-drift` (`npx env-drift`, or `env-drift` inside package.json scripts). Without installing it, run `npx @maheshmthorat/env-drift`; a bare `npx env-drift` would look the name up on npmjs.com instead, where it is not this package.

## Quick start

```sh

npx env-drift init     # no .env.example yet? create one from .env, secrets stripped
npx env-drift          # check .env against .env.example
npx env-drift fix      # append what is missing, after asking
```

At application startup:

```ts
import { loadEnv } from '@maheshmthorat/env-drift';

const env = loadEnv<{ PORT: number; DEBUG: boolean; API_URL: string }>();
app.listen(env.PORT);
```

## `.env.example` is the schema

Every variable in `.env.example` is **required** (present and non-empty) unless marked `@optional`. Its type comes from an annotation if there is one, otherwise from its name and example value.

### Inferred types

| Example line | Type | Why |
| --- | --- | --- |
| `PORT=3000`, `DB_PORT=5432`, `PORT=` | `port` | key has a `PORT` segment and the value is empty or 1–65535 |
| `DEBUG=false` | `boolean` | `true` or `false`, any case |
| `API_URL=https://api.example.com` | `url` | has a `scheme://` (`http`, `https`, `postgres`, `redis`, …) |
| `ADMIN_EMAIL=admin@example.com` | `email` | looks like an email address |
| `FEATURES={"beta":false}`, `HOSTS=[]` | `json` | a JSON object or array |
| `MAX_RETRIES=3`, `RATIO=0.75` | `number` | a plain number |
| `API_KEY=`, `APP_NAME=acme` | `string` | anything else, including empty |

Integers only become `port` when the key says so: `MAX_RETRIES=3` is a `number`, and so is `REPORT_COUNT=5`. Values with leading zeros (`ZIP=01234`) and integers too large for a JavaScript number (`ACCOUNT_ID=123456789012345678901`) stay `string` so they are never mangled.

### Annotations

Annotations override inference. Put them in the comment on the same line, or in comment lines directly above the variable (no blank line in between). When both are present, the same-line comment wins.

```sh
PORT=3000 # @type=port
NODE_ENV=development # @type=enum(development,staging,production)
SENTRY_DSN= # @optional @type=url

# Lowercase letters, digits and underscores only
# @regex=^[a-z0-9_]+$
DB_SCHEMA=public
```

| Annotation | Meaning |
| --- | --- |
| `@type=string\|number\|port\|boolean\|url\|email\|json` | Set the type. |
| `@type=enum(a,b,c)` | Value must be exactly one of these (case-sensitive). |
| `@optional` | May be missing or empty. If set, it is still validated. |
| `@required` | Required (the default). Overrides an `@optional` above the line. |
| `@regex=^pattern$` or `@regex=/pattern/i` | The value must also match. The pattern runs to the next ` @annotation` or the end of the comment. |

Other comment text becomes the variable's description (used by `env-drift types`). Typos are caught: `@optinal` is reported as `unknown annotation @optinal (did you mean @optional?)`, and an example value that fails its own annotation is reported too.

### What values pass

| Type | Accepts | `loadEnv()` returns |
| --- | --- | --- |
| `string` | any non-empty text | the string |
| `number` | `42`, `-1`, `3.14`, `1e3` | `number` |
| `port` | integers 1–65535 | `number` |
| `boolean` | `true/false`, `1/0`, `yes/no`, `on/off`, any case | `boolean` |
| `url` | absolute URLs with `scheme://` (`localhost:3000` fails, with a hint) | the string |
| `email` | `name@domain.tld` | the string |
| `json` | any valid JSON | the parsed value |
| `enum(…)` | one of the listed values | the string |

Whitespace around typed values is ignored; whitespace-only values count as empty.

## CLI

```text
env-drift [command] [options]
```

| Command | What it does |
| --- | --- |
| `check` (default) | Report missing, empty, invalid and undocumented variables, file problems, and the commands that fix them. |
| `fix` | Append missing variables to `.env` (with the example values as defaults) and document new ones in `.env.example` (sanitized). Asks before each file. |
| `init` | Create `.env.example` from `.env`, keeping layout and comments and stripping secret values. |
| `types` | Print a TypeScript interface for the variables, for use with `loadEnv<Env>()`. |

| Option | |
| --- | --- |
| `--env <path>` | env file (default `.env`) |
| `--example <path>` | schema file (default `.env.example`) |
| `--strict` | treat warnings (undocumented variables, duplicates, bad annotations) as errors |
| `--process-env` | `check`/`fix`: also read values from the current environment, for CI and containers without a `.env` |
| `--json` | machine-readable output; contains no secret values |
| `--no-color` / `--color` | force colors off or on; `NO_COLOR` and `FORCE_COLOR` are honored, and color is off when output is not a terminal |
| `-y, --yes` | `fix`: apply without asking |
| `--dry-run` | `fix`, `init`: show what would change, write nothing |
| `-f, --force` | `init`: overwrite an existing example file |
| `-o, --out <path>` | `types`: write to a file |

**Exit codes:** `0` no errors · `1` errors found (warnings alone exit 0 unless `--strict`) · `2` bad usage or unreadable files · `130` cancelled at a prompt.

### The fix commands

`check` prints one command per file, ready to paste:

```sh
printf '%s\n' 'DATABASE_URL=postgres://localhost:5432/app' 'API_KEY=' >> .env
```

`printf '%s\n'` with single-quoted arguments is safe for values containing `%`, `$`, quotes, backslashes or spaces, and if the file does not end with a newline the command adds one first (`{ echo; printf …; } >> .env`). Values written to `.env.example` go through the same sanitizer as `init`. Variables whose example value is empty are listed under "then set real values for" because appending them only creates a blank to fill in.

The commands are POSIX shell (bash, zsh, sh, Git Bash). On Windows PowerShell or cmd, run `npx env-drift fix --yes` instead.

`fix` creates a new `.env` with owner-only permissions (`0600`), keeps the file's CRLF line endings, and exits with the status of a fresh check afterwards, so it exits `1` while values still need filling in.

### In CI

```yaml
# Installing from GitHub Packages in Actions: setup-node writes the .npmrc.
- uses: actions/setup-node@v5
  with:
    node-version: 24
    registry-url: https://npm.pkg.github.com
- run: npm ci
  env:
    NODE_AUTH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
# Validate the job's environment against .env.example.
# --strict also fails on warnings, such as a mistyped annotation.
- run: npx env-drift --strict --process-env
```

With `--process-env`, variables provided by the CI environment count as set, so no `.env` file is needed. A missing `.env` is treated as empty rather than as an error.

### `init`: what is kept and what is stripped

| In `.env` | In the generated `.env.example` |
| --- | --- |
| `DEBUG=true`, `PORT=8080`, `RETRIES=3`, `NODE_ENV=production` | kept as is |
| `DATABASE_URL=postgres://admin:hunter2@db:5432/app` | `postgres://user:password@db:5432/app` |
| `WEBHOOK_URL=https://hooks.slack.com/services/T0…/B0…/x…` | `https://hooks.slack.com` (paths that look like tokens are dropped, as are query strings) |
| `CONFIG={"token":"…"}` | `{}` |
| `ADMIN_EMAIL=me@corp.com` | `user@example.com` |
| `API_KEY=sk_live_…`, `DB_PASSWORD=…`, long or mixed-case text | empty |
| `# OLD_TOKEN=abc` (commented out) | `# OLD_TOKEN=` |
| `SENTRY_DSN=` (empty) | `SENTRY_DSN= # @optional` |

Secrets are recognized by key name (`SECRET`, `TOKEN`, `PASSWORD`, `PRIVATE`, `CREDENTIAL`, and segments such as `KEY`, `PASS`, `AUTH`, `DSN`, `SALT`, `CERT`) and by value shape. It is a heuristic: read the file before you commit it. The generated example always accepts the `.env` it came from.

## Runtime API

### `loadEnv<T>(options?)`

Reads `.env`, merges it with the real environment, validates against `.env.example`, and returns a frozen object of coerced values. It throws one `EnvValidationError` listing every problem, so a misconfigured deploy fails at startup with a clear message instead of later with `undefined`.

```ts
import { loadEnv } from '@maheshmthorat/env-drift';

const env = loadEnv({
  envPath: '.env',               // default; a missing file is fine; false to skip files
  examplePath: '.env.example',   // default; must exist at runtime
  strict: false,                 // true: fail on undocumented variables and other warnings
  coerce: true,                  // "3000" -> 3000, "true" -> true, JSON -> objects
});
```

| Option | Default | |
| --- | --- | --- |
| `envPath` | `'.env'` | File to load. Missing is fine (production usually has none). `false` skips it. |
| `examplePath` | `'.env.example'` | The schema. Ship it with your app (e.g. `COPY .env.example` in your Dockerfile). |
| `cwd` | `process.cwd()` | Directory the paths are relative to. |
| `strict` | `false` | Fail on warnings too. |
| `coerce` | `true` | Return numbers, booleans and parsed JSON instead of strings. |
| `processEnv` | `process.env` | Where existing values come from and where file values are written. |
| `override` | `false` | Let `.env` values win over values already in the environment. By default the environment wins, as in dotenv. |
| `populate` | `true` | Copy the file's values into `processEnv`, like `dotenv.config()`, so other libraries see them. |
| `onWarning` | none | Called with warnings (such as undocumented variables) when validation passes. |

Only variables documented in `.env.example` are returned. Optional variables that are unset or empty are left out, so `env.SENTRY_DSN` is `undefined`.

A failed load throws:

```text
EnvValidationError: env-drift: invalid environment (2 problems)

  PORT     .env:1          expected a port (integer 1–65535) (got "abc")
  API_URL  .env.example:3  missing from .env or the environment (expects url)

Schema: .env.example. Run "npx @maheshmthorat/env-drift check" for copy-pasteable fixes.
```

`error.issues` holds the same problems as objects (`kind`, `severity`, `key`, `message`, `file`, `line`, `expected`). Messages never include secret values: values of secret-looking keys appear as `[redacted]`, URL credentials as `****`, and long values are cut short.

### Types without repeating yourself

Pass a type argument:

```ts
const env = loadEnv<{ PORT: number; DEBUG: boolean; API_URL: string }>();
```

Or generate it from `.env.example` so it can never drift:

```sh
npx env-drift types --out src/env.d.ts
```

```ts
// src/env.d.ts (generated)
export interface Env {
  /** port */
  PORT: number;
  /** enum(development|staging|production) */
  NODE_ENV: "development" | "staging" | "production";
  /** url */
  SENTRY_DSN?: string;
}
```

```ts
import { loadEnv } from '@maheshmthorat/env-drift';
import type { Env } from './env.js';

export const env = loadEnv<Env>();
```

The generated types assume the default `coerce: true`.

### Other exports

| Export | |
| --- | --- |
| `checkEnv(options)` | What the `check` command runs: returns the issues plus the fix plan. Handy in a test: `assert.ok(checkEnv().ok)`. |
| `validateEnv({ schema, env, processEnv, strict, coerce })` | Pure validation, no file access. |
| `parseSchema(text)`, `loadSchema(path)` | Read a `.env.example` into rules. |
| `parseDotenv(text)` | The dotenv parser, with line numbers, comments and syntax errors. |
| `inferType(key, value)`, `validateValue(rule, raw)` | The inference and validation rules on their own. |
| `generateExample(text)`, `sanitizeValue(key, value)` | What `init` uses. |
| `generateTypes(schema)`, `planFixes(…)`, `formatReport(report)`, `reportToJson(report)` | Building blocks of the CLI. |
| `EnvdriftError`, `EnvValidationError` | Errors with a stable `code` (`ENV_INVALID`, `EXAMPLE_NOT_FOUND`, `READ_FAILED`). |

## The dotenv format env-drift reads

- `KEY=value`, `export KEY=value`, spaces around `=`
- `'single'` (literal), `"double"` (escapes `\n` `\r` `\t` `\"` `\\`) and `` `backtick` `` quotes
- Multi-line values in quotes; on a later line, the closing quote must end its line, so a stray quote cannot swallow the rest of the file
- Unquoted values end at a `#` that starts the value or follows whitespace, so `URL=https://x.dev/#top` keeps its anchor
- CRLF line endings and a UTF-8 BOM
- A key defined twice: the last definition wins, with a warning
- Lines that are not `KEY=value` are skipped with a warning

Variable expansion (`${OTHER_VAR}`) is not performed; such values are checked as written.

## Development

```sh
npm install
npm test        # builds ESM + CJS, type-checks, runs the test suite
```

Tests use the built-in `node:test` runner and run TypeScript directly, which needs Node.js 22.18 or later.

## License

MIT
