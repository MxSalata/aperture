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
 * request's cookies, the keys and signatures of Azure and AWS, `X-Auth`, Kafka's `ssl.keystore.key` (the
 * private key itself) and `basic.auth.user.info`, JNDI's `java.naming.security.credentials` (the password).
 */
const SECRET_IN_TEXT =
  /^((set)?cookie|sig|(xamz)?signature|xfunctionskey|xauth|(db|user)?pass|pw|passcode|sslkeystorekey|basicauthuserinfo|javanamingsecuritycredentials)$/i;

function isSecretInText(name: string): boolean {
  const k = name.replace(/[._\s-]/g, '');
  return SECRET_IN_TEXT.test(k) || isSecretKey(k);
}

/** Stands for a secret and for all that follows it, where nothing says for certain where the secret ends. */
const REDACTED_REST = `${REDACTED} (rest of the text hidden)`;

/** What the page says beside a text or a table in which something is hidden; undefined when nothing is. */
export function hiddenNote(shown: unknown): string | undefined {
  const text = JSON.stringify(shown) ?? '';
  const count = text.split(REDACTED).length - 1;
  if (!count) return undefined;
  const note = `${REDACTED} stands for a password, token or key that Aperture hides (${count} here), also inside a longer text.`;
  return text.includes(REDACTED_REST)
    ? `${note} Where it cannot tell where the secret ends, it hides the rest of the text too.`
    : note;
}

/** A name and its separator inside a text: `password=`, `"password":`, `--password=`, `Access Key: `. */
interface Pair {
  name: string;
  sep: string;
  /** Where its value begins. */
  start: number;
  /** Where the value before it ends: at the delimiter in front of this pair. */
  from: number;
  /** That delimiter: `,`, `;`, `&` (also for `?`), a line break, a blank, or '' when there is none. */
  kind: string;
  /** Not the padding at the end of a Base64 text, nor a name without a value. */
  real: boolean;
}

function readPairs(text: string): Pair[] {
  const pairs: Pair[] = [];
  const next =
    /(^|[^\w.-])(\\{0,4}["']?-*)((?:(?:access|account|api|encryption|private|secret|shared|signing) )?[A-Za-z][\w.-]*)\\{0,4}["']?(\s*)([:=])\s*/gi;
  for (let m = next.exec(text); m; m = next.exec(text)) {
    const start = next.lastIndex;
    const at = m.index + m[0].trimEnd().length - 1;
    // On from the separator: the value may be a pair itself (`config=password=x`).
    next.lastIndex = at;
    let from = m.index + m[1].length;
    let blanks = '';
    for (; from > 0 && /\s/.test(text[from - 1]); from -= 1) blanks += text[from - 1];
    const before = text[from - 1] ?? '';
    const listed = ',;&'.includes(before) ? before : '';
    const after = text[at + 1] ?? '';
    pairs.push({
      name: m[3],
      sep: m[5],
      start,
      from: listed ? from - 1 : from,
      kind:
        listed ||
        (before === '?' ? '&' : !blanks || /^[=:]?$/.test(before) ? '' : /[\r\n]/.test(blanks) ? '\n' : ' '),
      real: m[5] === ':' || (after !== '' && !/[=,;&\s]/.test(after)) || (m[4] !== '' && /\s/.test(after)),
    });
  }
  return pairs;
}

/** A value in quotes (the quote in it doubled or after a backslash) or, after `=`, in the braces of ODBC. */
const QUOTED = /"(?:[^"\\]|\\.|"")*"|'(?:[^'\\]|\\.|'')*'|\{(?:[^}]|\}\})*\}/sy;
const PEM = /-----BEGIN [\w ]+-----[^-]*-----END [\w ]+-----/y;

/**
 * Where the value of a secret pair ends. `later` holds the nearest pair to its right for each separator and
 * delimiter. Certain is a value in quotes that a delimiter follows, and else the next pair of the same list:
 * after the delimiter that stands in front of this pair, or the only one that the rest of the text has. IRIS
 * reads ExtraHeaders the same way: it splits at commas, and a piece without a colon belongs to the header
 * before it. In every other case the rest of the text is taken for the secret.
 */
