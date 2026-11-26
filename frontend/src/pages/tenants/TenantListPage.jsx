import { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import {
  Box, TextField, MenuItem, Tabs, Tab, Chip, IconButton, Tooltip, alpha,
} from '@mui/material';
import PersonOffIcon from '@mui/icons-material/PersonOff';
import { brand } from '../../styles/theme';
import TenantViewDialog from './TenantViewDialog';
import { useSnackbar } from 'notistack';
import PageHeader from '../../components/common/PageHeader';
import DataTable from '../../components/common/DataTable';
import StatusChip from '../../components/common/StatusChip';
import SearchBar from '../../components/common/SearchBar';
import api, { extractPaginated, getErrorMessage } from '../../services/api';
import { DEFAULT_PAGE_SIZE, displayEmail } from '../../utils/constants';
import { atmosphereFilterSx, atmosphereSelectMenuProps, atmosphereTabsSx } from '../../styles/atmosphere';
import InactivateTenantDialog from './InactivateTenantDialog';

const ACTIVE_HOSTEL_KEY = 'vitastay_active_hostel';

const TABS = {
  active: { label: 'Active Tenants', statuses: 'active,pending' },
  inactive: { label: 'Inactive Tenants', statuses: 'inactive,moved_out' },
};

const STATUS_OPTIONS = {
  active: [{ value: 'active', label: 'Active' }, { value: 'pending', label: 'Pending' }],
  inactive: [{ value: 'inactive', label: 'Inactive' }, { value: 'moved_out', label: 'Moved Out' }],
};

const TenantListPage = () => {
  const navigate = useNavigate();
  const { enqueueSnackbar } = useSnackbar();
  const [tab, setTab] = useState('active');
  const [rows, setRows] = useState([]);
  const [hostels, setHostels] = useState([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(DEFAULT_PAGE_SIZE);
  const [totalCount, setTotalCount] = useState(0);
  const [counts, setCounts] = useState({ active: null, inactive: null });
  const [search, setSearch] = useState('');
  const [hostelFilter, setHostelFilter] = useState(() => sessionStorage.getItem(ACTIVE_HOSTEL_KEY) || '');
  const [statusFilter, setStatusFilter] = useState('');
  const [inactivateTarget, setInactivateTarget] = useState(null);
  const [viewTarget, setViewTarget] = useState(null);

  useEffect(() => {
    api.get('/hostels', { params: { limit: 100 } })
      .then(({ data }) => {
        const list = extractPaginated(data).data || [];
        setHostels(list);
        setHostelFilter((current) => {
          const stillValid = list.some((hostel) => String(hostel.id) === String(current));
          return stillValid ? String(current) : (list[0] ? String(list[0].id) : '');
        });
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (hostelFilter) sessionStorage.setItem(ACTIVE_HOSTEL_KEY, String(hostelFilter));
  }, [hostelFilter]);

  const fetchCounts = useCallback(async () => {
    if (!hostelFilter) return;
    const entries = await Promise.all(Object.entries(TABS).map(async ([key, cfg]) => {
      try {
        const { data } = await api.get('/tenants', {
          params: { page: 1, limit: 1, hostelId: hostelFilter || undefined, status: cfg.statuses },
        });
        return [key, extractPaginated(data).pagination.total];
      } catch {
        return [key, null];
      }
    }));
    setCounts(Object.fromEntries(entries));
  }, [hostelFilter]);

  const fetchTenants = useCallback(async () => {
    if (!hostelFilter) {
      setRows([]);
      setTotalCount(0);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const { data } = await api.get('/tenants', {
        params: {
          page: page + 1,
          limit: rowsPerPage,
          search: search || undefined,
          hostelId: hostelFilter,
          status: statusFilter || TABS[tab].statuses,
        },
      });
      const { data: list, pagination } = extractPaginated(data);
      setRows(list);
      setTotalCount(pagination.total);
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [tab, page, rowsPerPage, search, hostelFilter, statusFilter, enqueueSnackbar]);

  useEffect(() => { fetchTenants(); }, [fetchTenants]);
  useEffect(() => { fetchCounts(); }, [fetchCounts]);

  const closeInactivate = useCallback(() => setInactivateTarget(null), []);
  const closeView = useCallback(() => setViewTarget(null), []);
  const onInactivated = useCallback(() => {
    setInactivateTarget(null);
    fetchTenants();
    fetchCounts();
  }, [fetchTenants, fetchCounts]);

  const changeTab = (_, value) => {
    setTab(value);
    setStatusFilter('');
    setPage(0);
  };

  const nameColumn = {
    field: 'name',
    headerName: 'Name',
    renderCell: ({ row }) => row.full_name || `${row.user?.first_name || ''} ${row.user?.last_name || ''}`.trim() || '—',
  };
  const phoneColumn = { field: 'phone', headerName: 'Phone', renderCell: ({ row }) => row.user?.phone || '—' };
  const hostelColumn = { field: 'hostel', headerName: 'Hostel', renderCell: ({ row }) => row.hostel?.name || '—' };
  const statusColumn = { field: 'status', headerName: 'Status', renderCell: ({ value }) => <StatusChip status={value} /> };

  const columns = tab === 'active'
    ? [
      nameColumn,
      { field: 'email', headerName: 'Email', renderCell: ({ row }) => displayEmail(row.user?.email) || '—' },
      phoneColumn,
      hostelColumn,
      {
        field: 'room',
        headerName: 'Room / Bed',
        renderCell: ({ row }) => (row.room?.room_number
          ? `${row.room.room_number}${row.bed?.bed_number ? ` · Bed ${row.bed.bed_number}` : ''}`
          : '—'),
      },
      statusColumn,
    ]
    : [
      nameColumn,
      phoneColumn,
      hostelColumn,
      {
        field: 'move_in_date',
        headerName: 'Joined On',
        renderCell: ({ value }) => (value ? dayjs(value).format('DD MMM YYYY') : '—'),
      },
      {
        field: 'move_out_date',
        headerName: 'Inactive Since',
        renderCell: ({ value }) => (value ? dayjs(value).format('DD MMM YYYY') : '—'),
      },
      statusColumn,
    ];

  const selectedHostel = hostels.find((hostel) => String(hostel.id) === String(hostelFilter));

  const tabLabel = (key) => (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
      {TABS[key].label}
      {counts[key] !== null && (
        <Chip
          size="small"
          label={counts[key]}
          sx={{
            height: 20,
            minWidth: 24,
            fontSize: 11,
            fontWeight: 700,
            color: tab === key ? brand.navy : '#fff',
            bgcolor: tab === key ? '#fff' : alpha('#fff', 0.18),
          }}
        />
      )}
    </Box>
  );

  return (
    <Box>
      <PageHeader
        title="Tenants"
        subtitle={selectedHostel ? `Private register for ${selectedHostel.name} only` : 'Select a hostel to view its tenants'}
        actionLabel="Add Tenant"
        actionTo="/tenants/new"
      />

      <Tabs
        value={tab}
        onChange={changeTab}
        sx={{
          mb: 2,
          borderBottom: `1px solid ${alpha('#fff', 0.15)}`,
          ...atmosphereTabsSx,
          '& .MuiTab-root': { ...atmosphereTabsSx['& .MuiTab-root'], fontWeight: 600, textTransform: 'none', fontSize: 14 },
        }}
      >
        <Tab value="active" label={tabLabel('active')} />
        <Tab value="inactive" label={tabLabel('inactive')} />
      </Tabs>

      <Box sx={{ display: 'flex', gap: 2, mb: 2, flexWrap: 'wrap' }}>
        <SearchBar placeholder="Search tenants..." onSearch={(v) => { setSearch(v); setPage(0); }} sx={{ flex: 1, minWidth: 200 }} />
        <TextField
          select
          size="small"
          label="Hostel"
          value={hostelFilter}
          onChange={(e) => { setHostelFilter(e.target.value); setPage(0); }}
          sx={{ minWidth: 160, ...atmosphereFilterSx }}
          SelectProps={{ MenuProps: atmosphereSelectMenuProps }}
        >
          {hostels.map((h) => <MenuItem key={h.id} value={String(h.id)}>{h.name}</MenuItem>)}
        </TextField>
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
          {STATUS_OPTIONS[tab].map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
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
        onView={(row) => setViewTarget(row)}
        endActions={tab === 'active' ? (row) => (
          <Tooltip title="Mark Inactive">
            <IconButton size="small" color="warning" onClick={() => setInactivateTarget(row)}>
              <PersonOffIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        ) : undefined}
        emptyMessage={tab === 'active' ? 'No active tenants' : 'No inactive tenants'}
      />

      <InactivateTenantDialog tenant={inactivateTarget} onClose={closeInactivate} onDone={onInactivated} />
      <TenantViewDialog
        tenant={viewTarget}
        onClose={closeView}
        onEdit={(row) => {
          const hostelId = row.hostel_id || row.hostel?.id || hostelFilter;
          const source = row.source === 'branch' ? '&source=branch' : '';
          navigate(`/tenants/${row.id}/edit?hostelId=${hostelId}${source}`);
        }}
      />
    </Box>
  );
};

export default TenantListPage;
