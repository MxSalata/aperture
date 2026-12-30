import { NotSentError } from './errors';

/**
 * Whether a segment is "." or "..", or has one beside a slash or a backslash, in any encoding: a client
 * takes the segment before it away with it, and so does a proxy that decodes a path before it looks where
 * that leads (nginx does: "..%2Firis-a"). Some servers leave out what follows a semicolon first, and the
 * path ends at a "?" or a "#".
 */
export function leadsOut(segment: string): boolean {
  let text = segment;
  for (let before = ''; text !== before;) {
    before = text;
    text = text.replace(/%(25|2e|2f|3b|5c)/gi, (code) => decodeURIComponent(code));
  }
  return text.split(/[/\\]/).some((part) => /^\.{1,2}([;?#]|$)/.test(part));
}

export const LEADS_OUT =
  'Nothing was sent: a name in this address has "." or ".." beside a slash, which could take your sign-in to another server. Check the link that brought you here.';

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
