/**
 * How a Vita Stay tenant appears in Vita Eye.
 * INACTIVE: marked inactive or moved out. SUSPENDED: gate access restricted (hold). Otherwise ACTIVE.
 */
const INACTIVE_TENANT = new Set(['inactive', 'moved_out']);

function tenantStanding(tenantStatus, passes = []) {
  if (INACTIVE_TENANT.has(tenantStatus)) {
    return { status: 'INACTIVE', reason: tenantStatus === 'moved_out' ? 'Moved out in Vita Stay' : 'Marked inactive in Vita Stay' };
  }
  const held = passes.find((pass) => pass.access === 'hold');
  if (held) return { status: 'SUSPENDED', reason: held.hold_reason || 'Gate access restricted in Vita Stay' };
  return { status: 'ACTIVE', reason: null };
}

const RANK = { SUSPENDED: 0, ACTIVE: 1, INACTIVE: 2 };

/**
 * One standing per mobile. Unpaid rent (SUSPENDED) wins over another active record
 * with the same number. A current active tenant still wins over an old moved-out record.
 */
function standingsByMobile(rows) {
  const best = new Map();
  rows.forEach((row) => {
    if (!row.mobile) return;
    const current = best.get(row.mobile);
    if (!current || RANK[row.status] < RANK[current.status]) best.set(row.mobile, row);
  });
  return [...best.values()];
}

const mobileDigits = (phone) => {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : null;
};

module.exports = { tenantStanding, standingsByMobile, mobileDigits };
