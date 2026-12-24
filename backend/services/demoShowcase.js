/**
 * Client demo. Fills the showcase hostel so every desk has rows,
 * and restores those rows if a walkthrough clears them.
 * The showcase hostel itself cannot be deleted or unpublished.
 */
const dayjs = require('dayjs');
const { Op } = require('sequelize');

const MARK = 'DEMO-LOCK';
const SHOWCASE_CODE = 'NPH001';

const DEMO_ACCOUNTS = {
  owner: 'owner@vitastay.com',
  supervisor: 'supervisor@vitastay.com',
  staff: 'staff@vitastay.com',
  tenant: 'tenant@vitastay.com',
};

const DEMO_TITLES = {
  owner: 'PG owner',
  supervisor: 'Supervisor',
  staff: 'Floor staff',
  tenant: 'Resident',
};

const isShowcaseHostel = (hostel) => {
  if (!hostel) return false;
  const code = String(hostel.code || '').toUpperCase();
  const name = String(hostel.name || '');
  return code === SHOWCASE_CODE || /vita stay premium hostel/i.test(name);
};

const isDemoLockedHostel = (hostel) => {
  if (!hostel) return false;
  if (isShowcaseHostel(hostel)) return true;
  return /^VSDEM\d+$/i.test(String(hostel.code || ''));
};

const DEMO_CATALOG = [
  { code: 'VSDEM02', name: 'Banjara Hills Stay', area: 'Banjara Hills', gender_policy: 'male', rent: 9000, lat: 17.4156, lng: 78.4347, pincode: '500034', amenities: ['WiFi', 'AC', 'Food', 'Power Backup'] },
  { code: 'VSDEM03', name: 'Gachibowli Women’s PG', area: 'Gachibowli', gender_policy: 'female', rent: 11000, lat: 17.4401, lng: 78.3489, pincode: '500032', amenities: ['WiFi', 'Food', 'Laundry', 'CCTV'] },
  { code: 'VSDEM04', name: 'Madhapur Shared Living', area: 'Madhapur', gender_policy: 'unisex', rent: 7500, lat: 17.4483, lng: 78.3915, pincode: '500081', amenities: ['WiFi', 'AC', 'Parking'] },
  { code: 'VSDEM05', name: 'Kondapur AC Residence', area: 'Kondapur', gender_policy: 'male', rent: 12500, lat: 17.4647, lng: 78.3639, pincode: '500084', amenities: ['WiFi', 'AC', 'Food', 'Gym'] },
  { code: 'VSDEM06', name: 'Hitech City PG', area: 'Hitech City', gender_policy: 'unisex', rent: 9800, lat: 17.4435, lng: 78.3772, pincode: '500081', amenities: ['WiFi', 'Food', 'Power Backup'] },
  { code: 'VSDEM07', name: 'Jubilee Hills Rooms', area: 'Jubilee Hills', gender_policy: 'female', rent: 14000, lat: 17.4312, lng: 78.4071, pincode: '500033', amenities: ['WiFi', 'AC', 'Laundry', 'CCTV'] },
  { code: 'VSDEM08', name: 'Kukatpally Hostel', area: 'Kukatpally', gender_policy: 'male', rent: 6500, lat: 17.4948, lng: 78.3996, pincode: '500072', amenities: ['WiFi', 'Food', 'Parking'] },
  { code: 'VSDEM09', name: 'Secunderabad Stay', area: 'Secunderabad', gender_policy: 'unisex', rent: 8200, lat: 17.4399, lng: 78.4983, pincode: '500003', amenities: ['WiFi', 'AC', 'Power Backup'] },
  { code: 'VSDEM10', name: 'Ameerpet PG', area: 'Ameerpet', gender_policy: 'male', rent: 7000, lat: 17.4375, lng: 78.4483, pincode: '500016', amenities: ['WiFi', 'Food', 'Laundry'] },
];

