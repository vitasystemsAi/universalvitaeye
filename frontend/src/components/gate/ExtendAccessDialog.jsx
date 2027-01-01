import { useEffect, useState } from 'react';
import dayjs from 'dayjs';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Grid,
  TextField,
  Typography,
} from '@mui/material';
import { useSnackbar } from 'notistack';
import api, { getErrorMessage } from '../../services/api';
import DateField from '../common/DateField';

const ExtendAccessDialog = ({ open, passId, tenantName, bioId, onClose, onDone }) => {
  const { enqueueSnackbar } = useSnackbar();
  const [days, setDays] = useState('3');
  const [untilDate, setUntilDate] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDays('3');
    setUntilDate('');
  }, [open]);

  const parsedDays = days.trim() !== '' ? Number(days) : null;
  const effectiveDate = untilDate
    ? dayjs(untilDate)
    : (parsedDays && Number.isInteger(parsedDays) && parsedDays >= 1 ? dayjs().startOf('day').add(parsedDays, 'day') : null);

  const handleSubmit = async () => {
    if (!passId) {
      enqueueSnackbar('No gate pass found for this tenant', { variant: 'error' });
      return;
    }
    const payload = {};
    if (untilDate) {
      const ahead = dayjs(untilDate).startOf('day').diff(dayjs().startOf('day'), 'day');
      if (ahead < 0 || ahead > 90) {
        enqueueSnackbar('Choose a date from today up to 90 days ahead', { variant: 'warning' });
        return;
      }
      payload.until_date = untilDate;
    } else if (parsedDays !== null) {
      if (!Number.isInteger(parsedDays) || parsedDays < 1 || parsedDays > 90) {
        enqueueSnackbar('Enter a valid number of days (1 to 90)', { variant: 'warning' });
        return;
      }
      payload.days = parsedDays;
    } else {
      enqueueSnackbar('Enter number of days or choose a date', { variant: 'warning' });
      return;
    }

    setSaving(true);
    try {
      const { data } = await api.post(`/gate/passes/${passId}/extend`, payload);
      const stillHeld = (data?.data || data)?.pass?.access === 'hold';
      enqueueSnackbar(data?.message || 'Access extended', { variant: stillHeld ? 'warning' : 'success' });
      onDone?.(data?.data || data);
      onClose();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={saving ? undefined : onClose} maxWidth="xs" fullWidth>
      <DialogTitle component="div">
        <Typography component="h2" variant="h6" fontWeight={700}>Extend Gate Access</Typography>
        <Typography variant="body2" color="text.secondary">
          {tenantName || 'Resident'}{bioId ? ` · Bio ID ${bioId}` : ''}
        </Typography>
      </DialogTitle>
      <DialogContent dividers sx={{ display: 'grid', gap: 2 }}>
        <Typography variant="body2" color="text.secondary">
          Enter either the <strong>number of days</strong> or pick an <strong>exact date</strong> for this tenant to use the gate while the due is pending. Supervisors can give extra time once for each unpaid due. The owner can give it again. The due stays payable.
        </Typography>
        <Grid container spacing={1.5}>
          <Grid item xs={12}>
            <TextField
              fullWidth
              size="small"
              type="number"
              label="Number of days"
              value={days}
              onChange={(event) => {
                setDays(event.target.value);
                if (event.target.value !== '') setUntilDate('');
              }}
              inputProps={{ min: 1, max: 90, step: 1 }}
              helperText="1 to 90 days from today"
            />
          </Grid>
          <Grid item xs={12}>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', textAlign: 'center', fontWeight: 700 }}>
              OR
            </Typography>
          </Grid>
          <Grid item xs={12}>
            <DateField
              label="Extend until date"
              value={untilDate}
              onChange={(value) => {
                setUntilDate(value);
                if (value) setDays('');
              }}
              size="small"
              helperText="dd/mm/yyyy"
            />
          </Grid>
        </Grid>
        {effectiveDate && effectiveDate.isValid() && (
          <Alert severity="info" sx={{ py: 0.5 }}>
            <Box>
              Access will stay open through <strong>{effectiveDate.format('DD/MM/YYYY')}</strong> ({Math.max(0, effectiveDate.startOf('day').diff(dayjs().startOf('day'), 'day'))} day(s) from today). If the due is still unpaid after that, the gate is restricted again automatically.
            </Box>
          </Alert>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 1.5 }}>
        <Button onClick={onClose} disabled={saving}>Cancel</Button>
        <Button variant="contained" disabled={saving || !effectiveDate?.isValid()} onClick={handleSubmit}>
          {saving ? 'Extending...' : 'Extend'}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default ExtendAccessDialog;
