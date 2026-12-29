import axios from 'axios';
import authStorage from './authStorage';
import { STORAGE_KEYS } from './constants';

/** Owner and staff logins end after this long without a click, key press, touch or scroll. */
export const IDLE_LIMIT_MS = 30 * 60 * 1000;

const STAFF_ROLES = ['super_admin', 'owner', 'supervisor', 'staff'];
const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';

/** Residents and guests keep their login, and so does the public demo. */
export const isStaffSession = (user) => STAFF_ROLES.includes(user?.role) && !authStorage.isDemoLogin();

export const noteActivity = () => localStorage.setItem(STORAGE_KEYS.LAST_ACTIVITY, String(Date.now()));

// The time is shared by every tab, so working in one tab keeps the others signed in. It is a clock time
// and not a countdown, so a sleeping laptop or a closed browser still counts as unused.
export const isIdleExpired = () => {
  const last = Number(localStorage.getItem(STORAGE_KEYS.LAST_ACTIVITY));
  return last > 0 && Date.now() - last >= IDLE_LIMIT_MS;
};

/** Cancels the login on the server too. The access token may already be out of date, so renew it once. */
const revoke = async (accessToken, refreshToken) => {
  if (!refreshToken) return;
  const send = (token) => axios.post(`${API_BASE_URL}/auth/logout`, { refreshToken }, {
    headers: { Authorization: `Bearer ${token}` },
  });
  try {
    await send(accessToken);
  } catch (err) {
    if (err.response?.status !== 401) return;
    const { data } = await axios.post(`${API_BASE_URL}/auth/refresh`, { refreshToken });
    await send(data.data.accessToken);
  }
};

/** Signs this device out at once, even when the server cannot be reached. */
export const endIdleSession = () => {
  const accessToken = authStorage.getAccessToken();
  const refreshToken = authStorage.getRefreshToken();
  authStorage.clearAuth();
  authStorage.markSessionEnded();
  revoke(accessToken, refreshToken).catch(() => {});
};
