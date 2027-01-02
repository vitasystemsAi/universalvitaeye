const crypto = require('crypto');
const dayjs = require('dayjs');
const { Op, literal } = require('sequelize');
const {
  Tenant, User, Room, Bed, Hostel, BedAssignment, RentPayment, TenantDocument,
} = require('../models');
const { success, created, paginated, error } = require('../utils/response');
const { getSort } = require('../utils/pagination');
const { passwordFields, hashPassword } = require('../helpers/password');
const { generateReceiptNumber, generateInvoiceNumber } = require('../helpers/token');
const { nextCycleAfter } = require('../services/rentCycle');
const { getModelsForHostel } = require('../helpers/hostelContext');
const { cleanTenantName, stampDisplayName } = require('../utils/tenantDisplayName');

const USER_FIELDS = new Set(['email', 'password', 'first_name', 'last_name', 'phone']);
const SKIP_FIELDS = new Set([
  ...USER_FIELDS,
  'identities',
  'hostel_id',
  'room_id',
  'bed_id',
  'status',
  'create_login',
  'confirm_password',
  'room_type',
  'payments',
  'rent_due_day',
  'next_rent_due_date',
]);

const MOBILE_REGEX = /^[6-9]\d{9}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NO_LOGIN_EMAIL_DOMAIN = 'nologin.vitastay.local';
const PAYMENT_METHODS = ['cash', 'upi', 'card', 'bank', 'online'];
const PAYMENT_METHOD_LABELS = {
  cash: 'Cash', upi: 'UPI', card: 'Card', bank: 'Bank Transfer', online: 'Online',
};
const MOBILE_FIELDS = [
  ['phone', 'Mobile number'],
  ['alternate_phone', 'Alternate mobile number'],
  ['emergency_contact_phone', 'Emergency contact mobile number'],
  ['emergency_contact_alternate', 'Emergency alternate number'],
  ['guardian_phone', 'Guardian mobile number'],
];

const ID_FORMATS = {
  aadhar: { label: 'Aadhaar', pattern: /^\d{12}$/, hint: '12 digits' },
  pan: { label: 'PAN', pattern: /^[A-Z]{5}[0-9]{4}[A-Z]$/, hint: '5 letters + 4 digits + 1 letter' },
  passport: { label: 'Passport', pattern: /^[A-Z][0-9]{7}$/, hint: '1 letter + 7 digits' },
  driving_license: { label: 'Driving License', pattern: /^[A-Z]{2}[0-9]{2}[0-9A-Z]{6,12}$/, hint: 'state code + RTO code + number' },
  voter_id: { label: 'Voter ID', pattern: /^[A-Z]{3}[0-9]{7}$/, hint: '3 letters + 7 digits' },
};

/** Uppercases and strips spaces/hyphens in place; returns an error message for the first invalid ID. */
const normalizeAndValidateIdentities = (identities) => {
  for (let i = 0; i < identities.length; i += 1) {
    const identity = identities[i];
    if (!identity?.id_number) continue;
    if (/^\*+$/.test(String(identity.id_number).trim())) {
      identity.id_number = '';
      continue;
    }
    identity.id_number = String(identity.id_number).toUpperCase().replace(/[\s-]/g, '');
    const format = ID_FORMATS[identity.document_type || identity.id_type];
    if (format && !format.pattern.test(identity.id_number)) {
      return `ID #${i + 1}: invalid ${format.label} number (${format.hint})`;
    }
  }
  return null;
};

const statusFilter = (value) => {
  const list = String(value).split(',').map((s) => s.trim()).filter(Boolean);
  return list.length > 1 ? { [Op.in]: list } : list[0];
};

const listWhere = async (base, query, models = require('../models')) => {
  const where = { ...base };
  if (query.status) where.status = statusFilter(query.status);
  if (query.roomId) where.room_id = Number(query.roomId);
  if (query.leaving === '1' || query.leaving === 'true') {
    where.move_out_date = { [Op.ne]: null };
  }
  if (query.payment === 'due' || query.payment === 'clear') {
    const invWhere = { status: { [Op.in]: ['pending', 'partial', 'overdue'] } };
    if (base.hostel_id) invWhere.hostel_id = base.hostel_id;
    else if (query.hostelId) invWhere.hostel_id = Number(query.hostelId);
    const openPayments = models.RentPayment
      ? await models.RentPayment.findAll({
        where: invWhere,
        attributes: ['tenant_id', 'total_amount', 'paid_amount'],
        raw: true,
      })
      : [];
    const owingIds = [...new Set(
      openPayments
        .filter((p) => Number(p.total_amount || 0) - Number(p.paid_amount || 0) > 0.009)
        .map((p) => Number(p.tenant_id))
        .filter(Boolean),
    )];
    if (query.payment === 'due') {
      where[Op.and] = [...(where[Op.and] || []), { id: { [Op.in]: owingIds.length ? owingIds : [0] } }];
    } else if (owingIds.length) {
      where[Op.and] = [...(where[Op.and] || []), { id: { [Op.notIn]: owingIds } }];
    }
  }
  const q = String(query.search || '').trim().slice(0, 80);
  if (q) {
    const like = { [Op.like]: `%${q}%` };
    const users = await User.findAll({
      where: { [Op.or]: [{ phone: like }, { first_name: like }, { last_name: like }] },
      attributes: ['id'],
    });
    const roomHits = models.Room
      ? await models.Room.findAll({ where: { room_number: like }, attributes: ['id'] })
      : [];
    const search = {
      [Op.or]: [
        { full_name: like },
        { user_id: { [Op.in]: users.map((user) => user.id).concat([0]) } },
        ...(roomHits.length ? [{ room_id: { [Op.in]: roomHits.map((room) => room.id) } }] : []),
      ],
    };
    where[Op.and] = [...(where[Op.and] || []), search];
  }
  if (query.access === 'active' || query.access === 'restricted') {
    const { GatePass } = require('../models');
    const passWhere = { person_type: 'resident', access: 'open' };
    if (query.hostelId) passWhere.hostel_id = Number(query.hostelId);
    const open = await GatePass.findAll({ where: passWhere, attributes: ['person_id', 'hostel_id'] });
    const ids = [...new Set(open.map((pass) => pass.person_id))];
    const clause = query.access === 'active'
      ? { [Op.in]: ids.length ? ids : [0] }
      : { [Op.notIn]: ids.length ? ids : [0] };
    where[Op.and] = [...(where[Op.and] || []), { id: clause }];
  } else if (query.access === 'not_created') {
    const { FaceEnrollment } = require('../models');
    const faceWhere = { person_type: 'resident' };
    if (query.hostelId) faceWhere.hostel_id = Number(query.hostelId);
    const enrolled = await FaceEnrollment.findAll({ where: faceWhere, attributes: ['person_id'] });
    const enrolledIds = [...new Set(enrolled.map((e) => e.person_id))];
    if (enrolledIds.length) {
      where[Op.and] = [...(where[Op.and] || []), { id: { [Op.notIn]: enrolledIds } }];
    }
  }
  return where;
};

const LIST_ATTRIBUTES = [
  'id', 'user_id', 'hostel_id', 'room_id', 'bed_id', 'bio_id', 'full_name', 'photo',
  'move_in_date', 'move_out_date', 'next_rent_due_date', 'status',
  'aadhar', 'pan', 'passport', 'driving_license', 'voter_id',
];
const { naturalSql } = require('../services/roomSort');

const tenantOrder = (query) => (query.sortBy
  ? getSort(query, ['created_at', 'move_in_date'])
  : [
    ...naturalSql('`room`.`room_number`'),
    ...naturalSql('`bed`.`bed_number`'),
  ]);

const roomIncludeFor = (RoomModel, query) => {
  const floor = query.floor === undefined || query.floor === '' ? null : Number(query.floor);
  const filtering = Number.isInteger(floor);
  const acWhere = query.ac === 'ac' ? { is_ac: true } : query.ac === 'non_ac' ? { is_ac: false } : null;
  const where = {
    ...(filtering ? { floor } : {}),
    ...(acWhere || {}),
  };
  return {
    model: RoomModel,
    as: 'room',
    attributes: ['id', 'room_number', 'floor', 'rent', 'is_ac'],
    required: filtering || Boolean(acWhere),
    ...(Object.keys(where).length ? { where } : {}),
  };
};

