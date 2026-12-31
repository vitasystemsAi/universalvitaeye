const crypto = require('crypto');
const { Op } = require('sequelize');
const { Hostel, User, GatePass } = require('../models');
const { success } = require('../utils/response');
const { getModelsForHostel } = require('../helpers/hostelContext');
const { ensureEyeLinkCode } = require('../services/eyeLinkCode');
const dayjs = require('dayjs');
const { tenantStanding, standingsByMobile, mobileDigits } = require('../services/eyeStanding');
const { rentStanding } = require('../services/gateRules');
const { faceCountComplete } = require('../services/vitaEyeGate');
const staffEye = require('../services/staffEye');

const ACTIVE_TENANT = { [Op.in]: ['active', 'pending'] };

/** Vita Eye is told only whether someone is under 18, never the date of birth. Null means not on file. */
const isMinor = (dateOfBirth) => {
  const born = dateOfBirth ? dayjs(dateOfBirth) : null;
  return born?.isValid() ? dayjs().diff(born, 'year') < 18 : null;
};

const likeOf = (q) => `%${String(q).replace(/[\\%_]/g, '').slice(0, 80)}%`;

const linkError = (res, message, statusCode, code) => res.status(statusCode).json({
  success: false,
  message,
  code,
  errors: { code, reason: code },
});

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

const unknownCode = (res) => linkError(res, 'No Vita Stay hostel uses that code', 404, 'link_code_unknown');

const tenantWhere = (ctx, hostel, extra = {}) => ({
  ...extra,
  ...(ctx.isolated ? {} : { hostel_id: hostel.id }),
});

const invoiceWhere = (ctx, hostel, extra = {}) => ({
  ...extra,
  ...(ctx.isolated ? {} : { hostel_id: hostel.id }),
});

const stampOf = (value) => {
  if (!value) return 0;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : 0;
};

const updatedAtOf = (row) => row?.updatedAt || row?.updated_at || null;

const isoOf = (ms) => (ms ? new Date(ms).toISOString() : null);

const latestStamp = (...values) => values.reduce((max, value) => Math.max(max, stampOf(value)), 0);

const parseUpdatedSince = (raw) => {
  if (raw == null || raw === '') return { since: null };
  const date = new Date(String(raw));
  if (Number.isNaN(date.getTime())) return { error: true };
  return { since: date };
};

const etagOf = (parts) => `"${crypto.createHash('sha256').update(parts.join('|')).digest('hex')}"`;

const noneMatch = (header, etag) => {
  const incoming = String(header || '').split(',').map((part) => part.trim().replace(/^W\//, '')).filter(Boolean);
  return incoming.includes('*') || incoming.includes(etag);
};

async function loadTenants(hostel, where, limit) {
  const ctx = await getModelsForHostel(hostel);
  const scoped = tenantWhere(ctx, hostel, { ...where, status: ACTIVE_TENANT });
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
      personType: 'resident',
      stayTenantId: tenant.id,
      name: tenantName(tenant, user),
      roomNumber: tenant.room?.room_number || '',
      mobile: user?.phone || null,
      isMinor: isMinor(tenant.date_of_birth),
    };
  });
}

