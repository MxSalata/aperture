import { describe, expect, it } from 'vitest';
import {
  exampleFromSchema,
  loadSpec,
  requestBodySchema,
  resolveSchema,
  resultSchema,
  groupLabel,
  SCHEMA_NODES,
  type JsonSchema,
  type OpenApiDoc,
} from '../openapi';
import { findIndexedOperation, index } from '../specIndex';

describe('openapi helpers', () => {
  it('indexes every operation with its privileges', () => {
    expect(index.operations.length).toBe(273);
    const op = findIndexedOperation('GET', '/v2/security/users');
    expect(op?.privileges).toEqual(['%Admin_Secure:U']);
    expect(findIndexedOperation('POST', '/v2/database-dir/compact')?.async).toBe(true);
  });
  it('labels groups', () => {
    expect(groupLabel('/v2/database-dir')).toBe('Local databases');
  });
  it('generates examples from response schemas', async () => {
    const doc = await loadSpec();
    const schema = resultSchema(doc, 'GET', '/v2/processes');
    const ex = exampleFromSchema(doc, schema) as Record<string, unknown>[];
    expect(Array.isArray(ex)).toBe(true);
    expect(ex[0]).toHaveProperty('Pid');
  });
  it('keeps generated values inside an enum', async () => {
    const doc = await loadSpec();
    const rows = exampleFromSchema(doc, resultSchema(doc, 'GET', '/v2/ecp/application-servers')) as {
      Status?: string;
    }[];
    const allowed = ['Normal', 'Trouble', 'Recovering', 'Restart', 'DeadCleanup', 'Invalid'];
    expect(rows.length).toBeGreaterThan(1);
    for (const r of rows) expect(allowed).toContain(r.Status);
  });
});

describe('a description that somebody else wrote', () => {
  /** Ten properties, `a` to `j`, of the same schema. */
  const ten = (schema: JsonSchema) =>
    Object.fromEntries([...'abcdefghij'].map((name) => [name, schema])) as Record<string, JsonSchema>;
  const ref = (name: string): JsonSchema => ({ $ref: `#/definitions/${name}` });
  const doc = (definitions: Record<string, JsonSchema>) => ({ definitions }) as unknown as OpenApiDoc;
  const inTime = (work: () => unknown) => {
    const started = performance.now();
    const value = work();
    expect(performance.now() - started).toBeLessThan(1_000);
    return value;
  };

  it('stops at a schema inside itself', () => {
    const d = doc({
      Person: {
        type: 'object',
        properties: {
          Name: { type: 'string', example: 'Jo' },
          Boss: ref('Person'),
          Team: { type: 'array', items: ref('Person') },
          Address: ref('Address'),
          Home: ref('Address'),
        },
      },
      Address: { type: 'object', properties: { Town: { type: 'string', example: 'York' } } },
    });
    // The same schema twice side by side is not one inside the other.
    expect(exampleFromSchema(d, ref('Person'))).toEqual({
      Name: 'Jo',
      Boss: null,
      Team: [],
      Address: { Town: 'York' },
      Home: { Town: 'York' },
    });
    expect(
      inTime(() => exampleFromSchema(doc({ A: { type: 'object', properties: ten(ref('A')) } }), ref('A'))),
    ).toEqual(Object.fromEntries([...'abcdefghij'].map((name) => [name, null])));
  });

  it('is read only so far, however much each level names the next', () => {
    const levels = Object.fromEntries(
      Array.from({ length: 9 }, (_, i) => [
        `L${i}`,
        { type: 'object', properties: ten(i < 8 ? ref(`L${i + 1}`) : { type: 'string' }) },
      ]),
    ) as Record<string, JsonSchema>;
    const example = inTime(() => exampleFromSchema(doc(levels), ref('L0')));
    expect(JSON.stringify(example).length).toBeLessThan(20 * SCHEMA_NODES);
    // Without a reference too.
    let deep: JsonSchema = { type: 'string' };
    for (let i = 0; i < 9; i++) deep = { type: 'object', properties: ten(deep) };
    inTime(() => exampleFromSchema(doc({}), deep));
  });

  it('counts how much an example holds, so that one named hundreds of times does not fill the memory', () => {
    const big = Array.from({ length: 20_000 }, (_, i) => i);
    const many = Object.fromEntries(
      Array.from({ length: 500 }, (_, i) => [`p${i}`, { $ref: '#/components/schemas/Big' }]),
    );
    const named = { type: 'object', properties: many };
    for (const Big of [
      { type: 'array', example: big },
      { enum: [big] },
      { type: 'string', default: 'x'.repeat(100_000) },
      // Left out of an example, and read each time all the same
      {
        type: 'object',
        properties: Object.fromEntries(big.map((n) => [`r${n}`, { type: 'string', readOnly: true }])),
      },
    ]) {
      const doc = { components: { schemas: { Big } } } as unknown as OpenApiDoc;
      const walk = { left: SCHEMA_NODES, open: new Set<string>() };
      expect(JSON.stringify(exampleFromSchema(doc, named as JsonSchema, { walk })).length).toBeLessThan(
        50 * SCHEMA_NODES,
      );
      expect(walk.left).toBeLessThanOrEqual(0);
    }
  });

  it('ends where "allOf" leads back to itself or doubles at each level', () => {
    const d = doc({
      Self: { allOf: [ref('Self'), { properties: { Id: { type: 'integer', default: 7 } } }] },
      ...Object.fromEntries(
        Array.from({ length: 40 }, (_, i) => [`D${i}`, { allOf: [ref(`D${i + 1}`), ref(`D${i + 1}`)] }]),
      ),
      D40: { properties: { Id: { type: 'integer', default: 7 } } },
    });
    expect(Object.keys(resolveSchema(d, ref('Self')).properties ?? {})).toEqual(['Id']);
    expect(exampleFromSchema(d, ref('Self'))).toEqual({ Id: 7 });
    inTime(() => exampleFromSchema(d, ref('D0')));
    inTime(() => resolveSchema(d, ref('D0')));
  });

  it('has room for every schema of the SysAdmin API, ten times over', async () => {
    const spec = await loadSpec();
    for (const { method, path } of index.operations)
      for (const schema of [requestBodySchema(spec, method, path), resultSchema(spec, method, path)]) {
        const walk = { left: SCHEMA_NODES, open: new Set<string>() };
        exampleFromSchema(spec, schema, { walk });
        expect(walk.left, `${method} ${path}`).toBeGreaterThan(0.9 * SCHEMA_NODES);
        expect(walk.open.size).toBe(0);
      }
  });
});
