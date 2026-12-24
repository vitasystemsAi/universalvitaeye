import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const OWNER_EMAIL = process.env.OWNER_EMAIL || 'vitastay.lakeview.qa@example.com';
const OWNER_PASSWORD = process.env.OWNER_PASSWORD || 'Admin@123';

const OWNER_NAV = [
  { label: 'Today', path: '/dashboard/owner' },
  { label: 'PGs', path: '/hostels' },
  { label: 'Booking requests', path: '/booking-requests' },
  { label: 'Listing stats', path: '/listing-analytics' },
  { label: 'Tenants', path: '/tenants' },
  { label: 'Rooms', path: '/rooms' },
  { label: 'Rent', path: '/rent' },
  { label: 'Revenue', path: '/revenue' },
  { label: 'Expenses', path: '/expenses' },
  { label: 'Vacate Intimations', path: '/vacate-notices' },
  { label: 'Guests', path: '/visitors' },
  { label: 'Requests', path: '/complaints' },
  { label: 'Maintenance', path: '/maintenance' },
  { label: 'Notices', path: '/notices' },
  { label: 'Staff', path: '/staff' },
  { label: 'Attendance', path: '/attendance' },
  { label: 'Inventory', path: '/inventory' },
  { label: 'Gate', path: '/gate' },
  { label: 'Reports', path: '/reports' },
  { label: 'Settings', path: '/settings' },
  { label: 'Profile', path: '/profile' },
];

type RouteResult = {
  requested: string;
  finalUrl: string;
  status: 'PASS' | 'FAIL';
  reason?: string;
  hashLinks: string[];
  heading?: string;
};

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
  await dismissCookies(page);
}

async function waitForDesk(page: Page) {
  await Promise.race([
    page.locator('.page-container').waitFor({ state: 'visible', timeout: 15000 }),
    page.waitForURL(/\/auth\/login/, { timeout: 15000 }),
  ]).catch(() => undefined);
  await page.waitForFunction(() => {
    const box = document.querySelector('.page-container');
    return Boolean(box && (box.textContent || '').trim().length > 20);
  }, { timeout: 15000 }).catch(() => undefined);
}

async function inspectRoute(page: Page, requested: string): Promise<RouteResult> {
  await page.goto(requested, { waitUntil: 'domcontentloaded' });
  await waitForDesk(page);
  const finalUrl = page.url();
  const pathname = new URL(finalUrl).pathname;
  const body = await page.locator('body').innerText();
  const pageText = await page.locator('.page-container').innerText().catch(() => '');
  const hashLinks = await page.locator('a[href="#"], a[href^="javascript:"]').evaluateAll((nodes) =>
    nodes
      .filter((node) => !(node as HTMLAnchorElement).className.includes('leaflet-control'))
      .map((node) => `${(node.textContent || '').trim()} -> ${node.getAttribute('href')}`),
  );
  const heading = await page.locator('.page-container h5, .page-container h4, .page-container h6').first().innerText().catch(() => '');

  if (pathname === '/' || pathname === '') {
    return { requested, finalUrl, status: 'FAIL', reason: 'redirected to public home /', hashLinks, heading };
  }
  if (pathname.startsWith('/auth/login')) {
    return { requested, finalUrl, status: 'FAIL', reason: 'redirected to login', hashLinks, heading };
  }
  if (/page not found|404 not found|this page could not be found/i.test(body)) {
    return { requested, finalUrl, status: 'FAIL', reason: 'generic not-found copy', hashLinks, heading };
  }
  if (!pageText.trim()) {
    return { requested, finalUrl, status: 'FAIL', reason: 'blank page container', hashLinks, heading };
  }
  if (/something went wrong|error boundary/i.test(pageText)) {
    return { requested, finalUrl, status: 'FAIL', reason: 'error boundary', hashLinks, heading };
  }
  return { requested, finalUrl, status: 'PASS', hashLinks, heading };
}

async function discoverIds(page: Page) {
  await page.goto('/hostels');
  await waitForDesk(page);
  await page.getByRole('button', { name: 'View' }).first().click({ timeout: 10000 });
  await page.waitForURL(/\/hostels\/\d+/, { timeout: 10000 });
  const hostelId = page.url().match(/\/hostels\/(\d+)/)?.[1];

  await page.goto('/rooms');
  await waitForDesk(page);
  const roomOpen = page.getByRole('button', { name: 'Open' }).first();
  let roomId: string | undefined;
  await roomOpen.waitFor({ state: 'visible', timeout: 10000 }).catch(() => undefined);
  if (await roomOpen.isVisible().catch(() => false)) {
    await roomOpen.click();
    await page.waitForURL(/\/rooms\/\d+/, { timeout: 10000 });
    roomId = page.url().match(/\/rooms\/(\d+)/)?.[1];
  }

  await page.goto('/tenants');
  await waitForDesk(page);
  let tenantId: string | undefined;
  const openStay = page.getByRole('button', { name: 'Open stay' }).first();
  await openStay.waitFor({ state: 'visible', timeout: 10000 }).catch(() => undefined);
  if (await openStay.isVisible().catch(() => false)) {
    await openStay.click();
    await page.waitForURL(/\/tenants\/\d+/, { timeout: 10000 }).catch(() => undefined);
    tenantId = page.url().match(/\/tenants\/(\d+)/)?.[1];
  }

  await page.goto('/rent');
  await waitForDesk(page);
  const collect = page.locator('a[href*="/rent/collect/"]').first();
  let rentId: string | undefined;
  if (await collect.isVisible().catch(() => false)) {
    const href = await collect.getAttribute('href');
    rentId = href?.match(/\/rent\/collect\/(\d+)/)?.[1];
  }

  return { hostelId, roomId, tenantId, rentId };
}

