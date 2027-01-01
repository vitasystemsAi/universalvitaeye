import { useEffect, useMemo, useState, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import dayjs from 'dayjs';
import { nextRentDueDate, rentDueLabel } from '../../utils/rentDue';
import {
  Box, Button, Checkbox, Chip, IconButton, MenuItem, Paper, Table, TableBody, TableCell,
  TableHead, TablePagination, TableRow, TextField, Tooltip, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import SyncIcon from '@mui/icons-material/Sync';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import MeetingRoomOutlinedIcon from '@mui/icons-material/MeetingRoomOutlined';
import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined';
import FaceIcon from '@mui/icons-material/Face';
import LoginIcon from '@mui/icons-material/Login';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import { useSnackbar } from 'notistack';
import MoveInKycDialog from '../../components/tenants/MoveInKycDialog';
import InactivateTenantDialog from './InactivateTenantDialog';
import ChangeBedDialog from './ChangeBedDialog';
import RejoinTenantDialog from './RejoinTenantDialog';
import CollectStayDialog from './CollectStayDialog';
import ExtendAccessDialog from '../../components/gate/ExtendAccessDialog';
import api, { extractPaginated, getErrorMessage } from '../../services/api';
import { DEFAULT_PAGE_SIZE, formatCurrency, withDemo } from '../../utils/constants';
import { personPhotoSrc } from '../../utils/demoImages';
import { useTableSort, SortableCell } from '../../utils/tableSort';
import { usePersistentState } from '../../hooks/usePersistentState';
import useAuth from '../../hooks/useAuth';
import { tenantDisplayName } from '../../utils/tenantDisplayName';
import FaceEnrollDialog from '../../components/vitaeye/FaceEnrollDialog';
import LazyAvatar from '../../components/common/LazyAvatar';

const AVATAR_COLORS = ['#5B56D6', '#0F9F6E', '#D97706', '#DB2777', '#2563EB', '#7C3AED'];

const tenantName = (row) => tenantDisplayName(row);

const rowKey = (row) => `${row.hostel_id || row.hostel?.id || 'pg'}-${row.id}`;

/** Same order as the rooms page: G1, G2, G10, then 101. */
const roomSortKey = (roomNumber, bedNumber) => {
  const rank = (value) => {
    const text = String(value || '').trim();
    if (!text) return '2|';
    const match = text.match(/^(\D*)(\d*)/);
    const group = /^\d/.test(text) ? '1' : '0';
    const prefix = (match?.[1] || '').toUpperCase();
    const num = String(Number(match?.[2] || 0)).padStart(6, '0');
    return `${group}|${prefix}|${num}|${text.toUpperCase()}`;
  };
  return `${rank(roomNumber)}|${rank(bedNumber)}`;
};

const tenantQuery = (row) => {
  const params = new URLSearchParams();
  const hostelId = row.hostel_id || row.hostel?.id;
  if (hostelId) params.set('hostelId', hostelId);
  if (row.source) params.set('source', row.source);
  return params.toString();
};

const deskPath = (row) => {
  const query = tenantQuery(row);
  return `/tenants/${row.id}${query ? `?${query}` : ''}`;
};

const editPath = (row) => {
  const query = tenantQuery(row);
  return `/tenants/${row.id}/edit${query ? `?${query}` : ''}`;
};

const floorName = (floor) => (Number(floor) === 0 ? 'Ground floor' : `Floor ${floor}`);

const stayLabel = (status) => {
  if (status === 'active') return 'Staying';
  if (status === 'pending') return 'Pending';
  if (status === 'moved_out') return 'Moved out';
  return 'Inactive';
};

const shortDate = (value) => (value ? dayjs(value).format('DD/MM/YYYY') : '—');

const chipSx = { height: 22, fontWeight: 700, fontSize: 12 };
const subText = { fontSize: 12, color: '#64748B', lineHeight: 1.4 };
const tag = { fontSize: 11, fontWeight: 700, px: 0.75, lineHeight: '18px', borderRadius: 1, whiteSpace: 'nowrap' };

/** One grid for the whole list: fixed column widths, a line between columns, one fact per column. */
const tableSx = {
  tableLayout: 'fixed',
  minWidth: 1180,
  '& th, & td': { px: 1, py: 1, borderBottom: '1px solid #E6E8EF', verticalAlign: 'middle' },
  '& th:not(:last-of-type), & td:not(:last-of-type)': { borderRight: '1px solid #EEF0F5' },
  '& .MuiTableCell-paddingCheckbox.MuiTableCell-sizeSmall': { width: 48, px: 0, textAlign: 'center' },
  '& th': { py: 1.25, color: '#475569', fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap' },
  '& .MuiTableSortLabel-icon': { fontSize: 16, mx: '2px' },
  '& td': { fontSize: 13, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' },
  '& tbody tr:last-of-type td': { borderBottom: 0 },
};

const Amount = ({ value, color }) => (Number(value) > 0
  ? <Box component="span" sx={{ fontWeight: 700, color }}>{formatCurrency(value)}</Box>
  : <Box component="span" sx={{ color: '#94A3B8' }}>—</Box>);

const shellField = {
  width: '100%',
  minWidth: 0,
  '& .MuiOutlinedInput-root': { borderRadius: 2, bgcolor: '#fff', height: 40 },
};

const TenantListPage = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { isSuperAdmin } = useAuth();
  const canManage = !isSuperAdmin;
  const { enqueueSnackbar } = useSnackbar();
  const [rows, setRows] = useState([]);
  const { orderBy, order, handleSort, sortedRows } = useTableSort(rows, {
    tenant: (r) => tenantName(r),
    room: (r) => roomSortKey(r.room?.room_number, r.bed?.bed_number),
    type: (r) => (r.stay_type === 'daily' || r.move_out_date ? 'Day Wise' : 'Monthly'),
    timeline: (r) => r.move_in_date || '',
    rentDue: (r) => Number(r.rent_owing) || 0,
    oldDue: (r) => Number(r.old_due_owing) || 0,
    nextRent: (r) => nextRentDueDate(r)?.format('YYYY-MM-DD') || '',
    status: (r) => r.status || '',
    access: (r) => r.gate_access || '',
  }, 'room');
  const [hostels, setHostels] = useState([]);
  const [bedStats, setBedStats] = useState(null);
  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = usePersistentState('page', 0);
  const [rowsPerPage, setRowsPerPage] = usePersistentState('rowsPerPage', DEFAULT_PAGE_SIZE);
  const [totalCount, setTotalCount] = useState(0);
  const [stayingCount, setStayingCount] = useState(null);
  const [search, setSearch] = usePersistentState('search', '');
  const [hostelFilter, setHostelFilter] = usePersistentState('hostelFilter', '');
  const [floorFilter, setFloorFilter] = usePersistentState('floorFilter', '');
  const [roomFilter, setRoomFilter] = usePersistentState('roomFilter', '');
  const urlStatus = searchParams.get('status');
  const [statusFilter, setStatusFilter] = usePersistentState('statusFilter', urlStatus || 'active,pending');
  const activeStatus = urlStatus !== null ? urlStatus : statusFilter;

  useEffect(() => {
    if (urlStatus !== null && urlStatus !== statusFilter) {
      setStatusFilter(urlStatus);
      setPage(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlStatus]);
  const [paymentFilter, setPaymentFilter] = usePersistentState('paymentFilter', '');
  const [accessFilter, setAccessFilter] = usePersistentState('accessFilter', '');
  const [acFilter, setAcFilter] = usePersistentState('acFilter', '');
  const [selected, setSelected] = useState([]);
  const [inactivateTarget, setInactivateTarget] = useState(null);
  const [bedTarget, setBedTarget] = useState(null);
  const [rejoinTarget, setRejoinTarget] = useState(null);
  const [collectTarget, setCollectTarget] = useState(null);
  const [faceTarget, setFaceTarget] = useState(null);
  const [extendTarget, setExtendTarget] = useState(null);
  const [moveInTarget, setMoveInTarget] = useState(null);
  const [movingIn, setMovingIn] = useState(false);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    api.get('/hostels', { params: { limit: 100 } })
      .then(({ data }) => setHostels(extractPaginated(data).data))
      .catch(() => {});
  }, []);

  useEffect(() => {
    api.get('/rooms', { params: { limit: 500, brief: 1, hostelId: hostelFilter || undefined } })
      .then(({ data }) => {
        const parsed = extractPaginated(data);
        setRooms(parsed.data);
        setBedStats(parsed.pagination.occupancy || null);
      })
      .catch(() => { setRooms([]); setBedStats(null); });
  }, [hostelFilter]);

  const fetchTenants = useCallback(async () => {
    setLoading(true);
    try {
      const params = {
        page: page + 1,
        limit: rowsPerPage,
        search: search || undefined,
        hostelId: hostelFilter || undefined,
        floor: floorFilter === '' ? undefined : floorFilter,
        roomId: roomFilter || undefined,
        status: activeStatus || undefined,
        payment: paymentFilter || undefined,
        access: accessFilter || undefined,
        ac: acFilter || undefined,
      };
      const { data } = await api.get('/tenants', { params });
      const { data: list, pagination } = extractPaginated(data);
      setRows(list);
      setTotalCount(pagination.total);
      if (activeStatus === 'active,pending' && !search && !hostelFilter && !roomFilter && floorFilter === '') {
        setStayingCount(pagination.total);
      }
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [page, rowsPerPage, search, hostelFilter, floorFilter, roomFilter, activeStatus, paymentFilter, accessFilter, acFilter, enqueueSnackbar]);

  useEffect(() => { fetchTenants(); }, [fetchTenants]);

  const floors = useMemo(() => [...new Set(rooms.map((room) => Number(room.floor ?? 0)))].sort((a, b) => a - b), [rooms]);
  const roomOptions = useMemo(
    () => rooms.filter((room) => floorFilter === '' || Number(room.floor) === Number(floorFilter)),
    [rooms, floorFilter],
  );
  const capacity = hostels
    .filter((hostel) => !hostelFilter || String(hostel.id) === String(hostelFilter))
    .reduce((sum, hostel) => sum + (Number(hostel.capacity) || 0), 0);
  const bedCount = rooms.reduce((sum, room) => sum + (room.beds?.length || 0), 0);
  const capacityLabel = bedCount || capacity;

  const allChecked = rows.length > 0 && rows.every((row) => selected.includes(rowKey(row)));
  const toggleAll = () => {
    setSelected(allChecked ? [] : rows.map((row) => rowKey(row)));
  };
  const toggleOne = (key) => {
    setSelected((current) => (current.includes(key) ? current.filter((item) => item !== key) : [...current, key]));
  };

  const postCheckIn = async (row, idFields) => {
    setMovingIn(true);
    try {
      await api.post(`/tenants/${row.id}/check-in`, {
        hostel_id: row.hostel_id || row.hostel?.id,
        ...idFields,
      }, { params: { hostelId: row.hostel_id || row.hostel?.id, source: row.source } });
      enqueueSnackbar('Resident checked in', { variant: 'success' });
      setMoveInTarget(null);
      fetchTenants();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setMovingIn(false);
    }
  };

  const syncSelected = async () => {
    const chosen = rows.filter((row) => selected.includes(rowKey(row)));
    if (!chosen.length) {
      enqueueSnackbar('Select residents to sync', { variant: 'warning' });
      return;
    }
    setSyncing(true);
    const hostelsToSync = [...new Set(chosen.map((row) => row.hostel_id || row.hostel?.id).filter(Boolean))];
    try {
      await Promise.all(hostelsToSync.map((id) => api.get('/gate', { params: { hostelId: id } })));
      enqueueSnackbar('Gate readers synced for the selected stays', { variant: 'success' });
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setSyncing(false);
    }
  };

  const deleteSelected = async () => {
    const chosen = rows.filter((row) => selected.includes(rowKey(row)));
    if (!chosen.length) {
      enqueueSnackbar('Select residents to remove', { variant: 'warning' });
      return;
    }
    if (chosen.length === 1) {
      setInactivateTarget(chosen[0]);
      return;
    }
    if (!window.confirm(`Mark ${chosen.length} residents inactive? Stays with unpaid rent stay on the list.`)) return;
    const results = await Promise.all(chosen.map(async (row) => {
      try {
        await api.post(`/tenants/${row.id}/deactivate`, {}, {
          params: { hostelId: row.hostel_id || row.hostel?.id, source: row.source },
        });
        return null;
      } catch (err) {
        return `${tenantName(row)}: ${getErrorMessage(err)}`;
      }
    }));
    const failures = results.filter(Boolean);
    if (failures.length) enqueueSnackbar(failures[0], { variant: 'error' });
    else enqueueSnackbar('Selected residents marked inactive', { variant: 'success' });
    setSelected([]);
    fetchTenants();
  };

  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, mb: 2, flexWrap: 'wrap' }}>
        <Box sx={{ minWidth: 220 }}>
          <Typography sx={{ fontSize: 26, fontWeight: 800, letterSpacing: '-0.03em', lineHeight: 1.15 }}>
            Tenant Management
          </Typography>
          <Typography sx={{ mt: 0.25, color: '#64748B', fontWeight: 600, fontSize: 14 }}>
            {bedStats
              ? `${bedStats.rooms} rooms · ${bedStats.staying} staying · ${bedStats.occupied} beds filled · ${bedStats.vacant} empty · ${bedStats.beds} beds`
              : `${stayingCount ?? '—'} staying · ${capacityLabel || '—'} beds`}
          </Typography>
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          {canManage && (
            <Button variant="outlined" startIcon={<SyncIcon />} disabled={syncing} onClick={syncSelected} sx={{ borderRadius: 2, textTransform: 'none' }}>
              Selected & Sync
            </Button>
          )}
          <Button
            variant={activeStatus === 'inactive,moved_out' ? 'contained' : 'outlined'}
            color={activeStatus === 'inactive,moved_out' ? 'secondary' : 'inherit'}
            startIcon={<Inventory2OutlinedIcon />}
            onClick={() => {
              setStatusFilter((prev) => (prev === 'inactive,moved_out' ? 'active,pending' : 'inactive,moved_out'));
              if (urlStatus !== null) {
                const next = new URLSearchParams(searchParams);
                next.delete('status');
                setSearchParams(next, { replace: true });
              }
              setPage(0);
            }}
            sx={{ borderRadius: 2, textTransform: 'none' }}
          >
            {activeStatus === 'inactive,moved_out' ? 'Back to Active' : 'Archive'}
          </Button>
          {canManage && (
            <>
              <Button variant="outlined" color="error" startIcon={<DeleteOutlineIcon />} onClick={deleteSelected} sx={{ borderRadius: 2, textTransform: 'none' }}>
                Select & Delete
              </Button>
              <Button variant="contained" startIcon={<AddIcon />} onClick={() => navigate(withDemo('/tenants/new'))} sx={{ borderRadius: 2, textTransform: 'none', bgcolor: '#4F46E5', '&:hover': { bgcolor: '#4338CA' } }}>
                Add Tenant
              </Button>
            </>
          )}
        </Box>
      </Box>

      <Paper elevation={0} sx={{ border: '1px solid #E6E8EF', borderRadius: 3, overflow: 'hidden' }}>
        <Box sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))', lg: 'minmax(180px, 1.4fr) repeat(6, minmax(110px, 1fr)) auto' },
          gap: 1,
          p: 1.5,
          alignItems: 'center',
          borderBottom: '1px solid #E6E8EF',
          bgcolor: '#FAFBFD',
        }}>
          <TextField
            size="small"
            placeholder="Search..."
            value={search}
            onChange={(event) => { setSearch(event.target.value); setPage(0); }}
            sx={{ ...shellField, gridColumn: { lg: 'span 1' } }}
          />
          <TextField select size="small" SelectProps={{ displayEmpty: true }} value={hostelFilter} onChange={(event) => { setHostelFilter(event.target.value); setFloorFilter(''); setRoomFilter(''); setPage(0); }} sx={shellField}>
            <MenuItem value="">All PGs</MenuItem>
            {hostels.map((hostel) => <MenuItem key={hostel.id} value={hostel.id}>{hostel.name}</MenuItem>)}
          </TextField>
          <TextField select size="small" SelectProps={{ displayEmpty: true }} value={floorFilter} onChange={(event) => { setFloorFilter(event.target.value); setRoomFilter(''); setPage(0); }} sx={shellField}>
            <MenuItem value="">All floors</MenuItem>
            {floors.map((floor) => <MenuItem key={floor} value={String(floor)}>{floorName(floor)}</MenuItem>)}
          </TextField>
          <TextField select size="small" SelectProps={{ displayEmpty: true }} value={roomFilter} onChange={(event) => { setRoomFilter(event.target.value); setPage(0); }} sx={shellField}>
            <MenuItem value="">All rooms</MenuItem>
            {roomOptions.map((room) => <MenuItem key={room.id} value={room.id}>Room {room.room_number}</MenuItem>)}
          </TextField>
          <TextField select size="small" SelectProps={{ displayEmpty: true }} value={activeStatus} onChange={(event) => { setStatusFilter(event.target.value); if (urlStatus !== null) { const next = new URLSearchParams(searchParams); next.delete('status'); setSearchParams(next, { replace: true }); } setPage(0); }} sx={shellField}>
            <MenuItem value="active,pending">Staying</MenuItem>
            <MenuItem value="">All status</MenuItem>
            <MenuItem value="active">Active only</MenuItem>
            <MenuItem value="pending">Pending</MenuItem>
            <MenuItem value="inactive,moved_out">Archive (Vacated)</MenuItem>
          </TextField>
          <TextField select size="small" SelectProps={{ displayEmpty: true }} value={paymentFilter} onChange={(event) => { setPaymentFilter(event.target.value); setPage(0); }} sx={shellField}>
            <MenuItem value="">All payments</MenuItem>
            <MenuItem value="due">Rent due</MenuItem>
            <MenuItem value="clear">Rent clear</MenuItem>
          </TextField>
          <Box sx={{ display: 'flex', border: '1px solid #E6E8EF', borderRadius: 2, overflow: 'hidden', height: 40, bgcolor: '#fff' }}>
            {[['ac', 'AC'], ['non_ac', 'Non-AC']].map(([value, label]) => (
              <Button
                key={value}
                size="small"
                onClick={() => { setAcFilter((prev) => (prev === value ? '' : value)); setPage(0); }}
                sx={{
                  borderRadius: 0,
                  minWidth: 68,
                  px: 1,
                  textTransform: 'none',
                  fontWeight: 700,
                  color: acFilter === value ? '#fff' : '#0B1D3A',
                  bgcolor: acFilter === value ? '#0B1D3A' : 'transparent',
                  '&:hover': { bgcolor: acFilter === value ? '#0B1D3A' : 'rgba(11,29,58,0.06)' },
                }}
              >
                {label}
              </Button>
            ))}
          </Box>
          <TextField select size="small" SelectProps={{ displayEmpty: true }} value={accessFilter} onChange={(event) => { setAccessFilter(event.target.value); setPage(0); }} sx={shellField}>
            <MenuItem value="">All access</MenuItem>
            <MenuItem value="active">Access active</MenuItem>
            <MenuItem value="restricted">Access restricted</MenuItem>
            <MenuItem value="not_created">Access not created (No Face)</MenuItem>
            <MenuItem value="faces">Access faces</MenuItem>
          </TextField>
        </Box>

        <TablePagination
          component="div"
          count={totalCount}
          page={page}
          rowsPerPage={rowsPerPage}
          onPageChange={(_, next) => setPage(next)}
          onRowsPerPageChange={(event) => { setRowsPerPage(parseInt(event.target.value, 10)); setPage(0); }}
          rowsPerPageOptions={[100, 200, 300, 500]}
          sx={{ borderBottom: '1px solid #E6E8EF', '.MuiTablePagination-toolbar': { minHeight: 44 } }}
        />

        <Box sx={{ overflowX: 'auto' }}>
        <Table size="small" sx={tableSx}>
          <TableHead>
            <TableRow>
              {canManage && <TableCell padding="checkbox"><Checkbox size="small" checked={allChecked} onChange={toggleAll} inputProps={{ 'aria-label': 'Select all tenants' }} /></TableCell>}
              <SortableCell sortKey="tenant" orderBy={orderBy} order={order} onSort={handleSort}>Tenant</SortableCell>
              <SortableCell sortKey="room" sx={{ width: 106 }} orderBy={orderBy} order={order} onSort={handleSort}>Room & bed</SortableCell>
              <SortableCell sortKey="type" sx={{ width: 76 }} orderBy={orderBy} order={order} onSort={handleSort}>Type</SortableCell>
              <SortableCell sortKey="timeline" sx={{ width: 94 }} orderBy={orderBy} order={order} onSort={handleSort}>Joined</SortableCell>
              <SortableCell sortKey="rentDue" align="right" sx={{ width: 88 }} orderBy={orderBy} order={order} onSort={handleSort}>Rent due</SortableCell>
              <SortableCell sortKey="oldDue" align="right" sx={{ width: 84 }} orderBy={orderBy} order={order} onSort={handleSort}>Old due</SortableCell>
              <SortableCell sortKey="nextRent" sx={{ width: 96 }} orderBy={orderBy} order={order} onSort={handleSort}>Next rent</SortableCell>
              <SortableCell sortKey="status" sx={{ width: 94 }} orderBy={orderBy} order={order} onSort={handleSort}>Status</SortableCell>
              <SortableCell sortKey="access" sx={{ width: 104 }} orderBy={orderBy} order={order} onSort={handleSort}>Access</SortableCell>
              <TableCell align="center" sx={{ width: canManage ? 192 : 72 }}>Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {!loading && rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={canManage ? 11 : 10} sx={{ py: 6, textAlign: 'center', color: '#64748B' }}>No residents match these filters</TableCell>
              </TableRow>
            )}
            {sortedRows.slice(0, rowsPerPage).map((row) => {
              const name = tenantName(row);
              const phone = row.user?.phone;
              const open = row.gate_access === 'active';
              const expired = row.move_out_date && dayjs(row.move_out_date).isBefore(dayjs(), 'day');
              return (
                <TableRow
                  key={rowKey(row)}
                  hover
                  sx={{ cursor: 'pointer' }}
                  onClick={() => navigate(withDemo(deskPath(row)))}
                >
                  {canManage && (
                    <TableCell padding="checkbox" onClick={(event) => event.stopPropagation()}>
                      <Checkbox size="small" checked={selected.includes(rowKey(row))} onChange={() => toggleOne(rowKey(row))} inputProps={{ 'aria-label': `Select ${name}` }} />
                    </TableCell>
                  )}
                  <TableCell>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
                      <LazyAvatar src={personPhotoSrc(row.photo || row.user?.avatar, row.id)} sx={{ width: 36, height: 36, bgcolor: AVATAR_COLORS[row.id % AVATAR_COLORS.length], fontSize: 14, fontWeight: 700 }}>
                        {name.charAt(0)}
                      </LazyAvatar>
                      <Box sx={{ minWidth: 0 }}>
                        <Typography sx={{ fontWeight: 700, fontSize: 14, lineHeight: 1.35, whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{name}</Typography>
                        <Typography sx={subText}>#{row.id} · {phone || 'No mobile'}</Typography>
                        {(row.bio_id || row.vita_eye_face) && (
                          <Box sx={{ display: 'flex', gap: 0.5, mt: 0.25 }}>
                            {row.bio_id ? <Box component="span" sx={{ ...tag, color: '#0F766E', bgcolor: '#CCFBF1' }}>Bio #{row.bio_id}</Box> : null}
                            {row.vita_eye_face ? <Box component="span" title="Vita Eye face registered" sx={{ ...tag, color: '#1D4ED8', bgcolor: '#DBEAFE' }}>Vita Eye</Box> : null}
                          </Box>
                        )}
                      </Box>
                    </Box>
                  </TableCell>
                  <TableCell>
                    <Typography noWrap sx={{ fontWeight: 700, fontSize: 13 }}>
                      {row.room?.room_number ? `${row.room.room_number}${row.bed?.bed_number ? ` - ${row.bed.bed_number}` : ''}` : 'No bed'}
                    </Typography>
                    <Typography noWrap sx={subText}>{row.room ? floorName(row.room.floor) : row.hostel?.name || ''}</Typography>
                  </TableCell>
                  <TableCell>
                    {row.stay_type === 'daily' || row.move_out_date ? 'Day Wise' : 'Monthly'}
                  </TableCell>
                  <TableCell>
                    {shortDate(row.move_in_date)}
                    {row.move_out_date && (
                      <Typography sx={{ ...subText, color: expired ? '#DC2626' : '#64748B' }}>
                        {expired ? 'Expired' : 'Expires'}<br />{shortDate(row.move_out_date)}
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell align="right"><Amount value={row.rent_owing} color="#DC2626" /></TableCell>
                  <TableCell align="right"><Amount value={row.old_due_owing} color="#B45309" /></TableCell>
                  <TableCell>{rentDueLabel(row)?.text || '—'}</TableCell>
                  <TableCell>
                    <Chip size="small" label={stayLabel(row.status)} sx={{ ...chipSx, bgcolor: row.status === 'active' ? '#E8F8EF' : '#F1F5F9', color: row.status === 'active' ? '#15803D' : '#475569', '& .MuiChip-label': { px: 0.75 } }} />
                  </TableCell>
                  <TableCell>
                    <Chip
                      size="small"
                      label={row.gate_access === 'not_created' ? 'Not on gate' : (open ? 'Active' : 'Restricted')}
                      sx={{
                        ...chipSx,
                        bgcolor: row.gate_access === 'not_created' ? '#FEF3C7' : (open ? '#E8F8EF' : '#FDECEC'),
                        color: row.gate_access === 'not_created' ? '#B45309' : (open ? '#15803D' : '#DC2626'),
                      }}
                    />
                    {open && row.grace_days_left !== null && row.grace_days_left !== undefined && (
                      <Typography sx={{ ...subText, color: '#B45309' }}>Grace: {row.grace_days_left}d left</Typography>
                    )}
                    {row.exemption_until && (
                      <Typography sx={{ ...subText, color: '#1D4ED8' }}>Extended until<br />{shortDate(row.exemption_until)}</Typography>
                    )}
                    {canManage && row.can_extend && (
                      <Button
                        size="small"
                        variant="text"
                        sx={{ display: 'block', mt: 0.25, fontSize: 12, fontWeight: 700, lineHeight: 1.5, textTransform: 'none', minWidth: 0, px: 0.75, py: 0.25 }}
                        onClick={(e) => {
                          e.stopPropagation();
                          setExtendTarget(row);
                        }}
                      >
                        Extend
                      </Button>
                    )}
                  </TableCell>
                  <TableCell onClick={(event) => event.stopPropagation()}>
                    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap', '& .MuiIconButton-root': { p: '3px' } }}>
                    {canManage && row.status === 'pending' && (
                      <Tooltip title="Check in">
                        <IconButton size="small" onClick={() => (row.move_in_kyc ? postCheckIn(row) : setMoveInTarget(row))}><LoginIcon fontSize="small" /></IconButton>
                      </Tooltip>
                    )}
                    <Tooltip title="Open stay">
                      <IconButton size="small" onClick={() => navigate(withDemo(deskPath(row)))}><VisibilityOutlinedIcon fontSize="small" /></IconButton>
                    </Tooltip>
                    {canManage && (
                      <>
                    <Tooltip title="Edit profile">
                      <IconButton size="small" onClick={() => navigate(withDemo(editPath(row)))}><EditOutlinedIcon fontSize="small" /></IconButton>
                    </Tooltip>
                    {!['inactive', 'moved_out'].includes(row.status) && (
                      <Tooltip title={row.vita_eye_face ? 'View face enrollment' : 'Enroll face'}>
                        <IconButton size="small" onClick={() => setFaceTarget(row)}><FaceIcon fontSize="small" /></IconButton>
                      </Tooltip>
                    )}
                    {!['inactive', 'moved_out'].includes(row.status) && (
                      <Tooltip title="Change bed">
                        <IconButton size="small" onClick={() => setBedTarget(row)}><MeetingRoomOutlinedIcon fontSize="small" /></IconButton>
                      </Tooltip>
                    )}
                    <Tooltip title="Collect payment">
                      <IconButton size="small" onClick={() => setCollectTarget(row)}><PaymentsOutlinedIcon fontSize="small" /></IconButton>
                    </Tooltip>
                      </>
                    )}
                    {canManage && (row.status === 'inactive' || row.status === 'moved_out') ? (
                      <>
                        <Tooltip title="Rejoin">
                          <IconButton size="small" color="success" onClick={() => setRejoinTarget(row)}><LoginIcon fontSize="small" /></IconButton>
                        </Tooltip>
                        <Tooltip title="Delete from archive">
                          <IconButton
                            size="small"
                            color="error"
                            onClick={async () => {
                              if (!window.confirm(`Delete ${tenantName(row)} from archive?`)) return;
                              try {
                                await api.delete(`/tenants/${row.id}`, {
                                  params: { hostelId: row.hostel_id || row.hostel?.id, source: row.source || 'branch' },
                                });
                                enqueueSnackbar('Archived tenant deleted', { variant: 'success' });
                                fetchTenants();
                              } catch (err) {
                                enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
                              }
                            }}
                          >
                            <DeleteOutlineIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      </>
                    ) : canManage ? (
                      <Button
                        size="small"
                        variant="outlined"
                        color="error"
                        sx={{ ml: 0.5, textTransform: 'none', py: 0.25, px: 1, minWidth: 'auto' }}
                        onClick={() => setInactivateTarget(row)}
                      >
                        Vacate
                      </Button>
                    ) : null}
                    </Box>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        </Box>
      </Paper>

      <FaceEnrollDialog path={faceTarget ? `/tenants/${faceTarget.id}/face-enrollment?hostelId=${faceTarget.hostel_id || ''}&source=${faceTarget.source || 'branch'}` : ''} bioId={faceTarget?.bio_id} onClose={() => setFaceTarget(null)} onEnrolled={fetchTenants} />
      <ChangeBedDialog tenant={bedTarget} open={Boolean(bedTarget)} onClose={() => setBedTarget(null)} onDone={fetchTenants} />
      <CollectStayDialog tenant={collectTarget} open={Boolean(collectTarget)} onClose={() => setCollectTarget(null)} onDone={fetchTenants} />
      <ExtendAccessDialog
        open={Boolean(extendTarget)}
        passId={extendTarget?.gate_pass_id}
        tenantName={extendTarget ? tenantName(extendTarget) : ''}
        bioId={extendTarget?.bio_id}
        onClose={() => setExtendTarget(null)}
        onDone={fetchTenants}
      />
      <RejoinTenantDialog
        tenant={rejoinTarget}
        onClose={() => setRejoinTarget(null)}
        onDone={() => { setRejoinTarget(null); fetchTenants(); }}
      />
      <InactivateTenantDialog
        tenant={inactivateTarget}
        onClose={() => setInactivateTarget(null)}
        onDone={() => { setInactivateTarget(null); setSelected([]); fetchTenants(); }}
      />
      <MoveInKycDialog
        open={Boolean(moveInTarget)}
        saving={movingIn}
        residentName={moveInTarget ? tenantName(moveInTarget) : ''}
        onClose={() => setMoveInTarget(null)}
        onConfirm={(fields) => postCheckIn(moveInTarget, fields)}
      />
    </Box>
  );
};

export default TenantListPage;
