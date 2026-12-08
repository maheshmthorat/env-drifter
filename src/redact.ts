/** Substrings that mark a key as holding a secret. */
const SECRET_WORDS = ['SECRET', 'TOKEN', 'PASSWORD', 'PASSWD', 'PASSPHRASE', 'PRIVATE', 'CREDENTIAL', 'APIKEY', 'SIGNATURE'];

/** Whole `_`-separated segments that mark a key as holding a secret (`API_KEY`, `DB_PASS`). */
const SECRET_SEGMENTS = new Set([
  'KEY', 'KEYS', 'PASS', 'PWD', 'AUTH', 'DSN', 'SALT', 'PEPPER', 'CERT', 'JWT', 'OTP', 'PIN', 'HMAC', 'CREDS',
]);

/** True when the key name suggests its value is a secret. */
export function isSecretKey(key: string): boolean {
  const upper = key.toUpperCase();
  if (SECRET_WORDS.some((word) => upper.includes(word))) return true;
  return upper.split(/[^A-Z0-9]+/).some((segment) => SECRET_SEGMENTS.has(segment));
}

/** Replace the password (or bare user token) in `scheme://user:pass@host` with `****`. */
export function maskUrlCredentials(value: string): string {
  return value.replace(/^([a-z][a-z0-9+.-]*:\/\/)([^/?#\s]*)@/i, (_match, scheme: string, userinfo: string) => {
    const colon = userinfo.indexOf(':');
    return colon === -1 ? `${scheme}****@` : `${scheme}${userinfo.slice(0, colon)}:****@`;
  });
}

/**
 * A safe, quoted preview of a value for messages and logs: secret-looking keys
 * are redacted entirely, URL credentials are masked, long values are cut.
 */
export function preview(key: string, value: string): string {
  if (isSecretKey(key)) return '[redacted]';
  const masked = maskUrlCredentials(value);
  return JSON.stringify(masked.length > 60 ? `${masked.slice(0, 57)}…` : masked);
}
