'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { useAuth } from '@/lib/auth';
import { initNativePushHandlers, isNativeApp, registerNativePush } from '@/lib/push';

/**
 * Inside the Android APK only: registers this phone for push alerts after sign-in and opens the
 * detection when the user taps a notification. Renders nothing; does nothing in a normal browser.
 */
export function NativePushBridge() {
  const { user } = useAuth();
  const router = useRouter();
  const registeredFor = useRef<string | null>(null);

  useEffect(() => {
    if (!isNativeApp()) return;
    void initNativePushHandlers({
      onOpen: (eventId) => router.push(eventId ? `/events/${eventId}` : '/alerts'),
    });
  }, [router]);

  useEffect(() => {
    if (!isNativeApp() || !user?.id || user.impersonatedBy) return;
    if (registeredFor.current === user.id) return;
    registeredFor.current = user.id;
    void registerNativePush(false);
  }, [user?.id, user?.impersonatedBy]);

  return null;
}
