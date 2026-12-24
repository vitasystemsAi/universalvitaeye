const dayjs = require('dayjs');
const { rentStanding, userCommand, parseAttlog, GATE_GRACE_DAYS, OPEN_TZ, HOLD_TZ } = require('../services/gateRules');
const { commandSlot, isManualHoldReason } = require('../services/gateSync');
const { tenantStanding, standingsByMobile, mobileDigits } = require('../services/eyeStanding');

const invoice = (due, status, total, paid) => ({
  status,
  due_date: due,
  total_amount: total,
  paid_amount: paid,
});

describe('eSSL gate rent rule', () => {
  const due = '2026-11-05';

  test('the due date and the next 3 days stay open', () => {
    expect(GATE_GRACE_DAYS).toBe(3);
    expect(rentStanding([invoice(due, 'pending', 8000, 0)], '2026-11-05').state).toBe('grace');
    const last = rentStanding([invoice(due, 'pending', 8000, 0)], '2026-11-08');
    expect(last.state).toBe('grace');
    expect(last.payBy).toBe('2026-11-08');
  });

  test('the day after the grace puts an unpaid balance on hold', () => {
    const standing = rentStanding([invoice(due, 'partial', 8000, 1000)], '2026-11-09');
    expect(standing.state).toBe('hold');
    expect(standing.owing).toBe(7000);
  });

  test('a paid or future invoice does not close the gate', () => {
    expect(rentStanding([invoice(due, 'paid', 8000, 8000)], '2026-11-20').state).toBe('clear');
    expect(rentStanding([invoice('2026-12-05', 'pending', 8000, 0)], '2026-11-20').state).toBe('clear');
    expect(rentStanding([invoice(due, 'cancelled', 8000, 0)], '2026-11-20').state).toBe('clear');
  });

  test('an older unpaid invoice holds even when a newer one is still in grace', () => {
    const standing = rentStanding([
      invoice('2026-10-05', 'overdue', 8000, 0),
      invoice(due, 'pending', 8000, 0),
    ], '2026-11-06');
    expect(standing.state).toBe('hold');
    expect(standing.due).toBe('2026-10-05');
  });

  test('the reader command keeps the face and only removes door time', () => {
    const open = userCommand('01001', 'Amit\tPatel', 'open');
    expect(open).toContain(`PIN=1001`);
    expect(open).toContain('Name=Amit Patel');
    expect(open).toContain(`TZ=${OPEN_TZ}`);
    const hold = userCommand('1001', 'Amit', 'hold');
    expect(hold).toContain('Grp=0');
    expect(hold).toContain(`TZ=${HOLD_TZ}`);
    expect(hold.startsWith('DATA UPDATE USERINFO')).toBe(true);
    expect(hold).toContain('DATA DELETE userauthorize Pin=1001');
    expect(userCommand('1001', 'Amit', 'removed')).toBe('DATA DELETE USERINFO PIN=1001');
  });

  test('attendance lines become pins', () => {
    expect(parseAttlog('1001\t2026-11-09 08:01:00\t0\t15\n\n1002\t2026-11-09 08:02:00')).toEqual([
      { pin: '1001', time: '2026-11-09 08:01:00' },
      { pin: '1002', time: '2026-11-09 08:02:00' },
    ]);
  });

  test('dayjs is the clock the grace uses', () => {
    expect(dayjs('2026-11-09').isValid()).toBe(true);
  });

  test('commandSlot separates USERINFO and userauthorize pairs cleanly', () => {
    expect(commandSlot('DATA UPDATE USERINFO PIN=1001\tName=Amit\tPri=0\tPasswd=\tCard=\tGrp=0\tTZ=0000000000000000\tVerify=-1')).toBe('userinfo');
    expect(commandSlot('DATA DELETE USERINFO PIN=1001')).toBe('userinfo');
    expect(commandSlot('DATA DELETE userauthorize Pin=1001')).toBe('userauthorize');
    expect(commandSlot('DATA UPDATE userauthorize Pin=1001\tAuthorizeTimezoneId=1\tAuthorizeDoorId=1')).toBe('userauthorize');
  });

  test('isManualHoldReason preserves custom manual holds and ignores automatic rent holds', () => {
    expect(isManualHoldReason('Manually restricted by management')).toBe(true);
    expect(isManualHoldReason('Pending discipline review')).toBe(true);
    expect(isManualHoldReason('Rent due 2026-11-05 is unpaid after the 3-day grace')).toBe(false);
    expect(isManualHoldReason('Vita Eye 5-face enrollment required before gate access')).toBe(false);
    expect(isManualHoldReason('Deleted on the reader')).toBe(false);
    expect(isManualHoldReason('Removed from the gate')).toBe(false);
    expect(isManualHoldReason(null)).toBe(false);
  });

  test('Vita Eye standing prioritizes SUSPENDED over ACTIVE for the same 10-digit mobile', () => {
    expect(mobileDigits('+91 98765-43210')).toBe('9876543210');
    const held = tenantStanding('active', [{ access: 'hold', hold_reason: 'Rent due 2026-11-05 is unpaid after the 3-day grace' }]);
    expect(held.status).toBe('SUSPENDED');
    const merged = standingsByMobile([
      { mobile: '9876543210', status: 'ACTIVE', reason: null },
      { mobile: '9876543210', status: 'SUSPENDED', reason: 'Unpaid' },
    ]);
    expect(merged).toEqual([{ mobile: '9876543210', status: 'SUSPENDED', reason: 'Unpaid' }]);
  });
});
