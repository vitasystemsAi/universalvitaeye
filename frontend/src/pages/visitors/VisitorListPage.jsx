import { useEffect, useState, useCallback } from 'react';
import { usePersistentState } from '../../hooks/usePersistentState';
import {
  Box, TextField, MenuItem, Dialog, DialogTitle, DialogContent, DialogActions,
  Alert, Autocomplete, Button, Grid, CircularProgress, Stack, Typography,
} from '@mui/material';
import { useForm, Controller } from 'react-hook-form';
import { useSnackbar } from 'notistack';
import dayjs from 'dayjs';
import PageHeader from '../../components/common/PageHeader';
import DataTable from '../../components/common/DataTable';
import StatusChip from '../../components/common/StatusChip';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import useAuth from '../../hooks/useAuth';
import api, { extractData, extractPaginated, getErrorMessage } from '../../services/api';
import { DEFAULT_PAGE_SIZE, getMediaUrl } from '../../utils/constants';
import { bindPhone } from '../../utils/phoneInput';
import { atmosphereFilterSx, atmosphereSelectMenuProps } from '../../styles/atmosphere';
import LazyAvatar from '../../components/common/LazyAvatar';

const STATUS_LABELS = { pending: 'Waiting for approval', approved: 'Approved', rejected: 'Rejected', checked_in: 'Inside', checked_out: 'Left' };

