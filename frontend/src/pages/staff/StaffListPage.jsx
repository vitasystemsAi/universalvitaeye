import { useEffect, useState, useCallback } from 'react';
import { usePersistentState } from '../../hooks/usePersistentState';
import {
  Box, TextField, MenuItem, Dialog, DialogTitle, DialogContent, DialogActions,
  Button, Grid, CircularProgress, Switch, FormControlLabel, Checkbox, FormGroup, Typography, Chip,
} from '@mui/material';
import { useForm, Controller } from 'react-hook-form';
import { useSnackbar } from 'notistack';
import PageHeader from '../../components/common/PageHeader';
import DataTable from '../../components/common/DataTable';
import StatusChip from '../../components/common/StatusChip';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import api, { extractPaginated, getErrorMessage } from '../../services/api';
import { DEFAULT_PAGE_SIZE } from '../../utils/constants';
import { bindPhone } from '../../utils/phoneInput';
import { atmosphereFilterSx, atmosphereSelectMenuProps } from '../../styles/atmosphere';
import DateField from '../../components/common/DateField';
import { dateInputRules } from '../../utils/dateFormat';

const STAFF_PAGES = [
  { key: 'tenants', label: 'Tenants' },
  { key: 'rent', label: 'Rent' },
  { key: 'revenue', label: 'Revenue' },
  { key: 'expenses', label: 'Expenses' },
  { key: 'vacate_intimations', label: 'Vacate Intimations' },
  { key: 'guests', label: 'Guests' },
  { key: 'requests', label: 'Requests' },
  { key: 'maintenance', label: 'Maintenance' },
  { key: 'notices', label: 'Notices' },
  { key: 'staff', label: 'Staff' },
  { key: 'attendance', label: 'Attendance' },
  { key: 'inventory', label: 'Inventory' },
  { key: 'gate', label: 'Gate' },
  { key: 'reports', label: 'Reports' },
  { key: 'settings', label: 'Settings' },
];