async function standingsVersion(hostel, ctx, queryKey) {
  const scope = tenantWhere(ctx, hostel);
  const invoiceScope = invoiceWhere(ctx, hostel);
  const [tenantStamp, invoiceStamp, passStamp, tenantUsers] = await Promise.all([
    ctx.models.Tenant.max('updatedAt', { where: scope }),
    ctx.models.RentPayment.max('updatedAt', { where: invoiceScope }),
    GatePass.max('updatedAt', { where: { hostel_id: hostel.id, person_type: 'resident' } }),
    ctx.models.Tenant.findAll({ where: scope, attributes: ['user_id'] }),
  ]);
  const { FaceEnrollment } = require('../models');
  const enrollStamp = await FaceEnrollment.max('updatedAt', { where: { hostel_id: hostel.id, person_type: 'resident' } });
  const userIds = [...new Set(tenantUsers.map((row) => row.user_id).filter(Boolean))];
  const userStamp = userIds.length ? await User.max('updatedAt', { where: { id: userIds } }) : null;
  const day = dayjs().format('YYYY-MM-DD');
  const staff = await staffEye.staffRows(hostel);
  return etagOf([
    hostel.id,
    day,
    stampOf(tenantStamp),
    stampOf(invoiceStamp),
    stampOf(passStamp),
    stampOf(userStamp),
    stampOf(enrollStamp),
    stampOf(updatedAtOf(hostel)),
    hostel.require_vita_eye_before_gate ? '1' : '0',
    staff.map((row) => `${row.stayStaffId}:${row.updatedAt}:${row.status}:${row.faceCountInStay}`).join(','),
    queryKey,
  ]);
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
    if (!Number.isInteger(hostelId) || hostelId < 1) return linkError(res, 'Hostel not found', 404, 'hostel_not_found');
    const hostel = await Hostel.findByPk(hostelId);
    if (!hostel) return linkError(res, 'Hostel not found', 404, 'hostel_not_found');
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

    // Vita Eye asks for staff by name. An older Vita Eye does not, and still gets tenants only.
    const withStaff = req.query.include === 'staff';
    const mobile = mobileDigits(req.query.mobile);
    if (mobile) {
      const staff = withStaff ? await staffEye.staffByMobile(hostel, mobile) : null;
      const staffHit = staff
        ? [{ personType: 'staff', stayTenantId: null, stayStaffId: staff.stayStaffId, name: staff.name, roomNumber: '', role: staff.role, mobile: staff.mobile }]
        : [];
      const phoneUsers = await User.findAll({
        where: { phone: { [Op.like]: `%${mobile}%` } },
        attributes: ['id', 'phone'],
        limit: 50,
      });
      const userIds = phoneUsers
        .filter((user) => mobileDigits(user.phone) === mobile)
        .map((user) => user.id);
      if (!userIds.length) return success(res, staffHit);
      const rows = await loadTenants(hostel, { user_id: { [Op.in]: userIds } }, 5);
      return success(res, [...rows.filter((row) => mobileDigits(row.mobile) === mobile), ...staffHit]);
    }

    const q = String(req.query.q || '').trim();
    const safe = q.replace(/[\\%_]/g, '');
    if (safe.length < 2) return linkError(res, 'Type at least 2 letters of the name', 400, 'query_too_short');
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
    return success(res, withStaff ? [...rows, ...await staffEye.listStaff(hostel, { q: safe })] : rows);
  } catch (err) {
    next(err);
  }
};

/** The person at this PG behind a mobile: `{ mobile, email, residentId, staffId }`, or null. */
const personByMobile = async (hostel, raw) => {
  const mobile = mobileDigits(raw);
  if (!mobile) return null;
  const users = (await User.findAll({
    where: { phone: { [Op.like]: `%${mobile}%` } }, attributes: ['id', 'phone', 'email'], limit: 50,
  })).filter((user) => mobileDigits(user.phone) === mobile);
  const rows = users.length ? await loadTenants(hostel, { user_id: { [Op.in]: users.map((user) => user.id) } }, 5) : [];
  const resident = rows.find((row) => mobileDigits(row.mobile) === mobile) || null;
  const staff = await staffEye.staffByMobile(hostel, mobile);
  if (!resident && !staff) return null;
  return {
    mobile,
    email: resident && users.length === 1 ? users[0].email || null : null,
    residentId: resident?.stayTenantId || null,
    staffId: staff?.stayStaffId || null,
  };
};