const ensureCatalogPg = async (spec, { ownerId, supervisorId, actorId }) => {
  const { Hostel, Room, Bed, Notice, Expense, SupervisorHostel, ListingProjection } = models();
  let hostel = await Hostel.findOne({ where: { code: spec.code } });
  if (!hostel) {
    hostel = await Hostel.create({
      owner_id: ownerId,
      name: spec.name,
      code: spec.code,
      description: `${spec.name} is a furnished PG in ${spec.area}, Hyderabad, with meals, Wi-Fi, and beds open this month.`,
      address: `${spec.area}, Hyderabad`,
      city: 'Hyderabad',
      area: spec.area,
      state: 'Telangana',
      pincode: spec.pincode,
      latitude: spec.lat,
      longitude: spec.lng,
      total_floors: 3,
      capacity: 12,
      amenities: spec.amenities,
      security_deposit: spec.rent,
      contact_phone: '9845099000',
      contact_email: 'owner@vitastay.com',
      status: 'active',
      gender_policy: spec.gender_policy,
      listing_published: true,
      listing_published_at: new Date(),
      plan: 'gold',
      plan_status: 'comp',
      plan_period: 'year',
      verified_at: new Date(),
    });
  } else if (!hostel.listing_published || hostel.status !== 'active' || hostel.plan === 'regular') {
    await hostel.update({
      status: 'active',
      plan: 'gold',
      plan_status: 'comp',
      listing_published: true,
      listing_published_at: hostel.listing_published_at || new Date(),
      latitude: hostel.latitude || spec.lat,
      longitude: hostel.longitude || spec.lng,
      area: hostel.area || spec.area,
    });
  }

  if (supervisorId) {
    const assigned = await SupervisorHostel.findOne({
      where: { supervisor_id: supervisorId, hostel_id: hostel.id },
    });
    if (!assigned) {
      await SupervisorHostel.create({ supervisor_id: supervisorId, hostel_id: hostel.id });
    }
  }

  const roomCount = await Room.count({ where: { hostel_id: hostel.id } });
  if (roomCount < 3) {
    const specs = [
      { room_number: '101', floor: 1, room_type: 'single', sharing_type: 1, rent: spec.rent, is_ac: true, has_attached_bath: true, beds: ['vacant'] },
      { room_number: '102', floor: 1, room_type: 'double', sharing_type: 2, rent: spec.rent - 1500, is_ac: false, has_attached_bath: true, beds: ['occupied', 'vacant'] },
      { room_number: '201', floor: 2, room_type: 'triple', sharing_type: 3, rent: spec.rent - 2500, is_ac: true, has_attached_bath: false, beds: ['vacant', 'vacant', 'reserved'] },
    ];
    for (const roomSpec of specs) {
      const exists = await Room.findOne({ where: { hostel_id: hostel.id, room_number: roomSpec.room_number } });
      if (exists) continue;
      const room = await Room.create({
        hostel_id: hostel.id,
        room_number: roomSpec.room_number,
        floor: roomSpec.floor,
        room_type: roomSpec.room_type,
        sharing_type: roomSpec.sharing_type,
        is_ac: roomSpec.is_ac,
        has_attached_bath: roomSpec.has_attached_bath,
        rent: Math.max(4500, roomSpec.rent),
        status: 'vacant',
        description: `${roomSpec.room_type} room at ${spec.name}`,
      });
      await Bed.bulkCreate(roomSpec.beds.map((status, index) => ({
        room_id: room.id,
        bed_number: String(index + 1),
        status,
      })));
    }
  }

  const noticeTitle = `${spec.area} rent window`;
  const notice = await Notice.findOne({ where: { hostel_id: hostel.id, title: noticeTitle } });
  if (!notice) {
    await Notice.create({
      hostel_id: hostel.id,
      title: noticeTitle,
      content: `Rent at ${spec.name} is due on the 5th. The desk and UPI both work.`,
      type: 'general',
      created_by: actorId,
    });
  }

  const expenseDescription = `${spec.area} groceries`;
  const expense = await Expense.findOne({ where: { hostel_id: hostel.id, description: expenseDescription } });
  if (!expense) {
    await Expense.create({
      hostel_id: hostel.id,
      category: 'food',
      amount: 4200 + (spec.rent % 800),
      description: expenseDescription,
      expense_date: dayjs().subtract(2, 'day').format('YYYY-MM-DD'),
      vendor: 'Local market',
      payment_method: 'upi',
      created_by: actorId,
      status: 'approved',
    });
  }

  const projection = await ListingProjection.findOne({
    where: { hostel_id: hostel.id, is_public: true, marketplace_ok: true },
  });
  if (!projection) {
    await require('./listingProjection').refreshListingProjection(hostel.id);
  }

  await ensureCatalogDesk(hostel, spec, actorId);
};

const demoPasswordHash = async () => {
  const { User } = models();
  const owner = await User.findOne({ where: { email: DEMO_ACCOUNTS.owner } });
  return owner?.password || null;
};

