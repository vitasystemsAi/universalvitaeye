/**
 * A suspended person who is recognised is stored as a KNOWN event with one of these resolutions.
 * It records why they were suspended at that moment, so paying later does not rewrite history.
 */
export const SUSPENDED_RENT = 'SUSPENDED_RENT_DUE';
export const SUSPENDED_OTHER = 'SUSPENDED_OTHER';
export const SUSPENDED_RESOLUTIONS = [SUSPENDED_RENT, SUSPENDED_OTHER];

export type SuspensionKind = 'RENT_DUE' | 'OTHER';

/** Vita Stay sends the hold reason as text, e.g. "Rent due 2026-12-05 is unpaid after the 3-day grace". */
export const suspensionResolution = (reason: string | null | undefined) =>
  /\b(rent|fee|dues?|unpaid)\b/i.test(String(reason ?? '')) ? SUSPENDED_RENT : SUSPENDED_OTHER;

export const suspensionKind = (resolution: string | null | undefined): SuspensionKind | null =>
  resolution === SUSPENDED_RENT ? 'RENT_DUE' : resolution === SUSPENDED_OTHER ? 'OTHER' : null;

/** Photos of registered people are never shown or kept, except the capture of a suspended person. */
export const photoHidden = (event: { eventType: string; resolution?: string | null }) =>
  event.eventType === 'KNOWN' && !suspensionKind(event.resolution);
