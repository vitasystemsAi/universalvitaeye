/**
 * BIC-045 — tenant SOS: tel: links for warden / police, notify owner, log taps.
 * No fake 112 API — device dialer only.
 */
const dayjs = require('dayjs');

const POLICE_DEFAULT = '112';
const ACTIONS = new Set(['open', 'call_warden', 'call_police', 'notify_owner']);

const httpError = (status, message) => {
  const err = new Error(message);
  err.statusCode = status;
  throw err;
};

const digits = (value) => String(value || '').replace(/\D/g, '');

const telHref = (phone) => {
  const n = digits(phone);
  return n ? `tel:${n}` : null;
};

const resolveTenantContext = async (userId) => {
  const { Tenant, Hostel, User } = require('../models');
  const tenant = await Tenant.findOne({
    where: { user_id: userId },
    order: [['id', 'DESC']],
  });
  if (!tenant) httpError(404, 'No resident profile found for this account');
  const hostel = await Hostel.findByPk(tenant.hostel_id);
  if (!hostel) httpError(404, 'Hostel not found');
  const owner = await User.findByPk(hostel.owner_id, {
    attributes: ['id', 'first_name', 'last_name', 'phone', 'email'],
  });
  return { tenant, hostel, owner };
};

const contactsFor = ({ hostel, owner, tenant }) => {
  const wardenPhone = hostel.sos_warden_phone || hostel.contact_phone || owner?.phone || null;
  const policePhone = hostel.sos_police_number || POLICE_DEFAULT;
  return {
    hostel_id: hostel.id,
    hostel_name: hostel.name,
    warden: {
      label: 'Call warden / PG',
      phone: wardenPhone,
      tel: telHref(wardenPhone),
    },
    police: {
      label: 'Call police',
      phone: policePhone,
      tel: telHref(policePhone),
      note: 'Opens your phone dialer. Vita Stay does not place the call.',
    },
    personal_emergency: tenant.emergency_contact_phone
      ? {
        label: tenant.emergency_contact_name
          ? `Call ${tenant.emergency_contact_name}`
          : 'Call your emergency contact',
        phone: tenant.emergency_contact_phone,
        tel: telHref(tenant.emergency_contact_phone),
        relation: tenant.emergency_contact_relation || null,
      }
      : null,
    notes: hostel.sos_notes || null,
    confirm_required: true,
  };
};

const getContacts = async (userId) => {
  const ctx = await resolveTenantContext(userId);
  return contactsFor(ctx);
};

const logTap = async ({ user, action, latitude, longitude, locationShared, userAgent }) => {
  if (!ACTIONS.has(action)) httpError(422, 'Unknown SOS action');
  const { tenant, hostel, owner } = await resolveTenantContext(user.id);
  const { SosEvent, Notification } = require('../models');

  const lat = latitude != null && Number.isFinite(Number(latitude)) ? Number(latitude) : null;
  const lng = longitude != null && Number.isFinite(Number(longitude)) ? Number(longitude) : null;
  const shared = Boolean(locationShared) && lat != null && lng != null;

  const event = await SosEvent.create({
    hostel_id: hostel.id,
    tenant_id: tenant.id,
    user_id: user.id,
    action,
    latitude: shared ? lat : null,
    longitude: shared ? lng : null,
    location_shared: shared,
    user_agent: String(userAgent || '').slice(0, 255) || null,
  });

  if (action === 'notify_owner' && owner) {
    const where = shared
      ? `Approx location: ${lat.toFixed(5)}, ${lng.toFixed(5)}`
      : 'Location was not shared';
    await Notification.create({
      user_id: owner.id,
      title: `SOS · ${tenant.full_name || 'Resident'}`,
      message: `${tenant.full_name || 'A resident'} at ${hostel.name} tapped SOS at ${dayjs().format('HH:mm')}. ${where}`,
      type: 'warning',
      data: {
        kind: 'tenant_sos',
        sos_event_id: event.id,
        hostel_id: hostel.id,
        tenant_id: tenant.id,
        latitude: shared ? lat : null,
        longitude: shared ? lng : null,
      },
    }).catch(() => null);
  }

  return {
    id: event.id,
    action: event.action,
    logged_at: event.created_at || event.createdAt || new Date(),
    location_shared: shared,
    contacts: contactsFor({ hostel, owner, tenant }),
  };
};

module.exports = {
  POLICE_DEFAULT,
  getContacts,
  logTap,
  contactsFor,
};
