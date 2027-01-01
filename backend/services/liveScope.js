/**
 * Normal desk reads AWS RDS. Demo rows stay on /demo (X-Vita-Demo: 1).
 * Branch tables live in vitastay_* databases on that same server.
 */
const { QueryTypes } = require('sequelize');
const logger = require('../config/logger');
const { connectRds } = require('./rdsConnection');
const { isDemoListing } = require('./demoCatalog');
const { mapLimit } = require('../utils/mapLimit');

const SAFE_DB = /^[A-Za-z0-9_]+$/;

const isDemoRequest = (req) => req.get('x-vita-demo') === '1';

const pageOf = (rows, query, { all = false } = {}) => {
  if (all) return { page: 1, limit: rows.length, total: rows.length, rows };
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(1000, Math.max(1, parseInt(query.limit, 10) || 10));
  const offset = (page - 1) * limit;
  return { page, limit, total: rows.length, rows: rows.slice(offset, offset + limit) };
};

const liveHostelsFor = async (req) => {
  if (!req?.user || isDemoRequest(req)) return null;
  // A PG registered on this desk is edited here. The read-only live copy is only for accounts with no local PG.
  const localIds = await require('../helpers/hostelAccess').hostelIdsFor(req);
  if (Array.isArray(localIds) && localIds.length) return null;
  const remote = await connectRds();
  if (!remote) return null;

  const [user] = await remote.sequelize.query(
    'SELECT id, role, email FROM users WHERE LOWER(email) = LOWER(:email) AND deleted_at IS NULL LIMIT 1',
    { replacements: { email: req.user.email }, type: QueryTypes.SELECT },
  );
  if (!user) return null;

  let hostels = await remote.Hostel.findAll({
    attributes: remote.hostelColumns,
    order: [['name', 'ASC']],
  });
  hostels = hostels.filter((hostel) => !isDemoListing(hostel.code, hostel.name));

  if (req.user.role === 'owner') {
    hostels = hostels.filter((hostel) => Number(hostel.owner_id) === Number(user.id));
  } else if (req.user.role === 'supervisor') {
    const links = await remote.sequelize.query(
      'SELECT hostel_id FROM supervisor_hostels WHERE supervisor_id = :id',
      { replacements: { id: user.id }, type: QueryTypes.SELECT },
    );
    const ids = new Set(links.map((row) => Number(row.hostel_id)));
    hostels = hostels.filter((hostel) => ids.has(Number(hostel.id)));
  } else if (req.user.role !== 'super_admin') {
    return null;
  }

  return { remote, user, hostels };
};

const selectedHostels = (scope, hostelId) => {
  if (!hostelId) return scope.hostels;
  const id = String(hostelId).replace(/^rds-/, '');
  return scope.hostels.filter((hostel) => String(hostel.id) === id);
};

const queryBranches = async (scope, hostels, sqlFor) => {
  const perPg = await mapLimit(hostels, async (hostel) => {
    const db = String(hostel.database_name || '');
    if (!SAFE_DB.test(db)) return [];
    try {
      const rows = await scope.remote.sequelize.query(sqlFor(db), { type: QueryTypes.SELECT });
      return rows.map((row) => ({ hostel, row }));
    } catch (err) {
      logger.warn(`RDS ${db} read skipped: ${err.message}`);
      return [];
    }
  });
  return perPg.flat();
};

const hostelCard = (hostel) => ({
  id: hostel.id,
  name: hostel.name,
  code: hostel.code || null,
  city: hostel.city,
  area: hostel.area || null,
  address: hostel.address || null,
  status: hostel.status,
  capacity: hostel.capacity == null ? 0 : Number(hostel.capacity),
  database_name: hostel.database_name || null,
  plan: hostel.plan || 'regular',
  plan_status: hostel.plan_status || 'comp',
  plan_expires_at: hostel.plan_expires_at || null,
  owner_id: hostel.owner_id,
  source: 'rds',
  read_only: true,
});

const phoneOrNull = (value) => {
  const compact = String(value || '').replace(/[\s-]/g, '');
  return /^\+?\d{10,13}$/.test(compact) ? String(value).trim() : null;
};

