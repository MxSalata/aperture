import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { safeSessionStorage } from './storage';
import type { Info } from '@/api/types';
import { ApiError, normalizeErrors, rejectsSession } from '@/lib/errors';
import { apiBase, basicCredentials, decodeJwtPayload } from '@/api/base';
import { useJobs } from '@/stores/jobs';
import { useMetrics } from '@/stores/metrics';
import { useActivity } from '@/stores/activity';
import { useHealth } from '@/stores/health';
import { useMgmntAuth } from '@/stores/mgmntAuth';
import { useAtelierAuth } from '@/stores/atelierAuth';
import { useSqlHistory } from '@/stores/sqlHistory';
import { logsRefusal } from '@/stores/logsRefusal';
import { queryClient } from '@/query';
import { forgetEndedTasks } from '@/api/endedTasks';
import { setInstanceTimezone, setMeasuredOffset } from '@/lib/format';
import { claimSession, newSessionKey, releaseSession } from './sessionLock';
import { beginSignIn, confirmSignIn, currentSignIn, endSignIn, type SignIn } from './signIn';

/**
 * Session store: who we are, on which instance, and how we authenticate.
 *
 * Two authentication modes are supported transparently:
 *  - `jwt`   - `POST /login` (IRIS ≥ 2026.2) → bearer access token + refresh token.
 *  - `basic` - HTTP Basic on every request (any IRIS with the /api/admin web app).
 *
 * `auto` tries JWT and falls back to Basic if the login endpoint is missing.
 * Tokens live in sessionStorage: they survive a reload but not closing the tab.
 */
export type AuthMode = 'jwt' | 'basic';
export type SessionStatus = 'anonymous' | 'authenticating' | 'authenticated';

export interface LoginArgs {
  connectionId: string;
  baseUrl: string;
  username: string;
  password: string;
  role?: string;
  auth?: 'auto' | 'jwt' | 'basic';
  /** Persist tokens in sessionStorage so a reload keeps the session (default true). */
  persist?: boolean;
}

interface JwtTokens {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number | null;
  subject?: string;
}

export interface SessionState {
  status: SessionStatus;
  mode: AuthMode | null;
  baseUrl: string;
  connectionId: string | null;
  username: string | null;
  role: string | null;
  accessToken: string | null;
  refreshToken: string | null;
  basicCredentials: string | null;
  expiresAt: number | null;
  info: Info | null;
  lastError: string | null;
  /** Set when the session was ended by the app (expired token, server 401, …). */
  endedReason: string | null;
  /** When false, credentials stay in memory only and a reload signs you out. */
  persistTokens: boolean;
  /** Names this tab's JWT session for the one-tab-per-session lock (`sessionLock.ts`). */
  sessionKey: string | null;

  login(args: LoginArgs): Promise<void>;
  /**
   * The next pair of tokens: true once it is here, false when the instance refuses it (the session has
   * ended there). Rejects when no answer came, which says nothing about the session.
   */
  refresh(): Promise<boolean>;
  /**
   * Signs out here at once and tells the instance afterwards, in the background. `remote: false`:
   * the instance has already ended the session, or another tab still uses it.
   */
  logout(opts?: { reason?: string; remote?: boolean }): Promise<void>;
  loadInfo(): Promise<Info>;
  authorizationHeader(): string | null;
  apiBase(): string;
}

type LoginOutcome = JwtTokens | 'unsupported';

function jsonHeaders() {
  return { 'Content-Type': 'application/json', Accept: 'application/json' };
}