const VisitorListPage = () => {
  const { enqueueSnackbar } = useSnackbar();
  const { user, isTenant, isOwner, isSupervisor, isStaff } = useAuth();
  const canManage = isOwner || isSupervisor || (isStaff && Boolean(user?.allowed_pages?.includes?.('guests')));
  // Gate staff take a photo, and the resident's code lets the guest in.
  const atGate = isStaff && !canManage;
  const [rows, setRows] = useState([]);
  const [hostels, setHostels] = useState([]);
  const [residents, setResidents] = useState([]);
  const [resident, setResident] = useState(null);
  const [photo, setPhoto] = useState(null);
  const [otpFor, setOtpFor] = useState(null);
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = usePersistentState('page', 0);
  const [rowsPerPage, setRowsPerPage] = usePersistentState('rowsPerPage', DEFAULT_PAGE_SIZE);
  const [totalCount, setTotalCount] = useState(0);
  const [statusFilter, setStatusFilter] = usePersistentState('statusFilter', '');
  const [dayFilter, setDayFilter] = usePersistentState('dayFilter', '');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const { register, handleSubmit, control, reset, watch, formState: { errors } } = useForm({
    defaultValues: {
      hostel_id: '', tenant_id: '', visitor_name: '', visitor_phone: '', visitor_id_type: 'aadhar',
      visitor_id_number: '', purpose: '', expected_in_time: dayjs().format('YYYY-MM-DDTHH:mm'),
    },
  });
  const hostelForVisit = watch('hostel_id');

  useEffect(() => {
    if (isTenant || !dialogOpen || (!atGate && !hostelForVisit)) return;
    setResident(null);
    api.get('/visitors/residents', { params: { hostelId: hostelForVisit || undefined } })
      .then(({ data }) => setResidents(extractData(data) || []))
      .catch(() => setResidents([]));
  }, [hostelForVisit, isTenant, atGate, dialogOpen]);

  useEffect(() => {
    if (!canManage) return;
    api.get('/hostels', { params: { limit: 100 } })
      .then(({ data }) => setHostels(extractPaginated(data).data))
      .catch(() => {});
  }, [canManage]);

  const fetchVisitors = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/visitors', {
        params: { page: page + 1, limit: rowsPerPage, status: statusFilter || undefined, day: dayFilter || undefined },
      });
      const { data: list, pagination } = extractPaginated(data);
      setRows(list);
      setTotalCount(pagination.total);
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [page, rowsPerPage, statusFilter, dayFilter, enqueueSnackbar]);

  useEffect(() => { fetchVisitors(); }, [fetchVisitors]);

  const openCreate = () => {
    reset({
      hostel_id: hostels[0]?.id || '', visitor_name: '', visitor_phone: '', visitor_id_type: 'aadhar',
      visitor_id_number: '', purpose: '', expected_in_time: dayjs().format('YYYY-MM-DDTHH:mm'),
    });
    setResident(null);
    setPhoto(null);
    setDialogOpen(true);
  };

  const onSubmit = async ({ hostel_id: hostelId, expected_in_time: expected, ...guest }) => {
    if (!isTenant && !resident) {
      enqueueSnackbar('Choose the resident this guest is coming to see', { variant: 'warning' });
      return;
    }
    if (atGate && !photo) {
      enqueueSnackbar('Take a photo of the guest', { variant: 'warning' });
      return;
    }
    setSubmitting(true);
    try {
      const form = new FormData();
      Object.entries({
        ...guest,
        ...(isTenant ? {} : { tenant_id: resident.id, hostel_id: hostelId || resident.hostel_id }),
        ...(!atGate && expected ? { in_time: new Date(expected).toISOString() } : {}),
      }).forEach(([key, value]) => { if (value !== undefined && value !== '') form.append(key, value); });
      if (photo) form.append('photo', photo);
      const { data } = await api.post('/visitors', form, { headers: { 'Content-Type': 'multipart/form-data' } });
      setDialogOpen(false);
      if (atGate) {
        setOtp('');
        setOtpFor({ ...extractData(data).visitor, message: data.message });
      } else enqueueSnackbar(isTenant ? 'Sent to the PG for approval' : 'Guest added', { variant: 'success' });
      fetchVisitors();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const act = async (row, action, body = null) => {
    setBusy(true);
    try {
      const { data } = await api.post(`/visitors/${row.id}/${action}`, body, { params: { hostelId: row.hostel_id } });
      if (action === 'resend-otp') setOtpFor((old) => ({ ...old, message: data.message }));
      else setOtpFor(null);
      enqueueSnackbar(data?.message || 'Saved', { variant: 'success' });
      fetchVisitors();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/visitors/${deleteTarget.id}`, { params: { hostelId: deleteTarget.hostel_id } });
      enqueueSnackbar('Visitor record deleted', { variant: 'success' });
      setDeleteTarget(null);
      fetchVisitors();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setDeleting(false);
    }
  };

  const columns = [
    {
      field: 'name',
      headerName: 'Name',
      renderCell: ({ row }) => (
        <Stack direction="row" spacing={1} alignItems="center">
          {row.photo && <LazyAvatar src={getMediaUrl(row.photo)} alt="" sx={{ width: 32, height: 32 }} />}
          <span>{row.name || '—'}</span>
        </Stack>
      ),
    },
    { field: 'phone', headerName: 'Phone' },
    {
      field: 'tenant',
      headerName: 'Visiting',
      renderCell: ({ row }) => [row.tenant?.full_name, row.room?.room_number].filter(Boolean).join(' · ') || '—',
    },
    { field: 'purpose', headerName: 'Purpose' },
    ...(hostels.length > 1 ? [{ field: 'hostel', headerName: 'PG', renderCell: ({ row }) => row.hostel?.name || '—' }] : []),
    {
      field: 'in_time',
      headerName: 'Arrival',
      renderCell: ({ row, value }) => (value ? `${['pending', 'approved', 'rejected'].includes(row.status) ? 'Expected ' : ''}${dayjs(value).format('DD/MM/YYYY HH:mm')}` : '—'),
    },
    {
      field: 'out_time',
      headerName: 'Left at',
      renderCell: ({ value }) => value ? dayjs(value).format('DD/MM/YYYY HH:mm') : '—',
    },
    { field: 'status', headerName: 'Status', renderCell: ({ value }) => <StatusChip status={value} label={STATUS_LABELS[value]} /> },
    ...(!isTenant ? [{
      field: 'actions',
      headerName: 'Next step',
      renderCell: ({ row }) => (row.read_only ? null : (
        <Box sx={{ display: 'flex', gap: 0.5 }}>
          {canManage && row.status === 'pending' && <Button size="small" color="success" disabled={busy} onClick={() => act(row, 'approve')}>Approve</Button>}
          {canManage && ['pending', 'approved'].includes(row.status) && <Button size="small" color="error" disabled={busy} onClick={() => act(row, 'reject')}>Reject</Button>}
          {row.status === 'pending' && row.gate_entry && <Button size="small" disabled={busy} onClick={() => { setOtp(''); setOtpFor(row); }}>Enter code</Button>}
          {row.status === 'approved' && <Button size="small" variant="contained" disabled={busy} onClick={() => act(row, 'checkin')}>Arrived</Button>}
          {row.status === 'checked_in' && <Button size="small" color="warning" disabled={busy} onClick={() => act(row, 'checkout')}>Left</Button>}
        </Box>
      )),
    }] : []),
  ];

  return (
    <Box>
      <PageHeader title="Guests" subtitle={isTenant ? 'Tell the PG who is coming to see you.' : 'Who is coming in, and when they leave.'} actionLabel="Add guest" onAction={openCreate} />

      <Box sx={{ mb: 2, display: 'flex', gap: 1, flexWrap: 'wrap' }}>
        <TextField
          size="small"
          type="date"
          label="Day"
          InputLabelProps={{ shrink: true }}
          value={dayFilter}
          onChange={(e) => { setDayFilter(e.target.value); setPage(0); }}
          sx={{ ...atmosphereFilterSx }}
        />
        <Button size="small" onClick={() => { setDayFilter(dayjs().format('YYYY-MM-DD')); setPage(0); }}>Today</Button>
        <TextField
          select
          size="small"
          label="Status"
          value={statusFilter}
          onChange={(e) => { setStatusFilter(e.target.value); setPage(0); }}
          sx={{ minWidth: 140, ...atmosphereFilterSx }}
          SelectProps={{ MenuProps: atmosphereSelectMenuProps }}
        >
          <MenuItem value="">All</MenuItem>
          {Object.entries(STATUS_LABELS).map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
        </TextField>
      </Box>

      <DataTable
        columns={columns}
        rows={rows}
        loading={loading}
        page={page}
        rowsPerPage={rowsPerPage}
        totalCount={totalCount}
        onPageChange={setPage}
        onRowsPerPageChange={(v) => { setRowsPerPage(v); setPage(0); }}
        onDelete={canManage ? (row) => setDeleteTarget(row) : undefined}
        showActions={canManage}
      />

      <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} maxWidth="sm" fullWidth PaperProps={{ sx: { borderRadius: 3 } }}>
        <DialogTitle>Add guest</DialogTitle>
        <Box component="form" onSubmit={handleSubmit(onSubmit)}>
          <DialogContent>
            <Grid container spacing={2}>
              {!isTenant && (
                <>
                  {hostels.length > 1 && (
                    <Grid item xs={12}>
                      <Controller name="hostel_id" control={control} rules={{ required: true }} render={({ field }) => (
                        <TextField select fullWidth label="PG" {...field}>
                          {hostels.map((h) => <MenuItem key={h.id} value={h.id}>{h.name}</MenuItem>)}
                        </TextField>
                      )} />
                    </Grid>
                  )}
                  <Grid item xs={12}>
                    <Autocomplete
                      options={residents}
                      value={resident}
                      onChange={(_, value) => setResident(value)}
                      getOptionLabel={(row) => `${row.full_name}${row.room_number ? ` · Room ${row.room_number}` : ''}`}
                      isOptionEqualToValue={(one, two) => one.id === two.id}
                      renderOption={(props, row) => <li {...props} key={row.id}>{row.full_name}{row.room_number ? ` · Room ${row.room_number}` : ''}</li>}
                      renderInput={(params) => <TextField {...params} required label="Coming to see" placeholder="Type a name or room" />}
                    />
                  </Grid>
                </>
              )}
              <Grid item xs={12} sm={6}>
                <TextField fullWidth label="Guest name" {...register('visitor_name', { required: true })} error={!!errors.visitor_name} />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField fullWidth label="Phone" {...bindPhone(register, 'visitor_phone', errors, { required: true })} />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField select fullWidth label="ID Type" defaultValue="aadhar" {...register('visitor_id_type')}>
                  {[
                    ['aadhar', 'Aadhaar'],
                    ['pan', 'PAN'],
                    ['passport', 'Passport'],
                    ['driving_license', 'Driving License'],
                    ['voter_id', 'Voter ID'],
                    ['other', 'Other'],
                  ].map(([type, label]) => (
                    <MenuItem key={type} value={type}>{label}</MenuItem>
                  ))}
                </TextField>
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField fullWidth label="ID number" {...register('visitor_id_number', { required: 'Enter the ID number' })} error={!!errors.visitor_id_number} helperText={errors.visitor_id_number?.message} />
              </Grid>
              <Grid item xs={12}>
                <TextField fullWidth label="Purpose" {...register('purpose', { required: 'Enter the reason for the visit' })} error={!!errors.purpose} helperText={errors.purpose?.message} />
              </Grid>
              {!atGate && (
                <Grid item xs={12}>
                  <TextField fullWidth label="Expected time" type="datetime-local" InputLabelProps={{ shrink: true }} {...register('expected_in_time')} />
                </Grid>
              )}
              {!isTenant && (
                <Grid item xs={12}>
                  <Button component="label" fullWidth variant="outlined">
                    {photo ? 'Photo added' : `Take a photo${atGate ? '' : ' (optional)'}`}
                    <input hidden type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={(event) => setPhoto(event.target.files[0] || null)} />
                  </Button>
                </Grid>
              )}
            </Grid>
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button type="submit" variant="contained" disabled={submitting}>
              {submitting ? <CircularProgress size={20} /> : 'Add guest'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>

      <Dialog open={Boolean(otpFor)} onClose={busy ? undefined : () => setOtpFor(null)} maxWidth="xs" fullWidth PaperProps={{ sx: { borderRadius: 3 } }}>
        <DialogTitle>Resident&apos;s code for {otpFor?.name}</DialogTitle>
        <DialogContent>
          <Stack spacing={2}>
            <Alert severity="info">{otpFor?.message || 'Ask the resident for the 6-digit code sent to them.'}</Alert>
            <TextField autoFocus label="6-digit code" value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))} inputProps={{ inputMode: 'numeric' }} />
            <Typography variant="body2" color="text.secondary">The code works for 10 minutes. The owner or supervisor can also approve this guest.</Typography>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button disabled={busy} onClick={() => act(otpFor, 'resend-otp')} sx={{ mr: 'auto' }}>Send new code</Button>
          <Button disabled={busy} onClick={() => setOtpFor(null)}>Later</Button>
          <Button variant="contained" disabled={busy || otp.length !== 6} onClick={() => act(otpFor, 'verify-otp', { otp })}>Let in</Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog open={Boolean(deleteTarget)} title="Delete guest" message="Delete this guest record?" confirmLabel="Delete" severity="error" loading={deleting} onConfirm={handleDelete} onCancel={() => setDeleteTarget(null)} />
    </Box>
  );
};

export default VisitorListPage;
