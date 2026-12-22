/**
 * BIC-047 — owner-declared safety claims; public badges only after SA verify.
 */
const httpError = (status, message, errors) => {
  const err = new Error(message);
  err.statusCode = status;
  if (errors) err.errors = errors;
  throw err;
};

const truthy = (v) => v === true || v === 1 || v === '1' || v === 'true' || v === 'yes';

const claimsOf = (hostel) => ({
  female_warden: Boolean(hostel.claim_female_warden),
  biometric_entry: Boolean(hostel.claim_biometric_entry),
  ladies_floors: Boolean(hostel.claim_ladies_floors),
  ladies_only: String(hostel.gender_policy || '').toLowerCase() === 'female',
});

const publicBadges = (hostel) => {
  const verified = hostel.safety_claims_status === 'verified';
  const claims = claimsOf(hostel);
  return {
    status: hostel.safety_claims_status || 'none',
    /** Verified badges only — never self-serve “safe” marketing. */
    badges: verified
      ? {
        female_warden: claims.female_warden,
        biometric_entry: claims.biometric_entry,
        ladies_floors: claims.ladies_floors,
      }
      : {
        female_warden: false,
        biometric_entry: false,
        ladies_floors: false,
      },
    ladies_only: claims.ladies_only,
    owner_declared_pending: hostel.safety_claims_status === 'pending',
  };
};

const projectionFlags = (hostel) => {
  const verified = hostel.safety_claims_status === 'verified';
  const claims = claimsOf(hostel);
  return {
    safety_verified: verified,
    female_warden: verified && claims.female_warden,
    biometric_entry: verified && claims.biometric_entry,
    ladies_floors: verified && claims.ladies_floors,
  };
};

const serialize = (hostel) => ({
  ...claimsOf(hostel),
  status: hostel.safety_claims_status || 'none',
  reject_reason: hostel.safety_claims_reject_reason || null,
  reviewed_at: hostel.safety_claims_reviewed_at || null,
  public: publicBadges(hostel),
});

const anyClaim = (claims) => claims.female_warden || claims.biometric_entry || claims.ladies_floors;

const updateClaims = async ({ hostel, body }) => {
  const next = {
    claim_female_warden: body.female_warden != null
      ? truthy(body.female_warden)
      : Boolean(hostel.claim_female_warden),
    claim_biometric_entry: body.biometric_entry != null
      ? truthy(body.biometric_entry)
      : Boolean(hostel.claim_biometric_entry),
    claim_ladies_floors: body.ladies_floors != null
      ? truthy(body.ladies_floors)
      : Boolean(hostel.claim_ladies_floors),
  };

  const changed = next.claim_female_warden !== Boolean(hostel.claim_female_warden)
    || next.claim_biometric_entry !== Boolean(hostel.claim_biometric_entry)
    || next.claim_ladies_floors !== Boolean(hostel.claim_ladies_floors);

  let status = hostel.safety_claims_status || 'none';
  if (!anyClaim(claimsOf({ ...hostel.toJSON(), ...next }))) {
    status = 'none';
    next.safety_claims_reject_reason = null;
    next.safety_claims_reviewed_at = null;
    next.safety_claims_reviewed_by = null;
  } else if (changed || status === 'rejected' || status === 'none') {
    status = 'pending';
    next.safety_claims_reject_reason = null;
    next.safety_claims_reviewed_at = null;
    next.safety_claims_reviewed_by = null;
  }

  await hostel.update({
    ...next,
    safety_claims_status: status,
  });
  await hostel.reload();
  await require('./listingProjection').refreshListingProjection(hostel.id).catch(() => null);
  return serialize(hostel);
};

const verify = async ({ hostel, user }) => {
  if (!anyClaim(claimsOf(hostel))) {
    httpError(422, 'No safety claims to verify');
  }
  await hostel.update({
    safety_claims_status: 'verified',
    safety_claims_reject_reason: null,
    safety_claims_reviewed_at: new Date(),
    safety_claims_reviewed_by: user.id,
  });
  await hostel.reload();
  await require('./listingProjection').refreshListingProjection(hostel.id).catch(() => null);
  return { ...serialize(hostel), message: 'Safety claims verified' };
};

const reject = async ({ hostel, user, reason }) => {
  const why = String(reason || '').trim();
  if (why.length < 5) httpError(422, 'Reject reason required (min 5 chars)');
  await hostel.update({
    safety_claims_status: 'rejected',
    safety_claims_reject_reason: why.slice(0, 500),
    safety_claims_reviewed_at: new Date(),
    safety_claims_reviewed_by: user.id,
  });
  await hostel.reload();
  await require('./listingProjection').refreshListingProjection(hostel.id).catch(() => null);
  return { ...serialize(hostel), message: 'Safety claims rejected' };
};

module.exports = {
  claimsOf,
  publicBadges,
  projectionFlags,
  serialize,
  updateClaims,
  verify,
  reject,
};
