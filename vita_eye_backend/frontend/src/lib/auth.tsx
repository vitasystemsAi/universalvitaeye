'use client';

import { usePathname, useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ApiError, SESSION_EXPIRED_EVENT, api } from './api';
import { unregisterNativePush } from './push';
import type { CurrentUser, FeatureKey, Permission } from './types';

interface AuthState {
  user: CurrentUser | null;
  loading: boolean;
  /** The session could not be checked because the server is unreachable; it is being retried. */
  unreachable: boolean;
  can: (...perms: Permission[]) => boolean;
  /** Whether the platform enabled this feature for the user's organization. */
  hasFeature: (feature: FeatureKey) => boolean;
  reload: () => Promise<void>;
  logout: () => Promise<void>;
}

/** No answer, or a temporary one: says nothing about whether the session is still valid. */
function isTemporary(err: unknown): boolean {
  return !(err instanceof ApiError) || err.status === 0 || err.status === 429 || err.status >= 500;
}

const RETRY_MS = 4000;

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [unreachable, setUnreachable] = useState(false);
  const signedIn = useRef(false);
  const retryTimer = useRef<number | undefined>(undefined);
  const router = useRouter();
  const pathname = usePathname();

  const toLogin = useCallback(() => {
    const next = pathname && pathname !== '/' ? `?next=${encodeURIComponent(pathname)}` : '';
    router.replace(`/login${next}`);
  }, [pathname, router]);

  const reload = useCallback(async () => {
    try {
      const { data } = await api.get<{ user: CurrentUser }>('/auth/me');
      signedIn.current = true;
      setUser(data.user);
    } catch (err) {
      if (isTemporary(err)) {
        // Keep whoever is signed in; on startup keep checking instead of asking for the password.
        if (!signedIn.current) {
          setUnreachable(true);
          window.clearTimeout(retryTimer.current);
          retryTimer.current = window.setTimeout(() => void reload(), RETRY_MS);
        }
        return;
      }
      signedIn.current = false;
      setUser(null);
      toLogin();
    }
    setUnreachable(false);
    setLoading(false);
  }, [toLogin]);

  useEffect(() => {
    void reload();
    return () => window.clearTimeout(retryTimer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onExpired = () => {
      signedIn.current = false;
      setUser(null);
      toLogin();
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, [toLogin]);

  const logout = useCallback(async () => {
    const impersonated = Boolean(user?.impersonatedBy);
    try {
      // Stop push alerts on this phone for the account that is signing out (APK only; no-op in browsers).
      if (!impersonated) await unregisterNativePush();
      await api.post('/auth/logout', {}, { noRefresh: true });
    } finally {
      signedIn.current = false;
      setUser(null);
      router.replace(impersonated ? '/platform/clients' : '/login');
    }
  }, [router, user?.impersonatedBy]);

  const value = useMemo<AuthState>(() => {
    const perms = new Set(user?.permissions ?? []);
    const features = new Set(user?.features ?? []);
    return { user, loading, unreachable, reload, logout, can: (...p) => p.every((x) => perms.has(x)), hasFeature: (f) => features.has(f) };
  }, [user, loading, unreachable, reload, logout]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