const attachPhones = async (scope, rows) => {
  const ids = [...new Set(rows.map((row) => Number(row.user_id)).filter((id) => id > 0))];
  if (!ids.length) return;
  const people = await scope.remote.sequelize.query(
    'SELECT id, phone, first_name, last_name FROM users WHERE id IN (:ids)',
    { replacements: { ids }, type: QueryTypes.SELECT },
  ).catch(() => []);
  const byId = new Map(people.map((person) => [Number(person.id), person]));
  rows.forEach((row) => {
    const person = byId.get(Number(row.user_id));
    if (!person) return;
    row.user = {
      id: person.id,
      phone: phoneOrNull(person.phone),
      first_name: person.first_name || null,
      last_name: person.last_name || null,
    };
  });
};

const tenantDues = async (scope, hostelId, tenantId) => {
  const id = String(hostelId || '').replace(/^rds-/, '');
  const hostel = scope.hostels.find((item) => String(item.id) === id);
  const db = String(hostel?.database_name || '');
  const tenantKey = Number(tenantId);
  if (!hostel || !SAFE_DB.test(db) || !tenantKey) return null;

  const [tenant] = await scope.remote.sequelize.query(
    `SELECT id, full_name, status, deposit_amount, room_id, bed_id
     FROM \`${db}\`.tenants WHERE id = :tenantKey AND deleted_at IS NULL LIMIT 1`,
    { replacements: { tenantKey }, type: QueryTypes.SELECT },
  );
  if (!tenant) return null;

  const payments = await scope.remote.sequelize.query(
    `SELECT id, invoice_number, month_year, due_date, status, total_amount, paid_amount, notes
     FROM \`${db}\`.rent_payments
     WHERE tenant_id = :tenantKey AND deleted_at IS NULL
       AND status IN ('pending', 'partial', 'overdue')`,
    { replacements: { tenantKey }, type: QueryTypes.SELECT },
  );
  const items = payments.map((payment) => {
    const total = Number(payment.total_amount) || 0;
    const paid = Number(payment.paid_amount) || 0;
    return {
      id: payment.id,
      invoice_number: payment.invoice_number,
      month_year: payment.month_year,
      notes: payment.notes,
      due_date: payment.due_date,
      status: payment.status,
      total_amount: total,
      paid_amount: paid,
      balance: Math.max(0, Math.round((total - paid) * 100) / 100),
    };
  }).filter((item) => item.balance > 0);

  const [room] = tenant.room_id
    ? await scope.remote.sequelize.query(
      `SELECT id, room_number, floor FROM \`${db}\`.rooms WHERE id = :roomId LIMIT 1`,
      { replacements: { roomId: tenant.room_id }, type: QueryTypes.SELECT },
    )
    : [];
  const [bed] = tenant.bed_id
    ? await scope.remote.sequelize.query(
      `SELECT id, bed_number FROM \`${db}\`.beds WHERE id = :bedId LIMIT 1`,
      { replacements: { bedId: tenant.bed_id }, type: QueryTypes.SELECT },
    )
    : [];

  return {
    tenant_id: tenant.id,
    status: tenant.status,
    room: room || null,
    bed: bed || null,
    deposit_amount: Number(tenant.deposit_amount) || 0,
    pending_amount: items.reduce((sum, item) => sum + item.balance, 0),
    pending_items: items,
  };
};

const hostelDb = (scope, hostelId) => {
  const id = String(hostelId || '').replace(/^rds-/, '');
  const hostel = scope.hostels.find((item) => String(item.id) === id);
  const db = String(hostel?.database_name || '');
  if (!hostel || !SAFE_DB.test(db)) return null;
  return { hostel, db };
};

