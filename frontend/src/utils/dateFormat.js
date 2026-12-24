import dayjs from 'dayjs';
import customParseFormat from 'dayjs/plugin/customParseFormat';

dayjs.extend(customParseFormat);

export const DATE_DISPLAY = 'DD/MM/YYYY';

export const todayIso = () => {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};

export const isCompleteIso = (value) => {
  const iso = String(value || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const parsed = dayjs(iso, 'YYYY-MM-DD', true);
  return parsed.isValid() && parsed.format('YYYY-MM-DD') === iso;
};

export const isoToDisplay = (value) => {
  if (!isCompleteIso(value)) return '';
  return dayjs(String(value).slice(0, 10)).format(DATE_DISPLAY);
};

export const displayToIso = (text) => {
  const parsed = dayjs(String(text || '').trim(), DATE_DISPLAY, true);
  return parsed.isValid() ? parsed.format('YYYY-MM-DD') : '';
};

export const maskDateInput = (raw) => {
  const trimmed = String(raw ?? '').trim();
  const iso = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
  const digits = trimmed.replace(/\D/g, '').slice(0, 8);
  let out = digits.slice(0, 2);
  if (digits.length > 2) out += `/${digits.slice(2, 4)}`;
  if (digits.length > 4) out += `/${digits.slice(4, 8)}`;
  return out;
};

export const dateInputRules = ({ required } = {}) => ({
  ...(required ? { required: required === true ? 'Required' : required } : {}),
  validate: (value) => {
    if (value === undefined || value === null || value === '') return true;
    return isCompleteIso(value) || 'Use dd/mm/yyyy';
  },
});