exports.sendEnrollOtp = async (req, res, next) => {
  try {
    const hostel = await findHostel(req.params.code);
    if (!hostel) return unknownCode(res);
    const otp = String(req.body?.otp || '');
    if (!/^\d{6}$/.test(otp)) return linkError(res, 'A 6-digit code is required', 422, 'otp_required');
    const person = await personByMobile(hostel, req.body?.mobile);
    if (!person) return success(res, { registered: false, sent: false });
    const sent = await require('../services/eyeEnrollOtp').deliverEnrollOtp({
      hostelName: hostel.name, mobile: person.mobile, email: person.email, otp,
    });
    return success(res, { registered: true, sent });
  } catch (err) {
    next(err);
  }
};

/** Vita Eye erased this person's face, so the copy kept here goes too. */
exports.eraseEnrollment = async (req, res, next) => {
  try {
    const hostel = await findHostel(req.params.code);
    if (!hostel) return unknownCode(res);
    const person = await personByMobile(hostel, req.body?.mobile);
    const { revokeStayForPerson } = require('../services/vitaEyePrivacy');
    let revoked = 0;
    for (const [personType, personId] of [['resident', person?.residentId], ['staff', person?.staffId]]) {
      if (personId) {
        // eslint-disable-next-line no-await-in-loop
        revoked += (await revokeStayForPerson({ hostelId: hostel.id, personType, personId, reason: 'erased_in_vita_eye' })).revoked;
      }
    }
    return success(res, { revoked });
  } catch (err) {
    next(err);
  }
};

