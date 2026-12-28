import { beforeEach, describe, expect, it } from 'vitest';
import { http, HttpResponse } from 'msw';
import { server } from '@/mocks/node';
import { useSession } from '../session';
import { resetClients, api, result } from '@/api/client';
import { mockDb, resetDb } from '@/mocks/db';
import { queryClient } from '@/query';
import { useActivity } from '@/stores/activity';
import { useJobs } from '@/stores/jobs';
import { useHealth } from '@/stores/health';
import { basicCredentials, decodeJwtPayload } from '@/api/base';

const BASE = 'http://iris.test';

beforeEach(() => {
  resetDb();
  resetClients();
  sessionStorage.clear();
  useSession.setState({
    status: 'anonymous',
    mode: null,
    accessToken: null,
    refreshToken: null,
    basicCredentials: null,
    info: null,
    baseUrl: '',
  });
});

describe('session', () => {
  it('logs in with JWT and loads /info', async () => {
    await useSession
      .getState()
      .login({ connectionId: 't', baseUrl: BASE, username: '_SYSTEM', password: 'SYS' });
    const s = useSession.getState();
    expect(s.status).toBe('authenticated');
    expect(s.mode).toBe('jwt');
    expect(s.accessToken).toBeTruthy();
    expect(s.info?.privileges?.Secure?.use).toBe(true);
    expect(s.authorizationHeader()).toMatch(/^Bearer /);
  });

  it('rejects bad credentials', async () => {
    await expect(
      useSession
        .getState()
        .login({ connectionId: 't', baseUrl: BASE, username: '_SYSTEM', password: 'nope' }),
    ).rejects.toThrow(/Invalid username or password/);
    expect(useSession.getState().status).toBe('anonymous');
  });

  it('falls back to Basic auth when /login does not exist (IRIS < 2026.2)', async () => {
    server.use(http.post(`${BASE}/api/admin/login`, () => new HttpResponse('Not Found', { status: 404 })));
    await useSession
      .getState()
      .login({ connectionId: 't', baseUrl: BASE, username: 'operator', password: 'SYS' });
    const s = useSession.getState();
    expect(s.mode).toBe('basic');
    expect(s.authorizationHeader()).toBe(`Basic ${btoa('operator:SYS')}`);
    expect(s.info?.privileges?.Secure?.use).toBe(false);
  });

  it('falls back to Basic when JWT authentication is switched off on /api/admin', async () => {
    // IRIS then asks for a password before /login is reached: 401 with WWW-Authenticate: Basic.
    mockDb.webApps.find((w) => w.Name === '/api/admin')!.JWTAuthEnabled = false;
    await useSession
      .getState()
      .login({ connectionId: 't', baseUrl: BASE, username: 'operator', password: 'SYS' });
    expect(useSession.getState().mode).toBe('basic');
  });

  it('reads the scheme from the renamed header a proxy passes on', async () => {
    server.use(
      http.post(
        `${BASE}/api/admin/login`,
        () => new HttpResponse(null, { status: 401, headers: { 'X-Aperture-WWW-Authenticate': 'Basic' } }),
      ),
    );
    await useSession
      .getState()
      .login({ connectionId: 't', baseUrl: BASE, username: 'operator', password: 'SYS' });
    expect(useSession.getState().mode).toBe('basic');
  });

  it('does not try Basic after a wrong password on a JWT server, and hints when it cannot tell', async () => {
    let basicTries = 0;
    server.events.on('request:start', ({ request }) => {
      if (request.url.endsWith('/info') && request.headers.get('authorization')?.startsWith('Basic '))
        basicTries++;
    });
    await expect(
      useSession
        .getState()
        .login({ connectionId: 't', baseUrl: BASE, username: '_SYSTEM', password: 'nope' }),
    ).rejects.toThrow(/^Invalid username or password\.$/);
    expect(basicTries).toBe(0);
    server.events.removeAllListeners();
    server.use(http.post(`${BASE}/api/admin/login`, () => new HttpResponse(null, { status: 401 })));
    await expect(
      useSession
        .getState()
        .login({ connectionId: 't', baseUrl: BASE, username: '_SYSTEM', password: 'nope' }),
    ).rejects.toThrow(/sign in with Basic/);
  });

  it('refuses an escalation role when only Basic is on offer, instead of pretending', async () => {
    server.use(http.post(`${BASE}/api/admin/login`, () => new HttpResponse('Not Found', { status: 404 })));
    await expect(
      useSession
        .getState()
        .login({ connectionId: 't', baseUrl: BASE, username: '_SYSTEM', password: 'SYS', role: '%All' }),
    ).rejects.toThrow(/Escalation to %All needs JWT sign-in/);
    expect(useSession.getState().status).not.toBe('authenticated');
  });

  it('refreshes an expired access token transparently', async () => {
    await useSession
      .getState()
      .login({ connectionId: 't', baseUrl: BASE, username: '_SYSTEM', password: 'SYS' });
    // Simulate an expired/invalid access token: the middleware must refresh and retry once.
    useSession.setState({ accessToken: 'garbage', expiresAt: Date.now() + 60_000 });
    const dbs = await result(api().GET('/v2/databases'));
    expect(Array.isArray(dbs)).toBe(true);
    expect(useSession.getState().accessToken).not.toBe('garbage');
  });

  it('forgets everything cached about the instance on logout', async () => {
    await useSession
      .getState()
      .login({ connectionId: 't', baseUrl: BASE, username: '_SYSTEM', password: 'SYS' });
    queryClient.setQueryData(['processes'], [{ Pid: '1' }]);
    useActivity.getState().record({
      at: Date.now(),
      method: 'POST',
      path: '/v2/x',
      query: '',
      status: 200,
      ok: true,
      summary: '',
      durationMs: 1,
    });
    useHealth.getState().markFail('boom');
    await useSession.getState().logout({ remote: false });
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(useActivity.getState().entries).toEqual([]);
    expect(useHealth.getState().reachable).toBe(true);
  });

  it("does not hand one account's tab history to another after a reload ended its session", async () => {
    const { useSqlHistory } = await import('../sqlHistory');
    // What a reload leaves of a Basic session: anonymous, same connection, the stores still there.
    useSession.setState({ status: 'anonymous', username: 'Ada', connectionId: 't', baseUrl: BASE });
    useSqlHistory.getState().add("SELECT Name FROM Sample.Person WHERE Name = 'Smith'");
    await useSession
      .getState()
      .login({ connectionId: 't', baseUrl: BASE, username: '_SYSTEM', password: 'SYS' });
    expect(useSqlHistory.getState().statements).toEqual([]);

    // The same account signing in again keeps its own.
    await useSession.getState().logout();
    useSession.setState({ status: 'anonymous', username: '_system', connectionId: 't', baseUrl: BASE });
    useSqlHistory.getState().add('SELECT 1');
    await useSession
      .getState()
      .login({ connectionId: 't', baseUrl: BASE, username: '_SYSTEM', password: 'SYS' });
    expect(useSqlHistory.getState().statements).toEqual(['SELECT 1']);
  });

  it("does not hand one account's tab history to another after a failed sign-in under the old name", async () => {
    const { useSqlHistory } = await import('../sqlHistory');
    const login = (username: string, password: string) =>
      useSession.getState().login({ connectionId: 't', baseUrl: BASE, username, password });
    // As above: Ada's session ended with a reload, and what she did is still in the tab.
    useSession.setState({ status: 'anonymous', username: 'Ada', connectionId: 't', baseUrl: BASE });
    useSqlHistory.getState().add('SELECT 1');
    useJobs.getState().track({ id: 'job-of-ada', name: 'Compact' });
    useActivity.getState().record({
      at: Date.now(),
      method: 'POST',
      path: '/v2/x',
      query: '',
      status: 200,
      ok: true,
      summary: '',
      durationMs: 1,
    });
    await expect(login('ada', 'wrong')).rejects.toThrow(/Invalid username or password/);
    // Hers still, should she get it right next time.
    expect(useSqlHistory.getState().statements).toEqual(['SELECT 1']);
    await login('_SYSTEM', 'SYS');
    expect(useSqlHistory.getState().statements).toEqual([]);
    expect(useActivity.getState().entries).toEqual([]);
    expect(useJobs.getState().order).toEqual([]);

    // Nor when nothing says whose they are.
    await useSession.getState().logout();
    useSqlHistory.getState().add('SELECT 2');
    await login('_SYSTEM', 'SYS');
    expect(useSqlHistory.getState().statements).toEqual([]);
  });

  it('resets the cache when signing in to a different instance without signing out', async () => {
    await useSession
      .getState()
      .login({ connectionId: 'a', baseUrl: BASE, username: '_SYSTEM', password: 'SYS' });
    queryClient.setQueryData(['processes'], [{ Pid: 'from-a' }]);
    await useSession
      .getState()
      .login({ connectionId: 'b', baseUrl: BASE, username: 'operator', password: 'SYS' });
    expect(queryClient.getQueryData(['processes'])).toBeUndefined();
  });

  it('logs out when the refresh token is invalid too', async () => {
    await useSession
      .getState()
      .login({ connectionId: 't', baseUrl: BASE, username: '_SYSTEM', password: 'SYS' });
    useSession.setState({ accessToken: 'garbage', refreshToken: 'garbage', expiresAt: Date.now() + 60_000 });
    await expect(result(api().GET('/v2/databases'))).rejects.toMatchObject({
      name: 'SignedOutError',
      summary: 'Your session expired. Please sign in again.',
    });
    expect(useSession.getState().status).toBe('anonymous');
    expect(useSession.getState().endedReason).toMatch(/expired/);
  });

  it('answers a Basic sign-in with a password beyond Latin-1 instead of crashing in btoa', async () => {
    server.use(http.post(`${BASE}/api/admin/login`, () => new HttpResponse('Not Found', { status: 404 })));
    await expect(
      useSession.getState().login({
        connectionId: 't',
        baseUrl: BASE,
        username: 'mikołaj',
        password: 'zażółć',
        auth: 'basic',
      }),
    ).rejects.toThrow(/Invalid username or password/);
  });

  it('refuses an instance that serves only SysAdmin API v1 (IRIS 2026.1)', async () => {
    server.use(
      http.post(`${BASE}/api/admin/login`, () => new HttpResponse(null, { status: 404 })),
      http.get(`${BASE}/api/admin/info`, () =>
        HttpResponse.json({
          apiVersion: 1,
          username: '_SYSTEM',
          serverVersion: 'IRIS for UNIX (Ubuntu Server LTS for x86-64 Containers) 2026.1 (Build 234U)',
          privileges: { Operate: { use: true } },
        }),
      ),
    );
    await expect(
      useSession.getState().login({ connectionId: 't', baseUrl: BASE, username: '_SYSTEM', password: 'SYS' }),
    ).rejects.toThrow(/SysAdmin API v1 \(2026\.1\)\. Aperture needs API v2, which ships with IRIS 2026\.2/);
    expect(useSession.getState().status).toBe('anonymous');
  });

  it('does not bring back tokens when a refresh lands after sign-out', async () => {
    await useSession
      .getState()
      .login({ connectionId: 't', baseUrl: BASE, username: '_SYSTEM', password: 'SYS' });
    const pending = useSession.getState().refresh();
    await useSession.getState().logout({ remote: false });
    expect(await pending).toBe(false);
    expect(useSession.getState().accessToken).toBeNull();
  });
});

