const REDACT_KEY = /pass|secret|token|authorization|cookie|otp|pin|aadhaar|pan|cvv|card|key/i;

const sanitizeValue = (value, depth = 0) => {
  if (depth > 3) return '[truncated]';
  if (value == null) return value;
  if (typeof value === 'string') return value.length > 500 ? `${value.slice(0, 500)}...` : value;
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => sanitizeValue(item, depth + 1));
  const out = {};
  for (const [key, val] of Object.entries(value)) {
    out[key] = REDACT_KEY.test(key) ? '[REDACTED]' : sanitizeValue(val, depth + 1);
  }
  return out;
};

const safeJson = (value, maxLen = 4000) => {
  if (value == null) return null;
  try {
    const serialized = JSON.stringify(sanitizeValue(value));
    if (!serialized || serialized === '{}' || serialized === '[]') return null;
    return serialized.length > maxLen ? `${serialized.slice(0, maxLen)}...` : serialized;
  } catch {
    return null;
  }
};

const clip = (val, max) => {
  if (val == null || val === '') return null;
  return String(val).slice(0, max);
};

const ALLOWED_LEVELS = new Set(['fatal', 'error', 'warn', 'info']);
const ALLOWED_SOURCES = new Set(['backend', 'frontend']);
const RECENT_WARNINGS = new Map();
const WARN_DEDUPE_MS = 10 * 60 * 1000;

/**
 * Persists an application log row asynchronously.
 * Never throws so logging cannot crash or slow down user requests.
 */
const recordAppLog = (entry = {}) => {
  if (process.env.NODE_ENV === 'test') return;
  const level = ALLOWED_LEVELS.has(entry.level) ? entry.level : 'error';
  const source = ALLOWED_SOURCES.has(entry.source) ? entry.source : 'backend';
  if (level === 'warn') {
    const key = `${entry.error_name || ''}:${entry.message || ''}`.slice(0, 240);
    const now = Date.now();
    const last = RECENT_WARNINGS.get(key) || 0;
    if (now - last < WARN_DEDUPE_MS) return;
    RECENT_WARNINGS.set(key, now);
  }
  const statusCode = Number(entry.status_code);
  const payload = {
    level,
    source,
    method: clip(entry.method, 12),
    url: clip(entry.url, 500),
    status_code: Number.isInteger(statusCode) && statusCode >= 100 && statusCode <= 599 ? statusCode : null,
    error_name: clip(entry.error_name, 120),
    message: String(entry.message || 'Unknown error').slice(0, 4000),
    stack: clip(entry.stack, 32000),
    request_payload: typeof entry.request_payload === 'string'
      ? entry.request_payload.slice(0, 4000)
      : safeJson(entry.request_payload),
    user_id: Number.isInteger(Number(entry.user_id)) && Number(entry.user_id) > 0 ? Number(entry.user_id) : null,
    user_email: clip(entry.user_email, 160),
    user_role: clip(entry.user_role, 32),
    hostel_id: Number.isInteger(Number(entry.hostel_id)) && Number(entry.hostel_id) > 0 ? Number(entry.hostel_id) : null,
    ip_address: clip(entry.ip_address, 64),
    user_agent: clip(entry.user_agent, 300),
    metadata: typeof entry.metadata === 'string'
      ? entry.metadata.slice(0, 4000)
      : safeJson(entry.metadata),
  };

  setImmediate(() => {
    try {
      const { ApplicationLog } = require('../models');
      if (!ApplicationLog) return;
      ApplicationLog.create(payload).catch(() => {});
    } catch {
      // Never throw from background logging
    }
  });
};

module.exports = { recordAppLog, sanitizeValue, safeJson };
