import { beforeEach, describe, expect, it } from 'vitest';
import { http, HttpResponse } from 'msw';
import { server } from '@/mocks/node';
import { needsLabel, runHealthCheck } from '../runner';
import { reportToJson, reportToMarkdown } from '../export';
import { resetClients } from '@/api/client';
import { resetDb } from '@/mocks/db';
import { useSession } from '@/stores/session';
import { useMgmntAuth } from '@/stores/mgmntAuth';

const signIn = (username: string) =>
  useSession
    .getState()
    .login({ connectionId: 't', baseUrl: 'http://iris.test', username, password: 'SYS', auth: 'basic' });

describe('the health check runner', () => {
  beforeEach(() => {
    resetDb();
    resetClients();
    useMgmntAuth.getState().clear();
  });

  it('runs every check for an administrator, finds what the demo seeds, and reads the log', async () => {
    await signIn('_SYSTEM');
    const report = await runHealthCheck({
      info: useSession.getState().info,
      account: '_SYSTEM',
      logsReady: true,
    });
    expect(report.notChecked).toBe(0);
    expect(report.results.every((r) => r.status === 'ok' || r.status === 'findings')).toBe(true);
    const ids = report.findings.map((f) => f.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'unknown-user:enabled',
        'auditing:Login',
        'auditing:sql',
        'services:%Service_Terminal',
        'web-apps:/csp/legacy:namespace',
        'journal-freeze:off',
        'certificates:MirrorMemberCert',
        'alerts:serious',
      ]),
    );
    expect(ids.some((id) => id.startsWith('tasks:') && id.endsWith(':error'))).toBe(true);
    // The demo's suspended task, which its task list, like IRIS's, reports as active.
    expect(ids).toContain('tasks:7:suspended');
    expect(ids).not.toContain('tasks:states-unread');
    expect(ids.some((id) => id.startsWith('disk-space:'))).toBe(true);
    expect(ids.some((id) => id.startsWith('messages-log:'))).toBe(true);
    // Highest severity first; the counts add up.
    const order = { critical: 0, warning: 1, advice: 2 };
    for (let i = 1; i < report.findings.length; i++)
      expect(order[report.findings[i - 1].severity]).toBeLessThanOrEqual(order[report.findings[i].severity]);
    expect(report.counts.critical + report.counts.warning + report.counts.advice).toBe(
      report.findings.length,
    );
    for (const f of report.findings) {
      expect(f.evidence.source).toMatch(/^GET /);
      expect(f.evidence.fields.length).toBeGreaterThan(0);
      expect(f.meaning.length).toBeGreaterThan(20);
      expect(f.action.length).toBeGreaterThan(20);
    }
    const md = reportToMarkdown(report, 'Demo instance');
    expect(md).toMatch(/^# Health check: Demo instance/);
    expect(md).toContain('## Findings');
    expect(md).toContain('UnknownUser is enabled');
    expect(md).toContain('## Checks');
    expect(JSON.parse(reportToJson(report, 'Demo instance')).findings.length).toBe(report.findings.length);
  });

  it('says what an operator may not read instead of skipping it, and what the log check waits for', async () => {
    await signIn('operator');
    const report = await runHealthCheck({
      info: useSession.getState().info,
      account: 'operator',
      logsReady: false,
    });
    const notChecked = report.results.filter((r) => r.status === 'not-checked');
    expect(notChecked.map((r) => r.check)).toEqual(
      expect.arrayContaining([
        'unknown-user',
        'auditing',
        'services',
        'web-apps',
        'certificates',
        'disk-space',
        'databases',
        'messages-log',
      ]),
    );
    expect(notChecked.find((r) => r.check === 'certificates')?.needs).toBe('%Admin_Secure');
    expect(notChecked.find((r) => r.check === 'disk-space')?.needs).toBe('%Admin_Manage');
    expect(notChecked.find((r) => r.check === 'messages-log')?.needs).toMatch(/password/);
    // What the operator may read still runs.
    expect(report.results.find((r) => r.check === 'alerts')?.status).toMatch(/ok|findings/);
    expect(report.notChecked).toBe(notChecked.length);
    expect(reportToMarkdown(report, 'x')).toContain('not checked: needs %Admin_Secure');
  });

  it('leaves the log check to accounts holding %Admin_Operate, without a request IRIS would refuse', async () => {
    await signIn('auditor');
    let requests = 0;
    server.use(
      http.all('*/api/aperture/*', () => {
        requests++;
        return new HttpResponse(null, { status: 401 });
      }),
    );
    const report = await runHealthCheck({
      info: useSession.getState().info,
      account: 'auditor',
      logsReady: true,
    });
    const log = report.results.find((r) => r.check === 'messages-log');
    expect(log?.status).toBe('not-checked');
    expect(log?.needs).toBe('%Admin_Operate');
    expect(requests).toBe(0);
  });

  it('says when the state of tasks could not be read rather than taking them for active', async () => {
    await signIn('_SYSTEM');
    server.use(
      http.get('*/api/admin/v2/task/info', () =>
        HttpResponse.json({ status: { errors: [], summary: '' }, console: [], result: {} }, { status: 403 }),
      ),
    );
    const report = await runHealthCheck({
      info: useSession.getState().info,
      account: '_SYSTEM',
      logsReady: false,
    });
    const ids = report.findings.map((f) => f.id);
    expect(ids).toContain('tasks:states-unread');
    expect(ids.some((id) => id.endsWith(':suspended'))).toBe(false);
    const unread = report.findings.find((f) => f.id === 'tasks:states-unread')!;
    expect(unread.title).toMatch(/^The state of \d+ of \d+ tasks could not be read$/);
    expect(unread.evidence.source).toBe('GET /v2/task/info');
  });

  it('names the resources the way the badges do', () => {
    expect(needsLabel(['%Admin_Secure:U'])).toBe('%Admin_Secure');
    expect(needsLabel(['%Admin_Task:U', '%Admin_Operate:U'])).toBe('%Admin_Task or %Admin_Operate');
  });

  it('finds a database that is dismounted, and one that is read-only, in what IRIS lists', async () => {
    await signIn('_SYSTEM');
    // IRIS 2026.2, 30 December 2026: a dismounted database, a read-only one and a library of its own. The list has
    // no `Mounted` and no `ReadOnly`; only the answer for a single database has them.
    // Beside them a database of another server at the dismounted one's path. `Mirrored` true is by the API's
    // specification: the licence at hand allows no mirror.
    const row = (dir: string, Status: string, Mirrored = false) => ({
      Directory: `/usr/irissys/mgr/${dir}/`,
      MaxSize: 'Unlimited',
      Size: 11,
      Status,
      Resource: '%DB_%DEFAULT',
      Encrypted: false,
      EncryptionKeyID: '',
      EncryptionVersion: '0',
      Mirrored,
      SFN: 9,
    });
    server.use(
      http.get('*/api/admin/v2/databases', () =>
        HttpResponse.json({
          result: [
            ...['ENSLIB', 'N2LAB', 'N2MIR', 'N2RO', 'USER'].map((Name) => ({
              Name,
              Directory: `/usr/irissys/mgr/${Name.toLowerCase()}/`,
              Server: '',
            })),
            { Name: 'FAR', Directory: '/usr/irissys/mgr/n2lab/', Server: 'ECP1' },
          ],
        }),
      ),
      http.get('*/api/admin/v2/database-dirs', () =>
        HttpResponse.json({
          result: [
            row('enslib', 'Mounted/R'),
            row('n2lab', 'Dismounted'),
            row('n2mir', 'Mounted/R', true),
            row('n2ro', 'Mounted/R'),
            row('user', 'Mounted/RW'),
          ],
        }),
      ),
    );
    const report = await runHealthCheck({
      info: useSession.getState().info,
      account: '_SYSTEM',
      logsReady: true,
    });
    expect(
      report.findings.filter((f) => f.id.startsWith('databases:')).map((f) => [f.id, f.severity]),
    ).toEqual([
      ['databases:N2LAB:mounted', 'critical'],
      ['databases:N2RO:read-only', 'warning'],
    ]);
  });
});