const demoUser = async (email, first, last, role, password) => {
  const { User } = models();
  const existing = await User.findOne({ where: { email } });
  if (existing) return existing;
  if (!password) return null;
  return User.create({
    email,
    password,
    first_name: first,
    last_name: last,
    role,
    is_active: true,
    email_verified: true,
  });
};

const ensureCatalogDesk = async (hostel, spec, actorId) => {
  const {
    User, Tenant, RentPayment, Visitor, Complaint, Maintenance, Staff, InventoryItem, Room, Bed,
  } = models();
  const password = await demoPasswordHash();
  const code = spec.code.toLowerCase();
  const resident = await demoUser(`demo.${code}@vitastay.example`, spec.area.split(' ')[0], 'Resident', 'tenant', password);
  const worker = await demoUser(`demo.staff.${code}@vitastay.example`, spec.area.split(' ')[0], 'Staff', 'staff', password);
  if (!resident) return;

  const room = await Room.findOne({ where: { hostel_id: hostel.id, room_number: '102' } });
  const bed = room ? await Bed.findOne({ where: { room_id: room.id, bed_number: '1' } }) : null;
  let tenant = await Tenant.findOne({ where: { user_id: resident.id } });
  if (!tenant) {
    tenant = await Tenant.create({
      user_id: resident.id,
      hostel_id: hostel.id,
      room_id: room?.id || null,
      bed_id: bed?.id || null,
      full_name: `${resident.first_name} ${resident.last_name}`,
      gender: spec.gender_policy === 'female' ? 'female' : 'male',
      move_in_date: dayjs().subtract(40, 'day').format('YYYY-MM-DD'),
      monthly_rent: Math.max(4500, spec.rent - 1500),
      deposit_amount: spec.rent,
      status: 'active',
      rent_due_day: 5,
    });
  }

  const rent = Math.max(4500, spec.rent - 1500);
  const thisMonth = dayjs().format('YYYY-MM');
  const lastMonth = dayjs().subtract(1, 'month').format('YYYY-MM');
  const paid = await RentPayment.findOne({ where: { tenant_id: tenant.id, month_year: lastMonth } });
  if (!paid) {
    await RentPayment.create({
      tenant_id: tenant.id,
      hostel_id: hostel.id,
      room_id: room?.id || null,
      amount: rent,
      total_amount: rent,
      paid_amount: rent,
      due_date: dayjs().subtract(1, 'month').date(5).format('YYYY-MM-DD'),
      paid_date: dayjs().subtract(1, 'month').date(4).format('YYYY-MM-DD'),
      status: 'paid',
      payment_method: 'upi',
      month_year: lastMonth,
      receipt_number: `RCPT-${spec.code}-PAID`,
      invoice_number: `INV-${spec.code}-PAID`,
      collected_by: actorId,
    });
  }
  const due = await RentPayment.findOne({ where: { tenant_id: tenant.id, month_year: thisMonth } });
  if (!due) {
    await RentPayment.create({
      tenant_id: tenant.id,
      hostel_id: hostel.id,
      room_id: room?.id || null,
      amount: rent,
      total_amount: rent,
      paid_amount: 0,
      due_date: dayjs().date(5).format('YYYY-MM-DD'),
      status: 'pending',
      month_year: thisMonth,
      receipt_number: `RCPT-${spec.code}-DUE`,
      invoice_number: `INV-${spec.code}-DUE`,
    });
  }

  const visitorName = `${spec.area} guest`;
  if (!(await Visitor.findOne({ where: { hostel_id: hostel.id, name: visitorName } }))) {
    await Visitor.create({
      hostel_id: hostel.id,
      tenant_id: tenant.id,
      room_id: room?.id || null,
      name: visitorName,
      phone: '9845099100',
      id_proof_type: 'aadhar',
      id_proof_number: `9999-${spec.code}-01`,
      purpose: 'Family visit this evening',
      status: 'pending',
      created_by: actorId,
    });
  }

  const complaintTitle = `${spec.area} fan noise`;
  if (!(await Complaint.findOne({ where: { hostel_id: hostel.id, title: complaintTitle } }))) {
    await Complaint.create({
      hostel_id: hostel.id,
      tenant_id: tenant.id,
      room_id: room?.id || null,
      title: complaintTitle,
      description: 'The ceiling fan clicks after it has been on for an hour.',
      category: 'electric',
      priority: 'medium',
      status: 'open',
    });
  }

  const jobTitle = `${spec.area} door latch`;
  if (!(await Maintenance.findOne({ where: { hostel_id: hostel.id, title: jobTitle } }))) {
    await Maintenance.create({
      hostel_id: hostel.id,
      room_id: room?.id || null,
      type: 'room_repair',
      title: jobTitle,
      description: 'The room door does not catch.',
      status: 'in_progress',
      priority: 'medium',
      scheduled_date: dayjs().format('YYYY-MM-DD'),
      created_by: actorId,
    });
  }

  if (worker && !(await Staff.findOne({ where: { user_id: worker.id } }))) {
    await Staff.create({
      user_id: worker.id,
      hostel_id: hostel.id,
      staff_role: 'cleaner',
      employee_id: `EMP-${spec.code}`,
      salary: 14000,
      join_date: dayjs().subtract(3, 'month').format('YYYY-MM-DD'),
      status: 'active',
    });
  }

  const itemName = `${spec.area} mattress`;
  if (!(await InventoryItem.findOne({ where: { hostel_id: hostel.id, name: itemName } }))) {
    await InventoryItem.create({
      hostel_id: hostel.id,
      name: itemName,
      category: 'mattress',
      quantity: 2,
      min_stock: 4,
      unit: 'pcs',
      unit_price: 3500,
      location: 'Store room',
      status: 'low_stock',
    });
  }
};

