import { useCallback, useEffect, useState } from 'react';
import {
  Button, Dialog, DialogActions, DialogContent, DialogTitle, Divider, MenuItem, Stack, TextField, Typography,
} from '@mui/material';
import { useSnackbar } from 'notistack';
import DateField from '../../components/common/DateField';
import api, { extractData, getErrorMessage } from '../../services/api';
import { isoToDisplay, todayIso } from '../../utils/dateFormat';

const KINDS = [['ac', 'AC'], ['ro', 'RO water'], ['pest', 'Pest control'], ['tank', 'Water tank'], ['fire', 'Fire safety'], ['other', 'Other']];

/** Work that repeats, such as RO service every 30 days. A job appears by itself a few days before. */
const ServicePlansDialog = ({ open, hostels, onClose }) => {
  const { enqueueSnackbar } = useSnackbar();
  const [plans, setPlans] = useState([]);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({});

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/maintenance/plans');
      setPlans(extractData(data) || []);
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    }
  }, [enqueueSnackbar]);

  useEffect(() => {
    if (!open) return;
    setForm({ hostel_id: hostels[0]?.id || '', name: '', kind: 'ro', every_days: 30, next_on: todayIso() });
    load();
  }, [open, hostels, load]);

  const run = async (work, message) => {
    setBusy(true);
    try {
      await work();
      enqueueSnackbar(message, { variant: 'success' });
      await load();
      return true;
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
      return false;
    } finally {
      setBusy(false);
    }
  };
  const add = async () => {
    if (await run(() => api.post('/maintenance/plans', form), 'Repeat service saved')) setForm((old) => ({ ...old, name: '' }));
  };
  const set = (field) => (event) => setForm((old) => ({ ...old, [field]: event.target.value }));

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth PaperProps={{ sx: { borderRadius: 3 } }}>
      <DialogTitle>Repeat services</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>A new job appears in Maintenance 3 days before each date.</Typography>
        <Stack spacing={1} divider={<Divider flexItem />}>
          {plans.map((row) => (
            <Stack key={row.id} direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
              <Typography variant="body2">
                <b>{row.name}</b> · every {row.every_days} days · next {isoToDisplay(row.next_on)}{hostels.length > 1 ? ` · ${row.hostel?.name || ''}` : ''}
              </Typography>
              <Button size="small" color="error" disabled={busy} onClick={() => run(() => api.delete(`/maintenance/plans/${row.id}`), 'Repeat service stopped')}>Stop</Button>
            </Stack>
          ))}
          {!plans.length && <Typography variant="body2">No repeat services yet.</Typography>}
        </Stack>
        <Typography variant="subtitle2" sx={{ mt: 3, mb: 1.5 }}>Add one</Typography>
        <Stack spacing={2}>
          {hostels.length > 1 && (
            <TextField select size="small" label="PG" value={form.hostel_id || ''} onChange={set('hostel_id')}>
              {hostels.map((row) => <MenuItem key={row.id} value={row.id}>{row.name}</MenuItem>)}
            </TextField>
          )}
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField size="small" fullWidth label="Name" placeholder="RO filter service" value={form.name || ''} onChange={set('name')} />
            <TextField select size="small" fullWidth label="Type" value={form.kind || 'other'} onChange={set('kind')}>
              {KINDS.map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
            </TextField>
          </Stack>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField size="small" fullWidth type="number" label="Every how many days" value={form.every_days ?? ''} onChange={set('every_days')} inputProps={{ min: 1 }} />
            <DateField size="small" fullWidth label="Next date" value={form.next_on || ''} onChange={(value) => setForm((old) => ({ ...old, next_on: value }))} />
          </Stack>
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose}>Close</Button>
        <Button variant="contained" disabled={busy || !form.name?.trim() || !(Number(form.every_days) >= 1) || !form.next_on || !form.hostel_id} onClick={add}>Add</Button>
      </DialogActions>
    </Dialog>
  );
};

export default ServicePlansDialog;
