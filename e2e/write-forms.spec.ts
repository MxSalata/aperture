import { expect, test, type Page } from '@playwright/test';
import { Forms, STEPS } from './forms';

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
});
