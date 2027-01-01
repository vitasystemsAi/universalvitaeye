const express = require('express');
const router = express.Router();
const { Vendor } = require('../models');
const { success, created, error } = require('../utils/response');
const authenticate = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');
const { applyHostelScope } = require('../helpers/hostelAccess');
const { GSTIN_RE } = require('../services/rentGst');

router.use(authenticate);
router.use(authorize('owner', 'supervisor'));

router.get('/', async (req, res, next) => {
  try {
    const where = await applyHostelScope(req);
    const rows = await Vendor.findAll({ where, order: [['name', 'ASC']] });
    return success(res, rows);
  } catch (err) { next(err); }
});

router.post('/', async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    if (!name) return error(res, 'name is required', 422);
    if (!Number(req.body.hostel_id)) return error(res, 'hostel_id is required', 422);
    const gstin = String(req.body.gstin || '').trim().toUpperCase();
    if (gstin && !GSTIN_RE.test(gstin)) return error(res, 'GSTIN format is invalid', 422);
    const row = await Vendor.create({
      hostel_id: Number(req.body.hostel_id),
      name: name.slice(0, 160),
      trade: String(req.body.trade || 'other').slice(0, 60),
      phone: req.body.phone || null,
      rate_note: req.body.rate_note || null,
      gstin: gstin || null,
    });
    return created(res, row);
  } catch (err) { next(err); }
});

module.exports = router;
