import { useEffect, useState, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { usePersistentState } from '../../hooks/usePersistentState';
import {
  Box, TextField, MenuItem, Chip, Tooltip, Typography, Button, Switch, Tabs, Tab, Stack,
  Dialog, DialogTitle, DialogContent, DialogActions, CircularProgress, alpha, IconButton,
} from '@mui/material';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import SingleBedIcon from '@mui/icons-material/SingleBed';
import AcUnitIcon from '@mui/icons-material/AcUnit';
import FilterAltOffIcon from '@mui/icons-material/FilterAltOff';
import BedIcon from '@mui/icons-material/Bed';
import MeetingRoomIcon from '@mui/icons-material/MeetingRoom';
import HistoryIcon from '@mui/icons-material/History';
import dayjs from 'dayjs';
import { useSnackbar } from 'notistack';
import PageHeader from '../../components/common/PageHeader';
import FilterToolbar from '../../components/common/FilterToolbar';
import DataTable from '../../components/common/DataTable';
import StatusChip from '../../components/common/StatusChip';
import SearchBar from '../../components/common/SearchBar';
import api, { extractPaginated, getErrorMessage } from '../../services/api';
import { DEFAULT_PAGE_SIZE, formatCurrency } from '../../utils/constants';
import { demoImage } from '../../utils/demoImages';
import { brand } from '../../styles/theme';
import { BED_META, roomCapacity, roomPath } from './roomUtils';

const ROOM_TYPES = [
  { value: 'single', label: 'Single' },
  { value: 'double', label: 'Double' },
  { value: 'triple', label: 'Triple' },
  { value: 'dormitory', label: 'Dormitory' },
];

const AVAILABILITY = [
  { value: '', label: 'All rooms' },
  { value: 'available', label: 'Has available bed' },
  { value: 'fully_available', label: 'Fully available' },
  { value: 'full', label: 'Fully booked' },
];

const MAX_BED_ICONS = 8;

const busyBeds = (room) => (room.beds || []).filter((b) => b.status === 'occupied' || b.status === 'reserved').length;

const selectSx = {
  minWidth: 120,
  '& .MuiOutlinedInput-root': { bgcolor: '#fff', borderRadius: 2, fontSize: '0.85rem' },
  '& .MuiInputLabel-root': { fontSize: '0.85rem' },
};

const BedStrip = ({ room }) => {
  const beds = [...(room.beds || [])].sort((a, b) => String(a.bed_number).localeCompare(String(b.bed_number), undefined, { numeric: true }));
  const capacity = roomCapacity(room);
  const free = beds.filter((b) => b.status === 'vacant').length;
  const over = capacity > 0 && beds.length > capacity;
  const shown = beds.slice(0, MAX_BED_ICONS);

  if (!beds.length) {
    return <Typography variant="caption" color="text.secondary">No beds</Typography>;
  }

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25 }}>
        {shown.map((bed) => {
          const meta = BED_META[bed.status] || BED_META.vacant;
          return (
            <Tooltip key={bed.id} arrow title={`Bed ${bed.bed_number} · ${meta.label}`}>
              <Box
                sx={{
                  display: 'inline-flex',
                  p: '2px',
                  borderRadius: 1,
                  color: meta.color,
                  bgcolor: alpha(meta.color, 0.1),
                  border: `1px solid ${alpha(meta.color, 0.35)}`,
                }}
              >
                <SingleBedIcon sx={{ fontSize: 16 }} />
              </Box>
            </Tooltip>
          );
        })}
        {beds.length > MAX_BED_ICONS && (
          <Typography variant="caption" sx={{ fontWeight: 700, color: 'text.secondary', ml: 0.25 }}>
            +{beds.length - MAX_BED_ICONS}
          </Typography>
        )}
      </Box>
      <Typography
        variant="caption"
        sx={{ fontWeight: 700, whiteSpace: 'nowrap', color: free ? BED_META.vacant.color : 'text.secondary' }}
      >
        {free ? `${free} free` : 'Full'}
      </Typography>
      {over && (
        <Tooltip arrow title={`${beds.length} beds in a room built for ${capacity}`}>
          <Chip size="small" label="Over capacity" sx={{ height: 18, fontSize: '0.62rem', fontWeight: 700, bgcolor: alpha('#D64545', 0.12), color: '#D64545' }} />
        </Tooltip>
      )}
    </Box>
  );
};

