import { tokenExpiresSoon, useSession } from '@/stores/session';
import type { SignIn } from '@/stores/signIn';

/**
 * What a request of `signIn` is sent with, for the SysAdmin client (`client.ts`) and for the other
 * applications that take the session's own credentials (`sessionFetch.ts`). A header read after a
 * wait is only ever that sign-in's own: once it is over, these throw instead of answering with the
 * next session's.
 */
export async function authorizationFor(signIn: SignIn): Promise<string | null> {
  const session = useSession.getState();
  // Refreshed shortly before the access token expires, rather than after a 401. When no answer comes, the
  // request goes out with the token in hand, which may still be good, and the instance decides.
  if (tokenExpiresSoon(session)) await signIn.wait(session.refresh().catch(() => false));
  signIn.check();
  return useSession.getState().authorizationHeader();
}

/**
 * After a 401 to a request sent with `sentWith`: what to send it again with, or null when the instance
 * refuses to renew the session. IRIS revokes an access token the moment it issues the next one, so a
 * request sent just before a refresh finished comes back 401 although the session is fine. It gets the
 * current token: refreshing again would revoke the token every other request just moved to.
 *
 * Throws when no answer came to the refresh, which does not end the session: the next request asks again,
 * and if IRIS did take the first one, it refuses the second and ends the session with all its tokens.
 */
export async function renewedAuthorization(signIn: SignIn, sentWith: string | null): Promise<string | null> {
  signIn.check();
  const session = useSession.getState();
  if (session.mode !== 'jwt') return null;
  const current = session.authorizationHeader();
  const renewed = sentWith && current && sentWith !== current ? true : await signIn.wait(session.refresh());
  signIn.check();
  return renewed ? useSession.getState().authorizationHeader() : null;
}
