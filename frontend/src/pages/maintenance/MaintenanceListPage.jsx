import { useCallback, useEffect, useState } from 'react';
import { Box, Button, Chip, MenuItem, Stack, TextField, Typography } from '@mui/material';
import EventRepeatIcon from '@mui/icons-material/EventRepeat';
import dayjs from 'dayjs';
import { useSnackbar } from 'notistack';
import { usePersistentState } from '../../hooks/usePersistentState';
import PageHeader from '../../components/common/PageHeader';
import DataTable from '../../components/common/DataTable';
import SearchBar from '../../components/common/SearchBar';
import StatusChip from '../../components/common/StatusChip';
import useAuth from '../../hooks/useAuth';
import api, { extractData, extractPaginated, getErrorMessage } from '../../services/api';
import { DEFAULT_PAGE_SIZE, PRIORITY_LABELS } from '../../utils/constants';
import { atmosphereFilterSx, atmosphereSelectMenuProps } from '../../styles/atmosphere';
import TicketDialog from './TicketDialog';
import NewTicketDialog from './NewTicketDialog';
import ServicePlansDialog from './ServicePlansDialog';
import { STAGE_COLORS, STAGE_FILTERS, STAGE_LABELS } from './ticketRules';
import { optimistic, patchRow, unpatchRow } from '../../utils/optimistic';

