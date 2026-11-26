const { Op } = require('sequelize');
const { Hostel, User } = require('../models');
const { success, error } = require('../utils/response');
const { getModelsForHostel } = require('../helpers/hostelContext');

const likeOf = (q) => `%${String(q).replace(/[\\%_]/g, '').slice(0, 80)}%`;

const findHostel = (code) => {
  if (!/^\d{12}$/.test(code || '')) return null;
  return Hostel.findOne({ where: { eye_link_code: code } });
};

const tenantName = (tenant, user) => {
  const named = String(tenant.full_name || '').trim();
  if (named) return named;
  const fromUser = [user?.first_name, user?.last_name].filter(Boolean).join(' ').trim();
  return fromUser || `Tenant ${tenant.id}`;
};

const presentHostel = (hostel) => ({
  hostelId: hostel.id,
  name: hostel.name,
  code: hostel.code,
  city: hostel.city,
  state: hostel.state,
  address: hostel.address,
  capacity: hostel.capacity,
  contactPhone: hostel.contact_phone,
  contactEmail: hostel.contact_email,
  status: hostel.status,
});

async function loadTenants(hostel, where, limit) {
  const ctx = await getModelsForHostel(hostel);
  const scoped = { ...where, hostel_id: hostel.id, status: { [Op.in]: ['active', 'pending'] } };
  const tenants = await ctx.models.Tenant.findAll({
    where: scoped,
    include: [{ model: ctx.models.Room, as: 'room', attributes: ['room_number'], required: false }],
    limit,
    order: [['full_name', 'ASC']],
  });
  const userIds = [...new Set(tenants.map((tenant) => tenant.user_id).filter(Boolean))];
  const users = userIds.length
    ? await User.findAll({ where: { id: userIds }, attributes: ['id', 'first_name', 'last_name', 'phone'] })
    : [];
  const byId = new Map(users.map((user) => [user.id, user]));
  return tenants.map((tenant) => {
    const user = byId.get(tenant.user_id);
    return {
      stayTenantId: tenant.id,
      name: tenantName(tenant, user),
      roomNumber: tenant.room?.room_number || '',
      mobile: user?.phone || null,
    };
  });
}

exports.hostel = async (req, res, next) => {
  try {
    const hostel = await findHostel(req.params.code);
    if (!hostel) return error(res, 'No Vita Stay hostel uses that code', 404);
    return success(res, presentHostel(hostel));
  } catch (err) {
    next(err);
  }
};

exports.tenants = async (req, res, next) => {
  try {
    const hostel = await findHostel(req.params.code);
    if (!hostel) return error(res, 'No Vita Stay hostel uses that code', 404);
    const q = String(req.query.q || '').trim();
    const safe = q.replace(/[\\%_]/g, '');
    if (safe.length < 2) return error(res, 'Type at least 2 letters of the name', 400);
    const like = likeOf(q);
    const namedUsers = await User.findAll({
      where: { [Op.or]: [{ first_name: { [Op.like]: like } }, { last_name: { [Op.like]: like } }] },
      attributes: ['id'],
      limit: 100,
    });
    const userIds = namedUsers.map((user) => user.id);
    const rows = await loadTenants(hostel, {
      [Op.or]: [
        { full_name: { [Op.like]: like } },
        ...(userIds.length ? [{ user_id: { [Op.in]: userIds } }] : []),
      ],
    }, 20);
    return success(res, rows);
  } catch (err) {
    next(err);
  }
};

exports.tenant = async (req, res, next) => {
  try {
    const hostel = await findHostel(req.params.code);
    if (!hostel) return error(res, 'No Vita Stay hostel uses that code', 404);
    const stayTenantId = Number(req.params.tenantId);
    if (!Number.isInteger(stayTenantId) || stayTenantId < 1) return error(res, 'Tenant not found', 404);
    const rows = await loadTenants(hostel, { id: stayTenantId }, 1);
    if (!rows.length) return error(res, 'That tenant is not in this hostel', 404);
    return success(res, rows[0]);
  } catch (err) {
    next(err);
  }
};
