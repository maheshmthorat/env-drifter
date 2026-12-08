/** Value types env-drifter can infer or be told about with `@type=`. */
export type EnvType = 'string' | 'number' | 'port' | 'boolean' | 'url' | 'email' | 'json' | 'enum';

export type IssueKind =
  /** A required variable is absent. */
  | 'missing'
  /** A required variable is present but empty. */
  | 'empty'
  /** A value fails its type, enum or regex rule. */
  | 'invalid'
  /** A variable is set in .env but not documented in .env.example. */
  | 'undocumented'
  /** A variable is defined more than once in the same file. */
  | 'duplicate'
  /** A line is not `KEY=value`. */
  | 'syntax'
  /** An annotation in .env.example is malformed or unknown. */
  | 'schema';

export type Severity = 'error' | 'warning';

/** One problem found while checking. Messages never contain secret values. */
export interface Issue {
  kind: IssueKind;
  severity: Severity;
  key?: string | undefined;
  /** Human-readable description, without the key. */
  message: string;
  /** File the problem points at, as given (e.g. `.env`), or `process.env`. */
  file?: string | undefined;
  line?: number | undefined;
  /** The rule the value had to satisfy, e.g. `port` or `enum(dev|prod)`. */
  expected?: string | undefined;
}

/** The validation rule for one variable, read from .env.example. */
export interface VarRule {
  key: string;
  type: EnvType;
  /** Allowed values when `type` is `enum`. */
  values?: readonly string[] | undefined;
  /** `@optional`: may be missing or empty. */
  optional: boolean;
  /** `@regex=`: the raw value must match. */
  pattern?: RegExp | undefined;
  /** True when the type came from the example value, false when from `@type=`. */
  inferred: boolean;
  /** The value written in .env.example. */
  example: string;
  /** Free text from the variable's comments. */
  description?: string | undefined;
  /** Line in .env.example. */
  line: number;
}

export interface Schema {
  vars: Map<string, VarRule>;
  /** Problems in the example file itself (bad annotations, duplicates, syntax). */
  issues: Issue[];
  endsWithNewline: boolean;
}