const tenantRecord = async (scope, hostelId, tenantId) => {
  const located = hostelDb(scope, hostelId);
  const tenantKey = Number(tenantId);
  if (!located || !tenantKey) return null;
  const [tenant] = await scope.remote.sequelize.query(
    `SELECT * FROM \`${located.db}\`.tenants WHERE id = :tenantKey AND deleted_at IS NULL LIMIT 1`,
    { replacements: { tenantKey }, type: QueryTypes.SELECT },
  );
  if (!tenant) return null;
  const [room] = tenant.room_id
    ? await scope.remote.sequelize.query(
      `SELECT id, room_number, floor, rent, is_ac FROM \`${located.db}\`.rooms WHERE id = :roomId LIMIT 1`,
      { replacements: { roomId: tenant.room_id }, type: QueryTypes.SELECT },
    )
    : [];
  const [bed] = tenant.bed_id
    ? await scope.remote.sequelize.query(
      `SELECT id, bed_number FROM \`${located.db}\`.beds WHERE id = :bedId LIMIT 1`,
      { replacements: { bedId: tenant.bed_id }, type: QueryTypes.SELECT },
    )
    : [];
  const [person] = tenant.user_id
    ? await scope.remote.sequelize.query(
      'SELECT id, phone, first_name, last_name, email FROM users WHERE id = :userId LIMIT 1',
      { replacements: { userId: tenant.user_id }, type: QueryTypes.SELECT },
    ).catch(() => [])
    : [];
  return {
    ...tenant,
    hostel_id: located.hostel.id,
    hostel: { id: located.hostel.id, name: located.hostel.name, database_name: located.hostel.database_name },
    room: room || null,
    bed: bed || null,
    user: person ? {
      id: person.id,
      phone: phoneOrNull(person.phone),
      first_name: person.first_name || null,
      last_name: person.last_name || null,
      email: person.email || null,
    } : null,
    source: 'rds',
    read_only: true,
  };
};

const tenantPayments = async (scope, hostelId, tenantId) => {
  const located = hostelDb(scope, hostelId);
  const tenantKey = Number(tenantId);
  if (!located || !tenantKey) return null;
  const payments = await scope.remote.sequelize.query(
    `SELECT id, invoice_number, month_year, due_date, paid_date, status, amount, total_amount, paid_amount, room_id
     FROM \`${located.db}\`.rent_payments
     WHERE tenant_id = :tenantKey AND deleted_at IS NULL
     ORDER BY due_date DESC, id DESC`,
    { replacements: { tenantKey }, type: QueryTypes.SELECT },
  );
  const summary = { billed: 0, paid: 0, outstanding: 0, deposit: 0 };
  const rows = payments.map((payment) => {
    const total = Number(payment.total_amount) || 0;
    const paid = Number(payment.paid_amount) || 0;
    if (payment.status !== 'cancelled') {
      summary.billed += total;
      summary.paid += paid;
      summary.outstanding += Math.max(0, total - paid);
    }
    return {
      ...payment,
      total_amount: total,
      paid_amount: paid,
      transactions: [],
    };
  });
  return {
    hostel: { id: located.hostel.id, name: located.hostel.name },
    summary,
    payments: rows,
  };
};

