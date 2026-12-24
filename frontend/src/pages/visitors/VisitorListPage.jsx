import { useEffect, useState, useCallback } from 'react';
import { usePersistentState } from '../../hooks/usePersistentState';
import {
  Box, TextField, MenuItem, Dialog, DialogTitle, DialogContent, DialogActions,
  Button, Grid, CircularProgress, IconButton, Tooltip,
} from '@mui/material';
import { useForm, Controller } from 'react-hook-form';
import { useSnackbar } from 'notistack';
import dayjs from 'dayjs';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ExitToAppIcon from '@mui/icons-material/ExitToApp';
import PageHeader from '../../components/common/PageHeader';
import DataTable from '../../components/common/DataTable';
import StatusChip from '../../components/common/StatusChip';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import useAuth from '../../hooks/useAuth';
import api, { extractPaginated, getErrorMessage } from '../../services/api';
import { DEFAULT_PAGE_SIZE } from '../../utils/constants';
import { bindPhone } from '../../utils/phoneInput';
import { atmosphereFilterSx, atmosphereSelectMenuProps } from '../../styles/atmosphere';

const VisitorListPage = () => {
  const { enqueueSnackbar } = useSnackbar();
  const { isTenant, isOwner, isSupervisor } = useAuth();
  const canManage = isOwner || isSupervisor;
  const [rows, setRows] = useState([]);
  const [hostels, setHostels] = useState([]);
  const [tenants, setTenants] = useState([]);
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
    if (isTenant || !hostelForVisit) {
      setTenants([]);
      return;
    }
    api.get('/tenants', { params: { hostelId: hostelForVisit, status: 'active', limit: 500, source: 'branch' } })
      .then(({ data }) => setTenants(extractPaginated(data).data || []))
      .catch(() => setTenants([]));
  }, [hostelForVisit, isTenant]);

  useEffect(() => {
    if (!isTenant) {
      api.get('/hostels', { params: { limit: 100 } })
        .then(({ data }) => setHostels(extractPaginated(data).data))
        .catch(() => {});
    }
  }, [isTenant]);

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
    setDialogOpen(true);
  };

  const onSubmit = async (formData) => {
    setSubmitting(true);
    try {
      const payload = isTenant
        ? { ...formData, in_time: formData.expected_in_time }
        : { ...formData, hostel_id: Number(formData.hostel_id), tenant_id: Number(formData.tenant_id), in_time: formData.expected_in_time };
      await api.post('/visitors', payload);
      enqueueSnackbar('Visitor registered successfully', { variant: 'success' });
      setDialogOpen(false);
      fetchVisitors();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleApprove = async (row) => {
    try {
      await api.post(`/visitors/${row.id}/approve`, null, { params: { hostelId: row.hostel_id, source: row.source || 'branch' } });
      enqueueSnackbar('Visitor approved', { variant: 'success' });
      fetchVisitors();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    }
  };

  const handleCheckout = async (row) => {
    try {
      await api.post(`/visitors/${row.id}/checkout`, null, { params: { hostelId: row.hostel_id, source: row.source || 'branch' } });
      enqueueSnackbar('Visitor checked out', { variant: 'success' });
      fetchVisitors();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/visitors/${deleteTarget.id}`);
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
    { field: 'visitor_name', headerName: 'Name', renderCell: ({ row, value }) => value || row.name || '—' },
    { field: 'visitor_phone', headerName: 'Phone', renderCell: ({ row, value }) => value || row.phone || '—' },
    {
      field: 'tenant',
      headerName: 'Host',
      renderCell: ({ row }) => row.tenant?.full_name || '—',
    },
    { field: 'purpose', headerName: 'Purpose' },
    { field: 'hostel', headerName: 'Hostel', renderCell: ({ row }) => row.hostel?.name || '—' },
    {
      field: 'in_time',
      headerName: 'Check-in',
      renderCell: ({ value }) => value ? dayjs(value).format('DD/MM/YYYY HH:mm') : '—',
    },
    {
      field: 'out_time',
      headerName: 'Check-out',
      renderCell: ({ value }) => value ? dayjs(value).format('DD/MM/YYYY HH:mm') : '—',
    },
    { field: 'status', headerName: 'Status', renderCell: ({ value }) => <StatusChip status={value} /> },
    ...(canManage ? [{
      field: 'actions',
      headerName: 'Quick Actions',
      renderCell: ({ row }) => (
        <Box sx={{ display: 'flex', gap: 0.5 }}>
          {row.status === 'pending' && (
            <Tooltip title="Approve"><IconButton size="small" color="success" onClick={() => handleApprove(row)}><CheckCircleIcon fontSize="small" /></IconButton></Tooltip>
          )}
          {['approved', 'checked_in'].includes(row.status) && (
            <Tooltip title="Check Out"><IconButton size="small" color="warning" onClick={() => handleCheckout(row)}><ExitToAppIcon fontSize="small" /></IconButton></Tooltip>
          )}
        </Box>
      ),
    }] : []),
  ];

  return (
    <Box>
      <PageHeader title="Visitors" subtitle="Who is coming in, and when they leave." actionLabel="Register Visitor" onAction={openCreate} />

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
          <MenuItem value="pending">Pending</MenuItem>
          <MenuItem value="approved">Approved</MenuItem>
          <MenuItem value="checked_in">Checked In</MenuItem>
          <MenuItem value="checked_out">Checked Out</MenuItem>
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
        <DialogTitle>Register Visitor</DialogTitle>
        <Box component="form" onSubmit={handleSubmit(onSubmit)}>
          <DialogContent>
            <Grid container spacing={2}>
              {!isTenant && (
                <>
                  <Grid item xs={12}>
                    <Controller name="hostel_id" control={control} rules={{ required: true }} render={({ field }) => (
                      <TextField select fullWidth label="Hostel" {...field}>
                        {hostels.map((h) => <MenuItem key={h.id} value={h.id}>{h.name}</MenuItem>)}
                      </TextField>
                    )} />
                  </Grid>
                  <Grid item xs={12}>
                    <Controller name="tenant_id" control={control} rules={{ required: true }} render={({ field }) => (
                      <TextField select fullWidth label="Visiting resident" {...field}>
                        {tenants.map((t) => <MenuItem key={t.id} value={t.id}>{t.full_name}{t.room?.room_number ? ` · ${t.room.room_number}` : ''}</MenuItem>)}
                      </TextField>
                    )} />
                  </Grid>
                </>
              )}
              <Grid item xs={12} sm={6}>
                <TextField fullWidth label="Visitor Name" {...register('visitor_name', { required: true })} error={!!errors.visitor_name} />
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
                <TextField fullWidth label="ID Number" {...register('visitor_id_number')} />
              </Grid>
              <Grid item xs={12}>
                <TextField fullWidth label="Purpose" {...register('purpose', { required: true })} />
              </Grid>
              <Grid item xs={12}>
                <TextField fullWidth label="Expected Time" type="datetime-local" InputLabelProps={{ shrink: true }} {...register('expected_in_time')} />
              </Grid>
            </Grid>
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button type="submit" variant="contained" disabled={submitting}>
              {submitting ? <CircularProgress size={20} /> : 'Register'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>

      <ConfirmDialog open={Boolean(deleteTarget)} title="Delete Visitor" message="Delete this visitor record?" confirmLabel="Delete" severity="error" loading={deleting} onConfirm={handleDelete} onCancel={() => setDeleteTarget(null)} />
    </Box>
  );
};

export default VisitorListPage;
