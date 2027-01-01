const configured = String(import.meta.env.VITE_VITA_EYE_PUBLIC_URL || '').replace(/\/$/, '');

/** A production build without the Vita Eye address cannot make an enrollment link. */
export const eyeUrlMissing = import.meta.env.PROD && !configured;

/** One person's own Vita Eye page for registering their face. The invite is signed for them alone. */
export const eyeEnrollUrl = (code, invite) => {
  const localFallback = import.meta.env.DEV && typeof window !== 'undefined'
    ? `${window.location.protocol}//${window.location.hostname}:3002`
    : '';
  const base = configured || localFallback;
  if (!base || !invite || !/^\d{12}$/.test(code || '')) return '';
  return `${base}/enroll/${code}#invite=${invite}`;
};

export const qrDataUrl = async (text) => {
  const QRCode = (await import('qrcode')).default;
  return QRCode.toDataURL(text, {
    errorCorrectionLevel: 'M',
    margin: 2,
    width: 280,
    color: { dark: '#0b1220', light: '#ffffff' },
  });
};