const StaffListPage = () => {
  const { enqueueSnackbar } = useSnackbar();
  const [rows, setRows] = useState([]);
  const [hostels, setHostels] = useState([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = usePersistentState('page', 0);
  const [rowsPerPage, setRowsPerPage] = usePersistentState('rowsPerPage', DEFAULT_PAGE_SIZE);
  const [totalCount, setTotalCount] = useState(0);
  const [hostelFilter, setHostelFilter] = usePersistentState('hostelFilter', '');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [createLogin, setCreateLogin] = useState(false);
  const [allowedPages, setAllowedPages] = useState(['attendance', 'gate']);
  const [faceTarget, setFaceTarget] = useState(null);
  const [faceStillPath, setFaceStillPath] = useState('');
  const [enrollingFace, setEnrollingFace] = useState(false);
  const [editTarget, setEditTarget] = useState(null);
  const [resetTarget, setResetTarget] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const [resetting, setResetting] = useState(false);

  const { register, handleSubmit, control, reset, formState: { errors } } = useForm({
    defaultValues: {
      email: '', password: '', first_name: '', last_name: '', phone: '',
      hostel_id: '', designation: 'warden', salary: 0, join_date: new Date().toISOString().split('T')[0],
    },
  });

  useEffect(() => {
    api.get('/hostels', { params: { limit: 100 } })
      .then(({ data }) => setHostels(extractPaginated(data).data))
      .catch(() => {});
  }, []);

  const fetchStaff = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/staff', {
        params: { page: page + 1, limit: rowsPerPage, hostelId: hostelFilter || undefined },
      });
      const { data: list, pagination } = extractPaginated(data);
      setRows(list);
      setTotalCount(pagination.total);
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [page, rowsPerPage, hostelFilter, enqueueSnackbar]);

  useEffect(() => { fetchStaff(); }, [fetchStaff]);

  const onSubmit = async (formData) => {
    setSubmitting(true);
    try {
      if (editTarget) {
        await api.put(`/staff/${editTarget.id}`, {
          first_name: formData.first_name,
          last_name: formData.last_name,
          phone: formData.phone,
          hostel_id: Number(formData.hostel_id),
          salary: formData.salary,
          join_date: formData.join_date,
          allowed_pages: createLogin ? allowedPages : [],
        });
        await api.post(`/staff/${editTarget.id}/login`, {
          create_login: createLogin,
          email: formData.email,
          password: formData.password || undefined,
          allowed_pages: createLogin ? allowedPages : [],
        });
        enqueueSnackbar('Staff member updated', { variant: 'success' });
      } else {
        await api.post('/staff', {
          ...formData,
          hostel_id: Number(formData.hostel_id),
          create_login: createLogin,
          allowed_pages: createLogin ? allowedPages : [],
        });
        enqueueSnackbar('Staff member added successfully', { variant: 'success' });
      }
      setDialogOpen(false);
      setEditTarget(null);
      setCreateLogin(false);
      fetchStaff();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const openEdit = (row) => {
    setEditTarget(row);
    const hasLogin = Boolean(row.user_id || row.user?.id);
    setCreateLogin(hasLogin);
    setAllowedPages(Array.isArray(row.allowed_pages) && row.allowed_pages.length ? row.allowed_pages : ['attendance', 'gate']);
    reset({
      first_name: row.first_name || row.user?.first_name || '',
      last_name: row.last_name || row.user?.last_name || '',
      email: row.email || row.user?.email || '',
      password: '',
      phone: row.phone || row.user?.phone || '',
      hostel_id: row.hostel_id || '',
      designation: row.staff_role || 'other',
      salary: row.salary || 0,
      join_date: row.join_date || new Date().toISOString().split('T')[0],
    });
    setDialogOpen(true);
  };

  const handleResetPassword = async () => {
    if (!resetTarget || newPassword.length < 6) return;
    setResetting(true);
    try {
      await api.post(`/staff/${resetTarget.id}/login`, {
        create_login: true,
        password: newPassword,
      });
      enqueueSnackbar('Password reset successfully', { variant: 'success' });
      setResetTarget(null);
      setNewPassword('');
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setResetting(false);
    }
  };

  const handleEnrollFace = async () => {
    if (!faceTarget) return;
    setEnrollingFace(true);
    try {
      await api.post(`/staff/${faceTarget.id}/face`, {
        still_path: faceStillPath.trim() || `staff_${faceTarget.id}_essl.jpg`,
      });
      enqueueSnackbar('Staff face enrolled for eSSL comm reader', { variant: 'success' });
      setFaceTarget(null);
      setFaceStillPath('');
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setEnrollingFace(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/staff/${deleteTarget.id}`);
      enqueueSnackbar('Staff member removed', { variant: 'success' });
      setDeleteTarget(null);
      fetchStaff();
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
      renderCell: ({ row }) => {
        const name = `${row.first_name || row.user?.first_name || ''} ${row.last_name || row.user?.last_name || ''}`.trim() || '—';
        return row.bio_id ? `${name} · Face #${row.bio_id}` : name;
      },
    },
    {
      field: 'email',
      headerName: 'Login / Email',
      renderCell: ({ row }) => row.user?.email
        ? row.user.email
        : <Chip label="No Login" size="small" variant="outlined" />,
    },
    { field: 'designation', headerName: 'Designation', renderCell: ({ value, row }) => value || row.designation || (row.staff_role || '—').replace(/_/g, ' ') },
    { field: 'hostel', headerName: 'Hostel', renderCell: ({ row }) => row.hostel?.name || '—' },
    { field: 'status', headerName: 'Status', renderCell: ({ value }) => <StatusChip status={value || 'active'} /> },
    {
      field: 'essl_face',
      headerName: 'eSSL / Login',
      renderCell: ({ row }) => (
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Button size="small" variant="outlined" onClick={(e) => { e.stopPropagation(); setFaceTarget(row); }}>
            Enroll Face
          </Button>
          {Boolean(row.user_id || row.user?.id) && (
            <Button size="small" variant="outlined" color="warning" onClick={(e) => { e.stopPropagation(); setResetTarget(row); setNewPassword(''); }}>
              Reset Password
            </Button>
          )}
        </Box>
      ),
    },
  ];

  return (
    <Box>
      <PageHeader title="Staff" subtitle="People who run the PG." actionLabel="Add Staff" onAction={() => { setEditTarget(null); setCreateLogin(false); reset({ hostel_id: hostels[0]?.id || '', first_name: '', last_name: '', email: '', password: '', phone: '', designation: 'warden', salary: 0, join_date: new Date().toISOString().split('T')[0] }); setDialogOpen(true); }} />

      <Box sx={{ mb: 2 }}>
        <TextField
          select
          size="small"
          label="Hostel"
          value={hostelFilter}
          onChange={(e) => { setHostelFilter(e.target.value); setPage(0); }}
          sx={{ minWidth: 160, ...atmosphereFilterSx }}
          SelectProps={{ MenuProps: atmosphereSelectMenuProps }}
        >
          <MenuItem value="">All Hostels</MenuItem>
          {hostels.map((h) => <MenuItem key={h.id} value={h.id}>{h.name}</MenuItem>)}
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
        onEdit={openEdit}
        onDelete={(row) => setDeleteTarget(row)}
      />

      <Dialog open={dialogOpen} onClose={() => { setDialogOpen(false); setEditTarget(null); }} maxWidth="sm" fullWidth PaperProps={{ sx: { borderRadius: 3 } }}>
        <DialogTitle>{editTarget ? 'Edit Staff Member' : 'Add Staff Member'}</DialogTitle>
        <Box component="form" onSubmit={handleSubmit(onSubmit)}>
          <DialogContent>
            <Grid container spacing={2}>
              <Grid item xs={12} sm={6}>
                <TextField fullWidth label="First Name" {...register('first_name', { required: true })} error={!!errors.first_name} />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField fullWidth label="Last Name" {...register('last_name', { required: true })} />
              </Grid>
              <Grid item xs={12}>
                <FormControlLabel
                  control={<Switch checked={createLogin} onChange={(e) => setCreateLogin(e.target.checked)} />}
                  label="Create Login Access"
                />
              </Grid>
              {createLogin && (
                <>
                  <Grid item xs={12} sm={6}>
                    <TextField fullWidth label="Email" type="email" autoComplete="off" {...register('email', { required: createLogin })} error={!!errors.email} />
                  </Grid>
                  <Grid item xs={12} sm={6}>
                    <TextField fullWidth label={editTarget ? 'New Password (optional)' : 'Password'} type="password" autoComplete="new-password" {...register('password', { required: createLogin && !editTarget, minLength: 6 })} error={!!errors.password} />
                  </Grid>
                  <Grid item xs={12}>
                    <Typography variant="subtitle2" sx={{ mb: 1 }}>Allowed Pages</Typography>
                    <FormGroup row>
                      {STAFF_PAGES.map((p) => (
                        <FormControlLabel
                          key={p.key}
                          control={(
                            <Checkbox
                              size="small"
                              checked={allowedPages.includes(p.key)}
                              onChange={(e) => {
                                setAllowedPages((prev) => (
                                  e.target.checked ? [...prev, p.key] : prev.filter((k) => k !== p.key)
                                ));
                              }}
                            />
                          )}
                          label={p.label}
                        />
                      ))}
                    </FormGroup>
                  </Grid>
                </>
              )}
              <Grid item xs={12} sm={6}>
                <TextField fullWidth label="Phone" {...bindPhone(register, 'phone', errors)} />
              </Grid>
              <Grid item xs={12} sm={6}>
                <Controller name="hostel_id" control={control} rules={{ required: true }} render={({ field }) => (
                  <TextField select fullWidth label="Hostel" {...field}>
                    {hostels.map((h) => <MenuItem key={h.id} value={h.id}>{h.name}</MenuItem>)}
                  </TextField>
                )} />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField fullWidth label="Designation" {...register('designation')} />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField fullWidth label="Salary (₹)" type="number" {...register('salary', { valueAsNumber: true })} />
              </Grid>
              <Grid item xs={12}>
                <Controller
                  name="join_date"
                  control={control}
                  rules={dateInputRules()}
                  render={({ field }) => (
                    <DateField
                      fullWidth
                      label="Join Date"
                      propagateDraft
                      value={field.value}
                      onChange={field.onChange}
                      onBlur={field.onBlur}
                      error={!!errors.join_date}
                      helperText={errors.join_date?.message || 'dd/mm/yyyy'}
                    />
                  )}
                />
              </Grid>
            </Grid>
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button type="submit" variant="contained" disabled={submitting}>{submitting ? <CircularProgress size={20} /> : 'Add Staff'}</Button>
          </DialogActions>
        </Box>
      </Dialog>

      <Dialog open={Boolean(faceTarget)} onClose={() => { setFaceTarget(null); setFaceStillPath(''); }} maxWidth="xs" fullWidth PaperProps={{ sx: { borderRadius: 3 } }}>
        <DialogTitle>On-Reader Face Enrollment (eSSL)</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            To enroll {faceTarget?.first_name || faceTarget?.user?.first_name || 'staff'} on the physical reader:
          </Typography>
          <Box sx={{ p: 1.5, bgcolor: '#F8FAFC', borderRadius: 2, border: '1px solid #E2E8F0', mb: 2 }}>
            <Typography sx={{ fontSize: 12, color: '#64748B', fontWeight: 600 }}>STAFF BIO ID</Typography>
            <Typography sx={{ fontSize: 22, fontWeight: 800, color: '#0F766E' }}>#{faceTarget?.bio_id || faceTarget?.id}</Typography>
          </Box>
          <Typography variant="body2" color="text.secondary">
            1. Scan the <b>Admin face</b> on the physical reader.
            <br />2. Enter Bio ID <b>#{faceTarget?.bio_id || faceTarget?.id}</b> on the reader.
            <br />3. Capture their face directly on the reader — access will sync automatically.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button variant="contained" onClick={() => { setFaceTarget(null); setFaceStillPath(''); }}>Done</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={Boolean(resetTarget)} onClose={() => setResetTarget(null)} maxWidth="xs" fullWidth PaperProps={{ sx: { borderRadius: 3 } }}>
        <DialogTitle>Reset Staff Password</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Set a new login password for {resetTarget?.first_name || resetTarget?.user?.first_name || 'staff'}.
          </Typography>
          <TextField
            fullWidth
            type="password"
            label="New Password (min 6 chars)"
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setResetTarget(null)}>Cancel</Button>
          <Button variant="contained" onClick={handleResetPassword} disabled={resetting || newPassword.length < 6}>
            {resetting ? <CircularProgress size={20} /> : 'Reset Password'}
          </Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog open={Boolean(deleteTarget)} title="Remove Staff" message="Remove this staff member?" confirmLabel="Remove" severity="error" loading={deleting} onConfirm={handleDelete} onCancel={() => setDeleteTarget(null)} />
    </Box>
  );
};

export default StaffListPage;
