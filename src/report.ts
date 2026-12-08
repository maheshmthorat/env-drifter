import type { CheckReport } from './check.js';
import { PLAIN, type Palette } from './color.js';
import { plural, quotePath } from './text.js';
import type { Issue, IssueKind } from './types.js';
import { RUN } from './version.js';

const GROUPS: ReadonlyArray<{ title: string; kinds: readonly IssueKind[] }> = [
  { title: 'Missing', kinds: ['missing', 'empty'] },
  { title: 'Invalid values', kinds: ['invalid'] },
  { title: 'Undocumented', kinds: ['undocumented'] },
  { title: 'File problems', kinds: ['syntax', 'duplicate', 'schema'] },
];

function location(issue: Issue): string {
  if (!issue.file) return '';
  return issue.line === undefined ? issue.file : `${issue.file}:${issue.line}`;
}

/** One aligned line per issue: `KEY  file:line  message`. Columns line up across all of `alignWith`. */
export function issueRows(issues: readonly Issue[], palette: Palette = PLAIN, alignWith: readonly Issue[] = issues): string[] {
  const keyWidth = Math.min(32, Math.max(0, ...alignWith.map((issue) => issue.key?.length ?? 0)));
  const whereWidth = Math.max(0, ...alignWith.map((issue) => location(issue).length));
  return issues.map((issue) => {
    const key = (issue.key ?? '').padEnd(keyWidth);
    const where = location(issue).padEnd(whereWidth);
    return `${palette.bold(key)}  ${palette.dim(where)}  ${issue.message}`;
  });
}

function summaryLine(report: CheckReport, p: Palette): string {
  const checked = `${plural(report.checked, 'variable')} checked`;
  if (report.errors === 0 && report.warnings === 0) {
    return p.green(`✔ ${report.envPath} matches ${report.examplePath} · ${checked}`);
  }
  const parts = [report.errors > 0 ? p.red(`✖ ${plural(report.errors, 'error')}`) : p.green('✔ no errors')];
  if (report.warnings > 0) parts.push(p.yellow(plural(report.warnings, 'warning')));
  parts.push(p.dim(checked));
  return parts.join(p.dim(' · '));
}

/** The `npx <package> <command>` invocation that targets the same files. */
export function commandFor(command: string, report: Pick<CheckReport, 'envPath' | 'examplePath'>): string {
  let line = `${RUN} ${command}`;
  if (report.envPath !== '.env') line += ` --env ${quotePath(report.envPath)}`;
  if (report.examplePath !== '.env.example') line += ` --example ${quotePath(report.examplePath)}`;
  return line;
}

/** The human-readable `check` report. */
export function formatReport(report: CheckReport, p: Palette = PLAIN): string {
  const out = [p.dim(`env-drifter · ${report.envPath} vs ${report.examplePath}`), ''];
  if (!report.envExists) {
    out.push(p.yellow(`${report.envPath} does not exist yet, so every required variable is missing.`), '');
  }

  for (const group of GROUPS) {
    const items = report.issues.filter((issue) => group.kinds.includes(issue.kind));
    if (items.length === 0) continue;
    const isError = items.some((issue) => issue.severity === 'error');
    const title = `${isError ? '✖' : '⚠'} ${group.title} (${items.length})`;
    out.push(p.bold(isError ? p.red(title) : p.yellow(title)));
    for (const row of issueRows(items, p, report.issues)) out.push(`  ${row}`);
    out.push('');
  }

  out.push(summaryLine(report, p));

  const { commands, needsValue } = report.fixes;
  if (commands.length > 0 || needsValue.length > 0) {
    out.push('', p.bold('Fix it:'));
    for (const command of commands) out.push(`  ${p.cyan(command)}`);
    if (needsValue.length > 0) {
      out.push(`  ${p.dim(commands.length > 0 ? 'then set real values for:' : 'set real values for:')} ${needsValue.join(', ')}`);
    }
    if (commands.length > 0) out.push(p.dim(`  or run: ${commandFor('fix', report)}`));
  }
  return `${out.join('\n')}\n`;
}

/** The `--json` shape of a check report. Contains no secret values. */
export function reportToJson(report: CheckReport): Record<string, unknown> {
  return {
    ok: report.ok,
    env: report.envPath,
    example: report.examplePath,
    envExists: report.envExists,
    summary: { errors: report.errors, warnings: report.warnings, checked: report.checked },
    issues: report.issues,
    fixes: report.fixes,
    variables: [...report.schema.vars.values()].map((rule) => ({
      key: rule.key,
      type: rule.type,
      values: rule.values,
      optional: rule.optional,
      pattern: rule.pattern ? String(rule.pattern) : undefined,
      inferred: rule.inferred,
      description: rule.description,
    })),
  };
}

/** The message of the error `loadEnv()` throws. Plain text, no colors, no secrets. */
export function formatValidationError(issues: readonly Issue[], exampleFile: string): string {
  const errors = issues.filter((issue) => issue.severity === 'error');
  return [
    `env-drifter: invalid environment (${plural(errors.length, 'problem')})`,
    '',
    ...issueRows(errors).map((row) => `  ${row}`),
    '',
    `Schema: ${exampleFile}. Run "${RUN} check" for copy-pasteable fixes.`,
  ].join('\n');
}
