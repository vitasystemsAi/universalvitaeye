import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import dayjs from 'dayjs';
import {
  Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle,
  Grid, MenuItem, Paper, Stack, Tab, Table, TableBody, TableCell,
  TableContainer, TableHead, TableRow, Tabs, TextField, Typography,
} from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';
import { useSnackbar } from 'notistack';
import PageHeader from '../../components/common/PageHeader';
import DateField from '../../components/common/DateField';
import api, { extractData, getErrorMessage } from '../../services/api';
import { formatCurrency } from '../../utils/constants';
import { planStatusLabel, visibleNote } from '../../utils/displayCopy';
import { atmosphereFilterSx, atmosphereOutlinedBtnSx, atmosphereSelectMenuProps } from '../../styles/atmosphere';

const fmtDate = (value, empty = 'Not set') => (value ? dayjs(value).format('DD/MM/YYYY') : empty);
const periodLabel = (period) => (period === 'year' ? 'Yearly' : period === 'month' ? 'Monthly' : '—');

const statusColor = (status) => {
  if (status === 'active') return 'success';
  if (status === 'grace' || status === 'pending') return 'warning';
  if (status === 'lapsed' || status === 'cancelled') return 'error';
  return 'default';
};

const daysChip = (days) => {
  if (days == null) return <Typography variant="caption" color="text.secondary">—</Typography>;
  if (days < 0) return <Chip size="small" color="error" label={`Expired (${Math.abs(days)}d ago)`} />;
  if (days === 0) return <Chip size="small" color="warning" label="Expires today" />;
  if (days <= 14) return <Chip size="small" color="warning" label={`${days}d left`} />;
  return <Chip size="small" color="success" label={`${days}d left`} />;
};

