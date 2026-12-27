#!/usr/bin/env node
// What a real IRIS accepts in the body of every write operation of the SysAdmin API: which
// operations need a body at all, the fields it knows, the ones it requires (always, or only when the
// object does not exist yet), and which are objects or lists. The mock refuses what this record
// refuses (src/mocks/writeContract.ts), so a form the real server would turn down fails the tests
// and the demo too.
//
// IRIS validates a body before it does anything, and names the first field it does not know. So a
// field is probed next to one that cannot exist: the refusal names one or the other, and nothing is
// written. Only the question "what is required?" sends an empty object, which IRIS takes where
// nothing is; those go to names that do not exist, and what they create is deleted again. A few
// operations take no body and so really run (a journal switch, the task manager's suspend, undone
// at the end). Hence: a throwaway instance only, and --mutate to say so.
//
//   node --env-file=$HOME/.aperture/iris-live.env scripts/live/write-contract.mjs --mutate --record
//   node --env-file=$HOME/.aperture/iris-live.env scripts/live/write-contract.mjs --mutate --check
//
// --record writes src/mocks/write-contract.json. --check says where the server differs from it, and
// exits 1 only when the server would refuse a body that a form of the portal sends
// (e2e/form-bodies.json): a newer IRIS may take more than the record says, and that breaks nothing.
// CI runs it against the image it publishes.
import { readFileSync, writeFileSync } from 'node:fs';
import { formRefusals } from './form-refusals.mjs';
import { account, basicHeader, http } from './lib.mjs';
import { doc, index, resolveSchema } from './spec.mjs';

const FILE = new URL('../../src/mocks/write-contract.json', import.meta.url);
const FORMS = new URL('../../e2e/form-bodies.json', import.meta.url);
const argv = process.argv.slice(2);
const mode = argv.includes('--record') ? 'record' : argv.includes('--check') ? 'check' : null;
if (!mode || !argv.includes('--mutate')) {
  console.error('usage: write-contract.mjs --mutate --record | --check   (a throwaway instance only)');
  process.exit(2);
}
const admin = account('admin');
if (!admin) {
  console.error('IRIS_USER / IRIS_PASSWORD are not set');
  process.exit(2);
}
const auth = basicHeader(admin);

const UNKNOWN = 'ApertureUnknownField';
/** Query values no object of a fresh instance has. */
const NOWHERE = {
  dir: '/tmp/aperture-probe-none/',
  file: '/tmp/aperture-probe-none.log',
  namespace: 'USER',
  id: '999999999',
  port: '1',
  service: 'CSP',
};
/** IRIS looks for a key file before it reads the body: any file will do, and it is never opened. */
const KEY_FILE = '/usr/irissys/iris.cpf';
const NOWHERE_NAME = {
  '/v2/web-app': '/aperture-probe-none',
  '/v2/wallet/secret': 'ApertureProbeNone.none',
};
/** The smallest body each of these is created from, to ask what an edit of an existing one requires. */
const CREATE = {
  '/v2/database': { Directory: '/tmp/aperture-probe-none/' },
  '/v2/license/server': { Address: '127.0.0.1', Port: 4002 },
  '/v2/namespace': { Globals: 'USER', Routines: 'USER' },
  '/v2/namespace/global-mapping': { Database: 'USER' },
  '/v2/namespace/package-mapping': { Database: 'USER' },
  '/v2/namespace/routine-mapping': { Database: 'USER' },
  '/v2/security/resource': { Description: '', PublicPermission: 'U' },
  '/v2/security/ssl-configuration': { Type: 0, VerifyPeer: 0, Enabled: true },
  '/v2/wallet/collection': { UseResource: '%Admin_Manage:USE', EditResource: '%Admin_Secure:USE' },
  '/v2/web-app': { NameSpace: 'USER' },
  '/v2/wqm-category': { DefaultWorkers: 1, MaxActiveWorkers: 1, MaxTotalWorkers: 1 },
};
/** Fields servers take under a name the specification does not have (lib/quirks.ts). */
const EXTRA = { '/v2/security/oauth2/client/client-configuration': ['ServerDefinition'] };

function urlOf(op) {
  const q = new URLSearchParams();
  for (const p of op.params.filter((x) => x.in === 'query' && x.required))
    q.set(
      p.name,
      p.name === 'file' && op.path.includes('/encryption/')
        ? KEY_FILE
        : (NOWHERE_NAME[op.path] ?? NOWHERE[p.name] ?? 'ApertureProbeNone'),
    );
  const served = op.path === '/v2/security/oauth2/revoke' ? '/v2/security/oauth2/server/revoke' : op.path;
  return q.size ? `${served}?${q}` : served;
}
const send = (op, body, url = urlOf(op)) => http(op.method, url, { auth, body });
const errors = (answer) => answer.json?.status?.errors ?? [];
const named = (answer, code) =>
  errors(answer)
    .filter((e) => e.code === code)
    .map((e) => String(e.params?.[0] ?? ''));
const UNEXPECTED = 40307;
const MISSING = 40301;
const NEEDS_OBJECT = 40308;
const NEEDS_LITERAL = 40309;

/** `{a: {b: value}}` for the path ['a', 'b'], a list item at each '[]'. */
const nest = (path, value) => path.reduceRight((v, key) => (key === '[]' ? [v] : { [key]: v }), value);
const label = (path) => path.reduce((s, key) => (key === '[]' ? `${s}[0]` : s ? `${s}.${key}` : key), '');