async function readJson(res: Response): Promise<Record<string, unknown> | null> {
  const ct = res.headers.get('content-type') ?? '';
  if (!ct.includes('json')) return null;
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function errorFromBody(res: Response, body: Record<string, unknown> | null, fallback?: string): ApiError {
  const n = normalizeErrors(body);
  return new ApiError({
    status: res.status,
    url: res.url,
    method: 'POST',
    errors: n.errors,
    summary: n.summary || fallback,
    console: n.console,
  });
}

/**
 * When the access token expires, on this browser's clock. IRIS 2026.2 issues 60-second access
 * tokens; read as an absolute `exp`, a browser clock a minute fast would refresh before every
 * request. The token's lifetime (`exp - iat`) counted from now is immune to clock skew.
 */
function expiryFrom(result: Record<string, unknown> | undefined, accessToken: string): number | null {
  const claims = decodeJwtPayload(accessToken) ?? {};
  const exp = typeof result?.exp === 'number' ? result.exp : (claims.exp as number | undefined);
  const iat = typeof result?.iat === 'number' ? result.iat : (claims.iat as number | undefined);
  if (exp && iat && exp > iat) return Date.now() + (exp - iat) * 1000;
  return exp ? exp * 1000 : null;
}

function tokensFromLoginBody(body: Record<string, unknown> | null): JwtTokens | null {
  const result = (body?.result ?? body) as Record<string, unknown> | undefined;
  const accessToken = result?.access_token;
  if (typeof accessToken !== 'string' || !accessToken) return null;
  return {
    accessToken,
    refreshToken: typeof result?.refresh_token === 'string' ? result.refresh_token : null,
    expiresAt: expiryFrom(result, accessToken),
    subject: typeof result?.sub === 'string' ? result.sub : undefined,
  };
}

/**
 * The scheme a 401 asks for. IRIS names what its web application takes: `Bearer` when JWT
 * authentication is on, `Basic` when it is off, and then POST /login is no JWT endpoint at all:
 * IRIS asks for a password before the request reaches it, so its 401 says nothing about the one in
 * the body. nginx and the dev server hide WWW-Authenticate (it would open the browser's own login
 * dialog) and pass it on as X-Aperture-WWW-Authenticate; a cross-origin answer shows neither.
 */
function challengeOf(res: Response): string {
  return (res.headers.get('WWW-Authenticate') ?? res.headers.get('X-Aperture-WWW-Authenticate') ?? '').trim();
}

async function jwtLogin(base: string, args: LoginArgs): Promise<LoginOutcome> {
  const url = `${base}/login`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: jsonHeaders(),
      credentials: 'omit',
      body: JSON.stringify({
        user: args.username,
        password: args.password,
        ...(args.role ? { role: args.role } : {}),
      }),
    });
  } catch {
    throw new ApiError({
      status: 0,
      url,
      method: 'POST',
      summary: 'Cannot reach the server. Check the URL and that IRIS is running.',
    });
  }
  if (res.status === 401) {
    const challenge = challengeOf(res);
    // JWT authentication is switched off on the web application: sign in with Basic instead.
    if (/^basic\b/i.test(challenge)) return 'unsupported';
    throw new ApiError({
      status: 401,
      url,
      method: 'POST',
      summary: challenge
        ? 'Invalid username or password.'
        : 'Invalid username or password. If JWT authentication is switched off on /api/admin, sign in with Basic.',
    });
  }
  if (res.status === 404 || res.status === 405 || res.status === 501) return 'unsupported';
  const body = await readJson(res);
  if (!res.ok) throw errorFromBody(res, body, `Login failed (HTTP ${res.status})`);
  const tokens = tokensFromLoginBody(body);
  return tokens ?? 'unsupported';
}

async function basicProbe(base: string, credentials: string): Promise<Info> {
  const url = `${base}/info`;
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { Accept: 'application/json', Authorization: `Basic ${credentials}` },
      credentials: 'omit',
    });
  } catch {
    throw new ApiError({
      status: 0,
      url,
      summary: 'Cannot reach the server. Check the URL and that IRIS is running.',
    });
  }
  if (res.status === 401) throw new ApiError({ status: 401, url, summary: 'Invalid username or password.' });
  if (res.status === 403)
    throw new ApiError({
      status: 403,
      url,
      summary: 'This user holds none of the %Admin_* privileges required to use the API.',
    });
  if (res.status === 404)
    throw new ApiError({
      status: 404,
      url,
      summary: 'The /api/admin web application was not found on this server. Is it enabled?',
    });
  const body = await readJson(res);
  if (!res.ok) throw errorFromBody(res, body, `Login failed (HTTP ${res.status})`);
  return (body?.result ?? body) as Info;
}

