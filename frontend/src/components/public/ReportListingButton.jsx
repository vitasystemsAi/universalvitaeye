/**
 * BIC-044 — report a listing. Reporter identity is never shown to the PG.
 */
import { useState } from 'react';
import {
  Button, Dialog, DialogTitle, DialogContent, DialogActions,
  MenuItem, TextField, Typography,
} from '@mui/material';
import FlagOutlinedIcon from '@mui/icons-material/FlagOutlined';
import { useSnackbar } from 'notistack';
import api, { getErrorMessage } from '../../services/api';
import useAuth from '../../hooks/useAuth';

const REASONS = [
  { value: 'misleading_photos', label: 'Misleading photos' },
  { value: 'closed_pg', label: 'PG is closed / not operating' },
  { value: 'unsafe', label: 'Unsafe or concerning' },
  { value: 'duplicate', label: 'Duplicate listing' },
  { value: 'other', label: 'Other' },
];

const ReportListingButton = ({ code }) => {
  const { isAuthenticated } = useAuth();
  const { enqueueSnackbar } = useSnackbar();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('misleading_photos');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      await api.post(`/public/listings/${encodeURIComponent(code)}/report`, {
        reason,
        details,
      });
      enqueueSnackbar('Report sent. The PG will not see who reported it.', { variant: 'success' });
      setOpen(false);
      setDetails('');
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  if (!isAuthenticated) return null;

  return (
    <>
      <Button
        size="small"
        startIcon={<FlagOutlinedIcon fontSize="small" />}
        onClick={() => setOpen(true)}
        sx={{ textTransform: 'none' }}
      >
        Report listing
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>Report this listing</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Vita Stay reviews reports within 48 hours. Your name is never shown to the PG owner.
          </Typography>
          <TextField
            select
            fullWidth
            label="Reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            sx={{ mb: 2 }}
          >
            {REASONS.map((row) => (
              <MenuItem key={row.value} value={row.value}>{row.label}</MenuItem>
            ))}
          </TextField>
          <TextField
            fullWidth
            multiline
            minRows={3}
            label="Details"
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            helperText={reason === 'other' ? 'Required for “other”' : 'Optional'}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpen(false)}>Cancel</Button>
          <Button variant="contained" disabled={busy} onClick={submit}>Send report</Button>
        </DialogActions>
      </Dialog>
    </>
  );
};

export default ReportListingButton;