const SubscriptionsPage = () => {
  const { enqueueSnackbar } = useSnackbar();
  const [tab, setTab] = useState(0);
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState({ total: 0, active: 0, comp: 0, grace: 0, lapsed: 0, expiring_soon: 0 });
  const [items, setItems] = useState([]);
  const [history, setHistory] = useState([]);

  const [search, setSearch] = useState('');
  const [planFilter, setPlanFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [assignTarget, setAssignTarget] = useState(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ plan: 'silver', period: 'year', compUntil: '', reason: '' });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/super-admin/subscriptions');
      const payload = extractData(data) || {};
      setSummary(payload.summary || { total: 0, active: 0, comp: 0, grace: 0, lapsed: 0, expiring_soon: 0 });
      setItems(payload.items || []);
      setHistory(payload.history || []);
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [enqueueSnackbar]);

  useEffect(() => { load(); }, [load]);

  const filteredItems = useMemo(() => items.filter((row) => {
    if (planFilter && row.plan !== planFilter) return false;
    if (statusFilter && row.plan_status !== statusFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const hit = [row.name, row.code, row.city, row.owner?.name, row.owner?.email]
        .filter(Boolean)
        .some((val) => String(val).toLowerCase().includes(q));
      if (!hit) return false;
    }
    return true;
  }), [items, planFilter, statusFilter, search]);

  const openAssign = (row) => {
    setAssignTarget(row);
    setForm({
      plan: row.plan || 'silver',
      period: row.plan_period || 'year',
      compUntil: row.plan_expires_at ? String(row.plan_expires_at).slice(0, 10) : '',
      reason: '',
    });
  };

  const handleAssign = async () => {
    if (!assignTarget) return;
    if (String(form.reason || '').trim().length < 10) {
      enqueueSnackbar('Write a reason of at least 10 characters, then save the subscription.', { variant: 'warning' });
      return;
    }
    setSaving(true);
    try {
      const body = { plan: form.plan, period: form.period, reason: form.reason.trim() };
      if (form.compUntil) body.expires_at = form.compUntil;
      await api.post(`/super-admin/hostels/${assignTarget.hostel_id}/plan`, body);
      enqueueSnackbar(`Subscription updated for ${assignTarget.name}`, { variant: 'success' });
      setAssignTarget(null);
      load();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const kpis = [
    { label: 'Total PGs', value: summary.total, color: '#0B1D3A' },
    { label: 'Paid Active', value: summary.active, color: '#15803D' },
    { label: 'Comp / Trial', value: summary.comp, color: '#2563EB' },
    { label: 'Grace / Lapsed', value: (summary.grace || 0) + (summary.lapsed || 0), color: '#DC2626' },
    { label: 'Expiring in 14d', value: summary.expiring_soon, color: '#B45309' },
  ];

  return (
    <Box>
      <PageHeader
        title="Subscriptions"
        subtitle="Track every client PG package — start date, end date, grace window, days remaining, and assignment history."
      >
        <Button component={RouterLink} to="/super-admin/plans" variant="outlined" sx={atmosphereOutlinedBtnSx}>
          Manage Pricing
        </Button>
        <Button startIcon={<RefreshIcon />} onClick={load} variant="contained" disabled={loading}>
          Refresh
        </Button>
      </PageHeader>

      <Grid container spacing={2} sx={{ mb: 2 }}>
        {kpis.map((item) => (
          <Grid item xs={6} sm={4} md={2.4} key={item.label}>
            <Paper variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
              <Typography variant="caption" color="text.secondary" fontWeight={600}>{item.label}</Typography>
              <Typography variant="h5" fontWeight={800} sx={{ color: item.color, mt: 0.25 }}>{item.value}</Typography>
            </Paper>
          </Grid>
        ))}
      </Grid>

      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 2 }}>
        <Tab label={`Client PGs (${items.length})`} />
        <Tab label={`Subscription History (${history.length})`} />
      </Tabs>

      {tab === 0 && (
        <>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ mb: 2 }}>
            <TextField
              size="small"
              label="Search PG or owner"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              sx={{ flex: 1, minWidth: 220 }}
            />
            <TextField
              select
              size="small"
              label="Package"
              InputLabelProps={{ shrink: true }}
              SelectProps={{ displayEmpty: true, MenuProps: atmosphereSelectMenuProps }}
              value={planFilter}
              onChange={(e) => setPlanFilter(e.target.value)}
              sx={{ minWidth: 150, ...atmosphereFilterSx }}
            >
              <MenuItem value="">All Packages</MenuItem>
              <MenuItem value="regular">Regular</MenuItem>
              <MenuItem value="silver">Silver</MenuItem>
              <MenuItem value="gold">Gold</MenuItem>
            </TextField>
            <TextField
              select
              size="small"
              label="Status"
              InputLabelProps={{ shrink: true }}
              SelectProps={{ displayEmpty: true, MenuProps: atmosphereSelectMenuProps }}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              sx={{ minWidth: 150, ...atmosphereFilterSx }}
            >
              <MenuItem value="">All Statuses</MenuItem>
              <MenuItem value="active">Active</MenuItem>
              <MenuItem value="comp">Complimentary</MenuItem>
              <MenuItem value="grace">Grace</MenuItem>
              <MenuItem value="lapsed">Lapsed</MenuItem>
              <MenuItem value="pending">Pending</MenuItem>
            </TextField>
          </Stack>

          <Paper variant="outlined" sx={{ borderRadius: 2, overflow: 'hidden' }}>
            <TableContainer>
              <Table size="small" sx={{ '& td, & th': { px: 1.25 } }}>
                <TableHead>
                  <TableRow>
                    <TableCell>PG</TableCell>
                    <TableCell>Owner</TableCell>
                    <TableCell>Package</TableCell>
                    <TableCell>Period</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell>Start Date</TableCell>
                    <TableCell>End Date</TableCell>
                    <TableCell>Grace Ends</TableCell>
                    <TableCell>Days Left</TableCell>
                    <TableCell align="right">Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {loading ? (
                    <TableRow><TableCell colSpan={10} align="center" sx={{ py: 4 }}>Loading subscriptions...</TableCell></TableRow>
                  ) : filteredItems.length === 0 ? (
                    <TableRow><TableCell colSpan={10} align="center" sx={{ py: 4, color: 'text.secondary' }}>No PGs match the current filters.</TableCell></TableRow>
                  ) : filteredItems.map((row) => (
                    <TableRow key={row.hostel_id} hover>
                      <TableCell>
                        <Typography variant="body2" fontWeight={700}>{row.name}</Typography>
                        <Typography variant="caption" color="text.secondary">{row.code || '—'} · {row.city}</Typography>
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2">{row.owner?.name || '—'}</Typography>
                        <Typography variant="caption" color="text.secondary">{row.owner?.email || ''}</Typography>
                      </TableCell>
                      <TableCell>
                        <Chip size="small" color="primary" label={String(row.plan || 'regular').toUpperCase()} />
                      </TableCell>
                      <TableCell>{periodLabel(row.plan_period)}</TableCell>
                      <TableCell>
                        <Chip size="small" color={statusColor(row.plan_status)} variant="outlined" label={planStatusLabel(row.plan_status)} />
                      </TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmtDate(row.plan_starts_at)}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmtDate(row.plan_expires_at, row.plan_status === 'comp' ? 'No end date' : 'Not set')}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmtDate(row.plan_grace_ends_at)}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{daysChip(row.days_left)}</TableCell>
                      <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                        <Stack direction="row" spacing={0.75} justifyContent="flex-end">
                          <Button size="small" variant="contained" onClick={() => openAssign(row)}>
                            Assign
                          </Button>
                          <Button size="small" component={RouterLink} to={`/settings?tab=plan&hostelId=${row.hostel_id}`}>
                            Invoices
                          </Button>
                        </Stack>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Paper>
        </>
      )}

      {tab === 1 && (
        <Paper variant="outlined" sx={{ borderRadius: 2, overflow: 'hidden' }}>
          <TableContainer>
            <Table size="small" sx={{ '& td, & th': { px: 1.25 } }}>
              <TableHead>
                <TableRow>
                  <TableCell>PG</TableCell>
                  <TableCell>Package</TableCell>
                  <TableCell>Period</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell>Start Date</TableCell>
                  <TableCell>End Date</TableCell>
                  <TableCell>Grace Ends</TableCell>
                  <TableCell align="right">Amount (incl. GST)</TableCell>
                  <TableCell>Notes / Reason</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {history.length === 0 ? (
                  <TableRow><TableCell colSpan={9} align="center" sx={{ py: 4, color: 'text.secondary' }}>No subscription assignments recorded yet.</TableCell></TableRow>
                ) : history.map((row) => (
                  <TableRow key={row.id} hover>
                    <TableCell>
                      <Typography variant="body2" fontWeight={600}>{row.hostel_name}</Typography>
                      <Typography variant="caption" color="text.secondary">{row.hostel_code || '—'}</Typography>
                    </TableCell>
                    <TableCell><Chip size="small" color="primary" label={String(row.plan || '').toUpperCase()} /></TableCell>
                    <TableCell>{periodLabel(row.period)}</TableCell>
                    <TableCell><Chip size="small" color={statusColor(row.status)} variant="outlined" label={planStatusLabel(row.status)} /></TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmtDate(row.starts_at)}</TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmtDate(row.expires_at)}</TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmtDate(row.grace_ends_at)}</TableCell>
                    <TableCell align="right">{row.amount_inc_gst != null ? formatCurrency(row.amount_inc_gst) : 'Complimentary'}</TableCell>
                    <TableCell sx={{ maxWidth: 240 }}>{visibleNote(row.notes) || '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </Paper>
      )}

      <Dialog open={Boolean(assignTarget)} onClose={() => { if (!saving) setAssignTarget(null); }} maxWidth="xs" fullWidth transitionDuration={0}>
        <DialogTitle>Assign Subscription — {assignTarget?.name}</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} sx={{ mt: 1 }}>
            <TextField
              select
              fullWidth
              size="small"
              label="Package"
              value={form.plan}
              onChange={(e) => setForm((prev) => ({ ...prev, plan: e.target.value }))}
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
              value={form.period}
              onChange={(e) => setForm((prev) => ({ ...prev, period: e.target.value }))}
            >
              <MenuItem value="month">Monthly</MenuItem>
              <MenuItem value="year">Yearly</MenuItem>
            </TextField>
            <DateField
              fullWidth
              size="small"
              label="End / Comp until (optional)"
              value={form.compUntil}
              onChange={(value) => setForm((prev) => ({ ...prev, compUntil: value }))}
              helperText="Leave empty to auto-set end date based on the selected period."
            />
            <TextField
              fullWidth
              multiline
              minRows={2}
              label="Reason"
              value={form.reason}
              onChange={(e) => setForm((prev) => ({ ...prev, reason: e.target.value }))}
              helperText={`${String(form.reason || '').trim().length} of 10 characters`}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button type="button" onClick={() => setAssignTarget(null)} disabled={saving}>Cancel</Button>
          <Button variant="contained" disabled={saving} onClick={handleAssign}>
            {saving ? 'Saving...' : 'Save Subscription'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default SubscriptionsPage;
