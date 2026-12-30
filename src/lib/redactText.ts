import { isSecretKey, REDACTED, rowName } from './redact';

/**
 * Secrets inside longer texts, by the vocabulary of `redact.ts`. A module of its own, since only the screens of
 * productions need it: `redact.ts` is in the chunk that every visitor loads first.
 */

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
 * before it. In every other case the rest of the text is taken for the secret, also once `budget`, the
 * characters that may be read in search of closing quotes and braces, is used up: a text with thousands of open
 * braces would be read to its end for each.
 */
function valueEnd(text: string, pair: Pair, later: Map<string, Pair>, budget: { left: number }) {
  const { start, sep, kind } = pair;
  const rest = { end: text.length, certain: false, closed: false };
  const wrapped = text.startsWith('-----BEGIN', start)
    ? PEM
    : /["'{[]/.test(text[start] ?? '')
      ? QUOTED
      : null;
  if (wrapped && !(sep === '=' && text[start] === '[')) {
    if ((sep === ':' && /[{[]/.test(text[start])) || budget.left < 0) return rest;
    wrapped.lastIndex = start;
    const end = wrapped.test(text) ? wrapped.lastIndex : 0;
    budget.left -= (end || text.length) - start;
    return end && /^[,;&\s)\]}]?$/.test(text[end] ?? '') ? { end, certain: true, closed: true } : rest;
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
  if (nearest) return { end: nearest.from, certain: true, closed: false };
  const value = text.slice(start).replace(/^(Basic|Bearer|Digest|Negotiate)\s+/i, '');
  return { ...rest, certain: !later.size && !/[,;&\s]/.test(value) };
}

/** A word of a command line, with quotes around it or around a part of it. */
const WORD = /(?:"(?:[^"\\]|\\.)*"|'[^']*'|[^\s"'])+(?=\s|$)/y;

/** `--password x`: the word after a name that holds a secret, unless that is the next name. */
function redactFlags(text: string): string {
  const flag = /(?:^|\s)--?([A-Za-z][\w.-]*)[^\S\r\n]+(?![=:]|--?[A-Za-z])/g;
  let out = '';
  let done = 0;
  for (let m = flag.exec(text); m; m = flag.exec(text)) {
    const start = flag.lastIndex;
    if (start >= text.length || !isSecretInText(m[1])) continue;
    WORD.lastIndex = start;
    const whole = WORD.test(text);
    out += text.slice(done, start) + (whole ? REDACTED : REDACTED_REST);
    done = whole ? WORD.lastIndex : text.length;
    flag.lastIndex = done;
  }
  return out + text.slice(done);
}

/** A stretch of a text that is hidden. Closed: a value in quotes, behind which nothing of it can follow. */
interface Secret {
  start: number;
  end: number;
  certain: boolean;
  closed: boolean;
}

/** The secrets of a list that stand behind a name, from left to right. */
function namedSecrets(list: string): Secret[] {
  const later = new Map<string, Pair>();
  const budget = { left: 1_000_000 };
  const secrets: Secret[] = [];
  for (const p of readPairs(list).reverse()) {
    if (isSecretInText(p.name)) {
      const { end, certain, closed } = valueEnd(list, p, later, budget);
      const empty = end <= p.start || (end === p.start + 2 && /^(""|''|\{\})/.test(list.slice(p.start, end)));
      if (!empty) secrets.push({ start: p.start, end, certain, closed });
    }
    if (p.real) later.set(p.sep + p.kind, p);
  }
  return secrets.reverse();
}

/**
 * The password of https://user:password@host, and of Oracle's thin driver: user/password@host. The user may be an
 * email address. Digits that a slash, "?", "#" or ";" follows may be a port, and are left to `redactDoubtful`.
 */