exports.standings = async (req, res, next) => {
  try {
    const hostel = await findHostel(req.params.code);
    if (!hostel) return unknownCode(res);

    const parsed = parseUpdatedSince(req.query.updatedSince);
    if (parsed.error) return linkError(res, 'updatedSince must be an ISO date', 400, 'invalid_updated_since');

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limitRaw = parseInt(req.query.limit, 10);
    const limit = Number.isInteger(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 500) : null;
    const queryKey = [
      parsed.since ? parsed.since.toISOString() : '',
      limit ? String(page) : '',
      limit ? String(limit) : '',
    ].join(':');

    const ctx = await getModelsForHostel(hostel);
    const etag = await standingsVersion(hostel, ctx, queryKey);
    res.set('ETag', etag);
    res.set('Cache-Control', 'private, must-revalidate');
    if (noneMatch(req.get('If-None-Match'), etag)) return res.status(304).end();

    const scope = tenantWhere(ctx, hostel);
    const invoiceScope = invoiceWhere(ctx, hostel, { status: { [Op.ne]: 'cancelled' } });
    const since = parsed.since;

    let tenantIds = null;
    const staffRows = await staffEye.staffRows(hostel);
    if (since) {
      const sinceWhere = { updatedAt: { [Op.gt]: since } };
      const [changedTenants, changedInvoices, changedPasses, scopedTenants] = await Promise.all([
        ctx.models.Tenant.findAll({ where: { ...scope, ...sinceWhere }, attributes: ['id', 'user_id'] }),
        ctx.models.RentPayment.findAll({ where: { ...invoiceScope, ...sinceWhere }, attributes: ['tenant_id'] }),
        GatePass.findAll({
          where: { hostel_id: hostel.id, person_type: 'resident', ...sinceWhere },
          attributes: ['person_id'],
        }),
        ctx.models.Tenant.findAll({ where: scope, attributes: ['id', 'user_id'] }),
      ]);
      const hostelUserIds = [...new Set(scopedTenants.map((row) => row.user_id).filter(Boolean))];
      const changedUsers = hostelUserIds.length
        ? await User.findAll({
          where: { id: hostelUserIds, updatedAt: { [Op.gt]: since } },
          attributes: ['id'],
        })
        : [];
      const changedUserIds = new Set(changedUsers.map((user) => user.id));
      const ids = new Set([
        ...changedTenants.map((row) => row.id),
        ...changedInvoices.map((row) => row.tenant_id),
        ...changedPasses.map((row) => row.person_id),
        ...scopedTenants.filter((row) => changedUserIds.has(row.user_id)).map((row) => row.id),
      ]);
      const seedUsers = scopedTenants.filter((row) => ids.has(row.id)).map((row) => row.user_id).filter(Boolean);
      const seedPhones = seedUsers.length
        ? await User.findAll({ where: { id: seedUsers }, attributes: ['id', 'phone'] })
        : [];
      const changedStaff = staffRows.filter((row) => stampOf(row.updatedAt) > since.getTime());
      const mobiles = new Set([...seedPhones.map((user) => mobileDigits(user.phone)), ...changedStaff.map((row) => row.mobile)].filter(Boolean));
      if (mobiles.size) {
        const allUsers = hostelUserIds.length
          ? await User.findAll({ where: { id: hostelUserIds }, attributes: ['id', 'phone'] })
          : [];
        const sameMobileUsers = new Set(
          allUsers.filter((user) => mobiles.has(mobileDigits(user.phone))).map((user) => user.id)
        );
        scopedTenants.forEach((row) => {
          if (sameMobileUsers.has(row.user_id)) ids.add(row.id);
        });
      }
      tenantIds = [...ids];
      if (!tenantIds.length && !changedStaff.length) {
        return success(res, {
          checkedAt: new Date().toISOString(),
          version: etag,
          delta: true,
          updatedSince: since.toISOString(),
          standings: [],
        });
      }
    }

    const tenantFilter = tenantIds ? { ...scope, id: { [Op.in]: tenantIds } } : scope;
    const tenants = await ctx.models.Tenant.findAll({
      where: tenantFilter,
      attributes: ['id', 'user_id', 'full_name', 'status', 'room_id', 'updatedAt'],
      include: [{ model: ctx.models.Room, as: 'room', attributes: ['room_number', 'updatedAt'], required: false }],
      limit: 10000,
    });
    const invoices = await ctx.models.RentPayment.findAll({
      where: tenantIds
        ? { ...invoiceScope, tenant_id: { [Op.in]: tenantIds } }
        : invoiceScope,
      attributes: ['tenant_id', 'status', 'due_date', 'total_amount', 'paid_amount', 'updatedAt'],
    });
    const invoicesOf = new Map();
    invoices.forEach((invoice) => {
      const list = invoicesOf.get(invoice.tenant_id) || [];
      list.push(invoice);
      invoicesOf.set(invoice.tenant_id, list);
    });
    const userIds = [...new Set(tenants.map((tenant) => tenant.user_id).filter(Boolean))];
    const users = userIds.length
      ? await User.findAll({
        where: { id: userIds },
        attributes: ['id', 'first_name', 'last_name', 'phone', 'updatedAt'],
      })
      : [];
    const byUser = new Map(users.map((user) => [user.id, user]));
    const passWhere = { hostel_id: hostel.id, person_type: 'resident' };
    if (tenantIds) passWhere.person_id = { [Op.in]: tenantIds };
    const passes = await GatePass.findAll({
      where: passWhere,
      attributes: ['person_id', 'access', 'hold_reason', 'exemption_until', 'updatedAt'],
    });
    const { FaceEnrollment } = require('../models');
    const enrollments = await FaceEnrollment.findAll({
      where: { hostel_id: hostel.id, person_type: 'resident' },
      attributes: ['person_id', 'vita_eye_face_count', 'updatedAt'],
    });
    const enrollOf = new Map(enrollments.map((row) => [row.person_id, row]));
    const vitaEyeRequired = Boolean(hostel.require_vita_eye_before_gate);
    const passesOf = new Map();
    passes.forEach((pass) => {
      const list = passesOf.get(pass.person_id) || [];
      list.push(pass);
      passesOf.set(pass.person_id, list);
    });
    const rows = tenants.map((tenant) => {
      const user = byUser.get(tenant.user_id);
      const passesFor = passesOf.get(tenant.id) || [];
      const invoicesFor = invoicesOf.get(tenant.id) || [];
      const standing = tenantStanding(tenant.status, passesFor);
      const rent = rentStanding(invoicesFor);
      const exempt = passesFor.some((pass) => require('../services/gateSync').hasActiveExemption(pass));
      const restricted = standing.status === 'ACTIVE' && rent.state === 'hold' && !exempt
        ? { status: 'SUSPENDED', reason: `Rent due ${rent.due} is unpaid after the 3-day grace` }
        : standing;
      const updatedAt = latestStamp(
        updatedAtOf(tenant),
        updatedAtOf(tenant.room),
        updatedAtOf(user),
        ...invoicesFor.map((invoice) => updatedAtOf(invoice)),
        ...passesFor.map((pass) => updatedAtOf(pass)),
      );
      const enroll = enrollOf.get(tenant.id);
      const vitaEyeEnrolled = faceCountComplete(enroll?.vita_eye_face_count);
      return {
        stayTenantId: tenant.id,
        name: tenantName(tenant, user),
        mobile: mobileDigits(user?.phone),
        roomNumber: tenant.room?.room_number || '',
        updatedAt: isoOf(Math.max(updatedAt, enroll ? stampOf(enroll.updatedAt) : 0)),
        vitaEyeRequired,
        vitaEyeEnrolled,
        faceInStay: Boolean(enroll),
        faceCountInStay: Number(enroll?.vita_eye_face_count) || 0,
        ...restricted,
      };
    });
    let standings = staffEye.mergeStandings(standingsByMobile(rows), staffRows);
    if (since) {
      const sinceMs = since.getTime();
      standings = standings.filter((row) => !row.updatedAt || stampOf(row.updatedAt) > sinceMs);
    }
    const total = standings.length;
    if (limit) standings = standings.slice((page - 1) * limit, page * limit);
    return success(res, {
      checkedAt: new Date().toISOString(),
      version: etag,
      delta: Boolean(since),
      updatedSince: since ? since.toISOString() : null,
      page: limit ? page : 1,
      limit: limit || total,
      total,
      standings,
    });
  } catch (err) {
    next(err);
  }
};

