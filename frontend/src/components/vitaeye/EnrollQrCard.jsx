import { useEffect, useState } from 'react';
import { Alert, Box, Button, Typography } from '@mui/material';
import { useSnackbar } from 'notistack';

/**
 * Permanent hostel face-enrollment QR. The payload is the Vita Eye public URL
 * /enroll/{12-digit eye_link_code} — unique per hostel and stable for the life of the link code.
 */
export default function EnrollQrCard({ code, hostelName, linkLive = false }) {
  const { enqueueSnackbar } = useSnackbar();
  const [dataUrl, setDataUrl] = useState('');
  const configured = String(import.meta.env.VITE_VITA_EYE_PUBLIC_URL || '').replace(/\/$/, '');
  const localFallback = import.meta.env.DEV && typeof window !== 'undefined'
    ? `${window.location.protocol}//${window.location.hostname}:3002`
    : '';
  const missingProductionUrl = import.meta.env.PROD && !configured;
  const base = configured || localFallback;
  const enrollUrl = base && /^\d{12}$/.test(code || '') ? `${base}/enroll/${code}` : '';
  const showRawUrl = Boolean(enrollUrl) && !/localhost|127\.0\.0\.1/.test(enrollUrl);
  const canPrint = Boolean(linkLive && enrollUrl && dataUrl);

  useEffect(() => {
    let cancelled = false;
    if (!enrollUrl) {
      setDataUrl('');
      return undefined;
    }
    (async () => {
      try {
        const QRCode = (await import('qrcode')).default;
        const url = await QRCode.toDataURL(enrollUrl, {
          errorCorrectionLevel: 'M',
          margin: 2,
          width: 280,
          color: { dark: '#0b1220', light: '#ffffff' },
        });
        if (!cancelled) setDataUrl(url);
      } catch {
        if (!cancelled) setDataUrl('');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [enrollUrl]);

  if (missingProductionUrl) {
    return (
      <Alert severity="warning">
        Set VITE_VITA_EYE_PUBLIC_URL in the production frontend build so this PG can print its enrollment QR.
      </Alert>
    );
  }

  if (!enrollUrl) {
    return (
      <Typography variant="body2" color="text.secondary">
        The enrollment QR is not available for this PG yet.
      </Typography>
    );
  }

  const printQr = () => {
    if (!canPrint) return;
    const popup = window.open('', '_blank', 'noopener,noreferrer,width=480,height=640');
    if (!popup) {
      enqueueSnackbar('Allow pop-ups to print the enrollment QR.', { variant: 'warning' });
      return;
    }
    popup.document.write(`<!doctype html><html><head><title>Enrollment QR</title></head><body style="font-family:sans-serif;text-align:center;padding:24px">
      <h1>${hostelName || 'Vita Eye'}</h1>
      <p>Scan to enrol a face for this PG.</p>
      <img src="${dataUrl}" alt="Enrollment QR" width="280" height="280" />
      <script>window.onload = () => { window.print(); };</script>
    </body></html>`);
    popup.document.close();
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, gap: 2, alignItems: { sm: 'center' } }}>
      {dataUrl ? (
        <Box
          component="img"
          src={dataUrl}
          alt={`Vita Eye enrollment QR for ${hostelName || 'hostel'}`}
          sx={{ width: 180, height: 180, borderRadius: 1, border: '1px solid', borderColor: 'divider', bgcolor: '#fff' }}
        />
      ) : (
        <Box sx={{ width: 180, height: 180, borderRadius: 1, border: '1px dashed', borderColor: 'divider', display: 'grid', placeItems: 'center' }}>
          <Typography variant="caption" color="text.secondary">QR loading…</Typography>
        </Box>
      )}
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography fontWeight={750} sx={{ mb: 0.5 }}>Permanent face enrollment QR</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          Print and fix this at the desk. Tenants scan it, enter their mobile, confirm their name, capture five face angles, tick consent, and finish. Already enrolled tenants are told they are enrolled.
        </Typography>
        {showRawUrl && (
          <Typography
            variant="body2"
            sx={{ fontFamily: 'monospace', wordBreak: 'break-all', mb: 1, userSelect: 'all' }}
          >
            {enrollUrl}
          </Typography>
        )}
        {!linkLive && (
          <Alert severity="info" sx={{ mb: 1 }}>
            Test the Vita Eye connection first. Print stays off until the link is live.
          </Alert>
        )}
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
          <Button
            size="small"
            variant="outlined"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(enrollUrl);
                enqueueSnackbar('Enrollment link copied', { variant: 'success' });
              } catch {
                enqueueSnackbar('Copy failed. Select the link and copy it.', { variant: 'warning' });
              }
            }}
          >
            Copy link
          </Button>
          <Button size="small" variant="contained" disabled={!canPrint} onClick={printQr}>
            Print QR
          </Button>
        </Box>
      </Box>
    </Box>
  );
}
