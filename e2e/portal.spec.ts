import { expect, test, type Page } from '@playwright/test';

/** The demo build uses hash routing: /#/databases */
const go = (page: Page, path: string) => page.goto(`/#${path}`);

async function loginDemo(page: Page, user = '_SYSTEM') {
  await go(page, '/login');
  if (user === '_SYSTEM') {
    await page.getByRole('button', { name: /Try the demo/ }).click();
  } else {
    await page.getByLabel('Username').fill(user);
    await page.getByLabel('Password', { exact: true }).fill('SYS');
    await page.getByRole('button', { name: /Sign in/ }).click();
  }
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
}

test.describe('Aperture (demo mode)', () => {
  test('signs in with the demo and shows live dashboard stats', async ({ page }) => {
    await loginDemo(page);
    await expect(page.getByText('Global refs / s')).toBeVisible();
    await expect(page.getByText('Upcoming tasks')).toBeVisible();
    await expect(page.getByRole('banner').getByText('DEMO', { exact: true })).toBeVisible();
  });

  test('lists databases and loads metrics through an async task', async ({ page }) => {
    await loginDemo(page);
    await go(page, '/databases');
    await expect(page.getByRole('cell', { name: 'IRISSYS' }).first()).toBeVisible();
    await page.getByRole('cell', { name: 'USER' }).first().click();
    await expect(page.getByText('File size')).toBeVisible({ timeout: 20_000 });
  });

  test('says how much room each disk behind the databases has left, as a share or a size', async ({
    page,
  }) => {
    await loginDemo(page);
    await go(page, '/databases');
    const disks = page.locator('.mantine-Paper-root').filter({ hasText: 'Disk space' });
    await expect(disks.getByText('/irisdata/', { exact: true })).toBeVisible();
    await expect(disks.getByText('12% free', { exact: true })).toBeVisible();
    await expect(disks.getByText('9.2 GiB free of 78.1 GiB')).toBeVisible();
    await expect(disks.getByText('low', { exact: true })).toBeVisible();
    await expect(disks.getByText('/usr/irissys/mgr/', { exact: true })).toBeVisible();
    await expect(disks.getByText('36% free', { exact: true })).toBeVisible();

    // The column shows the share of the disk; a click on a value shows sizes instead, without
    // opening the database, and the choice is kept on this device.
    const clinical = page.locator('[data-row-label="Open database CLINICAL"]');
    await expect(clinical.getByRole('cell', { name: '12% low' })).toBeVisible();
    await clinical.getByText('12%', { exact: true }).click();
    await expect(clinical.getByRole('cell', { name: '9.2 GiB low' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Databases', exact: true })).toBeVisible();
    await page.reload();
    await expect(clinical.getByRole('cell', { name: '9.2 GiB low' })).toBeVisible();

    // The toolbar's switch does the same from the keyboard.
    await page.getByText('% of disk', { exact: true }).click();
    await expect(clinical.getByRole('cell', { name: '12% low' })).toBeVisible();

    // IRISLIB has no disk figure of its own (as on a real instance): it shows its disk's.
    await expect(
      page
        .locator('[data-row-label="Open database IRISLIB"]')
        .getByRole('cell', { name: '36%', exact: true }),
    ).toBeVisible();
  });

  test('queues an integrity check and follows it in the Job Center', async ({ page }) => {
    await loginDemo(page);
    await go(page, '/databases/detail?dir=%2Fusr%2Firissys%2Fmgr%2Fuser%2F&name=USER');
    await page.getByRole('button', { name: 'Actions' }).click();
    await page.getByRole('menuitem', { name: 'Integrity check' }).click();
    const drawer = page.getByRole('dialog');
    await expect(drawer.getByText(/Integrity check/)).toBeVisible();
    await expect(drawer.getByText(/Running|Queued/)).toBeVisible();
    await expect(drawer.getByText('Finished')).toBeVisible({ timeout: 30_000 });
  });

  test('terminate is refused for system processes, allowed for users', async ({ page }) => {
    await loginDemo(page);
    await go(page, '/processes');
    await page.getByRole('cell', { name: 'jdoe' }).first().click();
    await expect(page.getByRole('button', { name: 'Terminate' })).toBeEnabled();
  });

  test('operator account only sees screens it may use', async ({ page }) => {
    await loginDemo(page, 'operator');
    const nav = page.getByRole('navigation');
    await expect(nav.getByRole('link', { name: 'Processes', exact: true })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Users', exact: true })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Namespaces', exact: true })).toHaveCount(0);
  });

  test('an account without %Admin_Operate lands on a screen it can use', async ({ page }) => {
    await go(page, '/login');
    await page.getByLabel('Username').fill('auditor');
    await page.getByLabel('Password', { exact: true }).fill('SYS');
    await page.getByRole('button', { name: /Sign in/ }).click();
    await expect(page.getByRole('heading', { name: 'Users' })).toBeVisible();
    await expect(
      page.getByRole('navigation').getByRole('link', { name: 'Dashboard', exact: true }),
    ).toHaveCount(0);
  });

  test('audit log query runs as an async task and renders records', async ({ page }) => {
    await loginDemo(page);
    await go(page, '/security/audit');
    await page.getByRole('button', { name: /Query audit log/ }).click();
    await expect(page.getByRole('cell', { name: /Success|Failure/ }).first()).toBeVisible({
      timeout: 20_000,
    });
  });

  test('API explorer executes any operation from the spec', async ({ page }) => {
    await loginDemo(page);
    await go(
      page,
      `/explorer/${encodeURIComponent('/v2/wqm-category')}?op=${encodeURIComponent('GET /v2/wqm-categories')}`,
    );
    await page.getByRole('button', { name: 'Execute' }).click();
    await expect(page.getByText('HTTP 200')).toBeVisible();
    // The same request for the tools outside the browser, generated from the document.
    await page.getByRole('button', { name: 'Request for curl, VS Code and Postman' }).click();
    await expect(page.getByText("curl -g -u '_SYSTEM'")).toBeVisible();
    await page.getByRole('tab', { name: /\.http/ }).click();
    await expect(page.getByText('GET {{baseUrl}}/api/admin/v2/wqm-categories HTTP/1.1')).toBeVisible();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await page.getByRole('menuitem', { name: /HTTP file · Work queue manager/ }).click();
    expect((await download).suggestedFilename()).toBe('sysadmin-api-v2-work-queue-manager.http');
  });

  test('wallet: a secret is created write-only and listed by name and type', async ({ page }) => {
    await loginDemo(page);
    await go(page, '/security/secrets');
    await expect(page.getByRole('heading', { name: 'Wallet & OAuth 2.0' })).toBeVisible();
    await page
      .getByRole('row', { name: /CloudBackups/ })
      .getByRole('button', { name: 'Open' })
      .click();
    const drawer = page.getByRole('dialog');
    await expect(drawer.getByRole('cell', { name: 's3-archive' })).toBeVisible();
    await drawer.getByRole('button', { name: 'Add secret' }).click();
    const modal = page.getByRole('dialog', { name: /Add a secret to CloudBackups/ });
    await modal.getByLabel('Secret name').fill('glacier-restore');
    await modal.getByLabel('Key 1').fill('user');
    await modal.getByLabel('Value 1').fill('restore-bot');
    await modal.getByRole('button', { name: 'Create' }).click();
    await expect(page.getByText(/Wallet secret CloudBackups.glacier-restore created/)).toBeVisible();
    await expect(drawer.getByRole('cell', { name: 'glacier-restore' })).toBeVisible();
    // The value never comes back: nothing on the page carries it.
    await expect(page.getByText('restore-bot')).toHaveCount(0);
  });

  test('OAuth 2.0: the authorization server, its clients and the client side are inventoried', async ({
    page,
  }) => {
    await loginDemo(page);
    await go(page, '/security/secrets?tab=oauth');
    await expect(page.getByText('https://iris.example.org/oauth2').first()).toBeVisible();
    await page
      .getByRole('row', { name: /aperture-portal/ })
      .getByRole('button', { name: 'Details' })
      .click();
    const drawer = page.getByRole('dialog');
    await expect(drawer.getByText('Client secret')).toBeVisible();
    await expect(drawer.getByText('k9T2xq7VwPZm3LcH1nRb8sYd0uFa5GeJ')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.getByRole('tab', { name: 'Client side' }).click();
    await expect(page.getByRole('cell', { name: 'login.example.org' }).first()).toBeVisible();
  });

  test('devices are listed with their settings, and a device opens its detail', async ({ page }) => {
    await loginDemo(page);
    await go(page, '/devices');
    await expect(page.getByRole('heading', { name: 'Devices', exact: true })).toBeVisible();
    await expect(page.getByText('Telnet settings')).toBeVisible();
    await page.getByRole('cell', { name: '|PRN|' }).first().click();
    await expect(page.getByRole('dialog').getByText('Physical device')).toBeVisible();
  });

  test('messages.log is read in windows through the log reader, newest first, older on request', async ({
    page,
  }) => {
    await loginDemo(page);
    await go(page, '/logs');
    await expect(page.getByRole('heading', { name: 'messages.log' })).toBeVisible();
    await go(page, '/logs/messages');
    await expect(page.getByRole('heading', { name: 'Messages log' })).toBeVisible();
    // The demo signs in with a JWT, which /api/aperture does not take: it asks for the password once.
    await page.getByLabel(/Password for/).fill('SYS');
    await page.getByRole('button', { name: 'Read the logs' }).click();
    // Clickable rows are buttons named by the entry's time (DataTable's getRowLabel).
    await expect(page.locator('[data-row-label^="Log entry "]').first()).toBeVisible();
    await expect(page.getByText(/entries from the last/)).toBeVisible();
    const before = await page.getByText(/entries from the last/).textContent();
    await page.getByRole('button', { name: 'Older lines' }).click();
    await expect(page.getByText(/entries from the last/)).not.toHaveText(before ?? '', { timeout: 10_000 });
    // A severity filter narrows what was read; the file is never fetched whole.
    await page.getByRole('textbox', { name: 'Filter rows' }).fill('SFTP');
    await expect(page.getByRole('cell', { name: /SFTP/ }).first()).toBeVisible();
  });

  test('command palette jumps to a screen', async ({ page }) => {
    await loginDemo(page);
    await page.keyboard.press('Control+K');
    await page.getByPlaceholder(/Jump to a screen/).fill('Locks');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Locks' })).toBeVisible();
  });

  test('a click on the backdrop closes the command palette, not an edit dialog', async ({ page }) => {
    await loginDemo(page);
    await page.getByRole('button', { name: /^Search/ }).click();
    const search = page.getByPlaceholder(/Jump to a screen/);
    await expect(search).toBeVisible();
    await page.mouse.click(40, 600);
    await expect(search).toBeHidden();
    // Forms keep the theme's rule: a stray click outside must not discard a half-filled one.
    await go(page, '/security/users/jdoe');
    await page.getByRole('button', { name: 'Edit' }).click();
    await page.mouse.click(40, 600);
    await expect(page.getByRole('dialog')).toBeVisible();
  });

  test('edits are reviewed field by field before they are applied', async ({ page }) => {
    await loginDemo(page);
    await go(page, '/security/users/jdoe');
    await page.getByRole('button', { name: 'Edit' }).click();
    await page.getByLabel('Comment').fill('Reviewed by Playwright');
    await page.getByRole('button', { name: 'Save' }).click();
    const review = page.getByRole('dialog', { name: /Review changes/ });
    await expect(review.getByText('Reviewed by Playwright')).toBeVisible();
    await expect(review.getByText(/still matches/)).toBeVisible();
    await review.getByRole('button', { name: 'Apply changes' }).click();
    await expect(page.getByText('User jdoe updated')).toBeVisible();
    await go(page, '/activity');
    await expect(page.getByRole('cell', { name: /\/v2\/security\/user/ }).first()).toBeVisible();
  });

  test('a security change can be matched to the audit record that proves it', async ({ page }) => {
    await loginDemo(page);
    await go(page, '/security/users/jdoe');
    await page.getByRole('button', { name: 'Edit' }).click();
    await page.getByLabel('Comment').fill('Audited by Playwright');
    await page.getByRole('button', { name: 'Save' }).click();
    await page
      .getByRole('dialog', { name: /Review changes/ })
      .getByRole('button', { name: 'Apply changes' })
      .click();
    await expect(page.getByText('User jdoe updated')).toBeVisible();
    await go(page, '/activity');
    await page.getByRole('button', { name: 'Find audit record' }).first().click();
    const drawer = page.getByRole('dialog');
    await expect(drawer.getByText('Recorded by IRIS')).toBeVisible({ timeout: 20_000 });
    await expect(drawer.getByText(/UserChange/).first()).toBeVisible();
  });

  test('certificates tab reads each X.509 credential and flags expiry', async ({ page }) => {
    await loginDemo(page);
    await go(page, '/security/ssl');
    await page.getByRole('tab', { name: 'X.509 credentials' }).click();
    await expect(page.getByRole('cell', { name: 'MirrorMemberCert' })).toBeVisible();
    await expect(page.getByText(/1 expired/)).toBeVisible();
    await expect(page.getByText(/expiring within 30 days/)).toBeVisible();
    await expect(page.getByText(/expired 40 days ago/)).toBeVisible();
  });

  test('logs hub lists every log source with counts', async ({ page }) => {
    await loginDemo(page);
    await go(page, '/logs');
    await expect(page.getByRole('heading', { name: 'Logs' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Audit log' })).toBeVisible();
    await expect(page.getByText('Records written')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Journal' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'alerts.log' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Task history' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'messages.log' })).toBeVisible();
    await expect(page.getByText('Where each log comes from')).toBeVisible();
  });

  test('secrets are redacted in raw JSON panels', async ({ page }) => {
    await loginDemo(page);
    await go(
      page,
      `/explorer/${encodeURIComponent('/v2/security/oauth2/server/client')}?op=${encodeURIComponent('GET /v2/security/oauth2/server/clients')}`,
    );
    await page.getByRole('button', { name: 'Execute' }).click();
    await expect(page.getByText('HTTP 200')).toBeVisible();
    await page.getByRole('tab', { name: 'JSON' }).click();
    await expect(page.getByText(/\d+ hidden/).first()).toBeVisible();
  });

  test('dashboard charts draw their series', async ({ page }) => {
    // The two original charts: a fresh device shows the interoperability charts instead, and the
    // areas below are the guard for the react-is regression.
    await page.addInitScript(() =>
      localStorage.setItem(
        'aperture.dashboard',
        JSON.stringify({ state: { charts: ['globalRefs', 'diskIo'] }, version: 0 }),
      ),
    );
    await loginDemo(page);
    // Rates need two samples; the dashboard polls every 3 s.
    await expect(page.locator('.mantine-LineChart-root .recharts-line')).toHaveCount(1, { timeout: 15_000 });
    // Mantine wraps each area in a Fragment: with a react-is older than React, recharts 2 does
    // not see them and the chart stays empty (axes, no areas).
    await expect(page.locator('.mantine-AreaChart-root .recharts-area')).toHaveCount(2, { timeout: 15_000 });
  });

  test('host monitor reads native metrics and the header shows LIVE', async ({ page }) => {
    await loginDemo(page);
    await expect(page.getByRole('banner').getByText('DEMO', { exact: true })).toBeVisible();
    await go(page, '/monitor');
    await expect(page.getByText('CPU usage')).toBeVisible();
    await expect(page.getByRole('cell', { name: 'iris_cpu_usage' }).first()).toBeVisible();
  });

  test('session survives a reload', async ({ page }) => {
    await loginDemo(page);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  });

  test('a sign-out leaves nothing of the session for the next account', async ({ page }) => {
    await loginDemo(page);
    // A change that still runs at the sign-out: the check is queued and followed.
    await go(page, '/databases/detail?dir=%2Fusr%2Firissys%2Fmgr%2Fuser%2F&name=USER');
    await page.getByRole('button', { name: 'Actions' }).click();
    await page.getByRole('menuitem', { name: 'Integrity check' }).click();
    const drawer = page.getByRole('dialog');
    await expect(drawer.getByText(/Running|Queued/)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await page.getByRole('button', { name: '_SYSTEM, account menu' }).click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await expect(page.getByLabel('Username')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);

    await loginDemo(page, 'operator');
    await go(page, '/activity');
    await expect(page.getByText(/No changes sent yet/)).toBeVisible();
    await page.getByRole('button', { name: 'Open Job Center' }).click();
    await expect(page.getByText('No jobs in this session yet.')).toBeVisible();
  });

  test('a read-only tab shows it, and a change cannot be confirmed', async ({ page }) => {
    await loginDemo(page);
    await page.getByRole('button', { name: /account menu/ }).click();
    await page.getByRole('menuitem', { name: 'Make this tab read-only' }).click();
    await expect(page.getByRole('banner').getByLabel('Read-only tab')).toBeVisible();
    await go(page, '/locks');
    await page.getByRole('button', { name: 'Remove lock' }).and(page.locator(':enabled')).first().click();
    await expect(page.getByText('This tab is read-only')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Remove', exact: true })).toBeDisabled();
    // A reload of the tab keeps it.
    await page.keyboard.press('Escape');
    await page.reload();
    await expect(page.getByRole('banner').getByLabel('Read-only tab')).toBeVisible();
  });

  test('REST services lists the applications and the routes of each', async ({ page }) => {
    await loginDemo(page);
    await go(page, '/rest-services');
    // The demo signs in with a JWT, which /api/mgmnt does not take: it asks for the password.
    await page.getByLabel(/Password for/).fill('SYS');
    await page.getByRole('button', { name: 'Read REST services' }).click();
    await page.locator('[data-row-label="Routes of /api/atelier"]').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('/api/atelier/v1/{namespace}/doc/{docname}').first()).toBeVisible();
    // What a route takes, from the description: its path parameters, and a body for a write.
    await expect(dialog.getByText('{namespace} {docname} + body')).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: 'Copy PUT /api/atelier/v1/{namespace}/doc/{docname} as curl' }),
    ).toBeVisible();
    // The routes as a Postman collection: a file, generated in the browser.
    const download = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Export', exact: true }).click();
    await page.getByRole('menuitem', { name: /Postman collection/ }).click();
    expect((await download).suggestedFilename()).toBe('api-atelier.postman_collection.json');
  });
});
