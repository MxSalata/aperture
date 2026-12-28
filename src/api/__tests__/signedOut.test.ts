import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { http, HttpResponse } from 'msw';
import { api, call, resetClients, result } from '../client';
import { basicCredentials } from '../base';
import { runSql } from '../atelier';
import { awaitAsyncResult } from '../hooks';
import { logsRequest } from '../logs';
import { fetchRestApps } from '../mgmnt';
import { sessionFetch } from '../sessionFetch';
import { issueToken } from '@/mocks/auth';
import { resetDb } from '@/mocks/db';
import { server } from '@/mocks/node';
import { useActivity } from '@/stores/activity';
import { useAtelierAuth } from '@/stores/atelierAuth';
import { useHealth } from '@/stores/health';
import { useJobs } from '@/stores/jobs';
import { useMgmntAuth } from '@/stores/mgmntAuth';
import { useSession } from '@/stores/session';
import { useSqlHistory } from '@/stores/sqlHistory';

/**
 * One tab, two instances, two accounts. Whatever was started as _SYSTEM on A is cut off by the
 * sign-out, or by the sign-in to B: it is never sent again with B's token or password, and a late
 * answer of A changes nothing of B's session.
 */
const A = 'http://a.test';
const B = 'http://b.test';

type Auth = 'jwt' | 'basic';
const toA = (auth: Auth = 'jwt') =>
  useSession.getState().login({ connectionId: 'a', baseUrl: A, username: '_SYSTEM', password: 'SYS', auth });
const toB = (auth: Auth = 'jwt') =>
  useSession.getState().login({ connectionId: 'b', baseUrl: B, username: 'operator', password: 'SYS', auth });

/** Every request that left the page: where to, what, and as whom. */
interface Sent {
  to: string;
  method: string;
  path: string;
  auth: string | null;
}
let sent: Sent[] = [];
const note = ({ request }: { request: Request }) => {
  const url = new URL(request.url);
  sent.push({
    to: url.origin,
    method: request.method,
    path: url.pathname,
    auth: request.headers.get('Authorization'),
  });
};
const sentTo = (to: string, path: string) => sent.filter((r) => r.to === to && r.path === path);

/** An answer that waits: `reached` once the request has arrived, `release()` lets the answer go. */
function hold(answer: () => Response) {
  let release!: () => void;
  let arrived!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const reached = new Promise<void>((r) => (arrived = r));
  const resolver = async () => {
    arrived();
    await gate;
    return answer();
  };
  return { resolver, reached, release };
}

const unauthorized = () => new HttpResponse(null, { status: 401 });
/** The next pair of tokens, as IRIS answers POST /refresh. */
const pair = {
  access: issueToken('_SYSTEM', 'access', 60, 'late'),
  refresh: issueToken('_SYSTEM', 'refresh', 900, 'late'),
};
const renewed = () =>
  HttpResponse.json({ result: { access_token: pair.access, refresh_token: pair.refresh } });
/** What a request came to: its error, or that it was answered. */
const outcome = (p: Promise<unknown>) =>
  p.then(
    () => 'answered',
    (e: unknown) => (e as Error).name,
  );
/** Time for a late answer to do whatever it would do. */
const settle = () => new Promise((r) => setTimeout(r, 40));

beforeEach(() => {
  resetDb();
  resetClients();
  sessionStorage.clear();
  sent = [];
  server.events.on('request:start', note);
});
afterEach(() => {
  server.events.removeListener('request:start', note);
});

/** The two clients that send the session's own token or password, each with a read and a change. */
const requests: [string, string, () => Promise<unknown>][] = [
  ['a read of the SysAdmin API', '/api/admin/v2/databases', () => result(api().GET('/v2/databases'))],
  [
    'a change through the SysAdmin API',
    '/api/admin/v2/journal/switch-file',
    () => call(api().POST('/v2/journal/switch-file'), 'POST'),
  ],
  [
    'a read of another application',
    '/api/interop-editors/info',
    () => sessionFetch('/api/interop-editors/info'),
  ],
  [
    'a change through another application',
    '/api/interop-editors/USER/production',
    () => sessionFetch('/api/interop-editors/USER/production', { method: 'POST', body: { a: 1 } }),
  ],
];

