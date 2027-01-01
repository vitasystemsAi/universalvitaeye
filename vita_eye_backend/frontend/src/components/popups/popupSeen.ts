/**
 * Which popups this person has already closed on this device.
 * "once" popups stay closed. "every_login" popups come back after the next sign-in, and with a daily
 * limit they stop for the day once it is reached. Someone who never signs out gets those once a day.
 */

export interface SeenPopup {
  id: number;
  version: number;
  frequency: string;
  timesPerDay: number | null;
}

const LOGIN_KEY = 'vita.popups.login';
const KEEP = 60;
/** Popup, the sign-in it was last closed in, that day, and how many times it was closed that day. */
type SeenRow = [key: string, login: string, day?: string, count?: number];
const today = () => new Date().toDateString();
const seenKey = (userId: string | number) => `vita.popups.seen.${userId}`;
const popupKey = (popup: SeenPopup) => `${popup.id}:${popup.version}`;

/** Used when the browser blocks storage, so a closed popup does not return while the page stays open. */
const memory = new Map<string, string>();

const read = (key: string): string | null => {
  try {
    return window.localStorage.getItem(key) ?? memory.get(key) ?? null;
  } catch {
    return memory.get(key) ?? null;
  }
};

const write = (key: string, value: string) => {
  memory.set(key, value);
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* storage unavailable; memory still has it */
  }
};

const readSeen = (userId: string | number): SeenRow[] => {
  try {
    const rows = JSON.parse(read(seenKey(userId)) || '[]');
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
};

/** Call when somebody signs in. */
export const startPopupLogin = () => write(LOGIN_KEY, String(Date.now()));

export const isPopupSeen = (userId: string | number, popup: SeenPopup) => {
  const row = readSeen(userId).find(([key]) => key === popupKey(popup));
  if (!row) return false;
  if (popup.frequency !== 'every_login') return true;
  const [, login, day, count = 1] = row;
  const sameLogin = login === (read(LOGIN_KEY) ?? '');
  if (!popup.timesPerDay) return sameLogin;
  return day === today() && (sameLogin || count >= popup.timesPerDay);
};

export const markPopupSeen = (userId: string | number, popup: SeenPopup) => {
  const rows = readSeen(userId);
  const before = rows.find(([key]) => key === popupKey(popup));
  const count = before?.[2] === today() ? (before[3] ?? 1) + 1 : 1;
  const row: SeenRow = [popupKey(popup), read(LOGIN_KEY) ?? '', today(), count];
  write(seenKey(userId), JSON.stringify([...rows.filter((r) => r !== before), row].slice(-KEEP)));
};