function valueEnd(text: string, pair: Pair, later: Map<string, Pair>): { end: number; certain: boolean } {
  const { start, sep, kind } = pair;
  const rest = { end: text.length, certain: false };
  const wrapped = text.startsWith('-----BEGIN', start)
    ? PEM
    : /["'{[]/.test(text[start] ?? '')
      ? QUOTED
      : null;
  if (wrapped && !(sep === '=' && text[start] === '[')) {
    if (sep === ':' && /[{[]/.test(text[start])) return rest;
    wrapped.lastIndex = start;
    const end = wrapped.test(text) ? wrapped.lastIndex : 0;
    return end && /^[,;&\s)\]}]?$/.test(text[end] ?? '') ? { end, certain: true } : rest;
  }
  const kinds = [...later.keys()].filter((k) => k[0] === sep && k.length > 1).map((k) => k.slice(1));
  const own =
    kind === ' '
      ? sep === '='
        ? [' ', '\n']
        : []
      : kind
        ? [kind]
        : sep === '=' && kinds.length === 1
          ? kinds
          : [];
  // A header in front of which nothing stands, or only prose: IRIS splits at commas, HTTP at line breaks.
  if (sep === ':' && !own.length) own.push(...kinds.filter((k) => k === ',' || k === '\n'));
  const nearest = (sep === ':' && !kind.trim() && kind !== '\n' && own.length > 1 ? [] : own)
    .map((k) => later.get(sep + k))
    .filter((p) => p !== undefined)
    .sort((a, b) => a.from - b.from)[0];
  if (nearest) return { end: nearest.from, certain: true };
  const value = text.slice(start).replace(/^(Basic|Bearer|Digest|Negotiate)\s+/i, '');
  return { ...rest, certain: !later.size && !/[,;&\s]/.test(value) };
}