const ensureStaffJobs = async (actorId) => {
  const { User, Staff, Maintenance } = models();
  const staffUser = await User.findOne({ where: { email: DEMO_ACCOUNTS.staff } });
  if (!staffUser) return;
  const profile = await Staff.findOne({ where: { user_id: staffUser.id } });
  if (!profile) return;
  const titles = ['Block A geyser', 'Room touch-up', 'Common-room chairs'];
  await Maintenance.update(
    { assigned_to: staffUser.id },
    { where: { hostel_id: profile.hostel_id, title: { [Op.in]: titles } } }
  );
  const assigned = await Maintenance.count({
    where: { hostel_id: profile.hostel_id, assigned_to: staffUser.id },
  });
  if (assigned > 0) return;
  await Maintenance.create({
    hostel_id: profile.hostel_id,
    type: 'plumbing',
    title: 'Floor staff geyser check',
    description: 'Geyser on this floor trips the breaker.',
    status: 'in_progress',
    priority: 'high',
    scheduled_date: dayjs().format('YYYY-MM-DD'),
    created_by: actorId,
    assigned_to: staffUser.id,
  });
};

const ensureDemoBookings = async () => {
  const { User, Hostel, Room, Bed, Booking } = models();
  const password = await demoPasswordHash();
  const guests = [
    { email: 'demo.seeker.meera@vitastay.example', first: 'Meera', last: 'Joshi', code: 'VSDEM-BOOK-01' },
    { email: 'demo.seeker.arjun@vitastay.example', first: 'Arjun', last: 'Das', code: 'VSDEM-BOOK-02' },
    { email: 'demo.seeker.neha@vitastay.example', first: 'Neha', last: 'Iyer', code: 'VSDEM-BOOK-03' },
    { email: 'demo.seeker.rahul@vitastay.example', first: 'Rahul', last: 'Menon', code: 'VSDEM-BOOK-04' },
  ];
  const openNow = await Booking.count({
    where: {
      code: { [Op.like]: 'VSDEM-BOOK-%' },
      status: { [Op.in]: ['requested', 'held', 'awaiting_approval'] },
    },
  });
  if (openNow >= 2) return;
  const hostels = await Hostel.findAll({
    where: {
      [Op.or]: [
        { code: SHOWCASE_CODE },
        { code: { [Op.in]: DEMO_CATALOG.map((row) => row.code) } },
      ],
    },
    order: [['id', 'ASC']],
  });
  const usedBeds = new Set();
  for (let i = 0; i < guests.length; i += 1) {
    const guestSpec = guests[i];
    const existing = await Booking.findOne({ where: { code: guestSpec.code } });
    if (existing) continue;
    const seeker = await demoUser(guestSpec.email, guestSpec.first, guestSpec.last, 'seeker', password);
    if (!seeker) continue;
    let placed = false;
    for (const hostel of hostels) {
      const room = await Room.findOne({ where: { hostel_id: hostel.id, room_number: '101' } });
      if (!room) continue;
      const bed = await Bed.findOne({ where: { room_id: room.id, status: 'vacant' } });
      if (!bed || usedBeds.has(bed.id)) continue;
      usedBeds.add(bed.id);
      await Booking.create({
        code: guestSpec.code,
        seeker_user_id: seeker.id,
        hostel_id: hostel.id,
        room_id: room.id,
        bed_id: bed.id,
        room_type: room.room_type,
        move_in_date: dayjs().add(4 + i, 'day').format('YYYY-MM-DD'),
        stay_type: 'monthly',
        status: 'requested',
        amount_due: room.rent,
        deposit_due: hostel.security_deposit || room.rent,
        payment_status: 'none',
        listing_name: hostel.name,
        listing_code: hostel.code,
        booking_model: 'approval_first',
      });
      placed = true;
      break;
    }
    if (!placed) {
      require('../config/logger').warn(`Demo booking ${guestSpec.code} skipped: no vacant bed`);
    }
  }
};