const listTenants = async (scope, query) => {
  const hostels = selectedHostels(scope, query.hostelId);
  const pairs = await queryBranches(
    scope,
    hostels,
    (db) => `SELECT t.id, t.full_name, t.status, t.move_in_date, t.move_out_date, t.user_id, t.photo,
      t.monthly_rent, t.room_id, t.bed_id, t.next_rent_due_date, t.bio_id,
      r.room_number, r.floor, r.is_ac, b.bed_number
      FROM \`${db}\`.tenants t
      LEFT JOIN \`${db}\`.rooms r ON r.id = t.room_id
      LEFT JOIN \`${db}\`.beds b ON b.id = t.bed_id
      WHERE t.deleted_at IS NULL`,
  );
  let rows = pairs.map(({ hostel, row }) => ({
    id: row.id,
    full_name: row.full_name,
    display_name: require('../utils/tenantDisplayName').displayTenantName(row.full_name, row.room_number),
    status: row.status,
    move_in_date: row.move_in_date,
    move_out_date: row.move_out_date,
    user_id: row.user_id,
    photo: row.photo,
    monthly_rent: row.monthly_rent,
    next_rent_due_date: row.next_rent_due_date,
    bio_id: row.bio_id,
    hostel_id: hostel.id,
    room_id: row.room_id,
    bed_id: row.bed_id,
    room: row.room_number ? { id: row.room_id, room_number: row.room_number, floor: row.floor, is_ac: Boolean(row.is_ac) } : null,
    bed: row.bed_number ? { id: row.bed_id, bed_number: row.bed_number } : null,
    hostel: { id: hostel.id, name: hostel.name, database_name: hostel.database_name },
    gate_access: 'not_created',
    move_in_kyc: false,
    source: 'rds',
    read_only: true,
  }));
  await attachPhones(scope, rows);
  const passesByHostel = new Map();
  await mapLimit(hostels, async (hostel) => {
    const db = String(hostel.database_name || '');
    if (!SAFE_DB.test(db)) return;
    const passes = await scope.remote.sequelize.query(
      `SELECT p.person_id, p.pin, p.access, p.sync_state
       FROM \`${db}\`.gate_passes p
       JOIN \`${db}\`.gate_devices d ON d.id = p.device_id
       WHERE p.person_type = 'resident' AND d.serial = 'QJT3244100595'`,
      { type: QueryTypes.SELECT },
    ).catch(() => []);
    const byPerson = new Map();
    passes.forEach((pass) => byPerson.set(Number(pass.person_id), pass));
    passesByHostel.set(hostel.id, byPerson);
  });
  rows.forEach((row) => {
    const pass = passesByHostel.get(row.hostel_id)?.get(Number(row.id));
    const confirmed = pass?.sync_state === 'acked';
    const pinMatches = confirmed && row.bio_id != null && pass?.pin != null && String(pass.pin) === String(row.bio_id);
    row.reader_face = pinMatches;
    if (confirmed && pass?.access === 'open') row.gate_access = 'active';
    else if (pass?.access === 'hold') row.gate_access = 'restricted';
    else if (pass) row.gate_access = 'restricted';
  });

  const search = String(query.search || '').trim().toLowerCase();
  if (search) {
    rows = rows.filter((row) => `${row.display_name || ''} ${row.full_name} ${row.room?.room_number || ''} ${row.user?.phone || ''} ${row.user?.first_name || ''} ${row.user?.last_name || ''}`.toLowerCase().includes(search));
  }
  if (query.status) {
    const allowed = String(query.status).split(',').map((part) => part.trim());
    rows = rows.filter((row) => allowed.includes(row.status));
  }
  if (query.roomId) rows = rows.filter((row) => String(row.room_id) === String(query.roomId));
  if (query.floor !== undefined && query.floor !== '') {
    rows = rows.filter((row) => Number(row.room?.floor) === Number(query.floor));
  }
  if (query.ac === 'ac') rows = rows.filter((row) => row.room?.is_ac);
  if (query.ac === 'non_ac') rows = rows.filter((row) => row.room && !row.room.is_ac);
  if (query.payment === 'due' || query.payment === 'clear') {
    const owingByHostel = new Map();
    await mapLimit(hostels, async (hostel) => {
      const db = String(hostel.database_name || '');
      if (!SAFE_DB.test(db)) return;
      const openRows = await scope.remote.sequelize.query(
        `SELECT DISTINCT tenant_id
         FROM \`${db}\`.rent_payments
         WHERE status IN ('pending', 'partial', 'overdue')
           AND (COALESCE(total_amount, 0) - COALESCE(paid_amount, 0)) > 0.009`,
        { type: QueryTypes.SELECT },
      ).catch(() => []);
      owingByHostel.set(hostel.id, new Set(openRows.map((r) => Number(r.tenant_id))));
    });
    if (query.payment === 'due') {
      rows = rows.filter((row) => owingByHostel.get(row.hostel_id)?.has(Number(row.id)));
    } else {
      rows = rows.filter((row) => !owingByHostel.get(row.hostel_id)?.has(Number(row.id)));
    }
  }
  const access = String(query.access || '').trim().toLowerCase();
  if (access === 'active') rows = rows.filter((row) => row.gate_access === 'active');
  else if (access === 'restricted' || access === 'hold') rows = rows.filter((row) => row.gate_access === 'restricted');
  else if (access === 'not_created') rows = rows.filter((row) => row.gate_access === 'not_created');
  else if (access === 'faces') rows = rows.filter((row) => row.reader_face === true);
  if (!query.sortBy) {
    const { compareRoomNumbers } = require('./roomSort');
    rows.sort((a, b) => {
      const roomCmp = compareRoomNumbers(a.room?.room_number, b.room?.room_number);
      if (roomCmp) return roomCmp;
      return compareRoomNumbers(a.bed?.bed_number, b.bed?.bed_number);
    });
  }
  return pageOf(rows, query);
};

