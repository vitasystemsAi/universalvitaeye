import { useCallback, useEffect, useState } from 'react';
import dayjs from 'dayjs';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Grid,
  IconButton,
  MenuItem,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TableSortLabel,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import ReplayIcon from '@mui/icons-material/Replay';
import DeleteSweepOutlinedIcon from '@mui/icons-material/DeleteSweepOutlined';
import DownloadOutlinedIcon from '@mui/icons-material/DownloadOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import { useSnackbar } from 'notistack';
import PageHeader from '../../components/common/PageHeader';
import DateField from '../../components/common/DateField';
import api, { extractData, getErrorMessage } from '../../services/api';
import { usePersistentState } from '../../hooks/usePersistentState';
import { isSettled, optimistic, patchRow } from '../../utils/optimistic';

const LEVEL_STYLES = {
  fatal: { bg: '#FEF2F2', color: '#991B1B', label: 'Fatal' },
  error: { bg: '#FDECEC', color: '#DC2626', label: 'Error' },
  warn: { bg: '#FEF3C7', color: '#B45309', label: 'Warn' },
  info: { bg: '#EFF6FF', color: '#1D4ED8', label: 'Info' },
};

const formatJsonPretty = (raw) => {
  if (!raw) return null;
  try {
    return JSON.stringify(typeof raw === 'string' ? JSON.parse(raw) : raw, null, 2);
  } catch {
    return String(raw);
  }
};

const escapeCsv = (val) => {
  const s = String(val ?? '');
  return `"${s.replace(/"/g, '""')}"`;
};

