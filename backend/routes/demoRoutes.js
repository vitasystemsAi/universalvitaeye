const express = require('express');
const { User } = require('../models');
const { success, error, paginated } = require('../utils/response');
const { issueSession } = require('../services/authService');
const { ensureDemoShowcase, DEMO_ACCOUNTS } = require('../services/demoShowcase');
const { listDemoCards, findDemoHostel } = require('../services/demoCatalog');
const { publicHostel } = require('../services/publicListingMedia');
const { listingRules, listingSeo } = require('../services/publicListingCompose');

const router = express.Router();

// Listings stay on unless DEMO_MODE=false. A session is local/test only, and never for the platform admin.
const demoOpen = () => String(process.env.DEMO_MODE || 'true').toLowerCase() !== 'false';

const demoLoginOpen = () => {
  const env = process.env.NODE_ENV || 'development';
  return demoOpen() && (env === 'development' || env === 'test');
};

router.get('/listings', async (req, res, next) => {
  try {
    if (!demoOpen()) return error(res, 'Demo is off', 404);
    const result = listDemoCards(req.query);
    const items = await require('../services/devGeocode').applySavedCoordinates(result.items);
    return paginated(res, { items }, result.pagination);
  } catch (err) {
    next(err);
  }
});

router.get('/listings/:code', (req, res) => {
  if (!demoOpen()) return error(res, 'Demo is off', 404);
  const hostel = findDemoHostel(req.params.code);
  if (!hostel) return error(res, 'Listing not found', 404);
  const availability = {
    beds_available: Number(hostel.beds_available) || 0,
    beds_total: Number(hostel.beds_total) || 0,
    monthly_rent_from: hostel.min_rent,
    daily_rent: null,
    occupancy: [],
    roomTypes: [],
  };
  return success(res, {
    hostel: {
      ...publicHostel(hostel),
      has_360: false,
      rating_avg: null,
      rating_count: 0,
      min_rent: hostel.min_rent,
    },
    rules: listingRules(hostel),
    availability,
    seo: listingSeo(hostel, null, availability),
    preview: false,
    media: {
      cover: null,
      exterior: [],
      interior_common: [],
      rooms: {},
      floors: {},
      panorama_360: [],
      walkthrough_video: [],
      items: [],
      total: 0,
      counts: {
        all: 0, exterior: 0, interior_common: 0, room: 0, floor: 0, panorama_360: 0, walkthrough_video: 0,
      },
    },
  });
});

router.get('/', async (req, res, next) => {
  try {
    if (!demoOpen()) return error(res, 'Demo is off', 404);
    return success(res, await ensureDemoShowcase());
  } catch (err) {
    next(err);
  }
});

router.post('/enter', async (req, res, next) => {
  try {
    if (!demoLoginOpen()) return error(res, 'Demo is off', 404);
    const role = String(req.body?.role || 'owner');
    const email = DEMO_ACCOUNTS[role];
    if (!email || role === 'super_admin') return error(res, 'Unknown demo role', 422);
    const showcase = await ensureDemoShowcase();
    const user = await User.findOne({ where: { email } });
    if (!user || user.role === 'super_admin') return error(res, `Demo ${role} account is missing`, 404);
    const session = await issueSession(user, { rememberMe: true, req });
    return success(res, { ...session, demo: true, hostel: showcase.hostel });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
