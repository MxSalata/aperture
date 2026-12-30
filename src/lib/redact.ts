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
 * Only string values are hidden: booleans such as `ChangePassword`, numbers such as
 * `AccessTokenInterval` and paths such as `PrivateKeyFile` carry no secret material.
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

/** Redact one field: strings under a secret key become the placeholder; everything else passes. */
export function redactField(key: string, value: unknown): unknown {
  return typeof value === 'string' && value !== '' && isSecretKey(key) ? REDACTED : value;
}

/** The name a name/value row carries. */
function rowName(row: unknown): string | undefined {
  const o = (row ?? {}) as Record<string, unknown>;
  return typeof o.Name === 'string' ? o.Name : typeof o.name === 'string' ? o.name : undefined;
}

/**
 * Deep copy of `value` with every secret string replaced. Returns the number of values
 * hidden so the UI can say that something was withheld rather than silently omit it.
 * `key` names the property `value` was read from, when the caller took it out of an object.
 *
 * Inside an object or array held under a secret key (`Secret`, `WalletSecretConfig`) every
 * string is secret material, whatever its own key; and in a name/value list (process
 * variables, a production host's settings) the secret word is in the sibling `Name`, so
 * `Value` and `DefaultValue` are hidden by it.
 */
export function redactDeep<T>(value: T, key?: string): { value: T; count: number } {
  let count = 0;
  const walk = (v: unknown, k: string | undefined, underSecret: boolean): unknown => {
    const secret = underSecret || (k !== undefined && isSecretKey(k));
    if (typeof v === 'string') {
      if (secret && v !== '') {
        count += 1;
        return REDACTED;
      }
      return v;
    }
    if (Array.isArray(v)) return v.map((x) => walk(x, k, underSecret));
    if (v && typeof v === 'object' && !(v instanceof Date)) {
      const o = v as Record<string, unknown>;
      const name = rowName(o);
      const secretValue = name !== undefined && isSecretKey(name);
      const out: Record<string, unknown> = {};
      for (const [ck, x] of Object.entries(o))
        out[ck] = walk(x, ck, secret || (secretValue && /^(default)?value$/i.test(ck)));
      return out;
    }
    return v;
  };
  return { value: walk(value, key, false) as T, count };
}

/** One cell of a table: `value`, read from `row` under `key`, hidden by its key or by the row's name. */
export function redactCell(row: unknown, key: string, value: unknown): unknown {
  return redactDeep<Record<string, unknown>>({ Name: rowName(row), [key]: value }).value[key];
}

/**
 * Names that hold a secret inside a longer text and say nothing about a property of their own: a
 * request's cookies, the keys of Azure (`sig`, `x-functions-key`), Kafka's `ssl.keystore.key` (the
 * private key itself) and JNDI's `java.naming.security.credentials` (the password).
 */
const SECRET_IN_TEXT = /^((set)?cookie|sig|xfunctionskey|sslkeystorekey|javanamingsecuritycredentials)$/i;

function isSecretInText(name: string): boolean {
  const k = name.replace(/[._-]/g, '');
  return SECRET_IN_TEXT.test(k) || isSecretKey(k);
}

/** The length of the value at the start of `rest`, up to where the next pair of the same kind begins. */
function valueLength(rest: string, separator: string): number {
  const quoted = /^"(?:[^"\\]|\\.)*"|^'(?:[^'\\]|\\.)*'/.exec(rest);
  if (quoted) return quoted[0].length;
  // IRIS reads ExtraHeaders the same way: a piece after a comma without a colon belongs to the value before it.
  const next = separator === ':' ? /[,;\r\n]\s*[A-Za-z][\w.-]*\s*:/ : /[,;&\s]\s*[A-Za-z][\w.-]*\s*=/;
  const end = rest.search(next);
  return (end < 0 ? rest.replace(/[;\s]+$/, '') : rest.slice(0, end)).length;
}

/**
 * A text that is a list of settings of its own, with only its secrets hidden: a production host's
 * `ExtraHeaders` (`Accept:text/plain,Authorization:Basic ...`), `ProducerConfig` (JSON, with Java's
 * `password="..."` inside a string of it), `ConnectionAttributes` (`user=x;password=y`), or an address with
 * `user:password@` or `?api_key=` in it. JSON in which something is hidden comes back in one line.
 */
export function redactText(text: string): { text: string; count: number } {
  let count = 0;
  const hide = () => {
    count += 1;
    return REDACTED;
  };
  if (/^\s*[{[]/.test(text)) {
    const walk = (v: unknown, secret: boolean): unknown => {
      if (typeof v === 'string' && !secret) {
        const inner = redactText(v);
        count += inner.count;
        return inner.text;
      }
      if ((typeof v === 'string' && v !== '') || typeof v === 'number') return secret ? hide() : v;
      if (Array.isArray(v)) return v.map((x) => walk(x, secret));
      if (v && typeof v === 'object')
        return Object.fromEntries(
          Object.entries(v).map(([k, x]) => [k, walk(x, secret || isSecretInText(k))]),
        );
      return v;
    };
    try {
      const hidden = JSON.stringify(walk(JSON.parse(text), false));
      return { text: count ? hidden : text, count };
    } catch {
      count = 0; // not JSON after all: read as pairs below
    }
  }
  const source = text.replace(/(:\/\/[^\s/:@]*:)[^\s/]+(?=@)/g, (_, before: string) => before + hide());
  const pair = /(^|[^\w.-])([A-Za-z][\w.-]*)["']?\s*([:=])\s*/g;
  let out = '';
  let done = 0;
  for (let m = pair.exec(source); m; m = pair.exec(source)) {
    const start = pair.lastIndex;
    const length = isSecretInText(m[2]) ? valueLength(source.slice(start), m[3]) : 0;
    if (length) {
      out += source.slice(done, start) + hide();
      done = start + length;
    }
    // Without a secret, on from the separator: the value may be a pair itself (`config=password=x`).
    pair.lastIndex = length ? done : m.index + m[1].length + m[2].length;
  }
  return { text: out + source.slice(done), count };
}

/** A production host's settings without their secrets: by the setting's name, and inside a longer text. */
export function redactSettings<T extends { Name: string }>(settings: T[]): { settings: T[]; count: number } {
  const byName = redactDeep(settings);
  let count = byName.count;
  const inText = (v: unknown) => {
    if (typeof v !== 'string') return v;
    const { text, count: n } = redactText(v);
    count += n;
    return text;
  };
  const rows = byName.value.map((s) => {
    const row: Record<string, unknown> = { ...s };
    for (const k of ['Value', 'DefaultValue']) if (k in row) row[k] = inText(row[k]);
    return row as unknown as T;
  });
  return { settings: rows, count };
}
