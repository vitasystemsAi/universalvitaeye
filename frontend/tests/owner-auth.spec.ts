import { test, expect, type Page } from '@playwright/test';

const OWNER_EMAIL = process.env.OWNER_EMAIL || 'vitastay.lakeview.qa@example.com';
const OWNER_PASSWORD = process.env.OWNER_PASSWORD || 'Admin@123';

async function dismissCookies(page: Page) {
  const accept = page.getByRole('button', { name: 'Accept' });
  if (await accept.isVisible().catch(() => false)) {
    await accept.click({ force: true });
  }
}

async function loginAsOwner(page: Page) {
  await page.goto('/auth/login');
  await dismissCookies(page);
  await page.getByRole('textbox', { name: 'Email Address' }).fill(OWNER_EMAIL);
  await page.getByRole('textbox', { name: 'Password' }).fill(OWNER_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/dashboard\/owner/);
}

test.describe('owner auth', () => {
  test('login form rejects empty and invalid credentials', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/auth/login');
    await dismissCookies(page);

    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('Email is required')).toBeVisible();
    await expect(page.getByText('Password is required')).toBeVisible();

    await page.getByRole('textbox', { name: 'Email Address' }).fill('not-an-email');
    await page.getByRole('textbox', { name: 'Password' }).fill('123');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('Invalid email address')).toBeVisible();
    await expect(page.getByText('Minimum 6 characters')).toBeVisible();

    await page.getByRole('textbox', { name: 'Email Address' }).fill('wrong.owner@example.com');
    await page.getByRole('textbox', { name: 'Password' }).fill('WrongPass1');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.locator('form').getByRole('alert')).toContainText('Invalid email or password');
    await expect(page).toHaveURL(/\/auth\/login/);
  });

  test('owner can sign in and lands on the owner dashboard', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginAsOwner(page);
    await expect(page.getByRole('link', { name: 'Today' })).toBeVisible();
    await expect(page.getByText('PG operations overview')).toBeVisible();
  });

  test('logged-out visits to protected owner routes redirect to login', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const path of ['/dashboard/owner', '/tenants', '/settings', '/super-admin/users']) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/auth\/login/);
    }
  });

  test('owner cannot open super-admin routes or see admin data', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginAsOwner(page);

    const adminPaths = [
      '/super-admin/users',
      '/super-admin/plans',
      '/super-admin/logs',
      '/super-admin/operations',
      '/dashboard/super-admin',
    ];

    for (const path of adminPaths) {
      await page.goto(path);
      await expect(page).not.toHaveURL(new RegExp(`${path.replace(/\//g, '\\/')}$`));
      await expect(page).toHaveURL(/\/dashboard\/owner/);
      await expect(page.getByRole('heading', { name: /Users|Application Logs|Owner packages|Moderation/i })).toHaveCount(0);
      await expect(page.getByText('PG operations overview')).toBeVisible();
    }
  });
});
