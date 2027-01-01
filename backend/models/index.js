const { Sequelize } = require('sequelize');
const config = require('../config/database');

const env = process.env.NODE_ENV || 'development';
const dbConfig = config[env];

const sequelize = new Sequelize(
  dbConfig.database,
  dbConfig.username,
  dbConfig.password,
  {
    host: dbConfig.host,
    port: dbConfig.port,
    dialect: dbConfig.dialect,
    logging: dbConfig.logging,
    pool: dbConfig.pool,
    define: dbConfig.define,
    dialectOptions: dbConfig.dialectOptions,
  }
);

const db = { sequelize, Sequelize };

const models = [
  'User', 'RefreshToken', 'LoginHistory', 'OtpVerification', 'Permission', 'RolePermission',
  'Hostel', 'HostelBlock', 'Room', 'Bed', 'BedAssignment', 'Tenant', 'TenantDocument', 'LeaveRequest',
  'Staff', 'StaffAttendance', 'StaffLeave', 'RentPayment', 'RentPaymentLine', 'RentMandateDebit', 'DepositLedger', 'PreventivePlan', 'RoomAsset', 'ExpenseBudget', 'Vendor', 'CouponCode', 'CouponRedemption', 'Expense',
  'FinanceTransaction', 'Visitor', 'Complaint', 'ComplaintTimeline', 'Maintenance',
  'Notice', 'InventoryItem', 'InventoryTransaction', 'Document', 'Notification',
  'Setting', 'AuditLog', 'ApplicationLog', 'SupervisorHostel', 'PropertyMedia',
  'PaymentOrder', 'PaymentEvent', 'OccupancySnapshot', 'ListingProjection', 'ListingAvailability',
  'Booking', 'BookingRefund', 'SeekerKyc', 'RentAgreement', 'ListingReview', 'ListingReport', 'SosEvent',
  'ListingEvent', 'Wishlist',
  'CommuteCache', 'SeekerCommutePlace', 'ListingWaitlist',
  'ListingVisitSlot', 'ListingVisit',
  'Plan', 'OwnerSubscription', 'OwnerInvoice', 'FaceEnrollment', 'FaceWatchlist', 'FaceEvent',
  'GateDevice', 'GatePass', 'GateCommand', 'GateScan', 'DailyStay', 'OwnerPayout',
  'VitaEyeOutbox', 'LoginPopup',
];

const living = require('./LivingOps')(sequelize, Sequelize.DataTypes);
Object.assign(db, living);
const comms = require('./Comms')(sequelize, Sequelize.DataTypes);
Object.assign(db, comms);
const platform = require('./Platform')(sequelize, Sequelize.DataTypes);
Object.assign(db, platform);
const roommates = require('./Roommate')(sequelize, Sequelize.DataTypes);
Object.assign(db, roommates);

models.forEach((modelName) => {
  const factory = require(`./${modelName}`);
  db[modelName] = factory(sequelize, Sequelize.DataTypes);
});

Object.keys(db).forEach((modelName) => {
  if (db[modelName].associate) {
    db[modelName].associate(db);
  }
});

module.exports = db;
