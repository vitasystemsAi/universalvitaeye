import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle,
  Stack, TextField, Typography,
} from '@mui/material';
import { useSnackbar } from 'notistack';
import api, { extractData, getErrorMessage } from '../../services/api';
import useAuth from '../../hooks/useAuth';

const CLAIM_LABELS = {
  female_warden: 'Female warden',
  biometric: 'Biometric entry',
  ladies_floors: 'Ladies floors',
};

const SafetyClaimsAdminPanel = ({ hostelId }) => {
  const { isSuperAdmin } = useAuth();
  const { enqueueSnackbar } = useSnackbar();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  const load = useCallback(async () => {
    if (!isSuperAdmin) return;
    try {
      const res = await api.get(`/hostels/${hostelId}/safety-claims`);
      setData(extractData(res));
    } catch {
      setData(null);
    }
  }, [hostelId, isSuperAdmin]);

  useEffect(() => { load(); }, [load]);

  if (!isSuperAdmin || !data) return null;

  const claims = data.claims || data;
  const activeClaims = Object.entries(CLAIM_LABELS).filter(([key]) => Boolean(claims?.[key]));
  const status = data.status || (data.verified ? 'verified' : 'pending');

  const verify = async () => {
    setBusy(true);
    try {
      const res = await api.post(`/super-admin/hostels/${hostelId}/safety-claims/verify`);
      setData(extractData(res));
      enqueueSnackbar('Safety claims verified', { variant: 'success' });
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const reject = async () => {
    setBusy(true);
    try {
      const res = await api.post(`/super-admin/hostels/${hostelId}/safety-claims/reject`, {
        reason: rejectReason.trim() || undefined,
      });
      setData(extractData(res));
      setRejectOpen(false);
      setRejectReason('');
      enqueueSnackbar('Safety claims rejected', { variant: 'info' });
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box sx={{ mt: 2 }}>
      <Typography variant="h6" gutterBottom>Safety claims QA</Typography>
      <Alert severity={status === 'verified' ? 'success' : status === 'rejected' ? 'error' : 'info'} sx={{ mb: 1 }}>
        {status === 'verified'
          ? 'Safety claims are QA-verified and shown as public badges.'
          : status === 'rejected'
            ? (data.reject_reason || 'Safety claims were rejected.')
            : 'Review the owner-submitted safety claims before granting public badges.'}
      </Alert>
      <Stack direction="row" spacing={1} flexWrap="wrap" sx={{ mb: 1.5 }}>
        {activeClaims.length === 0 ? (
          <Typography variant="body2" color="text.secondary">No safety claims submitted for this hostel.</Typography>
        ) : activeClaims.map(([key, label]) => (
          <Chip key={key} size="small" label={label} variant="outlined" />
        ))}
      </Stack>
      <Stack direction="row" spacing={1}>
        <Button variant="contained" color="success" disabled={busy || activeClaims.length === 0} onClick={verify}>
          Verify claims
        </Button>
        <Button variant="outlined" color="error" disabled={busy || activeClaims.length === 0} onClick={() => setRejectOpen(true)}>
          Reject claims
        </Button>
      </Stack>

      <Dialog open={rejectOpen} onClose={() => { if (!busy) setRejectOpen(false); }} maxWidth="xs" fullWidth>
        <DialogTitle>Reject Safety Claims</DialogTitle>
        <DialogContent>
          <TextField
            fullWidth
            multiline
            rows={2}
            label="Reason"
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            sx={{ mt: 1 }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRejectOpen(false)} disabled={busy}>Cancel</Button>
          <Button variant="contained" color="error" disabled={busy} onClick={reject}>Reject</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default SafetyClaimsAdminPanel;