describe.each(requests)('%s, still open at the sign-out', (_name, path, send) => {
  describe.each(['jwt', 'basic'] as Auth[])('and a next session that signs in with %s', (auth) => {
    /** Nothing of B's session ever sent to A, and the session as it was right after its sign-in. */
    const untouched = (header: string | null) => {
      expect(sent.filter((r) => r.to === A && r.auth === header)).toEqual([]);
      expect(useSession.getState()).toMatchObject({
        status: 'authenticated',
        baseUrl: B,
        username: 'operator',
      });
      expect(useSession.getState().authorizationHeader()).toBe(header);
      expect(useHealth.getState().reachable).toBe(true);
      expect(useActivity.getState().entries).toEqual([]);
    };

    it('is not sent again when A answers 401', async () => {
      await toA();
      const held = hold(unauthorized);
      server.use(http.all(`${A}${path}`, held.resolver));
      const answer = outcome(send());
      await held.reached;
      await useSession.getState().logout();
      await toB(auth);
      const header = useSession.getState().authorizationHeader();
      held.release();
      const how = await answer;
      await settle();
      untouched(header);
      expect(sentTo(A, path)).toHaveLength(1);
      expect(how).toBe('SignedOutError');
    });

    it('is not sent at all when it was waiting for a new token of A', async () => {
      await toA();
      useSession.setState({ expiresAt: Date.now() + 5_000 });
      const held = hold(renewed);
      server.use(http.post(`${A}/api/admin/refresh`, held.resolver));
      const answer = outcome(send());
      await held.reached;
      // A sign-out waits for the refresh to end the right tokens: the page does not wait for it.
      void useSession.getState().logout();
      await toB(auth);
      const header = useSession.getState().authorizationHeader();
      held.release();
      const how = await answer;
      await settle();
      untouched(header);
      expect(sentTo(A, path)).toEqual([]);
      expect(how).toBe('SignedOutError');
    });

    it('does not sign the next session out when the refresh after a 401 is refused late', async () => {
      await toA();
      const held = hold(unauthorized);
      server.use(http.all(`${A}${path}`, unauthorized), http.post(`${A}/api/admin/refresh`, held.resolver));
      const answer = outcome(send());
      await held.reached;
      void useSession.getState().logout();
      await toB(auth);
      const header = useSession.getState().authorizationHeader();
      held.release();
      const how = await answer;
      await settle();
      untouched(header);
      expect(sentTo(A, path)).toHaveLength(1);
      expect(how).toBe('SignedOutError');
    });

    it('is cut off by the next sign-in too, when nobody signed out', async () => {
      await toA();
      const held = hold(unauthorized);
      server.use(http.all(`${A}${path}`, held.resolver));
      const answer = outcome(send());
      await held.reached;
      await toB(auth);
      const header = useSession.getState().authorizationHeader();
      held.release();
      const how = await answer;
      await settle();
      untouched(header);
      expect(sentTo(A, path)).toHaveLength(1);
      expect(how).toBe('SignedOutError');
    });
  });

  it('leaves no trace when A answers late that it worked, or that its gateway got no answer', async () => {
    for (const status of [200, 202, 502]) {
      await toA();
      const held = hold(() =>
        HttpResponse.json(
          { status: { errors: [], summary: 'late' }, result: { GUID: 'late-job' } },
          { status, headers: { Location: '/api/admin/v2/async-result?id=late-job' } },
        ),
      );
      server.use(http.all(`${A}${path}`, held.resolver));
      const answer = outcome(send());
      await held.reached;
      await useSession.getState().logout();
      await toB();
      held.release();
      const how = await answer;
      await settle();
      expect(useActivity.getState().entries).toEqual([]);
      expect(useJobs.getState().order).toEqual([]);
      expect(useHealth.getState().reachable).toBe(true);
      expect(how).toBe('SignedOutError');
    }
  });
});

