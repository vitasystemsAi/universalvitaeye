const configured = String(import.meta.env.VITE_VITA_EYE_PUBLIC_URL || '').replace(/\/$/, '');

/** A production build without the Vita Eye address cannot make an enrollment link. */
export const eyeUrlMissing = import.meta.env.PROD && !configured;

/** The hostel's Vita Eye enrollment page, the same for tenants and staff. A mobile is only filled in for them. */
export const eyeEnrollUrl = (code, mobile = '') => {
  const localFallback = import.meta.env.DEV && typeof window !== 'undefined'
    ? `${window.location.protocol}//${window.location.hostname}:3002`
    : '';
  const base = configured || localFallback;
  if (!base || !/^\d{12}$/.test(code || '')) return '';
  return `${base}/enroll/${code}${mobile ? `#mobile=${mobile}` : ''}`;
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
