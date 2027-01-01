import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { http, HttpResponse } from 'msw';
import { runSql } from '../atelier';
import { basicCredentials } from '../base';
import { api, call, resetClients } from '../client';
import { fetchCapability, fetchEndpoint } from '../fhir';
import { fetchProduction } from '../interop';
import { logsRequest } from '../logs';
import { fetchRoutes } from '../mgmnt';
import { sessionFetch } from '../sessionFetch';
import { server } from '@/mocks/node';
import { resetDb } from '@/mocks/db';
import { resetSql } from '@/mocks/sql';
import { instanceUrl, LEADS_OUT, leadsOut } from '@/lib/leadsOut';
import { NotSentError } from '@/lib/errors';
import { queryClient } from '@/query';
import { useActivity } from '@/stores/activity';
import { useAtelierAuth } from '@/stores/atelierAuth';
import { useMgmntAuth } from '@/stores/mgmntAuth';
import { useSession } from '@/stores/session';

/** What a link can put where a name belongs: each leads a proxy that decodes it, or the browser itself, out. */
const CRAFTED = [
  '..',
  '../../../iris-b/api/x',
  'x/../../../../iris-b',
  '..\\..\\iris-b',
  '%2e%2e/iris-b',
  '..%2F..%2Firis-b',
  '%252e%252e%252firis-b',
  '..;v=1/iris-b',
  './x',
];
/** Names with dots, slashes and percent signs that lead nowhere. */
const FINE = ['My.Production', 'a..b', '..a', 'x..', '...', 'Lab/Sub.v1..2', 'a?b', '%SYS', '50%'];

describe('a name that leads a request out of its API', () => {
  const sent: string[] = [];
  const note = ({ request }: { request: Request }) => void sent.push(new URL(request.url).pathname);

  beforeEach(async () => {
    resetDb();
    resetClients();
    resetSql();
    useAtelierAuth.getState().clear();
    useActivity.getState().clear();
    await useSession.getState().login({
      connectionId: 't',
      baseUrl: 'http://proxy.test/iris-a',
      username: '_SYSTEM',
      password: 'SYS',
      auth: 'basic',
    });
    await useSession.getState().loadInfo();
    useMgmntAuth.getState().set(basicCredentials('_SYSTEM', 'SYS'));
    sent.length = 0;
    server.events.on('request:start', note);
  });
  afterEach(() => server.events.removeListener('request:start', note));

  /** In an address that the instance gives nothing is encoded but the percent sign. */
  const raw = (name: string) => name.replace(/%/g, '%25');
  const ways: [string, (name: string) => Promise<unknown>][] = [
    ['productions, the namespace', (n) => fetchProduction(n, 'Lab.Production')],
    ['productions, the production', (n) => fetchProduction('USER', n)],
    ['FHIR servers', (n) => fetchEndpoint('USER', n)],
    ["a FHIR server's own address", (n) => fetchCapability(`/csp/healthshare/${raw(n)}/fhir/r4`)],
    ['SQL', (n) => runSql(n, 'SELECT 1')],
    ['SQL that changes data', (n) => runSql(n, 'DELETE FROM Sample.Person')],
    ['the logs', (n) => logsRequest(`/logs/${encodeURIComponent(n)}`)],
    ["a REST service's description", (n) => fetchRoutes(`/api/mgmnt/v2/${raw(n)}/x`)],
    [
      'the SysAdmin API',
      (n) => call(api().GET('/v2/namespaces/{name}' as never, { params: { path: { name: n } } } as never)),
    ],
    ['the Explorer', (n) => call(api().GET(`/v2/namespaces/${encodeURIComponent(n)}` as never))],
  ];

  it.each(ways)('sends nothing, and says so: %s', async (_, request) => {
    for (const name of CRAFTED) await expect(request(name), name).rejects.toThrow(LEADS_OUT);
    expect(sent).toEqual([]);
    expect(useActivity.getState().entries).toEqual([]);
  });

  it.each(ways)('sends every other name as it is: %s', async (_, request) => {
    server.use(http.all('http://proxy.test/*', () => new HttpResponse(null, { status: 404 })));
    for (const name of FINE) {
      sent.length = 0;
      await request(name).catch((e: unknown) => expect(String(e), name).not.toContain(LEADS_OUT));
      expect(sent.length, name).toBeGreaterThan(0);
      for (const path of sent) expect(path, name).toMatch(/^\/iris-a\/(api|csp)\//);
    }
  });

  it('follows no link of a description that a browser would resolve to another place', async () => {
    for (const link of [
      '/api/mgmnt/../../x',
      '/api/mgmnt/.\t./.\n./x',
      '/api/mgmnt/v2/..?x=1',
      '/api/mgmnt/v2/..#x',
    ])
      await expect(fetchRoutes(link), link).rejects.toThrow(LEADS_OUT);
    expect(sent).toEqual([]);
  });

  it('is not tried again, and leaves queries alone', async () => {
    const e = await sessionFetch('/api/interop-editors/..%2Fx').catch((x: unknown) => x);
    expect(e).toBeInstanceOf(NotSentError);
    const retry = queryClient.getDefaultOptions().queries?.retry as (n: number, e: unknown) => boolean;
    expect(retry(0, e)).toBe(false);
    expect(instanceUrl('http://iris.test/', '/api/x?file=../y#/../z')).toBe(
      'http://iris.test/api/x?file=../y#/../z',
    );
    expect(['..', '%2E.', 'a/..', '..;x', '..%3Bx', '..?x', '..#x'].filter((s) => !leadsOut(s))).toEqual([]);
  });

  it('refuses what is too long, or encoded too often, to be sure, and at once', () => {
    const times = (n: number, text: string) => text.replace(/%/g, `%${'25'.repeat(n)}`);
    // One layer of encoding per round, and a name that is checked to its end.
    for (const n of [0, 1, 4]) {
      expect(leadsOut(times(n, 'x%2F..%2Fy')), String(n)).toBe(true);
      expect(leadsOut(times(n, 'My%2FProduction')), String(n)).toBe(false);
    }
    const started = performance.now();
    expect(leadsOut(times(50, 'My%2FProduction'))).toBe(true);
    expect(leadsOut(`%${'25'.repeat(100_000)}`)).toBe(true);
    expect(leadsOut('a'.repeat(1_000_000))).toBe(true);
    expect(performance.now() - started).toBeLessThan(500);
    // As long as a name can be: 255 characters of four bytes, each byte as "%25xx".
    expect(leadsOut(encodeURIComponent(encodeURIComponent('\u{1F600}'.repeat(255))))).toBe(false);
  });
});
