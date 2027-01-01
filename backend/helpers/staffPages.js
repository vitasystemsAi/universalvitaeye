/**
 * What a staff login may open beyond its own desk. The owner ticks pages for each person; those pages work like a
 * supervisor's, and nothing else does. `open` lists the pages that may use an area, `read` the pages that only look things up in it.
 */
const ANY = '*';
const AREAS = {
  tenants: { open: ['tenants'], read: ['rent', 'revenue', 'vacate_intimations', 'rooms'] },
  rent: { open: ['rent'], read: ['tenants', 'revenue'] },
  'rent-agreements': { open: ['tenants'], read: ['rent'] },
  revenue: { open: ['revenue'] },
  expenses: { open: ['expenses'], read: ['revenue'] },
  vendors: { open: ['expenses', 'maintenance'] },
  visitors: { open: ['guests'], read: ['maintenance'] },
  bookings: { open: ['requests'] },
  complaints: { open: ['maintenance'] },
  maintenance: { open: ['maintenance'] },
  notices: { open: ['notices'] },
  ops: { open: ['vacate_intimations'], read: ['tenants'] },
  staff: { open: ['staff'], read: ['attendance'] },
  leave: { open: ['attendance'] },
  inventory: { open: ['inventory'], read: ['maintenance'] },
  gate: { open: ['gate'], read: ['tenants', 'rent'] },
  reports: { open: ['reports'] },
  'listing-analytics': { open: ['reports'] },
  settings: { open: ['settings'] },
  rooms: { open: ['rooms'], read: ['tenants', 'maintenance', 'requests'] },
  beds: { open: ['rooms'], read: ['tenants', 'requests'] },
  hostels: { open: [], read: [ANY] },
};

const staffMayUse = (req, pages) => {
  const [area, next] = String(req.originalUrl || '').split('?')[0].replace(/^\/api\//, '').split('/');
  const rule = AREAS[area];
  if (!rule || !pages.length) return false;
  // Marking attendance sits under /staff, but does not open staff records for change.
  if (area === 'staff' && next === 'attendance' && pages.includes('attendance')) return true;
  if (rule.open.some((page) => pages.includes(page))) return true;
  return req.method === 'GET' && (rule.read || []).some((page) => page === ANY || pages.includes(page));
};

module.exports = { staffMayUse };
