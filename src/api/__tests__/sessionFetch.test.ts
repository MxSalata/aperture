import { beforeEach, describe, expect, it } from 'vitest';
import { http, HttpResponse } from 'msw';
import { sessionFetch } from '../sessionFetch';
import { api, call, resetClients } from '../client';
import { server } from '@/mocks/node';
import { resetDb } from '@/mocks/db';
import { queryClient } from '@/query';
import { ApiError, RefusedError } from '@/lib/errors';
import { useHealth } from '@/stores/health';
import { UNANSWERED, useSession } from '@/stores/session';

const signIn = (auth: 'jwt' | 'basic' = 'jwt') =>
  useSession
    .getState()
    .login({ connectionId: 't', baseUrl: 'http://iris.test', username: '_SYSTEM', password: 'SYS', auth });

/** Whether the app's query client would try a failed read again. */
const retried = (error: unknown) => {
  const retry = queryClient.getDefaultOptions().queries?.retry;
  return typeof retry === 'function' ? retry(0, error as Error) : retry;
};

describe('sessionFetch', () => {
  beforeEach(() => {
    resetDb();
    resetClients();
    useHealth.getState().reset();
  });

  it('refreshes once after a 401, then reports a refusal that nothing retries', async () => {
    await signIn();
    const before = useSession.getState().accessToken;
    const seen: (string | null)[] = [];
    server.use(
      http.get('*/api/interop-editors/info', ({ request }) => {
        seen.push(request.headers.get('Authorization'));
        return new HttpResponse(null, { status: 401 });
      }),
    );
    const e = await sessionFetch('/api/interop-editors/info').catch((x: unknown) => x);
    expect(e).toBeInstanceOf(RefusedError);
    expect((e as ApiError).summary).toMatch(/did not accept this session's token.*by-ID group/);
    // Sent with the token, refreshed once, resent with the new one: no more.
    const after = useSession.getState().accessToken;
    expect(after).not.toBe(before);
    expect(seen).toEqual([`Bearer ${before}`, `Bearer ${after}`]);
    expect(retried(e)).toBe(false);
    // The session goes on: the application refused it, not the instance.
    expect(useSession.getState().status).toBe('authenticated');
    // A 401 from the SysAdmin API still gets its one retry.
    expect(retried(new ApiError({ status: 401, url: 'x' }))).toBe(true);
  });

  it('ends the session when the refresh itself is refused, as the SysAdmin client does', async () => {
    await signIn();
    server.use(
      http.get('*/api/interop-editors/info', () => new HttpResponse(null, { status: 401 })),
      http.post('*/api/admin/refresh', () => new HttpResponse(null, { status: 401 })),
    );
    const e = await sessionFetch('/api/interop-editors/info').catch((x: unknown) => x);
    expect(e).toBeInstanceOf(RefusedError);
    await expect.poll(() => useSession.getState().status).toBe('anonymous');
    expect(useSession.getState().endedReason).toMatch(/session expired/);
  });

  describe('when a refresh after a 401 gets no answer', () => {
    const lost: [string, () => Response | Promise<Response>][] = [
      ['the network fails', () => HttpResponse.error()],
      ['a gateway answers for the instance', () => new HttpResponse('Bad Gateway', { status: 502 })],
      [
        'the answer is cut short',
        () => new HttpResponse('{"access_token":"ey', { headers: { 'Content-Type': 'application/json' } }),
      ],
    ];
    const clients: [string, () => Promise<unknown>][] = [
      ['sessionFetch', () => sessionFetch('/api/interop-editors/info')],
      ['the SysAdmin client', () => call(api().GET('/v2/databases'))],
    ];
    const cases = clients.flatMap(([who, ask]) =>
      lost.map(([why, answer]) => [who, why, ask, answer] as const),
    );

    it.each(cases)('%s keeps the session: %s', async (_who, _why, ask, answer) => {
      await signIn();
      const tokens = () => {
        const { accessToken, refreshToken } = useSession.getState();
        return { accessToken, refreshToken };
      };
      const before = tokens();
      const refused = () => new HttpResponse(null, { status: 401 });
      server.use(
        http.get('*/api/interop-editors/info', refused, { once: true }),
        http.get('*/api/admin/v2/databases', refused, { once: true }),
        http.post('*/api/admin/refresh', answer, { once: true }),
      );
      await expect(ask()).rejects.toMatchObject({
        status: 0,
        summary: expect.stringContaining(UNANSWERED) as string,
      });
      expect(useSession.getState().status).toBe('authenticated');
      expect(tokens()).toEqual(before);
      expect(useHealth.getState().reachable).toBe(false);
      await expect(ask()).resolves.toBeTruthy();
    });

    it.each(clients)('%s ends it when IRIS had taken that refresh', async (_who, ask) => {
      await signIn();
      const { accessToken } = useSession.getState();
      const refresh = 'http://iris.test/api/admin/refresh';
      let next = '';
      server.use(
        http.post(
          refresh,
          async ({ request }) => {
            const answer = await fetch(refresh, { method: 'POST', body: await request.text() });
            next = ((await answer.json()) as { access_token: string }).access_token;
            return HttpResponse.error();
          },
          { once: true },
        ),
        http.get('*/api/interop-editors/info', () => new HttpResponse(null, { status: 401 })),
      );
      const info = async (token: string | null) =>
        (await fetch('http://iris.test/api/admin/info', { headers: { Authorization: `Bearer ${token}` } }))
          .status;
      useSession.setState({ expiresAt: Date.now() + 10_000 });
      await ask().catch(() => undefined);
      await expect.poll(() => useSession.getState().status).toBe('anonymous');
      // Neither the pair this tab had nor the one it never saw is good for anything now.
      expect([await info(accessToken), await info(next)]).toEqual([401, 401]);
    });
  });

  it('does not resend a password a Basic session was refused with', async () => {
    await signIn('basic');
    let sent = 0;
    server.use(
      http.get('*/api/interop-editors/info', () => {
        sent++;
        return new HttpResponse(null, { status: 401 });
      }),
    );
    const e = await sessionFetch('/api/interop-editors/info').catch((x: unknown) => x);
    expect(sent).toBe(1);
    expect((e as ApiError).summary).toMatch(/user name and password/);
    expect(retried(e)).toBe(false);
  });

  it('counts a gateway with no instance behind it as unreachable, and an answer as reachable', async () => {
    await signIn();
    server.use(
      http.get(
        '*/api/interop-editors/info',
        () =>
          new HttpResponse('<html><head><title>502 Bad Gateway</title></head></html>', {
            status: 502,
            headers: { 'Content-Type': 'text/html' },
          }),
        { once: true },
      ),
    );
    const e = await sessionFetch('/api/interop-editors/info').catch((x: unknown) => x);
    expect((e as ApiError).summary).toBe('502 Bad Gateway');
    expect(useHealth.getState().reachable).toBe(false);
    await sessionFetch('/api/interop-editors/info');
    expect(useHealth.getState().reachable).toBe(true);
  });

  it('takes a page from a path no proxy sends to IRIS for an error, not for an empty answer', async () => {
    await signIn();
    server.use(
      http.get(
        '*/api/interop-editors/info',
        () =>
          new HttpResponse('<!doctype html><html><body><div id="root"></div></body></html>', {
            status: 200,
            headers: { 'Content-Type': 'text/html' },
          }),
      ),
    );
    const e = await sessionFetch('/api/interop-editors/info').catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect((e as ApiError).summary).toMatch(/did not answer in JSON/);
  });

  // IRIS 2026.3, 30 December 2026: a host stopped, then started.
  const line = (time: string, text: string) => `\r\n05:37:37.${time}:Ens.Director: ${text}`;
  const updating = "Production 'Aperture.Lab.Production' updating... (UpdateTimeout:10s, Force flag:0)";
  const stopped = "ConfigItem 'Lab.Slow' (Aperture.Lab.SlowOperation) stopped in job 962";
  const updated = "Production 'Aperture.Lab.Production' updated.";
  const answering = (body: string, status = 200) =>
    server.use(http.post('*/api/interop-editors/state', () => new HttpResponse(body, { status })));
  const change = () => sessionFetch('/api/interop-editors/state', { method: 'POST' });

  it.each([
    ['stop', line('155', updating) + line('158', stopped) + line('158', updated)],
    ['start', line('183', updating) + line('188', updated)],
  ])('reads the JSON behind the lines of Ens.Director: %s', async (_, lines) => {
    await signIn();
    answering(`${lines}{"Success":1}`);
    await expect(change()).resolves.toEqual({ Success: 1 });
    answering(`${lines}{"summary":"Item Lab.Slow is not running.","errors":[]}`, 400);
    await expect(change()).rejects.toThrow('Item Lab.Slow is not running.');
  });

  it('reads a megabyte in a moment, whatever stands in it', async () => {
    await signIn();
    const started = performance.now();
    for (const body of [
      `${line('155', '{"'.repeat(500_000))}\n`,
      line('155', 'x').repeat(20_000),
      '\r\n'.repeat(500_000),
    ]) {
      answering(body);
      await expect(change()).rejects.toThrow(/did not answer in JSON/);
    }
    answering(`${line('155', updating)}{"Text":"${'x'.repeat(1_000_000)}"}`);
    await expect(change()).resolves.toMatchObject({ Text: expect.any(String) as string });
    expect(performance.now() - started).toBeLessThan(5_000);
  });

  it.each([
    ['a page of its own', '<!doctype html><html><body>Sign in</body></html>'],
    ['a page that ends in the same JSON', '<!doctype html><p>05:37:37.155:Ens.Director: x</p>{"Success":1}'],
    ['other lines before the JSON', '\r\n05:37:37.155 proxy: retried\r\n{"Success":1}'],
    [
      'a line of its own between them',
      `${line('155', updating)}\r\nproxy: retried${line('158', updated)}{"Success":1}`,
    ],
    ['the lines without an answer', line('155', updating) + line('158', updated)],
  ])('still says that a write did not reach IRIS when a proxy answers: %s', async (_, body) => {
    await signIn();
    answering(body);
    await expect(change()).rejects.toThrow(/did not answer in JSON, so it did not reach IRIS/);
  });
});
