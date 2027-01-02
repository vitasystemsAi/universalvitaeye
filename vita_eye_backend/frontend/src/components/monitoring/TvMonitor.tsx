'use client';

import { Camera as CameraIcon, ChevronLeft, ChevronRight, Clock3, Expand, ImageOff, LayoutGrid, LogOut, Maximize2, Minimize2, Play, RectangleHorizontal, ScanFace, Square, WifiOff } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertSoundToggle } from '@/components/AlertSoundToggle';
import { EventTypeBadge } from '@/components/badges';
import { EvidenceTile, useEvidenceImages, useSceneImage, type ImageState } from '@/components/events/EvidenceThumbnails';
import { Picture } from '@/components/monitoring/CameraWall';
import { cn } from '@/components/ui/cn';
import { ConfirmDialog, ErrorBanner, LoadingBlock, Modal } from '@/components/ui/primitives';
import { useToast } from '@/components/ui/toast';
import { playAlert } from '@/lib/alertSound';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDateTime, fmtRelative, fmtTime, friendlyCameraError } from '@/lib/format';
import { useApi, useInterval } from '@/lib/hooks';
import { useMonitor } from '@/lib/monitor';
import { useSocket, useSocketEvent } from '@/lib/socket';
import { splitEvenly } from '@/lib/tvLayout';
import { isLocalCamera, type Camera, type CameraStatus, type EventSummary, type FacesToday, type FaceToday } from '@/lib/types';

const GAP = 8;
/** Cameras take three quarters of the screen, faces one quarter. */
const CAMERA_SHARE = 0.75;
const FACES_SHOWN = 24;
const CAMERA_SYNC_MS = 30_000;
const FACE_SYNC_MS = 60_000;
const AFTER_EVENT_SYNC_MS = 2_500;
const HIGHLIGHT_MS = 12_000;
/** A picture older than this is called out, so a frozen camera never passes for a live one. */
const STALE_MS = 15_000;
const OFFLINE_NOTICE_MS = 5_000;
/** Nobody may be near the TV to close an enlarged photo. */
const VIEWER_CLOSE_MS = 60_000;
/** The top bar leaves the screen to the cameras after this long without mouse, touch or keys. */
const BAR_HIDE_MS = 5_000;
/** Long enough before the sign-out that somebody passes the screen in time. */
const SIGN_OUT_NOTICE_MS = 24 * 3600_000;

interface Prefs {
  /** all: equal boxes that fill the camera area · single: one camera only. */
  mode: 'all' | 'single';
  /** Crop each picture so it fills its box, instead of showing all of it. */
  fill: boolean;
  focusId: string | null;
  /** Hidden rather than chosen cameras, so a camera added later shows up by itself. */
  hidden: string[];
  includeUncertain: boolean;
}

const DEFAULT_PREFS: Prefs = { mode: 'all', fill: false, focusId: null, hidden: [], includeUncertain: false };

/** Remembered on this screen per account, so the TV comes back the same after a restart. */
function usePrefs(userId: string | undefined) {
  const key = `vita.tv.${userId ?? 'anon'}`;
  const [prefs, setPrefs] = useState<Prefs>(() => {
    try {
      const p = JSON.parse(localStorage.getItem(key) ?? '{}') as Partial<Prefs>;
      return {
        mode: p.mode === 'single' ? 'single' : 'all',
        fill: p.fill === true,
        focusId: typeof p.focusId === 'string' ? p.focusId : null,
        hidden: Array.isArray(p.hidden) ? p.hidden.filter((id) => typeof id === 'string') : [],
        includeUncertain: p.includeUncertain === true,
      };
    } catch {
      return DEFAULT_PREFS;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(prefs));
    } catch {
      /* private mode */
    }
  }, [key, prefs]);
  const update = useCallback((change: Partial<Prefs>) => setPrefs((prev) => ({ ...prev, ...change })), []);
  return [prefs, update] as const;
}

/** Stops the TV or computer from sleeping while this page is open. Ignored where unsupported. */
function useKeepAwake() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let closed = false;
    const request = async () => {
      if (document.visibilityState !== 'visible' || !navigator.wakeLock) return;
      try {
        const next = await navigator.wakeLock.request('screen');
        if (closed) void next.release();
        else lock = next;
      } catch {
        /* refused, for example on low battery */
      }
    };
    void request();
    document.addEventListener('visibilitychange', request);
    return () => {
      closed = true;
      document.removeEventListener('visibilitychange', request);
      void lock?.release().catch(() => undefined);
    };
  }, []);
}

