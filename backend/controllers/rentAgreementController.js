const { success, error } = require('../utils/response');
const rentAgreement = require('../services/rentAgreement');

const getByCode = async (req, res, next) => {
  try {
    const data = await rentAgreement.getByCode(req.params.code);
    const { RentAgreement, Hostel } = require('../models');
    const row = await RentAgreement.findOne({ where: { code: data.code } });
    const hostel = await Hostel.findByPk(data.hostel_id);
    const isSeeker = req.user && Number(req.user.id) === Number(row.seeker_user_id);
    const isOwner = req.user?.role === 'owner' && hostel && Number(hostel.owner_id) === Number(req.user.id);
    const isStaff = ['super_admin', 'supervisor'].includes(req.user?.role);
    if (!isSeeker && !isOwner && !isStaff) return error(res, 'Forbidden', 403);
    return success(res, data);
  } catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

const listMine = async (req, res, next) => {
  try {
    const { RentAgreement } = require('../models');
    const rows = await RentAgreement.findAll({
      where: { seeker_user_id: req.user.id },
      order: [['id', 'DESC']],
      limit: 20,
    });
    return success(res, rows.map(rentAgreement.serialize));
  } catch (err) {
    next(err);
  }
};

const listForHostel = async (req, res, next) => {
  try {
    const hostelId = Number(req.params.hostelId);
    const { Hostel } = require('../models');
    const hostel = await Hostel.findByPk(hostelId);
    if (!hostel) return error(res, 'Hostel not found', 404);
    if (req.user.role === 'owner' && Number(hostel.owner_id) !== Number(req.user.id)) {
      return error(res, 'Forbidden', 403);
    }
    const data = await rentAgreement.listForHostel(hostelId);
    return success(res, data);
  } catch (err) {
    next(err);
  }
};

module.exports = { getByCode, listMine, listForHostel };
