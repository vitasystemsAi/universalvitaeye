'use client';

import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Camera,
  CircleHelp,
  LayoutDashboard,
  RefreshCw,
  ShieldAlert,
  UserCheck,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useRef, type ReactNode } from 'react';
import { CameraStatusBadge, EventTypeBadge, ReviewBadge } from '@/components/badges';
import { Legend, StackedBars } from '@/components/charts';
import { RequirePermission } from '@/components/RequirePermission';
import { Button, Card, EmptyState, ErrorBanner, LoadingBlock, PageHeader } from '@/components/ui/primitives';
import { cn } from '@/components/ui/cn';
import { useAuth } from '@/lib/auth';
import { fmtRelative, fmtTime, friendlyCameraError, humanize, tzOffsetMinutes } from '@/lib/format';
import { useApi, useInterval } from '@/lib/hooks';
import { useSocketEvent } from '@/lib/socket';
import type { AuditEntry, DashboardSummary, DashboardTrends, EventSummary } from '@/lib/types';

function SectionLabel({ children, hint }: { children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-3">
      <h2 className="text-[11px] font-semibold tracking-[0.14em] text-ink-400 uppercase">{children}</h2>
      {hint && <p className="text-xs text-ink-500">{hint}</p>}
    </div>
  );
}

function AttentionTile({
  href,
  label,
  value,
  sub,
  icon,
  tone,
  delay = 0,
}: {
  href: string;
  label: string;
  value: number;
  sub: string;
  icon: ReactNode;
  tone: 'red' | 'amber' | 'blue';
  delay?: number;
}) {
  const accents = {
    red: {
      bar: 'from-red-500 to-red-600/40',
      icon: 'bg-red-500/15 text-red-300 ring-red-500/25',
      value: 'text-red-100',
      glow: 'hover:shadow-red-950/40',
    },
    amber: {
      bar: 'from-amber-400 to-amber-500/30',
      icon: 'bg-amber-500/15 text-amber-300 ring-amber-500/25',
      value: 'text-amber-50',
      glow: 'hover:shadow-amber-950/30',
    },
    blue: {
      bar: 'from-brand-400 to-brand-600/30',
      icon: 'bg-brand-500/15 text-brand-300 ring-brand-500/25',
      value: 'text-ink-100',
      glow: 'hover:shadow-brand-950/30',
    },
  }[tone];

  return (
    <Link
      href={href}
      className={cn(
        'dash-enter group relative overflow-hidden rounded-2xl border border-ink-700/80 bg-ink-900/90 shadow-[0_1px_0_0_rgba(255,255,255,0.04)_inset] transition duration-300',
        'hover:-translate-y-0.5 hover:border-ink-500/80 hover:shadow-lg',
        accents.glow,
      )}
      style={{ animationDelay: `${delay}ms` }}
    >
      <span className={cn('absolute inset-y-0 left-0 w-1 bg-gradient-to-b', accents.bar)} aria-hidden />
      <div className="flex items-start justify-between gap-4 p-5 pl-6">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold tracking-[0.12em] text-ink-400 uppercase">{label}</p>
          <p className={cn('mt-2 text-3xl font-semibold tracking-tight tabular-nums sm:text-4xl', accents.value)}>
            {value.toLocaleString()}
          </p>
          <p className="mt-2 text-xs leading-relaxed text-ink-400">{sub}</p>
        </div>
        <div className="flex flex-col items-end gap-6">
          <div className={cn('rounded-xl p-2.5 ring-1 ring-inset transition group-hover:scale-105', accents.icon)}>{icon}</div>
          <ArrowUpRight className="h-4 w-4 text-ink-500 opacity-0 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100" />
        </div>
      </div>
    </Link>
  );
}

function PulseStat({
  href,
  label,
  value,
  tone,
  icon,
}: {
  href: string;
  label: string;
  value: number;
  tone: 'green' | 'amber' | 'red';
  icon: ReactNode;
}) {
  const styles = {
    green: 'text-emerald-300 bg-emerald-500/10 ring-emerald-500/20',
    amber: 'text-amber-300 bg-amber-500/10 ring-amber-500/20',
    red: 'text-red-300 bg-red-500/10 ring-red-500/20',
  }[tone];

  return (
    <Link href={href} className="group flex items-center gap-3 rounded-xl border border-ink-700/60 bg-ink-850/60 px-3.5 py-3 transition hover:border-ink-500 hover:bg-ink-800/80">
      <span className={cn('rounded-lg p-2 ring-1 ring-inset', styles)}>{icon}</span>
      <span className="min-w-0">
        <span className="block text-[11px] tracking-wide text-ink-400 uppercase">{label}</span>
        <span className="mt-0.5 block text-xl font-semibold tabular-nums text-ink-100">{value.toLocaleString()}</span>
      </span>
    </Link>
  );
}

