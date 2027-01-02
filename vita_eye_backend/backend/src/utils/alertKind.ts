/**
 * What an alert is about, read from its title so that stored notifications need no extra column.
 * Suspended people come first everywhere; unrecognized people come next.
 */
export const SUSPENDED_TITLE = 'Suspended person seen';
export const UNRECOGNIZED_TITLE = 'Unrecognized person confirmed';

export type AlertKind = 'SUSPENDED' | 'UNRECOGNIZED' | 'OTHER';

export const alertKind = (title: string): AlertKind =>
  title.startsWith(SUSPENDED_TITLE) ? 'SUSPENDED' : title.startsWith(UNRECOGNIZED_TITLE) ? 'UNRECOGNIZED' : 'OTHER';