exports.recordEnrollment = async (req, res, next) => {
  try {
    const hostel = await findHostel(req.params.code);
    if (!hostel) return unknownCode(res);
    const embedding = Array.isArray(req.body?.embedding) ? req.body.embedding.map(Number) : [];
    if (embedding.length < 8 || embedding.some((value) => !Number.isFinite(value))) {
      return linkError(res, 'A face embedding is required', 422, 'embedding_required');
    }
    const mobile = mobileDigits(req.body?.mobile);
    const stayTenantId = Number(req.body?.stayTenantId);
    const ctx = await getModelsForHostel(hostel);
    let tenant = null;
    if (Number.isInteger(stayTenantId) && stayTenantId > 0) {
      tenant = await ctx.models.Tenant.findByPk(stayTenantId);
    }
    if (!tenant && mobile) {
      const users = await User.findAll({ where: { phone: { [Op.like]: `%${mobile}%` } }, attributes: ['id', 'phone'], limit: 50 });
      const userIds = users.filter((user) => mobileDigits(user.phone) === mobile).map((user) => user.id);
      if (userIds.length) {
        tenant = await ctx.models.Tenant.findOne({
          where: { ...tenantWhere(ctx, hostel), user_id: { [Op.in]: userIds }, status: ACTIVE_TENANT },
        });
      }
    }
    if (tenant && !ctx.isolated && Number(tenant.hostel_id) !== Number(hostel.id)) tenant = null;
    const staff = mobile ? await staffEye.staffByMobile(hostel, mobile) : null;
    if (!tenant && !staff) return linkError(res, 'Tenant not found', 404, 'tenant_not_found');
    const { encryptEmbedding } = require('../services/faceCrypto');
    const { FaceEnrollment } = require('../models');
    const cipher = encryptEmbedding(embedding);
    if (staff) {
      const count = Math.max(0, Number(req.body?.faceCount ?? req.body?.face_count) || 0);
      const saved = await staffEye.saveStaffFace(hostel, staff.stayStaffId, {
        cipher, faceCount: count, modelName: req.body?.modelName, modelVersion: req.body?.modelVersion,
      });
      if (!tenant) {
        // Vita Eye starts everyone as active, so send the current standing in case the gate holds them.
        require('../services/vitaEyeOutbox').emitStaffEvent(hostel.id, staff.stayStaffId).catch(() => {});
        return success(res, {
          recorded: true,
          enrollmentId: saved.id,
          personType: 'staff',
          personId: staff.stayStaffId,
          faceCount: count,
          complete: faceCountComplete(count),
        });
      }
    }
    const now = new Date();
    let row = await FaceEnrollment.findOne({
      where: { hostel_id: hostel.id, person_type: 'resident', person_id: tenant.id },
    });
    const faceCount = Math.max(0, Number(req.body?.faceCount ?? req.body?.face_count) || 0);
    const engine = {
      model_name: req.body?.modelName || 'vita-eye',
      model_version: req.body?.modelVersion || null,
      embed_provider: 'vita-eye',
      vita_eye_face_count: faceCount,
      vita_eye_enrolled_at: faceCountComplete(faceCount) ? now : null,
    };
    if (row) {
      await row.update({ embedding_cipher: cipher, consent_at: row.consent_at || now, ...engine });
    } else {
      row = await FaceEnrollment.create({
        hostel_id: hostel.id,
        person_type: 'resident',
        person_id: tenant.id,
        embedding_cipher: cipher,
        consent_at: now,
        ...engine,
      });
    }
    try {
      await require('../services/vitaEyeOutbox').requeueHostelEvents(hostel.id);
    } catch (requeueErr) {
      require('../config/logger').warn(`Vita Eye outbox requeue skipped: ${requeueErr.message}`);
    }
    require('../services/gateSync').syncPerson(hostel.id, 'resident', tenant.id).catch(() => {});
    // Vita Eye starts everyone as active, so tell it now if this resident is already restricted.
    const heldPass = await GatePass.findOne({
      where: { hostel_id: hostel.id, person_type: 'resident', person_id: tenant.id, access: 'hold' },
    });
    if (heldPass) {
      require('../services/vitaEyeOutbox').emitGateEvent(heldPass, 'gate.access_changed').catch(() => {});
    }
    return success(res, {
      recorded: true,
      enrollmentId: row.id,
      personId: tenant.id,
      faceCount,
      complete: faceCountComplete(faceCount),
    });
  } catch (err) {
    next(err);
  }
};

exports.tenant = async (req, res, next) => {
  try {
    const hostel = await findHostel(req.params.code);
    if (!hostel) return unknownCode(res);
    const stayTenantId = Number(req.params.tenantId);
    if (!Number.isInteger(stayTenantId) || stayTenantId < 1) {
      return linkError(res, 'Tenant not found', 404, 'tenant_not_found');
    }
    const rows = await loadTenants(hostel, { id: stayTenantId }, 1);
    if (!rows.length) return linkError(res, 'That tenant is not in this hostel', 404, 'tenant_not_found');
    return success(res, rows[0]);
  } catch (err) {
    next(err);
  }
};

exports.staffMember = async (req, res, next) => {
  try {
    const hostel = await findHostel(req.params.code);
    if (!hostel) return unknownCode(res);
    const id = Number(req.params.staffId);
    const [row] = Number.isInteger(id) && id > 0 ? await staffEye.listStaff(hostel, { id }) : [];
    if (!row) return linkError(res, 'That staff member is not in this hostel', 404, 'staff_not_found');
    return success(res, row);
  } catch (err) {
    next(err);
  }
};

exports.linkError = linkError;
