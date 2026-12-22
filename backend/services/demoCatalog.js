/**
 * Fixed sample PGs for the /demo page only.
 * Not read from the local database or from RDS.
 */
const { publicMeta } = require('./bookingModel');

const DEMO_LISTINGS = [
  { code: 'VSDEM02', name: 'Banjara Hills Stay', area: 'Banjara Hills', gender_policy: 'male', rent: 9000, beds: 4, lat: 17.4156, lng: 78.4347, amenities: ['WiFi', 'AC', 'Food', 'Power Backup'] },
  { code: 'VSDEM03', name: 'Gachibowli Women’s PG', area: 'Gachibowli', gender_policy: 'female', rent: 11000, beds: 2, lat: 17.4401, lng: 78.3489, amenities: ['WiFi', 'Food', 'Laundry', 'CCTV'] },
  { code: 'VSDEM04', name: 'Madhapur Shared Living', area: 'Madhapur', gender_policy: 'unisex', rent: 7500, beds: 8, lat: 17.4483, lng: 78.3915, amenities: ['WiFi', 'AC', 'Parking'] },
  { code: 'VSDEM05', name: 'Kondapur AC Residence', area: 'Kondapur', gender_policy: 'male', rent: 12500, beds: 3, lat: 17.4647, lng: 78.3639, amenities: ['WiFi', 'AC', 'Food', 'Gym'] },
  { code: 'VSDEM06', name: 'Hitech City PG', area: 'Hitech City', gender_policy: 'unisex', rent: 9800, beds: 6, lat: 17.4435, lng: 78.3772, amenities: ['WiFi', 'Food', 'Power Backup'] },
  { code: 'VSDEM07', name: 'Jubilee Hills Rooms', area: 'Jubilee Hills', gender_policy: 'female', rent: 14000, beds: 1, lat: 17.4312, lng: 78.4071, amenities: ['WiFi', 'AC', 'Laundry', 'CCTV'] },
  { code: 'VSDEM08', name: 'Kukatpally Hostel', area: 'Kukatpally', gender_policy: 'male', rent: 6500, beds: 5, lat: 17.4948, lng: 78.3996, amenities: ['WiFi', 'Food', 'Parking'] },
  { code: 'VSDEM09', name: 'Secunderabad Stay', area: 'Secunderabad', gender_policy: 'unisex', rent: 8200, beds: 7, lat: 17.4399, lng: 78.4983, amenities: ['WiFi', 'AC', 'Power Backup'] },
  { code: 'VSDEM10', name: 'Ameerpet PG', area: 'Ameerpet', gender_policy: 'male', rent: 7000, beds: 4, lat: 17.4375, lng: 78.4483, amenities: ['WiFi', 'Food', 'Laundry'] },
];

const hasAmenity = (row, name) => row.amenities.some((item) => item.toLowerCase() === name);

const toCard = (row) => ({
  id: row.code,
  code: row.code,
  name: row.name,
  city: 'Hyderabad',
  area: row.area,
  state: 'Telangana',
  cover_url: null,
  cover_thumb_url: null,
  monthly_rent: row.rent,
  daily_rent: null,
  security_deposit: row.rent,
  beds_available: row.beds,
  rating_avg: null,
  rating_count: 0,
  amenities: row.amenities,
  occupancy_types: ['single', 'double'],
  gender_policy: row.gender_policy,
  stay_modes: ['monthly'],
  has_360: false,
  has_food: hasAmenity(row, 'food'),
  has_ac: hasAmenity(row, 'ac'),
  has_attached_bath: false,
  vita_verified: false,
  latitude: row.lat,
  longitude: row.lng,
  roomTypes: [],
  source: 'demo',
  ...publicMeta({ booking_model: 'approval_first' }),
});

const matches = (row, query = {}) => {
  const city = String(query.city || '').trim().toLowerCase();
  const area = String(query.area || '').trim().toLowerCase();
  const q = String(query.q || '').trim().toLowerCase();
  const gender = String(query.gender || '').trim().toLowerCase();
  const minRent = Number(query.min_rent);
  const maxRent = Number(query.max_rent);
  if (city && !'hyderabad'.includes(city) && !row.area.toLowerCase().includes(city)) return false;
  if (area && !row.area.toLowerCase().includes(area)) return false;
  if (q && !`${row.name} ${row.area} hyderabad`.toLowerCase().includes(q)) return false;
  if (gender && row.gender_policy !== gender) return false;
  if (query.food === '1' && !hasAmenity(row, 'food')) return false;
  if (query.ac === '1' && !hasAmenity(row, 'ac')) return false;
  if (Number.isFinite(minRent) && minRent > 0 && row.rent < minRent) return false;
  if (Number.isFinite(maxRent) && maxRent > 0 && row.rent > maxRent) return false;
  const amenities = String(query.amenities || '').split(',').map((part) => part.trim().toLowerCase()).filter(Boolean);
  if (amenities.some((name) => !row.amenities.some((item) => item.toLowerCase() === name))) return false;
  return true;
};

const listDemoCards = (query = {}) => {
  const page = Math.max(Number(query.page) || 1, 1);
  const limit = Math.min(Math.max(Number(query.limit) || 12, 1), 50);
  const rows = DEMO_LISTINGS.filter((row) => matches(row, query)).map(toCard);
  const start = (page - 1) * limit;
  return {
    items: rows.slice(start, start + limit),
    pagination: { page, limit, total: rows.length },
  };
};

const findDemoHostel = (idOrSlug) => {
  const raw = String(idOrSlug || '').trim();
  const row = DEMO_LISTINGS.find((item) => item.code.toLowerCase() === raw.toLowerCase());
  if (!row) return null;
  return {
    id: row.code,
    code: row.code,
    name: row.name,
    city: 'Hyderabad',
    area: row.area,
    state: 'Telangana',
    address: `${row.area}, Hyderabad`,
    country: 'India',
    gender_policy: row.gender_policy,
    description: `${row.name} is a sample PG in ${row.area}, Hyderabad. This listing is the fixed demo, not a live hostel.`,
    amenities: row.amenities,
    security_deposit: row.rent,
    status: 'active',
    plan: 'gold',
    plan_status: 'comp',
    latitude: row.lat,
    longitude: row.lng,
    beds_available: row.beds,
    beds_total: 12,
    min_rent: row.rent,
    data_source: 'demo',
    booking_model: 'approval_first',
  };
};

const isDemoCode = (value) => DEMO_LISTINGS.some((row) => row.code.toLowerCase() === String(value || '').trim().toLowerCase());

const isDemoListing = (code, name) => {
  const c = String(code || '').trim();
  if (c.toUpperCase() === 'NPH001' || /^VSDEM\d+$/i.test(c) || isDemoCode(c)) return true;
  return /vita stay premium hostel/i.test(String(name || ''));
};

module.exports = { DEMO_LISTINGS, listDemoCards, findDemoHostel, isDemoCode, isDemoListing };
