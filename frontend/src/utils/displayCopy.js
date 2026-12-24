const leftoverQa = (value) => {
  const text = String(value || '').trim().toLowerCase();
  if (!text) return false;
  if (text === 'finished the testing') return true;
  if (/^test(\s+test)*$/.test(text)) return true;
  if (text.includes('make test')) return true;
  return false;
};

export const planStatusLabel = (status) => {
  const map = {
    active: 'Active',
    comp: 'Complimentary',
    grace: 'Grace',
    lapsed: 'Lapsed',
    pending: 'Pending',
    cancelled: 'Cancelled',
  };
  if (!status) return '—';
  return map[status] || String(status).replace(/_/g, ' ');
};

export const visibleNote = (notes) => {
  const text = String(notes || '').trim();
  if (!text || leftoverQa(text)) return '';
  return text;
};

export const visibleOverrideReason = (reason) => {
  const text = String(reason || '').trim();
  if (!text || leftoverQa(text)) return '';
  return text;
};

export const loginIpLabel = (ip) => {
  const value = String(ip || '').trim();
  if (!value) return 'Unknown location';
  const mapped = value.startsWith('::ffff:') ? value.slice(7) : value;
  if (
    value === '::1'
    || mapped === '127.0.0.1'
    || mapped === 'localhost'
    || mapped.startsWith('10.')
    || mapped.startsWith('192.168.')
    || /^172\.(1[6-9]|2\d|3[0-1])\./.test(mapped)
  ) {
    return 'This device';
  }
  return value;
};

export const rateOf = (value, noun) => (value == null ? '' : `${value}% of ${noun}`);
