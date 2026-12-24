const { getModelsForHostel } = require('../helpers/hostelContext');
const { tenantStanding, standingsByMobile, mobileDigits } = require('./eyeStanding');
const { rentStanding } = require('./gateRules');
const { encryptEmbedding } = require('./faceCrypto');
const dayjs = require('dayjs');

const pullEyeEnrollments = async (hostel) => {
  const client = require('./vitaEyeClient');
  const { FaceEnrollment, User } = require('../models');
  const query = new URLSearchParams();
  if (hostel.id) query.set('hostelId', String(hostel.id));
  if (hostel.eye_link_code) query.set('code', String(hostel.eye_link_code));
  const result = await client.request(`/api/v1/link/enrollments?${query}`);
  const rows = result.body?.data?.enrollments || [];
  const ctx = await getModelsForHostel(hostel);
  let copied = 0;
  for (const row of rows) {
    const embedding = Array.isArray(row.embedding) ? row.embedding.map(Number) : [];
    const mobile = mobileDigits(row.mobile);
    if (!mobile || embedding.length < 8) continue;
    const users = await User.findAll({ where: { phone: { [require('sequelize').Op.like]: `%${mobile}%` } }, attributes: ['id', 'phone'], limit: 50 });
    const userIds = users.filter((user) => mobileDigits(user.phone) === mobile).map((user) => user.id);
    if (!userIds.length) continue;
    const tenant = await ctx.models.Tenant.findOne({
      where: {
        user_id: { [require('sequelize').Op.in]: userIds },
        ...(ctx.isolated ? {} : { hostel_id: hostel.id }),
      },
    });
    if (!tenant) continue;
    const cipher = encryptEmbedding(embedding);
    const existing = await FaceEnrollment.findOne({
      where: { hostel_id: hostel.id, person_type: 'resident', person_id: tenant.id },
    });
    const faceCount = Math.max(0, Number(row.faceCount ?? row.face_count) || 0);
    const engine = {
      model_name: row.modelName || 'vita-eye',
      model_version: row.modelVersion || null,
      embed_provider: 'vita-eye',
      vita_eye_face_count: faceCount,
      vita_eye_enrolled_at: faceCount >= 5 ? new Date() : null,
    };
    if (existing) await existing.update({ embedding_cipher: cipher, ...engine });
    else {
      await FaceEnrollment.create({
        hostel_id: hostel.id,
        person_type: 'resident',
        person_id: tenant.id,
        embedding_cipher: cipher,
        consent_at: new Date(),
        ...engine,
      });
    }
    require('./gateSync').syncPerson(hostel.id, 'resident', tenant.id).catch(() => {});
    copied += 1;
  }
  return copied;
};

const pushStandings = async (hostel) => {
  const client = require('./vitaEyeClient');
  const { User, GatePass } = require('../models');
  const { Op } = require('sequelize');
  const ctx = await getModelsForHostel(hostel);
  const tenants = await ctx.models.Tenant.findAll({
    where: ctx.isolated ? {} : { hostel_id: hostel.id },
    attributes: ['id', 'user_id', 'full_name', 'status', 'room_id'],
    include: [{ model: ctx.models.Room, as: 'room', attributes: ['room_number'], required: false }],
  });
  const userIds = [...new Set(tenants.map((tenant) => tenant.user_id).filter(Boolean))];
  const users = userIds.length
    ? await User.findAll({ where: { id: userIds }, attributes: ['id', 'first_name', 'last_name', 'phone'] })
    : [];
  const byUser = new Map(users.map((user) => [user.id, user]));
  const invoices = await ctx.models.RentPayment.findAll({
    where: {
      status: { [Op.ne]: 'cancelled' },
      ...(ctx.isolated ? {} : { hostel_id: hostel.id }),
    },
    attributes: ['tenant_id', 'status', 'due_date', 'total_amount', 'paid_amount'],
  });
  const invoicesOf = new Map();
  invoices.forEach((invoice) => {
    const list = invoicesOf.get(invoice.tenant_id) || [];
    list.push(invoice);
    invoicesOf.set(invoice.tenant_id, list);
  });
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
  const today = dayjs().startOf('day');
  const rows = tenants.map((tenant) => {
    const user = byUser.get(tenant.user_id);
    const standing = tenantStanding(tenant.status, passesOf.get(tenant.id) || []);
    const rent = rentStanding(invoicesOf.get(tenant.id) || []);
    const exempt = (passesOf.get(tenant.id) || []).some((pass) => {
      if (!pass.exemption_until) return false;
      const until = dayjs(pass.exemption_until).startOf('day');
      return until.isValid() && !today.isAfter(until);
    });
    const restricted = standing.status === 'ACTIVE' && rent.state === 'hold' && !exempt
      ? { status: 'SUSPENDED', reason: `Rent due ${rent.due} is unpaid after the 3-day grace` }
      : standing;
    return {
      stayTenantId: tenant.id,
      name: tenant.full_name || [user?.first_name, user?.last_name].filter(Boolean).join(' ') || `Tenant ${tenant.id}`,
      mobile: mobileDigits(user?.phone),
      roomNumber: tenant.room?.room_number || '',
      ...restricted,
    };
  });
  const standings = standingsByMobile(rows);
  const result = await client.request('/api/v1/link/standings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: hostel.eye_link_code, standings }),
  });
  return result.body?.data || { updated: standings.length };
};

const rotateEyeLinkCode = async (hostel, previous, code) => {
  const client = require('./vitaEyeClient');
  if (!client.configStatus?.().urlConfigured && !String(process.env.VITA_EYE_URL || process.env.VITA_EYE_API_URL || '').trim()) {
    return { updated: false, skipped: true };
  }
  const result = await client.request('/api/v1/link/link-code', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ hostelId: hostel.id, previous, code }),
  });
  return result.body?.data || { updated: false };
};

const eraseEyeHostel = async (hostel) => {
  const client = require('./vitaEyeClient');
  const result = await client.request('/api/v1/link/erase', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ hostelId: hostel.id, code: hostel.eye_link_code }),
  });
  return result.body?.data || { erased: 0 };
};

module.exports = {
  pullEyeEnrollments,
  pushStandings,
  rotateEyeLinkCode,
  eraseEyeHostel,
};