describe('at a sign-out', () => {
  it('a statement still running is told at once, and is written nowhere when it ends', async () => {
    await toA('basic');
    const path = '/api/atelier/v8/USER/action/query';
    const held = hold(() => HttpResponse.json({ status: { errors: [] }, result: [] }));
    server.use(http.post(`${A}${path}`, held.resolver));
    const answer = outcome(runSql('USER', "DELETE FROM Sample.Person WHERE Name = 'Smith'"));
    await held.reached;
    await useSession.getState().logout();
    // Before the instance has answered: nothing of the old session is left waiting.
    expect(await answer).toBe('SignedOutError');
    await toB();
    held.release();
    await settle();
    expect(useActivity.getState().entries).toEqual([]);
    expect(useSqlHistory.getState().statements).toEqual([]);
  });

  it('a late refusal of a password-only application leaves the next password alone', async () => {
    const theirs = basicCredentials('operator', 'SYS');
    const open: [string, () => Promise<unknown>][] = [
      ['/api/mgmnt/v1/%25SYS/restapps', () => fetchRestApps()],
      ['/api/aperture/logs', () => logsRequest('/logs')],
      ['/api/atelier/v8/USER/action/query', () => runSql('USER', 'SELECT 1')],
    ];
    for (const [path, send] of open) {
      await toA();
      useMgmntAuth.getState().set(basicCredentials('_SYSTEM', 'wrong'));
      const held = hold(unauthorized);
      server.use(http.all(`${A}${path}`, held.resolver));
      const answer = outcome(send());
      await held.reached;
      await useSession.getState().logout();
      await toB();
      useMgmntAuth.getState().set(theirs);
      held.release();
      const how = await answer;
      await settle();
      expect(useMgmntAuth.getState().basic).toBe(theirs);
      expect(useAtelierAuth.getState().refused).toBeNull();
      expect(how).toBe('SignedOutError');
      await useSession.getState().logout();
    }
  });

  it('a run of changes stops, instead of going on in the next session', async () => {
    await toA();
    const path = '/api/admin/v2/journal/switch-file';
    const held = hold(() => HttpResponse.json({ status: { errors: [], summary: '' } }));
    server.use(http.post(`${A}${path}`, held.resolver));
    // As the screens save several things in turn: one that fails is noted, the rest go on.
    const failed: number[] = [];
    const chain = (async () => {
      for (const step of [1, 2, 3])
        await call(api().POST('/v2/journal/switch-file'), 'POST').catch(() => failed.push(step));
    })();
    await held.reached;
    await useSession.getState().logout();
    await toB();
    held.release();
    await chain;
    await settle();
    expect(failed).toEqual([1, 2, 3]);
    expect(sentTo(A, path)).toHaveLength(1);
    expect(sentTo(B, path)).toEqual([]);
  });

  it('a run of changes stops at the next sign-in too, when nobody signed out', async () => {
    await toA();
    const path = '/api/admin/v2/journal/switch-file';
    server.use(http.post(`${A}${path}`, hold(unauthorized).resolver));
    let left = 5;
    const chain = (async () => {
      for (; left > 0; left--)
        await call(api().POST('/v2/journal/switch-file'), 'POST').catch(() => undefined);
    })();
    await expect.poll(() => sentTo(A, path).length).toBe(1);
    await toB();
    await chain;
    expect(left).toBe(0);
    expect(sentTo(A, path)).toHaveLength(1);
    expect(sentTo(B, path)).toEqual([]);
  });

  it('a wait between two polls ends too: the next one is not sent in the next session', async () => {
    await toA();
    const path = '/api/admin/v2/async-result';
    server.use(http.get(`${A}${path}`, () => HttpResponse.json({ result: { State: 'Running' } })));
    const answer = outcome(awaitAsyncResult('task-of-a', { intervalMs: 60 }));
    await expect.poll(() => sentTo(A, path).length).toBe(1);
    await settle();
    await useSession.getState().logout();
    await toB();
    expect(await answer).toBe('SignedOutError');
    await new Promise((r) => setTimeout(r, 90));
    expect(sentTo(B, path)).toEqual([]);
  });

  it('nothing is sent once nobody is signed in', async () => {
    await toA();
    await useSession.getState().logout();
    sent = [];
    expect(await outcome(result(api().GET('/v2/databases')))).toBe('SignedOutError');
    expect(await outcome(sessionFetch('/api/interop-editors/info'))).toBe('SignedOutError');
    expect(await outcome(runSql('USER', 'SELECT 1'))).toBe('SignedOutError');
    expect(await outcome(fetchRestApps())).toBe('SignedOutError');
    expect(sent).toEqual([]);
  });
});