const ApplicationLogsPage = () => {
  const { enqueueSnackbar } = useSnackbar();
  const [logs, setLogs] = useState([]);
  const [summary, setSummary] = useState({ total_matching: 0, unresolved: 0, backend: 0, frontend: 0, today: 0 });
  const [loading, setLoading] = useState(true);
  const [page, setPage] = usePersistentState('page', 0);
  const [rowsPerPage, setRowsPerPage] = usePersistentState('rowsPerPage', 25);
  const [total, setTotal] = useState(0);

  // Filters
  const [search, setSearch] = usePersistentState('search', '');
  const [level, setLevel] = usePersistentState('levelDefaultError', 'error');
  const [source, setSource] = usePersistentState('source', '');
  const [resolved, setResolved] = usePersistentState('resolved', '');
  const [statusCode, setStatusCode] = usePersistentState('statusCode', '');
  const [dateFrom, setDateFrom] = usePersistentState('dateFrom', '');
  const [dateTo, setDateTo] = usePersistentState('dateTo', '');

  // Sorting
  const [sortBy, setSortBy] = usePersistentState('sortBy', 'created_at');
  const [sortDir, setSortDir] = usePersistentState('sortDir', 'desc');

  // Detail modal
  const [selected, setSelected] = useState(null);

  const load = useCallback(async ({ quiet } = {}) => {
    if (!quiet) setLoading(true);
    try {
      const params = {
        page: page + 1,
        limit: rowsPerPage,
        sortBy,
        sortDir,
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(level ? { level } : {}),
        ...(source ? { source } : {}),
        ...(resolved !== '' ? { resolved } : {}),
        ...(statusCode ? { statusCode } : {}),
        ...(dateFrom ? { dateFrom } : {}),
        ...(dateTo ? { dateTo } : {}),
      };
      const { data } = await api.get('/super-admin/logs', { params });
      const payload = extractData(data);
      setLogs(payload?.logs || []);
      setSummary(payload?.summary || { total_matching: 0, unresolved: 0, backend: 0, frontend: 0, today: 0 });
      setTotal(payload?.pagination?.total || 0);
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [page, rowsPerPage, sortBy, sortDir, search, level, source, resolved, statusCode, dateFrom, dateTo, enqueueSnackbar]);

  useEffect(() => {
    load();
  }, [load]);

  const handleSort = (column) => {
    if (sortBy === column) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(column);
      setSortDir(column === 'created_at' ? 'desc' : 'asc');
    }
    setPage(0);
  };

  const toggleResolve = async (row, nextResolved) => {
    const show = (value) => {
      setLogs((prev) => patchRow(prev, row.id, { resolved: value }));
      setSelected((open) => (open?.id === row.id ? { ...open, resolved: value } : open));
    };
    const key = `log-${row.id}`;
    try {
      const { data } = await optimistic({
        key,
        apply: () => show(nextResolved),
        send: () => api.patch(`/super-admin/logs/${row.id}/resolve`, { resolved: nextResolved }),
        undo: () => show(row.resolved),
      });
      enqueueSnackbar(data?.message || 'Updated log status', { variant: 'success' });
      if (!isSettled(key)) return;
      if (data?.data?.log) setSelected((open) => (open?.id === row.id ? data.data.log : open));
      load({ quiet: true });
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    }
  };

  const cleanupOld = async () => {
    if (!window.confirm('Delete resolved logs older than 30 days?')) return;
    try {
      const { data } = await api.delete('/super-admin/logs/cleanup', { params: { days: 30 } });
      enqueueSnackbar(data?.message || 'Old resolved logs cleaned', { variant: 'success' });
      load();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    }
  };

  const exportCsv = () => {
    const headers = ['ID', 'Timestamp', 'Level', 'Source', 'Method', 'URL', 'Status', 'Error Name', 'Message', 'User Email', 'Role', 'Hostel ID', 'IP', 'Resolved'];
    const lines = [
      headers.map(escapeCsv).join(','),
      ...logs.map((row) => [
        row.id,
        row.created_at ? dayjs(row.created_at).format('YYYY-MM-DD HH:mm:ss') : '',
        row.level,
        row.source,
        row.method || '',
        row.url || '',
        row.status_code || '',
        row.error_name || '',
        row.message || '',
        row.user_email || '',
        row.user_role || '',
        row.hostel_id || '',
        row.ip_address || '',
        row.resolved ? 'Resolved' : 'Unresolved',
      ].map(escapeCsv).join(',')),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `application_logs_${dayjs().format('YYYY-MM-DD_HH-mm')}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const copyText = async (text, label = 'Copied') => {
    try {
      await navigator.clipboard.writeText(String(text || ''));
      enqueueSnackbar(label, { variant: 'success' });
    } catch {
      enqueueSnackbar('Could not copy to clipboard', { variant: 'error' });
    }
  };

  const applyRange = (preset) => {
    const today = dayjs().format('YYYY-MM-DD');
    if (preset === 'today') {
      setDateFrom(today);
      setDateTo(today);
    } else if (preset === '7d') {
      setDateFrom(dayjs().subtract(6, 'day').format('YYYY-MM-DD'));
      setDateTo(today);
    } else if (preset === '30d') {
      setDateFrom(dayjs().subtract(29, 'day').format('YYYY-MM-DD'));
      setDateTo(today);
    } else {
      setDateFrom('');
      setDateTo('');
    }
    setPage(0);
  };

  const clearFilters = () => {
    setSearch('');
    setLevel('');
    setSource('');
    setResolved('');
    setStatusCode('');
    setDateFrom('');
    setDateTo('');
    setPage(0);
  };

  const kpis = [
    { label: 'Matching Logs', value: summary.total_matching, color: '#0B1D3A' },
    { label: 'Unresolved', value: summary.unresolved, color: '#DC2626' },
    { label: 'Today', value: summary.today, color: '#2563EB' },
    { label: 'Backend Errors', value: summary.backend, color: '#B45309' },
    { label: 'Frontend Errors', value: summary.frontend, color: '#7C3AED' },
  ];

  return (
    <Box>
      <PageHeader
        title="Application Logs"
        subtitle="Track backend API errors and client-side browser crashes to diagnose when, where, and why issues occur."
      >
        <Stack direction="row" spacing={1} flexWrap="wrap">
          <Button variant="outlined" size="small" startIcon={<DownloadOutlinedIcon />} disabled={!logs.length} onClick={exportCsv}>
            Export CSV
          </Button>
          <Button variant="outlined" size="small" color="error" startIcon={<DeleteSweepOutlinedIcon />} onClick={cleanupOld}>
            Clean 30d+
          </Button>
          <Button variant="contained" size="small" startIcon={<RefreshIcon />} onClick={load} disabled={loading}>
            Refresh
          </Button>
        </Stack>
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

      <Paper variant="outlined" sx={{ p: 2, mb: 2, borderRadius: 2 }}>
        <Grid container spacing={1.5} alignItems="center">
          <Grid item xs={12} md={2.5}>
            <TextField
              fullWidth
              size="small"
              label="Search"
              placeholder="Message, URL, error, email, stack"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(0); }}
            />
          </Grid>
          <Grid item xs={6} sm={3} md={1.3}>
            <TextField select fullWidth size="small" label="Level" value={level} onChange={(e) => { setLevel(e.target.value); setPage(0); }}>
              <MenuItem value="">All</MenuItem>
              <MenuItem value="fatal">Fatal</MenuItem>
              <MenuItem value="error">Error</MenuItem>
              <MenuItem value="warn">Warn</MenuItem>
              <MenuItem value="info">Info</MenuItem>
            </TextField>
          </Grid>
          <Grid item xs={6} sm={3} md={1.3}>
            <TextField select fullWidth size="small" label="Source" value={source} onChange={(e) => { setSource(e.target.value); setPage(0); }}>
              <MenuItem value="">All</MenuItem>
              <MenuItem value="backend">Backend</MenuItem>
              <MenuItem value="frontend">Frontend</MenuItem>
            </TextField>
          </Grid>
          <Grid item xs={6} sm={3} md={1.3}>
            <TextField select fullWidth size="small" label="Status" value={resolved} onChange={(e) => { setResolved(e.target.value); setPage(0); }}>
              <MenuItem value="">All</MenuItem>
              <MenuItem value="0">Unresolved</MenuItem>
              <MenuItem value="1">Resolved</MenuItem>
            </TextField>
          </Grid>
          <Grid item xs={6} sm={3} md={1.3}>
            <TextField select fullWidth size="small" label="HTTP Code" value={statusCode} onChange={(e) => { setStatusCode(e.target.value); setPage(0); }}>
              <MenuItem value="">All</MenuItem>
              <MenuItem value="500">500</MenuItem>
              <MenuItem value="503">503</MenuItem>
              <MenuItem value="422">422</MenuItem>
              <MenuItem value="404">404</MenuItem>
              <MenuItem value="403">403</MenuItem>
              <MenuItem value="401">401</MenuItem>
              <MenuItem value="400">400</MenuItem>
            </TextField>
          </Grid>
          <Grid item xs={6} sm={6} md={2.15}>
            <DateField label="From" value={dateFrom} onChange={(v) => { setDateFrom(v); setPage(0); }} size="small" />
          </Grid>
          <Grid item xs={6} sm={6} md={2.15}>
            <DateField label="To" value={dateTo} onChange={(v) => { setDateTo(v); setPage(0); }} size="small" />
          </Grid>
        </Grid>
        <Stack direction="row" spacing={1} sx={{ mt: 1.5 }} flexWrap="wrap" alignItems="center">
          <Typography variant="caption" color="text.secondary" fontWeight={700}>Quick dates:</Typography>
          <Button size="small" variant="text" onClick={() => applyRange('today')}>Today</Button>
          <Button size="small" variant="text" onClick={() => applyRange('7d')}>Last 7 days</Button>
          <Button size="small" variant="text" onClick={() => applyRange('30d')}>Last 30 days</Button>
          <Button size="small" variant="text" color="inherit" onClick={clearFilters}>Clear all filters</Button>
        </Stack>
      </Paper>

      <Paper variant="outlined" sx={{ borderRadius: 2, overflow: 'hidden' }}>
        <TableContainer>
          <Table size="small" sx={{ '& td, & th': { px: 1 } }}>
            <TableHead>
              <TableRow>
                <TableCell>
                  <TableSortLabel active={sortBy === 'created_at'} direction={sortBy === 'created_at' ? sortDir : 'desc'} onClick={() => handleSort('created_at')}>
                    When
                  </TableSortLabel>
                </TableCell>
                <TableCell>
                  <TableSortLabel active={sortBy === 'level'} direction={sortBy === 'level' ? sortDir : 'asc'} onClick={() => handleSort('level')}>
                    Level
                  </TableSortLabel>
                </TableCell>
                <TableCell>
                  <TableSortLabel active={sortBy === 'source'} direction={sortBy === 'source' ? sortDir : 'asc'} onClick={() => handleSort('source')}>
                    Source
                  </TableSortLabel>
                </TableCell>
                <TableCell>
                  <TableSortLabel active={sortBy === 'status_code'} direction={sortBy === 'status_code' ? sortDir : 'asc'} onClick={() => handleSort('status_code')}>
                    Code
                  </TableSortLabel>
                </TableCell>
                <TableCell>Where (Route / Page)</TableCell>
                <TableCell>Error / Message</TableCell>
                <TableCell>Who</TableCell>
                <TableCell>
                  <TableSortLabel active={sortBy === 'resolved'} direction={sortBy === 'resolved' ? sortDir : 'asc'} onClick={() => handleSort('resolved')}>
                    State
                  </TableSortLabel>
                </TableCell>
                <TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={9} align="center" sx={{ py: 4 }}>Loading application logs...</TableCell>
                </TableRow>
              ) : !logs.length ? (
                <TableRow>
                  <TableCell colSpan={9} align="center" sx={{ py: 4, color: 'text.secondary' }}>
                    No logs match the current filters.
                  </TableCell>
                </TableRow>
              ) : logs.map((row) => {
                const lvl = LEVEL_STYLES[row.level] || LEVEL_STYLES.error;
                return (
                  <TableRow
                    key={row.id}
                    hover
                    onClick={() => setSelected(row)}
                    sx={{ cursor: 'pointer', opacity: row.resolved ? 0.72 : 1 }}
                  >
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>
                      <Typography variant="body2" fontWeight={600}>
                        {row.created_at ? dayjs(row.created_at).format('DD/MM/YYYY') : '—'}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {row.created_at ? dayjs(row.created_at).format('HH:mm:ss') : ''}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      <Chip size="small" label={lvl.label} sx={{ bgcolor: lvl.bg, color: lvl.color, fontWeight: 700 }} />
                    </TableCell>
                    <TableCell>
                      <Chip size="small" variant="outlined" label={row.source === 'frontend' ? 'Frontend' : 'Backend'} />
                    </TableCell>
                    <TableCell sx={{ fontWeight: 700 }}>{row.status_code || '—'}</TableCell>
                    <TableCell sx={{ maxWidth: 180 }}>
                      <Typography variant="caption" fontWeight={700} color="primary.main" sx={{ mr: 0.5 }}>
                        {row.method || 'UI'}
                      </Typography>
                      <Typography variant="body2" noWrap title={row.url || ''}>
                        {row.url || '—'}
                      </Typography>
                    </TableCell>
                    <TableCell sx={{ maxWidth: 230 }}>
                      <Typography variant="caption" fontWeight={700} color="text.secondary" display="block">
                        {row.error_name || 'Error'}
                      </Typography>
                      <Typography variant="body2" noWrap title={row.message || ''}>
                        {row.message}
                      </Typography>
                    </TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>
                      <Typography variant="body2">{row.user_email || 'Anonymous'}</Typography>
                      <Typography variant="caption" color="text.secondary">
                        {row.user_role || '—'}{row.hostel_id ? ` · PG #${row.hostel_id}` : ''}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      <Chip
                        size="small"
                        label={row.resolved ? 'Resolved' : 'Open'}
                        color={row.resolved ? 'success' : 'error'}
                        variant={row.resolved ? 'outlined' : 'filled'}
                      />
                    </TableCell>
                    <TableCell align="right" onClick={(e) => e.stopPropagation()} sx={{ whiteSpace: 'nowrap' }}>
                      <Tooltip title="View full details">
                        <IconButton size="small" onClick={() => setSelected(row)}>
                          <VisibilityOutlinedIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title={row.resolved ? 'Reopen' : 'Mark resolved'}>
                        <span>
                          <IconButton
                            size="small"
                            color={row.resolved ? 'warning' : 'success'}
                            onClick={() => toggleResolve(row, !row.resolved)}
                          >
                            {row.resolved ? <ReplayIcon fontSize="small" /> : <CheckCircleOutlineIcon fontSize="small" />}
                          </IconButton>
                        </span>
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
        <TablePagination
          component="div"
          count={total}
          page={page}
          onPageChange={(_, next) => setPage(next)}
          rowsPerPage={rowsPerPage}
          onRowsPerPageChange={(e) => { setRowsPerPage(parseInt(e.target.value, 10)); setPage(0); }}
          rowsPerPageOptions={[15, 25, 50, 100]}
        />
      </Paper>

      {/* Detail Dialog */}
      <Dialog open={Boolean(selected)} onClose={() => setSelected(null)} maxWidth="md" fullWidth>
        {selected && (
          <>
            <DialogTitle component="div" sx={{ pb: 1 }}>
              <Stack direction="row" justifyContent="space-between" alignItems="center" gap={1} flexWrap="wrap">
                <Box>
                  <Typography component="h2" variant="h6" fontWeight={700}>
                    {selected.error_name || 'Error'} {selected.status_code ? `(${selected.status_code})` : ''}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    Log #{selected.id} · {selected.created_at ? dayjs(selected.created_at).format('DD/MM/YYYY HH:mm:ss') : '—'} · {selected.source}
                  </Typography>
                </Box>
                <Stack direction="row" spacing={1}>
                  <Chip
                    size="small"
                    label={(LEVEL_STYLES[selected.level] || LEVEL_STYLES.error).label}
                    sx={{
                      bgcolor: (LEVEL_STYLES[selected.level] || LEVEL_STYLES.error).bg,
                      color: (LEVEL_STYLES[selected.level] || LEVEL_STYLES.error).color,
                      fontWeight: 700,
                    }}
                  />
                  <Chip size="small" label={selected.resolved ? 'Resolved' : 'Open'} color={selected.resolved ? 'success' : 'error'} />
                </Stack>
              </Stack>
            </DialogTitle>
            <DialogContent dividers sx={{ display: 'grid', gap: 2 }}>
              <Alert severity={selected.level === 'info' ? 'info' : (selected.level === 'warn' ? 'warning' : 'error')}>
                {selected.message}
              </Alert>

              <Grid container spacing={1.5}>
                <Grid item xs={12} sm={6}>
                  <Typography variant="caption" color="text.secondary" fontWeight={700}>WHERE</Typography>
                  <Typography variant="body2" sx={{ wordBreak: 'break-all' }}>
                    <strong>{selected.method || 'UI'}</strong> {selected.url || '—'}
                  </Typography>
                </Grid>
                <Grid item xs={12} sm={6}>
                  <Typography variant="caption" color="text.secondary" fontWeight={700}>WHO</Typography>
                  <Typography variant="body2">
                    {selected.user_email || 'Anonymous'} ({selected.user_role || 'guest'}{selected.user_id ? ` · #${selected.user_id}` : ''})
                    {selected.hostel_id ? ` · Hostel #${selected.hostel_id}` : ''}
                  </Typography>
                </Grid>
                <Grid item xs={12} sm={6}>
                  <Typography variant="caption" color="text.secondary" fontWeight={700}>IP ADDRESS</Typography>
                  <Typography variant="body2">{selected.ip_address || '—'}</Typography>
                </Grid>
                <Grid item xs={12} sm={6}>
                  <Typography variant="caption" color="text.secondary" fontWeight={700}>USER AGENT</Typography>
                  <Typography variant="body2" sx={{ wordBreak: 'break-word' }}>{selected.user_agent || '—'}</Typography>
                </Grid>
              </Grid>

              {selected.stack && (
                <Box>
                  <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 0.5 }}>
                    <Typography variant="caption" color="text.secondary" fontWeight={700}>STACK TRACE</Typography>
                    <Button size="small" startIcon={<ContentCopyIcon fontSize="small" />} onClick={() => copyText(selected.stack, 'Stack trace copied')}>
                      Copy
                    </Button>
                  </Stack>
                  <Box
                    component="pre"
                    sx={{
                      m: 0,
                      p: 1.5,
                      borderRadius: 1.5,
                      bgcolor: '#0F172A',
                      color: '#E2E8F0',
                      fontSize: 12,
                      overflow: 'auto',
                      maxHeight: 280,
                      fontFamily: 'monospace',
                    }}
                  >
                    {selected.stack}
                  </Box>
                </Box>
              )}

              {selected.request_payload && (
                <Box>
                  <Divider sx={{ mb: 1.5 }} />
                  <Typography variant="caption" color="text.secondary" fontWeight={700}>SANITIZED REQUEST PAYLOAD</Typography>
                  <Box
                    component="pre"
                    sx={{ m: 0, mt: 0.5, p: 1.5, borderRadius: 1.5, bgcolor: '#F8FAFC', border: '1px solid #E2E8F0', fontSize: 12, overflow: 'auto', maxHeight: 200 }}
                  >
                    {formatJsonPretty(selected.request_payload)}
                  </Box>
                </Box>
              )}

              {selected.metadata && (
                <Box>
                  <Typography variant="caption" color="text.secondary" fontWeight={700}>METADATA</Typography>
                  <Box
                    component="pre"
                    sx={{ m: 0, mt: 0.5, p: 1.5, borderRadius: 1.5, bgcolor: '#F8FAFC', border: '1px solid #E2E8F0', fontSize: 12, overflow: 'auto', maxHeight: 160 }}
                  >
                    {formatJsonPretty(selected.metadata)}
                  </Box>
                </Box>
              )}
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 1.5 }}>
              <Button onClick={() => setSelected(null)}>Close</Button>
              <Button
                variant="contained"
                color={selected.resolved ? 'warning' : 'success'}
                onClick={() => toggleResolve(selected, !selected.resolved)}
              >
                {selected.resolved ? 'Reopen' : 'Mark Resolved'}
              </Button>
            </DialogActions>
          </>
        )}
      </Dialog>
    </Box>
  );
};

export default ApplicationLogsPage;


