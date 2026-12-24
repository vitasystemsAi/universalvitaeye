import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';

const PREFIX = 'vitastay:view:';

const getActiveUserKey = () => {
  try {
    const raw = localStorage.getItem('vitastay_user');
    if (!raw) return 'anon';
    const user = JSON.parse(raw);
    return user?.id ? `${user.role || 'u'}_${user.id}` : 'anon';
  } catch {
    return 'anon';
  }
};

export const storageKeyFor = (pathname, key, userKey = getActiveUserKey()) => (
  `${PREFIX}${userKey}:${pathname}:${key}`
);

export const readPersisted = (storageKey, fallback) => {
  try {
    const raw = sessionStorage.getItem(storageKey);
    if (raw === null) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
};

export const writePersisted = (storageKey, value) => {
  try {
    if (value === undefined) {
      sessionStorage.removeItem(storageKey);
    } else {
      sessionStorage.setItem(storageKey, JSON.stringify(value));
    }
  } catch {
    // Storage unavailable (private mode / quota)
  }
};

export const clearPersistedForPath = (pathname, userKey = getActiveUserKey()) => {
  try {
    const prefix = `${PREFIX}${userKey}:${pathname}:`;
    const keys = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith(prefix)) keys.push(k);
    }
    keys.forEach((k) => sessionStorage.removeItem(k));
  } catch {
    // Ignore
  }
};

/**
 * Drop-in replacement for useState that persists per (logged-in user, route pathname, key)
 * in sessionStorage so filters, search, sort, tab, and pagination survive navigating to a
 * detail page and returning via browser Back, in-app Back, sidebar link, or refresh.
 */
export function usePersistentState(key, initialValue, customScope = null) {
  const location = useLocation();
  const scope = customScope || location.pathname;
  const fullKey = storageKeyFor(scope, key);
  const keyRef = useRef(fullKey);

  const [value, setValue] = useState(() => {
    const fallback = typeof initialValue === 'function' ? initialValue() : initialValue;
    return readPersisted(fullKey, fallback);
  });

  useEffect(() => {
    if (keyRef.current !== fullKey) {
      keyRef.current = fullKey;
      const fallback = typeof initialValue === 'function' ? initialValue() : initialValue;
      setValue(readPersisted(fullKey, fallback));
    }
  }, [fullKey, initialValue]);

  const setPersisted = useCallback((nextOrFn) => {
    setValue((prev) => {
      const next = typeof nextOrFn === 'function' ? nextOrFn(prev) : nextOrFn;
      writePersisted(keyRef.current, next);
      return next;
    });
  }, []);

  return [value, setPersisted];
}

export default usePersistentState;