/**
 * Aperture speaks SysAdmin API v2, which ships with IRIS 2026.2. IRIS 2026.1 serves v1 only
 * (every /api/admin/v2 path answers 404, and there is no POST /login), and older releases
 * have no SysAdmin API at all: signing in there would open a portal whose every screen fails.
 */
export const REQUIRED_API_VERSION = 2;

function assertSupportedApi(info: Info, url: string): void {
  const v = Number(info.apiVersion);
  if (Number.isFinite(v) && v > 0 && v < REQUIRED_API_VERSION)
    throw new ApiError({
      status: 0,
      url,
      summary: `This instance serves SysAdmin API v${v}${info.serverVersion ? ` (${info.serverVersion.match(/\d{4}\.\d+/)?.[0] ?? info.serverVersion})` : ''}. Aperture needs API v${REQUIRED_API_VERSION}, which ships with IRIS 2026.2.`,
    });
}

/** Shown after a reload ended a Basic session, whose credentials are never stored. */
export const BASIC_NOT_KEPT =
  'Signed out by the reload: with Basic authentication the password is kept in memory only. JWT sessions (IRIS 2026.2) survive a reload.';

/** Shown when the instance did not answer a sign-out: until its tokens expire, a copy of them still works. */
export const NOT_CONFIRMED =
  'Signed out of this tab, but the instance did not confirm it. The session there ends by itself when its tokens expire, by default within 15 minutes.';

/** What a request is told whose session could not be renewed for want of an answer. */
export const UNANSWERED =
  "No answer came when this session's token was to be renewed, so this was not done. Try again in a moment.";

/**
 * Why a session ended by itself, and the changes that were still under way then: their answers are
 * dropped with it (`stores/signIn.ts`), so this is the last that is said of them.
 */
function endedWith(reason: string, changes: string[]): string {
  if (!changes.length) return reason;
  const list = [...new Set(changes)].join(', ');
  return changes.length === 1
    ? `${reason} A change was still under way: ${list}. It may have taken effect or not: look at what it was to change, or in the audit log, before you send it again.`
    : `${reason} Changes were still under way: ${list}. They may have taken effect or not: look at what they were to change, or in the audit log, before you send them again.`;
}

/**
 * For how long a page that has taken over a session from the page before (a reload, a typed address) asks
 * for no new tokens. IRIS changes the pair the moment it is asked, and when the page is loaded once more
 * before the answer is in, the new pair is lost: the next page would present a refresh token that has been
 * used, and IRIS ends the session for it. Two loads in quick succession are over by then.
 */
const TAKEN_OVER_MS = 500;
/** When this page took its session over, on a clock that nobody sets; never, when it began without one. */
let takenOverAt = -Infinity;
const stillSettling = () => Math.max(0, takenOverAt + TAKEN_OVER_MS - performance.now());

/**
 * Whether the access token expires within the next 20 seconds: time to refresh it, so that no request
 * goes out with a token that dies on the way. A page that has only just taken the session over makes do
 * with one that lasts five more.
 */
export function tokenExpiresSoon(s: Pick<SessionState, 'mode' | 'refreshToken' | 'expiresAt'>): boolean {
  const spare = stillSettling() ? 5_000 : 20_000;
  return s.mode === 'jwt' && !!s.refreshToken && !!s.expiresAt && s.expiresAt - Date.now() < spare;
}

/**
 * The next pair of tokens, or why there is none: the instance has refused it, or nobody knows, because no
 * answer came (or one of a gateway, or one cut short). It is asked for outside the sign-in's own waits,
 * because the instance rotates the pair whether or not anybody still waits: a sign-out needs the new one
 * to revoke it.
 */
