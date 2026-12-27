/**
 * The mock refuses the bodies IRIS refuses, from the record of a real server
 * (src/mocks/write-contract.json). The first cases are the forms of 1.7.3 that IRIS 2026.2 refused
 * while the mock let them through.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import spec from '@/api/spec-index.json';
import { resetClients } from '@/api/client';
import { NEW_TASK, newTaskBody, tomorrow } from '@/features/tasks/newTask';
import { documentedPath } from '@/lib/quirks';
import { resetDb } from '@/mocks/db';
import { writeOperations } from '@/mocks/writeContract';
import { useSession } from '@/stores/session';

const BASE = 'http://iris.test';

async function send(method: string, path: string, body?: unknown) {
  const res = await fetch(`${BASE}/api/admin${path}`, {
    method,
    headers: {
      Authorization: useSession.getState().authorizationHeader() ?? '',
      Accept: 'application/json',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json()) as { status?: { summary?: string } };
  return { status: res.status, summary: json.status?.summary ?? '' };
}

describe('the write contract of a real IRIS, in the mock', () => {
  beforeEach(async () => {
    resetDb();
    resetClients();
    await useSession
      .getState()
      .login({ connectionId: 't', baseUrl: BASE, username: '_SYSTEM', password: 'SYS' });
  });

  it('knows every write of the API', () => {
    const missing = spec.operations
      .filter((op) => op.method !== 'GET' && op.path.startsWith('/v2/'))
      .filter((op) => {
        const served = Object.keys(writeOperations).some((key) => {
          const [method, path] = key.split(' ');
          return method === op.method && (path === op.path || documentedPath(method, path) === op.path);
        });
        return !served;
      })
      .map((op) => op.id);
    expect(missing).toEqual([]);
  });

  it.each([
    [
      'a user with the name in the body too',
      'POST',
      '/v2/security/user?name=Probe',
      { Name: 'Probe', Password: 'x' },
      400,
      /Field 'Name' was not expected/,
    ],
    [
      'a task with the fields of the short form only',
      'POST',
      '/v2/task',
      { Name: 'Probe', NameSpace: 'USER', TaskClass: '%SYS.Task.PurgeTaskHistory' },
      400,
      /Field 'RunAsUser' is required/,
    ],
    [
      'a routine mapping with a type',
      'PUT',
      '/v2/namespace/routine-mapping?namespace=USER&name=Probe*',
      { Database: 'USER', Type: 'ALL' },
      400,
      /Field 'Type' was not expected/,
    ],
    [
      'a truncation without its target size',
      'POST',
      '/v2/database-dir/truncate?dir=/usr/irissys/mgr/user/',
      {},
      400,
      /Field 'TargetSize' is required/,
    ],
    [
      'an expansion into a new volume without the size',
      'POST',
      '/v2/database-dir/expand-volume?dir=/usr/irissys/mgr/user/',
      {},
      400,
      /Field 'InitialSize' is required/,
    ],
    [
      'the count of an audit event cleared without a body',
      'POST',
      '/v2/security/audit/event/clear-count?source=%25System&type=%25System&name=Start',
      undefined,
      415,
      /content type to be application\/json/,
    ],
  ] as const)('refuses %s', async (_name, method, path, body, status, text) => {
    const answer = await send(method, path, body);
    expect(answer.summary).toMatch(text);
    expect(answer.status).toBe(status);
  });

  it('takes the task the form sends, with every field IRIS requires and no other', async () => {
    const body = newTaskBody({
      ...NEW_TASK,
      Name: 'Probe',
      TaskClass: '%SYS.Task.PurgeTaskHistory',
      StartDate: tomorrow(),
    });
    const fields = writeOperations['POST /v2/task'].fields!;
    const required = Object.keys(fields).filter((f) => fields[f].required);
    expect(required.filter((f) => !(f in body))).toEqual([]);
    expect(Object.keys(body).filter((f) => !(f in fields))).toEqual([]);
    expect((await send('POST', '/v2/task', body)).status).toBeLessThan(300);
  });
});
