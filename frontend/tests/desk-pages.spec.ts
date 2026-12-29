import { test, expect, type Page } from '@playwright/test';

/** Maintenance, Guests, Requests and Vacate pages. The API is faked, so no real login or data is touched. */
const hostel = { id: 16, name: 'Test PG' };
const ticket = (id: number, stage: string, extra = {}) => ({
  key: `issue-16-${id}`, kind: 'issue', id, hostel_id: 16, hostel, room: { id: 1, room_number: '212' }, tenant: { id: 5, full_name: 'Asha' },
  title: `Issue ${id}`, description: 'Fan is not working', priority: 'medium', stage, status: 'open', overdue: false, images: [], timeline: [], assigned_to: null, ...extra,
});

async function open(page: Page, user: Record<string, unknown>, path: string, replies: Record<string, unknown> = {}) {
  const sent: { method: string; path: string; body: string }[] = [];
  const crashes: string[] = [];
  page.on('pageerror', (err) => crashes.push(err.message));
  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request();
    const url = new URL(request.url()).pathname.replace('/api', '');
    if (request.method() !== 'GET') sent.push({ method: request.method(), path: url, body: request.postData() || '' });
    const reply = (data: unknown) => route.fulfill({ json: { success: true, data, message: 'Saved', pagination: { page: 1, limit: 100, total: Array.isArray(data) ? data.length : 0 } } });
    if (url === '/auth/login') return reply({ accessToken: 'a', refreshToken: 'r', user: { id: 1, first_name: 'Test', email: 't@example.com', ...user } });
    if (url === '/hostels') return reply([hostel]);
    if (url === '/auth/me' || url === '/auth/profile') return reply({ id: 1, first_name: 'Test', email: 't@example.com', ...user });
    return reply(replies[`${request.method()} ${url}`] ?? replies[url] ?? []);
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
const people = [{ value: 9, staff_id: 3, user_id: 9, name: 'Ravi', role: 'maintenance' }];
const board = { rows: [ticket(1, 'new'), ticket(2, 'check'), ticket(1, 'new', { key: 'job-16-1', kind: 'job', title: 'Tank clean', tenant: null })], total: 3, summary: { open: 3, new: 2, check: 1 } };

test('owner: menu, ticket list, assign, check and new ticket', async ({ page }) => {
  const { sent, crashes } = await open(page, { role: 'owner' }, '/complaints', {
    '/maintenance/tickets': board, '/maintenance/assignees': people, '/visitors/residents': [{ id: 5, full_name: 'Asha', room_number: '212', hostel_id: 16 }],
  });
  await expect(page).toHaveURL(/\/maintenance$/);
  await expect(page.getByRole('link', { name: 'Requests', exact: true }).first()).toHaveAttribute('href', /booking-requests/);
  await expect(page.getByText('All open (3)')).toBeVisible();
  await page.getByRole('row', { name: /Issue 1/ }).getByRole('button', { name: 'Open' }).click();
  await page.getByLabel('Given to').click();
  await page.getByRole('option', { name: /Ravi/ }).click();
  await expect.poll(() => sent.at(-1)).toMatchObject({ path: '/complaints/1/assign', body: '{"assigned_to":9}' });
  await page.getByRole('row', { name: /Issue 2/ }).getByRole('button', { name: 'Open' }).click();
  await page.getByRole('button', { name: 'Checked, it is fixed' }).click();
  await expect.poll(() => sent.at(-1)).toMatchObject({ path: '/complaints/2/status', body: '{"status":"closed"}' });
  await page.getByRole('row', { name: /Tank clean/ }).getByRole('button', { name: 'Open' }).click();
  await page.getByRole('button', { name: 'Mark done' }).click();
  await page.getByLabel(/Final cost/).fill('450');
  await page.getByRole('button', { name: 'Mark done' }).click();
  await expect.poll(() => sent.at(-1)).toMatchObject({ path: '/maintenance/1/status', body: '{"status":"completed","notes":"","cost":450}' });
  await page.getByRole('button', { name: 'New ticket' }).click();
  await page.getByLabel('Tenant *').fill('212');
  await page.getByRole('option', { name: /Asha/ }).click();
  await page.getByLabel('What needs to be done *').fill('Door lock');
  await page.getByRole('button', { name: 'Add ticket' }).click();
  await expect.poll(() => sent.at(-1)?.path).toBe('/complaints');
  await page.getByRole('button', { name: 'Repeat services' }).click();
  await expect(page.getByText('No repeat services yet.')).toBeVisible();
  expect(crashes).toEqual([]);
});

test('owner: requests, guests and vacate pages', async ({ page }) => {
  const guest = { hostel_id: 16, hostel, phone: '9876543210', purpose: 'Visit', tenant: { full_name: 'Asha' }, room: { room_number: '212' } };
  const { sent, crashes } = await open(page, { role: 'owner' }, '/visitors', {
    '/visitors': [{ ...guest, id: 1, name: 'Kiran', status: 'pending' }, { ...guest, id: 2, name: 'Meena', status: 'approved' }],
    '/bookings': [{ id: 1, code: 'BK1', status: 'requested', room_type: 'double', move_in_date: '2027-01-02' }],
    '/tenants': [{ id: 5, hostel_id: 16, full_name: 'Asha', move_out_date: '2099-01-10', room: { room_number: '212' } }, { id: 6, hostel_id: 16, full_name: 'Bala', move_out_date: null, room: { room_number: '101' } }],
    '/ops/notices': [{ id: 4, tenant: { id: 6, full_name: 'Bala', room_number: '101' }, last_day: '2099-02-01', notice: { label: '1 month', date: '2099-01-29' }, outstanding: 5000 }],
  });
  await page.getByRole('row', { name: /Kiran/ }).getByRole('button', { name: 'Reject' }).click();
  await expect.poll(() => sent.at(-1)?.path).toBe('/visitors/1/reject');
  await page.getByRole('row', { name: /Meena/ }).getByRole('button', { name: 'Arrived' }).click();
  await expect.poll(() => sent.at(-1)?.path).toBe('/visitors/2/checkin');
  await page.goto('/booking-requests');
  await expect(page.getByText('Online booking', { exact: true })).toBeVisible();
  await page.goto('/vacate-notices');
  await expect(page.getByText(/asked to leave on 01\/02\/2099/)).toBeVisible();
  await page.getByRole('button', { name: 'Approve' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Approve' }).click();
  await expect.poll(() => sent.at(-1)).toMatchObject({ path: '/ops/notice/4/approve', body: '{"last_day":"2099-02-01"}' });
  await page.getByRole('button', { name: 'Change date' }).click();
  await expect(page.getByText('Vacate date for Asha')).toBeVisible();
  await page.getByRole('button', { name: 'Save date' }).click();
  await expect.poll(() => sent.at(-1)).toMatchObject({ method: 'PUT', path: '/tenants/5', body: '{"move_out_date":"2099-01-10"}' });
  await page.getByRole('row', { name: /Asha/ }).getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Yes, they are staying' }).click();
  await expect.poll(() => sent.at(-1)?.body).toBe('{"move_out_date":null}');
  await page.getByRole('button', { name: 'Add Intimation' }).click();
  await expect(page.getByRole('button', { name: 'Save date' })).toBeDisabled();
  expect(crashes).toEqual([]);
});

test('gate staff: own jobs only, and a guest needs a photo and the code', async ({ page }) => {
  const { sent, crashes } = await open(page, { role: 'staff' }, '/maintenance', {
    '/maintenance/tickets': { rows: [ticket(1, 'assigned')], total: 1, summary: {} },
    '/visitors/residents': [{ id: 5, full_name: 'Asha', room_number: '212', hostel_id: 16 }],
    'POST /visitors': { visitor: { id: 7, hostel_id: 16, name: 'Kiran' } },
  });
  await expect(page.getByRole('button', { name: 'New ticket' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Reject' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Start work' }).click();
  await expect.poll(() => sent.at(-1)?.body).toBe('{"status":"in_progress"}');
  await page.goto('/visitors');
  await page.getByRole('button', { name: 'Add guest' }).click();
  await page.getByLabel('Coming to see *').fill('Asha');
  await page.getByRole('option', { name: /Asha/ }).click();
  await page.getByLabel('Guest name').fill('Kiran');
  await page.getByLabel('Phone').fill('9876543210');
  await page.getByLabel('ID number').fill('1234');
  await page.getByLabel('Purpose').fill('Visit');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Add guest' }).click();
  await expect(page.getByText('Take a photo of the guest')).toBeVisible();
  await dialog.locator('input[type=file]').setInputFiles({ name: 'g.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) });
  await dialog.getByRole('button', { name: 'Add guest' }).click();
  await page.getByLabel('6-digit code').fill('123456');
  await page.getByRole('button', { name: 'Let in' }).click();
  await expect.poll(() => sent.at(-1)).toMatchObject({ path: '/visitors/7/verify-otp', body: '{"otp":"123456"}' });
  expect(crashes).toEqual([]);
});

test('tenant: reports an issue, says it is not fixed, and asks to vacate', async ({ page }) => {
  const { sent, crashes } = await open(page, { role: 'tenant' }, '/complaints', {
    '/complaints': [{ id: 3, title: 'Electric', description: 'Fan', status: 'resolved', created_at: '2026-12-29T05:00:00Z', images: [] }],
    '/dashboard/tenant': { profile: { hostel, room: { room_number: '212' } }, stats: {}, announcements: [], paymentHistory: [] },
    '/ops/notice/mine': { move_out_date: null, request: null, notice: { label: '1 month', date: '2027-01-29' } },
  });
  await page.getByRole('button', { name: 'Not fixed' }).click();
  await page.getByLabel('What is still wrong').fill('Still slow');
  await page.getByRole('button', { name: 'Tell the PG' }).click();
  await expect.poll(() => sent.at(-1)).toMatchObject({ path: '/complaints/3/status', body: '{"status":"in_progress","notes":"Still slow"}' });
  await page.getByRole('button', { name: 'Report an issue' }).click();
  await page.getByLabel('What is wrong').fill('Tap leaks');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect.poll(() => sent.at(-1)?.body).toContain('Tap leaks');
  await page.goto('/dashboard/tenant');
  await page.getByLabel('Last day').fill('10/01/2099');
  await page.getByRole('button', { name: 'Ask to vacate' }).click();
  await expect.poll(() => sent.at(-1)).toMatchObject({ path: '/ops/notice', body: '{"last_day":"2099-01-10"}' });
  expect(crashes).toEqual([]);
});