function useSize() {
  const [node, ref] = useState<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);
  return { ref, ...size };
}

/** True while somebody is using the mouse, touch or keyboard, and for a moment after. */
function useInUse(ms: number) {
  const [inUse, setInUse] = useState(true);
  useEffect(() => {
    let timer: number;
    let x = -1;
    let y = -1;
    const wake = () => {
      setInUse(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setInUse(false), ms);
    };
    const onMove = (e: PointerEvent) => {
      // A finger is handled by the click below: the bar coming back mid-tap would move the target away.
      if (e.pointerType === 'touch') return;
      // Browsers repeat the last position when the layout moves under a resting mouse.
      if (e.clientX === x && e.clientY === y) return;
      x = e.clientX;
      y = e.clientY;
      wake();
    };
    wake();
    window.addEventListener('pointermove', onMove);
    window.addEventListener('click', wake);
    window.addEventListener('keydown', wake);
    window.addEventListener('wheel', wake, { passive: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('click', wake);
      window.removeEventListener('keydown', wake);
      window.removeEventListener('wheel', wake);
    };
  }, [ms]);
  return inUse;
}

/** The card for a live event: the same person's card moved on, or a new one. */
function withSighting(items: FaceToday[], e: EventSummary & { faceKey?: string | null }): FaceToday[] {
  if (items.some((x) => x.recentSightings.some((s) => s.id === e.id))) return items;
  const before = e.faceKey ? items.find((x) => x.faceKey === e.faceKey) : undefined;
  const sighting = { id: e.id, at: e.eventTimestamp, cameraName: e.camera?.name ?? null };
  const card: FaceToday = {
    ...e,
    beingChecked: before?.beingChecked ?? false,
    sightings: (before?.sightings ?? 0) + 1,
    firstSeenAt: before?.firstSeenAt ?? e.eventTimestamp,
    recentSightings: [sighting, ...(before?.recentSightings ?? [])],
  };
  return [card, ...items.filter((x) => x !== before)].slice(0, FACES_SHOWN);
}

function startOfToday(): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useInterval(() => setNow(new Date()), 1000);
  return (
    <time className="hidden text-right leading-tight tabular-nums md:block" dateTime={now.toISOString()}>
      <span className="block text-base font-semibold text-ink-100">{now.toLocaleTimeString()}</span>
      <span className="block text-xs text-ink-300">{now.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
    </time>
  );
}

const CONTROL = 'inline-flex h-9 items-center gap-1.5 rounded-lg border border-ink-600 bg-ink-800 px-3 text-xs text-ink-100 transition hover:bg-ink-700';

function Segment({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn('inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs transition', active ? 'bg-ink-600 font-medium text-white' : 'text-ink-300 hover:text-ink-100')}
    >
      {children}
    </button>
  );
}

