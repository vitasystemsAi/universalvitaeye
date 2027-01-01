/**
 * One person's own face-enrollment link. The signed-in owner vouches for the person, so there is no
 * code to send. Vita Eye checks the signature in enrollAccess.service.ts, and both sides must build
 * it the same way.
 */
const crypto = require('crypto');
const { Op } = require('sequelize');
const { mobileDigits } = require('./eyeStanding');

const STEP_SEC = 24 * 60 * 60;

/** Good for 1 to 2 days. The time moves in steps, so the QR stays the same while the dialog refreshes. */
const enrollInvite = (code, mobile, now = Date.now()) => {
  const secret = String(process.env.VITA_LINK_SECRET || '').trim();
  if (!secret || !code || !mobile) return null;
  const expires = (Math.floor(now / 1000 / STEP_SEC) + 2) * STEP_SEC;
  const signature = crypto.createHmac('sha256', secret).update(`enroll-invite:${code}:${mobile}:${expires}`).digest('base64url');
  return `${mobile}.${expires}.${signature}`;
};

/** The link parts for the dialog, or why there is no link. Only the owner gets the link. */
const linkFor = async (hostel, mobile, { blocked, showCode }) => {
  let reason = blocked;
  if (!reason && !String(process.env.VITA_LINK_SECRET || '').trim()) reason = 'The Vita Eye link is not set up on this server yet.';
  if (reason || !showCode) return { blocked_reason: reason || null, link_code: null, invite: null };
  await require('./eyeLinkCode').ensureEyeLinkCode(hostel);
  const code = hostel.eye_link_code || null;
  return { blocked_reason: null, link_code: code, invite: enrollInvite(code, mobile) };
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
    ...await linkFor(hostel, mobile, { blocked, showCode }),
  };
};

module.exports = { enrollInvite, linkFor, tenantEnrollmentInfo };
