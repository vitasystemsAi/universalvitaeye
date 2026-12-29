import { test, expect, type Page } from '@playwright/test';

/** The API is faked, so these run without a real login and never touch real data. */
const MINUTE = 60 * 1000;
const NOTICE = 'Your session has ended and you were logged out';

async function fakeApi(page: Page) {
  const calls: string[] = [];
  const state = { role: 'owner', unauthorised: false, refreshStatus: 200 };
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const path = new URL(route.request().url()).pathname;
    calls.push(path);
    const reply = (data: unknown, status = 200) => route.fulfill({ status, json: { success: status < 400, data, message: 'x' } });
    if (path === '/api/auth/login' || path === '/api/public/demo/enter') {
      state.unauthorised = false;
      return reply({ accessToken: 'a', refreshToken: 'r', user: { id: 1, role: state.role, first_name: 'Test', email: 't@example.com' } });
    }
    if (path === '/api/auth/refresh') return reply({ accessToken: 'b' }, state.refreshStatus);
    if (state.unauthorised) return reply(null, 401);
    return reply([]);
  });
  return { calls, state };
}

async function signIn(page: Page, remember = false) {
  await page.goto('/auth/login');
  const accept = page.getByRole('button', { name: 'Accept' });
  if (await accept.isVisible().catch(() => false)) await accept.click({ force: true });
  await page.getByRole('textbox', { name: 'Email Address' }).fill('t@example.com');
  await page.getByRole('textbox', { name: 'Password' }).fill('secret12');
  const box = page.getByRole('checkbox', { name: 'Remember me' });
  if (remember !== await box.isChecked()) await box.click();
  await page.getByRole('button', { name: 'Sign in' }).click();
}

const onLogin = (page: Page) => expect(page).toHaveURL(/\/auth\/login$/);

test.describe('idle staff logout', () => {
  test.beforeEach(async ({ page }) => { await page.clock.install(); });

  for (const role of ['owner', 'supervisor', 'staff']) {
    test(`${role}: unused login ends on the staff page and stays there after refresh`, async ({ page }) => {
      const { calls, state } = await fakeApi(page);
      state.role = role;
      await signIn(page);
      await expect(page).toHaveURL(new RegExp(`/dashboard/${role}`));
      await page.clock.runFor(31 * MINUTE);
      await onLogin(page);
      await expect(page.getByText(NOTICE)).toBeVisible();
      await expect.poll(() => calls.includes('/api/auth/logout')).toBe(true);
      await page.reload();
      await onLogin(page);
      await expect(page.getByText(NOTICE)).toBeVisible();
      await page.goto('/');
      await onLogin(page);
      await page.goto('/rent');
      await onLogin(page);
    });
  }

  test('someone who keeps working is not signed out, and refresh or the home address keeps them in', async ({ page }) => {
    await fakeApi(page);
    await signIn(page);
    await expect(page).toHaveURL(/\/dashboard\/owner/);
    for (let i = 0; i < 3; i += 1) {
      await page.clock.runFor(20 * MINUTE);
      await page.keyboard.press('Shift');
    }
    await page.reload();
    await expect(page).toHaveURL(/\/dashboard\/owner/);
    await page.goto('/');
    await expect(page).toHaveURL(/\/dashboard\/owner/);
  });

  test('a browser opened again after a long time asks for sign-in, even with Remember me', async ({ page }) => {
    await fakeApi(page);
    await signIn(page, true);
    await expect(page).toHaveURL(/\/dashboard\/owner/);
    await page.evaluate((ago) => localStorage.setItem('vitastay_last_activity', String(Date.now() - ago)), 31 * MINUTE);
    await page.goto('/');
    await onLogin(page);
    await expect(page.getByText(NOTICE)).toBeVisible();
  });

  test('Main page still opens the public site when it is chosen', async ({ page }) => {
    await fakeApi(page);
    await signIn(page);
    await expect(page).toHaveURL(/\/dashboard\/owner/);
    await page.clock.runFor(31 * MINUTE);
    await onLogin(page);
    await page.getByRole('link', { name: 'Main page' }).click();
    await expect(page).toHaveURL(/:\d+\/$/);
    await page.reload();
    await expect(page).toHaveURL(/:\d+\/$/);
  });

  test('a login refused by the server ends on the staff page, but a server restart does not end it', async ({ page }) => {
    const { state, calls } = await fakeApi(page);
    await signIn(page);
    await expect(page).toHaveURL(/\/dashboard\/owner/);
    state.unauthorised = true;
    state.refreshStatus = 503;
    await page.reload();
    await expect.poll(() => calls.includes('/api/auth/refresh')).toBe(true);
    await page.waitForTimeout(500);
    await expect(page).toHaveURL(/\/dashboard\/owner/);
    state.refreshStatus = 401;
    await page.reload();
    await onLogin(page);
    await expect(page.getByText(NOTICE)).toBeVisible();
  });

  test('residents are left signed in', async ({ page }) => {
    const { state } = await fakeApi(page);
    state.role = 'tenant';
    await signIn(page);
    await expect(page).toHaveURL(/\/dashboard\/tenant/);
    await page.clock.runFor(45 * MINUTE);
    await expect(page).toHaveURL(/\/dashboard\/tenant/);
  });
});
