/**
 * BIC-038 — owner submits PAN and UPI or a cancelled cheque. Admin verifies before publish.
 */
import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent,
  DialogTitle, Stack, TextField, Typography,
} from '@mui/material';
import { useSnackbar } from 'notistack';
import api, { extractData, getErrorMessage } from '../../services/api';
import useAuth from '../../hooks/useAuth';

const OwnerKycPanel = ({ hostelId, onStatusChange }) => {
  const { isSuperAdmin } = useAuth();
  const { enqueueSnackbar } = useSnackbar();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);
  const [pan, setPan] = useState('');
  const [gstin, setGstin] = useState('');
  const [upi, setUpi] = useState('');
  const [file, setFile] = useState(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get(`/hostels/${hostelId}/owner-kyc`);
      setStatus(extractData(res));
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [hostelId, enqueueSnackbar]);

  useEffect(() => { load(); }, [load]);

  const submit = async () => {
    setBusy(true);
    try {
      const form = new FormData();
      form.append('pan', pan.trim().toUpperCase());
      if (gstin.trim()) form.append('gstin', gstin.trim().toUpperCase());
      if (upi.trim()) form.append('upi', upi.trim());
      if (file) form.append('bank_proof', file);
      const res = await api.post(`/hostels/${hostelId}/owner-kyc`, form);
      setStatus(extractData(res));
      setPan('');
      setFile(null);
      onStatusChange?.();
      enqueueSnackbar('KYC submitted for verification', { variant: 'success' });
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const verifyKyc = async () => {
    setBusy(true);
    try {
      const res = await api.post(`/super-admin/hostels/${hostelId}/owner-kyc/verify`);
      setStatus(extractData(res));
      onStatusChange?.();
      enqueueSnackbar('Owner KYC verified', { variant: 'success' });
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const rejectKyc = async () => {
    setBusy(true);
    try {
      const res = await api.post(`/super-admin/hostels/${hostelId}/owner-kyc/reject`, {
        reason: rejectReason.trim() || undefined,
      });
      setStatus(extractData(res));
      setRejectOpen(false);
      setRejectReason('');
      onStatusChange?.();
      enqueueSnackbar('Owner KYC rejected', { variant: 'info' });
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 2 }}>
        <CircularProgress size={28} />
      </Box>
    );
  }

  const state = status?.status || 'none';
  const severity = state === 'verified' ? 'success' : state === 'rejected' ? 'error' : 'info';
  const copy = {
    none: 'Add PAN and a UPI ID or cancelled cheque before this PG can be published.',
    submitted: 'Submitted. Vita Stay will verify the proof before the listing can go public.',
    verified: 'Owner identity is verified. You can publish when the photo pack is ready.',
    rejected: status?.reject_reason || 'Verification was rejected. Update the details and submit again.',
  }[state];

  return (
    <Box sx={{ mt: 2 }}>
      <Typography variant="h6" gutterBottom>Owner verification</Typography>
      <Alert severity={severity} sx={{ mb: 1.5 }}>{copy}</Alert>
      {isSuperAdmin && state === 'submitted' && (
        <Stack direction="row" spacing={1} sx={{ mb: 1.5 }}>
          <Button variant="contained" color="success" disabled={busy} onClick={verifyKyc}>
            Verify KYC
          </Button>
          <Button variant="outlined" color="error" disabled={busy} onClick={() => setRejectOpen(true)}>
            Reject KYC
          </Button>
        </Stack>
      )}
      {isSuperAdmin && state === 'verified' && (
        <Stack direction="row" spacing={1} sx={{ mb: 1.5 }}>
          <Button variant="outlined" color="error" size="small" disabled={busy} onClick={() => setRejectOpen(true)}>
            Revoke / Reject KYC
          </Button>
        </Stack>
      )}
      {isSuperAdmin && (status?.pan || status?.gstin || status?.upi) && (
        <Stack spacing={0.25} sx={{ mb: 1.5 }}>
          {status.pan ? <Typography variant="body2"><strong>PAN:</strong> {status.pan}</Typography> : null}
          {status.gstin ? <Typography variant="body2"><strong>GSTIN:</strong> {status.gstin}</Typography> : null}
          {status.upi ? <Typography variant="body2"><strong>UPI:</strong> {status.upi}</Typography> : null}
        </Stack>
      )}
      {state !== 'verified' && (
        <Stack spacing={1.25}>
          <TextField
            label="PAN"
            value={pan}
            onChange={(e) => setPan(e.target.value.toUpperCase())}
            inputProps={{ maxLength: 10 }}
            placeholder="ABCDE1234F"
          />
          <TextField
            label="GSTIN (optional)"
            value={gstin}
            onChange={(e) => setGstin(e.target.value.toUpperCase())}
            inputProps={{ maxLength: 15 }}
          />
          <TextField
            label="UPI ID"
            value={upi}
            onChange={(e) => setUpi(e.target.value)}
            placeholder="name@oksbi"
            helperText="Or upload a cancelled cheque below"
          />
          <Button variant="outlined" component="label" disabled={busy}>
            {file ? file.name : 'Upload cancelled cheque'}
            <input
              hidden
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
            />
          </Button>
          <Button variant="contained" disabled={busy || pan.trim().length < 10} onClick={submit}>
            Submit for verification
          </Button>
        </Stack>
      )}
      <Dialog open={rejectOpen} onClose={() => { if (!busy) setRejectOpen(false); }} maxWidth="xs" fullWidth>
        <DialogTitle>Reject Owner KYC</DialogTitle>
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
          <Button variant="contained" color="error" disabled={busy} onClick={rejectKyc}>Reject</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default OwnerKycPanel;