async function requestTokens(
  base: string,
  refreshToken: string,
): Promise<JwtTokens | 'refused' | 'unanswered'> {
  try {
    const res = await fetch(`${base}/refresh`, {
      method: 'POST',
      headers: jsonHeaders(),
      credentials: 'omit',
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    if (!res.ok) return res.status < 500 ? 'refused' : 'unanswered';
    const tokens = tokensFromLoginBody(await readJson(res));
    return tokens ? { ...tokens, refreshToken: tokens.refreshToken ?? refreshToken } : 'unanswered';
  } catch {
    return 'unanswered';
  }
}

/**
 * The refresh under way. One at a time per session: IRIS revokes the whole session when a refresh
 * token is used twice. And only for the session it belongs to: another one never waits for it.
 */
let refreshing: { of: SignIn; tokens: Promise<JwtTokens | null>; done: Promise<boolean> } | null = null;

/** A session's tokens, taken out of the store before the next session moves in. */
interface TakenTokens extends Pick<JwtTokens, 'accessToken' | 'refreshToken'> {
  /** The pair a refresh still under way will bring. */
  next?: Promise<JwtTokens | null>;
}

function takeTokens(s: SessionState): TakenTokens | null {
  if (s.mode !== 'jwt' || !s.accessToken) return null;
  const next = refreshing?.of === currentSignIn() ? refreshing.tokens : undefined;
  return { accessToken: s.accessToken, refreshToken: s.refreshToken, next };
}

/**
 * What the instance answers, or null once a sign-out has waited ten seconds for it. An instance that
 * hangs has confirmed nothing, and the browser would wait for minutes before it says so.
 */
function inTime<T>(answer: Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), 10_000)));
  return Promise.race([answer, late]).finally(() => clearTimeout(timer));
}

/**
 * Ends a session on its instance, after a refresh still under way, and says whether it has ended there.
 * IRIS 2026.2 takes the sign-out from any access token of the session, also one that expired while the
 * tab was idle, and ends both tokens; a 401 means that it no longer knows the session. So nothing is
 * refreshed for it first (`e2e/live/sign-out.spec.ts`). Nobody waits for it, so the tab may be closed
 * before it is out: hence `keepalive`.
 */
async function revoke(base: string, taken: TakenTokens): Promise<boolean> {
  const { accessToken, refreshToken } = (taken.next && (await inTime(taken.next))) ?? taken;
  try {
    const res = await inTime(
      fetch(`${base}/logout`, {
        method: 'POST',
        headers: { ...jsonHeaders(), Authorization: `Bearer ${accessToken}` },
        credentials: 'omit',
        keepalive: true,
        body: JSON.stringify({ refresh_token: refreshToken }),
      }),
    );
    return !!res && (res.ok || res.status === 401);
  } catch {
    return false;
  }
}

/**
 * Everything cached about the instance we were talking to: query results, jobs, metric
 * history, the activity log and the reachability pill. A tab holds one session, so a
 * reset at the session boundary is what keeps instance A's rows from ever painting for B.
 */
export function resetInstanceState(): void {
  queryClient.clear();
  forgetEndedTasks();
  setInstanceTimezone(null);
  setMeasuredOffset(null);
  useJobs.getState().clearAll();
  useMetrics.getState().clear();
  useActivity.getState().clear();
  useHealth.getState().reset();
  useMgmntAuth.getState().clear();
  useAtelierAuth.getState().clear();
  useSqlHistory.getState().clear();
  logsRefusal.forget();
}

const anonymous = {
  status: 'anonymous' as SessionStatus,
  mode: null,
  username: null,
  role: null,
  accessToken: null,
  refreshToken: null,
  basicCredentials: null,
  expiresAt: null,
  info: null,
  sessionKey: null,
};

