const {
  decideResidentAccess,
  enableBlockReason,
  faceCountComplete,
  isVitaEyeHoldReason,
  residentSyncOrder,
  ruleActive,
  VITA_EYE_HOLD_REASON,
  VITA_EYE_FACE_MIN,
} = require('../services/vitaEyeGate');
const { isManualHoldReason } = require('../services/gateSync');

const rentHold = { state: 'hold', due: '2026-11-05', owing: 8000, payBy: null };
const rentClear = { state: 'clear', due: null, owing: 0, payBy: null };

describe('Vita Eye before gate access', () => {
  test('any three accepted faces count as complete enrollment', () => {
    expect(VITA_EYE_FACE_MIN).toBe(3);
    expect(faceCountComplete(2)).toBe(false);
    expect(faceCountComplete(3)).toBe(true);
    expect(faceCountComplete(5)).toBe(true);
    expect(faceCountComplete(null)).toBe(false);
  });

  test('holds saved with the older 5-face wording are still Vita Eye holds, not manual ones', () => {
    const old = 'Vita Eye 5-face enrollment required before gate access';
    for (const reason of [old, VITA_EYE_HOLD_REASON]) {
      expect(isVitaEyeHoldReason(reason)).toBe(true);
      expect(isManualHoldReason(reason)).toBe(false);
    }
    expect(isVitaEyeHoldReason('Manually restricted by management')).toBe(false);
  });

  test('the stored rule is ignored when Vita Eye entitlement has lapsed', () => {
    expect(ruleActive({ require_vita_eye_before_gate: true, plan: 'gold', plan_status: 'active' })).toBe(true);
    expect(ruleActive({ require_vita_eye_before_gate: true, plan: 'gold', plan_status: 'lapsed' })).toBe(false);
    expect(ruleActive({ require_vita_eye_before_gate: true, plan: 'silver', plan_status: 'active' })).toBe(false);
    expect(ruleActive({ require_vita_eye_before_gate: false, plan: 'gold', plan_status: 'active' })).toBe(false);
  });

  test('enabling the rule holds a resident who is missing Vita Eye faces', () => {
    const decision = decideResidentAccess({
      tenantStatus: 'active',
      rent: rentClear,
      ruleOn: true,
      vitaEyeComplete: false,
      name: 'Amit',
    });
    expect(decision.access).toBe('hold');
    expect(decision.reason).toBe(VITA_EYE_HOLD_REASON);
    expect(decision.hold_code).toBe('vita_eye_pending');
    expect(decision.hold_flags.vita_eye).toBe(true);
  });

  test('a resident with a complete Vita Eye enrollment stays open when rent is clear', () => {
    const decision = decideResidentAccess({
      tenantStatus: 'active',
      rent: rentClear,
      ruleOn: true,
      vitaEyeComplete: true,
      name: 'Amit',
    });
    expect(decision.access).toBe('open');
    expect(decision.hold_flags.vita_eye).toBe(false);
  });

  test('completing Vita Eye enrollment releases only the Vita Eye hold', () => {
    const pending = decideResidentAccess({
      tenantStatus: 'active',
      rent: rentClear,
      ruleOn: true,
      vitaEyeComplete: false,
      name: 'Amit',
    });
    const ready = decideResidentAccess({
      tenantStatus: 'active',
      rent: rentClear,
      ruleOn: true,
      vitaEyeComplete: true,
      name: 'Amit',
    });
    expect(pending.access).toBe('hold');
    expect(ready.access).toBe('open');
  });

  test('rent hold plus Vita Eye hold stays shut until both are cleared', () => {
    const both = decideResidentAccess({
      tenantStatus: 'active',
      rent: rentHold,
      ruleOn: true,
      vitaEyeComplete: false,
      name: 'Amit',
    });
    expect(both.access).toBe('hold');
    expect(both.hold_flags).toEqual({ rent: true, vita_eye: true, manual: false });
    expect(both.reason).toMatch(/Rent due/);

    const paidStillMissingFaces = decideResidentAccess({
      tenantStatus: 'active',
      rent: rentClear,
      ruleOn: true,
      vitaEyeComplete: false,
      name: 'Amit',
    });
    expect(paidStillMissingFaces.access).toBe('hold');
    expect(paidStillMissingFaces.reason).toBe(VITA_EYE_HOLD_REASON);

    const enrolledStillUnpaid = decideResidentAccess({
      tenantStatus: 'active',
      rent: rentHold,
      ruleOn: true,
      vitaEyeComplete: true,
      name: 'Amit',
    });
    expect(enrolledStillUnpaid.access).toBe('hold');
    expect(enrolledStillUnpaid.reason).toMatch(/Rent due/);
  });

  test('revoking Vita Eye enrollment while the rule is on re-applies the hold', () => {
    const revoked = decideResidentAccess({
      tenantStatus: 'active',
      rent: rentClear,
      ruleOn: true,
      vitaEyeComplete: false,
      name: 'Amit',
    });
    expect(revoked.access).toBe('hold');
    expect(revoked.hold_code).toBe('vita_eye_pending');
  });

  test('turning the rule off releases only Vita Eye holds and keeps rent or manual holds', () => {
    const rentOnly = decideResidentAccess({
      tenantStatus: 'active',
      rent: rentHold,
      ruleOn: false,
      vitaEyeComplete: false,
      name: 'Amit',
    });
    expect(rentOnly.access).toBe('hold');
    expect(rentOnly.hold_flags.vita_eye).toBe(false);
    expect(rentOnly.hold_flags.rent).toBe(true);

    const manualOnly = decideResidentAccess({
      tenantStatus: 'active',
      rent: rentClear,
      ruleOn: false,
      vitaEyeComplete: false,
      manualHoldReason: 'Manually restricted by management',
      name: 'Amit',
    });
    expect(manualOnly.access).toBe('hold');
    expect(manualOnly.hold_flags.manual).toBe(true);

    const cleared = decideResidentAccess({
      tenantStatus: 'active',
      rent: rentClear,
      ruleOn: false,
      vitaEyeComplete: false,
      name: 'Amit',
    });
    expect(cleared.access).toBe('open');
  });

  test('Vita Eye is queued before the gate command, and a missing enrollment never fail-opens', () => {
    expect(residentSyncOrder(true)).toEqual(['vita_eye', 'gate']);
    expect(residentSyncOrder(false)).toEqual(['gate']);
    const unreachable = decideResidentAccess({
      tenantStatus: 'active',
      rent: rentClear,
      ruleOn: true,
      vitaEyeComplete: false,
      name: 'Amit',
    });
    expect(unreachable.access).toBe('hold');
  });

  test('staff stay exempt, inactive residents are removed, and a rent exemption does not lift Vita Eye', () => {
    expect(isManualHoldReason(VITA_EYE_HOLD_REASON)).toBe(false);
    const movedOut = decideResidentAccess({
      tenantStatus: 'moved_out',
      rent: rentClear,
      ruleOn: true,
      vitaEyeComplete: false,
      name: 'Amit',
    });
    expect(movedOut.access).toBe('removed');

    const exemptRent = decideResidentAccess({
      tenantStatus: 'active',
      rent: rentHold,
      ruleOn: true,
      vitaEyeComplete: false,
      exemptionActive: true,
      name: 'Amit',
    });
    expect(exemptRent.access).toBe('hold');
    expect(exemptRent.hold_flags.rent).toBe(false);
    expect(exemptRent.hold_flags.vita_eye).toBe(true);

    const ownerOverride = decideResidentAccess({
      tenantStatus: 'active',
      rent: rentClear,
      ruleOn: true,
      vitaEyeComplete: false,
      vitaEyeOverride: true,
      name: 'Amit',
    });
    expect(ownerOverride.access).toBe('open');
  });

  test('toggle eligibility requires both a gate reader and Vita Eye', () => {
    const gold = { plan: 'gold', plan_status: 'active' };
    const silver = { plan: 'silver', plan_status: 'active' };
    const { entitlementsOf } = require('../services/ownerPlan');
    expect(Boolean(entitlementsOf(gold).vita_eye)).toBe(true);
    expect(Boolean(entitlementsOf(silver).vita_eye)).toBe(false);
    expect(enableBlockReason({ can_enable: false, gate: false, vita_eye: false })).toMatch(/eSSL reader and an active Vita Eye/i);
    expect(enableBlockReason({ can_enable: false, gate: false, vita_eye: true })).toMatch(/eSSL reader/i);
    expect(enableBlockReason({ can_enable: false, gate: true, vita_eye: false })).toMatch(/Vita Eye \(Gold\)/i);
    expect(enableBlockReason({ can_enable: true, gate: true, vita_eye: true })).toBeNull();
  });

  test('audit actions cover rule toggles, Vita Eye holds, and releases', () => {
    const source = require('fs').readFileSync(require('path').join(__dirname, '../services/vitaEyeGate.js'), 'utf8');
    expect(source).toMatch(/GATE_VITA_EYE_RULE_ENABLED/);
    expect(source).toMatch(/GATE_VITA_EYE_RULE_DISABLED/);
    expect(source).toMatch(/GATE_VITA_EYE_HOLD/);
    expect(source).toMatch(/GATE_VITA_EYE_RELEASE/);
    expect(source).toMatch(/GATE_VITA_EYE_RULE_LAPSED/);
  });
});
