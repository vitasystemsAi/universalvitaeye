import { useCallback, useEffect, useMemo, useState } from 'react';
import dayjs from 'dayjs';
import {
  Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle,
  MenuItem, Paper, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EventBusyIcon from '@mui/icons-material/EventBusy';
import { useSnackbar } from 'notistack';
import PageHeader from '../../components/common/PageHeader';
import DateField from '../../components/common/DateField';
import SearchBar from '../../components/common/SearchBar';
import InactivateTenantDialog from './InactivateTenantDialog';
import api, { extractPaginated, getErrorMessage } from '../../services/api';
import { dateInputRules, todayIso } from '../../utils/dateFormat';

const VacateNoticesPage = () => {
  const { enqueueSnackbar } = useSnackbar();
  const [tenants, setTenants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [openAdd, setOpenAdd] = useState(false);
  const [selectedTenantId, setSelectedTenantId] = useState('');
  const [vacateDate, setVacateDate] = useState(todayIso());
  const [saving, setSaving] = useState(false);
  const [vacateTarget, setVacateTarget] = useState(null);

  const loadTenants = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/tenants', { params: { status: 'active', limit: 500 } });
      setTenants(extractPaginated(data).data || []);
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [enqueueSnackbar]);

  useEffect(() => {
    loadTenants();
  }, [loadTenants]);

  const intimations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tenants
      .filter((t) => Boolean(t.move_out_date))
      .filter((t) => !q || [t.full_name, t.room?.room_number, t.hostel?.name].some((v) => String(v || '').toLowerCase().includes(q)))
      .sort((a, b) => String(a.move_out_date).localeCompare(String(b.move_out_date)));
  }, [tenants, search]);

  const availableToIntimate = useMemo(
    () => tenants.filter((t) => !t.move_out_date),
    [tenants],
  );

  const handleSaveIntimation = async () => {
    if (!selectedTenantId || !vacateDate) return;
    const tenant = tenants.find((row) => String(row.id) === String(selectedTenantId));
    if (!tenant) return;
    setSaving(true);
    try {
      await api.put(`/tenants/${selectedTenantId}`, { move_out_date: vacateDate }, { params: { hostelId: tenant.hostel_id, source: tenant.source || 'branch' } });
      enqueueSnackbar('Vacate intimation saved', { variant: 'success' });
      setOpenAdd(false);
      setSelectedTenantId('');
      setVacateDate(todayIso());
      loadTenants();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleClearIntimation = async (tenant) => {
    try {
      await api.put(`/tenants/${tenant.id}`, { move_out_date: null }, { params: { hostelId: tenant.hostel_id, source: tenant.source || 'branch' } });
      enqueueSnackbar('Vacate intimation cancelled', { variant: 'success' });
      loadTenants();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    }
  };

  const today = dayjs().startOf('day');

  return (
    <Box>
      <PageHeader
        title="Vacate Intimations"
        subtitle="On the vacate date the tenant is moved out, the bed is freed, the login is turned off, and the reader face is removed. Use Vacate Now to do that before the date."
        action={(
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setOpenAdd(true)}>
            Add Intimation
          </Button>
        )}
      />

      <Paper elevation={0} sx={{ border: '1px solid #E6E8EF', borderRadius: 3, overflow: 'hidden' }}>
        <Box sx={{ p: 1.5, borderBottom: '1px solid #E6E8EF', bgcolor: '#FAFBFD', display: 'flex', gap: 1.5 }}>
          <SearchBar
            placeholder="Search tenant, room, PG..."
            onSearch={setSearch}
            sx={{ flex: 1, maxWidth: 360 }}
          />
        </Box>
        <Table size="small">
          <TableHead>
            <TableRow sx={{ bgcolor: '#F8FAFC' }}>
              <TableCell>Tenant</TableCell>
              <TableCell>PG / Room</TableCell>
              <TableCell>Type</TableCell>
              <TableCell>Expected Vacate Date</TableCell>
              <TableCell>Days Left</TableCell>
              <TableCell align="right">Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={6} align="center" sx={{ py: 4 }}>Loading…</TableCell>
              </TableRow>
            ) : intimations.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} align="center" sx={{ py: 4, color: 'text.secondary' }}>
                  No vacate intimations recorded.
                </TableCell>
              </TableRow>
            ) : intimations.map((row) => {
              const daysLeft = dayjs(row.move_out_date).startOf('day').diff(today, 'day');
              return (
                <TableRow key={row.id} hover>
                  <TableCell>
                    <Typography fontWeight={600} variant="body2">{row.full_name}</Typography>
                  </TableCell>
                  <TableCell>
                    <Typography variant="body2">
                      {row.hostel?.name || '—'} · Room {row.room?.room_number || '—'} (Bed {row.bed?.bed_number || '—'})
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <Chip
                      size="small"
                      color={row.stay_type === 'daily' ? 'warning' : 'info'}
                      label={row.stay_type === 'daily' ? 'Guest Pay' : 'Notice'}
                    />
                  </TableCell>
                  <TableCell>{dayjs(row.move_out_date).format('DD/MM/YYYY')}</TableCell>
                  <TableCell>
                    <Chip
                      size="small"
                      color={daysLeft <= 0 ? 'error' : daysLeft <= 3 ? 'warning' : 'default'}
                      label={daysLeft <= 0 ? 'Due today / past' : `${daysLeft} day(s)`}
                    />
                  </TableCell>
                  <TableCell align="right">
                    <Stack direction="row" spacing={1} justifyContent="flex-end">
                      <Button size="small" variant="outlined" color="error" onClick={() => setVacateTarget(row)}>
                        Vacate Now
                      </Button>
                      <Button size="small" variant="text" onClick={() => handleClearIntimation(row)}>
                        Cancel
                      </Button>
                    </Stack>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Paper>

      <Dialog open={openAdd} onClose={() => !saving && setOpenAdd(false)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <EventBusyIcon color="warning" />
          Add Vacate Intimation
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField
              select
              fullWidth
              required
              label="Select Tenant"
              value={selectedTenantId}
              onChange={(e) => setSelectedTenantId(e.target.value)}
            >
              {availableToIntimate.map((t) => (
                <MenuItem key={t.id} value={t.id}>
                  {t.full_name} — Room {t.room?.room_number || '—'}
                </MenuItem>
              ))}
            </TextField>
            <DateField
              fullWidth
              required
              label="Expected Vacate Date"
              value={vacateDate}
              onChange={setVacateDate}
              min={todayIso()}
              helperText="dd/mm/yyyy"
              rules={dateInputRules({ required: true })}
            />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 1.5 }}>
          <Button onClick={() => setOpenAdd(false)} disabled={saving}>Cancel</Button>
          <Button
            variant="contained"
            onClick={handleSaveIntimation}
            disabled={saving || !selectedTenantId || !vacateDate}
          >
            {saving ? 'Saving…' : 'Save Intimation'}
          </Button>
        </DialogActions>
      </Dialog>

      <InactivateTenantDialog
        tenant={vacateTarget}
        onClose={() => setVacateTarget(null)}
        onDone={() => { setVacateTarget(null); loadTenants(); }}
      />
    </Box>
  );
};

export default VacateNoticesPage;