const stampGateAccess = async (rows, role) => {
  const ids = rows.map((row) => row.id).filter(Boolean);
  if (!ids.length) return rows;
  const held = new Set();
  const open = new Set();
  const acked = new Set();
  const readerPin = new Map();
  const passMeta = new Map();
  const { canExtend } = require('../services/gateSync');
  const notePass = (key, pass) => {
    if (pass.pin) readerPin.set(key, String(pass.pin));
    if (pass.id) {
      passMeta.set(key, {
        id: pass.id,
        exemption_used: Boolean(pass.exemption_used),
        exemption_until: pass.exemption_until || null,
        can_extend: canExtend(pass, role),
      });
    }
    if (pass.sync_state === 'acked') acked.add(key);
    if (pass.access === 'open') open.add(key);
    else if (pass.access && pass.access !== 'open') held.add(key);
  };
  const byHostel = new Map();
  rows.forEach((row) => {
    const hid = row.hostel_id || row.hostel?.id;
    if (!hid || !row.id) return;
    if (!byHostel.has(hid)) byHostel.set(hid, []);
    byHostel.get(hid).push(row.id);
  });
  const hasFace = new Set();
  const master = require('../models');
  const allDevices = byHostel.size
    ? await master.GateDevice.findAll({
      where: { hostel_id: { [Op.in]: [...byHostel.keys()] } },
      attributes: ['id', 'hostel_id'],
      raw: true,
    })
    : [];
  await Promise.all([...byHostel.entries()].map(async ([hid, hIds]) => {
    const deviceIds = allDevices.filter((device) => Number(device.hostel_id) === Number(hid)).map((device) => device.id);
    const [passes, faces] = await Promise.all([
      deviceIds.length
        ? master.GatePass.findAll({
          where: {
            person_type: 'resident',
            person_id: { [Op.in]: hIds },
            device_id: { [Op.in]: deviceIds },
          },
          attributes: ['id', 'person_id', 'hostel_id', 'access', 'pin', 'sync_state', 'device_id', 'exemption_used', 'exemption_until', 'hold_flags'],
          raw: true,
        })
        : [],
      // Faces live in the main database; branch databases have no face table.
      master.FaceEnrollment.findAll({
        where: { hostel_id: hid, person_type: 'resident', person_id: { [Op.in]: hIds } },
        attributes: ['person_id'],
        raw: true,
      }),
    ]);
    passes.forEach((pass) => {
      notePass(`${hid}:${pass.person_id}`, pass);
    });
    faces.forEach((face) => hasFace.add(`${hid}:${face.person_id}`));
  }));
    const earliestDueByKey = new Map();
    const owingByKey = new Map();
    const oldOwingByKey = new Map();
    const { isOldDue } = require('../services/oldDues');
    const todayStr = dayjs().format('YYYY-MM-DD');
    const rentByHostel = new Map();
    rows.forEach((row) => {
      const hid = row.hostel_id || row.hostel?.id;
      if (!hid || !row.id) return;
      if (!rentByHostel.has(hid)) rentByHostel.set(hid, []);
      rentByHostel.get(hid).push(row.id);
    });
    await Promise.all([...rentByHostel.entries()].map(async ([hid, hIds]) => {
      const ctx = await getModelsForHostel(hid);
      if (!ctx.models?.RentPayment) return;
      const payments = await ctx.models.RentPayment.findAll({
        where: {
          tenant_id: { [Op.in]: hIds },
          status: { [Op.in]: ['pending', 'partial', 'overdue'] },
        },
        attributes: ['tenant_id', 'hostel_id', 'due_date', 'month_year', 'notes', 'total_amount', 'paid_amount'],
        raw: true,
      });
      payments.forEach((payment) => {
        const owing = Number(payment.total_amount || 0) - Number(payment.paid_amount || 0);
        if (owing > 0.009) {
          const key = `${hid}:${payment.tenant_id}`;
          if (payment.due_date && String(payment.due_date) <= todayStr) {
            const bucket = isOldDue(payment) ? oldOwingByKey : owingByKey;
            bucket.set(key, Math.round(((bucket.get(key) || 0) + owing) * 100) / 100);
          }
          if (payment.due_date) {
            const prev = earliestDueByKey.get(key);
            if (!prev || String(payment.due_date) < String(prev)) {
              earliestDueByKey.set(key, payment.due_date);
            }
          }
        }
      });
    }));
    return rows.map((row) => {
    const key = `${row.hostel_id || row.hostel?.id}:${row.id}`;
    const pin = readerPin.get(key);
    const onReader = row.bio_id != null && pin != null && String(pin) === String(row.bio_id) && acked.has(key);
    row.reader_face = onReader;
    row.vita_eye_face = hasFace.has(key);
    row.rent_owing = owingByKey.get(key) || 0;
    row.old_due_owing = oldOwingByKey.get(key) || 0;
    if (open.has(key)) {
      row.gate_access = 'active';
    } else if (held.has(key)) {
      row.gate_access = 'restricted';
    } else {
      row.gate_access = 'not_created';
    }
    row.grace_days_left = null;
    const meta = passMeta.get(key);
    if (meta) {
      row.gate_pass_id = meta.id;
      row.exemption_used = meta.exemption_used;
      row.exemption_until = meta.exemption_until || null;
      row.can_extend = meta.can_extend;
    }
    const graceDueDate = earliestDueByKey.get(key) || row.next_rent_due_date;
    if (row.gate_access === 'active' && graceDueDate) {
      const today = dayjs().startOf('day');
      const due = dayjs(graceDueDate).startOf('day');
      if (due.isValid() && !today.isBefore(due)) {
        const diff = today.diff(due, 'day');
        if (diff <= 3) row.grace_days_left = 3 - diff;
      }
    }
    return row;
  });
};

const stay = require('../services/tenantStay');
const { createAuditLog } = require('../helpers/audit');

const { INACTIVE_STATUSES } = stay;
const DUE_STATUSES = ['pending', 'partial', 'overdue'];

const locateTenantForRequest = async (req, tenantId, { strict = false } = {}) => {
  const master = require('../models');
  const { getModelsForHostel } = require('../helpers/hostelContext');
  const { hostelIdsFor } = require('../helpers/hostelAccess');
  const id = Number(tenantId);
  if (!id) return null;
  const requested = Number(req.query?.hostelId || req.body?.hostel_id || req.body?.hostelId) || null;
  const owned = await hostelIdsFor(req);
  if (requested && owned && !owned.includes(requested)) return null;

  const fromHostel = async (hostelId) => {
    const ctx = await getModelsForHostel(hostelId);
    if (!ctx.hostel) return null;
    const tenant = await ctx.models.Tenant.findByPk(id);
    if (!tenant) return null;
    if (!ctx.isolated && Number(tenant.hostel_id) !== Number(ctx.hostel.id)) return null;
    return { ctx, tenant };
  };

  if (requested) {
    const hit = await fromHostel(requested);
    // The same id can exist in another of the owner's PGs. A named PG must never fall through to it.
    if (hit || strict) return hit;
  }

  const hostelIds = owned || (await master.Hostel.findAll({
    where: { database_name: { [Op.ne]: null } },
    attributes: ['id'],
  })).map((hostel) => hostel.id);
  const hits = [];
  for (const hostelId of hostelIds) {
    const hit = await fromHostel(hostelId);
    if (hit) hits.push(hit);
  }
  if (hits.length === 1) return hits[0];
  if (!owned) {
    const masterTenant = await master.Tenant.findByPk(id);
    if (!masterTenant) return null;
    const ctx = await getModelsForHostel(masterTenant.hostel_id);
    if (!ctx.isolated) return { ctx, tenant: masterTenant };
  }
  return null;
};

/** The one tenant this request may act on, or null. Owners and supervisors reach only their own PGs. */
const deskTenant = (req) => locateTenantForRequest(req, req.params.id, { strict: true });

/** Rows listed from a branch database carry source=branch; everything else lives in the master DB. */
const resolveTenantDb = async (req) => {
  const src = { ...req.query, ...req.body };
  const hostelId = Number(src.hostelId || src.hostel_id) || null;
  if (hostelId && src.source === 'branch') {
    const { getModelsForHostel } = require('../helpers/hostelContext');
    const ctx = await getModelsForHostel(hostelId);
    if (ctx.hostel) return ctx.models;
  }
  return require('../models');
};

const getPendingDues = async (db, tenantId, transaction) => {
  const rows = await db.RentPayment.findAll({
    where: { tenant_id: tenantId, status: { [Op.in]: DUE_STATUSES } },
    order: [['due_date', 'ASC']],
    transaction,
  });
  const items = rows
    .map((p) => {
      const total = Number(p.total_amount) || 0;
      const paid = Number(p.paid_amount) || 0;
      return {
        id: p.id,
        invoice_number: p.invoice_number,
        month_year: p.month_year,
        notes: p.notes,
        due_date: p.due_date,
        status: p.status,
        total_amount: total,
        paid_amount: paid,
        balance: Math.max(0, Math.round((total - paid) * 100) / 100),
      };
    })
    .filter((item) => item.balance > 0);
  return { items, total: items.reduce((sum, item) => sum + item.balance, 0) };
};

