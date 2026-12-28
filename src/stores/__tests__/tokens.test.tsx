import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { render, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { MantineProvider } from '@mantine/core';
import { MemoryRouter, Route, Routes } from 'react-router';
import { server } from '@/mocks/node';
import { resetDb } from '@/mocks/db';
import { issueToken } from '@/mocks/auth';
import { api, resetClients, result } from '@/api/client';
import { queryClient } from '@/query';
import { NOT_CONFIRMED, useSession } from '../session';
import { claimSession, DUPLICATE_TAB_REASON, releaseSession } from '../sessionLock';
import { RequireAuth } from '@/features/shell/RequireAuth';

/**
 * Token lifetime as IRIS for Health 2026.2 (Build 221U) handles it, measured on the instance:
 * access tokens live 60 s and refresh tokens 900 s; a refresh issues a new pair and the previous
 * access token stops working at once; replaying a refresh token that was already used revokes the
 * whole session. A sign-out is taken from any access token of the session, also one that has expired or
 * was replaced, and ends both tokens; for a session it no longer knows, IRIS answers 401. The mock
 * implements the same rules; these tests hold the portal to them.
 */
const BASE = 'http://iris.test';
const API = `${BASE}/api/admin`;

async function signIn() {
  await useSession
    .getState()
    .login({ connectionId: 't', baseUrl: BASE, username: '_SYSTEM', password: 'SYS' });
}

const post = (path: string, body: unknown, bearer?: string) =>
  fetch(`${API}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) },
    body: JSON.stringify(body),
  });
const info = async (token: string) =>
  (await fetch(`${API}/info`, { headers: { Authorization: `Bearer ${token}` } })).status;

beforeEach(() => {
  resetDb();
  resetClients();
  sessionStorage.clear();
  releaseSession();
  useSession.setState({
    status: 'anonymous',
    mode: null,
    accessToken: null,
    refreshToken: null,
    basicCredentials: null,
    info: null,
    baseUrl: '',
    sessionKey: null,
  });
});

describe('the mock rotates tokens as IRIS does', () => {
  it('issues 60 s access and 900 s refresh tokens, not enveloped', async () => {
    const res = await post('/login', { user: '_SYSTEM', password: 'SYS' });
    const body = (await res.json()) as Record<string, number | string>;
    expect(Object.keys(body).sort()).toEqual(['access_token', 'exp', 'iat', 'refresh_token', 'sub']);
    // exp is whole seconds, iat is not (IRIS: 59.32 s measured), so the lifetime is just under 60 s.
    const lifetime = (body.exp as number) - (body.iat as number);
    expect(lifetime).toBeGreaterThan(59);
    expect(lifetime).toBeLessThanOrEqual(60);
  });

  it('kills the old access token on refresh, and the whole session when an old refresh token returns', async () => {
    const t1 = (await (await post('/login', { user: '_SYSTEM', password: 'SYS' })).json()) as {
      access_token: string;
      refresh_token: string;
    };
    const r = await post('/refresh', { refresh_token: t1.refresh_token });
    const t2 = (await r.json()) as { access_token: string; refresh_token: string };
    expect(r.status).toBe(200);
    expect(await info(t2.access_token)).toBe(200);
    expect(await info(t1.access_token)).toBe(401);
    // The first refresh token again: refused, and the pair issued in its place dies with it.
    expect((await post('/refresh', { refresh_token: t1.refresh_token })).status).toBe(401);
    expect(await info(t2.access_token)).toBe(401);
    expect((await post('/refresh', { refresh_token: t2.refresh_token })).status).toBe(401);
  });
});

describe('the mock signs out as IRIS does', () => {
  const login = async () =>
    (await (await post('/login', { user: '_SYSTEM', password: 'SYS' })).json()) as {
      access_token: string;
      refresh_token: string;
    };
  const logout = async (bearer?: string) => (await post('/logout', {}, bearer)).status;

  it('ends the session it is asked to, and no other of the same account', async () => {
    const [one, other] = [await login(), await login()];
    expect(await logout(one.access_token)).toBe(200);
    expect(await info(one.access_token)).toBe(401);
    expect((await post('/refresh', { refresh_token: one.refresh_token })).status).toBe(401);
    expect(await info(other.access_token)).toBe(200);
    // There is nothing left to end, nor was there for a token IRIS never issued.
    expect(await logout(one.access_token)).toBe(401);
    expect(await logout('garbage')).toBe(401);
    expect(await logout()).toBe(401);
  });

  it('takes an access token that a refresh has replaced, or that has expired', async () => {
    const first = await login();
    const second = (await (await post('/refresh', { refresh_token: first.refresh_token })).json()) as {
      access_token: string;
    };
    expect(await info(first.access_token)).toBe(401);
    expect(await logout(first.access_token)).toBe(200);
    expect(await info(second.access_token)).toBe(401);

    const idle = issueToken('_SYSTEM', 'access', -5, 'idle');
    const refresh = issueToken('_SYSTEM', 'refresh', 840, 'idle');
    expect(await info(idle)).toBe(401);
    expect(await logout(idle)).toBe(200);
    expect((await post('/refresh', { refresh_token: refresh })).status).toBe(401);
  });
});

describe('a sign-out the instance does not confirm', () => {
  const settle = () => new Promise((r) => setTimeout(r, 40));
  const signOut = async () => {
    await useSession.getState().logout();
    await settle();
  };

  it.each([
    ['cannot be reached', () => HttpResponse.error()],
    ['has a gateway answer for it', () => new HttpResponse('Bad Gateway', { status: 502 })],
  ])('is told of on the sign-in page when the instance %s', async (_when, answer) => {
    await signIn();
    server.use(http.post(`${API}/logout`, answer));
    await signOut();
    expect(useSession.getState()).toMatchObject({
      status: 'anonymous',
      accessToken: null,
      endedReason: NOT_CONFIRMED,
    });
  });

  it('is no matter when it was confirmed, or when the instance no longer knew the session', async () => {
    await signIn();
    await signOut();
    expect(useSession.getState().endedReason).toBeNull();
    await signIn();
    await post('/logout', {}, useSession.getState().accessToken!);
    await signOut();
    expect(useSession.getState().endedReason).toBeNull();
  });

  describe('because it hangs', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    });
    afterEach(() => {
      vi.useRealTimers();
    });
    /** Never answers; says when it was asked, and with which token. */
    const hang = (path: string) => {
      let asked!: (bearer: string | null) => void;
      const reached = new Promise<string | null>((r) => (asked = r));
      server.use(
        http.post(`${API}${path}`, ({ request }) => {
          asked(request.headers.get('Authorization'));
          return new Promise<never>(() => {});
        }),
      );
      return reached;
    };

    it('is told of after ten seconds, not when the browser gives up', async () => {
      await signIn();
      const reached = hang('/logout');
      await useSession.getState().logout();
      await reached;
      await vi.advanceTimersByTimeAsync(9_900);
      expect(useSession.getState().endedReason).toBeNull();
      await vi.advanceTimersByTimeAsync(200);
      expect(useSession.getState()).toMatchObject({ status: 'anonymous', endedReason: NOT_CONFIRMED });
    });

    it('sends the sign-out after ten seconds when a refresh under way hangs', async () => {
      await signIn();
      const { accessToken } = useSession.getState();
      const refresh = hang('/refresh');
      void useSession.getState().refresh();
      await refresh;
      const signOut = hang('/logout');
      await useSession.getState().logout();
      await vi.advanceTimersByTimeAsync(10_100);
      // IRIS takes it from the pair before, too.
      expect(await signOut).toBe(`Bearer ${accessToken}`);
      expect(useSession.getState().endedReason).toBeNull();
      await vi.advanceTimersByTimeAsync(10_100);
      expect(useSession.getState().endedReason).toBe(NOT_CONFIRMED);
    });
  });

  it('is not told to somebody who has signed in since', async () => {
    await signIn();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    server.use(
      http.post(
        `${API}/logout`,
        async () => {
          await gate;
          return HttpResponse.error();
        },
        { once: true },
      ),
    );
    await useSession.getState().logout();
    await signIn();
    release();
    await settle();
    expect(useSession.getState()).toMatchObject({ status: 'authenticated', endedReason: null });
    await signOut();
    expect(useSession.getState().endedReason).toBeNull();
  });
});

describe('the portal and rotating tokens', () => {
  it('counts the token lifetime from its own clock, whatever the server clock says', async () => {
    // A server clock an hour behind this browser: exp is in the browser's past.
    server.use(
      http.post(`${API}/login`, async () => {
        const iat = Date.now() / 1000 - 3600;
        const token = `h.${btoa(JSON.stringify({ sub: '_SYSTEM', iat, exp: iat + 60, typ: 'access', sid: 's', gen: 0 }))}.s`;
        return HttpResponse.json({
          access_token: token,
          refresh_token: token,
          sub: '_SYSTEM',
          iat,
          exp: iat + 60,
        });
      }),
      http.get(`${API}/info`, () =>
        HttpResponse.json({
          status: { errors: [], summary: '' },
          console: [],
          result: { apiVersion: 2, username: '_SYSTEM' },
        }),
      ),
    );
    await signIn();
    const left = (useSession.getState().expiresAt ?? 0) - Date.now();
    expect(left).toBeGreaterThan(55_000);
    expect(left).toBeLessThanOrEqual(60_000);
  });

  it('retries a request caught by a refresh with the new token instead of refreshing again', async () => {
    await signIn();
    const oldHeader = useSession.getState().authorizationHeader();
    let refreshes = 0;
    const onRequest = ({ request }: { request: Request }) => {
      if (new URL(request.url).pathname.endsWith('/refresh')) refreshes++;
    };
    server.events.on('request:start', onRequest);
    // GET /v2/locks is in flight with the old token while another request refreshes the session.
    let release!: () => void;
    const refreshed = new Promise<void>((r) => (release = r));
    server.use(
      http.get(`${API}/v2/locks`, async ({ request }) => {
        if (request.headers.get('Authorization') === oldHeader) {
          await refreshed;
          return new HttpResponse(null, { status: 401 }); // IRIS: that token was revoked meanwhile
        }
        return HttpResponse.json({ status: { errors: [], summary: '' }, console: [], result: [] });
      }),
    );
    try {
      const pending = result(api().GET('/v2/locks'));
      await new Promise((r) => setTimeout(r, 20));
      expect(await useSession.getState().refresh()).toBe(true);
      release();
      await expect(pending).resolves.toEqual([]);
      expect(refreshes).toBe(1);
      expect(useSession.getState().status).toBe('authenticated');
    } finally {
      server.events.removeListener('request:start', onRequest);
    }
  });

  it('signs out when the retry after a refresh is refused too, instead of staying signed in', async () => {
    await signIn();
    // The session was revoked on the server (as when a refresh token is presented twice): the
    // request and its retry with the refreshed token are both refused.
    server.use(http.get(`${API}/v2/locks`, () => new HttpResponse(null, { status: 401 })));
    await expect(result(api().GET('/v2/locks'))).rejects.toMatchObject({ name: 'SignedOutError' });
    await waitFor(() => expect(useSession.getState().status).toBe('anonymous'));
  });
});

describe('one tab per session', () => {
  /**
   * Web Locks as a browser grants them: one holder per name across all tabs of the origin, and the
   * callback runs in a later task, not synchronously (which is what let two claims of one page race).
   */
  const heldByAnyTab = new Set<string>();
  const fakeLocks = {
    request: async (name: string, _opts: { ifAvailable: boolean }, cb: (lock: unknown) => unknown) => {
      await new Promise((r) => setTimeout(r, 5));
      if (heldByAnyTab.has(name)) return cb(null);
      heldByAnyTab.add(name);
      await cb({ name });
      heldByAnyTab.delete(name);
    },
  };
  beforeEach(() => {
    heldByAnyTab.clear();
    Object.defineProperty(navigator, 'locks', { value: fakeLocks, configurable: true });
  });
  afterEach(() => {
    delete (navigator as { locks?: unknown }).locks;
  });

  it('lets two claims of the same page for the same session both win', async () => {
    // login() claims, and RequireAuth, mounted by the sign-in itself, claims again at once.
    const [a, b] = await Promise.all([claimSession('k1'), claimSession('k1')]);
    expect([a, b]).toEqual(['owner', 'owner']);
  });

  it('keeps the session of the tab that signed in, also when it checks again', async () => {
    await signIn();
    const key = useSession.getState().sessionKey!;
    expect(key).toBeTruthy();
    expect(await claimSession(key)).toBe('owner');
  });

  it('gives up a claim still being made when the session it is for has ended', async () => {
    // The tab's original still holds the session, so the claim is asked for again a few times.
    heldByAnyTab.add('aperture.session.old');
    const claim = claimSession('old');
    await new Promise((r) => setTimeout(r, 30));
    releaseSession();
    expect(await claimSession('new')).toBe('owner');
    heldByAnyTab.delete('aperture.session.old');
    expect(await claim).toBe('taken');
    // Neither did it take the old session's lock, nor did it push the new session's aside.
    expect([...heldByAnyTab]).toEqual(['aperture.session.new']);
    releaseSession();
    await expect.poll(() => [...heldByAnyTab]).toEqual([]);
  });

  it('signs a copied tab out locally, without revoking the original tab', async () => {
    await signIn();
    const { sessionKey, accessToken } = useSession.getState();
    // Another tab signed in first and holds the session this tab's copied storage names.
    releaseSession();
    await new Promise((r) => setTimeout(r, 20)); // this page's lock is gone…
    heldByAnyTab.add(`aperture.session.${sessionKey}`); // …and the original tab holds the session
    let logouts = 0;
    const onRequest = ({ request }: { request: Request }) => {
      if (new URL(request.url).pathname.endsWith('/logout')) logouts++;
    };
    server.events.on('request:start', onRequest);
    try {
      render(
        <MantineProvider>
          <QueryClientProvider client={queryClient}>
            <MemoryRouter initialEntries={['/']}>
              <Routes>
                <Route element={<RequireAuth />}>
                  <Route path="/" element={<p>portal</p>} />
                </Route>
                <Route path="/login" element={<p>sign in</p>} />
              </Routes>
            </MemoryRouter>
          </QueryClientProvider>
        </MantineProvider>,
      );
      // After the grace a reload's old page would have used to let go.
      await waitFor(() => expect(useSession.getState().status).toBe('anonymous'), { timeout: 5_000 });
      expect(useSession.getState().endedReason).toBe(DUPLICATE_TAB_REASON);
      expect(logouts).toBe(0);
      // The original tab's token still works.
      expect(await info(accessToken!)).toBe(200);
    } finally {
      server.events.removeListener('request:start', onRequest);
      queryClient.clear();
    }
  });
});
