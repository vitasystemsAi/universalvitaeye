const RECENT = new Map();
const DEDUPE_MS = 15000;
const MAX_PER_MINUTE = 10;
let sentTimestamps = [];

const getApiBase = () => {
  const raw = import.meta.env.VITE_API_URL || '/api';
  return raw.replace(/\/$/, '');
};

const getCurrentUser = () => {
  try {
    const raw = localStorage.getItem('vitastay_user');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export const reportClientError = (payload = {}) => {
  try {
    const message = String(payload.message || '').trim();
    if (!message || message.includes('/client-logs')) return;
    const key = `${payload.error_name || ''}:${message}:${payload.url || ''}`.slice(0, 240);
    const now = Date.now();
    if (RECENT.has(key) && now - RECENT.get(key) < DEDUPE_MS) return;
    sentTimestamps = sentTimestamps.filter((ts) => now - ts < 60000);
    if (sentTimestamps.length >= MAX_PER_MINUTE) return;
    RECENT.set(key, now);
    sentTimestamps.push(now);

    const user = getCurrentUser();
    const body = JSON.stringify({
      level: payload.level || 'error',
      method: payload.method || 'UI',
      url: payload.url || window.location.pathname + window.location.search,
      status_code: payload.status_code || null,
      error_name: payload.error_name || 'ClientError',
      message: message.slice(0, 2000),
      stack: payload.stack ? String(payload.stack).slice(0, 12000) : null,
      user_id: user?.id || null,
      user_email: user?.email || null,
      user_role: user?.role || null,
      metadata: payload.metadata || null,
    });

    fetch(`${getApiBase()}/client-logs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Never throw from client error reporter
  }
};

export const installClientErrorLogger = () => {
  if (typeof window === 'undefined' || window.__vitaClientLoggerInstalled) return;
  window.__vitaClientLoggerInstalled = true;

  window.addEventListener('error', (event) => {
    const msg = event?.message || event?.error?.message;
    if (!msg || msg === 'Script error.') return;
    reportClientError({
      level: 'error',
      error_name: event?.error?.name || 'WindowError',
      message: msg,
      stack: event?.error?.stack || `${event.filename || ''}:${event.lineno || 0}:${event.colno || 0}`,
      metadata: {
        filename: event.filename || null,
        lineno: event.lineno || null,
        colno: event.colno || null,
      },
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event?.reason;
    const message = typeof reason === 'string' ? reason : reason?.message;
    if (!message) return;
    reportClientError({
      level: 'error',
      error_name: reason?.name || 'UnhandledPromiseRejection',
      message,
      stack: reason?.stack || null,
    });
  });
};
