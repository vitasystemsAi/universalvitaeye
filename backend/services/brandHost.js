/**
 * A custom host shows only that owner's listings.
 * localhost stays the full marketplace.
 */
const brandOwnerId = async (req) => {
  const raw = String(req.headers['x-brand-host'] || req.headers.host || '');
  const host = raw.split(':')[0].trim().toLowerCase();
  if (!host || host === 'localhost' || host === '127.0.0.1') return null;
  const { Hostel } = require('../models');
  const row = await Hostel.findOne({ where: { brand_host: host }, attributes: ['owner_id'] });
  return row ? row.owner_id : null;
};

module.exports = { brandOwnerId };
