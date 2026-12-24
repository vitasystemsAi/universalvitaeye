const CAPACITY_ERROR = 'Capacity must be at least 1 bed';

const parseHostelCapacity = (value, { fallback } = {}) => {
  if (value === undefined || value === null || value === '') {
    if (fallback != null) return { capacity: fallback };
    return { error: CAPACITY_ERROR };
  }
  const capacity = Number(value);
  if (!Number.isInteger(capacity) || capacity < 1) {
    return { error: CAPACITY_ERROR };
  }
  return { capacity };
};

module.exports = { CAPACITY_ERROR, parseHostelCapacity };
