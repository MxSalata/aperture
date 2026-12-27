import { http, type HttpResponseResolver, type PathParams } from 'msw';
import { authenticate, holds, type MockAccount } from './auth';
import { findIndexedOperation } from '@/lib/specIndex';
import { startAsyncTask } from './async';
import { accepted, forbidden, unauthorized } from './util';
import { refuseBody } from './writeContract';

export type SecuredResolver = (ctx: {
  account: MockAccount;
  request: Request;
  params: PathParams;
}) => Response | Promise<Response>;

/** Authenticate the caller and enforce the `%Admin_*` resources the spec requires. */
export function secured(resources: string[], resolver: SecuredResolver): HttpResponseResolver {
  return async ({ request, params }) => {
    const account = authenticate(request);
    if (!account) return unauthorized();
    if (!holds(account, resources)) return forbidden(resources.join(' or '));
    return resolver({ account, request, params });
  };
}

type Method = 'get' | 'post' | 'put' | 'delete';

/** The reads by path: whether an object exists is what its own GET says. */
const reads = new Map<string, SecuredResolver>();

/**
 * `route('get', '/v2/databases', ['%Admin_Manage:U'], fn)` registers an MSW handler for any origin +
 * /api/admin + path. A write reaches `fn` only with a body the real IRIS accepts (writeContract.ts),
 * and is refused after the privileges, as IRIS does. An operation IRIS queues answers 202.
 */
export function route(method: Method, path: string, resources: string[], resolver: SecuredResolver) {
  if (method === 'get') reads.set(path, resolver);
  const queues = !!findIndexedOperation(method.toUpperCase(), path)?.async;
  return http[method](
    `*/api/admin${path}`,
    secured(resources, async (ctx) => {
      const exists = async () => {
        const read = reads.get(path);
        return !!read && (await read({ ...ctx, request: new Request(ctx.request.url) })).status !== 404;
      };
      const refused = await refuseBody(method, path, ctx.request, exists);
      if (refused) return refused;
      const answer = await resolver(ctx);
      return queues && answer.status === 200 ? queued(answer, `POST ${path}`, ctx) : answer;
    }),
  );
}

/** IRIS queues the operation: what the handler did and said becomes a task, answered with 202. */
async function queued(
  answer: Response,
  name: string,
  { account, request }: { account: MockAccount; request: Request },
) {
  const { status, console, result } = (await answer.json()) as {
    status: { summary: string };
    console: string[];
    result: unknown;
  };
  const id = startAsyncTask({
    name,
    owner: account.username,
    console: [...console, status.summary].filter(Boolean),
    result,
    tickMs: 300,
  });
  return accepted(id, apiBasePath(request));
}

export const MANAGE = ['%Admin_Manage:U'];
export const OPERATE = ['%Admin_Operate:U'];
export const SECURE = ['%Admin_Secure:U'];
export const MANAGE_OR_OPERATE = ['%Admin_Manage:U', '%Admin_Operate:U'];
export const OPERATE_OR_TASK = ['%Admin_Operate:U', '%Admin_Task:U'];
export const TASK = ['%Admin_Task:U'];
export const JOURNAL = ['%Admin_Manage:U', '%Admin_Journal:U'];

export function apiBasePath(request: Request): string {
  const url = new URL(request.url);
  const i = url.pathname.indexOf('/api/admin');
  return url.pathname.slice(0, i + '/api/admin'.length);
}
