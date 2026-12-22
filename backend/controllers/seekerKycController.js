const { success, error } = require('../utils/response');
const seekerKyc = require('../services/seekerKyc');

const getMine = async (req, res, next) => {
  try {
    const data = await seekerKyc.serialize(req.user.id, { reveal: true });
    return success(res, data);
  } catch (err) {
    next(err);
  }
};

const submitMine = async (req, res, next) => {
  try {
    const photo = req.files?.photo?.[0] || null;
    const idDoc = req.files?.id_doc?.[0] || null;
    const data = await seekerKyc.submit({
      user: req.user,
      body: req.body,
      photo,
      idDoc,
    });
    return success(res, data);
  } catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

/** Owner/supervisor/SA — masked ID only, never raw Aadhaar on listings. */
const getForBooking = async (req, res, next) => {
  try {
    const { Booking } = require('../models');
    const booking = await Booking.findByPk(req.params.id);
    if (!booking) return error(res, 'Booking not found', 404);
    const { canOperateBooking } = require('../services/bookingService');
    if (!(await canOperateBooking(req.user, booking))) {
      return error(res, 'Forbidden', 403);
    }
    const data = await seekerKyc.operatorView(booking.seeker_user_id);
    return success(res, { booking_id: booking.id, seeker_kyc: data });
  } catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

module.exports = { getMine, submitMine, getForBooking };
