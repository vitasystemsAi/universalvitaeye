import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Divider, Typography,
} from '@mui/material';
import { useSnackbar } from 'notistack';
import api, { extractData, getErrorMessage } from '../../services/api';
import { eyeEnrollUrl, eyeUrlMissing, qrDataUrl } from '../../utils/eyeEnroll';

const POLL_MS = 5000;

/**
 * Face enrollment for one staff member, using the mobile on their record. It is the same Vita Eye
 * page tenants use. The dialog keeps checking, so it turns green as soon as the face is saved.
 */
export default function StaffFaceDialog({ staff, onClose, onEnrolled }) {
  const { enqueueSnackbar } = useSnackbar();
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const [qr, setQr] = useState('');
  const wasEnrolled = useRef(null);
  const staffId = staff?.id;

  const load = useCallback(async () => {
    const data = extractData(await api.get(`/staff/${staffId}/face-enrollment`));
    if (wasEnrolled.current === false && data.vita_eye.enrolled) {
      enqueueSnackbar(`${data.name}'s face is registered`, { variant: 'success' });
      onEnrolled?.();
    }
    wasEnrolled.current = data.vita_eye.enrolled;
    return data;
  }, [staffId, enqueueSnackbar, onEnrolled]);

  useEffect(() => {
    if (!staffId) return undefined;
    let stopped = false;
    let timer = null;
    wasEnrolled.current = null;
    setInfo(null);
    setError('');
    const tick = async () => {
      let next = null;
      try {
        next = await load();
        if (stopped) return;
        setInfo(next);
        setError('');
      } catch (err) {
        if (stopped) return;
        setError(getErrorMessage(err));
      }
      if (!next || (!next.vita_eye.enrolled && !next.blocked_reason)) timer = setTimeout(tick, POLL_MS);
    };
    tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [staffId, load]);

  const enrolled = Boolean(info?.vita_eye.enrolled);
  const url = info?.link_code ? eyeEnrollUrl(info.link_code, info.mobile) : '';

  useEffect(() => {
    let cancelled = false;
    setQr('');
    if (url) qrDataUrl(url).then((data) => { if (!cancelled) setQr(data); }).catch(() => {});
    return () => { cancelled = true; };
  }, [url]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      enqueueSnackbar('Enrollment link copied', { variant: 'success' });
    } catch {
      enqueueSnackbar('Copy failed. Open the link instead.', { variant: 'warning' });
    }
  };

  const bioId = staff?.bio_id;

  return (
    <Dialog open={Boolean(staff)} onClose={onClose} maxWidth="xs" fullWidth PaperProps={{ sx: { borderRadius: 3 } }}>
      <DialogTitle>Face enrollment</DialogTitle>
      <DialogContent>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        {!info && !error && <Box sx={{ display: 'grid', placeItems: 'center', py: 4 }}><CircularProgress size={28} /></Box>}
        {info && (
          <>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, mb: 2 }}>
              <Box sx={{ minWidth: 0 }}>
                <Typography fontWeight={750}>{info.name}</Typography>
                <Typography variant="body2" color="text.secondary">{info.mobile || 'No mobile number'} · {info.hostel_name}</Typography>
              </Box>
              <Chip size="small" color={enrolled ? 'success' : 'default'} label={enrolled ? 'Enrolled' : 'Not enrolled'} />
            </Box>
            {enrolled && (
              <Alert severity="success">{info.vita_eye.face_count} face photos are saved in Vita Eye. Nothing more to do.</Alert>
            )}
            {!enrolled && info.blocked_reason && <Alert severity="warning">{info.blocked_reason}</Alert>}
            {!enrolled && !info.blocked_reason && !info.link_code && (
              <Alert severity="info">
                Ask them to scan the enrollment QR at the desk and enter {info.mobile}. Only the PG owner can open the link from here.
              </Alert>
            )}
            {!enrolled && info.link_code && eyeUrlMissing && (
              <Alert severity="warning">Set VITE_VITA_EYE_PUBLIC_URL in the production frontend build to show the enrollment link.</Alert>
            )}
            {!enrolled && url && (
              <Box sx={{ textAlign: 'center' }}>
                {qr && (
                  <Box
                    component="img"
                    src={qr}
                    alt={`Face enrollment QR for ${info.name}`}
                    sx={{ width: 200, height: 200, borderRadius: 1, border: '1px solid', borderColor: 'divider', bgcolor: '#fff' }}
                  />
                )}
                <Typography variant="body2" color="text.secondary" sx={{ my: 1.5, textAlign: 'left' }}>
                  They scan this with their phone. Their mobile is already filled in. They confirm their name, capture
                  straight, left and right, tick consent and finish. This window updates on its own.
                </Typography>
                <Box sx={{ display: 'flex', gap: 1, justifyContent: 'center' }}>
                  <Button size="small" variant="outlined" onClick={copy}>Copy link</Button>
                  <Button size="small" variant="contained" component="a" href={url} target="_blank" rel="noopener noreferrer">Open here</Button>
                </Box>
              </Box>
            )}
          </>
        )}
        {bioId && (
          <>
            <Divider sx={{ my: 2 }} />
            <Typography variant="body2" fontWeight={700}>Gate reader (eSSL)</Typography>
            <Typography variant="body2" color="text.secondary">
              The reader keeps its own copy. Scan the admin face on it, enter Bio ID <b>#{bioId}</b>, then capture their face.
            </Typography>
          </>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}
