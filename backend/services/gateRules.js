const dayjs = require('dayjs');

/** Same window as the rent late fee: the due date itself, then 3 more days. */
const GATE_GRACE_DAYS = 3;
const OPEN_TZ = '0000000100000000';
/**
 * TZ is four 4-digit parts. The first says whose schedule applies: 0000 follows the group's, which is
 * open all day, and 0001 uses the person's own. A hold therefore needs 0001 and a schedule that is shut.
 */
const CLOSED_ZONE_ID = 9;
const HOLD_TZ = `0001${String(CLOSED_ZONE_ID).padStart(4, '0')}00000000`;
/** The end is before the start on every day, which readers treat as closed all day. */
const closedZoneCommand = () => `DATA UPDATE AccTimeZone UID=${CLOSED_ZONE_ID}\t${
  ['Sun', 'Mon', 'Tues', 'Wed', 'Thurs', 'Fri', 'Sat'].map((day) => `${day}Start=2359\t${day}End=0000`).join('\t')}`;

const owingOf = (row) => {
  const owing = Math.round(((Number(row.total_amount) || 0) - (Number(row.paid_amount) || 0)) * 100) / 100;
  return owing > 0 ? owing : 0;
};

/**
 * clear: nothing owed for a due date that has arrived.
 * grace: owed, and today is on the due date or within the next 3 days.
 * hold: owed, and today is after that. The gate must stay shut.
 */
const rentStanding = (invoices, today = new Date()) => {
  const day = dayjs(today).startOf('day');
  let grace = null;
  let hold = null;
  for (const row of invoices || []) {
    if (!row || row.status === 'cancelled' || row.status === 'paid') continue;
    const owing = owingOf(row);
    if (owing <= 0) continue;
    const due = dayjs(row.due_date).startOf('day');
    if (!due.isValid()) continue;
    const lastOpenDay = due.add(GATE_GRACE_DAYS, 'day');
    if (day.isAfter(lastOpenDay)) {
      if (!hold || due.isBefore(hold.due)) hold = { due, owing };
    } else if (!day.isBefore(due)) {
      if (!grace || due.isBefore(grace.due)) grace = { due, payBy: lastOpenDay, owing };
    }
  }
  if (hold) {
    return { state: 'hold', due: hold.due.format('YYYY-MM-DD'), owing: hold.owing, payBy: null };
  }
  if (grace) {
    return {
      state: 'grace',
      due: grace.due.format('YYYY-MM-DD'),
      owing: grace.owing,
      payBy: grace.payBy.format('YYYY-MM-DD'),
    };
  }
  return { state: 'clear', due: null, owing: 0, payBy: null };
};

const deviceName = (value) => {
  const cleaned = String(value || '')
    .replace(/[\t\r\n]+/g, ' ')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24);
  return cleaned || 'Resident';
};

const normalizePin = (value) => {
  const digits = String(value || '').trim();
  if (!/^\d{1,9}$/.test(digits)) return '';
  return String(Number(digits));
};

/**
 * This reader is an access panel. USERINFO timezone alone still opens the door.
 * Hold deletes the door permission and keeps the face. Open puts door 1 back.
 */
const userCommands = (pin, name, access) => {
  const id = normalizePin(pin);
  if (!id) return [];
  if (access === 'removed') return [`DATA DELETE USERINFO PIN=${id}`];
  const tz = access === 'hold' ? HOLD_TZ : OPEN_TZ;
  const group = access === 'hold' ? 0 : 1;
  const user = `DATA UPDATE USERINFO PIN=${id}\tName=${deviceName(name)}\tPri=0\tPasswd=\tCard=\tGrp=${group}\tTZ=${tz}\tVerify=-1`;
  const door = access === 'hold'
    ? `DATA DELETE userauthorize Pin=${id}`
    : `DATA UPDATE userauthorize Pin=${id}\tAuthorizeTimezoneId=1\tAuthorizeDoorId=1`;
  return [user, door];
};

const userCommand = (pin, name, access) => userCommands(pin, name, access).join('\n');

const parseAttlog = (body) => String(body || '')
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter(Boolean)
  .map((line) => {
    const pinField = line.match(/(?:^|\t)(?:PIN|Pin|pin)=([0-9]+)/);
    const timeField = line.match(/(?:^|\t)(?:DateTime|Time|time)=([^ \t]+(?: [0-9:]+)?)/);
    if (pinField) {
      return { pin: normalizePin(pinField[1]), time: String(timeField?.[1] || '').trim() };
    }
    const tabbed = line.split('\t');
    if (tabbed.length > 1) {
      return { pin: normalizePin(tabbed[0]), time: String(tabbed[1] || '').trim() };
    }
    const spaced = line.match(/^(\d{1,9})\s+(\d{4}-\d{2}-\d{2}[ T][0-9:]{4,8})/);
    if (spaced) return { pin: normalizePin(spaced[1]), time: spaced[2].trim() };
    return { pin: '', time: '' };
  })
  .filter((row) => row.pin);

module.exports = {
  GATE_GRACE_DAYS,
  OPEN_TZ,
  HOLD_TZ,
  closedZoneCommand,
  rentStanding,
  deviceName,
  normalizePin,
  userCommand,
  userCommands,
  parseAttlog,
};
