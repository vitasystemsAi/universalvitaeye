import { PRESETS } from './popupPresets';

/** Shared by the popup editor: what is being typed, and how it becomes the saved message. */

const pad = (n) => String(n).padStart(2, '0');

/** The format a date and time box needs, in the admin's own time. */
export const toLocalInput = (value) => {
  if (!value) return '';
  const d = new Date(value);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export const MAX_DAYS = 365;
const DEFAULT_DAYS = 3;

/** The start day counts as day 1, and the message stays until the end of the last day. No start = today. */
export const endAfterDays = (startsAt, days) => {
  const d = startsAt ? new Date(startsAt) : new Date();
  d.setDate(d.getDate() + days - 1);
  d.setHours(23, 59, 0, 0);
  return toLocalInput(d);
};

/** How many calendar days the message is on screen. null = no end date, or an end before the start. */
export const daysShown = (startsAt, endsAt) => {
  if (!endsAt) return null;
  const dayOf = (value) => {
    const d = value ? new Date(value) : new Date();
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400_000;
  };
  const days = dayOf(endsAt) - dayOf(startsAt) + 1;
  return days > 0 ? days : null;
};

export const fromPreset = (preset = PRESETS[0]) => ({
  template: preset.template,
  title: preset.title,
  message: preset.message,
  buttonLabel: preset.buttonLabel,
  design: { ...preset.design },
  buttonUrl: '',
  frequency: 'once',
  timesPerDay: 1,
  image: null,
  startsAt: '',
  endsAt: endAfterDays('', DEFAULT_DAYS),
  showAgain: false,
});

/** A copy starts fresh: the old dates would already be over. */
export const fromRow = (row, copy = false) => ({
  template: row.template,
  title: row.title,
  message: row.message,
  buttonLabel: row.buttonLabel,
  design: { ...row.design },
  buttonUrl: row.buttonUrl ?? '',
  frequency: row.frequency,
  timesPerDay: row.timesPerDay,
  image: undefined,
  startsAt: copy ? '' : toLocalInput(row.startsAt),
  endsAt: copy ? endAfterDays('', DEFAULT_DAYS) : toLocalInput(row.endsAt),
  showAgain: false,
});

export const MAX_TIMES = 20;

/** Empty or 0 in the box means no limit. */
export const readTimes = (value) => (Number(value) >= 1 ? Math.min(MAX_TIMES, Math.floor(Number(value))) : null);

export const frequencyLabel = (row) => {
  if (row.frequency === 'once') return 'Once for each person';
  if (!row.timesPerDay) return 'Every login';
  return row.timesPerDay === 1 ? 'Once a day' : `Up to ${row.timesPerDay} times a day`;
};

export const toPayload = (form, isActive) => ({
  ...form,
  isActive,
  startsAt: form.startsAt ? new Date(form.startsAt).toISOString() : null,
  endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : null,
});

export const popupState = (row) => {
  if (!row.isActive) return 'draft';
  if (row.endsAt && new Date(row.endsAt) <= new Date()) return 'ended';
  if (row.startsAt && new Date(row.startsAt) > new Date()) return 'scheduled';
  return 'showing';
};
