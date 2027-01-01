import createClient, { type Client, type Middleware } from 'openapi-fetch';
import type { paths } from './schema';
import { useSession } from '@/stores/session';
import { jobIdFromLocation, useJobs } from '@/stores/jobs';
import { useActivity } from '@/stores/activity';
import { useHealth } from '@/stores/health';
import { useReadOnly } from '@/stores/readOnly';
import { currentSignIn, type SignIn } from '@/stores/signIn';
import { ApiError, NotSentError, normalizeErrors, SignedOutError } from '@/lib/errors';
import { LEADS_OUT, leadsOut } from '@/lib/leadsOut';
import { API_PREFIX } from './base';
import { allowedWhenReadOnly, READ_ONLY_REFUSAL } from './readOnly';
import { authorizationFor, renewedAuthorization } from './sessionAuth';

export { API_PREFIX };

/**
 * Client-side metadata travels on the request as `x-aperture-*` headers so call sites
 * stay simple; the middleware reads and strips them before dispatch, so they never reach
 * the server and never turn a simple request into a CORS preflight.
 */
/** Set these request headers to give a 202 job a friendly name/subject in the Job Center. */
export const JOB_NAME_HEADER = 'x-aperture-job';
export const JOB_SUBJECT_HEADER = 'x-aperture-subject';
/** Keep a 202 out of the Job Center (metric lookups, explorer polls). */
export const SILENT_HEADER = 'x-aperture-silent';

interface Inflight {
  /** What it belongs to: neither it nor its answer outlives that. */
  signIn: SignIn;
  /** Set for a change: takes it off the sign-in's list of unanswered ones. */
  answered?: () => void;
  /** Buffered body for the one retry after a JWT refresh (JWT sessions only). */
  body?: string;
  startedAt: number;
  jobName: string | null;
  jobSubject: string | null;
  silent: boolean;
}

/** Per-request bookkeeping keyed by openapi-fetch's request id. */
const inflight = new Map<string, Inflight>();

/** Test hook: number of requests the middleware is still tracking. */
export function inflightSize(): number {
  return inflight.size;
}

function relativePath(request: Request): { path: string; query: string } {
  const url = new URL(request.url, 'http://placeholder.local');
  const i = url.pathname.indexOf(API_PREFIX);
  return {
    path: i >= 0 ? url.pathname.slice(i + API_PREFIX.length) : url.pathname,
    query: url.search.replace(/^\?/, ''),
  };
}

function defaultJobName(request: Request): string {
  return `${request.method} ${relativePath(request).path}`;
}

/**
 * Task id of a 202 response: the Location header, or the GUID in the body (some
 * deployments do not expose the header). Pass the parsed body when the stream has
 * already been consumed; otherwise the response is cloned and parsed here.
 */
export async function jobIdFromResponse(response: Response, parsedBody?: unknown): Promise<string | null> {
  const fromHeader = jobIdFromLocation(response.headers.get('Location'));
  if (fromHeader) return fromHeader;
  const guidOf = (body: unknown) => (body as { result?: { GUID?: string } } | null)?.result?.GUID ?? null;
  if (parsedBody !== undefined) return guidOf(parsedBody);
  if (response.bodyUsed) return null;
  try {
    return guidOf(await response.clone().json());
  } catch {
    return null;
  }
}

/**
 * What a reverse proxy or the Web Gateway answers when the instance behind it does not:
 * the request reached the proxy, not IRIS, so the instance counts as unreachable.
 */
const GATEWAY_DOWN = new Set([502, 503, 504]);

/** What an answer of this status says about reachability (also for the other applications, `sessionFetch`). */
export function noteReachability(status: number): void {
  if (GATEWAY_DOWN.has(status))
    useHealth.getState().markFail(`HTTP ${status}: the gateway in front of the instance got no answer`);
  else useHealth.getState().markOk();
}

/**
 * Everything that has to happen once the *final* response of a request is known:
 * reachability, Job Center registration of a 202, and the activity record of a write.
 * Runs for the normal response and for the retry after a token refresh alike.
 */
