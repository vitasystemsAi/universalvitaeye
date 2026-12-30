'use client';

import { ArrowLeft, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { EnrolledFaces } from '@/components/persons/EnrolledFaces';
import { EnrollmentPanel } from '@/components/persons/EnrollmentPanel';
import { PersonForm } from '@/components/persons/PersonForm';
import { RequirePermission } from '@/components/RequirePermission';
import { Button, Card, ConfirmDialog, Field, Input, PageHeader } from '@/components/ui/primitives';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { placeLabel } from '@/lib/format';
import type { Person, PersonDetail } from '@/lib/types';

interface StayTenant {
  personType: 'resident' | 'staff';
  stayTenantId: number | null;
  stayStaffId: number | null;
  role: string | null;
  name: string;
  roomNumber: string;
  ready: boolean;
  blockedReason: string | null;
  enrolledPersonId: string | null;
}

function Steps({ step, tenant, linked }: { step: 1 | 2 | 3; tenant: boolean; linked: boolean }) {
  const items = linked ? ['Find tenant', 'Face capture & consent', 'Done'] : tenant ? ['Tenant details', 'Face capture & consent', 'Done'] : ['Person details', 'Face capture & consent', 'Done'];
  return (
    <ol className="mb-6 flex flex-wrap gap-2">
      {items.map((label, i) => (
        <li key={label} className={`flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium ring-1 ${i + 1 === step ? 'bg-brand-600/15 text-brand-300 ring-brand-500/40' : i + 1 < step ? 'text-emerald-300 ring-emerald-500/30' : 'text-ink-400 ring-ink-600'}`}>
          <span className="tabular-nums">{i + 1}</span> {label}
        </li>
      ))}
    </ol>
  );
}

const rowKey = (row: StayTenant) => (row.personType === 'staff' ? `staff-${row.stayStaffId}` : `tenant-${row.stayTenantId}`);

function StaySearch({ hostelName, onCreated }: { hostelName: string | null; onCreated: (person: PersonDetail) => void }) {
  const notify = useToast();
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<StayTenant[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);

  async function search(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const { data } = await api.get<StayTenant[]>('/persons/stay-tenants', { q: q.trim() });
      setRows(data);
    } catch (err) {
      notify('error', 'Search failed', errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function addFace(row: StayTenant) {
    setAdding(rowKey(row));
    try {
      const { data } = await api.post<Person>('/persons/from-stay', row.personType === 'staff' ? { stayStaffId: row.stayStaffId } : { stayTenantId: row.stayTenantId });
      const full = await api.get<PersonDetail>(`/persons/${data.id}`);
      onCreated(full.data);
    } catch (err) {
      notify('error', 'Could not start face registration', errorMessage(err));
      setAdding(null);
    }
  }

  return (
    <Card title="Find the tenant or staff member" description={hostelName ? `Names and rooms come from ${hostelName} in Vita Stay.` : 'Names and rooms come from the linked Vita Stay hostel.'}>
      <div className="space-y-4 p-5">
        <form onSubmit={search} className="flex flex-wrap items-end gap-2">
          <div className="min-w-[16rem] flex-1">
            <Field label="Name">
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type at least 2 letters" />
            </Field>
          </div>
          <Button type="submit" loading={busy} disabled={q.trim().length < 2}>Search</Button>
        </form>
        {rows && rows.length === 0 && <p className="text-sm text-ink-400">No tenant or staff member with that name in this hostel.</p>}
        {rows && rows.length > 0 && (
          <ul className="divide-y divide-ink-800">
            {rows.map((row) => (
              <li key={rowKey(row)} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="font-medium text-ink-100">{row.name}</p>
                  <p className="text-xs text-ink-400">{row.personType === 'staff' ? `Staff · ${row.role || 'Team'}` : `Room ${row.roomNumber || '—'}`}</p>
                  {row.blockedReason && <p className="text-xs text-amber-200">{row.blockedReason}</p>}
                </div>
                {row.enrolledPersonId ? (
                  <Link href={`/persons/${row.enrolledPersonId}`}>
                    <Button size="sm" variant="secondary">Open registration</Button>
                  </Link>
                ) : (
                  <Button size="sm" disabled={!row.ready} loading={adding === rowKey(row)} onClick={() => void addFace(row)}>Add face</Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}

function NewPersonView() {
  const router = useRouter();
  const notify = useToast();
  const { can, user, reload } = useAuth();
  const tenant = user?.organization?.organizationType === 'HOSTEL';
  const stayLinked = Boolean(tenant && user?.organization?.vitaStayLinked);
  useEffect(() => {
    void reload();
    const refresh = () => {
      if (document.visibilityState === 'visible') void reload();
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [reload]);
  const [person, setPerson] = useState<PersonDetail | null>(null);
  const [done, setDone] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  async function cancelRegistration() {
    if (!person) return;
    setCancelling(true);
    try {
      await api.post(`/persons/${person.id}/cancel`);
      notify('success', 'Registration cancelled', `${person.personName} was removed.`);
      router.push('/persons');
    } catch (err) {
      notify('error', 'Could not cancel registration', errorMessage(err));
      setCancelling(false);
    }
  }

  return (
    <>
      <PageHeader
        title={tenant ? 'Register a tenant' : 'Register a person'}
        icon={<UserPlus className="h-5 w-5" />}
        description={
          stayLinked
            ? `Search ${user?.organization?.vitaStayHostelName || 'the linked hostel'} by name. The room comes from Vita Stay, then you add the face.`
            : tenant
              ? 'Save the tenant’s name, mobile number and room number, then capture a clear, aligned face. Monitoring uses that enrollment and will not show this name on a different person.'
              : 'Create the registration record, then capture a clear, aligned face. Monitoring uses that enrollment and will not show this name on a different person.'
        }
        actions={
          <>
            {person && !done && (
              <Button variant="danger" onClick={() => setConfirmCancel(true)}>
                Cancel registration
              </Button>
            )}
            <Link href="/persons">
              <Button variant="secondary" icon={<ArrowLeft className="h-4 w-4" />}>
                Back to list
              </Button>
            </Link>
          </>
        }
      />
      <Steps step={done ? 3 : person ? 2 : 1} tenant={tenant} linked={stayLinked} />
      {!person && stayLinked && (
        <StaySearch
          hostelName={user?.organization?.vitaStayHostelName ?? null}
          onCreated={(full) => {
            notify('success', 'Tenant found', `${full.personName}`);
            if (!can('persons:enroll')) {
              router.push(`/persons/${full.id}`);
              return;
            }
            setPerson(full);
          }}
        />
      )}
      {!person && !stayLinked && (
        <Card title={tenant ? 'Tenant details' : 'Person details'}>
          <div className="p-5">
            <PersonForm
              variant={tenant ? 'tenant' : 'person'}
              submitLabel="Save and continue"
              onSubmit={async (v) => {
                const { data } = await api.post<Person>('/persons', { ...v, department: v.department || null });
                notify('success', 'Person registered', `${data.personName} (${data.referenceId})`);
                const full = await api.get<PersonDetail>(`/persons/${data.id}`);
                if (!can('persons:enroll')) {
                  router.push(`/persons/${data.id}`);
                  return;
                }
                setPerson(full.data);
              }}
            />
          </div>
        </Card>
      )}
      {person && !done && (
        <Card
          title={`Enroll face — ${person.personName}`}
          description={tenant ? `Mobile ${person.referenceId} · ${placeLabel(person.department)}` : `Reference ${person.referenceId}`}
          actions={
            <>
              <Button variant="danger" size="sm" onClick={() => setConfirmCancel(true)}>
                Cancel registration
              </Button>
              <Button variant="ghost" size="sm" onClick={() => router.push(`/persons/${person.id}`)}>
                Skip for now
              </Button>
            </>
          }
        >
          <div className="p-3 sm:p-5">
            <EnrollmentPanel
              person={person}
              onEnrolled={(p) => {
                setPerson(p);
                setDone(true);
              }}
            />
          </div>
        </Card>
      )}
      <ConfirmDialog
        open={confirmCancel}
        onClose={() => {
          if (!cancelling) setConfirmCancel(false);
        }}
        title="Cancel registration"
        message={
          person
            ? `${person.personName} (${person.referenceId}) will be removed. No face is stored, and monitoring will not use this name.`
            : 'This registration will be removed.'
        }
        confirmLabel="Cancel registration"
        dismissLabel="Keep registration"
        loading={cancelling}
        onConfirm={() => void cancelRegistration()}
      />
      {person && done && (
        <Card>
          <div className="flex flex-col items-center gap-4 p-10 text-center">
            <p className="text-lg font-semibold text-emerald-300">{person.personName} is enrolled</p>
            <p className="max-w-lg text-sm text-ink-300">{person.templateCount} face(s) were added to the recognition gallery. Running cameras pick up the change automatically.</p>
            <div className="w-full max-w-lg text-left">
              <EnrolledFaces personId={person.id} templates={person.templates} />
            </div>
            <div className="flex gap-2">
              <Button onClick={() => router.push(`/persons/${person.id}`)}>View registration</Button>
              <Button variant="secondary" onClick={() => { setPerson(null); setDone(false); }}>
                Register another
              </Button>
            </div>
          </div>
        </Card>
      )}
    </>
  );
}

export default function NewPersonPage() {
  return (
    <RequirePermission permission="persons:manage">
      <NewPersonView />
    </RequirePermission>
  );
}
