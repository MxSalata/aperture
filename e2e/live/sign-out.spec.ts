import { expect, test } from '@playwright/test';
import { account, IRIS_URL, PREFIX, signIn } from './live';

/**
 * A tab that has been idle for longer than an access token lives (60 s on IRIS 2026.2) signs out with
 * an expired one. IRIS takes it, and refuses the refresh token afterwards, which would have worked for
 * another 14 minutes. Another session of the same account goes on.
 */
test.skip(!process.env.IRIS_URL, 'IRIS_URL is not set: the live run is opt-in');

interface Tokens {
  access_token: string;
  refresh_token: string;
}

test('a sign-out from an idle tab ends the session on the instance, and no other', async ({ page }) => {
  const admin = account('admin');
  test.skip(!admin, 'administrator account not configured');
  const post = (path: string, body: unknown, token?: string) =>
    fetch(`${IRIS_URL}${PREFIX}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
  const other = (await (
    await post('/login', { user: admin!.user, password: admin!.password })
  ).json()) as Tokens;

  await signIn(page, admin!);
  // A screen that asks the instance for nothing by itself.
  await page.goto('/settings/connections');
  await expect(page.getByRole('heading', { name: 'Connections' })).toBeVisible();
  const session = () =>
    page.evaluate(
      () =>
        (
          JSON.parse(sessionStorage.getItem('aperture.session')!) as {
            state: { accessToken: string; refreshToken: string; expiresAt: number };
          }
        ).state,
    );
  await expect
    .poll(async () => (await session()).expiresAt - Date.now(), { timeout: 90_000 })
    .toBeLessThan(-3_000);
  const { accessToken, refreshToken } = await session();
  const info = await fetch(`${IRIS_URL}${PREFIX}/info`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  expect(info.status).toBe(401);

  await page.getByRole('button', { name: /account menu/ }).click();
  const answer = page.waitForResponse((r) => r.url().endsWith(`${PREFIX}/logout`));
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByLabel('Username')).toBeVisible();
  expect((await answer).status()).toBe(200);
  await expect(page.getByRole('alert')).toHaveCount(0);

  expect((await post('/refresh', { refresh_token: refreshToken })).status).toBe(401);
  const kept = await post('/refresh', { refresh_token: other.refresh_token });
  expect(kept.status).toBe(200);
  await post('/logout', {}, ((await kept.json()) as Tokens).access_token);
});
