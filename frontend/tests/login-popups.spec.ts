import { test, expect, type Page } from '@playwright/test';

/** Popup messages after login, and the super admin page that writes them. The API is faked. */
const design = { from: '#3b0a45', to: '#16062b', accent: '#ffb52e', art: 'diya', effect: 'lanterns', entrance: 'pop', textEffect: 'shimmer', imageEffect: 'float', layout: 'card' };
const popup = { id: 1, version: 1, title: 'Happy Diwali!', message: 'May the light of every diya bring happiness.', template: 'diwali', design, buttonLabel: 'Thank you', buttonUrl: null, frequency: 'once', timesPerDay: null, hasImage: false };
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

async function fakeApi(page: Page, role: string, popups: unknown[], rows: unknown[] = []) {
  const sent: Array<{ call: string; body: any }> = [];
  const user = { id: 1, first_name: 'Test', email: 't@example.com', role };
  await page.addInitScript(() => localStorage.setItem('vitastay_legal_choice', 'accepted'));
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request();
    const url = new URL(request.url()).pathname.replace('/api', '');
    const reply = (data: unknown) => route.fulfill({ json: { success: true, data, message: 'OK', pagination: { page: 1, limit: 100, total: 1, totalPages: 1 } } });
    if (url === '/auth/login') return reply({ accessToken: 'a', refreshToken: 'r', user });
    if (url === '/auth/me' || url === '/auth/profile') return reply(user);
    if (url === '/login-popups/active') return reply(popups);
    if (/^\/login-popups\/\d+\/image$/.test(url)) return reply({ image: PIXEL });
    if (request.method() !== 'GET') {
      sent.push({ call: `${request.method()} ${url}`, body: request.postDataJSON() });
      return reply({});
    }
    if (url === '/super-admin/login-popups') return reply(rows);
    if (url === '/super-admin/hostels') return reply([{ id: 16, name: 'Test PG' }]);
    return reply([]);
  });
  return sent;
}

async function login(page: Page) {
  await page.goto('/auth/login');
  await page.getByRole('textbox', { name: 'Email Address' }).fill('t@example.com');
  await page.getByLabel('Password', { exact: true }).first().fill('Secret@123');
  await page.getByRole('button', { name: /^(sign in|log in|login)/i }).click();
  await page.waitForURL(/dashboard/);
}

test('a "once" popup shows after login, closes, and stays closed', async ({ page }) => {
  await fakeApi(page, 'owner', [popup]);
  await login(page);
  const dialog = page.getByRole('dialog', { name: 'Happy Diwali!' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Thank you' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Thank you' }).click();
  await expect(dialog).toBeHidden();
  const again = page.waitForResponse(/login-popups\/active/);
  await page.reload();
  await again;
  await page.waitForTimeout(500);
  await expect(dialog).toBeHidden();
});

test('several popups queue, Escape closes one, and "every login" returns only after a new login', async ({ page }) => {
  await fakeApi(page, 'owner', [
    { ...popup, id: 2, title: 'First', frequency: 'every_login' },
    { ...popup, id: 3, title: 'Second', hasImage: true, design: { ...design, layout: 'poster' } },
  ]);
  await login(page);
  const first = page.getByRole('dialog', { name: 'First' });
  await expect(first).toBeVisible();
  await page.keyboard.press('Escape');
  const second = page.getByRole('dialog', { name: 'Second' });
  await expect(second.getByRole('img', { name: 'Second' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(second).toBeHidden();

  const again = page.waitForResponse(/login-popups\/active/);
  await page.reload();
  await again;
  await page.waitForTimeout(500);
  await expect(first).toBeHidden();

  await page.evaluate(() => { localStorage.removeItem('vitastay_access_token'); sessionStorage.clear(); });
  await login(page);
  await expect(first).toBeVisible();
});

test('"2 times a day" stops after the second login and returns the next day', async ({ page }) => {
  await page.clock.install({ time: new Date('2027-01-10T09:00') });
  await fakeApi(page, 'owner', [{ ...popup, frequency: 'every_login', timesPerDay: 2 }]);
  const dialog = page.getByRole('dialog', { name: 'Happy Diwali!' });
  const signOut = () => page.evaluate(() => { localStorage.removeItem('vitastay_access_token'); sessionStorage.clear(); });
  for (let i = 0; i < 2; i += 1) {
    await login(page);
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await signOut();
  }
  const third = page.waitForResponse(/login-popups\/active/);
  await login(page);
  await third;
  await page.clock.runFor(1000);
  await expect(dialog).toBeHidden();
  await signOut();
  await page.clock.setSystemTime(new Date('2027-01-11T09:00'));
  await login(page);
  await expect(dialog).toBeVisible();
});

test('super admin picks a template, adds a picture, previews and sends it', async ({ page }) => {
  const sent = await fakeApi(page, 'super_admin', [popup]);
  await login(page);
  await page.goto('/super-admin/popups');
  await page.getByRole('button', { name: 'New message' }).click();
  await page.getByRole('button', { name: 'Diwali' }).click();
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Happy Diwali!');
  await page.locator('input[type=file]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(PIXEL.split(',')[1], 'base64') });
  await expect(page.getByRole('button', { name: 'Remove picture' })).toBeVisible();
  await page.getByRole('button', { name: 'Play full screen' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Close message' }).click();
  await page.getByLabel('Tenants').check();
  const days = page.getByLabel('Number of days');
  await expect(days).toHaveValue('3');
  await page.getByLabel('Start', { exact: true }).fill('2027-01-30T09:00');
  await expect(page.getByLabel('End', { exact: true })).toHaveValue('2027-02-01T23:59');
  await days.fill('10');
  await expect(page.getByLabel('End', { exact: true })).toHaveValue('2027-02-08T23:59');
  await page.getByLabel('End', { exact: true }).fill('2027-02-03T18:00');
  await expect(days).toHaveValue('5');
  await page.getByLabel('How often').click();
  await page.getByRole('option', { name: 'Every day, after login' }).click();
  await page.getByLabel('Times per day').fill('2');
  await page.getByRole('button', { name: 'Send to clients' }).click();
  await expect(page.getByText('Popup message is on.')).toBeVisible();
  expect(sent[0].call).toBe('POST /super-admin/login-popups');
  expect(sent[0].body).toMatchObject({ title: 'Happy Diwali!', template: 'diwali', roles: ['owner', 'tenant'], hostelIds: null, isActive: true, frequency: 'every_login', timesPerDay: 2 });
  expect(new Date(sent[0].body.endsAt)).toEqual(new Date('2027-02-03T18:00'));
  expect(sent[0].body.image).toMatch(/^data:image\/(webp|jpeg);base64,/);
});
