const { Op } = require('sequelize');
const { Hostel, User, GatePass } = require('../models');
const { success, error } = require('../utils/response');
const { getModelsForHostel } = require('../helpers/hostelContext');
const { ensureEyeLinkCode } = require('../services/eyeLinkCode');
const dayjs = require('dayjs');
const { tenantStanding, standingsByMobile, mobileDigits } = require('../services/eyeStanding');
const { rentStanding } = require('../services/gateRules');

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

const unknownCode = (res) => error(res, 'No Vita Stay hostel uses that code', 404, { reason: 'link_code_unknown' });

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
    if (!hostel) return unknownCode(res);
    return success(res, presentHostel(hostel));
  } catch (err) {
    next(err);
  }
};

exports.hostelById = async (req, res, next) => {
  try {
    const hostelId = Number(req.params.hostelId);
    if (!Number.isInteger(hostelId) || hostelId < 1) return error(res, 'Hostel not found', 404);
    const hostel = await Hostel.findByPk(hostelId);
    if (!hostel) return error(res, 'Hostel not found', 404);
    const linkCode = await ensureEyeLinkCode(hostel);
    return success(res, { ...presentHostel(hostel), linkCode });
  } catch (err) {
    next(err);
  }
};

exports.tenants = async (req, res, next) => {
  try {
    const hostel = await findHostel(req.params.code);
    if (!hostel) return unknownCode(res);

    const mobile = mobileDigits(req.query.mobile);
    if (mobile) {
      const phoneUsers = await User.findAll({
        where: { phone: { [Op.like]: `%${mobile}%` } },
        attributes: ['id', 'phone'],
        limit: 50,
      });
      const userIds = phoneUsers
        .filter((user) => mobileDigits(user.phone) === mobile)
        .map((user) => user.id);
      if (!userIds.length) return success(res, []);
      const rows = await loadTenants(hostel, { user_id: { [Op.in]: userIds } }, 5);
      return success(res, rows.filter((row) => mobileDigits(row.mobile) === mobile));
    }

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

exports.standings = async (req, res, next) => {
  try {
    const hostel = await findHostel(req.params.code);
    if (!hostel) return unknownCode(res);
    const ctx = await getModelsForHostel(hostel);
    const tenantWhere = ctx.isolated ? {} : { hostel_id: hostel.id };
    const tenants = await ctx.models.Tenant.findAll({
      where: tenantWhere,
      attributes: ['id', 'user_id', 'full_name', 'status'],
      limit: 10000,
    });
    const invoices = await ctx.models.RentPayment.findAll({
      where: { ...tenantWhere, status: { [Op.ne]: 'cancelled' } },
      attributes: ['tenant_id', 'status', 'due_date', 'total_amount', 'paid_amount'],
    });
    const invoicesOf = new Map();
    invoices.forEach((invoice) => {
      const list = invoicesOf.get(invoice.tenant_id) || [];
      list.push(invoice);
      invoicesOf.set(invoice.tenant_id, list);
    });
    const userIds = [...new Set(tenants.map((tenant) => tenant.user_id).filter(Boolean))];
    const users = userIds.length
      ? await User.findAll({ where: { id: userIds }, attributes: ['id', 'first_name', 'last_name', 'phone'] })
      : [];
    const byUser = new Map(users.map((user) => [user.id, user]));
    const passes = await GatePass.findAll({
      where: { hostel_id: hostel.id, person_type: 'resident' },
      attributes: ['person_id', 'access', 'hold_reason', 'exemption_until'],
    });
    const passesOf = new Map();
    passes.forEach((pass) => {
      const list = passesOf.get(pass.person_id) || [];
      list.push(pass);
      passesOf.set(pass.person_id, list);
    });
    const rows = tenants.map((tenant) => {
      const user = byUser.get(tenant.user_id);
      const passesFor = passesOf.get(tenant.id) || [];
      const standing = tenantStanding(tenant.status, passesFor);
      const rent = rentStanding(invoicesOf.get(tenant.id) || []);
      const today = dayjs().startOf('day');
      const exempt = passesFor.some((pass) => {
        if (!pass.exemption_until) return false;
        const until = dayjs(pass.exemption_until).startOf('day');
        return until.isValid() && !today.isAfter(until);
      });
      const restricted = standing.status === 'ACTIVE' && rent.state === 'hold' && !exempt
        ? { status: 'SUSPENDED', reason: `Rent due ${rent.due} is unpaid after the 3-day grace` }
        : standing;
      return {
        stayTenantId: tenant.id,
        name: tenantName(tenant, user),
        mobile: mobileDigits(user?.phone),
        ...restricted,
      };
    });
    return success(res, { checkedAt: new Date().toISOString(), standings: standingsByMobile(rows) });
  } catch (err) {
    next(err);
  }
};

exports.tenant = async (req, res, next) => {
  try {
    const hostel = await findHostel(req.params.code);
    if (!hostel) return unknownCode(res);
    const stayTenantId = Number(req.params.tenantId);
    if (!Number.isInteger(stayTenantId) || stayTenantId < 1) return error(res, 'Tenant not found', 404);
    const rows = await loadTenants(hostel, { id: stayTenantId }, 1);
    if (!rows.length) return error(res, 'That tenant is not in this hostel', 404);
    return success(res, rows[0]);
  } catch (err) {
    next(err);
  }
};
