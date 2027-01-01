import { useCallback, useEffect, useMemo, useState } from 'react';
import dayjs from 'dayjs';
import {
  Alert, Autocomplete, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle,
  Paper, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import TableScroll from '../../components/common/TableScroll';
import EventBusyIcon from '@mui/icons-material/EventBusy';
import { useSnackbar } from 'notistack';
import PageHeader from '../../components/common/PageHeader';
import DateField from '../../components/common/DateField';
import SearchBar from '../../components/common/SearchBar';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import InactivateTenantDialog from './InactivateTenantDialog';
import api, { extractData, extractPaginated, getErrorMessage } from '../../services/api';
import { isoToDisplay, todayIso } from '../../utils/dateFormat';
import { formatCurrency } from '../../utils/constants';

const VacateNoticesPage = () => {
  const { enqueueSnackbar } = useSnackbar();
  const [tenants, setTenants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [openAdd, setOpenAdd] = useState(false);
  const [picked, setPicked] = useState(null);
  const [editing, setEditing] = useState(null);
  const [vacateDate, setVacateDate] = useState('');
  const [requests, setRequests] = useState([]);
  const [answering, setAnswering] = useState(null);
  const [reason, setReason] = useState('');
  const [clearTarget, setClearTarget] = useState(null);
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

  const loadRequests = useCallback(() => api.get('/ops/notices', { skipPageError: true })
    .then(({ data }) => setRequests(extractData(data) || []))
    .catch(() => setRequests([])), []);

  useEffect(() => {
    loadTenants();
    loadRequests();
  }, [loadTenants, loadRequests]);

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

  const openDate = (tenant = null) => {
    setPicked(tenant);
    setEditing(tenant);
    setVacateDate(tenant?.move_out_date || '');
    setOpenAdd(true);
  };

  const run = async (work, message) => {
    setSaving(true);
    try {
      await work();
      enqueueSnackbar(message, { variant: 'success' });
      setOpenAdd(false);
      setClearTarget(null);
      setAnswering(null);
      loadTenants();
      loadRequests();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };
  const saveDate = (tenant, date, message) => run(() => api.put(
    `/tenants/${tenant.id}`, { move_out_date: date }, { params: { hostelId: tenant.hostel_id, source: tenant.source || 'branch' } },
  ), message);
  const openAnswer = (row, approve) => {
    setAnswering({ row, approve });
    setVacateDate(row.last_day || row.notice.date);
    setReason('');
  };
  const sendAnswer = () => run(
    () => api.post(`/ops/notice/${answering.row.id}/${answering.approve ? 'approve' : 'reject'}`, answering.approve ? { last_day: vacateDate } : { reason: reason.trim() }),
    answering.approve ? 'Vacate date set, and the tenant has been told' : 'Request rejected, and the tenant has been told',
  );

  const today = dayjs().startOf('day');

  return (
    <Box>
      <PageHeader
        title="Vacate Intimations"
        subtitle="On the vacate date the tenant is moved out, the bed is freed, the login is turned off, and the reader face is removed. If rent is unpaid they stay active and you get a notification. Use Vacate Now to do that before the date."
        actionLabel="Add Intimation"
        onAction={() => openDate()}
      />

      {requests.map((row) => (
        <Alert
          key={row.id}
          severity="warning"
          sx={{ mb: 1.5, borderRadius: 3 }}
          action={(
            <Stack direction="row" spacing={0.5}>
              <Button color="inherit" size="small" onClick={() => openAnswer(row, true)}>Approve</Button>
              <Button color="inherit" size="small" onClick={() => openAnswer(row, false)}>Reject</Button>
            </Stack>
          )}
        >
          <b>{row.tenant.full_name}</b>{row.tenant.room_number ? ` (Room ${row.tenant.room_number})` : ''} asked to leave{row.last_day ? ` on ${isoToDisplay(row.last_day)}` : ''}.
          {' '}Notice period {row.notice.label}, ends {isoToDisplay(row.notice.date)}.
          {row.outstanding > 0 ? ` Owes ${formatCurrency(row.outstanding)}.` : ' No rent due.'}
        </Alert>
      ))}

      <Paper elevation={0} sx={{ border: '1px solid #E6E8EF', borderRadius: 3, overflow: 'hidden' }}>
        <Box sx={{ p: 1.5, borderBottom: '1px solid #E6E8EF', bgcolor: '#FAFBFD', display: 'flex', gap: 1.5 }}>
          <SearchBar
            placeholder="Search tenant, room, PG..."
            onSearch={setSearch}
            sx={{ flex: 1, maxWidth: 360 }}
          />
        </Box>
        <TableScroll minWidth={720}>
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
                    {(Number(row.rent_owing) || 0) + (Number(row.old_due_owing) || 0) > 0 && (
                      <Chip
                        size="small"
                        sx={{ ml: 0.5, bgcolor: '#FDECEC', color: '#DC2626', fontWeight: 700 }}
                        label={`Unpaid ${formatCurrency((Number(row.rent_owing) || 0) + (Number(row.old_due_owing) || 0))}`}
                      />
                    )}
                  </TableCell>
                  <TableCell align="right">
                    <Stack direction="row" spacing={1} justifyContent="flex-end">
                      <Button size="small" variant="outlined" color="error" onClick={() => setVacateTarget(row)}>
                        Vacate Now
                      </Button>
                      <Button size="small" variant="text" onClick={() => openDate(row)}>
                        Change date
                      </Button>
                      <Button size="small" variant="text" onClick={() => setClearTarget(row)}>
                        Cancel
                      </Button>
                    </Stack>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        </TableScroll>
      </Paper>

      <Dialog open={openAdd} onClose={() => !saving && setOpenAdd(false)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <EventBusyIcon color="warning" />
          {editing ? `Vacate date for ${editing.full_name}` : 'Add Vacate Intimation'}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            {!editing && (
              <Autocomplete
                options={availableToIntimate}
                value={picked}
                onChange={(_, tenant) => setPicked(tenant)}
                getOptionLabel={(row) => `${row.full_name} · Room ${row.room?.room_number || '—'}`}
                isOptionEqualToValue={(one, two) => one.id === two.id && one.hostel_id === two.hostel_id}
                renderOption={(props, row) => <li {...props} key={`${row.hostel_id}-${row.id}`}>{row.full_name} · Room {row.room?.room_number || '—'}</li>}
                renderInput={(params) => <TextField {...params} required label="Tenant" placeholder="Type a name or room" />}
              />
            )}
            <DateField
              fullWidth
              required
              label="Expected Vacate Date"
              value={vacateDate}
              onChange={setVacateDate}
              min={todayIso()}
              helperText="dd/mm/yyyy"
            />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 1.5 }}>
          <Button onClick={() => setOpenAdd(false)} disabled={saving}>Cancel</Button>
          <Button
            variant="contained"
            onClick={() => saveDate(picked, vacateDate, 'Vacate date saved')}
            disabled={saving || !picked || !vacateDate}
          >
            {saving ? 'Saving…' : 'Save date'}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={Boolean(answering)} onClose={() => !saving && setAnswering(null)} maxWidth="xs" fullWidth>
        <DialogTitle>{answering?.approve ? 'Approve' : 'Reject'} {answering?.row.tenant.full_name}&apos;s request?</DialogTitle>
        <DialogContent>
          {answering?.approve ? (
            <DateField fullWidth sx={{ mt: 1 }} label="Last day" value={vacateDate} min={todayIso()} onChange={setVacateDate} helperText="dd/mm/yyyy" />
          ) : (
            <TextField fullWidth multiline minRows={2} sx={{ mt: 1 }} label="Reason (the tenant will see it)" value={reason} onChange={(event) => setReason(event.target.value)} />
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 1.5 }}>
          <Button onClick={() => setAnswering(null)} disabled={saving}>Back</Button>
          <Button variant="contained" color={answering?.approve ? 'primary' : 'error'} disabled={saving || (answering?.approve && !vacateDate)} onClick={sendAnswer}>
            {answering?.approve ? 'Approve' : 'Reject'}
          </Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog
        open={Boolean(clearTarget)}
        title="Cancel this vacate date?"
        message={`${clearTarget?.full_name || 'The tenant'} will stay, and will not be moved out on ${clearTarget ? isoToDisplay(clearTarget.move_out_date) : ''}.`}
        confirmLabel="Yes, they are staying"
        cancelLabel="Back"
        loading={saving}
        onConfirm={() => saveDate(clearTarget, null, 'Vacate date cancelled')}
        onCancel={() => setClearTarget(null)}
      />

      <InactivateTenantDialog
        tenant={vacateTarget}
        onClose={() => setVacateTarget(null)}
        onDone={() => { setVacateTarget(null); loadTenants(); }}
      />
    </Box>
  );
};

export default VacateNoticesPage;
