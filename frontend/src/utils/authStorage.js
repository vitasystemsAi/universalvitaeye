import { STORAGE_KEYS } from './constants';
import { startPopupLogin } from '../components/popups/popupSeen';

const storages = [localStorage, sessionStorage];

const isRemembered = () => localStorage.getItem(STORAGE_KEYS.REMEMBER_ME) === 'true';

const getActiveStorage = () => {
  if (localStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN)) return localStorage;
  if (sessionStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN)) return sessionStorage;
  return isRemembered() ? localStorage : sessionStorage;
};

export const authStorage = {
  isRemembered,
  getRememberMePreference: () => localStorage.getItem(STORAGE_KEYS.REMEMBER_ME) === 'true',

  getAccessToken: () =>
    localStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN)
    || sessionStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN),

  getRefreshToken: () =>
    localStorage.getItem(STORAGE_KEYS.REFRESH_TOKEN)
    || sessionStorage.getItem(STORAGE_KEYS.REFRESH_TOKEN),

  getUser: () => {
    const raw =
      localStorage.getItem(STORAGE_KEYS.USER)
      || sessionStorage.getItem(STORAGE_KEYS.USER);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  },

  setAuth: ({ accessToken, refreshToken, user, rememberMe, demo = false }) => {
    localStorage.setItem(STORAGE_KEYS.LAST_ACTIVITY, String(Date.now()));
    localStorage.removeItem(STORAGE_KEYS.SESSION_ENDED);
    localStorage.removeItem(STORAGE_KEYS.STAFF_DEVICE);
    startPopupLogin();
    if (demo) localStorage.setItem(STORAGE_KEYS.DEMO_LOGIN, '1');
    else localStorage.removeItem(STORAGE_KEYS.DEMO_LOGIN);

    const storage = rememberMe ? localStorage : sessionStorage;
    const other = rememberMe ? sessionStorage : localStorage;

    localStorage.setItem(STORAGE_KEYS.REMEMBER_ME, rememberMe ? 'true' : 'false');

    storage.setItem(STORAGE_KEYS.ACCESS_TOKEN, accessToken);
    storage.setItem(STORAGE_KEYS.REFRESH_TOKEN, refreshToken);
    storage.setItem(STORAGE_KEYS.USER, JSON.stringify(user));

    other.removeItem(STORAGE_KEYS.ACCESS_TOKEN);
    other.removeItem(STORAGE_KEYS.REFRESH_TOKEN);
    other.removeItem(STORAGE_KEYS.USER);

    if (rememberMe && user?.email) {
      localStorage.setItem(STORAGE_KEYS.SAVED_EMAIL, user.email);
    } else {
      localStorage.removeItem(STORAGE_KEYS.SAVED_EMAIL);
    }
  },

  setAccessToken: (token) => {
    getActiveStorage().setItem(STORAGE_KEYS.ACCESS_TOKEN, token);
  },

  setUser: (user) => {
    getActiveStorage().setItem(STORAGE_KEYS.USER, JSON.stringify(user));
  },

  clearAuth: () => {
    storages.forEach((storage) => {
      storage.removeItem(STORAGE_KEYS.ACCESS_TOKEN);
      storage.removeItem(STORAGE_KEYS.REFRESH_TOKEN);
      storage.removeItem(STORAGE_KEYS.USER);
    });
  },

  isDemoLogin: () => localStorage.getItem(STORAGE_KEYS.DEMO_LOGIN) === '1',

  /** Kept after sign-out, so opening the site again on this device goes to the staff sign-in page. */
  markStaffDevice: () => localStorage.setItem(STORAGE_KEYS.STAFF_DEVICE, '1'),
  isStaffDevice: () => localStorage.getItem(STORAGE_KEYS.STAFF_DEVICE) === '1',
  /** Someone chose "Main page" on the sign-in screen, so show them the public site again. */
  forgetStaffDevice: () => {
    localStorage.removeItem(STORAGE_KEYS.STAFF_DEVICE);
    localStorage.removeItem(STORAGE_KEYS.SESSION_ENDED);
  },

  /** Stored so it survives the reload to the sign-in page, which shows the message once and clears it. */
  markSessionEnded: () => localStorage.setItem(STORAGE_KEYS.SESSION_ENDED, '1'),
  hasSessionEnded: () => localStorage.getItem(STORAGE_KEYS.SESSION_ENDED) === '1',
  clearSessionEnded: () => localStorage.removeItem(STORAGE_KEYS.SESSION_ENDED),

  getSavedEmail: () => localStorage.getItem(STORAGE_KEYS.SAVED_EMAIL) || '',
};

export default authStorage;
