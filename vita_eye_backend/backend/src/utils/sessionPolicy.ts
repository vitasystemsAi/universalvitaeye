import { env } from '../config/env';

const DAY_MS = 86400_000;

/** Added to the WebView user agent by the Android app (mobile/capacitor.config.json, appendUserAgent). */
const APP_USER_AGENT = /\bVitaEyeApp\b/;

/** The Android app stays signed in until it has not been used for this long. */
export const APP_IDLE_DAYS = 30;

export function isAppClient(userAgent: string | null | undefined): boolean {
  return Boolean(userAgent && APP_USER_AGENT.test(userAgent));
}

export function newSessionExpiry(userAgent: string | null, impersonatedBy: string | null, now = new Date()): Date {
  const days = isAppClient(userAgent) && !impersonatedBy ? APP_IDLE_DAYS : env.REFRESH_TOKEN_TTL_DAYS;
  return new Date(now.getTime() + days * DAY_MS);
}

/** Whether using this session keeps extending it. */
export function sessionSlides(session: { userAgent: string | null; impersonatedBy: string | null }): boolean {
  return !session.impersonatedBy && isAppClient(session.userAgent);
}

/**
 * App sessions slide forward on every refresh; browser and "view as" sessions keep their original
 * end date. Both the original sign-in and this request must come from the app, so a browser session
 * cannot be extended by changing its user agent.
 */
export function refreshedSessionExpiry(
  session: { userAgent: string | null; impersonatedBy: string | null; expiresAt: Date },
  userAgent: string | null,
  now = new Date(),
): Date {
  const slides = sessionSlides(session) && isAppClient(userAgent);
  return slides ? new Date(now.getTime() + APP_IDLE_DAYS * DAY_MS) : session.expiresAt;
}