const ensureDemoCatalog = async (ownerId, actorId) => {
  if (String(process.env.RDS_HOST || '').trim()) return;
  const { User } = models();
  const supervisor = await User.findOne({ where: { email: DEMO_ACCOUNTS.supervisor } });
  for (const spec of DEMO_CATALOG) {
    try {
      await ensureCatalogPg(spec, {
        ownerId,
        supervisorId: supervisor?.id || null,
        actorId,
      });
    } catch (err) {
      require('../config/logger').warn(`Demo PG ${spec.code} skipped: ${err.message}`);
    }
  }
};

const models = () => require('../models');

const findShowcase = async () => {
  const { Hostel, User } = models();
  const byCode = await Hostel.findOne({ where: { code: SHOWCASE_CODE } });
  if (byCode) return byCode;
  const owner = await User.findOne({ where: { email: DEMO_ACCOUNTS.owner } });
  if (!owner) return null;
  return Hostel.findOne({
    where: { owner_id: owner.id, name: { [Op.like]: '%Premium Hostel%' } },
    order: [['id', 'ASC']],
  });
};

const countMarked = async (Model, where) => Model.count({ where });

const ensureRows = async (Model, where, rows) => {
  const existing = await countMarked(Model, where);
  if (existing >= rows.length) return 0;
  const have = existing;
  const missing = rows.slice(have);
  if (!missing.length) return 0;
  await Model.bulkCreate(missing);
  return missing.length;
};

