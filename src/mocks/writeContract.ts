/**
 * The body check of the SysAdmin API, as IRIS makes it before it does anything: which operations
 * need a JSON body, which fields they know and which they require. The rules are the record a real
 * IRIS gave (write-contract.json, scripts/live/write-contract.mjs), never written by hand, so a
 * form that a real server would refuse is refused here too, in the tests and in the demo.
 */
import { HttpResponse } from 'msw';
import record from './write-contract.json';

interface Field {
  /** always, or create: only while the object does not exist. */
  required?: 'always' | 'create';
  /** Absent for a plain value. */
  type?: 'object' | 'list';
  /** What the object, or each item of the list, holds; absent for a list of plain values. */
  fields?: Record<string, Field>;
  /** Any field goes. */
  open?: boolean;
}
export interface WriteOperation {
  body: boolean;
  fields?: Record<string, Field>;
  open?: boolean;
}

export const writeOperations = record.operations as Record<string, WriteOperation>;

interface Problem {
  code: number;
  id: string;
  text: string;
  params?: string[];
}
const unexpected = (name: string): Problem => ({
  code: 40307,
  id: 'UnexpectedRequestBodyField',
  text: `Field '${name}' was not expected in the request body.`,
  params: [name],
});
const missing = (name: string): Problem => ({
  code: 40301,
  id: 'MissingRequestBodyField',
  text: `Field '${name}' is required in the request body.`,
  params: [name],
});
const needsObject = (name: string): Problem => ({
  code: 40308,
  id: 'RequestBodyFieldShouldBeObject',
  text: `Field '${name}' needs to be an object, not a literal type. Check the API documentation.`,
  params: [name],
});
const needsLiteral = (name: string): Problem => ({
  code: 40309,
  id: 'RequestBodyFieldShouldBeLiteral',
  text: `Field '${name}' needs to be a literal type, not an object. Check the API documentation.`,
  params: [name],
});

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** What IRIS finds wrong with `value`; the first unknown field alone, or everything else together. */
function problems(
  value: Record<string, unknown>,
  fields: Record<string, Field>,
  open: boolean,
  exists: boolean,
  parent = '',
): Problem[] {
  const out: Problem[] = [];
  const nameOf = (key: string) => (parent ? `${parent}.${key}` : key);
  for (const [key, v] of Object.entries(value)) {
    const field = fields[key];
    if (!field) {
      if (open) continue;
      return [unexpected(nameOf(key))];
    }
    if (!field.type) {
      if (isObject(v)) out.push(needsLiteral(nameOf(key)));
      continue;
    }
    if (!isObject(v)) {
      out.push(needsObject(nameOf(key)));
      continue;
    }
    if (field.type === 'object') {
      out.push(...problems(v, field.fields ?? {}, !!field.open, exists, nameOf(key)));
      continue;
    }
    // IRIS looks at the first item of a list only.
    const first: unknown = Array.isArray(v) ? v[0] : undefined;
    if (first === undefined) continue;
    const item = `${nameOf(key)}[0]`;
    if (!field.fields) {
      if (isObject(first)) out.push(needsLiteral(item));
    } else if (!isObject(first)) out.push(needsObject(item));
    else out.push(...problems(first, field.fields, !!field.open, exists, item));
  }
  for (const [key, field] of Object.entries(fields))
    if (!(key in value) && (field.required === 'always' || (field.required === 'create' && !exists)))
      out.push(missing(nameOf(key)));
  return out;
}

function refusal(status: number, found: Problem[]): Response {
  const errors = found.map(({ code, id, text, params }) => ({
    error: `ERROR #${code}: ${text}`,
    code,
    domain: '%ObjectErrors',
    id,
    ...(params ? { params } : {}),
  }));
  return HttpResponse.json(
    { status: { errors, summary: errors.map((e) => e.error).join('\r\n') }, console: [], result: {} },
    { status },
  );
}

/**
 * The answer IRIS gives instead of running the operation, or null when it accepts the body.
 * `exists` says whether the object of the request is there already; it is asked only when a field
 * is required for a new one.
 */
export async function refuseBody(
  method: string,
  path: string,
  request: Request,
  exists: () => Promise<boolean>,
): Promise<Response | null> {
  const op = writeOperations[`${method.toUpperCase()} ${path}`];
  if (!op?.body) return null;
  if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/json')
    return refusal(415, [
      {
        code: 40330,
        id: 'ExpectedApplicationJSON',
        text: 'Expected the request content type to be application/json',
      },
    ]);
  const text = await request.clone().text();
  if (!text)
    return refusal(400, [{ code: 16003, id: 'PostedDataNoContent', text: 'HTTP POST has no content' }]);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = {}; // IRIS reads what is not JSON as an empty object
  }
  const fields = op.fields ?? {};
  const forCreation = Object.values(fields).some((f) => f.required === 'create');
  const found = problems(isObject(body) ? body : {}, fields, !!op.open, forCreation ? await exists() : false);
  return found.length ? refusal(400, found) : null;
}
