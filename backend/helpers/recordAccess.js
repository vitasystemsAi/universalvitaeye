/**
 * Owners, supervisors and staff may only touch their own PGs, the records inside them and the people who belong to them.
 * Other roles are limited by their own controllers, so these checks let them through.
 */
const { error } = require('../utils/response');
const { assertHostelAccess, guardHostelRecord, hostelIdsFor } = require('./hostelAccess');

const DESK_ROLES = ['owner', 'supervisor', 'staff'];
const isDesk = (user) => DESK_ROLES.includes(user?.role);

const ids = (values) => [...new Set(values.map(Number).filter((id) => Number.isInteger(id) && id > 0))];
const bodyHostelIds = ({ body }) => ids([body?.hostelId, body?.hostel_id, ...(Array.isArray(body?.hostelIds) ? body.hostelIds : [])]);
const queryHostelIds = ({ query }) => ids([query?.hostelId, query?.hostel_id]);

/** Refusal for a request that names somebody else's PG. A PG that does not exist is left to the controller. */
const foreignHostelRefusal = async (req) => {
  if (!isDesk(req.user)) return null;
  const foreign = async (id) => (await assertHostelAccess(req.user, id)).status === 403;
  for (const id of bodyHostelIds(req)) if (await foreign(id)) return { status: 403, message: 'This PG is not yours' };
  // The query only says where to look for a record, so the answer does not confirm the record exists.
  for (const id of queryHostelIds(req)) if (await foreign(id)) return { status: 404, message: 'Record not found' };
  return null;
};

/** Route check. Put it after multer on upload routes, because the form fields are only readable there. */
const ownHostelOnly = async (req, res, next) => {
  try {
    const refused = await foreignHostelRefusal(req);
    return refused ? error(res, refused.message, refused.status) : next();
  } catch (err) {
    return next(err);
  }
};

/** Route check for a PG named in the address, such as /hostels/:id. */
const ownHostel = async (req, res, next) => {
  try {
    if (!isDesk(req.user)) return next();
    const access = await assertHostelAccess(req.user, req.params.id);
    return access.ok ? next() : error(res, access.message, access.status);
  } catch (err) {
    return next(err);
  }
};

/** Route check for a record of the main database, for example ownRecord('Room', (req) => req.params.id, 'Room'). */
const ownRecord = (modelName, idOf, label) => async (req, res, next) => {
  try {
    const id = Number(idOf(req)) || null;
    if (!id || !isDesk(req.user)) return next();
    const record = await require('../models')[modelName].findByPk(id, { attributes: ['id', 'hostel_id'] });
    if (!record) return next();
    const access = await guardHostelRecord(req, record, label);
    return access.ok ? next() : error(res, access.message, access.status);
  } catch (err) {
    return next(err);
  }
};

/** True when this login belongs only to PGs the caller runs. */
const managesUser = async (req, user) => {
  if (!user) return false;
  if (req.user.role === 'super_admin' || Number(req.user.id) === Number(user.id)) return true;
  if (!isDesk(req.user) || !['tenant', 'staff', 'supervisor'].includes(user.role)) return false;
  const mine = (await hostelIdsFor(req)).map(Number);
  const { Staff, SupervisorHostel } = require('../models');
  if (user.role === 'supervisor') {
    const links = await SupervisorHostel.findAll({ where: { supervisor_id: user.id }, attributes: ['hostel_id'] });
    return links.length > 0 && links.every((link) => mine.includes(Number(link.hostel_id)));
  }
  if (user.role === 'staff') {
    const jobs = await Staff.findAll({ where: { user_id: user.id }, attributes: ['hostel_id'] });
    return jobs.length > 0 && jobs.every((job) => mine.includes(Number(job.hostel_id)));
  }
  const stay = await require('./deskRecord').locateTenant(user.id);
  return Boolean(stay) && mine.includes(Number(stay.tenant.hostel_id));
};

module.exports = { foreignHostelRefusal, ownHostelOnly, ownHostel, ownRecord, managesUser };
