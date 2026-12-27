import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Forms, STEPS } from '../forms';
import { account, signIn } from './live';

/**
 * Every write form of the portal clicked once on a real instance (write-forms.spec.ts runs the
 * same steps on the mock). Opt-in twice, like writes.spec.ts: IRIS_URL and LIVE_MUTATE=1. It
 * creates objects named ApertureForm*, switches the journal, and switches auditing and the task
 * manager off and on: for a throwaway instance. IRIS_SPARE_PID names a process that may be
 * suspended and terminated; without it those three buttons are not clicked. With LIVE_EVIDENCE set to
 * a folder, the writes IRIS accepted go there (write-forms.json, read by scripts/coverage-doc.mjs).
 */
test.skip(!process.env.IRIS_URL, 'IRIS_URL is not set: the live run is opt-in');

test.describe('every write form on IRIS @mutate', () => {
  let page: Page;
  let forms: Forms;
  const pid = process.env.IRIS_SPARE_PID;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage({ baseURL: test.info().project.use.baseURL });
    const go = (path: string) => page.goto(path);
    forms = new Forms(page, { go, mgr: process.env.IRIS_MGR ?? '/usr/irissys/mgr/', pid, live: true });
    await signIn(page, account('admin')!);
  });
  test.afterAll(async () => {
    await page.close();
    const folder = process.env.LIVE_EVIDENCE;
    if (!folder) return;
    const accepted: Record<string, number> = {};
    for (const w of forms.writes) if (w.status < 300) accepted[w.op] = w.status;
    mkdirSync(folder, { recursive: true });
    const run = {
      capturedAt: new Date().toISOString().slice(0, 10),
      accepted: Object.fromEntries(Object.entries(accepted).sort()),
    };
    writeFileSync(join(folder, 'write-forms.json'), `${JSON.stringify(run, null, 2)}\n`);
  });

  for (const step of STEPS)
    test(step, async () => {
      test.setTimeout(300_000);
      await forms[step]();
    });

  test('no write of the source is left out', () => {
    const except = ['POST /v2/database-dir/info', 'POST /v2/security/audit/records', 'PUT /v2/license/key'];
    if (!pid) except.push(...['suspend', 'resume', 'terminate'].map((a) => `POST /v2/process/${a}`));
    expect(forms.notSent(except)).toEqual([]);
  });
});
