import type { StayStanding } from '../services/vitaStayLink';
import { mobileDigits, stayPersonReady } from '../services/vitaStayLinkCode';

interface Registration {
  id: string;
  referenceId: string;
  status: string;
  enrollmentStatus: string;
}

/** Why the cameras cannot recognise somebody who is staying or working here. */
export type MissingReason = 'NOT_REGISTERED' | 'NO_FACE' | 'FAILED' | 'REVOKED' | 'SWITCHED_OFF';

function reasonFor(person: Registration | undefined, suspendedInStay: boolean): MissingReason | null {
  if (!person) return 'NOT_REGISTERED';
  if (person.enrollmentStatus === 'FAILED') return 'FAILED';
  if (person.enrollmentStatus === 'REVOKED') return 'REVOKED';
  if (person.enrollmentStatus !== 'ENROLLED') return 'NO_FACE';
  // The cameras do recognise somebody suspended. It is only wrong when Vita Stay allows them.
  if (person.status === 'SUSPENDED') return suspendedInStay ? null : 'SWITCHED_OFF';
  return person.status === 'ACTIVE' ? null : 'SWITCHED_OFF';
}

/**
 * Compares the people Vita Stay lists as currently here with the faces registered in Vita Eye.
 * Suspended people count too: they still live here, and without a face the cameras cannot report them.
 */
export function missingFaces(standings: StayStanding[], registered: Registration[]) {
  const byMobile = new Map(registered.flatMap((p) => {
    const mobile = mobileDigits(p.referenceId);
    return mobile ? [[mobile, p] as const] : [];
  }));
  const here = standings.filter((row) => row.status !== 'INACTIVE');
  const missing = here.flatMap((row) => {
    const mobile = mobileDigits(row.mobile);
    const person = mobile ? byMobile.get(mobile) : undefined;
    const reason = reasonFor(person, row.status === 'SUSPENDED');
    if (!reason) return [];
    const gate = stayPersonReady(row);
    return [{
      personType: row.personType ?? ('resident' as const),
      stayTenantId: row.stayTenantId,
      stayStaffId: row.stayStaffId ?? null,
      role: row.role ?? null,
      name: row.name,
      roomNumber: row.roomNumber,
      mobile,
      reason,
      suspended: row.status === 'SUSPENDED',
      personId: person?.id ?? null,
      ready: gate.ready,
      blockedReason: gate.blockedReason,
    }];
  });
  const byPlace = new Intl.Collator('en', { numeric: true });
  missing.sort((a, b) => a.personType.localeCompare(b.personType) || byPlace.compare(a.roomNumber ?? '', b.roomNumber ?? '') || byPlace.compare(a.name, b.name));
  return { total: here.length, recognised: here.length - missing.length, missing };
}
