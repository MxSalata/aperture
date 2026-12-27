#!/usr/bin/env node
// Live conformance check of the SysAdmin API on a real IRIS instance.
//
// Verifies the assumptions Aperture makes against reality: login (JWT or Basic),
// /info shape, list endpoints, the 202 + Location / GUID pattern, error envelopes
// and the known spec quirks. Prints a report and optionally saves JSON evidence.
//
//   IRIS_URL=http://localhost:52773 IRIS_USER=_SYSTEM IRIS_PASSWORD=… node scripts/live-check.mjs [--save docs/verification/latest.json]
//   PORTAL_URL=http://localhost:52773/aperture/index.html   (optional: also check the portal is served)
//   IRIS_API_PREFIX=/api/admin                    (or /iris/api/admin behind a web gateway)
//   --mutate                                      (opt-in: suspend and resume one task to check
//                                                  that the read-back reflects the change; CI passes it,
//                                                  a production instance should not)
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const IRIS_URL = (process.env.IRIS_URL ?? 'http://localhost:52773').replace(/\/+$/, '');
const PREFIX = process.env.IRIS_API_PREFIX ?? '/api/admin';
const USER = process.env.IRIS_USER ?? '_SYSTEM';
// No default: the Docker image signs in with SYS unless its container set IRIS_PASSWORD, and a
// real instance has a password of its own.
const PASSWORD = process.env.IRIS_PASSWORD;
if (!PASSWORD) {
  console.error("Set IRIS_PASSWORD (the Docker image's is SYS, unless its container set another).");
  process.exit(2);
}
const PORTAL_URL = process.env.PORTAL_URL;
const MUTATE = process.argv.includes('--mutate');
const saveIdx = process.argv.indexOf('--save');
const SAVE = saveIdx > 0 ? process.argv[saveIdx + 1] : null;
const base = `${IRIS_URL}${PREFIX}`;

/** The report is committed as evidence: a host other than this machine is named by role, not address. */
function publicUrl(url) {
  const u = new URL(url);
  if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(u.hostname)) u.hostname = 'iris-host';
  return u.origin;
}

const report = {
  startedAt: new Date().toISOString(),
  irisUrl: publicUrl(IRIS_URL),
  prefix: PREFIX,
  user: USER,
  checks: [],
  serverVersion: null,
  auth: null,
  quirks: {},
};
let hardFailure = false;
let authHeader = `Basic ${Buffer.from(`${USER}:${PASSWORD}`).toString('base64')}`;

function record(name, ok, detail, extra = {}) {
  report.checks.push({ name, ok, detail, ...extra });
  console.log(`${ok ? '✔' : '✘'} ${name}${detail ? ` - ${detail}` : ''}`);
  return ok;
}

async function http(method, path, { body, auth = true, accept = 'application/json' } = {}) {
  // Browsers name their languages; without the header IRIS answers errors in the first
  // language it has (Arabic), which makes the saved evidence unreadable.
  const headers = { Accept: accept, 'Accept-Language': 'en' };
  if (auth) headers.Authorization = authHeader;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const started = Date.now();
  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* not JSON */
  }
  return { status: res.status, ok: res.ok, headers: res.headers, json, text, ms: Date.now() - started };
}

const shape = (v) =>
  Array.isArray(v)
    ? `array[${v.length}]`
    : v === null
      ? 'null'
      : typeof v === 'object'
        ? `object{${Object.keys(v).slice(0, 6).join(',')}${Object.keys(v).length > 6 ? ',…' : ''}}`
        : typeof v;
const envelopeErrors = (j) => j?.status?.Errors ?? j?.status?.errors ?? j?.errors ?? null;