describe('credential encoding', () => {
  it('keeps Latin-1 credentials byte-identical and sends the rest as UTF-8', () => {
    expect(basicCredentials('operator', 'café')).toBe(btoa('operator:café'));
    const utf8 = basicCredentials('u', 'ł');
    expect(Array.from(atob(utf8), (c) => c.charCodeAt(0))).toEqual([0x75, 0x3a, 0xc5, 0x82]);
  });

  it('decodes a UTF-8 JWT payload', () => {
    const bytes = new TextEncoder().encode(JSON.stringify({ sub: 'Mikołaj' }));
    const part = btoa(String.fromCharCode(...bytes)).replace(/=+$/, '');
    expect(decodeJwtPayload(`h.${part}.s`)?.sub).toBe('Mikołaj');
  });
});

describe('the instance clock and the session', () => {
  it('forgets the instance zone and measured offset when the session ends', async () => {
    const { setInstanceTimezone, setMeasuredOffset, getInstanceTimezone, getMeasuredOffset } =
      await import('@/lib/format');
    const { resetInstanceState } = await import('../session');
    setInstanceTimezone('Europe/London');
    setMeasuredOffset(60);
    resetInstanceState();
    expect(getInstanceTimezone()).toBeNull();
    expect(getMeasuredOffset()).toBeNull();
  });
});

