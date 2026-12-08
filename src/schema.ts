import { fileIssues, parseDotenv, type DotenvEntry } from './parse.js';
import { ANNOTATION_TYPES, inferType, validateValue } from './rules.js';
import { closest } from './text.js';
import type { EnvType, Issue, Schema, VarRule } from './types.js';

const KNOWN_ANNOTATIONS = ['type', 'optional', 'required', 'regex'] as const;
const COMMENTED_ASSIGNMENT = /^(?:export\s+)?[A-Za-z_][A-Za-z0-9_.-]*\s*=/;

export interface ParseSchemaOptions {
  /** Name used in issue locations. Default `.env.example`. */
  file?: string;
}

/**
 * Read .env.example into a schema. A variable's rule comes from annotations
 * in its inline comment or in the comment lines directly above it
 * (`@type=…`, `@optional`, `@required`, `@regex=…`); the inline comment wins.
 * Without `@type`, the type is inferred from the key and the example value.
 */
export function parseSchema(source: string, options: ParseSchemaOptions = {}): Schema {
  const file = options.file ?? '.env.example';
  const parsed = parseDotenv(source);
  const issues = fileIssues(parsed, file);
  const vars = new Map<string, VarRule>();
  for (const entry of parsed.entries) vars.set(entry.key, buildRule(entry, file, issues));
  return { vars, issues, endsWithNewline: parsed.endsWithNewline };
}

interface Annotation {
  name: string;
  value: string | undefined;
  /** Free text that followed the annotation. */
  trailing: string;
}

function buildRule(entry: DotenvEntry, file: string, issues: Issue[]): VarRule {
  const warn = (message: string): void => {
    issues.push({ kind: 'schema', severity: 'warning', key: entry.key, message, file, line: entry.line });
  };
  const notes: string[] = [];
  let type: EnvType | undefined;
  let values: string[] | undefined;
  let optional = false;
  let pattern: RegExp | undefined;

  const comments = entry.leadingComments.filter((comment) => !COMMENTED_ASSIGNMENT.test(comment));
  if (entry.comment) comments.push(entry.comment);

  for (const comment of comments) {
    const { description, annotations } = splitComment(comment);
    if (description) notes.push(description);
    for (const annotation of annotations) {
      switch (annotation.name) {
        case 'type': {
          if (!annotation.value) {
            warn('@type needs a value, e.g. @type=url');
            break;
          }
          const parsed = parseTypeAnnotation(annotation.value);
          if ('error' in parsed) warn(`${parsed.error}; using the inferred type instead`);
          else ({ type, values } = parsed);
          break;
        }
        case 'optional':
          optional = true;
          break;
        case 'required':
          optional = false;
          break;
        case 'regex': {
          if (!annotation.value) {
            warn('@regex needs a pattern, e.g. @regex=^[a-z0-9_]+$');
            break;
          }
          const compiled = compilePattern(annotation.value);
          if (compiled instanceof RegExp) pattern = compiled;
          else warn(compiled.error);
          break;
        }
        default: {
          const hint = closest(annotation.name, KNOWN_ANNOTATIONS);
          warn(`unknown annotation @${annotation.name}${hint ? ` (did you mean @${hint}?)` : ''}; ignored`);
        }
      }
      if (annotation.trailing) notes.push(annotation.trailing);
    }
  }

  const rule: VarRule = {
    key: entry.key,
    type: type ?? inferType(entry.key, entry.value),
    values,
    optional,
    pattern,
    inferred: type === undefined,
    example: entry.value,
    description: notes.map(tidy).filter(Boolean).join('; ') || undefined,
    line: entry.line,
  };

  if (entry.value.trim() !== '') {
    const check = validateValue(rule, entry.value);
    if (!check.ok) warn(`the example value does not pass its own rule: ${check.reason}`);
  }
  return rule;
}

/** Split `Description @type=url @optional` into text and annotations. */
function splitComment(text: string): { description: string; annotations: Annotation[] } {
  const start = text.search(/(?:^|\s)@[A-Za-z]/);
  if (start === -1) return { description: text.trim(), annotations: [] };
  const tokens = text.slice(start).trim().split(/\s+(?=@[A-Za-z])/);
  return { description: text.slice(0, start).trim(), annotations: tokens.map(parseAnnotation) };
}

function parseAnnotation(token: string): Annotation {
  const head = /^@([A-Za-z][\w-]*)/.exec(token);
  const name = (head?.[1] ?? '').toLowerCase();
  let rest = token.slice(head?.[0].length ?? 0);
  if (!rest.startsWith('=')) return { name, value: undefined, trailing: rest.trim() };
  rest = rest.slice(1);
  if (name === 'type') {
    // `enum(a, b, c)` may contain spaces; any other type is one word.
    const word = /^\s*enum\s*\([^)]*\)|^\S*/i.exec(rest)?.[0] ?? '';
    return { name, value: word.trim(), trailing: rest.slice(word.length).trim() };
  }
  // Other values (regexes) run to the next ` @annotation` or the end of the comment.
  return { name, value: rest.trim(), trailing: '' };
}

function parseTypeAnnotation(value: string): { type: EnvType; values: string[] | undefined } | { error: string } {
  const v = value.trim();
  const enumMatch = /^enum\s*\(([^)]*)\)$/i.exec(v);
  if (enumMatch) {
    const options = [...new Set((enumMatch[1] ?? '').split(',').map((s) => s.trim()).filter(Boolean))];
    return options.length > 0
      ? { type: 'enum', values: options }
      : { error: '@type=enum() needs at least one value, e.g. enum(a,b,c)' };
  }
  if (/^enum\b/i.test(v)) return { error: '@type=enum needs its values in parentheses, e.g. @type=enum(a,b,c)' };
  const lower = v.toLowerCase();
  if ((ANNOTATION_TYPES as readonly string[]).includes(lower)) return { type: lower as EnvType, values: undefined };
  const hint = closest(lower, [...ANNOTATION_TYPES, 'enum']);
  return { error: `unknown type "${v}"${hint ? ` (did you mean ${hint}?)` : ''}` };
}

/** Accepts `^[a-z]+$` or the literal form `/^[a-z]+$/i`. Global and sticky flags are dropped. */
function compilePattern(source: string): RegExp | { error: string } {
  const literal = /^\/(.+)\/([a-z]*)$/s.exec(source);
  const body = literal ? literal[1]! : source;
  const flags = literal ? literal[2]!.replace(/[gy]/g, '') : '';
  try {
    return new RegExp(body, flags);
  } catch (error) {
    return { error: `invalid @regex: ${(error as Error).message}` };
  }
}

/** Trim decoration such as `--- Database ---` from comment text. */
function tidy(text: string): string | undefined {
  const cleaned = text.replace(/^[\s\-=*#]+|[\s\-=*#]+$/g, '').replace(/\s+/g, ' ');
  return cleaned === '' ? undefined : cleaned;
}
