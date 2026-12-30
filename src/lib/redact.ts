/**
 * Secrets never become UI content. Any value whose key names a password, secret, token
 * or private key is replaced before it is rendered, listed, copied or exported. The rule
 * is applied at the render boundary (JsonViewer, KeyValueList, CSV export), so a screen
 * cannot forget it, and it is keyed on the property name because the SysAdmin API
 * returns secrets under a small, predictable vocabulary (`Password`, `ClientSecret`,
 * `PrivateKeyPassword`, `InitialAccessToken`, `KeyValueSecret`, …). The settings of a
 * production's hosts have whatever name their developer chose, so the words usual there
 * count too (`AuthToken`, `AccessKey`, `Pwd`), as the last one of a name or before `Value`:
 * `AccessKeyId` says which key it is.
 *
 * Strings are hidden, and numbers where the name ends in the secret word (a numeric `Password`) or inside a
 * secret object (a PIN): `secrets` and `client_secret_expires_at` count and date something. Booleans such as
 * `ChangePassword`, and what `NOT_SECRET` names, such as `AccessTokenInterval` and `PrivateKeyFile`, carry no
 * secret material.
 */
export const REDACTED = '••••••••';

const SECRET_KEY =
  /(password|passwd|passphrase|secret|accesstoken|refreshtoken|idtoken|logintoken|csrftoken|authorizationkey|apikey|hotpkey)|(token|pwd|authorization|(private|access|account|shared|signing|encryption|auth|subscription)key)(value)?$/i;

/** Keys that contain a secret word but describe configuration, not a value to protect. */
const NOT_SECRET =
  /(interval|timeout|page|class|file|type|neverexpires|isjwt|expires|length|len|enabled|allowed|required|policy|method|url|endpoint|display|alg|enc|supported|credentials|logging|placement|prompt)$/i;

/**
 * Whole keys that end in a secret word and are still settings: the OAuth 2.0 authorization
 * server's `ReturnRefreshToken` is a policy letter ("a" for always), not a token, and the others
 * are switches, and the name of a user, of the hosts and adapters IRIS comes with.
 */
const SETTING_KEYS = /^(returnrefreshtoken|requirevalidsamltoken|usernametoken|usepassphrase)$/i;

/** A whole key that names no secret and holds one: who has a presigned URL needs no sign-in. */
const ALWAYS_SECRET = /^presignedurl$/i;

export function isSecretKey(key: string): boolean {
  // OAuth and JWT payloads spell the same words in snake_case (`access_token`, `refresh_token`).
  const k = key.replace(/[_-]/g, '');
  return ALWAYS_SECRET.test(k) || (SECRET_KEY.test(k) && !NOT_SECRET.test(k) && !SETTING_KEYS.test(k));
}

/** The text of an IRIS license key file, which the license operations carry as `Key`. */
const LICENSE_TEXT = /\bAuthorizationKey=/i;

/** The end of a name whose number is the secret itself: `secrets` counts them, `client_secret_expires_at` is a date. */
const SECRET_NUMBER = /(password|passwd|passphrase|secret|token|pwd|authorization|key)(value)?$/i;

/** Whether a string or a number under this key is hidden. */
function isSecretUnder(key: string, value: string | number): boolean {
  return value !== '' && isSecretKey(key) && (typeof value === 'string' || SECRET_NUMBER.test(key));
}

/** Redact one field: strings and numbers under a secret key become the placeholder; everything else passes. */
export function redactField(key: string, value: unknown): unknown {
  return (typeof value === 'string' || typeof value === 'number') && isSecretUnder(key, value)
    ? REDACTED
    : value;
}

/** The name a name/value row carries. */
export function rowName(row: unknown): string | undefined {
  const o = (row ?? {}) as Record<string, unknown>;
  return typeof o.Name === 'string' ? o.Name : typeof o.name === 'string' ? o.name : undefined;
}

/**
 * Deep copy of `value` with every secret string replaced. Returns the number of values
 * hidden so the UI can say that something was withheld rather than silently omit it.
 * `key` names the property `value` was read from, when the caller took it out of an object.
 *
 * Inside an object or array held under a secret key (`Secret`, `WalletSecretConfig`) every
 * string and number is secret material, whatever its own key; and in a name/value list (process
 * variables, a production host's settings) the secret word is in the sibling `Name`, so
 * `Value` and `DefaultValue` are hidden by it.
 */
export function redactDeep<T>(value: T, key?: string): { value: T; count: number } {
  let count = 0;
  const walk = (v: unknown, k: string | undefined, underSecret: boolean): unknown => {
    if (typeof v === 'string' || typeof v === 'number') {
      const secret = (underSecret && v !== '') || (k !== undefined && isSecretUnder(k, v));
      if (secret || LICENSE_TEXT.test(String(v))) {
        count += 1;
        return REDACTED;
      }
      return v;
    }
    if (Array.isArray(v)) return v.map((x) => walk(x, k, underSecret));
    if (v && typeof v === 'object' && !(v instanceof Date)) {
      const o = v as Record<string, unknown>;
      const name = rowName(o);
      const secret = underSecret || (k !== undefined && isSecretKey(k));
      const out: Record<string, unknown> = {};
      for (const [ck, x] of Object.entries(o))
        out[ck] = walk(x, name !== undefined && /^(default)?value$/i.test(ck) ? name : ck, secret);
      return out;
    }
    return v;
  };
  return { value: walk(value, key, false) as T, count };
}

/**
 * One cell of a table: `value`, read from `row` under `key`, hidden by its key or by the row's name. A number
 * stays as the page shows it: a column's name is anybody's (`AccountKey`, `SecretCount` in an SQL answer), and
 * most numbers under one count, date or identify something.
 */
export function redactCell(row: unknown, key: string, value: unknown): unknown {
  if (typeof value === 'number') return value;
  return redactDeep<Record<string, unknown>>({ Name: rowName(row), [key]: value }).value[key];
}