describe('what a reload keeps', () => {
  const stored = () =>
    (JSON.parse(sessionStorage.getItem('aperture.session') ?? '{}') as { state?: Record<string, unknown> })
      .state ?? {};

  it('never stores Basic credentials, even with "keep me signed in"', async () => {
    const { BASIC_NOT_KEPT } = await import('../session');
    server.use(http.post(`${BASE}/api/admin/login`, () => new HttpResponse('Not Found', { status: 404 })));
    await useSession
      .getState()
      .login({ connectionId: 't', baseUrl: BASE, username: 'operator', password: 'SYS', persist: true });
    expect(useSession.getState().mode).toBe('basic');
    expect(sessionStorage.getItem('aperture.session')).not.toContain(btoa('operator:SYS'));
    expect(stored().basicCredentials).toBeNull();
    expect(stored().status).toBe('anonymous');
    expect(stored().endedReason).toBe(BASIC_NOT_KEPT);
  });

  it('keeps a JWT session across a reload when asked', async () => {
    await useSession
      .getState()
      .login({ connectionId: 't', baseUrl: BASE, username: '_SYSTEM', password: 'SYS', persist: true });
    expect(stored().status).toBe('authenticated');
    expect(stored().accessToken).toBeTruthy();
    expect(stored().basicCredentials).toBeNull();
  });

  it('drops the Basic credentials an earlier version stored', async () => {
    const creds = btoa('operator:SYS');
    sessionStorage.setItem(
      'aperture.session',
      JSON.stringify({
        state: {
          status: 'authenticated',
          mode: 'basic',
          basicCredentials: creds,
          persistTokens: true,
          baseUrl: BASE,
        },
        version: 1,
      }),
    );
    await useSession.persist.rehydrate();
    expect(useSession.getState().basicCredentials).toBeNull();
    expect(useSession.getState().status).toBe('anonymous');
    expect(sessionStorage.getItem('aperture.session') ?? '').not.toContain(creds);
  });

  // IRIS 2026.2, 27 September: a reload in the moment after sign-in aborted the first GET /info,
  // sign-in revoked the tokens, and the page that loaded next restored them revoked.
  it('keeps a session whose first /info got no answer, for the page that loads next', async () => {
    let revoked = 0;
    server.use(
      http.get(`${BASE}/api/admin/info`, () => HttpResponse.error()),
      http.post(`${BASE}/api/admin/logout`, () => {
        revoked++;
        return HttpResponse.json({});
      }),
    );
    await useSession
      .getState()
      .login({ connectionId: 't', baseUrl: BASE, username: '_SYSTEM', password: 'SYS', persist: true });
    expect(revoked).toBe(0);
    expect(useSession.getState().status).toBe('authenticated');
    expect(stored().status).toBe('authenticated');
    expect(stored().accessToken).toBeTruthy();
  });

  it('still revokes the tokens when /info refuses the account', async () => {
    let revoked = 0;
    server.use(
      http.get(`${BASE}/api/admin/info`, () =>
        HttpResponse.json({ status: { errors: [{ error: 'ERROR #5002: no access' }] } }, { status: 403 }),
      ),
      http.post(`${BASE}/api/admin/logout`, () => {
        revoked++;
        return HttpResponse.json({});
      }),
    );
    await expect(
      useSession
        .getState()
        .login({ connectionId: 't', baseUrl: BASE, username: '_SYSTEM', password: 'SYS', persist: true }),
    ).rejects.toMatchObject({ status: 403 });
    expect(revoked).toBe(1);
    expect(stored().status).toBe('anonymous');
    expect(stored().accessToken).toBeNull();
  });
});