const PERSON_NAME = /^[A-Za-z][A-Za-z .'-]{1,99}$/;
const RELATION = /^[A-Za-z][A-Za-z .'-]{1,49}$/;

const validateMobileFields = (body) => {
  for (const [field, label] of MOBILE_FIELDS) {
    const value = body[field];
    if (value === undefined || value === null || value === '') continue;
    if (!MOBILE_REGEX.test(String(value).trim())) {
      return `${label} must be 10 digits and start with 6, 7, 8 or 9`;
    }
  }
  const contactName = String(body.emergency_contact_name || '').trim();
  const relation = String(body.emergency_contact_relation || '').trim();
  if (contactName && !PERSON_NAME.test(contactName)) {
    return 'Emergency contact name must be letters, not a number';
  }
  if (relation && !RELATION.test(relation)) {
    return 'Relationship must be letters, such as Father or Spouse';
  }
  return null;
};

const placeholderEmail = () => `tenant.${crypto.randomUUID()}@${NO_LOGIN_EMAIL_DOMAIN}`;

/** Every stay a login has had, in any PG. `deleted` means one was removed from an archive. */
const pastStays = async (userId) => {
  const hostels = await Hostel.findAll({ attributes: ['id', 'name', 'database_name'] });
  const live = [];
  let deleted = false;
  const perPg = await require('../utils/mapLimit').mapLimit(hostels, async (hostel) => {
    const ctx = await getModelsForHostel(hostel);
    const rows = await ctx.models.Tenant.findAll({
      where: { user_id: userId, ...(ctx.isolated ? {} : { hostel_id: hostel.id }) },
      paranoid: false,
    });
    return { hostel, ctx, rows };
  });
  for (const { hostel, ctx, rows } of perPg) {
    rows.forEach((tenant) => {
      if (tenant.deletedAt) deleted = true;
      else live.push({ tenant, hostel, source: ctx.isolated ? 'branch' : undefined });
    });
  }
  return { live, deleted };
};

const parsePaymentSplits = (value) => parseMaybeJson(value, [])
  .map((row) => ({
    method: String(row?.method || '').toLowerCase(),
    amount: Math.round((Number(row?.amount) || 0) * 100) / 100,
    reference: row?.reference ? String(row.reference).trim().slice(0, 100) : '',
    allocate_to: ['rent', 'deposit', 'auto'].includes(String(row?.allocate_to || '').toLowerCase())
      ? String(row.allocate_to).toLowerCase()
      : 'auto',
  }))
  .filter((row) => row.amount > 0);

const parseMaybeJson = (value, fallback = []) => {
  if (value == null || value === '') return fallback;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
};

const toBool = (value, defaultValue = false) => {
  if (value === undefined || value === null || value === '') return defaultValue;
  if (typeof value === 'boolean') return value;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
};

const splitFullName = (fullName = '', firstName = '', lastName = '') => {
  const cleaned = String(fullName || '').trim();
  if (!cleaned) {
    return {
      first_name: firstName || 'Tenant',
      last_name: lastName || 'User',
    };
  }
  const parts = cleaned.split(/\s+/);
  return {
    first_name: parts[0],
    last_name: parts.slice(1).join(' ') || parts[0],
  };
};

const pickTenantFields = (body, { partial = false } = {}) => {
  const data = {};
  Object.keys(body || {}).forEach((key) => {
    if (SKIP_FIELDS.has(key)) return;
    if (body[key] === undefined) return;
    data[key] = body[key];
  });

  // An edit that does not mention these (a vacate date, a bed change) must leave them as they are.
  if (!partial || body.same_as_permanent !== undefined) data.same_as_permanent = toBool(body.same_as_permanent, true);
  if (!partial || body.is_student !== undefined) data.is_student = toBool(body.is_student, false);

  if (data.same_as_permanent && data.permanent_address) {
    data.current_address = data.permanent_address;
  }

  if (data.permanent_address && !data.address) {
    data.address = data.permanent_address;
  }

  if (!data.date_of_birth) delete data.date_of_birth;
  if (!data.move_in_date) delete data.move_in_date;

  ['monthly_rent', 'deposit_amount', 'advance_amount'].forEach((field) => {
    if (data[field] !== undefined && data[field] !== '') {
      data[field] = Number(data[field]) || 0;
    }
  });

  return data;
};

const ID_COLUMNS = ['aadhar', 'pan', 'passport', 'driving_license', 'voter_id'];

const hasMoveInKyc = (row) => {
  const json = typeof row?.toJSON === 'function' ? row.toJSON() : (row || {});
  if (ID_COLUMNS.some((key) => String(json[key] || '').trim())) return true;
  return (json.documents || []).some((doc) => ID_COLUMNS.includes(doc.document_type) && (doc.id_number_cipher || doc.file_path));
};

const stampMoveInKyc = (json) => {
  json.move_in_kyc = hasMoveInKyc(json);
  stampDisplayName(json);
  return json;
};

const syncIdNumberColumns = (tenantData, identities = []) => {
  identities.forEach((identity) => {
    const type = identity.document_type || identity.id_type;
    const number = identity.id_number;
    if (!type || !number) return;
    if (type === 'aadhar') tenantData.aadhar = number;
    if (type === 'pan') tenantData.pan = number;
    if (type === 'passport') tenantData.passport = number;
    if (type === 'driving_license') tenantData.driving_license = number;
    if (type === 'voter_id') tenantData.voter_id = number;
  });
};

const sanitizeTenantPayload = (tenant) => {
  const json = typeof tenant?.toJSON === 'function' ? tenant.toJSON() : { ...tenant };
  const { signPrivateUrl } = require('../services/uploadAccess');
  const { serializeDocument, maskId } = require('../services/kycAtRest');
  if (Array.isArray(json.documents)) {
    json.documents = json.documents.map((doc) => serializeDocument(doc, { signUrl: signPrivateUrl }));
  }
  stampMoveInKyc(json);
  stampDisplayName(json);
  if (json.aadhar) {
    json.aadhar_masked = maskId(json.aadhar);
    delete json.aadhar;
  }
  if (json.pan) {
    json.pan_masked = maskId(json.pan);
    delete json.pan;
  }
  delete json.passport;
  delete json.driving_license;
  delete json.voter_id;
  if (json.photo) json.photo = signPrivateUrl(json.photo);
  return json;
};

const saveIdentityDocuments = async ({ tenantId, identities, files, userId, transaction, DocumentModel }) => {
  const Doc = DocumentModel || TenantDocument;
  const docs = [];
  for (let i = 0; i < identities.length; i += 1) {
    const identity = identities[i];
    const type = identity.document_type || identity.id_type;
    const number = identity.id_number;
    if (!type || !number) continue;

    const front = files?.[`id_${i}_front`]?.[0] || (i === 0 ? files?.id_front?.[0] : null);
    const back = files?.[`id_${i}_back`]?.[0] || (i === 0 ? files?.id_back?.[0] : null);
    if (!front) continue;

    const labels = {
      aadhar: 'Aadhaar Card',
      pan: 'PAN Card',
      passport: 'Passport',
      driving_license: 'Driving License',
      voter_id: 'Voter ID',
      other: 'ID Document',
    };

    const kycAtRest = require('../services/kycAtRest');
    let frontPath = `/uploads/tenants/${front.filename}`;
    let backPath = back ? `/uploads/tenants/${back.filename}` : null;
    frontPath = kycAtRest.encryptFileInPlace(frontPath);
    if (backPath) backPath = kycAtRest.encryptFileInPlace(backPath);

    docs.push({
      tenant_id: tenantId,
      document_type: type,
      title: `${labels[type] || 'ID'} - ****`,
      id_number: null,
      id_number_cipher: kycAtRest.encryptIdNumber(number),
      file_path: frontPath,
      back_file_path: backPath,
      expiry_date: identity.expiry_date || null,
      file_size: front.size,
      mime_type: front.mimetype,
      uploaded_by: userId,
      is_encrypted: true,
    });
  }

  if (docs.length) {
    await Doc.bulkCreate(docs, { transaction });
  }
  return docs;
};

exports.getAll = async (req, res, next) => {
  try {
    const { liveHostelsFor, listTenants } = require('../services/liveScope');
    const scope = await liveHostelsFor(req);
    if (scope) {
      const listed = await listTenants(scope, req.query);
      return paginated(res, listed.rows, listed);
    }

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(500, Math.max(1, parseInt(req.query.limit, 10) || 100));
    const offset = (page - 1) * limit;
    const ownedIds = await require('../helpers/hostelAccess').listableHostelIds(req);
    const hostelId = req.query.hostelId ? Number(req.query.hostelId) : null;
    const { getModelsForHostel } = require('../helpers/hostelContext');
    const master = require('../models');

    if (ownedIds && hostelId && !ownedIds.includes(hostelId)) {
      return paginated(res, [], { page, limit, total: 0 });
    }
    if (ownedIds) {
      const targetIds = hostelId ? [hostelId] : ownedIds;
      const accessFilterEarly = String(req.query.access || '').trim();
      const pageInSql = targetIds.length === 1 && !accessFilterEarly;
      const merged = [];
      let total = 0;
      const contexts = (await require('../helpers/hostelContext').getModelsForHostels(targetIds))
        .filter((ctx) => ctx.hostel && ctx.hostel.status !== 'pending_approval');
      const perPg = await require('../utils/mapLimit').mapLimit(contexts, async (ctx) => {
        const id = Number(ctx.hostel.id);
        const listQuery = { ...req.query, hostelId: id };
        delete listQuery.access;
        const where = await listWhere(ctx.isolated ? {} : { hostel_id: id }, listQuery, ctx.models);
        if (pageInSql) total += await ctx.models.Tenant.count({ where });
        const rows = await ctx.models.Tenant.findAll({
          where,
          include: [
            roomIncludeFor(ctx.models.Room, req.query),
            { model: ctx.models.Bed, as: 'bed', attributes: ['id', 'bed_number'], required: false },
          ],
          attributes: LIST_ATTRIBUTES,
          order: tenantOrder(req.query),
          subQuery: false,
          ...(pageInSql ? { limit, offset } : {}),
        });
        return { ctx, rows };
      });
      const userIds = [...new Set(perPg.flatMap(({ rows }) => rows.map((row) => row.user_id)).filter(Boolean))];
      const users = userIds.length
        ? await master.User.findAll({
          where: { id: userIds },
          attributes: ['id', 'first_name', 'last_name', 'phone', 'avatar', 'email'],
        })
        : [];
      const userMap = Object.fromEntries(users.map((user) => [user.id, user]));
      for (const { ctx, rows } of perPg) {
        rows.forEach((row) => {
          const json = row.toJSON();
          json.user = userMap[row.user_id] || null;
          json.hostel = { id: ctx.hostel.id, name: ctx.hostel.name, database_name: ctx.databaseName };
          if (ctx.isolated) json.source = 'branch';
          stampMoveInKyc(json);
          merged.push(json);
        });
      }
      const accessFilter = String(req.query.access || '').trim().toLowerCase();
      let stamped = await stampGateAccess(merged, req.user.role);
      if (accessFilter) {
        stamped = stamped.filter((row) => {
          const g = String(row.gate_access || '').toLowerCase();
          if (accessFilter === 'active') return g === 'active';
          if (accessFilter === 'restricted' || accessFilter === 'hold') return g !== 'active' && g !== 'not_created';
          if (accessFilter === 'not_created') return g === 'not_created';
          if (accessFilter === 'faces') return row.reader_face === true;
          return true;
        });
        const { compareRoomNumbers } = require('../services/roomSort');
        stamped.sort((a, b) => {
          const roomCmp = compareRoomNumbers(a.room?.room_number, b.room?.room_number);
          if (roomCmp) return roomCmp;
          return compareRoomNumbers(a.bed?.bed_number, b.bed?.bed_number);
        });
        const pageRows = stamped.slice(offset, offset + limit);
        return paginated(res, pageRows, { page, limit, total: stamped.length });
      }
      return paginated(res, stamped, { page, limit, total: pageInSql ? total : stamped.length });
    }

    if (hostelId) {
      const ctx = await getModelsForHostel(hostelId);
      if (!ctx.hostel) return error(res, 'Hostel not found', 404);
      if (ctx.hostel.status === 'pending_approval') {
        return paginated(res, [], { page, limit, total: 0 });
      }

      const where = await listWhere(ctx.isolated ? {} : { hostel_id: hostelId }, { ...req.query, hostelId }, ctx.models);

      const { count, rows } = await ctx.models.Tenant.findAndCountAll({
        where,
        include: [
          roomIncludeFor(ctx.models.Room, req.query),
          { model: ctx.models.Bed, as: 'bed', attributes: ['id', 'bed_number'], required: false },
        ],
        attributes: LIST_ATTRIBUTES,
        order: tenantOrder(req.query),
        subQuery: false,
        limit,
        offset,
      });

      const userIds = rows.map((r) => r.user_id).filter(Boolean);
      const users = userIds.length
        ? await master.User.findAll({
          where: { id: userIds },
          attributes: ['id', 'first_name', 'last_name', 'phone', 'avatar', 'email'],
        })
        : [];
      const userMap = Object.fromEntries(users.map((u) => [u.id, u]));

      const mapped = rows.map((row) => {
        const json = row.toJSON();
        json.user = userMap[row.user_id] || null;
        json.hostel = { id: ctx.hostel.id, name: ctx.hostel.name, database_name: ctx.databaseName };
        if (ctx.isolated) json.source = 'branch';
        stampMoveInKyc(json);
        return json;
      });

      return paginated(res, await stampGateAccess(mapped, req.user.role), { page, limit, total: count });
    }

    const where = await listWhere({}, req.query);

    const { count, rows } = await Tenant.findAndCountAll({
      where,
      include: [
        { model: User, as: 'user', attributes: ['id', 'first_name', 'last_name', 'phone', 'avatar', 'email'] },
        { model: Hostel, as: 'hostel', attributes: ['id', 'name', 'database_name', 'capacity'] },
        roomIncludeFor(Room, req.query),
        { model: Bed, as: 'bed', attributes: ['id', 'bed_number'], required: false },
      ],
      attributes: LIST_ATTRIBUTES,
      order: tenantOrder(req.query),
      subQuery: false,
      limit,
      offset,
    });

    return paginated(res, await stampGateAccess(rows.map((row) => stampMoveInKyc(row.toJSON())), req.user.role), { page, limit, total: count });
  } catch (err) {
    next(err);
  }
};

const HOSTEL_BILL_ATTRIBUTES = ['id', 'name', 'address', 'city', 'state', 'pincode', 'contact_phone', 'contact_email'];
const SAFE_USER_ATTRIBUTES = { exclude: ['password'] };

exports.getById = async (req, res, next) => {
  try {
    const src = { ...req.query, ...req.body };
    if (src.source === 'rds') {
      const { liveHostelsFor, tenantRecord } = require('../services/liveScope');
      const scope = await liveHostelsFor(req);
      const tenant = scope && await tenantRecord(scope, src.hostelId || src.hostel_id, req.params.id);
      if (!tenant) return error(res, 'Tenant not found', 404);
      return success(res, tenant);
    }
    const master = require('../models');
    const { foreignHostel } = require('../helpers/hostelAccess');
    const requestedHostel = Number(req.query.hostelId || req.body?.hostel_id) || null;
    if (requestedHostel && await foreignHostel(req, requestedHostel)) {
      return error(res, 'Tenant not found', 404);
    }
    let db = await resolveTenantDb(req);

    if (db === master) {
      const tenant = await Tenant.findByPk(req.params.id, {
        include: [
          { model: User, as: 'user', attributes: SAFE_USER_ATTRIBUTES },
          'hostel', 'room', 'bed', 'documents', 'rentPayments',
        ],
      });
      if (tenant && !(await foreignHostel(req, tenant.hostel_id))) {
        const payload = sanitizeTenantPayload(tenant);
        if (req.user.role !== 'tenant') payload.stay_events = await stay.stayEvents(tenant.hostel_id, tenant.id);
        return success(res, payload);
      }
      const located = await locateTenantForRequest(req, req.params.id);
      if (!located?.ctx.isolated) return error(res, 'Tenant not found', 404);
      db = located.ctx.models;
    }

    const tenant = await db.Tenant.findByPk(req.params.id, {
      include: [
        { model: db.Room, as: 'room', required: false },
        { model: db.Bed, as: 'bed', required: false },
        { model: db.TenantDocument, as: 'documents', required: false },
      ],
    });
    if (!tenant) return error(res, 'Tenant not found', 404);
    if (await foreignHostel(req, tenant.hostel_id || requestedHostel)) {
      return error(res, 'Tenant not found', 404);
    }
    const json = sanitizeTenantPayload(tenant);
    json.user = await master.User.findByPk(tenant.user_id, { attributes: SAFE_USER_ATTRIBUTES });
    json.hostel = await master.Hostel.findByPk(tenant.hostel_id, { attributes: HOSTEL_BILL_ATTRIBUTES });
    json.source = 'branch';
    if (req.user.role !== 'tenant') json.stay_events = await stay.stayEvents(tenant.hostel_id, tenant.id);
    return success(res, json);
  } catch (err) {
    next(err);
  }
};

const METHOD_BY_LABEL = Object.fromEntries(Object.entries(PAYMENT_METHOD_LABELS).map(([key, label]) => [label, key]));

const mapTransaction = (ft) => {
  const description = ft.description || '';
  const methodMatch = /\(([^)]+)\)/.exec(description);
  const refMatch = / - Ref (.+)$/.exec(description);
  return {
    id: ft.id,
    amount: Number(ft.amount) || 0,
    transaction_date: ft.transaction_date,
    description,
    method: methodMatch ? METHOD_BY_LABEL[methodMatch[1]] || null : null,
    reference: refMatch ? refMatch[1] : '',
  };
};

exports.getPayments = async (req, res, next) => {
  try {
    const src = { ...req.query, ...req.body };
    if (src.source === 'rds') {
      const { liveHostelsFor, tenantPayments } = require('../services/liveScope');
      const scope = await liveHostelsFor(req);
      const payload = scope && await tenantPayments(scope, src.hostelId || src.hostel_id, req.params.id);
      if (!payload) return error(res, 'Tenant not found', 404);
      return success(res, payload);
    }
    const master = require('../models');
    const located = await deskTenant(req);
    if (!located) return error(res, 'Tenant not found', 404);
    const { tenant, ctx: { models: db } } = located;

    const payments = await db.RentPayment.findAll({
      where: { tenant_id: tenant.id },
      include: [{ model: db.Room, as: 'room', attributes: ['id', 'room_number', 'floor'], required: false }],
      order: [['due_date', 'DESC'], ['id', 'DESC']],
    });

    const ids = payments.map((p) => p.id);
    const transactions = ids.length
      ? await db.FinanceTransaction.findAll({
        where: { reference_type: 'rent_payment', reference_id: { [Op.in]: ids } },
        order: [['id', 'ASC']],
      })
      : [];
    const txnsByPayment = transactions.reduce((acc, ft) => {
      (acc[ft.reference_id] = acc[ft.reference_id] || []).push(mapTransaction(ft));
      return acc;
    }, {});

    const summary = { billed: 0, paid: 0, outstanding: 0, deposit: Number(tenant.deposit_amount) || 0 };
    const rows = payments.map((p) => {
      const json = p.toJSON();
      const txns = txnsByPayment[p.id] || [];
      const total = Number(json.total_amount) || 0;
      const paid = Number(json.paid_amount) || 0;
      if (json.status !== 'cancelled') {
        summary.billed += total;
        summary.paid += paid;
        summary.outstanding += Math.max(0, total - paid);
      }
      json.transactions = txns;
      json.is_registration = txns.some((t) => t.description.startsWith('Registration payment'));
      json.splits = json.is_registration
        ? txns.filter((t) => t.method).map(({ method, amount, reference }) => ({ method, amount, reference }))
        : null;
      return json;
    });

    const hostel = await master.Hostel.findByPk(tenant.hostel_id, { attributes: HOSTEL_BILL_ATTRIBUTES });
    return success(res, { hostel, summary, payments: rows });
  } catch (err) {
    next(err);
  }
};

exports.create = async (req, res, next) => {
  const master = require('../models');
  const { getModelsForHostel } = require('../helpers/hostelContext');
  const t = await master.sequelize.transaction();
  let hostelTx = null;
  try {
    const body = req.body || {};
    const email = body.email ? String(body.email).trim().toLowerCase() : '';
    const phone = body.phone ? String(body.phone).trim() : '';
    const fullName = body.full_name;
    let hostel_id = Number(body.hostel_id);
    let room_id = body.room_id ? Number(body.room_id) : null;
    const bed_id = body.bed_id ? Number(body.bed_id) : null;
    let createLogin = toBool(body.create_login, false);
    const ownedIds = await require('../helpers/hostelAccess').hostelIdsFor(req);
    if (!hostel_id && Array.isArray(ownedIds) && ownedIds.length === 1) hostel_id = ownedIds[0];
    if (!hostel_id) {
      await t.rollback();
      return error(res, 'Select a hostel. A tenant has to belong to one PG.', 400);
    }
    if (ownedIds && !ownedIds.includes(hostel_id)) {
      await t.rollback();
      return error(res, 'This PG is not yours', 403);
    }
    const storedName = cleanTenantName(fullName);
    if (!storedName) {
      await t.rollback();
      return error(res, 'Enter the tenant name', 400);
    }
    const names = splitFullName(storedName, body.first_name, body.last_name);

    const mobileError = validateMobileFields(body);
    if (mobileError) {
      await t.rollback();
      return error(res, mobileError, 400);
    }

    if (email && !EMAIL_REGEX.test(email)) {
      await t.rollback();
      return error(res, 'Enter a valid email address', 400);
    }

    if (createLogin && (!email || !body.password || String(body.password).length < 6)) {
      createLogin = false;
    }

    const catalogHostel = await master.Hostel.findByPk(hostel_id);
    if (!catalogHostel) {
      await t.rollback();
      return error(res, 'Hostel/branch not found', 404);
    }
    if (catalogHostel.status === 'pending_approval') {
      await t.rollback();
      return error(res, 'Hostel/branch is awaiting Super Admin approval', 403);
    }
    if (createLogin) {
      const { entitlementsOf, UPGRADE_COPY } = require('../services/ownerPlan');
      if (!entitlementsOf(catalogHostel).tenant_portal) {
        await t.rollback();
        return error(res, UPGRADE_COPY.tenant_portal, 403);
      }
    }

    const identities = parseMaybeJson(body.identities, []).filter((row) => String(row?.id_number || '').trim());

    const idError = normalizeAndValidateIdentities(identities);
    if (idError) {
      await t.rollback();
      return error(res, idError, 400);
    }

    const payments = parsePaymentSplits(body.payments);
    if (payments.some((p) => !PAYMENT_METHODS.includes(p.method))) {
      await t.rollback();
      return error(res, 'Invalid payment method', 400);
    }

    const findLogin = async () => (email ? await User.findOne({ where: { email }, transaction: t }) : null)
      || (phone ? User.findOne({ where: { phone }, transaction: t }) : null);
    let existingUser = await findLogin();
    // At most two old logins can match: one by email, one by phone.
    for (let i = 0; i < 2 && existingUser?.role === 'tenant'; i += 1) {
      const past = await pastStays(existingUser.id);
      const archived = past.live.length === 1 && INACTIVE_STATUSES.includes(past.live[0].tenant.status)
        && (!ownedIds || ownedIds.includes(Number(past.live[0].hostel.id))) ? past.live[0] : null;
      if (archived) {
        await t.rollback();
        const name = archived.tenant.full_name || 'This person';
        return error(res, `${name} is already in the Archive of ${archived.hostel.name}. Open their profile and use Rejoin instead of adding them again.`, 409, {
          archived_tenant: { id: archived.tenant.id, hostel_id: archived.hostel.id, source: archived.source },
        });
      }
      if (past.live.length || !past.deleted) break;
      // Deleted from the archive: the old record keeps its history but gives up the phone and email.
      await existingUser.update({ phone: null, email: placeholderEmail(), is_active: false }, { transaction: t });
      existingUser = await findLogin();
    }

    let user;
    if (existingUser) {
      if (existingUser.role !== 'seeker') {
        await t.rollback();
        return error(res, email && existingUser.email === email ? 'Email already exists' : 'Phone already exists', 409);
      }

      const updateFields = {
        role: 'tenant',
        first_name: existingUser.first_name || names.first_name,
        last_name: existingUser.last_name || names.last_name,
        phone: existingUser.phone || phone,
        email: existingUser.email || email,
        is_active: createLogin ? true : existingUser.is_active,
      };
      if (createLogin && body.password) {
        Object.assign(updateFields, await passwordFields(body.password));
      }
      await existingUser.update(updateFields, { transaction: t });
      user = existingUser;
    } else {
      // Tenant rows require a user record; tenants without login get a disabled, password-less profile user.
      const credentialFields = createLogin
        ? await passwordFields(body.password)
        : { password: await hashPassword(crypto.randomBytes(32).toString('hex')) };

      user = await User.create({
        email: email || placeholderEmail(),
        ...credentialFields,
        first_name: names.first_name,
        last_name: names.last_name,
        phone: phone || null,
        role: 'tenant',
        is_active: createLogin,
      }, { transaction: t });
    }

    const ctx = await getModelsForHostel(catalogHostel);
    const db = ctx.models;
    hostelTx = ctx.isolated ? await db.sequelize.transaction() : t;

    let bed = null;
    let room = null;
    if (bed_id) {
      bed = await db.Bed.findByPk(bed_id, { transaction: hostelTx });
      if (!(await require('../helpers/hostelContext').bedInPg(ctx, bed, hostelTx)) || (room_id && bed.room_id !== room_id)) {
        await t.rollback();
        if (ctx.isolated) await hostelTx.rollback();
        return error(res, 'Selected bed not found in this room', 404);
      }
      if (bed.status !== 'vacant') {
        await t.rollback();
        if (ctx.isolated) await hostelTx.rollback();
        return error(res, `Bed ${bed.bed_number} is no longer available. Please pick another bed.`, 409);
      }
      room_id = bed.room_id;
      await require('../services/occupancyService').releaseStaleAssignments(db, bed.id, hostelTx);
      const stillHeld = await db.BedAssignment.findOne({
        where: { bed_id: bed.id, status: 'active' },
        transaction: hostelTx,
      });
      if (stillHeld) {
        await t.rollback();
        if (ctx.isolated) await hostelTx.rollback();
        return error(res, `Bed ${bed.bed_number} is no longer available. Please pick another bed.`, 409);
      }
      await bed.update({ status: 'occupied' }, { transaction: hostelTx });
      await db.Room.update({ status: 'occupied' }, { where: { id: bed.room_id }, transaction: hostelTx });
    }
    if (room_id) room = await db.Room.findByPk(room_id, { transaction: hostelTx });
    if (room && !require('../helpers/hostelContext').inPg(ctx, room)) {
      await t.rollback();
      if (ctx.isolated) await hostelTx.rollback();
      return error(res, 'Room not found', 404);
    }

    const tenantData = pickTenantFields(body);
    tenantData.full_name = storedName;
    if (req.files?.photo?.[0]) {
      tenantData.photo = `/uploads/tenants/${req.files.photo[0].filename}`;
    }
    syncIdNumberColumns(tenantData, identities);

    const maxBio = await db.Tenant.max('bio_id', { where: { hostel_id }, transaction: hostelTx });
    const nextBioId = (Number(maxBio) || 0) + 1;

    const tenant = await db.Tenant.create({
      user_id: user.id,
      hostel_id,
      room_id,
      bed_id,
      bio_id: tenantData.bio_id || nextBioId,
      move_in_date: tenantData.move_in_date || dayjs().format('YYYY-MM-DD'),
      status: 'active',
      ...tenantData,
    }, { transaction: hostelTx });

    await saveIdentityDocuments({
      tenantId: tenant.id,
      identities,
      files: req.files,
      userId: req.user.id,
      transaction: hostelTx,
      DocumentModel: db.TenantDocument,
    });

    if (bed_id) {
      await db.BedAssignment.create({
        bed_id,
        tenant_id: tenant.id,
        assigned_by: req.user.id,
        status: 'active',
      }, { transaction: hostelTx });
    }

    let registrationPayment = null;
    const stayType = String(body.stay_type || 'monthly').toLowerCase() === 'daily' ? 'daily' : 'monthly';
    const stayDays = Math.max(1, parseInt(body.stay_days, 10) || 1);
    const dailyRate = Math.max(0, Number(body.daily_rate) || 0);
    const moveInDateStr = tenantData.move_in_date || dayjs().format('YYYY-MM-DD');
    if (stayType === 'daily') {
      const calcMoveOut = body.move_out_date || dayjs(moveInDateStr).add(stayDays, 'day').format('YYYY-MM-DD');
      await tenant.update({ stay_type: 'daily', move_out_date: calcMoveOut }, { transaction: hostelTx });
    }

    const rentAmount = stayType === 'daily'
      ? Math.round(dailyRate * stayDays * 100) / 100
      : (Number(tenantData.monthly_rent) || 0);
    const depositAmount = Number(tenantData.deposit_amount) || 0;
    const billTotal = rentAmount + depositAmount;
    const paidTotal = payments.reduce((sum, p) => sum + p.amount, 0);

    if (paidTotal - billTotal > 0.009) {
      await t.rollback();
      if (ctx.isolated) await hostelTx.rollback();
      return error(res, 'Total paid amount cannot exceed rent + deposit', 400);
    }

    if (billTotal > 0) {
      const moveIn = dayjs(tenant.move_in_date || undefined);
      const today = dayjs().format('YYYY-MM-DD');
      const primary = [...payments].sort((a, b) => b.amount - a.amount)[0];
      const splitSummary = payments
        .map((p) => `${PAYMENT_METHOD_LABELS[p.method]} ₹${p.amount}${p.reference ? ` (Ref: ${p.reference})` : ''}`)
        .join(', ');

      const { splitRegistrationCash } = require('../services/registrationCash');
      const cashParts = splitRegistrationCash(payments, rentAmount, depositAmount);
      const rentParts = cashParts.filter((p) => p.category === 'rent');
      const depositParts = cashParts.filter((p) => p.category === 'deposit');
      const rentPaid = rentParts.reduce((s, p) => s + p.amount, 0);
      const depositPaid = depositParts.reduce((s, p) => s + p.amount, 0);

      const statusFor = (paid, total) => (paid <= 0 ? 'pending' : (paid + 0.009 >= total ? 'paid' : 'partial'));
      const baseInvoiceNo = generateInvoiceNumber();

      registrationPayment = await db.RentPayment.create({
        tenant_id: tenant.id,
        hostel_id,
        room_id,
        amount: rentAmount,
        deposit_amount: depositAmount,
        total_amount: billTotal,
        paid_amount: paidTotal,
        due_date: moveIn.format('YYYY-MM-DD'),
        paid_date: paidTotal > 0 ? today : null,
        payment_method: primary?.method || 'cash',
        payment_reference: payments.map((p) => p.reference).filter(Boolean).join(', ').slice(0, 255) || null,
        month_year: moveIn.format('YYYY-MM'),
        receipt_number: paidTotal > 0 ? `${baseInvoiceNo}-1` : generateReceiptNumber(),
        invoice_number: baseInvoiceNo,
        status: statusFor(paidTotal, billTotal),
        notes: payments.length > 1
          ? `Split payment: ${splitSummary}`
          : (splitSummary || null),
        collected_by: paidTotal > 0 ? req.user.id : null,
      }, { transaction: hostelTx });

      for (const part of cashParts) {
        await db.FinanceTransaction.create({
          hostel_id,
          type: 'income',
          category: part.category,
          amount: part.amount,
          reference_id: registrationPayment.id,
          reference_type: 'rent_payment',
          transaction_date: today,
          description: `Registration ${part.category} (${PAYMENT_METHOD_LABELS[part.method]}) - ${fullName}${part.reference ? ` - Ref ${part.reference}` : ''}`,
          created_by: req.user.id,
        }, { transaction: hostelTx });
      }
    }

    // Rent falls due every month on the joining date; the registration bill covers the first month.
    const joinDate = dayjs(tenant.move_in_date || undefined);
    await tenant.update({
      rent_due_day: joinDate.date(),
      next_rent_due_date: (registrationPayment ? nextCycleAfter(joinDate, joinDate.date()) : joinDate).format('YYYY-MM-DD'),
    }, { transaction: hostelTx });

    await t.commit();
    if (ctx.isolated && hostelTx) await hostelTx.commit();
    require('../services/occupancySnapshot').scheduleOccupancyRefresh(hostel_id);
    require('../services/vitaEyeOutbox').emitTenantEvent(hostel_id, tenant.id, 'tenant.created')
      .catch(() => {})
      .then(() => require('../services/gateSync').syncPerson(hostel_id, 'resident', tenant.id))
      .catch(() => {});

    const result = await db.Tenant.findByPk(tenant.id, {
      include: [
        { model: db.Room, as: 'room', required: false },
        { model: db.Bed, as: 'bed', required: false },
        { model: db.TenantDocument, as: 'documents', required: false },
      ],
    });
    const payload = result?.toJSON?.() || result;
    payload.user = {
      id: user.id,
      email: email || null,
      first_name: user.first_name,
      last_name: user.last_name,
      phone: user.phone,
      has_login: createLogin,
    };
    payload.hostel = { id: catalogHostel.id, name: catalogHostel.name, database_name: ctx.databaseName };
    payload.registration_payment = registrationPayment
      ? {
        ...registrationPayment.toJSON(),
        splits: payments,
        room: room ? { id: room.id, room_number: room.room_number, floor: room.floor } : null,
        bed_number: bed?.bed_number || null,
      }
      : null;
    return created(res, payload, ctx.isolated
      ? `Tenant created in branch database "${ctx.databaseName}"`
      : 'Tenant created successfully');
  } catch (err) {
    try { await t.rollback(); } catch { /* ignore */ }
    try { if (hostelTx) await hostelTx.rollback(); } catch { /* ignore */ }
    next(err);
  }
};

exports.update = async (req, res, next) => {
  const master = require('../models');
  const located = await locateTenantForRequest(req, req.params.id);
  if (!located) return error(res, 'Tenant not found', 404);
  const { ctx, tenant } = located;
  const db = ctx.models;
  const t = await master.sequelize.transaction();
  const hostelTx = ctx.isolated ? await ctx.sequelize.transaction() : t;
  const rollback = async () => {
    if (ctx.isolated) {
      try { await hostelTx.rollback(); } catch { /* ignore */ }
    }
    try { await t.rollback(); } catch { /* ignore */ }
  };
  try {
    const user = await master.User.findByPk(tenant.user_id, { transaction: t });
    if (!user) {
      await rollback();
      return error(res, 'Tenant not found', 404);
    }

    const body = req.body || {};
    const mobileError = validateMobileFields(body);
    if (mobileError) {
      await rollback();
      return error(res, mobileError, 400);
    }
    if (body.status && INACTIVE_STATUSES.includes(body.status) && !INACTIVE_STATUSES.includes(tenant.status)) {
      await rollback();
      return error(res, 'Use "Mark Inactive" from the tenant list so dues are verified and the bed is released', 400);
    }
    if (INACTIVE_STATUSES.includes(tenant.status)
      && (Number(body.bed_id) || (body.status && !INACTIVE_STATUSES.includes(body.status)))) {
      await rollback();
      return error(res, 'This tenant is in the archive. Use Rejoin to bring them back and give them a bed.', 400);
    }
    const fullName = cleanTenantName(String(body.full_name || '').trim() || tenant.full_name) || tenant.full_name;
    const names = splitFullName(fullName, body.first_name, body.last_name);
    const identities = parseMaybeJson(body.identities, []).filter((row) => String(row?.id_number || '').trim());
    const idError = normalizeAndValidateIdentities(identities);
    if (idError) {
      await rollback();
      return error(res, idError, 400);
    }

    const previousMobile = user.phone;
    await user.update({
      first_name: names.first_name,
      last_name: names.last_name,
      phone: body.phone !== undefined ? (String(body.phone).trim() || null) : user.phone,
      email: body.email || user.email,
    }, { transaction: t });

    const tenantData = pickTenantFields(body, { partial: true });
    if (fullName) tenantData.full_name = fullName;
    if (req.files?.photo?.[0]) {
      tenantData.photo = `/uploads/tenants/${req.files.photo[0].filename}`;
    }
    if (identities.some((row) => row.id_number)) syncIdNumberColumns(tenantData, identities);

    if (body.hostel_id) tenantData.hostel_id = Number(body.hostel_id);
    const nextBedId = body.bed_id !== undefined && body.bed_id !== '' ? Number(body.bed_id) : tenant.bed_id;
    if (body.bed_id !== undefined && !body.bed_id) tenantData.bed_id = null;
    if (nextBedId && Number(nextBedId) !== Number(tenant.bed_id)) {
      const bed = await db.Bed.findByPk(nextBedId, { transaction: hostelTx });
      const roomId = body.room_id ? Number(body.room_id) : null;
      if (!(await require('../helpers/hostelContext').bedInPg(ctx, bed, hostelTx)) || (roomId && bed.room_id !== roomId)) {
        await rollback();
        return error(res, 'Selected bed not found in this room', 404);
      }
      if (bed.status !== 'vacant') {
        await rollback();
        return error(res, `Bed ${bed.bed_number} is no longer available. Please pick another bed.`, 409);
      }
      if (tenant.bed_id) {
        await db.Bed.update({ status: 'vacant' }, { where: { id: tenant.bed_id }, transaction: hostelTx });
        const stillOccupied = await db.Bed.count({
          where: { room_id: tenant.room_id, status: 'occupied' },
          transaction: hostelTx,
        });
        if (!stillOccupied && tenant.room_id) {
          await db.Room.update({ status: 'vacant' }, { where: { id: tenant.room_id }, transaction: hostelTx });
        }
      }
      await db.BedAssignment.update({
        status: 'transferred',
        vacated_at: new Date(),
      }, {
        where: { tenant_id: tenant.id, status: 'active' },
        transaction: hostelTx,
      });
      await require('../services/occupancyService').releaseStaleAssignments(db, bed.id, hostelTx);
      await bed.update({ status: 'occupied' }, { transaction: hostelTx });
      await db.Room.update({ status: 'occupied' }, { where: { id: bed.room_id }, transaction: hostelTx });
      await db.BedAssignment.create({
        bed_id: bed.id,
        tenant_id: tenant.id,
        assigned_by: req.user.id,
        status: 'active',
      }, { transaction: hostelTx });
      tenantData.bed_id = bed.id;
      tenantData.room_id = bed.room_id;
    } else if (body.room_id !== undefined) {
      tenantData.room_id = body.room_id ? Number(body.room_id) : null;
    }
    if (body.rent_due_day !== undefined && body.rent_due_day !== '') {
      const day = Number(body.rent_due_day);
      if (!Number.isInteger(day) || day < 1 || day > 28) {
        await rollback();
        return error(res, 'Rent due day must be between 1 and 28', 422);
      }
      tenantData.rent_due_day = day;
    }
    if (body.status) tenantData.status = body.status;

    const previousRent = tenant.monthly_rent;
    await tenant.update(tenantData, { transaction: hostelTx });
    const { syncRentFromProfile, syncMessage } = require('../services/rentProfileSync');
    // Bed changes and move-out dates also use this endpoint; only a save that carries the rent syncs it.
    const rentUpdates = tenantData.monthly_rent === undefined ? [] : await syncRentFromProfile({
      db, tenant, previousRent, transaction: hostelTx,
    });

    if (identities.some((row) => row.id_number)) {
      await saveIdentityDocuments({
        tenantId: tenant.id,
        identities,
        files: req.files,
        userId: req.user.id,
        transaction: hostelTx,
        DocumentModel: db.TenantDocument,
      });
    }

    if (ctx.isolated) await hostelTx.commit();
    await t.commit();
    const fresh = await db.Tenant.findByPk(tenant.id, {
      include: [
        { model: db.Room, as: 'room', required: false },
        { model: db.Bed, as: 'bed', required: false },
      ],
    });
    const json = sanitizeTenantPayload(fresh || tenant);
    json.user = user;
    json.hostel = ctx.hostel
      ? { id: ctx.hostel.id, name: ctx.hostel.name, database_name: ctx.databaseName }
      : null;
    if (ctx.isolated) json.source = 'branch';
    require('../services/vitaEyeOutbox').emitTenantEvent(
      ctx.hostel?.id || tenant.hostel_id,
      tenant.id,
      'tenant.updated',
      { previousMobile },
    ).catch(() => {})
      .then(() => require('../services/gateSync').syncPerson(ctx.hostel?.id || tenant.hostel_id, 'resident', tenant.id))
      .catch(() => {});
    json.rent_updates = rentUpdates;
    return success(res, json, rentUpdates.length
      ? `Tenant updated. ${syncMessage(rentUpdates)}`
      : 'Tenant updated successfully');
  } catch (err) {
    await rollback();
    next(err);
  }
};

/**
 * DEC-04 — activate a pending online booking resident when they arrive / take keys.
 * Bed was already occupied on Confirm; this only flips tenant.status pending → active.
 */
exports.checkIn = async (req, res, next) => {
  try {
    const master = require('../models');
    const { getModelsForHostel, inPg } = require('../helpers/hostelContext');
    const hostelId = Number(req.body.hostel_id || req.body.hostelId || req.query.hostelId || req.query.hostel_id) || null;

    let tenant = null;
    let ctx = null;
    if (hostelId) {
      ctx = await getModelsForHostel(hostelId);
      tenant = await ctx.models.Tenant.findByPk(req.params.id);
      if (!inPg(ctx, tenant)) tenant = null;
    }
    if (!tenant) {
      tenant = await master.Tenant.findByPk(req.params.id);
      if (tenant) {
        ctx = await getModelsForHostel(tenant.hostel_id);
        if (ctx.isolated) {
          tenant = await ctx.models.Tenant.findByPk(req.params.id);
        }
      }
    }
    if (!tenant || !ctx?.hostel) return error(res, 'Tenant not found', 404);

    if (req.user.role === 'owner' && Number(ctx.hostel.owner_id) !== Number(req.user.id)) {
      return error(res, 'Forbidden', 403);
    }
    if (req.user.role === 'supervisor') {
      const { SupervisorHostel } = master;
      const assigned = await SupervisorHostel.findOne({
        where: { supervisor_id: req.user.id, hostel_id: ctx.hostel.id },
      });
      if (!assigned) return error(res, 'Forbidden', 403);
    }

    if (tenant.status === 'active') {
      return success(res, tenant, 'Already checked in');
    }
    if (tenant.status !== 'pending') {
      return error(res, 'Only pending residents can be checked in', 422);
    }
    if (!tenant.bed_id) {
      return error(res, 'This resident has no bed to check in to', 422);
    }

    const identities = parseMaybeJson(req.body.identities, []);
    const incoming = (req.body.id_type && req.body.id_number)
      ? [{ document_type: req.body.id_type, id_number: req.body.id_number }, ...identities]
      : identities;
    if (!incoming.length && !tenant.id_number) {
      return error(res, 'ID proof (id_type and id_number) is required for check-in', 422);
    }
    const idError = normalizeAndValidateIdentities(incoming);
    if (idError) return error(res, idError, 422);
    const idPatch = {};
    if (incoming.length) syncIdNumberColumns(idPatch, incoming);

    if (!incoming.length && !hasMoveInKyc(tenant)) {
      return error(res, 'Record this resident’s ID before move-in. The owner or supervisor takes KYC. Check-in stays blocked until an ID is on file.', 422);
    }

    await tenant.update({ ...idPatch, status: 'active' });
    require('../services/vitaEyeGate').syncResidentAfterEye(ctx.hostel.id, tenant.id).catch(() => {});
    await createAuditLog({
      userId: req.user.id,
      action: 'TENANT_CHECK_IN',
      entityType: 'tenant',
      entityId: tenant.id,
      oldValues: { status: 'pending' },
      newValues: { status: 'active', bed_id: tenant.bed_id },
      req,
    });
    return success(res, tenant, 'Resident checked in');
  } catch (err) {
    next(err);
  }
};

exports.moveOut = (req, res, next) => exports.deactivate(req, res, next);

exports.getDues = async (req, res, next) => {
  try {
    const src = { ...req.query, ...req.body };
    if (src.source === 'rds') {
      const { liveHostelsFor, tenantDues } = require('../services/liveScope');
      const scope = await liveHostelsFor(req);
      const dues = scope && await tenantDues(scope, src.hostelId || src.hostel_id, req.params.id);
      if (!dues) return error(res, 'Tenant not found', 404);
      return success(res, dues);
    }
    const located = await deskTenant(req);
    if (!located) return error(res, 'Tenant not found', 404);
    const db = located.ctx.models;
    const tenant = await db.Tenant.findByPk(located.tenant.id, {
      include: [
        { model: db.Room, as: 'room', attributes: ['id', 'room_number', 'floor'], required: false },
        { model: db.Bed, as: 'bed', attributes: ['id', 'bed_number'], required: false },
      ],
    });
    if (!tenant) return error(res, 'Tenant not found', 404);

    const dues = await getPendingDues(db, tenant.id);
    return success(res, {
      tenant_id: tenant.id,
      status: tenant.status,
      room: tenant.room,
      bed: tenant.bed,
      deposit_amount: Number(tenant.deposit_amount) || 0,
      deposit_held: stay.depositHeld(tenant, await stay.openInvoices(db, tenant.id)),
      move_in_date: tenant.move_in_date,
      uses_face_gate: await stay.usesFaceGate(tenant.hostel_id),
      pending_amount: dues.total,
      pending_items: dues.items,
    });
  } catch (err) {
    next(err);
  }
};

exports.deactivate = async (req, res, next) => {
  let t = null;
  try {
    const src = { ...req.query, ...req.body };
    if (src.source === 'rds') {
      const { liveHostelsFor, tenantDues } = require('../services/liveScope');
      const scope = await liveHostelsFor(req);
      const dues = scope && await tenantDues(scope, src.hostelId || src.hostel_id, req.params.id);
      if (!dues) return error(res, 'Tenant not found', 404);
      if (dues.pending_amount > 0) {
        return error(
          res,
          `Tenant has pending dues of ₹${dues.pending_amount}. Collect the pending amount before marking inactive.`,
          409,
          { pending_amount: dues.pending_amount, pending_items: dues.pending_items },
        );
      }
      return error(res, 'This stay is on the live database and cannot be removed from this desk.', 403);
    }
    const located = await deskTenant(req);
    if (!located) return error(res, 'Tenant not found', 404);
    const db = located.ctx.models;
    const body = req.body || {};
    t = await db.sequelize.transaction();
    const refuse = async (message, status, details) => {
      await t.rollback();
      t = null;
      return error(res, message, status, details);
    };

    const tenant = await db.Tenant.findByPk(located.tenant.id, { transaction: t, lock: t.LOCK.UPDATE });
    if (INACTIVE_STATUSES.includes(tenant.status)) return refuse('Tenant is already inactive', 400);

    const today = dayjs().format('YYYY-MM-DD');
    const moveOutDate = body.move_out_date ? stay.isoDate(body.move_out_date) : today;
    if (!moveOutDate) return refuse('Enter a valid move-out date', 422);
    if (moveOutDate > today) {
      return refuse('Vacate moves the tenant out today, so the date cannot be in the future. For a later date, add a Vacate Intimation.', 422);
    }
    if (tenant.move_in_date && tenant.move_in_date <= today && moveOutDate < tenant.move_in_date) {
      return refuse(`The move-out date cannot be before the joining date (${stay.showDate(tenant.move_in_date)})`, 422);
    }

    const dues = await getPendingDues(db, tenant.id, t);
    const open = await stay.openInvoices(db, tenant.id, t);
    const waiveDues = toBool(body.waive_dues) && dues.total > 0;
    if (dues.total > 0 && !waiveDues) {
      return refuse(
        `Tenant has pending dues of ₹${dues.total}. Collect the pending amount before marking inactive.`,
        409,
        { pending_amount: dues.total, pending_items: dues.items },
      );
    }
    const waiveNote = String(body.waive_note || '').trim().slice(0, 300);
    if (waiveDues && body.waive_reason === 'others' && !waiveNote) {
      return refuse('Please enter a reason for waiving pending dues', 400);
    }
    const waiveReason = waiveDues ? (waiveNote || stay.WAIVE_REASONS[body.waive_reason] || 'No reason given') : null;

    const returned = toBool(body.deposit_returned) ? Math.round((Number(body.deposit_returned_amount) || 0) * 100) / 100 : 0;
    const held = stay.depositHeld(tenant, open);
    if (toBool(body.deposit_returned) && !(returned > 0)) return refuse('Enter the deposit amount returned', 422);
    if (returned > held) return refuse(`Only ₹${held} of deposit is held, so ₹${returned} cannot be returned`, 422);

    const place = await stay.placeOf(db, tenant, t);
    const before = { status: tenant.status, move_in_date: tenant.move_in_date, bed_id: tenant.bed_id, room_id: tenant.room_id };
    const waived = waiveDues ? await stay.waiveInvoices(open, { reason: waiveReason, transaction: t }) : 0;
    const bed = await stay.endStay(db, tenant, {
      moveOutDate, patch: returned > 0 ? stay.refundPatch(tenant, returned) : {}, transaction: t,
    });

    if (returned > 0) {
      const name = tenant.full_name || `Tenant #${tenant.id}`;
      await db.FinanceTransaction.create({
        hostel_id: tenant.hostel_id,
        type: 'expense',
        category: 'deposit_refund',
        amount: returned,
        reference_id: tenant.id,
        reference_type: 'tenant',
        transaction_date: moveOutDate,
        description: `Security deposit returned - ${name}`,
        created_by: req.user?.id || null,
      }, { transaction: t });
    }

    await t.commit();
    t = null;

    await stay.closeAccess(db, tenant, 'inactive');
    await createAuditLog({
      userId: req.user.id,
      action: 'TENANT_VACATE',
      entityType: 'tenant',
      entityId: tenant.id,
      oldValues: before,
      newValues: {
        hostel_id: tenant.hostel_id, status: tenant.status, date: moveOutDate, place, waived, waive_reason: waiveReason, deposit_returned: returned,
      },
      req,
    });

    const vacatedBed = bed ? { id: bed.id, bed_number: bed.bed_number } : null;
    return success(res, { id: tenant.id, status: tenant.status, vacated_bed: vacatedBed, waived }, [
      vacatedBed ? `Tenant marked inactive and bed ${vacatedBed.bed_number} is now available` : 'Tenant marked inactive',
      waived > 0 ? `₹${waived} waived` : '',
    ].filter(Boolean).join('. '));
  } catch (err) {
    if (t) {
      try { await t.rollback(); } catch { /* ignore */ }
    }
    next(err);
  }
};

exports.getRejoinOptions = async (req, res, next) => {
  try {
    const located = await deskTenant(req);
    if (!located) return error(res, 'Tenant not found', 404);
    const { tenant, ctx: { models: db } } = located;
    if (!INACTIVE_STATUSES.includes(tenant.status)) return error(res, 'This tenant is not in the archive', 400);
    const beds = await stay.bedChoices(db, tenant);
    return success(res, {
      vacant_beds: beds.vacant,
      last_bed_id: beds.last_bed_id,
      move_out_date: tenant.move_out_date,
      monthly_rent: Number(tenant.monthly_rent) || 0,
      billed_until: await stay.billedUntil(db, tenant),
      deposit_held: stay.depositHeld(tenant, await stay.openInvoices(db, tenant.id)),
      uses_face_gate: await stay.usesFaceGate(tenant.hostel_id),
    });
  } catch (err) {
    next(err);
  }
};

exports.rejoin = async (req, res, next) => {
  let t = null;
  try {
    const located = await deskTenant(req);
    if (!located) return error(res, 'Tenant not found', 404);
    const { ctx } = located;
    const db = ctx.models;
    const body = req.body || {};
    const today = dayjs().format('YYYY-MM-DD');
    const asked = body.rejoin_date || body.move_in_date;
    const date = asked ? stay.isoDate(asked) : today;
    if (!date) return error(res, 'Enter a valid rejoin date', 422);
    if (date > today) return error(res, 'The rejoin date cannot be in the future', 422);

    const beds = await stay.bedChoices(db, located.tenant);
    const bedId = Number(body.bed_id) || beds.last_bed_id;

    t = await db.sequelize.transaction();
    const refuse = async (message, status, details) => {
      await t.rollback();
      t = null;
      return error(res, message, status, details);
    };
    const tenant = await db.Tenant.findByPk(located.tenant.id, { transaction: t, lock: t.LOCK.UPDATE });
    if (tenant.status === 'active') return refuse('Tenant is already active', 400);
    if (!INACTIVE_STATUSES.includes(tenant.status)) return refuse('This tenant is waiting to check in. Use Check in.', 400);
    if (tenant.move_out_date && tenant.move_out_date <= today && date < tenant.move_out_date) {
      return refuse(`The rejoin date cannot be before they left (${stay.showDate(tenant.move_out_date)})`, 422);
    }
    if (!bedId) return refuse('The previous bed is not free. Choose another bed.', 409, { needs_bed: true });
    if (!beds.vacant.some((bed) => Number(bed.id) === bedId)) {
      return refuse('That bed is not free. Choose another bed.', 409, { needs_bed: true });
    }

    const before = {
      status: tenant.status, move_in_date: tenant.move_in_date, move_out_date: tenant.move_out_date, next_rent_due_date: tenant.next_rent_due_date,
    };
    const { continues } = await stay.restartStay(ctx, tenant, { bedId, date, userId: req.user.id, transaction: t });
    const place = await stay.placeOf(db, tenant, t);
    await t.commit();
    t = null;

    if (tenant.user_id) {
      await User.update(
        { is_active: true, role: 'tenant' },
        { where: { id: tenant.user_id, role: { [Op.in]: ['tenant', 'seeker'] } } },
      );
    }
    await createAuditLog({
      userId: req.user.id,
      action: 'TENANT_REJOIN',
      entityType: 'tenant',
      entityId: tenant.id,
      oldValues: before,
      newValues: { hostel_id: tenant.hostel_id, status: 'active', date, place, bed_id: bedId },
      req,
    });
    // The hourly rent job would raise it anyway; doing it now lets the desk collect straight away.
    await stay.raiseRent(db, tenant.id).catch(() => {});
    await tenant.reload();
    require('../services/vitaEyeGate').syncResidentAfterEye(tenant.hostel_id, tenant.id).catch(() => {});

    const faceNeeded = await stay.usesFaceGate(tenant.hostel_id);
    return success(res, {
      id: tenant.id,
      status: tenant.status,
      bed_id: bedId,
      move_in_date: tenant.move_in_date,
      next_rent_due_date: tenant.next_rent_due_date,
      face_needed: faceNeeded,
    }, [
      `Tenant rejoined in ${place}`,
      continues ? `Rent continues, next due ${stay.showDate(tenant.next_rent_due_date)}` : `Rent starts from ${stay.showDate(date)}`,
      faceNeeded ? 'Register their face again for the gate' : '',
    ].filter(Boolean).join('. '));
  } catch (err) {
    if (t) {
      try { await t.rollback(); } catch { /* ignore */ }
    }
    next(err);
  }
};

exports.remove = async (req, res, next) => {
  try {
    const located = await deskTenant(req);
    if (!located) return error(res, 'Tenant not found', 404);
    const { tenant, ctx: { models: db } } = located;
    if (!INACTIVE_STATUSES.includes(tenant.status)) {
      return error(res, 'Vacate the tenant before deleting from archive', 400);
    }
    await db.sequelize.transaction(async (transaction) => {
      await stay.waiveInvoices(await stay.openInvoices(db, tenant.id, transaction), {
        reason: 'Tenant deleted from archive', transaction,
      });
      // Older edits could leave a bed on an archived tenant.
      if (tenant.bed_id) {
        await stay.endStay(db, tenant, { moveOutDate: tenant.move_out_date || dayjs().format('YYYY-MM-DD'), transaction });
      }
      await tenant.destroy({ transaction });
    });
    await createAuditLog({
      userId: req.user.id,
      action: 'TENANT_ARCHIVE_DELETE',
      entityType: 'tenant',
      entityId: tenant.id,
      oldValues: { full_name: tenant.full_name, move_out_date: tenant.move_out_date },
      newValues: { hostel_id: tenant.hostel_id },
      req,
    });
    return success(res, { id: req.params.id }, 'Archived tenant deleted');
  } catch (err) {
    next(err);
  }
};

exports.extendStay = async (req, res, next) => {
  let t = null;
  try {
    const located = await deskTenant(req);
    if (!located) return error(res, 'Tenant not found', 404);
    const { tenant, ctx: { models: db } } = located;
    if (tenant.status !== 'active') return error(res, 'Only active tenants can extend stay', 400);

    const baseDate = tenant.move_out_date ? dayjs(tenant.move_out_date) : dayjs();
    const extraDays = parseInt(req.body?.extra_days, 10) || 0;
    const newMoveOut = req.body?.new_move_out_date
      ? dayjs(req.body.new_move_out_date).format('YYYY-MM-DD')
      : (extraDays > 0 ? baseDate.add(extraDays, 'day').format('YYYY-MM-DD') : null);

    if (!newMoveOut || !dayjs(newMoveOut).isValid()) {
      return error(res, 'Provide extra_days or a valid new_move_out_date', 400);
    }

    const daysAdded = Math.max(0, dayjs(newMoveOut).startOf('day').diff(baseDate.startOf('day'), 'day'));
    const dailyRate = Math.max(0, Number(req.body?.daily_rate) || 0);
    const extraCharge = Math.round(daysAdded * dailyRate * 100) / 100;

    t = await db.sequelize.transaction();
    await tenant.update({ move_out_date: newMoveOut }, { transaction: t });

    if (extraCharge > 0 && db.RentPayment) {
      await db.RentPayment.create({
        tenant_id: tenant.id,
        hostel_id: tenant.hostel_id,
        room_id: tenant.room_id,
        amount: extraCharge,
        deposit_amount: 0,
        total_amount: extraCharge,
        paid_amount: 0,
        due_date: newMoveOut,
        month_year: dayjs(newMoveOut).format('YYYY-MM'),
        invoice_number: generateInvoiceNumber(),
        receipt_number: generateReceiptNumber(),
        status: 'pending',
        notes: require('../services/rentCollect').extraChargeNote(`Stay extended by ${daysAdded} day(s) @ ₹${dailyRate}/day`),
      }, { transaction: t });
    }

    await t.commit();
    t = null;
    return success(res, { id: tenant.id, move_out_date: newMoveOut, extra_charge: extraCharge }, `Stay extended to ${newMoveOut}`);
  } catch (err) {
    if (t) {
      try { await t.rollback(); } catch { /* ignore */ }
    }
    next(err);
  }
};

/** Face enrollment for one resident, by the mobile on their record. The link code is shown to the owner only, the same as for staff. */
exports.faceEnrollment = async (req, res, next) => {
  try {
    const located = await deskTenant(req);
    const hostel = located && await require('../models').Hostel.findByPk(located.ctx.hostel?.id || located.tenant.hostel_id);
    if (!hostel) return error(res, 'Tenant not found', 404);
    const showCode = ['owner', 'super_admin'].includes(req.user.role);
    const { tenantEnrollmentInfo } = require('../services/eyeEnrollLink');
    return success(res, await tenantEnrollmentInfo(hostel, located.ctx, located.tenant, { showCode }));
  } catch (err) {
    return next(err);
  }
};

exports.getAccessLog = async (req, res, next) => {
  try {
    const located = await deskTenant(req);
    if (!located) return error(res, 'Tenant not found', 404);
    const { tenant, ctx: { models: db } } = located;
    const { Hostel, GateDevice, GatePass, GateScan } = require('../models');
    const { opsFor, standingFor, standingForPass, canExtend, hasActiveExemption } = require('../services/gateSync');
    const { groupScansByDay } = require('../services/gateDays');
    const hostel = await Hostel.findByPk(tenant.hostel_id);
    const ops = hostel ? await opsFor(hostel) : db;
    const devices = await GateDevice.findAll({
      where: { hostel_id: tenant.hostel_id },
      order: [['name', 'ASC']],
    });
    // Resident ids repeat across branch databases, so the PG must be part of the lookup.
    const pass = await GatePass.findOne({
      where: { hostel_id: tenant.hostel_id, person_type: 'resident', person_id: tenant.id },
      order: [['id', 'DESC']],
    });
    const decision = pass
      ? await standingForPass(ops, tenant.hostel_id, pass)
      : await standingFor(ops, tenant.hostel_id, 'resident', tenant.id);
    const vitaEye = await require('../services/vitaEyeGate').enrollmentStatusOf(tenant.hostel_id, tenant.id);
    const scans = await GateScan.findAll({
      where: { hostel_id: tenant.hostel_id, person_type: 'resident', person_id: tenant.id },
      include: [{ model: GateDevice, as: 'device', attributes: ['name', 'serial'] }],
      order: [['scanned_at', 'DESC']],
      limit: 2000,
    });
    const grouped = groupScansByDay(scans.map((row) => row.toJSON()));
    return success(res, {
      devices,
      pass,
      standing: decision.standing,
      access: decision.access,
      reason: decision.reason,
      can_extend: canExtend(pass, req.user.role),
      extension_active: hasActiveExemption(pass),
      vita_eye: vitaEye,
      ...grouped,
    });
  } catch (err) {
    return next(err);
  }
};
