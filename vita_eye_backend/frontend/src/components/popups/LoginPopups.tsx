'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { PopupDialog } from './PopupPoster';
import type { PopupContent } from './popupPresets';
import { isPopupSeen, markPopupSeen } from './popupSeen';

interface ActivePopup extends PopupContent {
  id: number;
  buttonUrl: string | null;
  frequency: 'once' | 'every_login';
  timesPerDay: number | null;
  version: number;
  hasImage: boolean;
  image?: string | null;
}

/** People who stay signed in also get a new message, within a few minutes. */
const CHECK_EVERY_MS = 5 * 60_000;

/** Shows the platform's popup messages, one after the other, after sign-in. */
export function LoginPopups() {
  const { user } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [queue, setQueue] = useState<ActivePopup[]>([]);
  const busy = useRef(false);
  const userId = user?.id;

  const check = useCallback(async () => {
    if (!userId || busy.current || document.hidden) return;
    busy.current = true;
    try {
      const { data } = await api.get<ActivePopup[]>('/login-popups/active');
      const fresh = await Promise.all(
        data
          .filter((popup) => !isPopupSeen(userId, popup))
          .map(async (popup) => {
            if (!popup.hasImage) return popup;
            // Without its picture the message still shows, with the drawing of its template.
            const image = await api.get<{ image: string }>(`/login-popups/${popup.id}/image`).then((r) => r.data.image, () => null);
            return { ...popup, image };
          }),
      );
      setQueue((showing) => (showing.length ? showing : fresh));
    } catch {
      /* A greeting is never worth an error message; the next check tries again. */
    } finally {
      busy.current = false;
    }
  }, [userId]);

  useEffect(() => {
    void check();
    const timer = window.setInterval(() => void check(), CHECK_EVERY_MS);
    return () => {
      window.clearInterval(timer);
      setQueue([]);
    };
  }, [check]);

  const popup = queue[0];
  // Never cover the live cameras. The message waits until the person opens another page.
  if (!popup || !userId || pathname.startsWith('/monitoring')) return null;

  const close = () => {
    markPopupSeen(userId, popup);
    setQueue((rows) => rows.slice(1));
  };
  const act = () => {
    close();
    if (!popup.buttonUrl) return;
    if (popup.buttonUrl.startsWith('/')) router.push(popup.buttonUrl);
    else window.open(popup.buttonUrl, '_blank', 'noopener');
  };
  return <PopupDialog key={`${popup.id}-${popup.version}`} popup={popup} image={popup.image} onAction={act} onClose={close} />;
}
