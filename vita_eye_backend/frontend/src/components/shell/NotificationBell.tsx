'use client';

import { Bell, CheckCheck } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/components/ui/cn';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage } from '@/lib/api';
import { fmtRelative } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useSocketEvent } from '@/lib/socket';
import type { AppNotification } from '@/lib/types';

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // Two lists, so suspended people are always on top and neither kind can push the other out of view.
  const suspended = useApi<AppNotification[]>('/notifications', { pageSize: 4, kind: 'SUSPENDED' });
  const others = useApi<AppNotification[]>('/notifications', { pageSize: 6, kind: 'NOT_SUSPENDED' });
  const { raw } = others;
  const data = [...(suspended.data ?? []), ...(others.data ?? [])];
  const setData = (change: (list: AppNotification[]) => AppNotification[]) => {
    suspended.setData((prev) => change(prev ?? []));
    others.setData((prev) => change(prev ?? []));
  };
  const reload = () => Promise.all([suspended.reload(), others.reload()]);
  const [unread, setUnread] = useState(0);
  const notify = useToast();

  useEffect(() => {
    if (typeof raw?.unread === 'number') setUnread(raw.unread);
  }, [raw]);

  useSocketEvent<AppNotification>('notification:new', (n) => {
    const [list, size] = n.kind === 'SUSPENDED' ? [suspended, 4] as const : [others, 6] as const;
    list.setData((prev) => [n, ...(prev ?? [])].slice(0, size));
    setUnread((u) => u + 1);
  });

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  async function markAll() {
    const ids = new Set(data.filter((n) => !n.readAt).map((n) => n.id));
    const count = unread;
    const now = new Date().toISOString();
    setUnread(0);
    setData((prev) => prev.map((n) => (n.readAt ? n : { ...n, readAt: now })));
    try {
      await api.post('/notifications/read-all');
      void reload();
    } catch (err) {
      setUnread((u) => u + count);
      setData((prev) => prev.map((n) => (ids.has(n.id) ? { ...n, readAt: null } : n)));
      notify('error', 'Could not mark as read', errorMessage(err));
    }
  }

  async function markOne(n: AppNotification) {
    if (n.readAt) return;
    const show = (readAt: string | null) => setData((prev) => prev.map((x) => (x.id === n.id ? { ...x, readAt } : x)));
    setUnread((u) => Math.max(0, u - 1));
    show(new Date().toISOString());
    try {
      await api.post(`/notifications/${n.id}/read`);
    } catch {
      setUnread((u) => u + 1);
      show(null);
    }
  }

  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((o) => !o)} className="relative rounded-lg p-2 text-ink-300 hover:bg-ink-800 hover:text-ink-100" aria-label={`Notifications (${unread} unread)`} aria-expanded={open}>
        <Bell className="h-5 w-5" />
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">{unread > 99 ? '99+' : unread}</span>
        )}
      </button>
      {open && (
        <div className="fixed inset-x-4 top-16 z-50 overflow-hidden sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:mt-2 sm:w-96 rounded-xl border border-ink-700 bg-ink-900 shadow-2xl">
          <div className="flex items-center justify-between border-b border-ink-700/70 px-4 py-3">
            <p className="text-sm font-semibold">Notifications</p>
            <button onClick={() => void markAll()} className="inline-flex items-center gap-1 text-xs text-brand-400 hover:text-brand-300" disabled={!unread}>
              <CheckCheck className="h-3.5 w-3.5" /> Mark all read
            </button>
          </div>
          <ul className="max-h-[70vh] divide-y divide-ink-800 overflow-y-auto">
            {data.length === 0 && <li className="px-4 py-8 text-center text-sm text-ink-400">No notifications yet</li>}
            {data.map((n, i) => (
              <li key={n.id}>
                {Boolean(suspended.data?.length) && (i === 0 || i === suspended.data?.length) && (
                  <p className={cn('px-4 pt-3 pb-1 text-[11px] font-semibold uppercase', i === 0 ? 'text-red-300' : 'text-ink-400')}>{i === 0 ? 'Suspended people' : 'Other alerts'}</p>
                )}
                <Link
                  href={n.eventId ? `/events/${n.eventId}` : '/notifications'}
                  onClick={() => {
                    void markOne(n);
                    setOpen(false);
                  }}
                  className={cn('block px-4 py-3 hover:bg-ink-800', !n.readAt && 'bg-brand-500/5', n.kind === 'SUSPENDED' && 'border-l-4 border-red-500', n.kind === 'SUSPENDED' && !n.readAt && 'bg-red-500/10')}
                >
                  <div className="flex items-start gap-2">
                    {!n.readAt && <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', n.kind === 'SUSPENDED' ? 'bg-red-500' : 'bg-brand-400')} />}
                    <div className="min-w-0">
                      <p className={cn('truncate text-sm font-medium', n.kind === 'SUSPENDED' ? 'text-red-300' : 'text-ink-100')}>{n.title}</p>
                      <p className="line-clamp-2 text-xs text-ink-300">{n.message}</p>
                      <p className="mt-1 text-[11px] text-ink-400">{fmtRelative(n.createdAt)}</p>
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
          <Link href="/notifications" onClick={() => setOpen(false)} className="block border-t border-ink-700/70 px-4 py-2.5 text-center text-xs text-brand-400 hover:bg-ink-800">
            Open notification center
          </Link>
        </div>
      )}
    </div>
  );
}
