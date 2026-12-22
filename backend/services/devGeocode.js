/**
 * Development geocoder for PGs that have an area but no building coordinate.
 * Nominatim / OpenStreetMap. One request per second, results cached on disk.
 * Does not write to RDS. Pins are the area, not the front door.
 */
const fs = require('fs');
const path = require('path');

const CACHE_PATH = path.join(__dirname, '..', 'tmp', 'nominatim-cache.json');
const MIN_GAP_MS = 1100;

let lastCallAt = 0;
let chain = Promise.resolve();

const readCache = () => {
  try {
    return JSON.parse(fs.readFileSync(CACHE_PATH, 'utf8'));
  } catch {
    return {};
  }
};

const writeCache = (cache) => {
  fs.mkdirSync(path.dirname(CACHE_PATH), { recursive: true });
  fs.writeFileSync(CACHE_PATH, JSON.stringify(cache));
};

const placeQuery = (card) => [card.area, card.city, card.state || 'Telangana', 'India']
  .map((part) => String(part || '').trim())
  .filter(Boolean)
  .join(', ');

const lookup = (query) => {
  const run = chain.then(async () => {
    const cache = readCache();
    if (Object.prototype.hasOwnProperty.call(cache, query)) return cache[query];
    const wait = MIN_GAP_MS - (Date.now() - lastCallAt);
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    lastCallAt = Date.now();
    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.searchParams.set('q', query);
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('limit', '1');
    url.searchParams.set('countrycodes', 'in');
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'VitaStay-dev/1.0 (local research map)',
        'Accept-Language': 'en',
      },
    });
    if (!res.ok) return null;
    const rows = await res.json();
    const hit = rows?.[0];
    const point = hit && Number.isFinite(Number(hit.lat)) && Number.isFinite(Number(hit.lon))
      ? { latitude: Number(hit.lat), longitude: Number(hit.lon) }
      : null;
    cache[query] = point;
    writeCache(cache);
    return point;
  });
  chain = run.catch(() => null);
  return run;
};

const attachApproxCoords = async (cards) => {
  const pending = new Map();
  cards.forEach((card) => {
    if (Number.isFinite(card.latitude) && Number.isFinite(card.longitude)) return;
    const query = placeQuery(card);
    if (!query || pending.has(query)) return;
    pending.set(query, lookup(query));
  });
  const points = new Map();
  for (const [query, job] of pending) {
    try {
      points.set(query, await job);
    } catch {
      points.set(query, null);
    }
  }
  return cards.map((card) => {
    if (Number.isFinite(card.latitude) && Number.isFinite(card.longitude)) return card;
    const point = points.get(placeQuery(card));
    if (!point) return card;
    return { ...card, latitude: point.latitude, longitude: point.longitude, approx: true };
  });
};

const { Op } = require('sequelize');
const { Hostel } = require('../models');

const applySavedCoordinates = async (cards, codeOf = (card) => card.code) => {
  const codes = [...new Set(cards.map((card) => String(codeOf(card) || '').trim()).filter(Boolean))];
  if (!codes.length) return cards;
  const rows = await Hostel.findAll({
    where: { code: { [Op.in]: codes } },
    attributes: ['code', 'latitude', 'longitude'],
  });
  const saved = new Map();
  rows.forEach((row) => {
    const latitude = Number(row.latitude);
    const longitude = Number(row.longitude);
    if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
      saved.set(String(row.code).toUpperCase(), { latitude, longitude });
    }
  });
  return cards.map((card) => {
    const hit = saved.get(String(codeOf(card) || '').toUpperCase());
    if (!hit) return card;
    return { ...card, latitude: hit.latitude, longitude: hit.longitude, approx: false };
  });
};

module.exports = { attachApproxCoords, lookup, applySavedCoordinates };
