import type { EnvType, VarRule } from './types.js';

/** Types accepted by `@type=` (plus `enum(a,b,c)`). */
export const ANNOTATION_TYPES = ['string', 'number', 'port', 'boolean', 'url', 'email', 'json'] as const;

const URL_PATTERN = /^[a-z][a-z0-9+.-]*:\/\/\S+$/i;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NUMBER_PATTERN = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
const TRUE_WORDS = new Set(['true', '1', 'yes', 'on']);
const FALSE_WORDS = new Set(['false', '0', 'no', 'off']);

/** `PORT`, `DB_PORT`, `PORT_HTTP` — but not `REPORT_DIR` or `SUPPORT_EMAIL`. */
export function isPortKey(key: string): boolean {
  return key.toUpperCase().split(/[^A-Z0-9]+/).includes('PORT');
}

export function isPort(value: string): boolean {
  return /^[1-9]\d{0,4}$/.test(value) && Number(value) <= 65535;
}

/** An absolute URL with an explicit `scheme://`, parseable by WHATWG URL. */
export function isUrl(value: string): boolean {
  if (!URL_PATTERN.test(value)) return false;
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

function parseJson(value: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(value) as unknown };
  } catch {
    return { ok: false };
  }
}

/**
 * A number worth inferring as `number`: not `00123` (IDs, ZIP codes) and not
 * an integer too large to survive conversion (snowflake IDs, card numbers).
 */
function isPlainNumber(value: string): boolean {
  if (!NUMBER_PATTERN.test(value) || /^[+-]?0\d/.test(value)) return false;
  const number = Number(value);
  if (!Number.isFinite(number)) return false;
  return /^[+-]?\d+$/.test(value) ? Number.isSafeInteger(number) : true;
}

/** Infer a variable's type from its name and its value in .env.example. */
export function inferType(key: string, value: string): EnvType {
  const v = value.trim();
  if (isPortKey(key) && (v === '' || isPort(v))) return 'port';
  if (v === '') return 'string';
  if (/^(true|false)$/i.test(v)) return 'boolean';
  if (isUrl(v)) return 'url';
  if (EMAIL_PATTERN.test(v)) return 'email';
  if (/^(\{[\s\S]*\}|\[[\s\S]*\])$/.test(v) && parseJson(v).ok) return 'json';
  if (isPlainNumber(v)) return 'number';
  return 'string';
}

export type RuleLike = Pick<VarRule, 'type'> & {
  values?: readonly string[] | undefined;
  pattern?: RegExp | undefined;
};

export type ValueCheck = { ok: true; value: unknown } | { ok: false; reason: string };

const fail = (reason: string): ValueCheck => ({ ok: false, reason });

/**
 * Validate a raw string against a rule and return the coerced value:
 * numbers and ports become numbers, booleans become booleans, JSON is parsed,
 * everything else stays a string. Typed values are trimmed first.
 */
export function validateValue(rule: RuleLike, raw: string): ValueCheck {
  const v = rule.type === 'string' ? raw : raw.trim();
  let value: unknown;

  switch (rule.type) {
    case 'string':
      value = raw;
      break;
    case 'number':
      if (!NUMBER_PATTERN.test(v) || !Number.isFinite(Number(v))) return fail('expected a number');
      value = Number(v);
      break;
    case 'port':
      if (!isPort(v)) return fail('expected a port (integer 1–65535)');
      value = Number(v);
      break;
    case 'boolean': {
      const word = v.toLowerCase();
      if (TRUE_WORDS.has(word)) value = true;
      else if (FALSE_WORDS.has(word)) value = false;
      else return fail('expected a boolean (true/false, 1/0, yes/no, on/off)');
      break;
    }
    case 'url':
      if (!isUrl(v)) {
        return fail(v.includes('://') ? 'expected a valid URL' : 'expected a URL with a scheme, like https://');
      }
      value = v;
      break;
    case 'email':
      if (!EMAIL_PATTERN.test(v)) return fail('expected an email address');
      value = v;
      break;
    case 'json': {
      const parsed = parseJson(v);
      if (!parsed.ok) return fail('expected valid JSON');
      value = parsed.value;
      break;
    }
    case 'enum': {
      const allowed = rule.values ?? [];
      if (!allowed.includes(v)) return fail(`expected one of ${allowed.join(', ')}`);
      value = v;
      break;
    }
  }

  if (rule.pattern) {
    rule.pattern.lastIndex = 0;
    if (!rule.pattern.test(v)) return fail(`expected to match ${String(rule.pattern)}`);
  }
  return { ok: true, value };
}

/** Short name for a rule's type: `port`, `url`, `enum(dev|prod)`. */
export function describeType(rule: RuleLike): string {
  return rule.type === 'enum' ? `enum(${(rule.values ?? []).join('|')})` : rule.type;
}
