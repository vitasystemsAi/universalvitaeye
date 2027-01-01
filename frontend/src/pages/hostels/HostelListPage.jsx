import { useEffect, useState, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { usePersistentState } from '../../hooks/usePersistentState';
import {
  Box, TextField, MenuItem, Button, Chip, Dialog, DialogTitle, DialogContent, DialogActions,
  FormGroup, FormControlLabel, Checkbox, Typography, Tooltip, Switch, Avatar,
} from '@mui/material';
import { useSnackbar } from 'notistack';
import PageHeader from '../../components/common/PageHeader';
import DataTable from '../../components/common/DataTable';
import StatusChip from '../../components/common/StatusChip';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import SearchBar from '../../components/common/SearchBar';
import useAuth from '../../hooks/useAuth';
import api, { extractData, extractPaginated, getErrorMessage } from '../../services/api';
import { DEFAULT_PAGE_SIZE, HOSTEL_FEATURES, DEFAULT_HOSTEL_FEATURES } from '../../utils/constants';
import { hostelLogoSrc } from '../../utils/demoImages';
import { seekerListingState } from '../../utils/seekerListing';
import { atmosphereFilterSx, atmosphereSelectMenuProps } from '../../styles/atmosphere';
import DateField from '../../components/common/DateField';
import { optimistic, patchRow, unpatchRow } from '../../utils/optimistic';

const HostelListPage = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { enqueueSnackbar } = useSnackbar();
  const { isOwner, isSuperAdmin, isSupervisor } = useAuth();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = usePersistentState('page', 0);
  const [rowsPerPage, setRowsPerPage] = usePersistentState('rowsPerPage', DEFAULT_PAGE_SIZE);
  const [totalCount, setTotalCount] = useState(0);
  const [search, setSearch] = usePersistentState('search', '');
  const urlStatus = searchParams.get('status');
  const [statusFilter, setStatusFilter] = usePersistentState('statusFilter', urlStatus || '');
  const activeStatus = urlStatus !== null ? urlStatus : statusFilter;

  useEffect(() => {
    if (urlStatus !== null && urlStatus !== statusFilter) {
      setStatusFilter(urlStatus);
      setPage(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlStatus]);
  const [statusTarget, setStatusTarget] = useState(null);
  const [holdTarget, setHoldTarget] = useState(null);
  const [featuresTarget, setFeaturesTarget] = useState(null);
  const [featuresDraft, setFeaturesDraft] = useState({ ...DEFAULT_HOSTEL_FEATURES });
  const [savingFeatures, setSavingFeatures] = useState(false);
  const [approveTarget, setApproveTarget] = useState(null);
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [approving, setApproving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [listingBusy, setListingBusy] = useState(null);
  const [planTarget, setPlanTarget] = useState(null);
  const [planForm, setPlanForm] = useState({ plan: 'silver', period: 'year', reason: '', compUntil: '' });
  const [savingPlan, setSavingPlan] = useState(false);

  const canManage = isOwner || isSuperAdmin;

  const fetchHostels = useCallback(async ({ quiet } = {}) => {
    if (!quiet) setLoading(true);
    try {
      const endpoint = isSuperAdmin ? '/super-admin/hostels' : '/hostels';
      const { data } = await api.get(endpoint, {
        params: { page: page + 1, limit: rowsPerPage, search: search || undefined, status: activeStatus || undefined },
      });
      const { data: list, pagination } = extractPaginated(data);
      setRows(list);
      setTotalCount(pagination.total);
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [page, rowsPerPage, search, activeStatus, enqueueSnackbar, isSuperAdmin]);

  useEffect(() => { fetchHostels(); }, [fetchHostels]);

  const statusLocked = (status) => ['pending_approval', 'rejected', 'on_hold'].includes(status);

  const handleSetActive = async () => {
    if (!statusTarget) return;
    const nextStatus = statusTarget.status === 'active' ? 'inactive' : 'active';
    const hostel = statusTarget;
    try {
      await optimistic({
        key: `hostel-${hostel.id}`,
        apply: () => {
          setStatusTarget(null);
          setRows((prev) => patchRow(prev, hostel.id, { status: nextStatus }));
        },
        send: () => api.put(`/hostels/${hostel.id}`, { status: nextStatus }),
        undo: () => setRows((prev) => unpatchRow(prev, hostel, { status: nextStatus })),
      });
      enqueueSnackbar(nextStatus === 'active' ? 'Hostel set to active' : 'Hostel set to inactive', { variant: 'success' });
      fetchHostels({ quiet: true });
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    }
  };

  const handleHold = async () => {
    if (!holdTarget) return;
    const onHold = holdTarget.status !== 'on_hold';
    try {
      await api.patch(`/super-admin/hostels/${holdTarget.id}/hold`, { on_hold: onHold });
      enqueueSnackbar(onHold ? 'Hostel put on hold' : 'Hostel released from hold', { variant: 'success' });
      setHoldTarget(null);
      fetchHostels();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    }
  };

  const openFeatures = (row) => {
    setFeaturesTarget(row);
    setFeaturesDraft({ ...DEFAULT_HOSTEL_FEATURES, ...(row.features || {}) });
  };

  const saveFeatures = async () => {
    if (!featuresTarget) return;
    setSavingFeatures(true);
    try {
      await api.patch(`/super-admin/hostels/${featuresTarget.id}/features`, { features: featuresDraft });
      enqueueSnackbar('Features updated', { variant: 'success' });
      setFeaturesTarget(null);
      fetchHostels();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setSavingFeatures(false);
    }
  };

  const handleApprove = async () => {
    if (!approveTarget) return;
    setApproving(true);
    try {
      const approvedId = approveTarget.id;
      try {
        await api.post(`/super-admin/hostels/${approvedId}/approve`, {}, { timeout: 120000 });
      } catch (err) {
        const timedOut = err?.code === 'ECONNABORTED' || /timeout/i.test(getErrorMessage(err));
        if (!timedOut) throw err;
        const hostelRes = await api.get(`/hostels/${approvedId}`);
        const hostel = extractData(hostelRes);
        if (hostel?.status !== 'active') throw err;
      }
      enqueueSnackbar('Hostel approved and activated. Open Media to verify the owner and publish.', { variant: 'success' });
      navigate(`/hostels/${approvedId}/media`);
      setApproveTarget(null);
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setApproving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/hostels/${deleteTarget.id}`);
      enqueueSnackbar('Hostel deleted', { variant: 'success' });
      setDeleteTarget(null);
      fetchHostels();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setDeleting(false);
    }
  };

  const openPlan = (row) => {
    setPlanTarget(row);
    setPlanForm({
      plan: row.plan || 'silver',
      period: row.plan_period || 'year',
      reason: '',
      compUntil: '',
    });
  };

  const setListingLive = async (row, live) => {
    setListingBusy(row.id);
    try {
      const url = !live && isSuperAdmin
        ? `/super-admin/hostels/${row.id}/listing/unpublish`
        : `/hostels/${row.id}/listing/${live ? 'publish' : 'unpublish'}`;
      await api.post(
        url,
        live ? {} : { reason: 'Hidden by super admin' },
      );
      enqueueSnackbar(live ? 'Hostel is live for seekers' : 'Hostel hidden from the website', { variant: 'success' });
      fetchHostels();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
      if (live) navigate(`/hostels/${row.id}/media`);
    } finally {
      setListingBusy(null);
    }
  };

  const handleShowListing = (row) => {
    if (row.status === 'pending_approval' || row.status === 'rejected') {
      enqueueSnackbar('Approve this PG before showing it to seekers.', { variant: 'warning' });
      return;
    }
    if (row.status !== 'active') {
      enqueueSnackbar('Set the hostel Active, then show the listing from Photos after KYC.', { variant: 'warning' });
      return;
    }
    const plan = String(row.plan || 'regular').toLowerCase();
    const planStatus = String(row.plan_status || 'comp').toLowerCase();
    if ((plan !== 'silver' && plan !== 'gold') || planStatus === 'lapsed' || planStatus === 'pending') {
      enqueueSnackbar('Assign Silver or Gold to show this PG to seekers.', { variant: 'warning' });
      openPlan(row);
      return;
    }
    setListingLive(row, true);
  };

  const handleReject = async () => {
    if (!rejectTarget) return;
    setApproving(true);
    try {
      await api.post(`/super-admin/hostels/${rejectTarget.id}/reject`, { reason: rejectReason || undefined });
      enqueueSnackbar('Hostel registration rejected', { variant: 'info' });
      setRejectTarget(null);
      setRejectReason('');
      fetchHostels();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setApproving(false);
    }
  };

  const columns = [
    {
      field: 'name',
      headerName: 'Hostel',
      flex: true,
      renderCell: ({ row, value }) => (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0, maxWidth: 168 }}>
          <Avatar
            src={hostelLogoSrc(row)}
            variant="rounded"
            alt=""
            sx={{ width: 28, height: 28, fontSize: '0.75rem', bgcolor: 'primary.main', flexShrink: 0 }}
          >
            {String(value || '?').charAt(0).toUpperCase()}
          </Avatar>
          <Box sx={{ minWidth: 0 }}>
            <Typography noWrap title={value} sx={{ fontWeight: 650, fontSize: '0.875rem', lineHeight: 1.25 }}>{value}</Typography>
            <Typography noWrap variant="caption" color="text.secondary" title={row.database_name ? `DB: ${row.database_name}` : undefined} display="block">
              {[row.code, row.city].filter(Boolean).join(' · ') || '—'}
            </Typography>
          </Box>
        </Box>
      ),
    },
    { field: 'capacity', headerName: 'Beds', align: 'center' },
    ...(isSuperAdmin ? [{
      field: 'owner',
      headerName: 'Owner',
      renderCell: ({ value }) => (
        <Typography noWrap sx={{ fontSize: '0.85rem', maxWidth: 96 }} title={value ? `${value.first_name} ${value.last_name}` : ''}>
          {value ? `${value.first_name} ${value.last_name}` : '—'}
        </Typography>
      ),
    }] : []),
    {
      field: 'status',
      headerName: 'Status',
      renderCell: ({ value }) => <StatusChip status={value} />,
    },
    {
      field: 'plan',
      headerName: 'Plan',
      renderCell: ({ row }) => {
        const until = row.plan_expires_at ? `Until ${String(row.plan_expires_at).slice(0, 10)}` : '';
        const status = row.plan_status || 'comp';
        return (
          <Tooltip title={[String(row.plan || 'regular'), status, until].filter(Boolean).join(' · ')}>
            <Chip
              size="small"
              variant="outlined"
              label={String(row.plan || 'regular').toUpperCase()}
              sx={{ height: 22 }}
            />
          </Tooltip>
        );
      },
    },
    {
      field: 'listing_published',
      headerName: 'Listing',
      minWidth: 108,
      renderCell: ({ row }) => {
        const listing = seekerListingState(row);
        return (
          <Tooltip title={listing.hint}>
            <Chip
              size="small"
              color={listing.key === 'live' ? 'success' : listing.key === 'draft' ? 'warning' : 'default'}
              variant="outlined"
              label={listing.key === 'live' ? 'Live' : listing.label}
              sx={{ height: 22 }}
            />
          </Tooltip>
        );
      },
    },
  ];

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', minHeight: 'calc(100dvh - 84px)' }}>
      <PageHeader
        dense
        title="Hostels"
        subtitle={
          rows.some((row) => row.source === 'rds')
            ? 'Live PGs from the registered database. This desk does not change that database.'
            : isSuperAdmin
            ? 'Approve, hold, and open Media to finish listing photos / 360 for any PG'
            : isSupervisor
              ? 'Assigned hostels only — open Photos to complete the listing pack'
              : 'Manage your branches — new branches need Super Admin approval'
        }
        actionLabel={isSuperAdmin ? 'Register Hostel' : canManage ? 'Add Branch' : undefined}
        actionTo={isSuperAdmin ? '/super-admin/register-hostel' : canManage ? '/hostels/new' : undefined}
      />

      <Box sx={{ display: 'flex', gap: 1.5, mb: 1.5, flexWrap: 'wrap', alignItems: 'center' }}>
        <SearchBar placeholder="Search hostels..." value={search} onSearch={(v) => { setSearch(v); setPage(0); }} sx={{ flex: 1, minWidth: 200 }} />
        <TextField
          select
          size="small"
          label="Status"
          InputLabelProps={{ shrink: true }}
          value={activeStatus}
          onChange={(e) => {
            const nextStatus = e.target.value;
            setStatusFilter(nextStatus);
            setPage(0);
            const nextParams = new URLSearchParams(searchParams);
            if (nextStatus) nextParams.set('status', nextStatus);
            else nextParams.delete('status');
            setSearchParams(nextParams, { replace: true });
          }}
          sx={{ minWidth: 140, ...atmosphereFilterSx }}
          SelectProps={{ displayEmpty: true, MenuProps: atmosphereSelectMenuProps }}
        >
          <MenuItem value="">All</MenuItem>
          <MenuItem value="pending_approval">Pending Approval</MenuItem>
          <MenuItem value="active">Active</MenuItem>
          <MenuItem value="inactive">Inactive</MenuItem>
          <MenuItem value="maintenance">Maintenance</MenuItem>
          <MenuItem value="on_hold">On Hold</MenuItem>
          <MenuItem value="rejected">Rejected</MenuItem>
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
        emptyMessage={activeStatus === 'pending_approval' ? 'No hostels are waiting for approval.' : 'No records found'}
        onView={(row) => navigate(`/hostels/${row.id}`)}
        onEdit={canManage ? (row) => navigate(`/hostels/${row.id}/edit`) : undefined}
        onDelete={isSuperAdmin ? (row) => setDeleteTarget(row) : undefined}
        fill
        stickyActions={false}
        actionsMinWidth={176}
        endActions={canManage ? (row) => {
          const locked = statusLocked(row.status);
          const isActive = row.status === 'active';
          return (
            <Tooltip title={locked ? 'Waiting on Super Admin' : isActive ? 'Active — turn off to deactivate' : 'Set active'}>
              <span>
                <Switch
                  size="small"
                  color="success"
                  checked={isActive}
                  disabled={locked}
                  onChange={() => setStatusTarget(row)}
                  inputProps={{ 'aria-label': isActive ? 'Deactivate hostel' : 'Set hostel active' }}
                />
              </span>
            </Tooltip>
          );
        } : undefined}
        customActions={(row) => {
          const quiet = { minWidth: 'auto', px: 0.75, py: 0.15, lineHeight: 1.35, fontSize: '0.75rem', whiteSpace: 'nowrap' };
          return (
          <>
            <Button size="small" sx={quiet} onClick={() => navigate(`/hostels/${row.id}/media`)}>
              {isSuperAdmin ? 'Media' : 'Photos'}
            </Button>
            {isSuperAdmin && (
              <>
                {(row.status === 'pending_approval' || row.status === 'rejected') && (
                  <Button size="small" color="success" variant="contained" sx={quiet} onClick={() => setApproveTarget(row)}>
                    Approve
                  </Button>
                )}
                {row.status === 'pending_approval' && (
                  <Button size="small" color="error" sx={quiet} onClick={() => { setRejectTarget(row); setRejectReason(''); }}>
                    Reject
                  </Button>
                )}
                {row.status !== 'pending_approval' && row.status !== 'rejected' && (
                  <Button size="small" color={row.status === 'on_hold' ? 'success' : 'warning'} sx={quiet} onClick={() => setHoldTarget(row)}>
                    {row.status === 'on_hold' ? 'Release' : 'Hold'}
                  </Button>
                )}
                <Button size="small" sx={quiet} onClick={() => openFeatures(row)}>Features</Button>
                <Button
                  size="small"
                  sx={quiet}
                  onClick={() => openPlan(row)}
                >
                  Plan
                </Button>
                {seekerListingState(row).key === 'live' ? (
                  <Tooltip title="Hide this PG from the website">
                    <Button
                      size="small"
                      sx={quiet}
                      disabled={listingBusy === row.id}
                      onClick={() => setListingLive(row, false)}
                    >
                      Hide
                    </Button>
                  </Tooltip>
                ) : row.status !== 'pending_approval' && row.status !== 'rejected' ? (
                  <Tooltip title={seekerListingState(row).hint || 'Show this PG to seekers'}>
                    <Button
                      size="small"
                      color="success"
                      sx={quiet}
                      disabled={listingBusy === row.id}
                      onClick={() => handleShowListing(row)}
                    >
                      Show
                    </Button>
                  </Tooltip>
                ) : null}
              </>
            )}
          </>
          );
        }}
      />

      <ConfirmDialog
        open={Boolean(statusTarget)}
        title={statusTarget?.status === 'active' ? 'Deactivate Hostel' : 'Set Hostel Active'}
        message={
          statusTarget?.status === 'active'
            ? `Set "${statusTarget?.name}" to inactive? The seeker listing is unpublished too. Turning Active back on does not republish — use Photos → Publish listing.`
            : `Set "${statusTarget?.name}" to active? This is hostel operations only. Publish the listing separately from Photos if seekers should see it.`
        }
        confirmLabel={statusTarget?.status === 'active' ? 'Deactivate' : 'Set active'}
        severity={statusTarget?.status === 'active' ? 'warning' : 'info'}
        onConfirm={handleSetActive}
        onCancel={() => setStatusTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(holdTarget)}
        title={holdTarget?.status === 'on_hold' ? 'Release Hostel' : 'Put Hostel On Hold'}
        message={
          holdTarget?.status === 'on_hold'
            ? `Release "${holdTarget?.name}" back to active operations? The listing stays unpublished until someone publishes it from Photos.`
            : `Put "${holdTarget?.name}" on hold? This also unpublishes the listing so it cannot stay on Google while closed. Releasing hold does not republish.`
        }
        confirmLabel={holdTarget?.status === 'on_hold' ? 'Release' : 'Hold'}
        severity="warning"
        onConfirm={handleHold}
        onCancel={() => setHoldTarget(null)}
      />

      <Dialog open={Boolean(featuresTarget)} onClose={() => setFeaturesTarget(null)} maxWidth="sm" fullWidth>
        <DialogTitle>Module Features — {featuresTarget?.name}</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Toggle which modules are enabled for this hostel
          </Typography>
          <FormGroup>
            {HOSTEL_FEATURES.map((feature) => (
              <FormControlLabel
                key={feature.key}
                control={(
                  <Checkbox
                    checked={Boolean(featuresDraft[feature.key])}
                    onChange={() => setFeaturesDraft((prev) => ({ ...prev, [feature.key]: !prev[feature.key] }))}
                  />
                )}
                label={feature.label}
              />
            ))}
          </FormGroup>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setFeaturesTarget(null)}>Cancel</Button>
          <Button variant="contained" disabled={savingFeatures} onClick={saveFeatures}>Save Features</Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete hostel"
        message={`Delete "${deleteTarget?.name}"? This removes the hostel, its database, rooms, residents, bookings, and the logins for its residents, staff, and supervisors. The owner login is removed only when they have no other hostel. This cannot be undone.`}
        confirmLabel="Delete"
        severity="error"
        loading={deleting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      <Dialog open={Boolean(planTarget)} onClose={() => setPlanTarget(null)} maxWidth="xs" fullWidth transitionDuration={0}>
        <DialogTitle>Plan — {planTarget?.name}</DialogTitle>
        <DialogContent>
          <TextField
            select
            fullWidth
            size="small"
            label="Package"
            value={planForm.plan}
            onChange={(event) => setPlanForm((prev) => ({ ...prev, plan: event.target.value }))}
            SelectProps={{ MenuProps: { PaperProps: { sx: { bgcolor: '#fff', color: '#0F172A' } } } }}
            sx={{ mt: 1, mb: 1.5 }}
          >
            <MenuItem value="regular">Regular</MenuItem>
            <MenuItem value="silver">Silver</MenuItem>
            <MenuItem value="gold">Gold</MenuItem>
          </TextField>
          <TextField
            select
            fullWidth
            size="small"
            label="Period"
            value={planForm.period}
            onChange={(event) => setPlanForm((prev) => ({ ...prev, period: event.target.value }))}
            SelectProps={{ MenuProps: { PaperProps: { sx: { bgcolor: '#fff', color: '#0F172A' } } } }}
            sx={{ mb: 1.5 }}
          >
            <MenuItem value="month">Monthly</MenuItem>
            <MenuItem value="year">Yearly</MenuItem>
          </TextField>
          <DateField
            fullWidth
            size="small"
            label="Comp until (optional)"
            value={planForm.compUntil}
            onChange={(value) => setPlanForm((prev) => ({ ...prev, compUntil: value }))}
            helperText="dd/mm/yyyy. Leave empty to expire after the selected period."
            sx={{ mb: 1.5 }}
          />
          <TextField
            fullWidth
            multiline
            minRows={2}
            label="Reason"
            value={planForm.reason}
            onChange={(event) => setPlanForm((prev) => ({ ...prev, reason: event.target.value }))}
            helperText={`${String(planForm.reason || '').trim().length} of 10 characters`}
          />
        </DialogContent>
        <DialogActions>
          <Button type="button" onClick={() => setPlanTarget(null)}>Cancel</Button>
          <Button
            variant="contained"
            disabled={savingPlan}
            onClick={async () => {
              if (String(planForm.reason || '').trim().length < 10) {
                enqueueSnackbar('Write a reason of at least 10 characters, then save the plan.', { variant: 'warning' });
                return;
              }
              setSavingPlan(true);
              try {
                const body = {
                  plan: planForm.plan,
                  period: planForm.period,
                  reason: planForm.reason,
                };
                if (planForm.compUntil) body.expires_at = planForm.compUntil;
                await api.post(`/super-admin/hostels/${planTarget.id}/plan`, body);
                enqueueSnackbar('Plan saved', { variant: 'success' });
                setPlanTarget(null);
                fetchHostels();
              } catch (err) {
                enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
              } finally {
                setSavingPlan(false);
              }
            }}
          >
            {savingPlan ? 'Saving...' : 'Save plan'}
          </Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog
        open={Boolean(approveTarget)}
        title="Approve Hostel"
        message={`Approve "${approveTarget?.name}" and set status to Active? Next, open Media to verify owner KYC and publish the listing.`}
        confirmLabel="Approve"
        severity="info"
        loading={approving}
        onConfirm={handleApprove}
        onCancel={() => setApproveTarget(null)}
      />

      <Dialog open={Boolean(rejectTarget)} onClose={() => setRejectTarget(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Reject Hostel</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ mb: 2 }}>
            Reject registration for "{rejectTarget?.name}"?
          </Typography>
          <TextField
            fullWidth
            label="Reason (optional)"
            multiline
            rows={2}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRejectTarget(null)}>Cancel</Button>
          <Button color="error" variant="contained" disabled={approving} onClick={handleReject}>
            Reject
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default HostelListPage;
