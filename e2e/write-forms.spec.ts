import { expect, test, type Page } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { Forms, STEPS } from './forms';

/** What the forms send, for the check of a server's body rules (scripts/live/write-contract.mjs). */
const BODIES = 'e2e/form-bodies.json';

/**
 * Every write form of the portal against the mock, which refuses a body as IRIS does
 * (src/mocks/writeContract.ts). live/write-forms.spec.ts clicks the same steps on a real instance.
 */
test.describe('every write form', () => {
  let page: Page;
  let forms: Forms;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    const go = (path: string) => page.goto(`/#${path}`);
    forms = new Forms(page, {
      go,
      mgr: '/usr/irissys/mgr/',
      pid: 'jdoe',
      live: false,
    });
    await go('/login');
    await page.getByRole('button', { name: /Try the demo/ }).click();
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  });
  test.afterAll(() => page.close());

  for (const step of STEPS)
    test(step, async () => {
      test.slow();
      await forms[step]();
    });

  test('no write of the source is left out', () => {
    expect(forms.notSent(['POST /v2/database-dir/info', 'POST /v2/security/audit/records'])).toEqual([]);
  });

  test('form-bodies.json holds what the forms send (UPDATE_FORM_BODIES=1 writes it)', () => {
    const sent = forms.bodies();
    if (process.env.UPDATE_FORM_BODIES) writeFileSync(BODIES, `${JSON.stringify(sent, null, 2)}\n`);
    expect(sent).toEqual(JSON.parse(readFileSync(BODIES, 'utf8')));
  });
});
