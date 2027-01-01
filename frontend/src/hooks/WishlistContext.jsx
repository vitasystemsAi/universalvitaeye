/**
 * BIC-022 — one wishlist fetch for the public shell (search + listing + account).
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useSnackbar } from 'notistack';
import useAuth from './useAuth';
import { ROLES } from '../utils/constants';
import { isSettled, optimistic } from '../utils/optimistic';
import api, { extractData, getErrorMessage } from '../services/api';

const WishlistContext = createContext(null);

export const WishlistProvider = ({ children }) => {
  const { isAuthenticated, user } = useAuth();
  const { enqueueSnackbar } = useSnackbar();
  const isSeeker = isAuthenticated && user?.role === ROLES.SEEKER;
  const [ids, setIds] = useState(() => new Set());
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!isSeeker) {
      setIds(new Set());
      setItems([]);
      return;
    }
    setLoading(true);
    try {
      const { data } = await api.get('/wishlists');
      const pack = extractData(data) || {};
      setItems(pack.items || []);
      const savedKeys = pack.keys?.length ? pack.keys : (pack.hostel_ids || []);
      setIds(new Set(savedKeys.map((id) => String(id))));
    } catch {
      setIds(new Set());
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [isSeeker]);

  useEffect(() => { refresh(); }, [refresh]);

  const isSaved = useCallback((hostelId) => ids.has(String(hostelId)), [ids]);

  const toggle = useCallback(async (hostelIdOrCode, { currentlySaved, aliases = [] } = {}) => {
    if (!isSeeker) return { ok: false, needLogin: true };
    const key = hostelIdOrCode;
    const saved = currentlySaved != null ? currentlySaved : ids.has(String(key));
    const dropKey = (next, value) => {
      if (value != null && value !== '') next.delete(String(value));
    };
    // The heart changes on the click. Only the keys this click changed are put back if it fails.
    const names = [key, ...aliases].filter((value) => value != null && value !== '').map(String);
    const addNames = (list) => setIds((prev) => new Set([...prev, ...list]));
    const dropNames = (list) => setIds((prev) => {
      const next = new Set(prev);
      list.forEach((value) => next.delete(value));
      return next;
    });
    try {
      if (saved) {
        const had = names.filter((value) => ids.has(value));
        const { data } = await optimistic({
          key: 'wishlist',
          apply: () => dropNames(names),
          send: () => api.delete(`/wishlists/${encodeURIComponent(key)}`),
          undo: () => addNames(had),
        });
        const pack = extractData(data);
        setIds((prev) => {
          const next = new Set(prev);
          dropKey(next, key);
          dropKey(next, pack?.hostel_id);
          dropKey(next, pack?.listing_key);
          dropKey(next, pack?.code);
          return next;
        });
        setItems((prev) => prev.filter((row) => String(row.id) !== String(key) && String(row.code || '') !== String(key)));
        enqueueSnackbar('Removed from saved', { variant: 'info' });
        return { ok: true, saved: false };
      }
      const body = /^\d+$/.test(String(key))
        ? { hostel_id: Number(key) }
        : { code: String(key) };
      const { data } = await optimistic({
        key: 'wishlist',
        apply: () => addNames([String(key)]),
        send: () => api.post('/wishlists', body),
        undo: () => dropNames([String(key)]),
      });
      if (!isSettled('wishlist')) return { ok: true, saved: true };
      const pack = extractData(data);
      setIds((prev) => {
        const next = new Set(prev);
        next.add(String(pack?.listing_key || pack?.code || key));
        if (pack?.hostel_id) next.add(String(pack.hostel_id));
        return next;
      });
      enqueueSnackbar('Saved', { variant: 'success' });
      await refresh();
      return { ok: true, saved: true };
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
      return { ok: false, error: getErrorMessage(err) };
    }
  }, [enqueueSnackbar, ids, isSeeker, refresh]);

  const value = useMemo(() => ({
    isSeeker,
    loading,
    items,
    ids,
    isSaved,
    toggle,
    refresh,
  }), [ids, isSaved, isSeeker, items, loading, refresh, toggle]);

  return (
    <WishlistContext.Provider value={value}>
      {children}
    </WishlistContext.Provider>
  );
};

const useWishlist = () => {
  const ctx = useContext(WishlistContext);
  if (!ctx) {
    return {
      isSeeker: false,
      loading: false,
      items: [],
      ids: new Set(),
      isSaved: () => false,
      toggle: async () => ({ ok: false, needLogin: true }),
      refresh: async () => {},
    };
  }
  return ctx;
};

export default useWishlist;
