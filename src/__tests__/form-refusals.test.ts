import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { writeOperations } from '@/mocks/writeContract';
import { formRefusals } from '../../scripts/live/form-refusals.mjs';

type Forms = Parameters<typeof formRefusals>[1];
const forms = JSON.parse(readFileSync('e2e/form-bodies.json', 'utf8')) as Forms;
const COUNT = 'POST /v2/security/audit/event/clear-count';
const RESOURCE = 'PUT /v2/security/resource';

/** What decides whether the check of the write contract fails a build (scripts/live/write-contract.mjs). */
describe('the forms against the body rules of a server', () => {
  it('finds nothing with the recorded rules', () => {
    expect(formRefusals(writeOperations, forms)).toEqual([]);
  });

  it('finds nothing when a newer server takes more', () => {
    const rules = {
      ...writeOperations,
      [COUNT]: { body: false },
      [RESOURCE]: { body: true, fields: { ...writeOperations[RESOURCE].fields, Owner: {} } },
    };
    expect(formRefusals(rules, forms)).toEqual([]);
  });

  it('names the form a server would refuse', () => {
    const { Description: _gone, ...fields } = writeOperations[RESOURCE].fields!;
    const rules = {
      ...writeOperations,
      [RESOURCE]: { body: true, fields: { ...fields, Owner: { required: 'create' } } },
    };
    expect(formRefusals(rules, forms)).toEqual([
      `${RESOURCE}: Description is not expected`,
      `${RESOURCE}: Owner is required`,
    ]);
  });

  it('would have named the forms of 1.7.3', () => {
    const old: Forms = {
      [COUNT]: [{}],
      'POST /v2/security/user': [{ body: { Name: null, Password: null } }],
      'POST /v2/database-dir/truncate': [{ body: {} }],
    };
    expect(formRefusals(writeOperations, old).join('\n')).toMatch(
      /clear-count: needs a JSON body[\s\S]*user: Name is not expected[\s\S]*truncate: TargetSize is required/,
    );
  });
});