const RoomListPage = () => {
  const navigate = useNavigate();
  const { enqueueSnackbar } = useSnackbar();
  const [tab, setTab] = usePersistentState('tab', 'active');
  const [rows, setRows] = useState([]);
  const [hostels, setHostels] = useState([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = usePersistentState('page', () => Number(sessionStorage.getItem('rooms-page')) || 0);
  const [rowsPerPage, setRowsPerPage] = usePersistentState('rowsPerPage', DEFAULT_PAGE_SIZE);
  const [totalCount, setTotalCount] = useState(0);
  const [tabCounts, setTabCounts] = useState({ active: 0, inactive: 0 });
  const [search, setSearch] = usePersistentState('search', '');
  const [searchKey, setSearchKey] = useState(0);
  const [hostelFilter, setHostelFilter] = usePersistentState('hostelFilter', '');
  const [floorFilter, setFloorFilter] = usePersistentState('floorFilter', '');
  const [typeFilter, setTypeFilter] = usePersistentState('typeFilter', '');
  const [statusFilter, setStatusFilter] = usePersistentState('statusFilter', '');
  const [availability, setAvailability] = usePersistentState('availability', '');
  const [toggleTarget, setToggleTarget] = useState(null);
  const [deleteRoomTarget, setDeleteRoomTarget] = useState(null);
  const [deleteFloorOpen, setDeleteFloorOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [acFilter, setAcFilter] = usePersistentState('acFilter', '');
  const [sortBy, setSortBy] = usePersistentState('sortBy', 'room_number');
  const [sortOrder, setSortOrder] = usePersistentState('sortOrder', 'asc');
  const [upcomingVacates, setUpcomingVacates] = useState([]);
  const [occupancy, setOccupancy] = useState(null);

  useEffect(() => {
    if (tab !== 'available') return;
    api.get('/tenants', { params: { status: 'active', leaving: 1, limit: 200 } })
      .then(({ data }) => {
        const list = extractPaginated(data).data || [];
        setUpcomingVacates(list.filter((t) => Boolean(t.move_out_date)));
      })
      .catch(() => setUpcomingVacates([]));
  }, [tab]);
  const [reason, setReason] = useState('');
  const [toggling, setToggling] = useState(false);

  const isInactiveTab = tab === 'inactive';

  useEffect(() => {
    api.get('/hostels', { params: { limit: 100 } })
      .then(({ data }) => setHostels(extractPaginated(data).data))
      .catch(() => {});
  }, []);

  const selectedHostel = useMemo(
    () => hostels.find((h) => String(h.id) === String(hostelFilter)),
    [hostels, hostelFilter],
  );

  const floorOptions = useMemo(() => {
    const max = selectedHostel
      ? Number(selectedHostel.total_floors) || 1
      : Math.max(1, ...hostels.map((h) => Number(h.total_floors) || 0));
    return Array.from({ length: max }, (_, i) => i + 1);
  }, [selectedHostel, hostels]);

  const fetchRooms = useCallback(async () => {
    setLoading(true);
    const shared = {
      search: search || undefined,
      hostelId: hostelFilter || undefined,
      floor: floorFilter || undefined,
      roomType: typeFilter || undefined,
      ac: acFilter || undefined,
      sortBy,
      sortOrder,
    };
    const tabOnly = isInactiveTab ? {} : {
      status: statusFilter || undefined,
      availability: availability || undefined,
    };
    try {
      const [{ data }, other] = await Promise.all([
        api.get('/rooms', {
          params: {
            ...shared, ...tabOnly, page: page + 1, limit: rowsPerPage, active: isInactiveTab ? 'false' : 'true',
          },
        }),
        api.get('/rooms', { params: { ...shared, page: 1, limit: 1, active: isInactiveTab ? 'true' : 'false' } })
          .catch(() => null),
      ]);
      const { data: list, pagination } = extractPaginated(data);
      setRows(list);
      setTotalCount(pagination.total);
      setOccupancy(pagination.occupancy || null);
      const otherTotal = other ? extractPaginated(other.data).pagination.total : 0;
      setTabCounts(isInactiveTab
        ? { active: otherTotal, inactive: pagination.total }
        : { active: pagination.total, inactive: otherTotal });
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [page, rowsPerPage, search, hostelFilter, floorFilter, typeFilter, acFilter, statusFilter, availability, isInactiveTab, sortBy, sortOrder, enqueueSnackbar]);

  useEffect(() => { fetchRooms(); }, [fetchRooms]);
  useEffect(() => { sessionStorage.setItem('rooms-page', String(page)); }, [page]);

  const withReset = (setter) => (e) => { setter(e.target.value); setPage(0); };

  const handleHostelChange = (e) => {
    const next = e.target.value;
    const hostel = hostels.find((h) => String(h.id) === String(next));
    if (floorFilter && hostel && Number(floorFilter) > (Number(hostel.total_floors) || 1)) setFloorFilter('');
    setHostelFilter(next);
    setPage(0);
  };

  const activeFilters = [
    search, hostelFilter, floorFilter, typeFilter, acFilter,
    ...(isInactiveTab ? [] : [statusFilter, availability]),
  ].filter(Boolean).length;

  const clearFilters = () => {
    setSearch('');
    setSearchKey((k) => k + 1);
    setHostelFilter('');
    setFloorFilter('');
    setTypeFilter('');
    setAcFilter('');
    setStatusFilter('');
    setAvailability('');
    setPage(0);
  };

  const openToggle = (room) => {
    setReason('');
    setToggleTarget(room);
  };

  const handleToggle = async () => {
    if (!toggleTarget) return;
    const makeActive = toggleTarget.is_active === false;
    setToggling(true);
    try {
      const hostelId = toggleTarget.hostel_id || toggleTarget.hostel?.id;
      const { data } = await api.patch(
        `/rooms/${toggleTarget.id}/active`,
        { is_active: makeActive, reason: reason || undefined },
        { params: { hostelId: hostelId || undefined } },
      );
      enqueueSnackbar(data?.message || 'Room updated', { variant: 'success' });
      setToggleTarget(null);
      fetchRooms();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setToggling(false);
    }
  };

  const roomCell = {
    field: 'room_number',
    headerName: 'Room',
    sortable: true,
    renderCell: ({ row }) => (
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Box
          component="img"
          src={demoImage('room', row.id)}
          alt=""
          sx={{ width: 44, height: 32, objectFit: 'cover', borderRadius: 1, flexShrink: 0 }}
        />
        <Box>
          <Typography variant="body2" sx={{ fontWeight: 700, color: brand.navy, lineHeight: 1.2 }}>
            {row.room_number}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            Floor {row.floor}{row.block?.name ? ` · ${row.block.name}` : ''}
          </Typography>
        </Box>
      </Box>
    ),
  };

  const typeCell = {
    field: 'room_type',
    headerName: 'Type',
    sortable: true,
    renderCell: ({ row }) => (
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
        <Typography variant="body2" sx={{ textTransform: 'capitalize' }}>
          {row.room_type?.replace(/_/g, ' ')}
          <Typography component="span" variant="caption" color="text.secondary"> · {roomCapacity(row)} beds</Typography>
        </Typography>
        {row.is_ac && (
          <Tooltip arrow title="Air conditioned">
            <AcUnitIcon sx={{ fontSize: 14, color: brand.greenText }} />
          </Tooltip>
        )}
      </Box>
    ),
  };

  const hostelCell = {
    field: 'hostel',
    headerName: 'Hostel',
    renderCell: ({ row }) => row.hostel?.name || selectedHostel?.name || '—',
  };

  const activeColumns = [
    { ...roomCell, sortable: true },
    { ...typeCell, sortable: true },
    { field: 'beds', headerName: 'Beds', renderCell: ({ row }) => <BedStrip room={row} /> },
    { field: 'rent', headerName: 'Rent', sortable: true, renderCell: ({ value }) => formatCurrency(value) },
    hostelCell,
    {
      field: 'status',
      headerName: 'Status',
      sortable: true,
      renderCell: ({ value }) => <StatusChip status={value} label={value === 'vacant' ? 'Available' : undefined} />,
    },
  ];

  const inactiveColumns = [
    roomCell,
    typeCell,
    hostelCell,
    {
      field: 'deactivated_at',
      headerName: 'Inactive since',
      renderCell: ({ value }) => (value ? (
        <Box>
          <Typography variant="body2" sx={{ lineHeight: 1.2 }}>{dayjs(value).format('DD/MM/YYYY')}</Typography>
          <Typography variant="caption" color="text.secondary">{dayjs(value).format('hh:mm A')}</Typography>
        </Box>
      ) : '—'),
    },
    {
      field: 'deactivation_reason',
      headerName: 'Reason',
      renderCell: ({ value }) => (
        <Typography variant="body2" sx={{ maxWidth: 260, color: value ? 'text.primary' : 'text.secondary' }} noWrap title={value || ''}>
          {value || 'No reason given'}
        </Typography>
      ),
    },
    { field: 'deactivatedBy', headerName: 'By', renderCell: ({ value }) => value || '—' },
  ];

  const activeSwitch = (row) => {
    const busy = busyBeds(row);
    const isActive = row.is_active !== false;
    const blocked = isActive && busy > 0;
    const hint = blocked
      ? `${busy} bed${busy === 1 ? ' is' : 's are'} occupied or reserved — transfer tenants before making it inactive`
      : isActive ? 'Active · click to make inactive' : 'Inactive · click to activate';
    return (
      <Stack direction="row" spacing={0.5} alignItems="center">
        <Tooltip arrow title={hint}>
          <span>
            <Switch
              size="small"
              color="success"
              checked={isActive}
              disabled={blocked}
              onChange={() => openToggle(row)}
            />
          </span>
        </Tooltip>
        <Tooltip arrow title="Delete room">
          <IconButton size="small" color="error" onClick={() => setDeleteRoomTarget(row)}>
            <DeleteOutlineIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </Stack>
    );
  };

  const makingActive = toggleTarget?.is_active === false;

  return (
    <Box>
      <PageHeader
        dense
        title="Rooms"
        subtitle={occupancy
          ? `${occupancy.rooms} rooms · ${occupancy.staying ?? 0} staying · ${occupancy.occupied} beds filled · ${occupancy.vacant} empty · ${occupancy.beds} beds`
          : `${totalCount} rooms`} actionLabel="Add Room" actionTo="/rooms/new" />

      <FilterToolbar
        tabs={(
        <Tabs
          value={tab}
          onChange={(_, value) => { setTab(value); setPage(0); }}
          sx={{
            minHeight: 40,
            px: 1,
            borderBottom: `1px solid ${alpha(brand.navy, 0.08)}`,
            '& .MuiTab-root': { minHeight: 40, textTransform: 'none', fontWeight: 600, fontSize: '0.85rem' },
          }}
        >
          <Tab
            value="active"
            icon={<MeetingRoomIcon sx={{ fontSize: 18 }} />}
            iconPosition="start"
            label={`Active rooms (${tabCounts.active})`}
          />
          <Tab
            value="available"
            icon={<BedIcon sx={{ fontSize: 18 }} />}
            iconPosition="start"
            label="Available beds"
          />
          <Tab
            value="inactive"
            icon={<HistoryIcon sx={{ fontSize: 18 }} />}
            iconPosition="start"
            label={`Inactive log (${tabCounts.inactive})`}
          />
        </Tabs>
        )}
      >
          <Box
            sx={{
              width: '100%',
              display: 'grid',
              gap: 1,
              alignItems: 'center',
              gridTemplateColumns: {
                xs: '1fr 1fr',
                md: isInactiveTab
                  ? 'minmax(160px, 1.4fr) 1.1fr 0.6fr 0.8fr auto auto'
                  : 'minmax(160px, 1.4fr) 1.1fr 0.6fr 0.8fr 0.8fr auto auto',
              },
              '& > :first-of-type': { gridColumn: { xs: '1 / -1', md: 'auto' } },
            }}
          >
            <SearchBar
              key={searchKey}
              placeholder="Search room number..."
              value={search}
              onSearch={(v) => { setSearch(v); setPage(0); }}
              sx={{ '& .MuiOutlinedInput-root': { bgcolor: alpha(brand.navy, 0.04) } }}
            />
            <TextField select size="small" label="Hostel" value={hostelFilter} onChange={handleHostelChange} sx={selectSx}>
              <MenuItem value="">All hostels</MenuItem>
              {hostels.map((h) => <MenuItem key={h.id} value={h.id}>{h.name}</MenuItem>)}
            </TextField>
            <TextField select size="small" label="Floor" value={floorFilter} onChange={withReset(setFloorFilter)} sx={{ ...selectSx, minWidth: 90 }}>
              <MenuItem value="">All</MenuItem>
              {floorOptions.map((f) => <MenuItem key={f} value={f}>Floor {f}</MenuItem>)}
            </TextField>
            {hostelFilter && floorFilter && (
              <Button
                size="small"
                color="error"
                variant="outlined"
                startIcon={<DeleteOutlineIcon />}
                onClick={() => setDeleteFloorOpen(true)}
              >
                Delete Floor {floorFilter}
              </Button>
            )}
            <TextField select size="small" label="Type" value={typeFilter} onChange={withReset(setTypeFilter)} sx={selectSx}>
              <MenuItem value="">All types</MenuItem>
              {ROOM_TYPES.map((t) => <MenuItem key={t.value} value={t.value}>{t.label}</MenuItem>)}
            </TextField>
            <Box sx={{ display: 'flex', border: '1px solid #E6E8EF', borderRadius: 2, overflow: 'hidden', height: 40, bgcolor: '#fff' }}>
              {[['ac', 'AC'], ['non_ac', 'Non-AC']].map(([value, label]) => (
                <Button
                  key={value}
                  size="small"
                  onClick={() => { setAcFilter((prev) => (prev === value ? '' : value)); setPage(0); }}
                  sx={{
                    borderRadius: 0,
                    minWidth: 72,
                    px: 1.25,
                    textTransform: 'none',
                    fontWeight: 700,
                    color: acFilter === value ? '#fff' : brand.navy,
                    bgcolor: acFilter === value ? brand.navy : 'transparent',
                    '&:hover': { bgcolor: acFilter === value ? brand.navy : 'rgba(11,29,58,0.06)' },
                  }}
                >
                  {label}
                </Button>
              ))}
            </Box>
            {!isInactiveTab && (
              <TextField select size="small" label="Status" value={statusFilter} onChange={withReset(setStatusFilter)} sx={selectSx}>
                <MenuItem value="">All</MenuItem>
                <MenuItem value="vacant">Available</MenuItem>
                <MenuItem value="occupied">Occupied</MenuItem>
                <MenuItem value="reserved">Reserved</MenuItem>
                <MenuItem value="maintenance">Maintenance</MenuItem>
              </TextField>
            )}
            <Button
              size="small"
              startIcon={<FilterAltOffIcon fontSize="small" />}
              onClick={clearFilters}
              disabled={!activeFilters}
              sx={{ whiteSpace: 'nowrap', color: brand.navy }}
            >
              Clear{activeFilters ? ` (${activeFilters})` : ''}
            </Button>
          </Box>

          {!isInactiveTab ? (
            <Box sx={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1, mt: 1 }}>
              <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
                {AVAILABILITY.map((opt) => {
                  const selected = availability === opt.value;
                  return (
                    <Chip
                      key={opt.value || 'all'}
                      size="small"
                      label={opt.label}
                      onClick={() => { setAvailability(opt.value); setPage(0); }}
                      sx={{
                        height: 24,
                        fontSize: '0.72rem',
                        fontWeight: 600,
                        bgcolor: selected ? brand.navy : alpha(brand.navy, 0.06),
                        color: selected ? '#fff' : brand.navy,
                        '&:hover': { bgcolor: selected ? brand.navy : alpha(brand.navy, 0.12) },
                      }}
                    />
                  );
                })}
                <Typography variant="caption" sx={{ alignSelf: 'center', color: 'text.secondary', ml: 0.5 }}>
                  {totalCount} room{totalCount === 1 ? '' : 's'}
                </Typography>
              </Box>
              <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap' }}>
                {Object.entries(BED_META).map(([key, meta]) => (
                  <Box key={key} sx={{ display: 'flex', alignItems: 'center', gap: 0.4 }}>
                    <SingleBedIcon sx={{ fontSize: 15, color: meta.color }} />
                    <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600 }}>{meta.label}</Typography>
                  </Box>
                ))}
              </Box>
            </Box>
          ) : (
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1, width: '100%' }}>
              Inactive rooms are hidden from booking, transfers and the floor plan. Switch one on to bring it back.
            </Typography>
          )}
      </FilterToolbar>

      {tab === 'available' ? (
        <Box sx={{ mt: 2 }}>
          <Stack direction="row" spacing={1.5} sx={{ mb: 2 }} flexWrap="wrap">
            <TextField
              select
              size="small"
              label="AC / Non-AC"
              InputLabelProps={{ shrink: true }}
              SelectProps={{ displayEmpty: true }}
              value={acFilter}
              onChange={(e) => setAcFilter(e.target.value)}
              sx={{ minWidth: 150 }}
            >
              <MenuItem value="">All (AC & Non-AC)</MenuItem>
              <MenuItem value="ac">AC</MenuItem>
              <MenuItem value="non_ac">Non-AC</MenuItem>
            </TextField>
          </Stack>

          <Typography variant="subtitle1" fontWeight={700} sx={{ mb: 1.5 }}>
            Available Beds Now
          </Typography>
          {(() => {
            const availRooms = rows.filter((r) => {
              const vacantBeds = (r.beds || []).filter((b) => b.status === 'vacant');
              if (vacantBeds.length === 0) return false;
              if (availability === 'fully_available' && vacantBeds.length !== (r.beds || []).length) return false;
              if (acFilter === 'ac' && !r.is_ac) return false;
              if (acFilter === 'non_ac' && r.is_ac) return false;
              return true;
            });
            if (!availRooms.length) {
              return <Typography color="text.secondary" sx={{ mb: 3 }}>No available beds match these filters.</Typography>;
            }
            return (
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', md: 'repeat(3, 1fr)' }, gap: 2, mb: 4 }}>
                {availRooms.map((r) => {
                  const vacantBeds = (r.beds || []).filter((b) => b.status === 'vacant');
                  return (
                    <Box
                      key={r.id}
                      sx={{
                        p: 2,
                        borderRadius: 2.5,
                        border: '1px solid #E6E8EF',
                        bgcolor: '#FFFFFF',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 1,
                      }}
                    >
                      <Stack direction="row" justifyContent="space-between" alignItems="center">
                        <Typography fontWeight={700}>Room {r.room_number}</Typography>
                        <Chip size="small" color="success" label={`${vacantBeds.length} bed(s) free`} />
                      </Stack>
                      <Typography variant="caption" color="text.secondary">
                        Floor {r.floor} · {r.room_type} · {r.is_ac ? 'AC' : 'Non-AC'} · {formatCurrency(r.monthly_rent || r.rent)}/mo
                      </Typography>
                      <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
                        {vacantBeds.map((b) => (
                          <Chip key={b.id} size="small" variant="outlined" color="success" label={`Bed ${b.bed_number}`} />
                        ))}
                      </Stack>
                      <Button size="small" variant="outlined" onClick={() => navigate(roomPath(r))} sx={{ alignSelf: 'flex-start', mt: 0.5 }}>
                        Open Room
                      </Button>
                    </Box>
                  );
                })}
              </Box>
            );
          })()}

          <Typography variant="subtitle1" fontWeight={700} sx={{ mb: 1.5 }}>
            Beds Going to Be Available
          </Typography>
          {(() => {
            const filtered = upcomingVacates.filter((t) => {
              if (acFilter === 'ac' && !t.room?.is_ac) return false;
              if (acFilter === 'non_ac' && t.room?.is_ac) return false;
              return true;
            });
            if (!filtered.length) {
              return <Typography color="text.secondary">No upcoming vacates or guest check-outs.</Typography>;
            }
            return (
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', md: 'repeat(3, 1fr)' }, gap: 2 }}>
                {filtered.map((t) => (
                  <Box
                    key={t.id}
                    sx={{
                      p: 2,
                      borderRadius: 2.5,
                      border: '1px solid #FDE68A',
                      bgcolor: '#FFFBEB',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 0.75,
                    }}
                  >
                    <Stack direction="row" justifyContent="space-between" alignItems="center">
                      <Typography fontWeight={700}>
                        Room {t.room?.room_number || '—'} · Bed {t.bed?.bed_number || '—'}
                      </Typography>
                      <Chip
                        size="small"
                        color="warning"
                        label={t.stay_type === 'daily' ? 'Guest Pay' : 'Vacating'}
                      />
                    </Stack>
                    <Typography variant="body2">{t.full_name}</Typography>
                    <Typography variant="caption" color="text.secondary">
                      Available from: <strong>{dayjs(t.move_out_date).format('DD/MM/YYYY')}</strong>
                    </Typography>
                  </Box>
                ))}
              </Box>
            );
          })()}
        </Box>
      ) : (
      <DataTable
        columns={isInactiveTab ? inactiveColumns : activeColumns}
        rows={rows}
        loading={loading}
        page={page}
        rowsPerPage={rowsPerPage}
        totalCount={totalCount}
        onPageChange={setPage}
        onRowsPerPageChange={(v) => { setRowsPerPage(v); setPage(0); }}
        onRowClick={(row) => navigate(roomPath(row))}
        primaryAction={(row) => (
          <Button size="small" variant="contained" onClick={() => navigate(roomPath(row))}>
            Open
          </Button>
        )}
        onEdit={isInactiveTab ? undefined : (row) => navigate(roomPath(row, '/edit'))}
        endActions={activeSwitch}
        sortBy={sortBy}
        sortOrder={sortOrder}
        onSort={(field) => {
          const nextField = field === 'room_number' ? 'room_number' : field;
          setSortOrder((order) => (sortBy === nextField && order === 'asc' ? 'desc' : 'asc'));
          setSortBy(nextField);
          setPage(0);
        }}
        emptyMessage={isInactiveTab ? 'No inactive rooms' : 'No rooms match these filters'}
      />
      )}

      <Dialog open={Boolean(toggleTarget)} onClose={() => !toggling && setToggleTarget(null)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ pb: 1 }}>
          {makingActive ? 'Activate' : 'Make inactive'} · Room {toggleTarget?.room_number}
        </DialogTitle>
        <DialogContent>
          {makingActive ? (
            <Typography variant="body2" color="text.secondary">
              The room and its beds will be available again for booking, transfers and the floor plan.
            </Typography>
          ) : (
            <>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
                The room is kept with its history but hidden from booking, transfers and the floor plan.
                You can find it later in the Inactive log tab.
              </Typography>
              <TextField
                fullWidth
                size="small"
                label="Reason (optional)"
                placeholder="e.g. Renovation, plumbing work"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                inputProps={{ maxLength: 255 }}
              />
            </>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setToggleTarget(null)} disabled={toggling}>Cancel</Button>
          <Button
            variant="contained"
            color={makingActive ? 'success' : 'warning'}
            onClick={handleToggle}
            disabled={toggling}
          >
            {toggling ? <CircularProgress size={20} /> : makingActive ? 'Activate room' : 'Make inactive'}
          </Button>
        </DialogActions>
      </Dialog>
    
      <Dialog open={Boolean(deleteRoomTarget)} onClose={() => !deleting && setDeleteRoomTarget(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Delete Room {deleteRoomTarget?.room_number}?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            Active tenants in this room will be moved to Archive, pending rent dues will be removed, and paid payment history will be preserved.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setDeleteRoomTarget(null)} disabled={deleting}>Cancel</Button>
          <Button
            variant="contained"
            color="error"
            disabled={deleting}
            onClick={async () => {
              if (!deleteRoomTarget) return;
              setDeleting(true);
              try {
                const hid = deleteRoomTarget.hostel_id || deleteRoomTarget.hostel?.id;
                await api.delete(`/rooms/${deleteRoomTarget.id}`, { params: hid ? { hostelId: hid } : undefined });
                enqueueSnackbar(`Room ${deleteRoomTarget.room_number} deleted`, { variant: 'success' });
                setDeleteRoomTarget(null);
                fetchRooms();
              } catch (err) {
                enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
              } finally {
                setDeleting(false);
              }
            }}
          >
            {deleting ? 'Deleting...' : 'Delete Room'}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={deleteFloorOpen} onClose={() => !deleting && setDeleteFloorOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Delete Floor {floorFilter}?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            Every room on Floor {floorFilter} will be deleted. Active tenants will be moved to Archive, pending rent dues will be removed, and paid payment history will be preserved.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setDeleteFloorOpen(false)} disabled={deleting}>Cancel</Button>
          <Button
            variant="contained"
            color="error"
            disabled={deleting}
            onClick={async () => {
              setDeleting(true);
              try {
                await api.delete(`/rooms/floors/${floorFilter}`, { params: { hostelId: hostelFilter } });
                enqueueSnackbar(`Floor ${floorFilter} deleted`, { variant: 'success' });
                setDeleteFloorOpen(false);
                setFloorFilter('');
                fetchRooms();
              } catch (err) {
                enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
              } finally {
                setDeleting(false);
              }
            }}
          >
            {deleting ? 'Deleting...' : `Delete Floor ${floorFilter}`}
          </Button>
        </DialogActions>
      </Dialog>
</Box>
  );
};

export default RoomListPage;