function FleetChip({
  href,
  label,
  value,
  sub,
  icon,
  tone = 'neutral',
}: {
  href: string;
  label: string;
  value: number;
  sub: string;
  icon: ReactNode;
  tone?: 'neutral' | 'green' | 'amber' | 'red';
}) {
  const iconTone = {
    neutral: 'bg-ink-700/70 text-ink-200',
    green: 'bg-emerald-500/15 text-emerald-300',
    amber: 'bg-amber-500/15 text-amber-300',
    red: 'bg-red-500/15 text-red-300',
  }[tone];

  return (
    <Link href={href} className="flex items-start gap-3 rounded-xl border border-ink-700/70 bg-ink-900/70 p-4 transition hover:border-ink-500 hover:bg-ink-850">
      <span className={cn('rounded-lg p-2', iconTone)}>{icon}</span>
      <span className="min-w-0">
        <span className="block text-[11px] font-medium tracking-wide text-ink-400 uppercase">{label}</span>
        <span className="mt-1 block text-2xl font-semibold tabular-nums text-ink-100">{value.toLocaleString()}</span>
        <span className="mt-1 block text-xs text-ink-400">{sub}</span>
      </span>
    </Link>
  );
}

function DetectionMixBar({ known, uncertain, unknown }: { known: number; uncertain: number; unknown: number }) {
  const total = Math.max(1, known + uncertain + unknown);
  const segments = [
    { key: 'known', value: known, color: 'bg-emerald-400', label: 'Registered' },
    { key: 'uncertain', value: uncertain, color: 'bg-amber-400', label: 'Uncertain' },
    { key: 'unknown', value: unknown, color: 'bg-red-400', label: 'Unrecognized' },
  ];

  return (
    <div>
      <div className="flex h-2.5 overflow-hidden rounded-full bg-ink-800 ring-1 ring-ink-700/80">
        {segments.map((s) =>
          s.value > 0 ? (
            <div
              key={s.key}
              className={cn('h-full transition-[width] duration-700 ease-out', s.color)}
              style={{ width: `${(s.value / total) * 100}%` }}
              title={`${s.label}: ${s.value}`}
            />
          ) : null,
        )}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-ink-400">
        {segments.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5">
            <span className={cn('h-2 w-2 rounded-full', s.color)} />
            {s.label} <span className="tabular-nums text-ink-300">{s.value.toLocaleString()}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

function CameraHealthRow({
  camera,
}: {
  camera: DashboardTrends['cameras'][number];
}) {
  const status = camera.isActive ? camera.status : 'DISABLED';
  const pulse =
    status === 'ONLINE' ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.55)]' : status === 'ERROR' ? 'bg-red-400 shadow-[0_0_8px_rgba(248,113,113,0.45)]' : 'bg-ink-500';

  return (
    <li>
      <Link href={`/cameras`} className="flex items-center gap-3 px-5 py-3.5 transition hover:bg-ink-800/55">
        <span className={cn('mt-0.5 h-2 w-2 shrink-0 rounded-full', pulse)} aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-ink-100">{camera.name}</p>
          <p className="truncate text-xs text-ink-400" title={camera.lastError ?? undefined}>
            {camera.location}
            {camera.site ? ` · ${camera.site}` : ''}
            {camera.lastError && status === 'ERROR' ? ` · ${friendlyCameraError(camera.lastError)}` : ''}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <CameraStatusBadge status={status} monitoring={camera.monitoringEnabled} />
          <p className="mt-1 text-[11px] tabular-nums text-ink-400">{camera.eventsToday} today</p>
        </div>
      </Link>
    </li>
  );
}

function DashboardView() {
  const tz = tzOffsetMinutes();
  const { can } = useAuth();
  const summary = useApi<DashboardSummary>('/dashboard/summary', { tzOffset: tz });
  const trends = useApi<DashboardTrends>('/dashboard/trends', { days: 7, tzOffset: tz });
  const activity = useApi<{ events: EventSummary[]; audit: AuditEntry[] }>('/dashboard/activity', { limit: 10 });

  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshSoon = () => {
    if (pending.current) return;
    pending.current = setTimeout(() => {
      pending.current = null;
      void summary.reload();
      void trends.reload();
      void activity.reload();
    }, 1500);
  };
  useSocketEvent('event:new', refreshSoon);
  useSocketEvent('event:updated', refreshSoon);
  useSocketEvent('camera:status', refreshSoon);
  useInterval(() => void summary.reload(), 60_000);

  const s = summary.data;
  const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric' });
  const onlineRatio = s && s.activeCameras > 0 ? Math.round((s.onlineCameras / s.activeCameras) * 100) : 0;
  const cameraTone = s?.errorCameras ? 'red' : s && s.offlineCameras > 0 ? 'amber' : 'green';

  return (
    <div className="relative">
      <div
        className="pointer-events-none absolute -top-8 right-0 left-0 h-56 bg-[radial-gradient(ellipse_at_top,rgba(37,99,235,0.14),transparent_58%)]"
        aria-hidden
      />

      <PageHeader
        title="Security Dashboard"
        icon={<LayoutDashboard className="h-5 w-5" />}
        description={s ? `Live figures from the event database · updated ${fmtTime(s.generatedAt)}` : 'Live figures from the event database'}
        actions={
          <Button
            variant="secondary"
            size="sm"
            icon={<RefreshCw className="h-4 w-4" />}
            onClick={() => {
              void summary.reload();
              void trends.reload();
              void activity.reload();
            }}
          >
            Refresh
          </Button>
        }
      />

      <ErrorBanner error={summary.error} onRetry={summary.reload} />

      {!s && summary.loading ? (
        <LoadingBlock />
      ) : s ? (
        <div className="relative space-y-8">
          <section>
            <SectionLabel hint="Open a queue to triage">Needs attention</SectionLabel>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <AttentionTile
                href="/alerts"
                label="Unresolved alerts"
                value={s.unresolvedAlerts}
                sub="Unrecognized + uncertain, not resolved"
                icon={<AlertTriangle className="h-5 w-5" />}
                tone={s.unresolvedAlerts ? 'red' : 'blue'}
                delay={40}
              />
              <AttentionTile
                href="/alerts?type=UNCERTAIN"
                label="Uncertain pending review"
                value={s.uncertainPendingReview}
                sub="Below the match threshold"
                icon={<CircleHelp className="h-5 w-5" />}
                tone={s.uncertainPendingReview ? 'amber' : 'blue'}
                delay={90}
              />
              <AttentionTile
                href="/notifications"
                label="Unread notifications"
                value={s.unreadNotifications}
                sub={`${s.monitoringCameras} camera(s) monitoring`}
                icon={<Bell className="h-5 w-5" />}
                tone="blue"
                delay={140}
              />
            </div>
          </section>

          <section>
            <SectionLabel>Today</SectionLabel>
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-5">
              <div className="dash-enter card relative overflow-hidden p-5 xl:col-span-3" style={{ animationDelay: '180ms' }}>
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="text-[11px] font-semibold tracking-[0.12em] text-ink-400 uppercase">Detections today</p>
                    <p className="mt-2 text-4xl font-semibold tracking-tight tabular-nums text-ink-100">{s.today.total.toLocaleString()}</p>
                    <p className="mt-1 text-sm text-ink-400">Confirmed faces across monitored cameras</p>
                  </div>
                  <Link
                    href="/events"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-ink-600 bg-ink-800/80 px-3 py-1.5 text-xs font-medium text-ink-200 transition hover:border-brand-500/40 hover:text-brand-300"
                  >
                    <Activity className="h-3.5 w-3.5" />
                    View events
                  </Link>
                </div>

                <div className="mt-6">
                  <DetectionMixBar known={s.today.known} uncertain={s.today.uncertain} unknown={s.today.unknown} />
                </div>

                <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <PulseStat href="/events?type=KNOWN" label="Recognized" value={s.today.known} tone="green" icon={<UserCheck className="h-4 w-4" />} />
                  <PulseStat href="/alerts?type=UNCERTAIN" label="Uncertain" value={s.today.uncertain} tone="amber" icon={<CircleHelp className="h-4 w-4" />} />
                  <PulseStat href="/alerts" label="Unrecognized" value={s.today.unknown} tone="red" icon={<ShieldAlert className="h-4 w-4" />} />
                </div>
              </div>

              <div className="dash-enter grid grid-cols-1 gap-4 sm:grid-cols-2 xl:col-span-2 xl:grid-cols-1" style={{ animationDelay: '220ms' }}>
                <FleetChip
                  href="/persons"
                  label="Registered persons"
                  value={s.registeredPersons}
                  sub={`${s.enrolledPersons} with enrolled face templates`}
                  icon={<Users className="h-5 w-5" />}
                />
                <FleetChip
                  href="/cameras"
                  label="Active cameras"
                  value={s.activeCameras}
                  sub={`${s.onlineCameras} online · ${s.offlineCameras} offline · ${s.errorCameras} error`}
                  icon={<Camera className="h-5 w-5" />}
                  tone={cameraTone}
                />
              </div>
            </div>
          </section>
        </div>
      ) : null}

      <div className="relative mt-8 grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card title="Detections — last 7 days" actions={<Legend />} className="dash-enter xl:col-span-2" description="Stacked by match outcome">
          <div className="p-5">{trends.data ? <StackedBars data={trends.data.days} label={(d) => weekday.format(new Date(`${d.date}T12:00:00`))} height={220} /> : <LoadingBlock />}</div>
        </Card>
        <Card
          title="Camera health"
          description={
            s
              ? `${s.onlineCameras}/${s.activeCameras} online · ${onlineRatio}% coverage`
              : 'Status reported by ingestion workers'
          }
          className="dash-enter"
          actions={
            <Link href="/cameras" className="text-xs font-medium text-brand-400 hover:text-brand-300">
              Manage
            </Link>
          }
        >
          {trends.data && trends.data.cameras.length === 0 && (
            <EmptyState
              icon={<Camera className="h-5 w-5" />}
              title="No cameras configured"
              action={can('cameras:manage') ? <Link href="/cameras" className="text-sm text-brand-400">Add a camera</Link> : undefined}
            />
          )}
          {s && s.activeCameras > 0 && (
            <div className="border-b border-ink-800 px-5 py-3">
              <div className="mb-1.5 flex items-center justify-between text-[11px] text-ink-400">
                <span>Fleet online</span>
                <span className="tabular-nums text-ink-300">{onlineRatio}%</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-ink-800">
                <div
                  className={cn('h-full rounded-full transition-all duration-700', s.errorCameras ? 'bg-red-400' : s.offlineCameras ? 'bg-amber-400' : 'bg-emerald-400')}
                  style={{ width: `${onlineRatio}%` }}
                />
              </div>
            </div>
          )}
          <ul className="divide-y divide-ink-800">
            {trends.data?.cameras.map((c) => (
              <CameraHealthRow key={c.id} camera={c} />
            ))}
          </ul>
        </Card>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card title="Today by hour" actions={<Legend />} className="xl:col-span-2" description="When detections clustered today">
          <div className="p-5">{trends.data ? <StackedBars data={trends.data.hourly} label={(d) => (d.hour % 3 === 0 ? `${String(d.hour).padStart(2, '0')}h` : '')} height={180} /> : <LoadingBlock />}</div>
        </Card>
        <Card title="Recent detections" actions={<Link href="/events" className="text-xs font-medium text-brand-400 hover:text-brand-300">View all</Link>}>
          {activity.data?.events.length === 0 && (
            <EmptyState title="No detections yet" description="Events appear here as soon as monitored cameras confirm a face." />
          )}
          <ul className="divide-y divide-ink-800">
            {activity.data?.events.map((e) => (
              <li key={e.id}>
                <Link href={`/events/${e.id}`} className="flex items-center justify-between gap-3 px-5 py-3 transition hover:bg-ink-800/50">
                  <div className="min-w-0">
                    <EventTypeBadge type={e.eventType} />
                    <p className="mt-1 truncate text-xs text-ink-300">
                      {e.person ? `${e.person.name} · ` : ''}
                      {e.camera?.name ?? '—'}
                    </p>
                  </div>
                  <div className="text-right">
                    {e.eventType !== 'KNOWN' && <ReviewBadge status={e.reviewStatus} />}
                    <p className="mt-1 text-[11px] text-ink-400">{fmtRelative(e.eventTimestamp)}</p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      {can('audit:view') && activity.data && activity.data.audit.length > 0 && (
        <Card title="Recent administrative activity" className="mt-6" actions={<Link href="/audit" className="text-xs font-medium text-brand-400 hover:text-brand-300">Audit log</Link>}>
          <ul className="divide-y divide-ink-800">
            {activity.data.audit.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
                <span className="truncate">
                  <span className="font-medium text-ink-100">{humanize(a.action)}</span>
                  <span className="text-ink-400"> · {a.user?.name ?? 'System'}</span>
                </span>
                <span className="shrink-0 text-xs text-ink-400">{fmtRelative(a.createdAt)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

export default function DashboardPage() {
  return (
    <RequirePermission permission="dashboard:view">
      <DashboardView />
    </RequirePermission>
  );
}