describe('a session that ends by itself', () => {
  const EXPIRED = 'Your session expired. Please sign in again.';
  /** IRIS no longer knows the session: it refuses the next request, and the refresh too. */
  const end = async () => {
    server.use(
      http.get(`${A}/api/admin/v2/namespaces`, unauthorized),
      http.post(`${A}/api/admin/refresh`, unauthorized),
    );
    await outcome(result(api().GET('/v2/namespaces')));
    expect(useSession.getState().status).toBe('anonymous');
  };

  it.each(requests.filter(([name]) => name.startsWith('a change')))(
    'names %s that was under way: nobody learns what came of it',
    async (_name, path, send) => {
      await toA();
      const held = hold(() => HttpResponse.json({ result: {} }));
      server.use(http.post(`${A}${path}`, held.resolver));
      const change = outcome(send());
      await held.reached;
      await end();
      const { endedReason } = useSession.getState();
      expect(endedReason).toBe(
        `${EXPIRED} A change was still under way: POST ${path}. It may have taken effect or not: look at what it was to change, or in the audit log, before you send it again.`,
      );
      held.release();
      expect(await change).toBe('SignedOutError');
    },
  );

  it('says nothing of a read, of a change that has been answered, or of the one that was refused', async () => {
    await toA();
    server.use(http.post(`${A}/api/admin/v2/journal/switch-file`, () => HttpResponse.json({ result: {} })));
    await call(api().POST('/v2/journal/switch-file'), 'POST');
    const read = hold(() => HttpResponse.json({ result: [] }));
    server.use(http.get(`${A}/api/admin/v2/databases`, read.resolver));
    const reading = outcome(result(api().GET('/v2/databases')));
    await read.reached;
    server.use(
      http.post(`${A}/api/admin/v2/journal/switch-file`, unauthorized),
      http.post(`${A}/api/admin/refresh`, unauthorized),
    );
    await outcome(call(api().POST('/v2/journal/switch-file'), 'POST'));
    expect(useSession.getState().endedReason).toBe(EXPIRED);
    read.release();
    await reading;
  });
});

describe('the next session', () => {
  it('does not wait for a refresh of the one before', async () => {
    await toA();
    useSession.setState({ expiresAt: Date.now() + 5_000 });
    const held = hold(unauthorized);
    server.use(http.post(`${A}/api/admin/refresh`, held.resolver));
    void outcome(result(api().GET('/v2/databases')));
    await held.reached;
    void useSession.getState().logout();
    await toB();
    useSession.setState({ expiresAt: Date.now() + 5_000 });
    const before = useSession.getState().accessToken;
    expect(Array.isArray(await result(api().GET('/v2/locks')))).toBe(true);
    // B's own refresh ran, on B.
    expect(sentTo(B, '/api/admin/refresh')).toHaveLength(1);
    expect(useSession.getState().accessToken).not.toBe(before);
    held.release();
    await settle();
    expect(useSession.getState().status).toBe('authenticated');
  });

  it('leaves the tokens a late refresh of the one before brings to the sign-out, which revokes them', async () => {
    await toA();
    useSession.setState({ expiresAt: Date.now() + 5_000 });
    const held = hold(renewed);
    server.use(http.post(`${A}/api/admin/refresh`, held.resolver));
    void outcome(result(api().GET('/v2/databases')));
    await held.reached;
    void useSession.getState().logout();
    await settle();
    // Not before: IRIS would be handling both at once.
    expect(sentTo(A, '/api/admin/logout')).toEqual([]);
    held.release();
    await expect.poll(() => sentTo(A, '/api/admin/logout').length).toBe(1);
    expect(sentTo(A, '/api/admin/logout')[0].auth).toBe(`Bearer ${pair.access}`);
    expect(useSession.getState()).toMatchObject({ status: 'anonymous', accessToken: null });
  });

  it('starts without the tokens of the one before, which are revoked', async () => {
    await toA();
    const old = useSession.getState().authorizationHeader();
    const held = hold(unauthorized);
    server.use(http.post(`${B}/api/admin/login`, held.resolver));
    const answer = outcome(toB());
    await held.reached;
    expect(useSession.getState()).toMatchObject({ baseUrl: B, accessToken: null, refreshToken: null });
    expect(useSession.getState().authorizationHeader()).toBeNull();
    held.release();
    await answer;
    await settle();
    expect(sentTo(A, '/api/admin/logout').map((r) => r.auth)).toEqual([old]);
    expect(sent.filter((r) => r.to === B && r.auth === old)).toEqual([]);
  });
});
