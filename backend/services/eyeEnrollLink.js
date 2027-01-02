/**
 * Face enrollment from the Staff and Tenant pages. Everyone uses the hostel's one QR, which Vita Eye
 * opens by link code. These pages only add the person's mobile to it.
 */
const { Op } = require('sequelize');
const { mobileDigits } = require('./eyeStanding');

/** The hostel's enrollment code for the dialog, or why this person cannot enroll. Only the owner gets the code. */
const linkFor = async (hostel, { blocked, showCode }) => {
  if (blocked || !showCode) return { blocked_reason: blocked || null, link_code: null };
  await require('./eyeLinkCode').ensureEyeLinkCode(hostel);
  return { blocked_reason: null, link_code: hostel.eye_link_code || null };
};

/** What the tenant pages need to start face enrollment for one resident. */
const tenantEnrollmentInfo = async (hostel, ctx, tenant, { showCode }) => {
  const { User } = require('../models');
  const gate = require('./vitaEyeGate');
  const user = tenant.user_id ? await User.findByPk(tenant.user_id, { attributes: ['id', 'first_name', 'last_name', 'phone'] }) : null;
  const mobile = mobileDigits(user?.phone);
  const name = String(tenant.full_name || '').trim()
    || [user?.first_name, user?.last_name].filter(Boolean).join(' ') || `Resident ${tenant.id}`;
  const room = tenant.room_id ? await ctx.models.Room.findByPk(tenant.room_id, { attributes: ['id', 'room_number'] }) : null;
  let blocked = null;
  if (!['active', 'pending'].includes(tenant.status)) blocked = 'Only current residents can register a face.';
  else if (!gate.vitaEyeEntitled(hostel)) blocked = 'Vita Eye needs an active Gold plan for this PG.';
  else if (!mobile) blocked = 'Add a 10-digit mobile number to this resident first.';
  else if (!room?.room_number) blocked = 'Give this resident a room first.';
  else {
    // Vita Eye keeps one person per mobile, so a shared number could save the face under the wrong name.
    const users = await User.findAll({ where: { phone: { [Op.like]: `%${mobile}%` } }, attributes: ['id', 'phone'] });
    const other = await ctx.models.Tenant.findOne({
      where: {
        id: { [Op.ne]: tenant.id },
        user_id: { [Op.in]: users.filter((row) => mobileDigits(row.phone) === mobile).map((row) => row.id) },
        status: { [Op.in]: ['active', 'pending'] },
        ...(ctx.isolated ? {} : { hostel_id: hostel.id }),
      },
      attributes: ['id', 'full_name'],
    });
    if (other) blocked = `${other.full_name || `Resident ${other.id}`} uses the same mobile number. Give each resident their own number first.`;
  }
  return {
    id: tenant.id,
    name,
    mobile,
    hostel_name: hostel.name,
    vita_eye: await gate.enrollmentStatusOf(hostel.id, tenant.id),
    ...await linkFor(hostel, { blocked, showCode }),
  };
};

module.exports = { linkFor, tenantEnrollmentInfo };