/** The secrets of a text that is no JSON, or a string inside one. */
function redactPairs(text: string): string {
  const source = text
    // https://user:password@host, and Oracle's thin driver: user/password@host. A port is no password.
    .replace(
      /(:\/\/[^\s/:@]*:(?!\d+(?:[/?#\s]|$))|:oracle:\w+:[^\s/:@]+\/)(?:[^\s/]{1,4000}(?=@)|\S{1,4000}(?=@))/gi,
      (_, before: string) => before + REDACTED,
    )
    // --password x
    .replace(
      /((?:^|\s)--?([A-Za-z][\w.-]*)[^\S\r\n]+)(?![=:]|--?[A-Za-z])(?:"(?:[^"\\]|\\.)*"|'[^']*'|[^\s"'])+/g,
      (all: string, before: string, name: string) => (isSecretInText(name) ? before + REDACTED : all),
    );
  // What ends the text after its last value is no part of a secret.
  let last = source.length;
  while (last && /[;\s]/.test(source[last - 1])) last -= 1;
  const list = source.slice(0, last);
  const pairs = readPairs(list);
  const later = new Map<string, Pair>();
  const hidden: { start: number; end: number; by: string }[] = [];
  for (const p of pairs.reverse()) {
    if (isSecretInText(p.name)) {
      const { end, certain } = valueEnd(list, p, later);
      const empty = end <= p.start || (end === p.start + 2 && /^(""|''|\{\})/.test(list.slice(p.start, end)));
      if (!empty) hidden.push({ start: p.start, end, by: certain ? REDACTED : REDACTED_REST });
    }
    if (p.real) later.set(p.sep + p.kind, p);
  }
  let out = '';
  let done = 0;
  for (const h of hidden.reverse()) {
    // Read as a part of another secret already; where the two readings differ, the longer one holds.
    if (h.start < done) done = /["'{]/.test(list[h.start]) ? done : Math.max(done, h.end);
    else {
      out += list.slice(done, h.start) + h.by;
      done = h.end;
    }
  }
  return out + source.slice(done);
}

/** A value of a JSON text, with its place in it. */
interface JsonNode {
  start: number;
  end: number;
  members?: [string, JsonNode][];
  items?: JsonNode[];
  /** A string's own text; undefined for every other value. */
  text?: string;
}

/** The places of the values in a text that JSON.parse has accepted, so that all but the secrets stays as it is. */
function readJson(json: string): JsonNode {
  const token = /\s*("(?:[^"\\]|\\.)*"|[{}[\],:]|[^\s{}[\],:"]+)/y;
  let at = 0;
  const take = () => {
    token.lastIndex = at;
    const raw = token.exec(json)![1];
    at = token.lastIndex;
    return raw;
  };
  const read = (raw: string): JsonNode => {
    const node: JsonNode = { start: at - raw.length, end: at };
    if (raw === '{') {
      node.members = [];
      for (let t = take(); t !== '}'; t = take())
        if (t !== ',') {
          take(); // the colon
          node.members.push([JSON.parse(t) as string, read(take())]);
        }
    } else if (raw === '[') {
      node.items = [];
      for (let t = take(); t !== ']'; t = take()) if (t !== ',') node.items.push(read(t));
    } else if (raw.startsWith('"')) node.text = JSON.parse(raw) as string;
    return node;
  };
  return read(take());
}

/** The members that name a row of a name/value list, and those that hold what it names. */
const ROW_NAME = /^(name|key|header|property|param|parameter|field|id)$/i;
const ROW_VALUE = /^(default|current|new|old)?_?(value|values|val|content|data|text|secret|default)$/i;

function redactJson(json: string): string {
  JSON.parse(json);
  let out = '';
  let done = 0;
  const put = (node: JsonNode, text: string) => {
    out += json.slice(done, node.start) + JSON.stringify(text);
    done = node.end;
  };
  const walk = (node: JsonNode, secret: boolean): void => {
    if (node.members) {
      const named = node.members.some(
        ([k, n]) => ROW_NAME.test(k) && n.text !== undefined && isSecretInText(n.text),
      );
      for (const [k, n] of node.members) walk(n, secret || isSecretInText(k) || (named && ROW_VALUE.test(k)));
    } else if (node.items) {
      node.items.forEach((n, i, all) => {
        // ["password", "x"], and the arguments of a command: ["--password", "x"].
        const name = i ? all[i - 1].text : undefined;
        const named = !!name && (all.length === 2 || name.startsWith('-')) && isSecretInText(name);
        walk(n, secret || named);
      });
    } else if (secret) {
      if (node.text !== '' && !/^(true|false|null)$/.test(json.slice(node.start, node.end)))
        put(node, REDACTED);
    } else if (node.text) {
      const inner = redactText(node.text);
      if (inner !== node.text) put(node, inner);
    }
  };
  walk(readJson(json), false);
  return out + json.slice(done);
}

/**
 * A text with only its secrets hidden: a production host's `ExtraHeaders` (`Accept:text/plain,Authorization:
 * Basic ...`), `ProducerConfig` (JSON, with Java's `password="..."` inside a string of it),
 * `ConnectionAttributes` (`user=x;password=y`), a command line, an address with `user:password@` or
 * `?api_key=` in it, or an error message that repeats one of these. A secret under a name that says nothing of
 * it, or under none, stays.
 */
export function redactText(text: string): string {
  if (/^\s*[{[]/.test(text)) {
    try {
      return redactJson(text);
    } catch {
      // not JSON after all: read as pairs
    }
  }
  return redactPairs(text);
}

/** What later requests, links and tables find a thing by. IRIS allows no `:`, `=` or `;` in these names. */
const IDENTITY = /^(id|name|qid|itemid|itemname|source|target|prodrunning|productions)$/i;

/**
 * An answer about productions without its secrets, whatever part of it a screen shows, exports or copies: the
 * value of a setting named after one, and what any other text holds of them. A host's settings are not the only
 * place: IRIS repeats an address in its event log and in its error messages, and people write into comments.
 */
export function redactAnswer<T>(answer: T): T {
  const walk = (v: unknown, key: string, secret: boolean): unknown => {
    if (typeof v === 'string')
      return v === '' || (!secret && IDENTITY.test(key)) ? v : secret ? REDACTED : redactText(v);
    if (typeof v === 'number') return secret ? REDACTED : v;
    if (Array.isArray(v)) return v.map((x) => walk(x, key, secret));
    if (!v || typeof v !== 'object') return v;
    const name = rowName(v);
    const named = name !== undefined && isSecretInText(name);
    return Object.fromEntries(
      Object.entries(v).map(([k, x]) => [
        k,
        walk(x, k, secret || isSecretKey(k) || (named && /^(default)?value$/i.test(k))),
      ]),
    );
  };
  return walk(answer, '', false) as T;
}