function CameraMenu({ cameras, hidden, open, setOpen, onChange }: { cameras: Camera[]; hidden: string[]; open: boolean; setOpen: (open: boolean) => void; onChange: (hidden: string[]) => void }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, setOpen]);
  const shown = cameras.filter((c) => !hidden.includes(c.id)).length;
  return (
    <div className="relative" ref={root}>
      <button type="button" className={CONTROL} aria-expanded={open} onClick={() => setOpen(!open)}>
        <CameraIcon className="h-4 w-4" /> Cameras {shown}/{cameras.length}
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-72 max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-xl border border-ink-700 bg-ink-900 shadow-2xl">
          <div className="flex items-center justify-between border-b border-ink-800 px-3 py-2.5 text-xs">
            <span className="text-ink-300">Cameras on this screen</span>
            {hidden.length > 0 && (
              <button type="button" className="text-brand-300 hover:text-brand-200" onClick={() => onChange([])}>
                Show all
              </button>
            )}
          </div>
          <ul className="max-h-80 overflow-y-auto p-1">
            {cameras.map((c) => (
              <li key={c.id}>
                <label className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-2 hover:bg-ink-800">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-blue-500"
                    checked={!hidden.includes(c.id)}
                    onChange={() => onChange(hidden.includes(c.id) ? hidden.filter((id) => id !== c.id) : [...hidden, c.id])}
                  />
                  <span className="min-w-0">
                    <span className="block truncate text-sm text-ink-100">{c.cameraName}</span>
                    <span className="block truncate text-xs text-ink-400">{c.location}</span>
                  </span>
                </label>
              </li>
            ))}
            {cameras.length === 0 && <li className="px-2 py-3 text-xs text-ink-300">This account has no cameras to show.</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

function CameraTile({
  camera,
  alerting,
  fill,
  single,
  canStart,
  starting,
  onStart,
  onToggleSingle,
}: {
  camera: Camera;
  alerting: boolean;
  fill: boolean;
  single: boolean;
  canStart: boolean;
  starting: boolean;
  onStart: () => void;
  onToggleSingle: () => void;
}) {
  const monitor = useMonitor();
  const local = isLocalCamera(camera.cameraType);
  const mine = local && monitor.session?.cameraId === camera.id;
  const on = camera.monitoringEnabled || mine;
  const lastFrame = useRef<number | null>(null);
  const since = useRef(Date.now());
  const [picture, setPicture] = useState<'waiting' | 'live' | 'stale'>('waiting');
  const onFrame = useCallback(() => {
    lastFrame.current = Date.now();
    setPicture('live');
  }, []);
  useEffect(() => {
    lastFrame.current = null;
    since.current = Date.now();
    setPicture('waiting');
  }, [on]);
  useInterval(() => {
    if (Date.now() - (lastFrame.current ?? since.current) > STALE_MS) setPicture('stale');
  }, on && !mine ? 2000 : null);

  const live = mine ? monitor.status === 'running' : on && picture === 'live';
  const problem = camera.lastError && camera.status !== 'ONLINE' ? friendlyCameraError(camera.lastError) : null;
  let message: string | null = null;
  if (!on) message = 'Monitoring is off for this camera';
  else if (!mine && !camera.withinSchedule) message = picture === 'live' ? null : 'Outside its monitoring schedule';
  else if (!mine && picture === 'waiting') message = 'Connecting to the camera…';
  else if (!mine && picture === 'stale') message = lastFrame.current ? `No new picture since ${fmtTime(new Date(lastFrame.current))}` : 'No picture from this camera';

  const actionLabel = single ? 'Show all cameras' : `Show only ${camera.cameraName}`;
  const ActionIcon = single ? LayoutGrid : RectangleHorizontal;

  return (
    <div className={cn('relative aspect-video min-h-0 overflow-hidden rounded-lg bg-black ring-1 ring-ink-700 transition-shadow min-[900px]:aspect-auto', alerting && 'ring-4 ring-red-500')}>
      <div className="absolute inset-0">
        <Picture camera={camera} onFrame={onFrame} cover={fill} />
        {message && (
          <div className={cn('absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 pb-10 text-center', picture === 'stale' && lastFrame.current ? 'bg-black/75' : 'bg-black')}>
            <p className="text-sm font-medium text-ink-100">{message}</p>
            {problem && <p className="line-clamp-2 max-w-md text-xs text-amber-200">{problem}</p>}
            {!on && canStart && (
              <button type="button" className={cn(CONTROL, 'relative z-10')} disabled={starting} onClick={onStart}>
                <Play className="h-4 w-4" /> {starting ? 'Starting…' : 'Start'}
              </button>
            )}
          </div>
        )}
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 bg-gradient-to-t from-black/90 to-transparent px-3 pt-10 pb-2.5">
        <div className="min-w-0">
          <p className="truncate text-base font-semibold text-white">{camera.cameraName}</p>
          <p className="truncate text-xs text-white/80">{camera.location}</p>
        </div>
        <div className="pointer-events-auto flex shrink-0 items-center gap-1.5">
          <span className={cn('inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold', live ? 'bg-emerald-950/90 text-emerald-300' : 'bg-black/70 text-amber-200')}>
            <span className={cn('h-2 w-2 rounded-full', live ? 'bg-emerald-400' : 'bg-amber-400')} />
            {live ? 'Live' : on ? 'No picture' : 'Off'}
          </span>
          {mine && (
            <button type="button" className="rounded-md bg-black/70 p-2 text-white hover:bg-black" title="Stop this camera" aria-label={`Stop ${camera.cameraName}`} onClick={() => void monitor.stop()}>
              <Square className="h-4 w-4" />
            </button>
          )}
          <button type="button" className="rounded-md bg-black/70 p-2 text-white hover:bg-black" title={actionLabel} aria-label={actionLabel} onClick={onToggleSingle}>
            <ActionIcon className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

function FaceCard({ event, image, fresh, onOpen }: { event: FaceToday; image: ImageState | undefined; fresh: boolean; onOpen: () => void }) {
  const uncertain = event.eventType === 'UNCERTAIN';
  const missing = !event.evidenceId || event.evidenceExpired || image === 'error';
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className={cn(
          'block w-full overflow-hidden rounded-lg bg-ink-850 text-left ring-1 ring-ink-700 transition hover:ring-brand-400',
          fresh && (uncertain ? 'ring-4 ring-amber-400' : 'ring-4 ring-red-500'),
        )}
      >
        <span className="relative flex aspect-square items-center justify-center overflow-hidden bg-ink-950">
          {missing ? (
            <span className="flex flex-col items-center gap-1.5 text-xs text-ink-300">
              <ImageOff className="h-6 w-6" /> {image === 'error' ? 'Photo could not load' : 'No photo'}
            </span>
          ) : image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={image} alt={`${uncertain ? 'Uncertain match' : 'Unrecognized person'} at ${event.camera?.name ?? 'a camera'}`} className="h-full w-full object-cover" />
          ) : (
            <span className="h-full w-full bg-ink-800 motion-safe:animate-pulse" />
          )}
          {fresh && <span className={cn('absolute top-2 left-2 rounded px-2 py-0.5 text-xs font-bold', uncertain ? 'bg-amber-400 text-ink-950' : 'bg-red-600 text-white')}>New</span>}
          {event.beingChecked && (
            <span className="absolute top-2 right-2 rounded bg-brand-700 px-2 py-0.5 text-xs font-semibold text-white">Being checked</span>
          )}
        </span>
        <span className="block px-3 py-2.5">
          <span className="block truncate text-base font-semibold text-ink-100 tabular-nums">{fmtTime(event.eventTimestamp)}</span>
          {event.sightings > 1 && <span className="mt-0.5 block truncate text-sm font-semibold text-amber-200 tabular-nums">Seen {event.sightings} times today</span>}
          <span className="mt-0.5 block truncate text-sm text-ink-200">
            {event.camera?.name ?? 'Unknown camera'}
            {event.camera?.location ? ` · ${event.camera.location}` : ''}
          </span>
          <span className="mt-0.5 block truncate text-xs text-ink-300">{fmtRelative(event.eventTimestamp)}</span>
          {uncertain && <span className="mt-0.5 block text-xs font-medium text-amber-300">Uncertain match</span>}
        </span>
      </button>
    </li>
  );
}

function FaceViewer({ event, image, onClose }: { event: FaceToday | null; image: ImageState | undefined; onClose: () => void }) {
  const scene = useSceneImage(event);
  const paired = Boolean(event?.faceEvidenceId && event.sceneEvidenceId);
  const eventId = event?.id;
  useEffect(() => {
    if (!eventId) return;
    const t = setTimeout(onClose, VIEWER_CLOSE_MS);
    return () => clearTimeout(t);
  }, [eventId, onClose]);
  return (
    <Modal open={Boolean(event)} onClose={onClose} size={paired ? '2xl' : 'lg'} title={event && <EventTypeBadge type={event.eventType} />}>
      {event && (
        <div className="space-y-4">
          {event.evidenceId && !event.evidenceExpired ? (
            <div className={cn('grid gap-4', paired && 'md:grid-cols-[1fr_2fr]')}>
              <EvidenceTile label={paired ? 'Face' : 'Photo'} src={image} className="h-[min(60vh,32rem)]" />
              {paired && <EvidenceTile label="Full camera view" src={scene} className="h-[min(60vh,32rem)]" />}
            </div>
          ) : (
            <p className="text-sm text-ink-300">No photo is available for this detection.</p>
          )}
          <p className="text-base text-ink-100">
            {event.camera?.name ?? 'Unknown camera'}
            {event.camera?.location ? ` · ${event.camera.location}` : ''}
            <span className="block text-sm text-ink-300">{fmtDateTime(event.eventTimestamp)}</span>
          </p>
          {event.sightings > 1 && (
            <div>
              <h3 className="text-sm font-medium text-ink-100">Seen {event.sightings} times today</h3>
              <ul className="mt-2 flex max-h-32 flex-wrap gap-2 overflow-y-auto">
                {event.recentSightings.map((s) => (
                  <li key={s.id} className="rounded-md bg-ink-800 px-2.5 py-1 text-xs text-ink-200 tabular-nums">
                    {fmtTime(s.at)} · {s.cameraName ?? 'Unknown camera'}
                  </li>
                ))}
                {event.sightings > event.recentSightings.length && <li className="px-1 py-1 text-xs text-ink-300">and {event.sightings - event.recentSightings.length} earlier</li>}
              </ul>
            </div>
          )}
          <p className="text-xs text-ink-300">An admin can review this in Unknown Alerts. Once it is resolved, it leaves this screen.</p>
        </div>
      )}
    </Modal>
  );
}

/** Wall display for the Live Preview role: every camera beside today's unrecognized faces. */
export function TvMonitor() {
  const { can, hasFeature, user, logout } = useAuth();
  const notify = useToast();
  const monitor = useMonitor();
  const { state: connection } = useSocket();
  const [prefs, setPrefs] = usePrefs(user?.id);
  const [day, setDay] = useState(startOfToday);
  const [, tick] = useState(0);
  const [fresh, setFresh] = useState<Array<{ id: string; cameraId: string }>>([]);
  const [viewing, setViewing] = useState<FaceToday | null>(null);
  const [starting, setStarting] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [offline, setOffline] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  /** Not remembered: a screen that restarts must never come back with faces filtered out. */
  const [faceCamera, setFaceCamera] = useState<string | null>(null);
  const area = useSize();
  const inUse = useInUse(BAR_HIDE_MS);
  useKeepAwake();

  const canSeeFaces = can('events:view');
  const cams = useApi<Camera[]>('/cameras', { pageSize: 200 });
  const filterCamera = cams.data?.some((c) => c.isActive && c.id === faceCamera) ? faceCamera : null;
  const faces = useApi<FacesToday>(canSeeFaces ? '/events/faces' : null, {
    limit: FACES_SHOWN,
    type: prefs.includeUncertain ? 'UNKNOWN,UNCERTAIN' : 'UNKNOWN',
    from: day,
    cameraId: filterCamera ?? undefined,
  });
  const setItems = (change: (items: FaceToday[]) => FaceToday[]) => faces.setData((prev) => (prev ? { ...prev, items: change(prev.items) } : prev));
  const wanted = useCallback((e: EventSummary) => !e.suspension && (e.eventType === 'UNKNOWN' || (prefs.includeUncertain && e.eventType === 'UNCERTAIN')), [prefs.includeUncertain]);
  // Live events can arrive while the filter is changing, so the list is checked once more here.
  const list = useMemo(() => (faces.data?.items ?? []).filter((e) => wanted(e) && (!filterCamera || e.camera?.id === filterCamera)), [faces.data, wanted, filterCamera]);
  const pictured = useMemo(() => (viewing && !list.some((e) => e.id === viewing.id) ? [viewing, ...list] : list), [list, viewing]);
  const images = useEvidenceImages(pictured, can('evidence:view'), true);

  // --- Staying current -------------------------------------------------------------------------
  const syncTimer = useRef<number | undefined>(undefined);
  const highlightTimers = useRef(new Set<number>());
  useEffect(() => {
    const timers = highlightTimers.current;
    return () => {
      window.clearTimeout(syncTimer.current);
      timers.forEach((t) => window.clearTimeout(t));
      timers.clear();
    };
  }, []);
  const facesReload = useRef(faces.reload);
  facesReload.current = faces.reload;
  const syncFacesSoon = () => {
    window.clearTimeout(syncTimer.current);
    syncTimer.current = window.setTimeout(() => void facesReload.current(), AFTER_EVENT_SYNC_MS);
  };

  useInterval(() => void cams.reload(), CAMERA_SYNC_MS);
  useInterval(() => void faces.reload(), FACE_SYNC_MS);
  useInterval(() => {
    tick((n) => n + 1);
    setDay(startOfToday());
  }, 20_000);

  // Anything that happened while the connection was down is fetched as soon as it returns.
  const dropped = useRef(false);
  const { reload: reloadCams } = cams;
  useEffect(() => {
    if (connection === 'connected') {
      setOffline(false);
      if (dropped.current) {
        dropped.current = false;
        void reloadCams();
        void facesReload.current();
      }
      return;
    }
    if (connection === 'disconnected') dropped.current = true;
  }, [connection, reloadCams]);
  const connected = connection === 'connected';
  useEffect(() => {
    if (connected) return;
    const t = setTimeout(() => setOffline(true), OFFLINE_NOTICE_MS);
    return () => clearTimeout(t);
  }, [connected]);

  useSocketEvent<{ cameraId: string; status: CameraStatus; error?: string | null; lastConnectedAt?: string }>('camera:status', (s) => {
    cams.setData((prev) => (prev ?? []).map((c) => (c.id === s.cameraId ? { ...c, status: s.status, lastError: s.error ?? null, lastConnectedAt: s.lastConnectedAt ?? c.lastConnectedAt } : c)));
  });
  useSocketEvent<EventSummary & { faceKey?: string | null }>('event:new', (e) => {
    // Live events reach the whole organization; this account may be limited to some cameras.
    const cameraId = e.camera?.id;
    if (!canSeeFaces || !wanted(e) || !cameraId || !cams.data?.some((c) => c.id === cameraId)) return;
    if (!filterCamera || filterCamera === cameraId) setItems((items) => withSighting(items, e));
    syncFacesSoon();
    setFresh((prev) => [...prev, { id: e.id, cameraId }]);
    const timer = window.setTimeout(() => {
      highlightTimers.current.delete(timer);
      setFresh((prev) => prev.filter((x) => x.id !== e.id));
    }, HIGHLIGHT_MS);
    highlightTimers.current.add(timer);
    if (hasFeature('unknownAlerts')) playAlert(e.eventType === 'UNCERTAIN' ? 'UNCERTAIN' : 'UNKNOWN', e.id);
  });
  // A clearer photo of the same person replaces the first one.
  useSocketEvent<EventSummary>('event:photo', (e) => {
    setItems((items) => items.map((x) => (x.id === e.id ? { ...x, ...e } : x)));
    setViewing((v) => (v?.id === e.id ? { ...v, ...e } : v));
  });
  useSocketEvent<{ id: string; reviewStatus: EventSummary['reviewStatus'] }>('event:updated', (u) => {
    setItems((items) =>
      items
        .filter((x) => x.id !== u.id || u.reviewStatus !== 'RESOLVED')
        .map((x) => (x.id === u.id ? { ...x, reviewStatus: u.reviewStatus, beingChecked: u.reviewStatus !== 'NEW' } : x)),
    );
    syncFacesSoon();
  });

  // --- Cameras ---------------------------------------------------------------------------------
  const active = useMemo(() => (cams.data ?? []).filter((c) => c.isActive).sort((a, b) => a.cameraName.localeCompare(b.cameraName, undefined, { numeric: true })), [cams.data]);
  const visible = active.filter((c) => !prefs.hidden.includes(c.id));
  const single = prefs.mode === 'single';
  const focus = visible.find((c) => c.id === prefs.focusId) ?? visible[0];
  const shown = single ? (focus ? [focus] : []) : visible;

  function step(by: number) {
    if (!focus || visible.length < 2) return;
    setPrefs({ focusId: visible[(visible.indexOf(focus) + by + visible.length) % visible.length].id });
  }
  const stepRef = useRef(step);
  stepRef.current = step;
  useEffect(() => {
    if (!single) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === 'ArrowRight') stepRef.current(1);
      if (e.key === 'ArrowLeft') stepRef.current(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [single]);

  async function startCamera(c: Camera) {
    setStarting(c.id);
    try {
      const updated = isLocalCamera(c.cameraType)
        ? await monitor.start(c, c.cameraType === 'USB' ? (c.streamReference ?? '') : '')
        : (await api.post<{ camera: Camera }>(`/cameras/${c.id}/start-monitoring`)).data.camera;
      cams.setData((prev) => (prev ?? []).map((x) => (x.id === updated.id ? updated : x)));
    } catch (err) {
      notify('error', 'Could not start the camera', errorMessage(err));
      void cams.reload();
    } finally {
      setStarting(null);
    }
  }

  // --- Screen ----------------------------------------------------------------------------------
  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  async function toggleFullscreen() {
    try {
      // The whole page, so the faces, photos and messages stay visible too.
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      notify('error', 'Fullscreen is unavailable in this browser');
    }
  }

  const wide = area.width >= 900;
  const camerasWidth = Math.floor((area.width - GAP) * CAMERA_SHARE);
  const split = splitEvenly(shown.length, camerasWidth, area.height, GAP);
  const totals = faces.data?.totals;
  const open = Math.max((totals?.waiting ?? 0) + (totals?.checking ?? 0), list.length);
  const signOutAt = user?.sessionExpiresAt ? new Date(user.sessionExpiresAt) : null;
  const signOutSoon = signOutAt && signOutAt.getTime() - Date.now() < SIGN_OUT_NOTICE_MS ? signOutAt : null;
  // On a narrow screen the page scrolls and there is no room to win.
  const barHidden = !inUse && wide && !menuOpen && !leaving && !viewing;
  const latest = fresh.length ? list.find((e) => e.id === fresh[fresh.length - 1].id) : undefined;
  const closeViewer = useCallback(() => setViewing(null), []);

  return (
    <div className={cn('flex h-full flex-col bg-ink-950', barHidden && 'cursor-none')}>
      <header className={cn('flex-wrap items-center gap-2 border-b border-ink-800 bg-ink-900 px-4 py-2.5', barHidden ? 'hidden' : 'flex')}>
        <div className="mr-auto min-w-0">
          <h1 className="truncate text-base font-semibold text-ink-100">{user?.organization?.name ?? 'Live monitoring'}</h1>
          <p className={cn('text-xs', offline ? 'text-amber-300' : 'text-ink-300')}>{offline ? 'Reconnecting…' : 'Live monitoring'}</p>
        </div>
        <Clock />
        <div className="flex rounded-lg bg-ink-800 p-0.5 ring-1 ring-ink-700" role="group" aria-label="Camera layout">
          <Segment active={!single} onClick={() => setPrefs({ mode: 'all' })}>
            <LayoutGrid className="h-4 w-4" /> All
          </Segment>
          <Segment active={single} onClick={() => setPrefs({ mode: 'single' })}>
            <RectangleHorizontal className="h-4 w-4" /> One
          </Segment>
        </div>
        <button
          type="button"
          aria-pressed={prefs.fill}
          title={prefs.fill ? 'Pictures fill their boxes and the edges are cut off. Click to show the whole picture.' : 'The whole picture is shown. Click to fill the boxes, which cuts off the edges.'}
          className={cn(CONTROL, prefs.fill && 'border-brand-500 bg-brand-600/25')}
          onClick={() => setPrefs({ fill: !prefs.fill })}
        >
          <Expand className="h-4 w-4" /> Fill boxes
        </button>
        <CameraMenu cameras={active} hidden={prefs.hidden} open={menuOpen} setOpen={setMenuOpen} onChange={(hidden) => setPrefs({ hidden })} />
        <AlertSoundToggle withLabel className="h-9 border border-ink-600 bg-ink-800 px-3" />
        <button type="button" className={CONTROL} onClick={() => void toggleFullscreen()}>
          {fullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          {fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
        </button>
        <button type="button" className={cn(CONTROL, 'px-2.5')} title="Sign out" aria-label="Sign out" onClick={() => setLeaving(true)}>
          <LogOut className="h-4 w-4" />
        </button>
      </header>

      {offline && (
        <p role="status" className="flex items-center justify-center gap-2 bg-amber-500/15 px-4 py-2 text-sm text-amber-200">
          <WifiOff className="h-4 w-4" /> Connection lost. Reconnecting. What you see may be out of date.
        </p>
      )}
      {signOutSoon && (
        <div role="status" className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 bg-amber-500/15 px-4 py-2 text-sm text-amber-200">
          <span className="inline-flex items-center gap-2">
            <Clock3 className="h-4 w-4" /> This screen signs out by itself at {fmtDateTime(signOutSoon)}. Sign in again before then to keep it running.
          </span>
          <button type="button" className={CONTROL} onClick={() => setLeaving(true)}>
            Sign in again
          </button>
        </div>
      )}
      <p className="sr-only" aria-live="polite">
        {latest ? `${latest.eventType === 'UNCERTAIN' ? 'Uncertain match' : 'Unrecognized person'} at ${latest.camera?.name ?? 'a camera'}` : ''}
      </p>

      <div className={cn('min-h-0 flex-1 p-2', !wide && 'overflow-y-auto')}>
        <div ref={area.ref} className={cn('flex gap-2', wide ? 'h-full' : 'flex-col')}>
          <section aria-label="Cameras" className="relative flex shrink-0 flex-col justify-center" style={wide ? { width: camerasWidth } : undefined}>
            {cams.error && (
              <div className={cn(shown.length > 0 && 'absolute inset-x-3 top-3 z-20')}>
                <ErrorBanner error={cams.error} onRetry={() => void cams.reload()} />
              </div>
            )}
            {!cams.data ? (
              !cams.error && <LoadingBlock label="Loading cameras…" />
            ) : shown.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
                <CameraIcon className="h-10 w-10 text-ink-400" />
                <p className="text-base font-medium text-ink-100">{active.length ? 'All cameras are hidden on this screen' : 'No cameras for this account'}</p>
                {active.length ? (
                  <button type="button" className={cn(CONTROL, 'mt-1')} onClick={() => setPrefs({ hidden: [] })}>
                    Show all cameras
                  </button>
                ) : (
                  <p className="max-w-md text-sm text-ink-300">
                    {user?.siteScope?.length
                      ? `This account only sees cameras at ${user.siteScope.join(', ')}, and none are active there. An admin can change its Site scope in Users.`
                      : 'An admin needs to add an active camera in Camera Management.'}
                  </p>
                )}
              </div>
            ) : (
              <div className="grid min-h-0 flex-1 gap-2" style={wide ? { gridTemplateColumns: `repeat(${split.columns}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${split.rows}, minmax(0, 1fr))` } : undefined}>
                {shown.map((c) => (
                  <CameraTile
                    key={c.id}
                    camera={c}
                    alerting={fresh.some((f) => f.cameraId === c.id)}
                    fill={prefs.fill}
                    single={single}
                    canStart={can('cameras:monitor')}
                    starting={starting === c.id}
                    onStart={() => void startCamera(c)}
                    onToggleSingle={() => setPrefs(single ? { mode: 'all' } : { mode: 'single', focusId: c.id })}
                  />
                ))}
              </div>
            )}
            {single && visible.length > 1 && (
              <div className="mt-2 flex items-center justify-center gap-3">
                <button type="button" className={CONTROL} onClick={() => step(-1)}>
                  <ChevronLeft className="h-4 w-4" /> Previous
                </button>
                <span className="text-xs text-ink-300 tabular-nums">
                  {visible.indexOf(focus!) + 1} of {visible.length}
                </span>
                <button type="button" className={CONTROL} onClick={() => step(1)}>
                  Next <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </section>

          <section aria-label="Unrecognized faces" className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg bg-ink-900 ring-1 ring-ink-700">
            <div className="space-y-3 border-b border-ink-700 px-4 py-3">
              <h2 className="text-lg font-semibold text-ink-100">Unrecognized faces</h2>
              {canSeeFaces && totals && (
                <dl aria-label="Today" className="grid grid-cols-3 gap-2 text-center">
                  {(
                    [
                      ['Not checked', totals.waiting, 'text-red-300'],
                      ['Checking', totals.checking, 'text-brand-300'],
                      ['Resolved', totals.resolved, 'text-emerald-300'],
                    ] as const
                  ).map(([label, value, tone]) => (
                    <div key={label} className="flex flex-col-reverse rounded-lg bg-ink-850 px-1 py-2">
                      <dt className="text-xs text-ink-300">{label}</dt>
                      <dd className={cn('text-xl font-semibold tabular-nums', tone)}>{value}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {canSeeFaces && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  {active.length > 1 && (
                    <select
                      aria-label="Show faces from"
                      className="h-8 min-w-0 max-w-full rounded-md border border-ink-600 bg-ink-800 px-2 text-xs text-ink-100"
                      value={filterCamera ?? ''}
                      onChange={(e) => setFaceCamera(e.target.value || null)}
                    >
                      <option value="">All cameras</option>
                      {active.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.cameraName}
                        </option>
                      ))}
                    </select>
                  )}
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-ink-200">
                    <input type="checkbox" className="h-4 w-4 accent-blue-500" checked={prefs.includeUncertain} onChange={(e) => setPrefs({ includeUncertain: e.target.checked })} />
                    Include uncertain matches
                  </label>
                </div>
              )}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              {faces.error && <ErrorBanner error={faces.error} onRetry={() => void faces.reload()} />}
              {!canSeeFaces ? (
                <p className="p-4 text-sm text-ink-300">This account cannot view detections.</p>
              ) : !faces.data ? (
                !faces.error && <LoadingBlock label="Loading faces…" />
              ) : list.length === 0 ? (
                <div className="flex h-full min-h-48 flex-col items-center justify-center gap-2 px-6 text-center">
                  <ScanFace className="h-10 w-10 text-ink-400" />
                  <p className="text-base font-medium text-ink-100">{totals?.resolved ? 'Everyone seen today is resolved' : 'No unrecognized faces today'}</p>
                  <p className="text-sm text-ink-300">New ones appear here by themselves.</p>
                </div>
              ) : (
                <>
                  <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,9rem),1fr))] gap-3">
                    {list.map((e) => (
                      <FaceCard key={e.faceKey ?? e.id} event={e} image={e.evidenceId ? images[e.evidenceId] : undefined} fresh={fresh.some((f) => f.id === e.id)} onOpen={() => setViewing(e)} />
                    ))}
                  </ul>
                  {open > list.length && <p className="pt-3 text-center text-xs text-ink-300">Showing the latest {list.length}. An admin can see the rest in Unknown Alerts.</p>}
                </>
              )}
            </div>
          </section>
        </div>
      </div>

      <FaceViewer event={viewing} image={viewing?.evidenceId ? images[viewing.evidenceId] : undefined} onClose={closeViewer} />
      <ConfirmDialog
        open={leaving}
        title="Sign out of this screen?"
        message="The cameras and faces stop showing here until someone signs in again."
        confirmLabel="Sign out"
        onConfirm={() => void logout()}
        onClose={() => setLeaving(false)}
      />
    </div>
  );
}