const listRooms = async (scope, query) => {
  const hostels = selectedHostels(scope, query.hostelId);
  const roomPairs = await queryBranches(
    scope,
    hostels,
    (db) => `SELECT id, room_number, floor, rent, status, room_type, is_ac, hostel_id
      FROM \`${db}\`.rooms WHERE deleted_at IS NULL`,
  );
  const bedPairs = await queryBranches(
    scope,
    hostels,
    (db) => `SELECT id, room_id, bed_number, status FROM \`${db}\`.beds WHERE deleted_at IS NULL`,
  );
  const bedsByRoom = new Map();
  bedPairs.forEach(({ hostel, row }) => {
    const key = `${hostel.id}:${Number(row.room_id)}`;
    if (!bedsByRoom.has(key)) bedsByRoom.set(key, []);
    bedsByRoom.get(key).push(row);
  });
  let rows = roomPairs.map(({ hostel, row }) => ({
    id: row.id,
    room_number: row.room_number,
    floor: row.floor,
    is_ac: Boolean(row.is_ac),
    rent: row.rent,
    status: row.status,
    room_type: row.room_type,
    hostel_id: hostel.id,
    hostel: { id: hostel.id, name: hostel.name, database_name: hostel.database_name },
    beds: (bedsByRoom.get(`${hostel.id}:${Number(row.id)}`) || [])
      .map((bed) => ({ id: bed.id, bed_number: bed.bed_number, status: bed.status, room_id: bed.room_id })),
    source: 'rds',
    read_only: true,
  }));
  const allRows = rows;
  if (query.floor !== undefined && query.floor !== '') {
    rows = rows.filter((row) => Number(row.floor) === Number(query.floor));
  }
  if (query.ac === 'ac') rows = rows.filter((row) => row.is_ac);
  if (query.ac === 'non_ac') rows = rows.filter((row) => !row.is_ac);
  const search = String(query.search || '').trim().toLowerCase();
  if (search) rows = rows.filter((row) => String(row.room_number || '').toLowerCase().includes(search));
  const { compareRoomNumbers } = require('./roomSort');
  rows.sort((a, b) => compareRoomNumbers(a.room_number, b.room_number));
  const page = pageOf(rows, query);
  const beds = allRows.flatMap((room) => room.beds || []);
  const stayingRows = await queryBranches(
    scope,
    hostels,
    (db) => `SELECT SUM(status = 'active') AS staying FROM \`${db}\`.tenants WHERE deleted_at IS NULL`,
  );
  const staying = stayingRows.reduce((sum, { row }) => sum + (Number(row.staying) || 0), 0);
  page.occupancy = {
    rooms: allRows.length,
    beds: beds.length,
    occupied: beds.filter((bed) => bed.status === 'occupied' || bed.status === 'reserved').length,
    vacant: beds.filter((bed) => bed.status !== 'occupied' && bed.status !== 'reserved').length,
    staying,
  };
  return page;
};

