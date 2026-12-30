import { useSession } from '@/stores/session';
import { useMgmntAuth } from '@/stores/mgmntAuth';
import { currentSignIn } from '@/stores/signIn';
import { ApiError } from '@/lib/errors';
import { instanceUrl } from '@/lib/leadsOut';
import { mgmntCredentials } from './mgmnt';
import { canUse } from './privileges';
import { logsRefusal } from '@/stores/logsRefusal';

/**
 * Aperture's own log reader, `/api/aperture` (ipm/cls/Aperture/API.cls, created by the IPM
 * package): the one thing the SysAdmin API has no route for. Read-only, bounded windows of
 * messages.log, alerts.log, SystemMonitor.log and their rotations, read by Embedded Python on the
 * instance. Like /api/mgmnt its web application takes a password only, so a Basic session's
 * credentials are sent and a JWT session gives the password once (`stores/mgmntAuth.ts`).
 */
export const LOGS_PREFIX = '/api/aperture';

export interface LogSource {
  /** The file name; what `readLogWindow` takes. */
  id: string;
  kind: 'messages' | 'alerts' | 'monitor' | string;
  path: string;
  size: number;
  /** Instance wall-clock time, "YYYY-MM-DD HH:MM:SS". */
  modified: string;
  /** The live file, as opposed to a rotation. */
  current: boolean;
}

export interface LogWindow {
  size: number;
  /** Byte offset of the first whole line; pass it as `before` for the window preceding this one. */
  start: number;
  end: number;
  lines: string[];
  /** Byte offset of each line's start (reader 1.1.0 and later); what names an entry to /logs/similar. */
  offsets?: number[];
  hasMore: boolean;
}

/**
 * The byte offset of every line of a window: the reader's own when it sent them, otherwise
 * counted from `start` over the UTF-8 bytes (exact unless the file has CR LF line endings).
 */
export function lineOffsets(w: LogWindow): number[] {
  if (w.offsets && w.offsets.length === w.lines.length) return w.offsets;
  const encoder = new TextEncoder();
  const out: number[] = [];
  let position = w.start;
  for (const line of w.lines) {
    out.push(position);
    position += encoder.encode(line).length + 1;
  }
  return out;
}

/** The web application answers 404 on an instance without the package: not an error of the file. */
export const LOG_READER_MISSING =
  'The log reader is not installed on this instance: /api/aperture is the web application the iris-aperture IPM package creates (zpm "install iris-aperture", or the Docker image). Everything else works without it.';

/** What an account without the web application's resource is told; IRIS itself answers 401. */
export const LOG_READER_FORBIDDEN =
  'Reading the logs needs %Admin_Operate:USE, which this account does not hold.';

/** What a session with an escalation role is told when the account's own sign-in is refused. */
export const LOG_READER_ESCALATED =
  "The instance refused this account's own sign-in for /api/aperture. A password signs in without the escalation role, so the account itself needs %Admin_Operate:USE (or the password is wrong).";

/**
 * A request to the reader, GET unless said otherwise (POST /logs/index refreshes the wording index).
 * /api/aperture's web application requires %Admin_Operate, and IRIS refuses an account without it
 * with a 401, as if the password were wrong (and audits a LoginFailure), so such an account is
 * answered here without a request.
 */
export async function logsRequest<T>(path: string, method: 'GET' | 'POST' = 'GET'): Promise<T> {
  const signIn = currentSignIn();
  signIn.check();
  const { baseUrl, info } = useSession.getState();
  const url = instanceUrl(baseUrl, `${LOGS_PREFIX}${path}`);
  if (!canUse(info, ['%Admin_Operate:U']))
    throw new ApiError({ status: 403, url, summary: LOG_READER_FORBIDDEN });
  const credentials = mgmntCredentials();
  if (credentials && credentials === logsRefusal.get())
    throw new ApiError({ status: 401, url, summary: LOG_READER_ESCALATED });
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (credentials) headers.Authorization = `Basic ${credentials}`;
  let res: Response;
  try {
    res = await signIn.fetch(url, { method, headers, credentials: 'omit' });
  } catch (e) {
    signIn.check();
    throw new ApiError({ status: 0, url, summary: e instanceof Error ? e.message : 'Network error' });
  }
  if (res.ok) return (await signIn.wait(res.json())) as T;
  let message = '';
  try {
    message = ((await signIn.wait(res.json())) as { error?: string }).error ?? '';
  } catch {
    /* no JSON body: the web server's own 401, or an HTML error page */
  }
  signIn.check();
  // A refused password is forgotten at once: sending it again would count toward the account's
  // invalid-login limit. In a session signed in with an escalation role, /info grants that role's
  // resources while the password signs in as the account alone, so a 401 may only mean the account
  // lacks %Admin_Operate itself: the shared password (which REST services may be using) is kept,
  // and not sent here again.
  const escalated = res.status === 401 && !!credentials && !!useSession.getState().role;
  if (escalated) logsRefusal.set(credentials);
  else if (res.status === 401) useMgmntAuth.getState().clear();
  throw new ApiError({
    status: res.status,
    url,
    summary:
      res.status === 401
        ? escalated
          ? LOG_READER_ESCALATED
          : credentials
            ? 'The instance refused the password for /api/aperture.'
            : 'The log reader needs your password: its web application accepts a password only.'
        : res.status === 403
          ? message || LOG_READER_FORBIDDEN
          : res.status === 404 && !message
            ? LOG_READER_MISSING
            : message || `HTTP ${res.status}`,
  });
}

export function fetchLogSources(): Promise<LogSource[]> {
  return logsRequest<LogSource[]>('/logs');
}

/**
 * A window of whole lines ending at `before` (0: the end of the file), `bytes` long at most
 * (64 KiB by default, 256 KiB at most; the server caps it).
 */
export function readLogWindow(file: string, before = 0, bytes = 65536): Promise<LogWindow> {
  const q = new URLSearchParams({ file, before: String(before), bytes: String(bytes) });
  return logsRequest<LogWindow>(`/logs/read?${q}`);
}

/** Whether the instance answered 404 for the reader itself (not installed), as opposed to a file. */
export function isReaderMissing(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404 && error.summary === LOG_READER_MISSING;
}
