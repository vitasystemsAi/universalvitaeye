import type { PersonStatus } from './personStatus';

export interface StayStanding {
  mobile: string;
  status: PersonStatus;
  reason: string | null;
}

export interface LinkedPerson {
  referenceId: string;
  status: PersonStatus;
  stayStatus: PersonStatus | null;
  stayReason: string | null;
}

export interface StandingChange {
  /** New Vita Eye status, or null to keep the current one. */
  status: PersonStatus | null;
  stayStatus: PersonStatus;
  stayReason: string | null;
}

const REMOVED: Omit<StayStanding, 'mobile'> = { status: 'INACTIVE', reason: 'Removed from Vita Stay' };

/**
 * What a Vita Stay standing does to a Vita Eye person, matched by 10-digit mobile.
 * - A change in Vita Stay (suspend, inactivate, allow again) is applied once, both ways.
 * - The first time a person is seen, Vita Stay can only restrict; it never re-allows someone
 *   an admin restricted in Vita Eye.
 * - A person Vita Stay has never listed (registered by hand) is left alone.
 * Returns null when nothing changes.
 */
export function standingChange(person: LinkedPerson, standing: StayStanding | undefined): StandingChange | null {
  if (!standing && !person.stayStatus) return null;
  const next = standing ?? { mobile: person.referenceId, ...REMOVED };
  const changedInStay = next.status !== person.stayStatus;
  const firstSeen = person.stayStatus === null;
  let status: PersonStatus | null = null;
  if (changedInStay && next.status !== person.status && (!firstSeen || next.status !== 'ACTIVE')) {
    status = next.status;
  }
  if (!changedInStay && next.reason === person.stayReason) return null;
  return { status, stayStatus: next.status, stayReason: next.reason };
}
