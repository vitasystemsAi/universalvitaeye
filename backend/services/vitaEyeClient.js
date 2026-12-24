/**
 * Outgoing Vita Eye HTTP client.
 * Controllers should call this instead of fetch so URL, secret, timeout, and retries stay in one place.
 */
const { AuditLog } = require('../models');

const DEFAULT_TIMEOUT_MS = 8000;
const DEFAULT_RETRIES = 2;
const RETRY_STATUSES = new Set([502, 503, 504]);
const lastSyncByKey = new Map();

const clientError = (statusCode, message, code) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  err.errors = { code, reason: code };
  return err;
};

const eyeBaseUrl = () => String(process.env.VITA_EYE_URL || process.env.VITA_EYE_API_URL || '')
  .trim()
  .replace(/\/$/, '');

const eyeSecret = () => String(process.env.VITA_LINK_SECRET || '').trim();

const configStatus = () => {
  const url = eyeBaseUrl();
  const secret = eyeSecret();
  return {
    url,
    urlConfigured: Boolean(url),
    secretConfigured: Boolean(secret),
  };
};

const assertConfigured = () => {
  const status = configStatus();
  if (!status.urlConfigured) {
    throw clientError(503, 'Set VITA_EYE_URL to the Vita Eye API before calling Vita Eye.', 'vita_eye_url_missing');
  }
  if (!status.secretConfigured) {
    throw clientError(503, 'Set VITA_LINK_SECRET to the same value on Vita Stay and Vita Eye.', 'link_not_configured');
  }
  return status;
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const transientNetwork = (err) => {
  const code = String(err?.cause?.code || err?.code || '');
  const name = String(err?.name || '');
  const message = String(err?.message || '');
  return name === 'AbortError'
    || name === 'TimeoutError'
    || /fetch failed|network|socket|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN/i.test(`${code} ${message}`);
};

const remoteEnvelope = (body) => {
  const nested = body?.error && typeof body.error === 'object' ? body.error : null;
  const details = nested?.details || body?.details || body?.detail || {};
  return {
    message: body?.message
      || nested?.message
      || (typeof body?.error === 'string' ? body.error : '')
      || (typeof body?.detail === 'string' ? body.detail : '')
      || details?.message
      || '',
    code: nested?.code || body?.code || details?.code || '',
    reasons: body?.reasons || nested?.reasons || details?.reasons || body?.errors?.reasons || null,
  };
};

const mapHttpFailure = (status, body) => {
  const remote = remoteEnvelope(body);
  if (status === 401 || status === 403) {
    return clientError(
      status,
      remote.message || 'Vita Eye rejected the link key. VITA_LINK_SECRET must match on both apps.',
      'link_secret_mismatch',
    );
  }
  if (status === 422) {
    const reasons = remote.reasons;
    const message = remote.message
      || (Array.isArray(reasons) && reasons.length ? reasons.join(', ') : '')
      || 'Vita Eye rejected the face or data.';
    const err = clientError(422, message, remote.code || 'vita_eye_rejected');
    if (reasons) err.errors.reasons = reasons;
    return err;
  }
  if (status === 503 || status === 502 || status === 504) {
    return clientError(503, remote.message || 'Vita Eye is unreachable.', 'vita_eye_unreachable');
  }
  return clientError(status >= 400 ? status : 502, remote.message || 'Vita Eye could not complete this request.', 'vita_eye_error');
};

const headersOf = (extra = {}) => {
  const secret = eyeSecret();
  return {
    Accept: 'application/json',
    ...(secret ? { 'X-Vita-Link-Key': secret, Authorization: `Bearer ${secret}` } : {}),
    ...extra,
  };
};

async function request(path, options = {}) {
  const { url } = assertConfigured();
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : DEFAULT_TIMEOUT_MS;
  const retries = Number.isInteger(options.retries) ? options.retries : DEFAULT_RETRIES;
  const method = String(options.method || 'GET').toUpperCase();
  const target = `${url}${path.startsWith('/') ? path : `/${path}`}`;
  let lastError = null;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(target, {
        method,
        headers: headersOf(options.headers),
        body: options.body,
        signal: controller.signal,
      });
      const text = await response.text();
      let body = null;
      if (text) {
        try { body = JSON.parse(text); } catch { body = { message: text.slice(0, 200) }; }
      }
      if (response.ok) {
        return { status: response.status, body, headers: response.headers };
      }
      if (RETRY_STATUSES.has(response.status) && attempt < retries) {
        lastError = mapHttpFailure(response.status, body);
        await sleep(200 * (2 ** attempt));
        continue;
      }
      throw mapHttpFailure(response.status, body);
    } catch (err) {
      if (err.statusCode) throw err;
      lastError = clientError(503, 'Vita Eye did not respond. Check that it is running and VITA_EYE_URL is correct.', 'vita_eye_unreachable');
      if (!transientNetwork(err) || attempt >= retries) throw lastError;
      await sleep(200 * (2 ** attempt));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError || clientError(503, 'Vita Eye is unreachable.', 'vita_eye_unreachable');
}

const syncKey = (hostel) => String(hostel?.id || hostel?.eye_link_code || '');

const forgetLinkCode = (code) => {
  if (code) lastSyncByKey.delete(String(code));
};

const noteSuccessfulSync = (hostelOrKey, at = new Date()) => {
  const key = typeof hostelOrKey === 'object' ? syncKey(hostelOrKey) : String(hostelOrKey || '');
  if (!key) return;
  lastSyncByKey.set(key, at.toISOString());
  if (hostelOrKey?.eye_link_code) lastSyncByKey.set(String(hostelOrKey.eye_link_code), at.toISOString());
  if (hostelOrKey?.id) lastSyncByKey.set(String(hostelOrKey.id), at.toISOString());
};

const lastSyncFromMemory = (hostel) => lastSyncByKey.get(String(hostel?.id || ''))
  || lastSyncByKey.get(String(hostel?.eye_link_code || ''))
  || null;

async function lastSuccessfulSyncAt(hostel) {
  const memory = lastSyncFromMemory(hostel);
  try {
    const rows = await AuditLog.findAll({
      where: { action: 'VITA_EYE_LINK' },
      order: [['id', 'DESC']],
      limit: 200,
      attributes: ['new_values', 'createdAt'],
    });
    const code = String(hostel?.eye_link_code || '');
    const hostelId = String(hostel?.id || '');
    const hit = rows.find((row) => {
      const values = row.new_values || {};
      const status = Number(values.status);
      if (status !== 200 && status !== 304) return false;
      const path = String(values.path || '');
      return (code && (values.hostelCode === code || path.includes(`/${code}`)))
        || (hostelId && String(values.hostelId || '') === hostelId);
    });
    const auditAt = hit?.createdAt || hit?.created_at || null;
    const auditIso = auditAt ? new Date(auditAt).toISOString() : null;
    if (memory && auditIso) return memory > auditIso ? memory : auditIso;
    return memory || auditIso;
  } catch {
    return memory;
  }
}

async function ping() {
  const started = Date.now();
  const result = await request('/api/v1/link/health', { timeoutMs: 5000, retries: 1 });
  return {
    latencyMs: Date.now() - started,
    status: result.body?.data?.status || result.body?.status || 'ok',
    body: result.body,
  };
}

async function health(hostel) {
  const config = configStatus();
  const lastSync = hostel ? await lastSuccessfulSyncAt(hostel) : lastSyncFromMemory(hostel);
  const failConfig = (message, code, extra) => {
    const err = clientError(503, message, code);
    err.lastSuccessfulSyncAt = lastSync;
    err.health = {
      ok: false,
      urlConfigured: config.urlConfigured,
      secretConfigured: config.secretConfigured,
      reachable: false,
      secretAccepted: false,
      latencyMs: null,
      lastSuccessfulSyncAt: lastSync,
      checkedAt: new Date().toISOString(),
      ...extra,
    };
    throw err;
  };
  if (!config.urlConfigured) {
    failConfig('Set VITA_EYE_URL to the Vita Eye API before calling Vita Eye.', 'vita_eye_url_missing');
  }
  if (!config.secretConfigured) {
    failConfig('Set VITA_LINK_SECRET to the same value on Vita Stay and Vita Eye.', 'link_not_configured');
  }
  try {
    const pinged = await ping();
    noteSuccessfulSync(hostel);
    return {
      ok: true,
      urlConfigured: true,
      secretConfigured: true,
      reachable: true,
      secretAccepted: true,
      latencyMs: pinged.latencyMs,
      lastSuccessfulSyncAt: lastSyncFromMemory(hostel) || lastSync,
      checkedAt: new Date().toISOString(),
      vitaEye: { status: pinged.status },
    };
  } catch (err) {
    err.lastSuccessfulSyncAt = lastSync;
    err.health = {
      ok: false,
      urlConfigured: true,
      secretConfigured: true,
      reachable: err.code !== 'vita_eye_unreachable',
      secretAccepted: err.code !== 'link_secret_mismatch',
      latencyMs: null,
      lastSuccessfulSyncAt: lastSync,
      checkedAt: new Date().toISOString(),
    };
    throw err;
  }
}

module.exports = {
  clientError,
  configStatus,
  assertConfigured,
  request,
  ping,
  health,
  noteSuccessfulSync,
  forgetLinkCode,
  lastSuccessfulSyncAt,
  mapHttpFailure,
};
