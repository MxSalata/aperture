#!/usr/bin/env node
/**
 * A large messages.log rotates on a real IRIS: the wording index must keep the entries, take the
 * new file up at once, and rebuild itself when the rotated file is deleted. It writes to the
 * instance's log files, so it is for a throwaway container only.
 *
 *   IRIS_URL=http://localhost:52773 IRIS_USER=_SYSTEM IRIS_PASSWORD=... \
 *     node scripts/live/rotation-check.mjs CONTAINER [entries]
 */
import { execFileSync } from 'node:child_process';

const [container, count = '12000'] = process.argv.slice(2);
const { IRIS_URL = 'http://localhost:52773', IRIS_USER, IRIS_PASSWORD } = process.env;
if (!container || !IRIS_USER || !IRIS_PASSWORD) {
  console.error(
    'Usage: IRIS_USER=.. IRIS_PASSWORD=.. node scripts/live/rotation-check.mjs CONTAINER [entries]',
  );
  process.exit(2);
}
const N = Number(count);
const Authorization = `Basic ${Buffer.from(`${IRIS_USER}:${IRIS_PASSWORD}`).toString('base64')}`;
const MGR = '/usr/irissys/mgr';
const ROTATED = 'messages.old_19990101';

const inside = (script, input) =>
  execFileSync('docker', ['exec', '-i', container, 'bash', '-c', script], { input });
async function call(method, path) {
  const started = Date.now();
  const res = await fetch(`${IRIS_URL}/api/aperture/logs/${path}`, { method, headers: { Authorization } });
  const text = await res.text();
  if (res.status !== 200) throw new Error(`${method} ${path}: HTTP ${res.status} ${text.slice(0, 200)}`);
  return { ...JSON.parse(text), ms: Date.now() - started };
}
/** Refreshes until nothing waits; the longest one, in ms. */
async function refresh() {
  let longest = 0;
  for (let i = 0; i < 20; i++) {
    const done = await call('POST', 'index');
    longest = Math.max(longest, done.ms);
    if (!done.stale) return longest;
  }
  throw new Error('still not up to date after 20 refreshes');
}
function check(name, ok, detail) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${detail}`);
  if (!ok) process.exitCode = 1;
}
const entriesOf = (status, id) => status.files.find((f) => f.id === id)?.lines ?? 0;

// Entries worded alike, only the numbers differ: the dearest case for the index.
const stamp = (i) => new Date(Date.UTC(1999, 0, 1) + i * 1000).toISOString();
const entries = (n, text) =>
  Array.from({ length: n }, (_, i) => {
    const t = stamp(i);
    return `${t.slice(5, 7)}/${t.slice(8, 10)}/${t.slice(2, 4)}-${t.slice(11, 19)}:000 (${1000 + i}) 0 [Generic.Event] ${text}, entry ${i}\n`;
  }).join('');
// The time in the wording: a second run on the same instance must not look like the first one's log.
const wording = `Rotation check ${Date.now()}`;
const lines = entries(N, wording);

inside(`cat > ${MGR}/messages.log`, lines);
console.log(`     ${N} entries indexed, the longest call ${await refresh()} ms`);

inside(
  `mv ${MGR}/messages.log ${MGR}/${ROTATED}; cat > ${MGR}/messages.log`,
  lines.slice(0, lines.indexOf('\n', 1000) + 1),
);
const afterRotation = await refresh();
let status = await call('GET', 'index');
check(
  'the rotated log keeps its entries',
  entriesOf(status, ROTATED) >= N && status.hidden === 0 && afterRotation < 15_000,
  `${entriesOf(status, ROTATED)} of ${N}, ${afterRotation} ms`,
);
const similar = await call('GET', 'similar?file=messages.log&offset=0&limit=5');
check(
  'a search names the file by its name today',
  similar.matches.length > 0 && similar.matches.every((m) => ['messages.log', ROTATED].includes(m.file)),
  similar.matches.map((m) => m.file).join(', '),
);

inside(`rm ${MGR}/${ROTATED}`);
status = await call('GET', 'index');
check('entries of a deleted log are hidden at once', status.hidden >= N, `${status.hidden} hidden`);
const rebuild = await refresh();
status = await call('GET', 'index');
check(
  'and the index is built again without them',
  status.hidden === 0 && !status.stale && rebuild < 15_000,
  `${status.lines} entries, the longest call ${rebuild} ms`,
);

// A deleted log too small for a rebuild: its entries, nearer than most live ones, must not crowd those out.
const moved = (when) =>
  `The licence server moved to another machine and every client has to sign in again before ${when}`;
const others = 12;
const first = entries(N / 2, wording);
inside(`cat > ${MGR}/${ROTATED}`, entries(400, moved('noon')));
inside(`cat > ${MGR}/messages.log`, first + entries(1, moved('noon')) + entries(others, moved('midnight')));
await refresh();
inside(`rm ${MGR}/${ROTATED}`);
status = await call('GET', 'index');
const { summary, matches, ms } = await call(
  'GET',
  `similar?file=messages.log&offset=${Buffer.byteLength(first)}&limit=100`,
);
check(
  'entries of a deleted log do not hide the live ones worded alike',
  status.hidden === 400 && !status.stale && summary.similar === others + 1 && !summary.capped,
  `${summary.similar} of ${others + 1} seen, ${matches.length} matches, ${status.hidden} hidden, ${ms} ms`,
);