async function describe(op, path, schema, extra = []) {
  const s = resolveSchema(schema);
  const names = [...new Set([...Object.keys(s.properties ?? {}), ...extra])];
  const fields = {};
  for (const name of names) {
    const here = [...path, name];
    const probe = await send(op, nest(path, { [name]: 1, [UNKNOWN]: 1 }));
    const refused = named(probe, UNEXPECTED);
    if (refused.includes(label(here))) continue; // the specification has it, the server does not
    const sub = resolveSchema(s.properties?.[name]);
    const list = sub.type === 'array';
    const guess = list || sub.type === 'object' || !!sub.properties;
    const wrong = await send(op, nest(here, guess ? 1 : {}));
    const isObject = guess
      ? named(wrong, NEEDS_OBJECT).includes(label(here))
      : !named(wrong, NEEDS_LITERAL).includes(label(here));
    fields[name] = isObject ? { type: list ? 'list' : 'object' } : {};
    if (!isObject) continue;
    const inner = list ? [...here, '[]'] : here;
    if (list) {
      // A list of plain values, or of objects?
      const item = await send(op, nest(inner, 1));
      if (!named(item, NEEDS_OBJECT).includes(label(inner))) continue;
    }
    const open = await send(op, nest(inner, { [UNKNOWN]: 1 }));
    if (!named(open, UNEXPECTED).includes(label([...inner, UNKNOWN]))) {
      fields[name].open = true; // any field goes
      continue;
    }
    const described = await describe(op, inner, list ? sub.items : s.properties?.[name]);
    const missing = named(await send(op, nest(inner, {})), MISSING);
    for (const [k, f] of Object.entries(described))
      if (missing.includes(label([...inner, k]))) f.required = 'always';
    fields[name].fields = described;
  }
  return fields;
}

async function record(op) {
  const bare = await http(op.method, urlOf(op), { auth });
  if (bare.status === 404 && !bare.json) return { served: false };
  if (bare.status === 405) return { served: false };
  if (bare.status !== 415) return { body: false };
  const schema =
    doc.paths[op.path]?.[op.method.toLowerCase()]?.requestBody?.content?.['application/json']?.schema;
  // No refusal of an unknown field: IRIS takes any (clear-count), or what it knows depends on
  // another field (ext-lang-server's Type). No schema: the specification names no field to ask about.
  const unknown = await send(op, { [UNKNOWN]: 1 });
  const open = !schema || !named(unknown, UNEXPECTED).includes(UNKNOWN);
  const fields = open ? {} : await describe(op, [], schema, EXTRA[op.path]);
  const entry = { body: true, ...(open ? { open } : {}), fields };
  const missing = named(await send(op, {}), MISSING);
  let stillMissing = missing;
  if (missing.length && op.method === 'PUT' && CREATE[op.path]) {
    const made = await send(op, CREATE[op.path]);
    if (made.status !== 201)
      throw new Error(
        `${op.path}: could not create the probe object (${made.status} ${JSON.stringify(errors(made))})`,
      );
    stillMissing = named(await send(op, {}), MISSING);
  }
  for (const name of missing) {
    fields[name] ??= {}; // required, and not in the specification
    fields[name].required = stillMissing.includes(name) ? 'always' : 'create';
  }
  if (op.method === 'PUT' && doc.paths[op.path]?.delete) await http('DELETE', urlOf(op), { auth });
  return entry;
}

const info = await http('GET', '/info', { auth });
if (info.status !== 200) {
  console.error(`GET /info answered ${info.status}`);
  process.exit(1);
}
const serverVersion = (info.json?.result ?? info.json)?.serverVersion ?? null;
const operations = {};
for (const op of index.operations.filter(
  (o) => o.path.startsWith('/v2/') && ['POST', 'PUT', 'DELETE'].includes(o.method),
))
  operations[`${op.method} ${op.path}`] = await record(op);
await http('POST', '/v2/task/manager/resume', { auth });

if (mode === 'record') {
  const about =
    'What IRIS accepts in the body of each write operation, recorded by scripts/live/write-contract.mjs --record. body false: none is read. A field without a type is a plain value; open: any further field goes; required create: only while the object does not exist.';
  writeFileSync(
    FILE,
    `${JSON.stringify({ about, serverVersion, capturedAt: new Date().toISOString().slice(0, 10), operations }, null, 2)}\n`,
  );
  console.log(`${Object.keys(operations).length} write operations recorded from ${serverVersion}`);
} else {
  const recorded = JSON.parse(readFileSync(FILE, 'utf8')).operations;
  const flat = (v, path = '', out = {}) => {
    if (v && typeof v === 'object' && Object.keys(v).length)
      for (const [k, x] of Object.entries(v)) flat(x, path ? `${path} > ${k}` : k, out);
    else out[path] = JSON.stringify(v);
    return out;
  };
  const a = flat(recorded);
  const b = flat(operations);
  const different = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]).sort();
  for (const k of different)
    console.log(`${k}: recorded ${a[k] ?? 'nothing'}, the server says ${b[k] ?? 'nothing'}`);
  const note = (kind, text) => console.log(process.env.GITHUB_ACTIONS ? `::${kind}::${text}` : text);
  const refused = formRefusals(operations, JSON.parse(readFileSync(FORMS, 'utf8')));
  if (!different.length)
    console.log(`The write contract holds: ${Object.keys(operations).length} operations on ${serverVersion}`);
  else
    note(
      'warning',
      `${different.length} differences from the recorded write contract on ${serverVersion}: record it again when this is the version to follow`,
    );
  for (const text of refused) note('error', `This IRIS would refuse a form: ${text}`);
  if (!refused.length) console.log('Every body the forms send is one this IRIS takes');
  process.exitCode = refused.length ? 1 : 0;
}
