/** Runs after the project's own seeder, against the test database only. Gives every role one known login. */
const path = require('path');

const API = process.env.TEST_API_DIR;
const load = (name) => require(path.join(API, name));
if (process.env.DB_HOST !== '127.0.0.1' || process.env.DB_PORT !== '3317' || process.env.RDS_HOST) {
  throw new Error('logins.js only runs against the test database');
}
const bcrypt = load('node_modules/bcrypt');
const { sequelize, User, Hostel, Room, Bed, Tenant } = load('models');

const PASSWORD = 'Test@12345';

(async () => {
  const password = await bcrypt.hash(PASSWORD, 10);
  const rename = {
    'info@vitasystems.ai': 'superadmin@vitastay.test',
    'owner@vitastay.com': 'owner@vitastay.test',
    'supervisor@vitastay.com': 'supervisor@vitastay.test',
    'staff@vitastay.com': 'staff@vitastay.test',
    'tenant@vitastay.com': 'tenant@vitastay.test',
  };
  for (const [from, email] of Object.entries(rename)) {
    const [count] = await User.update({ email, password }, { where: { email: from } });
    if (count !== 1) throw new Error(`Expected one user ${from}, found ${count}`);
  }
  const make = (email, role, first_name, phone) => User.create({
    email, password, role, first_name, last_name: 'Test', phone, email_verified: true,
  });
  await make('guest@vitastay.test', 'seeker', 'Guest', '9000000011');

  // A second owner with a separate PG, to check that owners cannot see each other's data.
  const owner = await make('owner2@vitastay.test', 'owner', 'Second', '9000000012');
  const hostel = await Hostel.create({
    owner_id: owner.id, name: 'Second Owner Test PG', code: 'TEST002', address: '1 Test Road', city: 'Hyderabad', state: 'Telangana', pincode: '500081', total_floors: 1, capacity: 2, status: 'active',
  });
  const room = await Room.create({ hostel_id: hostel.id, room_number: 'S1', floor: 1, room_type: 'double', sharing_type: 2, rent: 7000, status: 'occupied' });
  const bed = await Bed.create({ room_id: room.id, bed_number: '1', status: 'occupied' });
  await Bed.create({ room_id: room.id, bed_number: '2', status: 'vacant' });
  const user = await make('tenant2@vitastay.test', 'tenant', 'Other', '9000000013');
  await Tenant.create({ user_id: user.id, hostel_id: hostel.id, room_id: room.id, bed_id: bed.id, move_in_date: '2026-12-01', monthly_rent: 7000, deposit_amount: 7000, status: 'active' });

  // Gold plan and a published listing, so no page is locked for the main test PG.
  const main = await Hostel.findOne({ where: { code: 'VPH001' } });
  const nextYear = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
  await main.update({ name: 'Main Test PG', code: 'TEST001', owner_kyc_status: 'verified', plan: 'gold', plan_period: 'year', plan_status: 'comp', plan_starts_at: new Date(), plan_expires_at: nextYear });
  await load('services/listingPublish').publishListing({ hostel: main, user: await User.findByPk(main.owner_id) });
  console.log('Test logins ready');
  await sequelize.close();
})().catch((err) => { console.error(err); process.exit(1); });