try {
  // 1. /info with Basic (works on every version that has the API)
  const info = await http('GET', '/info');
  const infoBody = info.json?.result ?? info.json;
  hardFailure |= !record(
    'GET /info with Basic auth',
    info.status === 200,
    `HTTP ${info.status} in ${info.ms} ms`,
    { status: info.status },
  );
  if (info.status === 200) {
    report.serverVersion = infoBody?.serverVersion ?? null;
    report.quirks.infoEnveloped = !!info.json?.result;
    record(
      '/info envelope',
      true,
      info.json?.result ? 'wrapped in {result} (differs from spec)' : 'unwrapped Info object (as documented)',
    );
    record(
      '/info privileges',
      !!infoBody?.privileges,
      `keys: ${Object.keys(infoBody?.privileges ?? {}).join(', ') || 'none'}`,
    );
    console.log(`   server: ${report.serverVersion}`);
  }

  // 2. JWT login
  const login = await http('POST', '/login', { body: { user: USER, password: PASSWORD }, auth: false });
  const tokens = login.json?.result ?? login.json;
  if (login.status === 200 && tokens?.access_token) {
    report.auth = 'jwt';
    record(
      'POST /login (JWT)',
      true,
      `access token ${tokens.access_token.length} chars, refresh ${tokens.refresh_token ? 'present' : 'absent'}, exp ${tokens.exp ?? '?'}`,
    );
    authHeader = `Bearer ${tokens.access_token}`;
    const bearer = await http('GET', '/info');
    record('Bearer token accepted on /info', bearer.status === 200, `HTTP ${bearer.status}`);
    if (tokens.refresh_token) {
      const refresh = await http('POST', '/refresh', {
        body: { refresh_token: tokens.refresh_token },
        auth: false,
      });
      const r2 = refresh.json?.result ?? refresh.json;
      record('POST /refresh', refresh.status === 200 && !!r2?.access_token, `HTTP ${refresh.status}`);
      if (r2?.access_token) authHeader = `Bearer ${r2.access_token}`;
    }
  } else {
    report.auth = 'basic';
    // No /login before IRIS 2026.2 (404/405). With JWT switched off on the web application, IRIS
    // asks for a password before the API sees the request: a bodiless 401 with
    // WWW-Authenticate: Basic (spec finding 20). The portal signs in with Basic in both cases.
    const challenge = login.headers.get('www-authenticate') ?? '';
    const absent = login.status === 404 || login.status === 405;
    const jwtOff = login.status === 401 && /^basic\b/i.test(challenge);
    record(
      'POST /login (JWT)',
      absent || jwtOff,
      `HTTP ${login.status} - ${
        absent
          ? 'endpoint absent (IRIS < 2026.2?), Basic fallback in use'
          : jwtOff
            ? 'JWT authentication off on this web application (WWW-Authenticate: Basic), Basic fallback in use'
            : 'unexpected answer'
      }`,
      {
        status: login.status,
        wwwAuthenticate: challenge || undefined,
        body: login.json ?? login.text?.slice(0, 200),
      },
    );
  }

  // 3. Lists and shapes
  const lists = [
    ['/v2/databases', 'array'],
    ['/v2/database-dirs', 'array'],
    ['/v2/namespaces', 'array'],
    ['/v2/processes', 'array'],
    ['/v2/tasks', 'array'],
    ['/v2/monitor/dashboard/main', 'object'],
    ['/v2/async-results', 'array'],
    ['/v2/security/users', 'array'],
    ['/v2/web-apps', 'array'],
    ['/v2/journal/files', 'array'],
    ['/v2/locks', 'array'],
  ];
  let firstDbDir = null;
  for (const [path, expected] of lists) {
    const r = await http('GET', path);
    const result = r.json?.result;
    const got = shape(result);
    const ok =
      r.status === 200 && (expected === 'array' ? Array.isArray(result) : typeof result === 'object');
    record(
      `GET ${path}`,
      r.status === 200,
      `HTTP ${r.status} result=${got}${r.status === 403 ? ' (privilege not held - acceptable)' : ''}`,
      { status: r.status, shape: got },
    );
    if (path === '/v2/database-dirs' && r.status === 200) {
      report.quirks.localDatabaseListIsArray = Array.isArray(result);
      record(
        'LocalDatabaseList shape',
        true,
        Array.isArray(result) ? 'array (spec says object) - Aperture handles both' : 'object as documented',
      );
      firstDbDir = Array.isArray(result)
        ? (result.find((d) => /user/i.test(d.Directory ?? ''))?.Directory ?? result[0]?.Directory)
        : result?.Directory;
    }
    if (!ok && r.status !== 403) hardFailure = true;
  }

  // 3b. Role grants: the spec declares Resources as [{ Name, Permissions }] and the role
  // editor writes that shape. Recorded, not fatal: a different answer is a finding to report.
  const role = await http('GET', '/v2/security/role?name=%25Manager');
  const grants = role.json?.result?.Resources;
  report.quirks.roleResourcesShape = Array.isArray(grants)
    ? grants.length === 0 || typeof grants[0] === 'object'
      ? 'objects'
      : typeof grants[0]
    : shape(grants);
  record(
    'Role grants shape',
    role.status !== 200 || report.quirks.roleResourcesShape === 'objects',
    `HTTP ${role.status}, Resources as ${report.quirks.roleResourcesShape}${role.status === 200 && Array.isArray(grants) && grants[0] ? ` (e.g. ${JSON.stringify(grants[0])})` : ''}`,
  );

  // 4. Error envelope shape
  const notFound = await http('GET', '/v2/namespace?name=APERTURE_DOES_NOT_EXIST');
  const errs = envelopeErrors(notFound.json);
  report.quirks.errorEnvelope = notFound.json?.status?.Errors
    ? 'status.Errors'
    : notFound.json?.status?.errors
      ? 'status.errors'
      : notFound.json?.errors
        ? 'errors'
        : 'none';
  record(
    'Error envelope',
    notFound.status === 404 || notFound.status === 400,
    `HTTP ${notFound.status}, errors in ${report.quirks.errorEnvelope}: ${JSON.stringify(errs)?.slice(0, 160)}`,
  );

  // 5. 202 pattern via database metrics
  if (firstDbDir) {
    const accepted = await http('POST', `/v2/database-dir/info?dir=${encodeURIComponent(firstDbDir)}`);
    const location = accepted.headers.get('location');
    const guid =
      accepted.json?.result?.GUID ?? (location ? new URL(location, IRIS_URL).searchParams.get('id') : null);
    report.quirks.asyncLocationHeader = !!location;
    report.quirks.asyncGuidInBody = !!accepted.json?.result?.GUID;
    hardFailure |= !record(
      'POST /v2/database-dir/info → 202',
      accepted.status === 202,
      `HTTP ${accepted.status}, Location ${location ?? 'absent'}, body GUID ${accepted.json?.result?.GUID ?? 'absent'}`,
    );
    if (guid) {
      let task = null;
      for (let i = 0; i < 30; i++) {
        const poll = await http('GET', `/v2/async-result?id=${encodeURIComponent(guid)}`);
        task = poll.json?.result;
        if (['Finished', 'Failed', 'Canceled'].includes(task?.State)) break;
        await new Promise((r) => setTimeout(r, 1000));
      }
      hardFailure |= !record(
        'Async task completes',
        task?.State === 'Finished',
        `state ${task?.State}, result ${shape(task?.Result)}, console ${task?.Console?.length ?? 0} lines`,
        { result: task?.Result },
      );
    }
  } else {
    record('202 pattern', false, 'no database directory available to probe');
  }

  // 5b. Opt-in: is a task suspend visible on the next read? Another entry's verification
  // saw /v2/tasks keep reporting Suspended=false after a successful suspend on 2026.2.
  // Aperture re-reads and reports a disagreement; this records what this instance does.
  if (MUTATE) {
    const tasks = await http('GET', '/v2/tasks');
    const list = Array.isArray(tasks.json?.result) ? tasks.json.result : [];
    const candidate =
      list.find((t) => t.Suspended === false && /purge/i.test(t.Name ?? '')) ??
      list.find((t) => t.Suspended === false);
    if (!candidate) {
      record('Task suspend/resume round trip', false, 'no unsuspended task to probe (skipped)');
    } else {
      const id = candidate.Id;
      const readBack = async () => {
        const one = await http('GET', `/v2/task/info?id=${id}`);
        const all = await http('GET', '/v2/tasks');
        const row = (Array.isArray(all.json?.result) ? all.json.result : []).find((t) => t.Id === id);
        return { info: one.json?.result?.Suspended, list: row?.Suspended };
      };
      try {
        // The spec declares an optional body; without one the server answers 415 (quirk
        // optional-body-415), so the probe sends what the portal sends: an empty object.
        const sus = await http('POST', `/v2/task/suspend?id=${id}`, { body: {} });
        hardFailure |= !record(
          `POST /v2/task/suspend (${candidate.Name})`,
          sus.status === 200,
          `HTTP ${sus.status}`,
        );
        const after = await readBack();
        report.quirks.taskSuspendReflected = { info: after.info ?? null, list: after.list ?? null };
        const reflected = after.info === true && after.list === true;
        // An observation rather than a pass/fail: the portal handles both outcomes.
        record(
          'Read-back right after suspend',
          true,
          reflected
            ? '/v2/task/info and /v2/tasks both report Suspended=true at once'
            : `/v2/task/info says ${after.info}, /v2/tasks says ${after.list}: the list reports every task as active (quirk task-list-suspended-false; the Tasks screen reads /v2/task/info)`,
        );
      } finally {
        const res = await http('POST', `/v2/task/resume?id=${id}`);
        const after = await readBack();
        hardFailure |= !record(
          `POST /v2/task/resume (${candidate.Name})`,
          res.status === 200 && after.info !== true,
          `HTTP ${res.status}, /v2/task/info says Suspended=${after.info}`,
        );
      }
    }
  }

  // 5c. The log reader the IPM package creates (/api/aperture, Aperture.API over Embedded Python).
  // A 404 means the package is not installed on this instance; with the portal deployed it must be.
  {
    const basic = `Basic ${Buffer.from(`${USER}:${PASSWORD}`).toString('base64')}`;
    const catalog = await fetch(`${IRIS_URL}/api/aperture/logs`, {
      headers: { Accept: 'application/json', Authorization: basic },
    });
    const text = await catalog.text();
    let sources = null;
    try {
      sources = JSON.parse(text);
    } catch {
      /* not JSON */
    }
    const ok = catalog.status === 200 && Array.isArray(sources) && sources.length > 0;
    report.quirks.logReader = catalog.status === 200 ? 'installed' : `HTTP ${catalog.status}`;
    const required = !!PORTAL_URL;
    if (required) hardFailure |= !ok;
    record(
      'Log reader GET /api/aperture/logs',
      ok || !required,
      ok
        ? `${sources.length} file(s): ${sources
            .map((s) => s.id)
            .slice(0, 4)
            .join(', ')}`
        : catalog.status === 404
          ? 'HTTP 404 - not installed (the iris-aperture package 1.0.0 creates it)'
          : `HTTP ${catalog.status} ${text.slice(0, 120)}`,
      { status: catalog.status },
    );
    if (ok) {
      const first = sources.find((s) => s.kind === 'messages' && s.current) ?? sources[0];
      const read = await fetch(
        `${IRIS_URL}/api/aperture/logs/read?file=${encodeURIComponent(first.id)}&before=0&bytes=16384`,
        { headers: { Accept: 'application/json', Authorization: basic } },
      );
      const win = read.status === 200 ? await read.json() : null;
      const lines = Array.isArray(win?.lines) ? win.lines.length : 0;
      hardFailure |= !record(
        `Log reader window of ${first.id}`,
        read.status === 200 && lines > 0,
        `HTTP ${read.status}, ${lines} whole lines from bytes ${win?.start ?? '?'}-${win?.end ?? '?'} of ${win?.size ?? '?'}`,
      );

      const huge = await fetch(
        `${IRIS_URL}/api/aperture/logs/read?file=${encodeURIComponent(first.id)}&before=1e400`,
        { headers: { Accept: 'application/json', Authorization: basic } },
      );
      hardFailure |= !record(
        'Log reader refuses a position that is no whole number',
        huge.status === 400,
        `HTTP ${huge.status}`,
      );

      // 5d. The wording index behind "similar entries" (Aperture.LogIndex, IRIS Vector Search):
      // what it holds, then, as the portal does, bounded refreshes while it is behind (GET
      // /logs/similar reads only), and one similar query for the newest stamped entry of the window.
      const status = await fetch(`${IRIS_URL}/api/aperture/logs/index`, {
        headers: { Accept: 'application/json', Authorization: basic },
      });
      const statusBody = status.status === 200 ? await status.json() : null;
      hardFailure |= !record(
        'Wording index GET /api/aperture/logs/index',
        status.status === 200 && Array.isArray(statusBody?.files) && statusBody.index === 'HNSW',
        status.status === 200
          ? `${statusBody?.lines ?? '?'} entries indexed, ${statusBody?.files?.length ?? '?'} file(s), stale=${statusBody?.stale}, ${statusBody?.dims} dims, ${statusBody?.index}/${statusBody?.distance}`
          : `HTTP ${status.status} ${(await status.text()).slice(0, 160)}`,
        { status: status.status },
      );
      const offsets = Array.isArray(win?.offsets) ? win.offsets : [];
      const stampedAt = /^\d{2}\/\d{2}\/\d{2}-\d{2}:\d{2}:\d{2}/;
      let newest = -1;
      for (let i = lines - 1; i >= 0; i--) {
        if (stampedAt.test(win.lines[i]) && typeof offsets[i] === 'number') {
          newest = offsets[i];
          break;
        }
      }
      if (newest < 0) {
        hardFailure |= !record(
          'Similar entries of the newest entry',
          false,
          'the window carries no offsets (reader older than 1.1.0?) or no stamped line',
        );
      } else {
        const started = Date.now();
        let refreshes = 0;
        for (let stale = statusBody?.stale === true; stale && refreshes < 12; refreshes++) {
          const refreshed = await fetch(`${IRIS_URL}/api/aperture/logs/index`, {
            method: 'POST',
            headers: { Accept: 'application/json', Authorization: basic },
          });
          if (refreshed.status !== 200) break;
          const answer = await refreshed.json();
          // Another refresh at work: search with what is indexed rather than wait.
          stale = answer?.stale === true && answer?.busy !== true;
        }
        const similar = await fetch(
          `${IRIS_URL}/api/aperture/logs/similar?file=${encodeURIComponent(first.id)}&offset=${newest}&limit=5`,
          { headers: { Accept: 'application/json', Authorization: basic } },
        );
        const body = similar.status === 200 ? await similar.json() : null;
        const ok =
          similar.status === 200 &&
          body?.entry?.offset === newest &&
          Array.isArray(body?.matches) &&
          body.matches.every((m, i, all) => i === 0 || all[i - 1].score >= m.score) &&
          typeof body?.summary?.similar === 'number';
        report.quirks.wordingIndex = ok ? 'answers' : `HTTP ${similar.status}`;
        hardFailure |= !record(
          `Similar entries of ${first.id} at offset ${newest}`,
          ok,
          ok
            ? `${body.matches.length} match(es), best ${body.matches[0]?.score ?? '-'}, seen ${body.summary.similar} of ${body.summary.of} in ${Date.now() - started} ms (${refreshes} refresh(es) first); ${body.method}`
            : `HTTP ${similar.status} ${JSON.stringify(body ?? (await similar.text()).slice(0, 200))}`,
          { status: similar.status },
        );
      }
    }
  }

  // 6. Optional: the portal itself
  if (PORTAL_URL) {
    // IRIS's built-in web server does not map a directory URL to index.html, so the
    // portal is opened as .../aperture/index.html; record what the directory URL does too.
    let res = await fetch(PORTAL_URL);
    let html = await res.text();
    let detail = `HTTP ${res.status}, ${html.length} bytes`;
    if (!(res.status === 200 && /Aperture/.test(html)) && PORTAL_URL.endsWith('/')) {
      const dirStatus = res.status;
      res = await fetch(PORTAL_URL + 'index.html');
      html = await res.text();
      detail = `directory URL HTTP ${dirStatus}; index.html HTTP ${res.status}, ${html.length} bytes`;
    }
    hardFailure |= !record(
      `Portal served at ${PORTAL_URL}`,
      res.status === 200 && /Aperture/.test(html),
      detail,
    );
  }
} catch (e) {
  hardFailure = true;
  record('Unexpected failure', false, e instanceof Error ? e.message : String(e));
}

report.finishedAt = new Date().toISOString();
report.passed = !hardFailure;
console.log(
  `\n${report.checks.filter((c) => c.ok).length}/${report.checks.length} checks passed · auth=${report.auth} · ${report.serverVersion ?? 'unknown version'}`,
);
if (SAVE) {
  mkdirSync(dirname(SAVE), { recursive: true });
  writeFileSync(SAVE, JSON.stringify(report, null, 2));
  console.log(`report saved to ${SAVE}`);
}
process.exit(hardFailure ? 1 : 0);
