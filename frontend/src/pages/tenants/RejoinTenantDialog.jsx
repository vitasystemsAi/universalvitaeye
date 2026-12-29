import { useEffect, useState } from 'react';
import dayjs from 'dayjs';
import {
  Alert, Autocomplete, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography,
} from '@mui/material';
import { useSnackbar } from 'notistack';
import api, { extractData, getErrorMessage } from '../../services/api';
import { formatCurrency } from '../../utils/constants';
import { tenantDisplayName } from '../../utils/tenantDisplayName';
import DateField from '../../components/common/DateField';

const showDate = (value) => dayjs(value).format('DD/MM/YYYY');
const bedLabel = (bed) => `Room ${bed.room_number}, Bed ${bed.bed_number}`;

/** Bring a tenant back from the archive: when they return, and which bed they get. */
const RejoinTenantDialog = ({ tenant, onClose, onDone }) => {
  const { enqueueSnackbar } = useSnackbar();
  const [options, setOptions] = useState(null);
  const [date, setDate] = useState('');
  const [bed, setBed] = useState(null);
  const [saving, setSaving] = useState(false);
  const tenantId = tenant?.id;
  const hostelId = tenant?.hostel_id || tenant?.hostel?.id;

  useEffect(() => {
    if (!tenantId) return undefined;
    let current = true;
    setOptions(null);
    setBed(null);
    setDate(dayjs().format('YYYY-MM-DD'));
    api.get(`/tenants/${tenantId}/rejoin`, { params: { hostelId } })
      .then(({ data }) => {
        if (!current) return;
        const found = extractData(data);
        setOptions(found);
        setBed(found.vacant_beds.find((row) => row.id === found.last_bed_id) || null);
      })
      .catch((err) => {
        if (!current) return;
        enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
        onClose();
      });
    return () => { current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId, hostelId]);

  const today = dayjs().format('YYYY-MM-DD');
  const leftOn = options?.move_out_date && options.move_out_date <= today ? options.move_out_date : undefined;
  const continues = Boolean(date && options?.billed_until && options.billed_until > date);

  const confirm = async () => {
    setSaving(true);
    try {
      const { data } = await api.post(`/tenants/${tenantId}/rejoin`, { rejoin_date: date, bed_id: bed.id }, { params: { hostelId } });
      enqueueSnackbar(data?.message || 'Tenant rejoined', { variant: 'success', autoHideDuration: 8000 });
      onDone();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={Boolean(tenant)} onClose={saving ? undefined : onClose} maxWidth="sm" fullWidth PaperProps={{ sx: { borderRadius: 3 } }}>
      <DialogTitle>Rejoin {tenant ? tenantDisplayName(tenant) : ''}</DialogTitle>
      <DialogContent dividers>
        {!options ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}><CircularProgress size={24} /></Box>
        ) : (
          <Stack spacing={2} sx={{ pt: 0.5 }}>
            {leftOn && <Typography color="text.secondary">Left on {showDate(leftOn)}</Typography>}
            <DateField label="Rejoin date" size="small" value={date} onChange={setDate} min={leftOn} max={today} helperText="dd/mm/yyyy" />
            {options.vacant_beds.length ? (
              <Autocomplete
                size="small"
                options={options.vacant_beds}
                value={bed}
                onChange={(_, next) => setBed(next)}
                getOptionLabel={bedLabel}
                isOptionEqualToValue={(a, b) => a.id === b.id}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    label="Bed"
                    helperText={options.last_bed_id ? 'Their previous bed is free' : 'Their previous bed is not free. Choose another one.'}
                  />
                )}
              />
            ) : (
              <Alert severity="warning">There is no free bed in this PG. Free a bed first, then rejoin.</Alert>
            )}
            {date && (
              <Alert severity="info">
                {continues
                  ? `Rent is already billed up to ${showDate(options.billed_until)}, so it carries on from there.`
                  : `Rent of ${formatCurrency(options.monthly_rent)} starts from ${showDate(date)}. The months away are not billed.`}
              </Alert>
            )}
            {options.uses_face_gate && (
              <Alert severity="warning">Their face was removed when they left. Register it again after they rejoin, or the gate will not open.</Alert>
            )}
            {options.deposit_held <= 0 && (
              <Typography sx={{ fontSize: 13, color: '#64748B' }}>No security deposit is held for this tenant.</Typography>
            )}
          </Stack>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 1.5 }}>
        <Button onClick={onClose} disabled={saving}>Cancel</Button>
        <Button variant="contained" color="success" onClick={confirm} disabled={!options || !bed || !date || saving}>
          {saving ? 'Rejoining…' : 'Rejoin'}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default RejoinTenantDialog;