const listRent = async (scope, query, options = {}) => {
  const hostels = selectedHostels(scope, query.hostelId);
  const pairs = await queryBranches(
    scope,
    hostels,
    (db) => `SELECT p.id, p.tenant_id, p.room_id, p.amount, p.total_amount, p.paid_amount, p.status,
      p.due_date, p.paid_date, p.month_year, p.invoice_number, p.receipt_number, p.notes,
      t.full_name, t.status AS tenant_status, r.room_number
      FROM \`${db}\`.rent_payments p
      LEFT JOIN \`${db}\`.tenants t ON t.id = p.tenant_id
      LEFT JOIN \`${db}\`.rooms r ON r.id = p.room_id
      WHERE p.deleted_at IS NULL`,
  );
  let rows = pairs.map(({ hostel, row }) => ({
    ...row,
    hostel_id: hostel.id,
    hostel: { id: hostel.id, name: hostel.name },
    tenant: { id: row.tenant_id, full_name: row.full_name, status: row.tenant_status, user: { first_name: row.full_name || '', last_name: '', phone: null } },
    room: row.room_number ? { id: row.room_id, room_number: row.room_number } : null,
    source: 'rds',
    read_only: true,
  }));
  if (query.status === 'unpaid') {
    rows = rows.filter((row) => ['pending', 'partial', 'overdue'].includes(row.status));
  } else if (query.status && String(query.status).includes(',')) {
    const allowed = String(query.status).split(',').map((part) => part.trim());
    rows = rows.filter((row) => allowed.includes(row.status));
  } else if (query.status) rows = rows.filter((row) => row.status === query.status);
  if (query.tenantId) rows = rows.filter((row) => String(row.tenant_id) === String(query.tenantId));
  if (query.monthYear) rows = rows.filter((row) => row.month_year === query.monthYear);
  const search = String(query.search || '').trim().toLowerCase();
  if (search) {
    rows = rows.filter((row) => `${row.full_name} ${row.invoice_number} ${row.month_year} ${row.room_number}`.toLowerCase().includes(search));
  }
  return pageOf(rows, query, options);
};

const listPlain = async (scope, query, table, searchFields) => {
  if (!SAFE_DB.test(table)) return pageOf([], query);
  const hostels = selectedHostels(scope, query.hostelId);
  const pairs = await queryBranches(
    scope,
    hostels,
    (db) => `SELECT * FROM \`${db}\`.\`${table}\` WHERE deleted_at IS NULL`,
  );
  let rows = pairs.map(({ hostel, row }) => ({
    ...row,
    hostel_id: hostel.id,
    hostel: { id: hostel.id, name: hostel.name },
    source: 'rds',
    read_only: true,
  }));
  if (query.status) rows = rows.filter((row) => row.status === query.status);
  const day = String(query.day || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    const start = new Date(`${day}T00:00:00+05:30`).getTime();
    const end = start + 24 * 60 * 60 * 1000;
    rows = rows.filter((row) => {
      const stamp = new Date(row.in_time || row.created_at).getTime();
      return stamp >= start && stamp < end;
    });
  }
  const search = String(query.search || '').trim().toLowerCase();
  if (search && searchFields.length) {
    rows = rows.filter((row) => searchFields.some((field) => String(row[field] || '').toLowerCase().includes(search)));
  }
  return pageOf(rows, query);
};

