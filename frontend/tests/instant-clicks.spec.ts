import { test, expect, type Page } from '@playwright/test';

/** A click shows its result before the server answers, and goes back if the server says no. The API is faked. */
const hostel = { id: 16, name: 'Test PG', status: 'active' };
const SLOW = 1500;

async function open(page: Page, role: string, path: string, replies: Record<string, unknown>, fail = false) {
  const sent: string[] = [];
  const crashes: string[] = [];
  page.on('pageerror', (err) => crashes.push(err.message));
  const user = { id: 1, first_name: 'Test', email: 't@example.com', role };
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request();
    const url = new URL(request.url()).pathname.replace('/api', '');
    const reply = (data: unknown) => route.fulfill({ json: { success: true, data, message: 'Saved', pagination: { page: 1, limit: 100, total: Array.isArray(data) ? data.length : 0 } } });
    if (url === '/auth/login') return reply({ accessToken: 'a', refreshToken: 'r', user });
    if (url === '/auth/me' || url === '/auth/profile') return reply(user);
    if (request.method() !== 'GET') {
      sent.push(`${request.method()} ${url} ${request.postData() || ''}`.trim());
      await new Promise((done) => setTimeout(done, SLOW));
      if (fail) return route.fulfill({ status: 500, json: { success: false, message: 'Server said no' } });
      return reply({});
    }
    if (url === '/hostels') return reply([hostel]);
    return reply(replies[url] ?? []);
  });
  await page.goto('/auth/login');
  const accept = page.getByRole('button', { name: 'Accept' });
  if (await accept.isVisible().catch(() => false)) await accept.click({ force: true });
  await page.getByRole('textbox', { name: 'Email Address' }).fill('t@example.com');
  await page.getByRole('textbox', { name: 'Password' }).fill('secret12');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await page.goto(path);
  return { sent, crashes };
}

const NOW = { timeout: 700 }; // well before the slow server answers
const staff = { '/staff': [{ id: 3, full_name: 'Ravi', designation: 'guard' }], '/staff/attendance': [] };

test('attendance shows at once and quick clicks are saved in order', async ({ page }) => {
  const { sent, crashes } = await open(page, 'owner', '/attendance', staff);
  const row = page.getByRole('row', { name: /Ravi/ });
  await row.getByRole('button', { name: 'Present' }).click();
  await expect(row.getByRole('button', { name: 'Present' })).toHaveClass(/contained/, NOW);
  await row.getByRole('button', { name: 'Half Day' }).click();
  await expect(row.getByRole('button', { name: 'Half Day' })).toHaveClass(/contained/, NOW);
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[0]).toContain('"status":"present"');
  expect(sent[1]).toContain('"status":"half_day"');
  expect(crashes).toEqual([]);
});

test('attendance goes back when the server refuses', async ({ page }) => {
  await open(page, 'owner', '/attendance', staff, true);
  const row = page.getByRole('row', { name: /Ravi/ });
  await row.getByRole('button', { name: 'Present' }).click();
  await expect(row.getByRole('button', { name: 'Present' })).toHaveClass(/contained/, NOW);
  await expect(page.getByText('Server said no')).toBeVisible();
  await expect(row.getByRole('button', { name: 'Absent' })).toHaveClass(/contained/);
});

const notes = { '/settings/notifications': [1, 2].map((id) => ({ id, title: `Note ${id}`, message: 'Hello', is_read: false, created_at: new Date().toISOString() })) };

test('mark all read is instant, and undone when it fails', async ({ page }) => {
  await open(page, 'owner', '/notifications', notes, true);
  await expect(page.getByText('2 unread notifications')).toBeVisible();
  await page.getByRole('button', { name: 'Mark all read' }).click();
  await expect(page.getByText('0 unread notifications')).toBeVisible(NOW);
  await expect(page.getByText('Server said no')).toBeVisible();
  await expect(page.getByText('2 unread notifications')).toBeVisible();
});

const ticket = {
  key: 'job-16-1', kind: 'job', id: 1, hostel_id: 16, hostel, room: null, tenant: null, title: 'Tank clean', description: 'Clean', priority: 'medium',
  stage: 'new', status: 'pending', overdue: false, images: [], timeline: [], assigned_to: null,
};
for (const fail of [false, true]) {
  test(`start work on a ticket ${fail ? 'goes back on failure' : 'is instant'}`, async ({ page }) => {
    await open(page, 'owner', '/maintenance', { '/maintenance/tickets': { rows: [ticket], total: 1, summary: {} } }, fail);
    await page.getByRole('row', { name: /Tank clean/ }).getByRole('button', { name: 'Open' }).click();
    await page.getByRole('button', { name: 'Start work' }).click();
    await expect(page.getByRole('row', { name: /Tank clean/ }).getByText('Work started')).toBeVisible(NOW);
    if (fail) {
      await expect(page.getByText('Server said no')).toBeVisible();
      await expect(page.getByRole('row', { name: /Tank clean/ }).getByText('New', { exact: true })).toBeVisible();
    }
  });
}

test('photos in the media manager change places at once and come back on failure', async ({ page }) => {
  const items = ['One', 'Two', 'Three'].map((caption, i) => ({ id: i + 1, caption, category: 'exterior', url: `/x${i}.jpg`, thumb_url: `/x${i}.jpg`, sort_order: i * 10 }));
  const { sent, crashes } = await open(page, 'owner', '/hostels/16/media', {
    '/hostels/16': { ...hostel, features: {} }, '/hostels/16/media': { items, cover: null },
  }, true);
  const order = () => page.locator('img[alt="One"], img[alt="Two"], img[alt="Three"]').evaluateAll((list) => list.map((el) => el.getAttribute('alt')).join());
  await expect.poll(order).toBe('One,Two,Three');
  await expect(page.locator('img[alt="Two"]')).toHaveAttribute('loading', 'lazy');
  const terms = page.getByRole('button', { name: 'Accept' });
  if (await terms.isVisible()) await terms.click();
  await page.getByLabel('Move later').first().getByRole('button').click();
  await expect.poll(order, NOW).toBe('Two,One,Three');
  await expect(page.getByText('Server said no')).toBeVisible();
  await expect.poll(order).toBe('One,Two,Three');
  expect(sent[0]).toContain('{"items":[{"id":2,"sort_order":0},{"id":1,"sort_order":10}]}');
  expect(crashes).toEqual([]);
});

test('tenant photos far down the list are not downloaded until needed', async ({ page }) => {
  const photos: string[] = [];
  page.on('request', (request) => { if (request.url().includes('face-')) photos.push(request.url()); });
  await page.setViewportSize({ width: 1280, height: 600 });
  const tenants = Array.from({ length: 100 }, (_, i) => ({ id: i + 1, full_name: `Person ${i}`, status: 'active', hostel_id: 16, hostel, photo: `/uploads/face-${i}.jpg` }));
  const { crashes } = await open(page, 'owner', '/tenants', { '/tenants': tenants });
  await expect(page.getByText('Person 0', { exact: true }).first()).toBeVisible();
  await page.waitForTimeout(800);
  const atFirst = new Set(photos).size;
  expect(atFirst).toBeLessThan(100);
  await page.getByText('Person 99', { exact: true }).first().scrollIntoViewIfNeeded();
  await expect.poll(() => photos.some((url) => url.includes('face-99'))).toBe(true);
  expect(crashes).toEqual([]);
});