const ensureDemoShowcase = async () => {
  const {
    Hostel, User, Tenant, Room, Staff, StaffAttendance,
    Visitor, Complaint, Maintenance, Notice, Expense, InventoryItem,
  } = models();
  const hostel = await findShowcase();
  if (!hostel) {
    const err = new Error('Showcase hostel is missing. Keep Vita Stay Premium Hostel (NPH001) in the database.');
    err.statusCode = 404;
    throw err;
  }

  const owner = await User.findOne({ where: { email: DEMO_ACCOUNTS.owner } });
  const actorId = owner?.id || hostel.owner_id;
  if (String(hostel.status) !== 'active' || !hostel.listing_published || hostel.plan === 'regular') {
    await hostel.update({
      status: 'active',
      plan: hostel.plan === 'regular' ? 'gold' : hostel.plan,
      plan_status: ['comp', 'active', 'grace'].includes(String(hostel.plan_status)) ? hostel.plan_status : 'comp',
      listing_published: true,
      listing_published_at: hostel.listing_published_at || new Date(),
    });
    try {
      await require('./listingProjection').refreshListingProjection(hostel.id);
    } catch (err) {
      require('../config/logger').warn(`Demo listing refresh skipped: ${err.message}`);
    }
  }

  const tenant = await Tenant.findOne({ where: { hostel_id: hostel.id, status: 'active' } });
  const room = tenant?.room_id
    ? await Room.findByPk(tenant.room_id)
    : await Room.findOne({ where: { hostel_id: hostel.id } });
  const staffRows = await Staff.findAll({ where: { hostel_id: hostel.id }, limit: 4 });
  const added = {};
  const safe = async (key, fn) => {
    try {
      added[key] = await fn();
    } catch (err) {
      added[key] = 0;
      require('../config/logger').warn(`Demo ${key} fill skipped: ${err.message}`);
    }
  };

  if (tenant) {
    await safe('visitors', () => ensureRows(
      Visitor,
      { hostel_id: hostel.id, name: { [Op.in]: ['Lakshmi Patel', 'Rahul Menon', 'Neha Iyer'] } },
      [
        { hostel_id: hostel.id, tenant_id: tenant.id, room_id: room?.id || null, name: 'Lakshmi Patel', phone: '9845011122', id_proof_type: 'aadhar', id_proof_number: '4321-1000-2201', purpose: 'Parent visiting for the weekend', status: 'checked_in', created_by: actorId },
        { hostel_id: hostel.id, tenant_id: tenant.id, room_id: room?.id || null, name: 'Rahul Menon', phone: '9845011133', id_proof_type: 'driving_license', id_proof_number: 'KA01-2019-44821', purpose: 'College friend, day visit', status: 'approved', created_by: actorId },
        { hostel_id: hostel.id, tenant_id: tenant.id, room_id: room?.id || null, name: 'Neha Iyer', phone: '9845011144', id_proof_type: 'pan', id_proof_number: 'ABCDE1234F', purpose: 'Waiting at the gate', status: 'pending', created_by: actorId },
      ]
    ));
    await safe('complaints', () => ensureRows(
      Complaint,
      { hostel_id: hostel.id, title: { [Op.in]: ['AC not cooling', 'Washroom tap leak', 'Corridor light'] } },
      [
        { hostel_id: hostel.id, tenant_id: tenant.id, room_id: room?.id || null, title: 'AC not cooling', description: 'The AC in this room blows warm air after 9 pm.', category: 'electric', priority: 'high', status: 'open' },
        { hostel_id: hostel.id, tenant_id: tenant.id, room_id: room?.id || null, title: 'Washroom tap leak', description: 'The attached tap drips through the night.', category: 'plumbing', priority: 'medium', status: 'in_progress', assigned_to: actorId },
        { hostel_id: hostel.id, tenant_id: tenant.id, room_id: room?.id || null, title: 'Corridor light', description: 'The second-floor corridor tube is out.', category: 'electric', priority: 'low', status: 'resolved', resolution: 'Tube replaced this morning.', resolved_at: new Date(), resolved_by: actorId },
      ]
    ));
  }

  await safe('maintenance', () => ensureRows(
    Maintenance,
    { hostel_id: hostel.id, title: { [Op.in]: ['Block A geyser', 'Room touch-up', 'Common-room chairs'] } },
    [
      { hostel_id: hostel.id, room_id: room?.id || null, type: 'plumbing', title: 'Block A geyser', description: 'Geyser trips the breaker.', status: 'in_progress', priority: 'high', vendor: 'Koramangala Plumbing', cost: 1800, scheduled_date: dayjs().format('YYYY-MM-DD'), created_by: actorId },
      { hostel_id: hostel.id, room_id: room?.id || null, type: 'painting', title: 'Room touch-up', description: 'Scuff marks on the wall by the bed.', status: 'scheduled', priority: 'low', cost: 900, scheduled_date: dayjs().add(2, 'day').format('YYYY-MM-DD'), created_by: actorId },
      { hostel_id: hostel.id, type: 'furniture', title: 'Common-room chairs', description: 'Two chairs wobble.', status: 'completed', priority: 'medium', cost: 600, completed_date: dayjs().subtract(1, 'day').format('YYYY-MM-DD'), created_by: actorId },
    ]
  ));

  await safe('notices', () => ensureRows(
    Notice,
    { hostel_id: hostel.id, title: { [Op.in]: ['Water shutdown Sunday', 'Rent window', 'Quiet hours'] } },
    [
      { hostel_id: hostel.id, title: 'Water shutdown Sunday', content: 'Overhead tank cleaning, 10:00 to 13:00. Store a bottle the night before.', type: 'announcement', is_pinned: true, created_by: actorId },
      { hostel_id: hostel.id, title: 'Rent window', content: 'Rent is due on the 5th. UPI and the desk both work.', type: 'general', created_by: actorId },
      { hostel_id: hostel.id, title: 'Quiet hours', content: 'Quiet hours are 11 pm to 6 am. The gate still opens for residents.', type: 'general', created_by: actorId },
    ]
  ));

  await safe('expenses', () => ensureRows(
    Expense,
    { hostel_id: hostel.id, description: { [Op.in]: ['Fibre bill', 'Weekly groceries', 'Housekeeping supplies'] } },
    [
      { hostel_id: hostel.id, category: 'internet', amount: 2499, description: 'Fibre bill', expense_date: dayjs().subtract(3, 'day').format('YYYY-MM-DD'), vendor: 'ACT', payment_method: 'upi', created_by: actorId, status: 'approved' },
      { hostel_id: hostel.id, category: 'food', amount: 18600, description: 'Weekly groceries', expense_date: dayjs().subtract(1, 'day').format('YYYY-MM-DD'), vendor: 'More supermarket', payment_method: 'cash', created_by: actorId, status: 'approved' },
      { hostel_id: hostel.id, category: 'cleaning', amount: 3200, description: 'Housekeeping supplies', expense_date: dayjs().format('YYYY-MM-DD'), vendor: 'Local stores', payment_method: 'upi', created_by: actorId, status: 'pending' },
    ]
  ));

  await safe('inventory', () => ensureRows(
    InventoryItem,
    { hostel_id: hostel.id, name: { [Op.in]: ['Single mattress', 'Ceiling fan', 'Study chair'] } },
    [
      { hostel_id: hostel.id, name: 'Single mattress', category: 'mattress', quantity: 18, min_stock: 6, unit_price: 2500, location: 'Store room', status: 'available' },
      { hostel_id: hostel.id, name: 'Ceiling fan', category: 'fans', quantity: 4, min_stock: 5, unit_price: 1800, location: 'Store room', status: 'low_stock' },
      { hostel_id: hostel.id, name: 'Study chair', category: 'chairs', quantity: 22, min_stock: 8, unit_price: 1400, location: 'Block A', status: 'available' },
    ]
  ));

  await safe('attendance', async () => {
    let attendanceAdded = 0;
    for (const member of staffRows) {
      for (let day = 1; day <= 4; day += 1) {
        const date = dayjs().subtract(day, 'day').format('YYYY-MM-DD');
        const existing = await StaffAttendance.findOne({ where: { staff_id: member.id, date } });
        if (existing) continue;
        await StaffAttendance.create({
          staff_id: member.id,
          date,
          check_in: '09:05:00',
          check_out: '18:10:00',
          status: day === 3 ? 'late' : 'present',
          late_minutes: day === 3 ? 15 : 0,
          remarks: 'Marked for the client demo',
          marked_by: actorId,
        });
        attendanceAdded += 1;
      }
    }
    return attendanceAdded;
  });

  const counts = {
    rooms: await Room.count({ where: { hostel_id: hostel.id } }),
    tenants: await Tenant.count({ where: { hostel_id: hostel.id } }),
    visitors: await Visitor.count({ where: { hostel_id: hostel.id } }),
    complaints: await Complaint.count({ where: { hostel_id: hostel.id } }),
    maintenance: await Maintenance.count({ where: { hostel_id: hostel.id } }),
    notices: await Notice.count({ where: { hostel_id: hostel.id } }),
    expenses: await Expense.count({ where: { hostel_id: hostel.id } }),
    inventory: await InventoryItem.count({ where: { hostel_id: hostel.id } }),
    staff: staffRows.length,
    attendance: await StaffAttendance.count({
      where: { staff_id: { [Op.in]: staffRows.map((row) => row.id).concat(0) } },
    }),
  };

  const accountUsers = await User.findAll({
    where: { email: { [Op.in]: Object.values(DEMO_ACCOUNTS) } },
    attributes: ['first_name', 'last_name', 'email', 'role'],
  });
  const people = Object.entries(DEMO_ACCOUNTS).map(([role, email]) => {
    const account = accountUsers.find((row) => row.email === email);
    const name = account ? `${account.first_name} ${account.last_name}`.trim() : email;
    return { role, email, name, title: DEMO_TITLES[role] || role };
  });

  await ensureDemoCatalog(owner?.id || hostel.owner_id, actorId);
  await ensureStaffJobs(actorId);
  await ensureDemoBookings();

  return {
    hostel: {
      id: hostel.id,
      name: hostel.name,
      code: hostel.code,
      city: hostel.city,
      plan: hostel.plan,
      status: hostel.status,
    },
    locked: true,
    accounts: DEMO_ACCOUNTS,
    people,
    counts,
    restored: added,
  };
};

module.exports = {
  MARK,
  DEMO_ACCOUNTS,
  DEMO_TITLES,
  isShowcaseHostel,
  isDemoLockedHostel,
  ensureDemoShowcase,
};