async function finalize(
  request: Request,
  response: Response,
  entry: Inflight | undefined,
  signIn: SignIn,
): Promise<void> {
  signIn.check();
  noteReachability(response.status);

  // Long-running operations: the API queues a task and tells us where to poll.
  let jobId: string | null = null;
  if (response.status === 202) {
    jobId = await signIn.wait(jobIdFromResponse(response));
    signIn.check();
    if (jobId && !entry?.silent) {
      useJobs.getState().track({
        id: jobId,
        name: entry?.jobName ?? defaultJobName(request),
        subject: entry?.jobSubject ?? undefined,
        path: relativePath(request).path,
      });
    }
  }

  // Session history: every change the portal sent, with the server's verdict.
  if (request.method !== 'GET' && request.method !== 'HEAD' && !entry?.silent) {
    let summary = '';
    try {
      const body = (await response.clone().json()) as unknown;
      const n = normalizeErrors(body);
      summary = n.summary || n.errors[0] || '';
    } catch {
      /* no JSON body */
    }
    signIn.check();
    const { path, query } = relativePath(request);
    useActivity.getState().record({
      at: Date.now(),
      method: request.method,
      path,
      query,
      status: response.status,
      ok: response.ok,
      summary,
      durationMs: entry ? Date.now() - entry.startedAt : 0,
      jobId,
    });
  }
}

const middleware: Middleware = {
  async onRequest({ request, id, schemaPath, params }) {
    const signIn = currentSignIn();
    signIn.check();
    // Not `request.url`: the browser has already taken a ".." out of that, and the segment before it.
    if ([schemaPath, ...Object.values(params.path ?? {})].some((part) => leadsOut(String(part))))
      throw new NotSentError(LEADS_OUT, relativePath(request).path);
    // A read-only tab sends nothing that changes the instance (sign-in and sign-out do not come here).
    if (useReadOnly.getState().readOnly) {
      const { path } = relativePath(request);
      const query = new URL(request.url, 'http://placeholder.local').searchParams;
      const taskPath = (task: string) => useJobs.getState().jobs[task]?.path;
      if (!allowedWhenReadOnly(request.method, path, query, taskPath))
        throw new NotSentError(READ_ONLY_REFUSAL, path);
    }

    const auth = await authorizationFor(signIn);
    if (auth && !request.headers.has('Authorization')) request.headers.set('Authorization', auth);
    if (!request.headers.has('Accept')) request.headers.set('Accept', 'application/json');

    const entry: Inflight = {
      signIn,
      startedAt: Date.now(),
      jobName: request.headers.get(JOB_NAME_HEADER),
      jobSubject: request.headers.get(JOB_SUBJECT_HEADER),
      silent: request.headers.has(SILENT_HEADER),
    };
    request.headers.delete(JOB_NAME_HEADER);
    request.headers.delete(JOB_SUBJECT_HEADER);
    request.headers.delete(SILENT_HEADER);

    const read = request.method === 'GET' || request.method === 'HEAD';
    // Only JWT sessions can retry after a refresh, so only they need the body buffered.
    if (useSession.getState().mode === 'jwt' && !read) {
      try {
        entry.body = await request.clone().text();
      } catch {
        /* body not readable; a retry will be sent without it */
      }
      signIn.check();
    }
    if (!read && !entry.silent) entry.answered = signIn.sending(request.method, request.url);
    inflight.set(id, entry);
    // A read is broken off when the sign-in ends; a change that has been sent is not (stores/signIn.ts).
    return read ? new Request(request, { signal: signIn.signal }) : request;
  },

  async onResponse({ request, response, id }) {
    const entry = inflight.get(id);
    inflight.delete(id);
    entry?.answered?.();
    const signIn = entry?.signIn ?? currentSignIn();
    // The answer to a change that was under way at the sign-out: nobody is there to take it.
    signIn.check();

    if (response.status === 401) {
      // A 401 still proves the instance is reachable.
      useHealth.getState().markOk();
      const session = useSession.getState();
      if (session.status !== 'authenticated') return response;
      const auth = await renewedAuthorization(signIn, request.headers.get('Authorization'));
      if (auth) {
        const headers = new Headers(request.headers);
        headers.set('Authorization', auth);
        const retried = await signIn.fetch(request.url, {
          method: request.method,
          headers,
          body: entry?.body,
          credentials: 'omit',
        });
        signIn.check();
        // Refused again with the newest token: IRIS has ended the session (a refresh token used
        // twice revokes all of its tokens), so sign out now rather than at the next request.
        if (retried.status === 401 && auth === useSession.getState().authorizationHeader()) {
          void useSession
            .getState()
            .logout({ reason: 'Your session expired. Please sign in again.', remote: false });
          return retried;
        }
        await finalize(request, retried, entry, signIn);
        return retried;
      }
      // Refresh impossible or refused: the session is over on the instance too.
      void session.logout({ reason: 'Your session expired. Please sign in again.', remote: false });
      return response;
    }

    await finalize(request, response, entry, signIn);
    return response;
  },

  onError({ id }) {
    // Network failure: nothing to finalize, but the buffered body must not leak.
    const entry = inflight.get(id);
    inflight.delete(id);
    entry?.answered?.();
    // A read the sign-out broke off has not failed.
    if (entry?.signIn.over) return new SignedOutError();
  },
};