const MaintenanceListPage = () => {
  const { enqueueSnackbar } = useSnackbar();
  const { user, isStaff } = useAuth();
  const canManage = !isStaff || Boolean(user?.allowed_pages?.includes?.('maintenance'));
  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState({});
  const [total, setTotal] = useState(0);
  const [hostels, setHostels] = useState([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = usePersistentState('page', 0);
  const [rowsPerPage, setRowsPerPage] = usePersistentState('rowsPerPage', DEFAULT_PAGE_SIZE);
  const [stage, setStage] = usePersistentState('stage', 'open');
  const [kind, setKind] = usePersistentState('kind', '');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(null);
  const [adding, setAdding] = useState(false);
  const [plansOpen, setPlansOpen] = useState(false);

  useEffect(() => {
    if (!canManage) return;
    api.get('/hostels', { params: { limit: 100 } }).then(({ data }) => setHostels(extractPaginated(data).data || [])).catch(() => {});
  }, [canManage]);

  const load = useCallback(async ({ quiet } = {}) => {
    if (!quiet) setLoading(true);
    try {
      const { data } = await api.get('/maintenance/tickets', {
        params: { page: page + 1, limit: rowsPerPage, stage, kind: kind || undefined, search: search || undefined },
      });
      const result = extractData(data);
      setRows(result.rows);
      setTotal(result.total);
      setSummary(result.summary);
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [page, rowsPerPage, stage, kind, search, enqueueSnackbar]);

  useEffect(() => { load(); }, [load]);

  const choose = (setter) => (value) => { setter(value); setPage(0); };
  const onSearch = useCallback((value) => { setSearch(value); setPage(0); }, [setPage]);
  const quickChange = async (ticket, patch, send) => {
    try {
      const { data } = await optimistic({
        key: `ticket-${ticket.key}`,
        apply: () => {
          setSelected(null);
          setRows((prev) => patchRow(prev, ticket.key, patch, 'key'));
        },
        send,
        undo: () => setRows((prev) => unpatchRow(prev, ticket, patch, 'key')),
      });
      enqueueSnackbar(data?.message || 'Saved', { variant: 'success' });
      load({ quiet: true });
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    }
  };
  const saved = () => { setSelected(null); setAdding(false); load(); };

  const columns = [
    {
      field: 'title',
      headerName: 'Ticket',
      renderCell: ({ row }) => (
        <Box>
          <Typography variant="body2" fontWeight={600}>{row.title}</Typography>
          <Typography variant="caption" color="text.secondary">
            {row.kind === 'issue' ? `Tenant issue${row.tenant?.full_name ? ` · ${row.tenant.full_name}` : ''}` : 'PG job'}
          </Typography>
        </Box>
      ),
    },
    { field: 'room', headerName: 'Room', renderCell: ({ row }) => row.room?.room_number || 'Building' },
    ...(hostels.length > 1 ? [{ field: 'hostel', headerName: 'PG', renderCell: ({ row }) => row.hostel?.name || '—' }] : []),
    { field: 'priority', headerName: 'Priority', renderCell: ({ value }) => <StatusChip status={value} label={PRIORITY_LABELS[value]} /> },
    { field: 'assignee_name', headerName: 'Given to', renderCell: ({ value }) => value || 'Nobody yet' },
    {
      field: 'stage',
      headerName: 'Status',
      renderCell: ({ row }) => (
        <Stack direction="row" spacing={0.5}>
          <Chip size="small" color={STAGE_COLORS[row.stage]} label={STAGE_LABELS[row.stage]} />
          {row.overdue && <Chip size="small" color="error" variant="outlined" label="Late" />}
        </Stack>
      ),
    },
    { field: 'created_at', headerName: 'Added', renderCell: ({ value }) => (value ? dayjs(value).format('DD/MM/YYYY') : '—') },
    { field: 'open', headerName: '', renderCell: ({ row }) => <Button size="small" onClick={() => setSelected(row)}>Open</Button> },
  ];

  return (
    <Box>
      <PageHeader
        title="Maintenance"
        subtitle={canManage ? 'Room issues from tenants and jobs for the PG. Each stays here until the work is done and checked.' : 'Jobs given to you.'}
        {...(canManage ? { actionLabel: 'New ticket', onAction: () => setAdding(true) } : {})}
      >
        {canManage && <Button variant="outlined" startIcon={<EventRepeatIcon />} onClick={() => setPlansOpen(true)}>Repeat services</Button>}
      </PageHeader>

      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mb: 2 }}>
        {STAGE_FILTERS.map(([value, label]) => (
          <Chip
            key={value} clickable onClick={() => choose(setStage)(value)}
            color={stage === value ? 'primary' : 'default'} variant={stage === value ? 'filled' : 'outlined'}
            label={summary[value] == null ? label : `${label} (${summary[value]})`}
          />
        ))}
      </Stack>
      <Box sx={{ mb: 2, display: 'flex', gap: 1, flexWrap: 'wrap' }}>
        <SearchBar placeholder="Search tenant, room, work…" onSearch={onSearch} sx={{ flex: 1, maxWidth: 360, minWidth: 220 }} />
        <TextField
          select size="small" label="Type" value={kind} onChange={(event) => choose(setKind)(event.target.value)}
          sx={{ minWidth: 160, ...atmosphereFilterSx }} SelectProps={{ MenuProps: atmosphereSelectMenuProps, displayEmpty: true }} InputLabelProps={{ shrink: true }}
        >
          <MenuItem value="">All tickets</MenuItem>
          <MenuItem value="issue">Tenant issues</MenuItem>
          <MenuItem value="job">PG jobs</MenuItem>
        </TextField>
      </Box>

      <DataTable
        columns={columns} rows={rows} loading={loading} page={page} rowsPerPage={rowsPerPage} totalCount={total}
        onPageChange={setPage} onRowsPerPageChange={choose(setRowsPerPage)} showActions={false} emptyMessage="No tickets here"
      />

      <TicketDialog ticket={selected} canManage={canManage} onClose={() => setSelected(null)} onChanged={saved} onQuickChange={quickChange} />
      <NewTicketDialog open={adding} hostels={hostels} onClose={() => setAdding(false)} onSaved={saved} />
      <ServicePlansDialog open={plansOpen} hostels={hostels} onClose={() => { setPlansOpen(false); load(); }} />
    </Box>
  );
};

export default MaintenanceListPage;
