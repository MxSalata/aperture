import { NotSentError } from './errors';

/**
 * How much is read before the answer is "in doubt": each round takes one layer of encoding off, and a name
 * of 200,000 characters that is encoded once per character would hold the tab for a quarter of a minute. An
 * address that a person or a program made has one layer, or two; and no server here takes a longer one
 * (nginx stops at 8 KB).
 */
const MAX_ROUNDS = 5;
const MAX_LENGTH = 8192;

/**
 * Whether a segment is "." or "..", or has one beside a slash or a backslash, in any encoding: a client
 * takes the segment before it away with it, and so does a proxy that decodes a path before it looks where
 * that leads (nginx does: "..%2Firis-a"). Some servers leave out what follows a semicolon first, and the
 * path ends at a "?" or a "#". A name too long, or encoded too many times, to be sure counts as one too.
 */
export function leadsOut(segment: string): boolean {
  if (segment.length > MAX_LENGTH) return true;
  let text = segment;
  for (let round = 0; ; round++) {
    const before = text;
    text = text.replace(/%(25|2e|2f|3b|5c)/gi, (code) => decodeURIComponent(code));
    if (text === before) break;
    if (round === MAX_ROUNDS) return true;
  }
  return text.split(/[/\\]/).some((part) => /^\.{1,2}([;?#]|$)/.test(part));
}

export const LEADS_OUT =
  'Nothing was sent: a name in this address has "." or ".." beside a slash, or is too long or encoded too often to tell, which could take your sign-in to another server. Check the link that brought you here.';

/**
 * Where `path` is on the instance. Names in it come from links and from what the instance answers, and
 * `encodeURIComponent` leaves their dots, so a path that leads out of its own API is refused here, before
 * anything adds the session's credentials: another instance may be behind the same proxy.
 */
export function instanceUrl(baseUrl: string, path: string): string {
  // A browser takes tabs and line breaks out of a URL before it reads it.
  const name = path.replace(/[\t\r\n]/g, '').split(/[?#]/)[0];
  if (leadsOut(name)) throw new NotSentError(LEADS_OUT, name);
  return `${baseUrl.replace(/\/+$/, '')}${path}`;
}