const clients = new Map<string, Client<paths>>();

/**
 * Typed client for the current connection. Path/param/body/response types come
 * straight from `mainspec_v2.json` via openapi-typescript.
 */
export function api(): Client<paths> {
  const base = useSession.getState().apiBase();
  let client = clients.get(base);
  if (!client) {
    client = createClient<paths>({ baseUrl: base, credentials: 'omit' });
    client.use(middleware);
    clients.set(base, client);
  }
  return client;
}

/** Test hook: forget cached clients (e.g. after changing the base URL). */
export function resetClients() {
  clients.clear();
  inflight.clear();
}

interface Envelope {
  status?: { Errors?: string[]; summary?: string };
  console?: string[];
}

interface FetchLike<D, E> {
  data?: D;
  error?: E;
  response: Response;
}

function toApiError(response: Response, error: unknown, method: string): ApiError {
  const n = normalizeErrors(error);
  return new ApiError({
    status: response.status,
    url: response.url,
    method,
    errors: n.errors,
    summary: n.summary,
    console: n.console,
  });
}

/**
 * Await an openapi-fetch call and turn HTTP errors into `ApiError`.
 * Returns the parsed envelope and the raw response (for headers such as `Location`).
 */
export async function call<D, E>(
  promise: Promise<FetchLike<D, E>>,
  method = 'GET',
): Promise<{ data: D; response: Response }> {
  // The request started in this same tick, so it belongs to this sign-in too.
  const signIn = currentSignIn();
  let res: FetchLike<D, E>;
  try {
    res = await signIn.wait(promise);
  } catch (e) {
    signIn.check();
    if (e instanceof NotSentError) throw new ApiError({ status: 0, url: e.path, method, summary: e.message });
    const message = e instanceof Error ? e.message : 'Network error';
    useHealth.getState().markFail(message);
    throw new ApiError({ status: 0, url: '', method, summary: `Cannot reach the server: ${message}` });
  }
  if (!res.response.ok) throw toApiError(res.response, res.error, method);
  return { data: res.data as D, response: res.response };
}

type ResultOf<D> = D extends { result?: infer R } ? NonNullable<R> : never;

/** Like `call`, but returns only the `result` payload of the standard envelope. */
export async function result<D, E>(promise: Promise<FetchLike<D, E>>, method = 'GET'): Promise<ResultOf<D>> {
  const { data } = await call(promise, method);
  return ((data as { result?: unknown } | undefined)?.result ?? undefined) as ResultOf<D>;
}

/** For write operations: returns the full envelope (status summary + console lines). */
export async function envelope<D, E>(
  promise: Promise<FetchLike<D, E>>,
  method = 'POST',
): Promise<{ data: D; response: Response; console: string[]; summary: string }> {
  const { data, response } = await call(promise, method);
  const env = (data ?? {}) as Envelope;
  return { data, response, console: env.console ?? [], summary: env.status?.summary ?? '' };
}