function childRoutes(ids: { hostelId?: string; roomId?: string; tenantId?: string; rentId?: string }) {
  const routes = [
    '/dashboard',
    '/dashboard/owner',
    '/dashboard/owner/today',
    '/hostels',
    '/hostels/new',
    '/booking-requests',
    '/listing-analytics',
    '/rooms',
    '/rooms/new',
    '/tenants',
    '/tenants/new',
    '/rent',
    '/revenue',
    '/expenses',
    '/visitors',
    '/complaints',
    '/maintenance',
    '/notices',
    '/vacate-notices',
    '/staff',
    '/attendance',
    '/inventory',
    '/gate',
    '/reports',
    '/settings',
    '/settings?tab=plan',
    '/profile',
    '/notifications',
  ];
  if (ids.hostelId) {
    routes.push(
      `/hostels/${ids.hostelId}`,
      `/hostels/${ids.hostelId}/edit`,
      `/hostels/${ids.hostelId}/media`,
      `/hostels/${ids.hostelId}/listing`,
      `/hostels/${ids.hostelId}/vita-eye`,
    );
  }
  if (ids.roomId) {
    const hostelQuery = ids.hostelId ? `?hostelId=${ids.hostelId}` : '';
    routes.push(`/rooms/${ids.roomId}${hostelQuery}`, `/rooms/${ids.roomId}/edit${hostelQuery}`);
    routes.push(`/rooms/${ids.roomId}`);
  }
  if (ids.tenantId) {
    routes.push(`/tenants/${ids.tenantId}`, `/tenants/${ids.tenantId}/edit`);
  }
  if (ids.rentId) {
    routes.push(`/rent/collect/${ids.rentId}`);
  }
  return routes;
}

async function crawlViewport(page: Page, viewport: { width: number; height: number }, label: string) {
  page.setDefaultTimeout(10000);
  await page.setViewportSize(viewport);
  await loginAsOwner(page);
  const ids = await discoverIds(page);
  const results: RouteResult[] = [];

  for (const route of childRoutes(ids)) {
    results.push(await inspectRoute(page, route));
  }

  if (viewport.width >= 900) {
    await page.goto('/dashboard/owner');
    await waitForDesk(page);
    for (const item of OWNER_NAV) {
      const nav = page.getByRole('link', { name: item.label, exact: true }).first();
      if (await nav.isVisible().catch(() => false)) {
        await nav.click();
        await waitForDesk(page);
        const pathname = new URL(page.url()).pathname;
        if (pathname === '/') {
          results.push({
            requested: `nav:${item.label}`,
            finalUrl: page.url(),
            status: 'FAIL',
            reason: 'sidebar click dumped user on /',
            hashLinks: [],
          });
        }
      } else {
        results.push({
          requested: `nav:${item.label}`,
          finalUrl: page.url(),
          status: 'FAIL',
          reason: 'sidebar item not visible',
          hashLinks: [],
        });
      }
    }
  } else {
    await page.goto('/dashboard/owner');
    await waitForDesk(page);
    for (const tab of ['Today', 'Gate', 'Tenants', 'Rent']) {
      const bottom = page.getByRole('navigation', { name: 'Desk' }).getByRole('link', { name: tab });
      await expect(bottom).toBeVisible();
      await bottom.click();
      await waitForDesk(page);
    }
    const more = page.getByRole('button', { name: 'More' });
    await expect(more).toBeVisible();
    await more.click();
    await expect(page.getByRole('link', { name: 'Settings' })).toBeVisible();
    await page.getByRole('link', { name: 'Settings' }).click();
    await waitForDesk(page);
  }

  const outDir = path.join(process.cwd(), 'test-results');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(
    path.join(outDir, `owner-crawl-${label}.json`),
    JSON.stringify({ viewport, ids, results }, null, 2),
  );

  const failures = results.filter((row) => row.status === 'FAIL');
  expect(failures, JSON.stringify(failures, null, 2)).toEqual([]);
  const hashFails = results.flatMap((row) => row.hashLinks.map((link) => `${row.requested}: ${link}`));
  expect(hashFails, hashFails.join('\n')).toEqual([]);
}

test.describe('owner nav crawl', () => {
  test.setTimeout(180000);

  test('desktop owner routes stay on desk pages', async ({ page }) => {
    await crawlViewport(page, { width: 1440, height: 900 }, 'desktop');
  });

  test('mobile owner routes stay on desk pages', async ({ page }) => {
    await crawlViewport(page, { width: 390, height: 844 }, 'mobile');
  });
});
