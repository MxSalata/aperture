import { beforeEach, describe, expect, it, vi } from 'vitest';
import { http } from 'msw';
import { server } from '@/mocks/node';
import { resetDb } from '@/mocks/db';

/**
 * A page that is loaded again takes its session over from sessionStorage (`stores/session.ts`), and IRIS
 * changes both tokens with every refresh: what the page before was still asking for is lost with it. Each
 * page here is the portal's modules loaded afresh, over the same sessionStorage and the same mock of IRIS.
 */
const BASE = 'http://iris.test';
const REFRESH = `${BASE}/api/admin/refresh`;

async function load() {
  vi.resetModules();
  const { useSession } = await import('../session');
  const { endSignIn } = await import('../signIn');
  return {
    session: useSession,
    /** As RequireAuth checks a session that the page has taken over. */
    check: () => useSession.getState().loadInfo(),
    /** The next page has taken its place: nothing of it runs on, and it writes nothing. */
    leave: () => endSignIn(),
  };
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A page whose person has signed in, and whose token has `seconds` left when it is loaded again. */
async function signedIn(seconds: number) {
  const page = await load();
  await page.session
    .getState()
    .login({ connectionId: 't', baseUrl: BASE, username: '_SYSTEM', password: 'SYS' });
  page.session.setState({ expiresAt: Date.now() + seconds * 1000 });
  page.leave();
}

/** IRIS takes the next refresh and changes the tokens, but its answer comes too late for the page. */
const answerLost = () =>
  server.use(
    http.post(
      REFRESH,
      async ({ request }) => {
        await fetch(REFRESH, { method: 'POST', body: await request.text() });
        return new Promise<never>(() => {});
      },
      { once: true },
    ),
  );

describe('a page loaded again just as the token is to be refreshed', () => {
  let refreshes = 0;
  beforeEach(() => {
    resetDb();
    sessionStorage.clear();
    refreshes = 0;
    server.events.removeAllListeners();
    server.events.on('request:start', ({ request }) => {
      if (request.url === REFRESH) refreshes++;
    });
  });

  it.each([
    ['is about to expire', 10],
    ['has expired', -30],
  ])('keeps its session when it is loaded twice and the token %s', async (_, seconds) => {
    await signedIn(seconds);
    answerLost();
    const first = await load();
    first.check().catch(() => undefined);
    await pause(100);
    first.leave();
    server.resetHandlers();
    const second = await load();
    await expect(second.check()).resolves.toMatchObject({ username: '_SYSTEM' });
    expect(second.session.getState()).toMatchObject({ status: 'authenticated', endedReason: null });
  });

  it('refreshes once it has been there for half a second, and no later', async () => {
    await signedIn(10);
    const page = await load();
    await page.check();
    expect(refreshes).toBe(0);
    await pause(600);
    await page.check();
    expect(refreshes).toBe(1);
    await signedIn(-30);
    const late = await load();
    const started = Date.now();
    await late.check();
    expect(refreshes).toBe(2);
    expect(Date.now() - started).toBeLessThan(1_500);
  });

  it('sends no refresh that was still to come when somebody signs out, and ends the pair in hand', async () => {
    await signedIn(-30);
    const page = await load();
    page.check().catch(() => undefined);
    await pause(50);
    const signedOut = server.events;
    let logouts = 0;
    signedOut.on('response:mocked', ({ request, response }) => {
      if (request.url.endsWith('/logout') && response.status === 200) logouts++;
    });
    await page.session.getState().logout();
    await expect.poll(() => logouts, { timeout: 2_000 }).toBe(1);
    expect(refreshes).toBe(0);
  });

  it('cannot save a session whose refresh was under way at a later reload: IRIS ends it', async () => {
    await signedIn(-30);
    answerLost();
    const first = await load();
    first.check().catch(() => undefined);
    await pause(700);
    first.leave();
    const second = await load();
    await expect(second.check()).rejects.toThrow('Your session expired. Please sign in again.');
  });
});
