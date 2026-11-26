const raw = require('../data/india-districts.json');

const cleanState = (name) => String(name || '').replace(/\s*\((UT|NCT)\)\s*/gi, '').replace(/\s+/g, ' ').trim();

const DISTRICT_BY_STATE = new Map();
for (const row of raw.states || []) {
  const state = cleanState(row.state);
  if (!state) continue;
  DISTRICT_BY_STATE.set(state, [...(row.districts || [])].sort((a, b) => a.localeCompare(b)));
}
if (!DISTRICT_BY_STATE.has('Andaman and Nicobar Islands')) {
  DISTRICT_BY_STATE.set('Andaman and Nicobar Islands', ['Nicobar', 'North and Middle Andaman', 'South Andaman']);
}
if (!DISTRICT_BY_STATE.has('Ladakh')) {
  DISTRICT_BY_STATE.set('Ladakh', ['Kargil', 'Leh']);
}

const INDIAN_STATES = [...DISTRICT_BY_STATE.keys()].sort((a, b) => a.localeCompare(b));

const fold = (value) => String(value || '').trim().toLowerCase().replace(/&/g, 'and').replace(/[^a-z]/g, '');

const matchState = (name) => {
  const needle = fold(name);
  if (!needle) return '';
  return INDIAN_STATES.find((state) => fold(state) === needle)
    || INDIAN_STATES.find((state) => fold(state).startsWith(needle) || needle.startsWith(fold(state)))
    || '';
};

const matchDistrict = (state, district) => {
  const list = DISTRICT_BY_STATE.get(state) || [];
  const needle = fold(district);
  if (!needle) return '';
  return list.find((item) => fold(item) === needle)
    || list.find((item) => fold(item).startsWith(needle) || needle.startsWith(fold(item)))
    || String(district || '').trim();
};

const citiesForState = async (state) => {
  const matched = matchState(state);
  return matched ? (DISTRICT_BY_STATE.get(matched) || []) : [];
};

const useful = (value) => {
  const text = String(value || '').trim();
  if (!text || text.toUpperCase() === 'NA') return '';
  return text;
};

const placeFromPincode = async (pin) => {
  const code = String(pin || '').trim();
  if (!/^\d{6}$/.test(code)) return null;
  const response = await fetch(`https://api.postalpincode.in/pincode/${code}`);
  const body = await response.json();
  const offices = body?.[0]?.Status === 'Success' ? (body[0].PostOffice || []) : [];
  if (!offices.length) return null;
  const state = matchState(offices[0].State);
  const city = matchDistrict(state, offices[0].District);
  const areas = [...new Set(offices.map((office) => useful(office.Name)).filter(Boolean))];
  return { state, city, areas };
};

module.exports = { INDIAN_STATES, matchState, citiesForState, placeFromPincode };
