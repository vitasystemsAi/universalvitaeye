/**
 * BIC-045 — tenant SOS: confirm, then tel: dialer / notify owner. No fake 112 API.
 */
import { useCallback, useState } from 'react';
import {
  Box, Button, Dialog, DialogActions, DialogContent, DialogTitle,
  Stack, Typography, alpha, CircularProgress,
} from '@mui/material';
import SosIcon from '@mui/icons-material/Sos';
import PhoneIcon from '@mui/icons-material/Phone';
import LocalPoliceIcon from '@mui/icons-material/LocalPolice';
import NotificationsActiveIcon from '@mui/icons-material/NotificationsActive';
import PersonIcon from '@mui/icons-material/Person';
import { useSnackbar } from 'notistack';
import api, { extractData, getErrorMessage } from '../../services/api';

const ACTION_META = {
  call_warden: {
    title: 'Call warden / PG?',
    body: 'This opens your phone dialer. Vita Stay does not place the call.',
    icon: PhoneIcon,
  },
  call_police: {
    title: 'Call police?',
    body: 'This opens your phone dialer to the local emergency number (usually 112). Vita Stay does not place the call.',
    icon: LocalPoliceIcon,
  },
  notify_owner: {
    title: 'Notify the owner?',
    body: 'We will alert the property owner in-app. You can share your location if you allow it.',
    icon: NotificationsActiveIcon,
  },
  personal: {
    title: 'Call emergency contact?',
    body: 'This opens your phone dialer. Vita Stay does not place the call.',
    icon: PersonIcon,
  },
};

const readLocation = () => new Promise((resolve) => {
  if (!navigator.geolocation) {
    resolve({ latitude: null, longitude: null, location_shared: false });
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (pos) => resolve({
      latitude: pos.coords.latitude,
      longitude: pos.coords.longitude,
      location_shared: true,
    }),
    () => resolve({ latitude: null, longitude: null, location_shared: false }),
    { enableHighAccuracy: true, timeout: 8000, maximumAge: 60_000 },
  );
});

const TenantSosPanel = ({ initialContacts = null }) => {
  const { enqueueSnackbar } = useSnackbar();
  const [open, setOpen] = useState(false);
  const [contacts, setContacts] = useState(initialContacts);
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState(null);
  const [busy, setBusy] = useState(false);

  const loadContacts = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/tenant/sos/contacts');
      setContacts(extractData(data));
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
      setOpen(false);
    } finally {
      setLoading(false);
    }
  }, [enqueueSnackbar]);

  const openPanel = async () => {
    setOpen(true);
    setPending(null);
    if (!contacts) await loadContacts();
    try {
      await api.post('/tenant/sos/tap', { action: 'open' });
    } catch {
      /* logging open is best-effort */
    }
  };

  const confirmAction = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      const loc = pending.action === 'notify_owner'
        ? await readLocation()
        : { latitude: null, longitude: null, location_shared: false };

      if (pending.action !== 'personal') {
        await api.post('/tenant/sos/tap', {
          action: pending.action,
          ...loc,
        });
      }

      if (pending.tel) {
        window.location.href = pending.tel;
      } else if (pending.action === 'notify_owner') {
        enqueueSnackbar(
          loc.location_shared
            ? 'Owner notified with your location'
            : 'Owner notified (location not shared)',
          { variant: 'success' },
        );
      }
      setPending(null);
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const meta = pending ? ACTION_META[pending.kind || pending.action] : null;

  return (
    <>
      <Button
        variant="contained"
        color="error"
        size="large"
        startIcon={<SosIcon />}
        onClick={openPanel}
        sx={{
          fontWeight: 800,
          letterSpacing: 0.4,
          px: 2.5,
          py: 1.25,
          boxShadow: (t) => `0 8px 24px ${alpha(t.palette.error.main, 0.35)}`,
        }}
      >
        SOS
      </Button>

      <Dialog open={open} onClose={() => !busy && setOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle sx={{ fontWeight: 800 }}>Emergency</DialogTitle>
        <DialogContent>
          {loading || !contacts ? (
            <Box sx={{ py: 4, display: 'grid', placeItems: 'center' }}>
              <CircularProgress size={28} />
            </Box>
          ) : pending && meta ? (
            <Stack spacing={1.5}>
              <Typography fontWeight={700}>{meta.title}</Typography>
              <Typography variant="body2" color="text.secondary">{meta.body}</Typography>
              {pending.phone && (
                <Typography variant="body2">
                  Number: <strong>{pending.phone}</strong>
                </Typography>
              )}
            </Stack>
          ) : (
            <Stack spacing={1.25}>
              <Typography variant="body2" color="text.secondary">
                Confirm before calling. Dialer opens on your device — we do not place the call.
              </Typography>
              {contacts.notes && (
                <Typography variant="caption" color="text.secondary">{contacts.notes}</Typography>
              )}
              <Button
                fullWidth
                variant="outlined"
                color="error"
                startIcon={<PhoneIcon />}
                disabled={!contacts.warden?.tel}
                onClick={() => setPending({
                  action: 'call_warden',
                  kind: 'call_warden',
                  tel: contacts.warden?.tel,
                  phone: contacts.warden?.phone,
                })}
              >
                {contacts.warden?.label || 'Call warden / PG'}
              </Button>
              <Button
                fullWidth
                variant="outlined"
                color="error"
                startIcon={<LocalPoliceIcon />}
                disabled={!contacts.police?.tel}
                onClick={() => setPending({
                  action: 'call_police',
                  kind: 'call_police',
                  tel: contacts.police?.tel,
                  phone: contacts.police?.phone,
                })}
              >
                {contacts.police?.label || 'Call police'}
              </Button>
              {contacts.personal_emergency?.tel && (
                <Button
                  fullWidth
                  variant="outlined"
                  startIcon={<PersonIcon />}
                  onClick={() => setPending({
                    action: 'personal',
                    kind: 'personal',
                    tel: contacts.personal_emergency.tel,
                    phone: contacts.personal_emergency.phone,
                  })}
                >
                  {contacts.personal_emergency.label}
                </Button>
              )}
              <Button
                fullWidth
                variant="contained"
                color="warning"
                startIcon={<NotificationsActiveIcon />}
                onClick={() => setPending({
                  action: 'notify_owner',
                  kind: 'notify_owner',
                })}
              >
                Notify owner
              </Button>
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          {pending ? (
            <>
              <Button onClick={() => setPending(null)} disabled={busy}>Back</Button>
              <Button variant="contained" color="error" onClick={confirmAction} disabled={busy}>
                {busy ? 'Working…' : 'Confirm'}
              </Button>
            </>
          ) : (
            <Button onClick={() => setOpen(false)}>Close</Button>
          )}
        </DialogActions>
      </Dialog>
    </>
  );
};

export default TenantSosPanel;
