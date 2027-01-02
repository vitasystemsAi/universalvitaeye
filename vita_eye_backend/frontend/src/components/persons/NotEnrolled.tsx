'use client';

import { Search, UserCheck } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Button, EmptyState, ErrorBanner, Input, LoadingBlock } from '@/components/ui/primitives';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApi, useInterval } from '@/lib/hooks';
import type { Person } from '@/lib/types';

interface MissingPerson {
  personType: 'resident' | 'staff';
  stayTenantId: number | null;
  stayStaffId: number | null;
  role: string | null;
  name: string;
  roomNumber: string;
  mobile: string | null;
  reason: 'NOT_REGISTERED' | 'NO_FACE' | 'FAILED' | 'REVOKED' | 'SWITCHED_OFF';
  /** On hold in Vita Stay, for example for unpaid rent. */
  suspended: boolean;
  personId: string | null;
  ready: boolean;
  blockedReason: string | null;
}

interface Coverage {
  total: number;
  recognised: number;
  missing: MissingPerson[];
}

const REASON: Record<MissingPerson['reason'], string> = {
  NOT_REGISTERED: 'Not registered yet',
  NO_FACE: 'Registered, no face added',
  FAILED: 'Face was not accepted. Try again',
  REVOKED: 'Face was removed',
  SWITCHED_OFF: 'Registration is not active',
};

const ROWS = 50;
const SYNC_MS = 60_000;

/** People staying or working here, from Vita Stay, whom the cameras will report as unrecognized. */
export function NotEnrolled() {
  const { can } = useAuth();
  const notify = useToast();
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(ROWS);
  const [adding, setAdding] = useState<MissingPerson | null>(null);
  const { data, error, reload } = useApi<Coverage>('/persons/not-enrolled');
  useInterval(() => {
    if (!document.hidden) void reload();
  }, SYNC_MS);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.missing ?? []).filter((p) => !q || [p.name, p.roomNumber, p.mobile, p.role].some((v) => v?.toLowerCase().includes(q)));
  }, [data, search]);

  async function register(row: MissingPerson) {
    setAdding(row);
    try {
      const { data: person } = await api.post<Person>('/persons/from-stay', row.personType === 'staff' ? { stayStaffId: row.stayStaffId } : { stayTenantId: row.stayTenantId });
      router.push(`/persons/${person.id}`);
    } catch (err) {
      notify('error', 'Could not start face registration', errorMessage(err));
      setAdding(null);
    }
  }

  if (!data) return <div className="p-4">{error ? <ErrorBanner error={error} onRetry={() => void reload()} /> : <LoadingBlock label="Checking with Vita Stay…" />}</div>;

  const percent = data.total ? Math.floor((data.recognised / data.total) * 100) : 0;
  return (
    <>
      <div className="space-y-3 border-b border-ink-700/70 p-4">
        {error && <ErrorBanner error={error} onRetry={() => void reload()} />}
        <p className="text-sm text-ink-200">
          The cameras can recognize <strong className="text-ink-100 tabular-nums">{data.recognised}</strong> of the <strong className="text-ink-100 tabular-nums">{data.total}</strong> people staying or working here ({percent}%).
        </p>
        <div className="h-2 overflow-hidden rounded-full bg-ink-800" aria-hidden>
          <div className="h-full rounded-full bg-emerald-500" style={{ width: `${percent}%` }} />
        </div>
        <p className="text-sm text-ink-300">Everyone below shows up as unrecognized on the cameras. They can add their own face by scanning the QR code at the desk, or you can add it here. Anyone without a mobile number in Vita Stay is not counted.</p>
      </div>
      {data.missing.length === 0 ? (
        <EmptyState icon={<UserCheck className="h-6 w-6" />} title={data.total ? 'Everyone is enrolled' : 'Nobody is staying here yet'} description={data.total ? 'The cameras can recognize every person in Vita Stay.' : 'People appear here once they are added in Vita Stay.'} />
      ) : (
        <>
          <div className="relative border-b border-ink-700/70 p-4">
            <Search className="pointer-events-none absolute top-6.5 left-7 h-4 w-4 text-ink-400" />
            <Input aria-label="Search people who are not enrolled" placeholder="Search name, mobile number or room" className="pl-9" value={search} onChange={(e) => { setSearch(e.target.value); setLimit(ROWS); }} />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-ink-700/70">
                <tr>
                  <th className="table-head">Room</th>
                  <th className="table-head">Name</th>
                  <th className="table-head">Mobile number</th>
                  <th className="table-head">Why</th>
                  <th className="table-head">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-800">
                {rows.slice(0, limit).map((p, i) => (
                  <tr key={`${p.personType}-${p.stayStaffId ?? p.stayTenantId ?? i}`} className="hover:bg-ink-800/40">
                    <td className="table-cell">{p.personType === 'staff' ? `Staff · ${p.role || 'Team'}` : p.roomNumber || '—'}</td>
                    <td className="table-cell font-medium text-ink-100">{p.name}</td>
                    <td className="table-cell font-mono text-xs">{p.mobile ?? '—'}</td>
                    <td className="table-cell text-ink-300">
                      {p.personId ? REASON[p.reason] : p.blockedReason ?? REASON[p.reason]}
                      {p.suspended && <span className="block text-xs text-amber-200">Suspended in Vita Stay</span>}
                    </td>
                    <td className="table-cell">
                      {p.personId ? (
                        <Link href={`/persons/${p.personId}`}>
                          <Button size="sm" variant="secondary">{p.reason === 'SWITCHED_OFF' ? 'Open' : 'Add face'}</Button>
                        </Link>
                      ) : can('persons:manage') && p.ready ? (
                        <Button size="sm" variant="secondary" loading={adding === p} disabled={Boolean(adding)} onClick={() => void register(p)}>Add face</Button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length === 0 && <p className="p-6 text-center text-sm text-ink-300">Nobody matches that search.</p>}
          </div>
          {rows.length > limit && (
            <div className="flex items-center justify-center gap-3 border-t border-ink-700/70 p-4 text-sm text-ink-300">
              Showing {limit} of {rows.length}
              <Button size="sm" variant="secondary" onClick={() => setLimit((n) => n + ROWS * 2)}>Show more</Button>
            </div>
          )}
        </>
      )}
    </>
  );
}