const branchStats = async (scope) => {
  const month = new Date().toISOString().slice(0, 7);
  const today = new Date().toISOString().slice(0, 10);
  const perHostel = (await mapLimit(scope.hostels, async (hostel) => {
    const db = String(hostel.database_name || '');
    if (!SAFE_DB.test(db)) return null;
    const one = async (sql) => {
      try {
        const [row] = await scope.remote.sequelize.query(sql, { type: QueryTypes.SELECT });
        return row || {};
      } catch (err) {
        logger.warn(`RDS ${db} stats skipped: ${err.message}`);
        return {};
      }
    };
    const rooms = await one(`SELECT
      SUM(EXISTS(SELECT 1 FROM \`${db}\`.beds b WHERE b.room_id = rooms.id AND b.deleted_at IS NULL AND b.status IN ('occupied','reserved'))) AS occupiedRooms,
      SUM(NOT EXISTS(SELECT 1 FROM \`${db}\`.beds b WHERE b.room_id = rooms.id AND b.deleted_at IS NULL AND b.status IN ('occupied','reserved'))) AS vacantRooms,
      SUM(CASE WHEN NOT EXISTS(SELECT 1 FROM \`${db}\`.beds b WHERE b.room_id = rooms.id AND b.deleted_at IS NULL AND b.status IN ('occupied','reserved')) THEN rent ELSE 0 END) AS vacancyLoss
      FROM \`${db}\`.rooms WHERE deleted_at IS NULL`);
    const beds = await one(`SELECT SUM(status IN ('occupied','reserved')) AS occupiedBeds, SUM(status NOT IN ('occupied','reserved')) AS vacantBeds FROM \`${db}\`.beds WHERE deleted_at IS NULL`);
    const rent = await one(`SELECT
      SUM(CASE WHEN status IN ('paid','partial') AND month_year = '${month}' THEN paid_amount ELSE 0 END) AS monthlyIncome,
      SUM(CASE WHEN status IN ('pending','partial','overdue') THEN total_amount ELSE 0 END) AS pendingRent,
      SUM(CASE WHEN status IN ('pending','partial','overdue') THEN total_amount - paid_amount ELSE 0 END) AS outstanding,
      SUM(CASE WHEN status = 'overdue' THEN total_amount - paid_amount ELSE 0 END) AS overdueAmount,
      SUM(status = 'overdue') AS overdueCount,
      SUM(status = 'pending') AS pendingCount,
      SUM(status = 'partial') AS partialCount
      FROM \`${db}\`.rent_payments WHERE deleted_at IS NULL`);
    const people = await one(`SELECT SUM(status = 'active') AS activeTenants, SUM(move_in_date = '${today}') AS checkInsToday, SUM(move_out_date = '${today}') AS checkOutsToday FROM \`${db}\`.tenants WHERE deleted_at IS NULL`);
    const complaints = await one(`SELECT COUNT(*) AS n FROM \`${db}\`.complaints WHERE deleted_at IS NULL AND status NOT IN ('resolved','closed')`);
    const maintenance = await one(`SELECT COUNT(*) AS n FROM \`${db}\`.maintenance WHERE deleted_at IS NULL AND status NOT IN ('completed','cancelled')`);
    const visitors = await one(`SELECT COUNT(*) AS n FROM \`${db}\`.visitors WHERE deleted_at IS NULL AND DATE(in_time) = '${today}'`);
    const incomeRows = await scope.remote.sequelize.query(
      `SELECT month_year, SUM(paid_amount) AS total FROM \`${db}\`.rent_payments WHERE deleted_at IS NULL AND status IN ('paid','partial') GROUP BY month_year`,
      { type: QueryTypes.SELECT },
    ).catch(() => []);
    const billedRows = await scope.remote.sequelize.query(
      `SELECT month_year, SUM(total_amount) AS billed, SUM(paid_amount) AS collected, COUNT(*) AS count FROM \`${db}\`.rent_payments WHERE deleted_at IS NULL AND status <> 'cancelled' GROUP BY month_year`,
      { type: QueryTypes.SELECT },
    ).catch(() => []);
    const expenseRows = await scope.remote.sequelize.query(
      `SELECT category, DATE_FORMAT(expense_date, '%Y-%m') AS month_year, SUM(amount) AS total FROM \`${db}\`.expenses WHERE deleted_at IS NULL GROUP BY category, month_year`,
      { type: QueryTypes.SELECT },
    ).catch(() => []);
    const dues = await scope.remote.sequelize.query(
      `SELECT p.id, p.total_amount, p.paid_amount, p.status, p.month_year, p.due_date, t.full_name
       FROM \`${db}\`.rent_payments p
       LEFT JOIN \`${db}\`.tenants t ON t.id = p.tenant_id
       WHERE p.deleted_at IS NULL AND p.status IN ('pending','partial','overdue')
       ORDER BY p.due_date ASC LIMIT 8`,
      { type: QueryTypes.SELECT },
    ).catch(() => []);
    return {
      hostel,
      rooms, beds, rent, people, complaints, maintenance, visitors,
      incomeRows, billedRows, expenseRows, dues,
    };
  })).filter(Boolean);
  const num = (value) => Number(value) || 0;
  const sum = (pick) => perHostel.reduce((total, row) => total + num(pick(row)), 0);
  const occupiedRooms = sum((row) => row.rooms.occupiedRooms);
  const vacantRooms = sum((row) => row.rooms.vacantRooms);
  const bedTotal = sum((row) => row.beds.occupiedBeds) + sum((row) => row.beds.vacantBeds);
  const incomeMap = new Map();
  const billedMap = new Map();
  const expenseMonth = new Map();
  const expenseCategory = new Map();
  perHostel.forEach((row) => {
    row.incomeRows.forEach((item) => {
      if (!item.month_year) return;
      incomeMap.set(item.month_year, (incomeMap.get(item.month_year) || 0) + num(item.total));
    });
    row.billedRows.forEach((item) => {
      if (!item.month_year) return;
      const prev = billedMap.get(item.month_year) || { billed: 0, collected: 0, count: 0 };
      billedMap.set(item.month_year, {
        billed: prev.billed + num(item.billed),
        collected: prev.collected + num(item.collected),
        count: prev.count + num(item.count),
      });
    });
    row.expenseRows.forEach((item) => {
      if (item.month_year) expenseMonth.set(item.month_year, (expenseMonth.get(item.month_year) || 0) + num(item.total));
      const category = item.category || 'other';
      expenseCategory.set(category, (expenseCategory.get(category) || 0) + num(item.total));
    });
  });
  const sortMonths = (map, mapValue) => [...map.entries()]
    .sort(([a], [b]) => String(a).localeCompare(String(b)))
    .slice(-24)
    .map(([month_year, value]) => ({ month_year, ...(mapValue ? mapValue(value) : { total: value }) }));
  const dues = perHostel.flatMap((row) => row.dues.map((due) => ({
    id: due.id,
    tenantName: due.full_name || 'Tenant',
    hostelName: row.hostel.name,
    amount: Math.max(0, num(due.total_amount) - num(due.paid_amount)),
    status: due.status,
    month_year: due.month_year,
    due_date: due.due_date,
  }))).filter((row) => row.amount > 0).sort((a, b) => b.amount - a.amount).slice(0, 8);

  return {
    stats: {
      totalHostels: scope.hostels.length,
      occupiedRooms,
      vacantRooms,
      occupiedBeds: sum((row) => row.beds.occupiedBeds),
      vacantBeds: sum((row) => row.beds.vacantBeds),
      monthlyIncome: sum((row) => row.rent.monthlyIncome),
      pendingRent: sum((row) => row.rent.pendingRent),
      outstanding: Math.max(0, sum((row) => row.rent.outstanding)),
      overdueAmount: Math.max(0, sum((row) => row.rent.overdueAmount)),
      overdueCount: sum((row) => row.rent.overdueCount),
      pendingCount: sum((row) => row.rent.pendingCount),
      partialCount: sum((row) => row.rent.partialCount),
      vacancyLoss: sum((row) => row.rooms.vacancyLoss),
      activeTenants: sum((row) => row.people.activeTenants),
      checkInsToday: sum((row) => row.people.checkInsToday),
      checkOutsToday: sum((row) => row.people.checkOutsToday),
      complaints: sum((row) => row.complaints.n),
      maintenance: sum((row) => row.maintenance.n),
      visitorsToday: sum((row) => row.visitors.n),
      occupancyRate: bedTotal > 0 ? Math.round((sum((row) => row.beds.occupiedBeds) / bedTotal) * 100) : 0,
    },
    charts: {
      monthlyIncome: sortMonths(incomeMap),
      monthlyBilled: sortMonths(billedMap, (value) => value),
      monthlyExpenses: sortMonths(expenseMonth),
      occupancyRate: [{ occupied: sum((row) => row.beds.occupiedBeds), vacant: sum((row) => row.beds.vacantBeds), rate: bedTotal > 0 ? Math.round((sum((row) => row.beds.occupiedBeds) / bedTotal) * 100) : 0 }],
      expensesByMonth: perHostel.flatMap((row) => row.expenseRows),
      expenses: [...expenseCategory.entries()].map(([category, total]) => ({ category, total })),
    },
    dues,
    recentActivities: [],
  };
};

module.exports = {
  isDemoRequest,
  liveHostelsFor,
  hostelCard,
  listTenants,
  listRooms,
  listRent,
  listPlain,
  branchStats,
  tenantDues,
  tenantRecord,
  tenantPayments,
};