const ADDRESS =
  /(:\/\/[^\s/:]*:(?!\d+(?:[/?#;\s]|$))|:oracle:\w+:[^\s/:@][^\s/:]*\/)(?:[^\s/]{1,4000}(?=@)|\S{1,4000}(?=@))/gi;

/**
 * The passwords of the addresses in a text. One is read up to the last "@", which may stand inside a named secret
 * behind the address ("...@host?password=a@b"): then that secret goes too, since its name goes.
 */
function redactAddresses(text: string): string {
  let named: Secret[] | undefined;
  let out = '';
  let done = 0;
  for (const m of text.matchAll(ADDRESS)) {
    const at = m.index + m[0].length;
    if (at <= done) continue;
    named ??= namedSecrets(text);
    const cut = named.find((s) => s.start <= at && at < s.end);
    // One that begins inside the secret before it has its place there already.
    if (m.index >= done)
      out += text.slice(done, m.index) + m[1] + (cut && !cut.certain ? REDACTED_REST : REDACTED);
    done = cut ? cut.end : at;
  }
  return out + text.slice(done);
}

/**
 * What may be a part of an address's password, once every other secret is hidden, and with it its "@": digits like a
 * port with an "@" later in the address ("https://me:2024/x@host", or a port and a path), and what stands between
 * the "@" behind a password and one more before the query ("https://me:a@b/c@host").
 */
const DOUBTFUL =
  /(:\/\/[^\s/:]*:|:oracle:\w+:[^\s/:@][^\s/:]*\/)(?:\d+[/?#;](?:\S{0,4000}[^\s•])?(?=@)|•+@[^\s?#;,]{0,4000}[^\s?#;,•](?=@))/gi;

/** The secrets of a text that is one list, one command line, one address, or prose around one of these. */
function redactList(text: string): string {
  const source = redactFlags(redactAddresses(text));
  // What ends the text after its last value is no part of a secret.
  let last = source.length;
  while (last && /[;\s]/.test(source[last - 1])) last -= 1;
  const list = source.slice(0, last);
  let out = '';
  let shown: Secret = { start: 0, end: 0, certain: true, closed: true };
  for (const h of namedSecrets(list)) {
    if (h.start >= shown.end) {
      out += list.slice(shown.end, h.start) + (h.certain ? REDACTED : REDACTED_REST);
      shown = h;
    } else if (!shown.closed && h.end > shown.end) {
      // Read as a part of the secret before it, and as one that goes on after that: the longer reading holds.
      if (shown.certain && !h.certain) out += REDACTED_REST.slice(REDACTED.length);
      shown = h;
    }
  }
  return (out + source.slice(shown.end)).replace(DOUBTFUL, (_, before: string) => before + REDACTED);
}

/**
 * Why an SQL host cannot connect, as `EnsLib.SQL.Common` says it: `ODBC Connect failed for '<DSN>' / '<credentials>'
 * with error <reason>`, or `Exception occured while making ODBC connection '<DSN>' / '<credentials>' : <reason>`. A
 * DSN that is the name of a connection has its address behind it: `'<name>' (<address>) / '<credentials>'`.
 */
const NOT_CONNECTED = /Connect failed for '|Exception occured while making \w* ?connection '/;
const REASON = /[')] \/ '[^']*'(?: with error | : )/g;

/**
 * The secrets of a text that is no JSON, or a string inside one. In the two sentences above the address is a text
 * of its own, so the reason behind it stays. It ends at the last place that looks like its end, since a password
 * may hold such a place itself; and only where no secret stands before the sentence, which could else be part of it.
 */
function redactPairs(text: string): string {
  const from = NOT_CONNECTED.exec(text)?.index;
  if (from === undefined) return redactList(text);
  const end = [...text.slice(from).matchAll(REASON)].at(-1);
  const before = `${text.slice(0, from)}x`;
  if (!end || redactList(before) !== before) return redactList(text);
  const at = from + end.index;
  return redactList(text.slice(0, at)) + end[0] + redactList(text.slice(at + end[0].length));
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