export const useSession = create<SessionState>()(
  persist(
    (set, get) => ({
      ...anonymous,
      baseUrl: '',
      connectionId: null,
      lastError: null,
      endedReason: null,
      persistTokens: true,

      apiBase: () => apiBase(get().baseUrl),

      authorizationHeader: () => {
        const s = get();
        if (s.mode === 'jwt' && s.accessToken) return `Bearer ${s.accessToken}`;
        if (s.mode === 'basic' && s.basicCredentials) return `Basic ${s.basicCredentials}`;
        return null;
      },

      login: async (args) => {
        const base = apiBase(args.baseUrl);
        const previous = get();
        const taken = takeTokens(previous);
        // Whatever still runs belongs to the session before this one, signed out of or not.
        const signIn = beginSignIn();
        // A reload that ends a Basic (or not-kept) session leaves the tab anonymous on the same
        // connection, with the per-tab stores (SQL history, Activity, Jobs) still in sessionStorage.
        // They are the account's that filled them: it finds them when it signs in again, and any
        // other account, or one whose predecessor is not known, starts without them.
        const sameAccount =
          previous.status !== 'authenticated' &&
          previous.username?.toLowerCase() === args.username.toLowerCase() &&
          previous.connectionId === args.connectionId &&
          previous.baseUrl === args.baseUrl;
        if (!sameAccount) resetInstanceState();
        // Kept through a sign-in that fails: they are still that account's for whoever comes next.
        const owner = sameAccount ? previous.username : null;
        set({
          ...anonymous,
          username: owner,
          status: 'authenticating',
          lastError: null,
          endedReason: null,
          baseUrl: args.baseUrl,
          connectionId: args.connectionId,
          persistTokens: args.persist !== false,
        });
        // A session nobody signed out of ends on its instance too.
        if (taken) void revoke(apiBase(previous.baseUrl), taken);
        try {
          const preferred = args.auth ?? 'auto';
          let outcome: LoginOutcome = 'unsupported';
          if (preferred !== 'basic') outcome = await jwtLogin(base, args);
          // Overtaken by a sign-out or another sign-in: what was issued is given back, not used.
          if (signIn.over && outcome !== 'unsupported') void revoke(base, outcome);
          signIn.check();

          if (outcome === 'unsupported') {
            if (preferred === 'jwt') {
              throw new ApiError({
                status: 404,
                url: `${base}/login`,
                summary:
                  'JWT login is not available on this server (requires IRIS 2026.2+). Try Basic authentication.',
              });
            }
            // Escalation exists only at POST /login: a Basic session would run with the
            // account's own roles while the portal said otherwise.
            if (args.role)
              throw new ApiError({
                status: 400,
                url: `${base}/login`,
                summary: `Escalation to ${args.role} needs JWT sign-in (POST /login), which this server does not offer. Sign in without an escalation role.`,
              });
            const credentials = basicCredentials(args.username, args.password);
            const info = await signIn.wait(basicProbe(base, credentials));
            signIn.check();
            assertSupportedApi(info, `${base}/info`);
            confirmSignIn();
            set({
              status: 'authenticated',
              mode: 'basic',
              username: info.username ?? args.username,
              role: null,
              basicCredentials: credentials,
              accessToken: null,
              refreshToken: null,
              expiresAt: null,
              info,
            });
            return;
          }

          const sessionKey = newSessionKey();
          confirmSignIn();
          set({
            status: 'authenticated',
            mode: 'jwt',
            username: outcome.subject ?? args.username,
            role: args.role ?? null,
            accessToken: outcome.accessToken,
            refreshToken: outcome.refreshToken,
            expiresAt: outcome.expiresAt,
            basicCredentials: null,
            sessionKey,
          });
          await signIn.wait(claimSession(sessionKey));
          let info: Info;
          try {
            info = await get().loadInfo();
          } catch (e) {
            signIn.check();
            // No answer (a reload or a typed URL aborts the request, or the network failed) says
            // nothing about the session, which this tab has already stored: revoking it would sign
            // out the page that loads next. RequireAuth validates it again and keeps it through an
            // outage, so only the server refusing the account ends it here.
            if (!rejectsSession(e)) return;
            throw e;
          }
          assertSupportedApi(info, `${base}/info`);
        } catch (e) {
          // Overtaken: the store is the newer sign-in's by now, or signed out.
          signIn.check();
          const issued = takeTokens(get());
          endSignIn();
          releaseSession();
          set({
            ...anonymous,
            username: issued ? null : owner,
            lastError: e instanceof Error ? e.message : String(e),
          });
          // A token issued to a session that cannot start (e.g. /info refuses the account) is revoked.
          if (issued) {
            resetInstanceState();
            await revoke(base, issued);
          }
          throw e;
        }
      },

      refresh: async () => {
        const s = get();
        if (s.mode !== 'jwt' || !s.refreshToken) return false;
        const signIn = currentSignIn();
        if (refreshing?.of === signIn) return refreshing.done;
        const url = apiBase(s.baseUrl);
        const { refreshToken } = s;
        const settling = stillSettling();
        const answer = settling
          ? new Promise((resolve) => setTimeout(resolve, settling)).then(() =>
              // Signed out meanwhile: the pair in hand is the one to revoke.
              signIn.over ? 'unanswered' : requestTokens(url, refreshToken),
            )
          : requestTokens(url, refreshToken);
        const tokens = answer.then((t) => (typeof t === 'string' ? null : t));
        const done = answer.then((t) => {
          if (refreshing?.of === signIn) refreshing = null;
          // Signed out (or into another session) while the refresh was in flight: do not bring it back.
          if (signIn.over || get().refreshToken !== refreshToken) return false;
          if (t === 'unanswered')
            throw new ApiError({ status: 0, url: `${url}/refresh`, method: 'POST', summary: UNANSWERED });
          if (t === 'refused') return false;
          set({ accessToken: t.accessToken, refreshToken: t.refreshToken, expiresAt: t.expiresAt });
          return true;
        });
        refreshing = { of: signIn, tokens, done };
        return done;
      },

      logout: async (opts) => {
        const s = get();
        const taken = takeTokens(s);
        const endedReason = opts?.reason ? endedWith(opts.reason, currentSignIn().unanswered) : null;
        // Here first, and in one go: nothing that still runs may see half a sign-out.
        endSignIn(opts?.reason);
        set({ ...anonymous, endedReason });
        releaseSession();
        // Everything cached belongs to the user/instance that just ended.
        resetInstanceState();
        if (!taken || opts?.remote === false) return;
        const ended = currentSignIn();
        void revoke(apiBase(s.baseUrl), taken).then((confirmed) => {
          // For the person who signed out, and not once somebody has signed in again.
          if (!confirmed && currentSignIn() === ended && get().status === 'anonymous')
            set({ endedReason: NOT_CONFIRMED });
        });
      },

      loadInfo: async () => {
        const signIn = currentSignIn();
        const { api, call } = await signIn.wait(import('@/api/client'));
        // The spec returns Info unwrapped; tolerate an envelope too.
        const { data } = await call(api().GET('/info'));
        signIn.check();
        const info = ((data as { result?: Info } | undefined)?.result ?? data) as Info;
        set({ info, username: info.username ?? get().username });
        return info;
      },
    }),
    {
      name: 'aperture.session',
      version: 2,
      storage: createJSONStorage(() => safeSessionStorage),
      // Only a JWT session survives a reload. Basic credentials are the password itself (Base64 of
      // user:password), so they stay in memory, whatever the checkbox says; tokens expire (60 s
      // access, 900 s refresh on IRIS 2026.2) and can be revoked, a password cannot.
      partialize: (s) => {
        const keep = s.persistTokens && s.mode === 'jwt';
        const basicInMemory = s.status === 'authenticated' && s.mode === 'basic';
        return {
          status: s.status === 'authenticated' && keep ? 'authenticated' : 'anonymous',
          mode: keep ? s.mode : null,
          baseUrl: s.baseUrl,
          connectionId: s.connectionId,
          username: s.username,
          role: s.role,
          persistTokens: s.persistTokens,
          accessToken: keep ? s.accessToken : null,
          refreshToken: keep ? s.refreshToken : null,
          basicCredentials: null,
          expiresAt: keep ? s.expiresAt : null,
          sessionKey: keep ? s.sessionKey : null,
          info: keep ? s.info : null,
          // What the sign-in page says after the reload of a Basic session.
          ...(basicInMemory ? { endedReason: BASIC_NOT_KEPT } : {}),
        } as SessionState;
      },
      // Version 1 stored Basic credentials when "keep me signed in" was ticked: drop them.
      migrate: (persisted, version) => {
        const p = (persisted ?? {}) as Partial<SessionState>;
        if (version < 2 && (p.basicCredentials || p.mode === 'basic'))
          return {
            ...p,
            basicCredentials: null,
            mode: null,
            status: 'anonymous',
            info: null,
          } as SessionState;
        return p as SessionState;
      },
      onRehydrateStorage: () => (s) => {
        takenOverAt = s?.status === 'authenticated' ? performance.now() : -Infinity;
      },
    },
  ),
);

export const selectIsAuthenticated = (s: SessionState) => s.status === 'authenticated';
