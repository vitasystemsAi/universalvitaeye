/**
 * Decides when a failed request means "this page could not load".
 *
 * Only the first load of a page's main data counts. Saves, side panels and later
 * refreshes keep their small message, so a half-filled form is never thrown away.
 */
import { bareAppPath } from '../utils/constants';

/** Pages whose main data does not live at the page's own address. */
const MAIN_REQUESTS = [
  [/^\/dashboard\/owner\/today$/, () => ['/dashboard/owner/home']],
  [/^\/dashboard\/super-admin$/, () => ['/super-admin/dashboard']],
  [/^\/hostels$/, () => ['/hostels', '/super-admin/hostels']],
  [/^\/hostels\/(\d+)(?:\/.*)?$/, (id) => [`/hostels/${id}`, `/hostels/${id}/blueprint`]],
  [/^\/tenants\/(\d+)(?:\/edit)?$/, (id) => [`/tenants/${id}`]],
  [/^\/rooms\/(\d+)(?:\/edit)?$/, (id) => [`/rooms/${id}`, `/rooms/${id}/details`]],
  [/^\/rent\/collect\/(\d+)$/, (id) => [`/rent/${id}`]],
  [/^\/rent$/, () => ['/rent', '/rent/due-tracker', '/rent/history']],
  [/^\/reports$/, () => ['occupancy', 'rent-collection', 'pending-rent', 'expenses', 'finance-summary'].map((name) => `/reports/${name}`)],
  [/^\/booking-requests$/, () => ['/bookings']],
  [/^\/maintenance$/, () => ['/maintenance/tickets']],
  [/^\/vacate-notices$/, () => ['/tenants']],
  [/^\/attendance$/, () => ['/staff', '/staff/attendance']],
  [/^\/notifications$/, () => ['/settings/notifications']],
  [/^\/super-admin\/users$/, () => ['/super-admin/users-by-hostel']],
  [/^\/super-admin\/popups$/, () => ['/super-admin/login-popups']],
  [/^\/super-admin\/operations$/, () => ['/super-admin/listing-qa']],
  [/^\/(?:search|map|listings|demo)$/, () => ['/public/listings', '/public/demo/listings']],
  [/^\/listings\/([^/]+)$/, (id) => [`/public/listings/${id}`, `/public/demo/listings/${id}`]],
];

export const isMainRequest = (pagePath, url) => {
  const page = bareAppPath(pagePath).replace(/(.)\/+$/, '$1');
  const request = String(url || '').split('?')[0];
  for (const [pattern, mains] of MAIN_REQUESTS) {
    const match = page.match(pattern);
    if (match) return mains(match[1]).includes(request);
  }
  return request === page;
};

/** Server trouble always counts. "Not found" and "not allowed" count only for one desk record, such as /tenants/529. */
export const isPageFailure = (pagePath, error) => {
  if (error?.code === 'ERR_CANCELED') return false;
  const status = error?.response?.status;
  if (!status || status >= 500) return true;
  const page = bareAppPath(pagePath);
  return [400, 403, 404, 410].includes(status) && /\/\d+(\/|$)/.test(page) && !page.startsWith('/listings/');
};

let listener = null;
const OPENING_MS = 10000;
const loaded = new Set();
let openedAt = Date.now();

/** The page area on screen registers here. With nothing registered, errors go to the page as usual. */
export const listenForPageErrors = (callback) => {
  listener = callback;
  return () => { if (listener === callback) listener = null; };
};

export const resetPageLoad = () => {
  loaded.clear();
  openedAt = Date.now();
};

const here = () => window.location?.pathname || '';

export const installPageErrors = (api) => {
  api.interceptors.request.use((config) => {
    // The page that asked, so a late answer never blames the page opened after it.
    if (config._page === undefined) config._page = here();
    return config;
  });
  api.interceptors.response.use(
    (response) => {
      const { _page: page, url, method, skipPageError } = response.config || {};
      if (!skipPageError && method === 'get' && page === here() && isMainRequest(page, url)) loaded.add(url);
      return response;
    },
    (error) => {
      const config = error?.config || {};
      const status = error?.response?.status;
      // The login could not be renewed because the server is down, so every request fails with it.
      // Later than the opening moments, somebody may be filling in a form, so leave the page alone.
      const renewalDown = Date.now() - openedAt < OPENING_MS && String(config.url || '').endsWith('/auth/refresh') && (!status || status >= 500);
      const page = renewalDown ? here() : config._page;
      const mainFailed = config.method === 'get' && !config.skipPageError
        && !loaded.has(config.url) && isMainRequest(page, config.url) && isPageFailure(page, error);
      if (listener && page === here() && (renewalDown || mainFailed)) {
        listener(error);
        // The page is replaced by the error page. Leaving this unanswered stops its own
        // handler from sending the person back to a list before they can read the reason.
        return new Promise(() => {});
      }
      return Promise.reject(error);
    },
  );
};
