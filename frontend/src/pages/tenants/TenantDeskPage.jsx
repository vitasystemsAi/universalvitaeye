import { Fragment, useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import dayjs from 'dayjs';
import { rentDueLabel } from '../../utils/rentDue';
import { depositOf } from '../../utils/deposit';
import {
  Avatar, Box, Button, Chip, CircularProgress, IconButton, Menu, MenuItem, Paper, Table, TableBody,
  TableCell, TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import TableScroll from '../../components/common/TableScroll';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import MeetingRoomOutlinedIcon from '@mui/icons-material/MeetingRoomOutlined';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import FingerprintIcon from '@mui/icons-material/Fingerprint';
import FaceIcon from '@mui/icons-material/Face';
import SyncIcon from '@mui/icons-material/Sync';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import RefreshIcon from '@mui/icons-material/Refresh';
import { useSnackbar } from 'notistack';
import api, { extractData, getErrorMessage } from '../../services/api';
import { displayEmail, formatCurrency, withDemo } from '../../utils/constants';
import useAuth from '../../hooks/useAuth';
import { personPhotoSrc } from '../../utils/demoImages';
import InactivateTenantDialog from './InactivateTenantDialog';
import ChangeBedDialog from './ChangeBedDialog';
import RejoinTenantDialog from './RejoinTenantDialog';
import CollectStayDialog from './CollectStayDialog';
import { invoiceName, isWaived, waivedNote } from '../rent/oldDues';
import PendingDues from '../rent/PendingDues';
import { printRentInvoice } from '../../utils/printRentInvoice';
import FaceEnrollDialog from '../../components/vitaeye/FaceEnrollDialog';
import ExtendAccessDialog from '../../components/gate/ExtendAccessDialog';

const cardSx = { p: 2, border: '1px solid #E6E8EF', borderRadius: 3, bgcolor: '#fff', height: '100%' };
const labelSx = { fontSize: 11, fontWeight: 700, letterSpacing: '0.04em', color: '#94A3B8', textTransform: 'uppercase' };
const greenChip = { bgcolor: '#E8F8EF', color: '#15803D', fontWeight: 700 };
const redChip = { bgcolor: '#FDECEC', color: '#DC2626', fontWeight: 700 };

const floorName = (floor) => (Number(floor) === 0 ? 'GROUND FLOOR' : `FLOOR ${floor}`);

const Field = ({ label, value, warn = false }) => (
  <Box sx={{ mb: 1.25 }}>
    <Typography sx={labelSx}>{label}</Typography>
    <Typography sx={{ fontWeight: 650, fontSize: 14, color: warn ? '#DC2626' : '#0F172A' }}>{value || '—'}</Typography>
  </Box>
);

const download = (name, text) => {
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
};

const csvOf = (days) => {
  const lines = ['Date,Punches,First in,Last out,Time span,Device'];
  days.forEach((day) => {
    lines.push([day.label, day.punches, day.first_in, day.last_out, day.span, day.serial || day.device].map((cell) => `"${cell || ''}"`).join(','));
  });
  return lines.join('\n');
};

const TenantDeskPage = () => {
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { enqueueSnackbar } = useSnackbar();
  const { isSuperAdmin } = useAuth();
  const canManage = !isSuperAdmin;
  const scope = { hostelId: params.get('hostelId') || undefined, source: params.get('source') || undefined };
  const [tenant, setTenant] = useState(null);
  const [payments, setPayments] = useState([]);
  const [log, setLog] = useState(null);
  const [loading, setLoading] = useState(true);
  const [dueDay, setDueDay] = useState('');
  const [savingDay, setSavingDay] = useState(false);
  const [menuEl, setMenuEl] = useState(null);
  const [inactivate, setInactivate] = useState(false);
  const [changeBed, setChangeBed] = useState(false);
  const [rejoin, setRejoin] = useState(false);
  const [collectOpen, setCollectOpen] = useState(false);
  const [faceOpen, setFaceOpen] = useState(false);
  const [extendOpen, setExtendOpen] = useState(false);
  const [openDay, setOpenDay] = useState('');
  const [visibleDays, setVisibleDays] = useState(5);
  const [syncing, setSyncing] = useState(false);

  const printInvoice = async (row) => {
    try {
      const { data } = await api.get(`/rent/${row.id}`, { params: { hostelId: row.hostel_id } });
      printRentInvoice(extractData(data));
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    }
  };

  const load = () => {
    setLoading(true);
    Promise.all([
      api.get(`/tenants/${id}`, { params: scope }),
      api.get(`/tenants/${id}/payments`, { params: scope }).catch(() => ({ data: null })),
      api.get(`/tenants/${id}/access-log`, { params: scope }).catch(() => ({ data: null })),
    ]).then(([detailRes, paymentRes, logRes]) => {
      const detail = extractData(detailRes.data);
      setTenant(detail);
      setDueDay(detail?.rent_due_day ? String(detail.rent_due_day) : '');
      const history = paymentRes?.data ? extractData(paymentRes.data) : null;
      setPayments(history?.payments || history?.rows || []);
      setLog(logRes?.data ? extractData(logRes.data) : null);
    }).catch((err) => {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
      navigate(withDemo('/tenants'));
    }).finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, [id, scope.hostelId, scope.source]);

  if (loading || !tenant) {
    return <Box sx={{ display: 'flex', justifyContent: 'center', py: 10 }}><CircularProgress /></Box>;
  }

  const name = tenant.full_name?.trim()
    || `${tenant.user?.first_name || ''} ${tenant.user?.last_name || ''}`.trim()
    || 'Resident';
  const phone = tenant.user?.phone;
  const accessOpen = log?.access === 'open';
  const device = log?.devices?.[0];
  const days = log?.days || [];
  const shown = days.slice(0, visibleDays);
  const saveDueDay = async () => {
    const day = Number(dueDay);
    if (!Number.isInteger(day) || day < 1 || day > 28) {
      enqueueSnackbar('Pick a rent due day from 1 to 28', { variant: 'warning' });
      return;
    }
    setSavingDay(true);
    try {
      await api.put(`/tenants/${id}`, {
        full_name: name,
        phone: phone || '',
        email: displayEmail(tenant.user?.email) || tenant.user?.email || '',
        rent_due_day: day,
      }, { params: scope });
      enqueueSnackbar('Rent due day updated', { variant: 'success' });
      load();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setSavingDay(false);
    }
  };

  const syncDevices = async () => {
    if (!tenant.hostel_id) return;
    setSyncing(true);
    try {
      await api.get('/gate', { params: { hostelId: tenant.hostel_id } });
      enqueueSnackbar('Reader sync queued', { variant: 'success' });
      load();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setSyncing(false);
    }
  };

  const enableAccess = async () => {
    if (!device) {
      enqueueSnackbar('Link a gate reader on the Gate page first', { variant: 'warning' });
      return;
    }
    if (log?.access === 'hold') {
      enqueueSnackbar(log.reason || 'Unpaid rent is holding this face ID', { variant: 'warning' });
      return;
    }
    try {
      await api.post(`/gate/devices/${device.id}/passes`, { person_type: 'resident', person_id: tenant.id });
      enqueueSnackbar('Face ID issued for this resident', { variant: 'success' });
      load();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    }
  };

  return (
    <Box>
      <Button startIcon={<ArrowBackIcon />} onClick={() => navigate(withDemo('/tenants'))} sx={{ textTransform: 'none', color: '#64748B', mb: 1 }}>
        Back to Tenants
      </Button>
      <Typography sx={{ fontSize: 13, color: '#94A3B8', mb: 1.5 }}>Tenants / {name}</Typography>

      <Paper elevation={0} sx={{ ...cardSx, height: 'auto', mb: 2 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap' }}>
          <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'flex-start' }}>
            <Avatar src={personPhotoSrc(tenant.photo || tenant.user?.avatar, tenant.id)} sx={{ width: 52, height: 52, bgcolor: '#5B56D6', fontWeight: 800 }}>
              {name.charAt(0)}
            </Avatar>
            <Box>
              <Typography sx={{ fontSize: 22, fontWeight: 800 }}>
                {name} <Box component="span" sx={{ color: '#94A3B8', fontSize: 16 }}>#{tenant.id}</Box>{tenant.bio_id ? <Chip size="small" label={`Bio ID #${tenant.bio_id}`} sx={{ ml: 1, fontWeight: 700, bgcolor: '#CCFBF1', color: '#0F766E' }} /> : null}
                {rentDueLabel(tenant) ? <Box component="span" sx={{ ml: 1, fontSize: 13, fontWeight: 800, color: rentDueLabel(tenant).due ? '#DC2626' : '#B45309', bgcolor: rentDueLabel(tenant).due ? '#FDECEC' : '#FEF3C7', px: 0.75, py: 0.2, borderRadius: 1 }}>Next due {rentDueLabel(tenant).text}</Box> : null}
              </Typography>
              <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: 0.75, alignItems: 'center' }}>
                {phone && <Typography sx={{ fontSize: 13, color: '#334155' }}>{phone}</Typography>}
                <Typography sx={{ fontSize: 13, fontWeight: 700 }}>
                  {tenant.room?.room_number ? `Room ${tenant.room.room_number}${tenant.bed?.bed_number ? ` · Bed ${tenant.bed.bed_number}` : ''}` : 'No bed allocated'}
                </Typography>
                <Chip size="small" label={tenant.move_out_date ? 'Fixed' : 'Permanent'} sx={{ bgcolor: '#EEF2FF', color: '#3730A3', fontWeight: 700 }} />
                <Chip size="small" label={tenant.status === 'active' ? 'Staying' : tenant.status} sx={tenant.status === 'active' ? greenChip : { bgcolor: '#F1F5F9', fontWeight: 700 }} />
                <Chip size="small" label={accessOpen ? 'Hardware Access: Active' : 'Hardware Access: Restricted'} sx={accessOpen ? greenChip : redChip} />
                {log?.vita_eye?.face_count > 0 && (
                  <Chip size="small" label="Vita Eye face registered" sx={greenChip} />
                )}
              </Box>
            </Box>
          </Box>
          {canManage && (
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <Button variant="contained" startIcon={<PaymentsOutlinedIcon />} sx={{ textTransform: 'none', borderRadius: 2, bgcolor: '#4F46E5' }} onClick={() => setCollectOpen(true)}>
              Record Payment
            </Button>
            <Button variant="outlined" startIcon={<EditOutlinedIcon />} sx={{ textTransform: 'none', borderRadius: 2 }} onClick={() => navigate(withDemo(`/tenants/${id}/edit?hostelId=${tenant.hostel_id || ''}&source=${tenant.source || 'branch'}`))}>Edit Profile</Button>
            {!['inactive', 'moved_out'].includes(tenant.status) && (
              <Button variant="outlined" startIcon={<FaceIcon />} sx={{ textTransform: 'none', borderRadius: 2 }} onClick={() => setFaceOpen(true)}>{log?.vita_eye?.enrolled ? 'View Face' : 'Enroll Face'}</Button>
            )}
            {!['inactive', 'moved_out'].includes(tenant.status) && (
              <Button variant="outlined" startIcon={<MeetingRoomOutlinedIcon />} sx={{ textTransform: 'none', borderRadius: 2 }} onClick={() => setChangeBed(true)}>Change Bed</Button>
            )}
            <Button variant="outlined" startIcon={<MoreHorizIcon />} sx={{ textTransform: 'none', borderRadius: 2 }} onClick={(event) => setMenuEl(event.currentTarget)}>More Actions</Button>
            {tenant.status === 'active' ? (
              <Button variant="outlined" color="error" startIcon={<DeleteOutlineIcon />} sx={{ textTransform: 'none', borderRadius: 2 }} onClick={() => setInactivate(true)}>Vacate</Button>
            ) : (
              <Button
                variant="contained"
                color="success"
                sx={{ textTransform: 'none', borderRadius: 2 }}
                onClick={() => setRejoin(true)}
              >
                Rejoin
              </Button>
            )}
          </Box>
          )}
        </Box>
      </Paper>
      <Menu anchorEl={menuEl} open={Boolean(menuEl)} onClose={() => setMenuEl(null)}>
        <MenuItem onClick={() => { setMenuEl(null); navigate(withDemo('/gate')); }}>Open gate desk</MenuItem>
        {tenant.status === 'active' && (
          <MenuItem onClick={() => { setMenuEl(null); setInactivate(true); }}>Vacate</MenuItem>
        )}
      </Menu>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr 1fr' }, gap: 1.5, mb: 1.5 }}>
        <Paper elevation={0} sx={cardSx}>
          <Typography sx={{ fontWeight: 800, mb: 1.5 }}>Personal Identity</Typography>
          <Field label="Full name" value={name} />
          <Field label="Mobile number" value={phone} />
          <Field label="Email address" value={displayEmail(tenant.user?.email) || 'None provided'} />
          <Field label="Emergency contact" value={tenant.emergency_contact_phone ? `${tenant.emergency_contact_name || 'Contact'} · ${tenant.emergency_contact_phone}` : 'None provided'} />
          <Field label="Father / guardian" value={tenant.guardian_name || 'N/A'} />
        </Paper>
        <Paper elevation={0} sx={cardSx}>
          <Typography sx={{ fontWeight: 800, mb: 1.5 }}>Room & Stay</Typography>
          <Field label="Room number" value={tenant.room?.room_number ? `Room ${tenant.room.room_number}` : '—'} />
          <Field label="Bed allocated" value={tenant.bed?.bed_number ? `Bed ${tenant.bed.bed_number}` : '—'} />
          <Field label="Floor" value={tenant.room ? floorName(tenant.room.floor) : '—'} />
          <Field label="Joining date" value={tenant.move_in_date ? dayjs(tenant.move_in_date).format('DD/MM/YYYY') : '—'} />
          <Field label="Stay expiry date" value={tenant.move_out_date ? dayjs(tenant.move_out_date).format('DD/MM/YYYY') : 'Open stay'} warn={Boolean(tenant.move_out_date) && dayjs(tenant.move_out_date).isBefore(dayjs(), 'day')} />
        </Paper>
        <Paper elevation={0} sx={cardSx}>
          <Typography sx={{ fontWeight: 800, mb: 1.5 }}>Financials & Rent Setup</Typography>
          <Field label="Standard bed rent" value={formatCurrency(tenant.room?.rent)} />
          <Field label="Custom agreed rent" value={formatCurrency(tenant.monthly_rent)} />
          <Field label="Security deposit (advance)" value={formatCurrency(depositOf(tenant))} />
          <Field label="Next rent due date" value={rentDueLabel(tenant)?.text || 'Not set'} warn={Boolean(rentDueLabel(tenant)?.due)} />
        </Paper>
      </Box>

      <PendingDues payments={payments} sx={{ ...cardSx, height: 'auto', mb: 1.5 }} />

      <Paper elevation={0} sx={{ ...cardSx, height: 'auto', mb: 1.5 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
          <Typography sx={{ fontWeight: 800 }}>Payment history</Typography>
          {canManage && <Button size="small" variant="contained" onClick={() => setCollectOpen(true)} sx={{ textTransform: 'none', bgcolor: '#4F46E5' }}>Collect</Button>}
        </Box>
        <TableScroll minWidth={720}>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Month</TableCell>
              <TableCell align="right">Total</TableCell>
              <TableCell align="right">Paid</TableCell>
              <TableCell align="right">Due</TableCell>
              <TableCell>Status</TableCell>
              <TableCell align="right">Invoice</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {payments.length === 0 && (
              <TableRow><TableCell colSpan={6} sx={{ color: '#64748B' }}>No invoices yet</TableCell></TableRow>
            )}
            {payments.map((row) => {
              const due = row.status === 'cancelled' ? 0 : Math.max(0, Number(row.total_amount) - Number(row.paid_amount));
              return (
                <TableRow key={row.id}>
                  <TableCell>{invoiceName(row)}</TableCell>
                  <TableCell align="right">{formatCurrency(row.total_amount)}</TableCell>
                  <TableCell align="right">{formatCurrency(row.paid_amount)}</TableCell>
                  <TableCell align="right">{formatCurrency(due)}</TableCell>
                  <TableCell>
                    {isWaived(row) ? (Number(row.paid_amount) > 0 ? 'paid, rest waived' : 'waived') : row.status}
                    {isWaived(row) && <Typography sx={{ fontSize: 12, color: '#64748B' }}>{waivedNote(row)}</Typography>}
                  </TableCell>
                  <TableCell align="right">
                    {Number(row.paid_amount) > 0 && row.status !== 'cancelled' && (
                      <Button size="small" onClick={() => printInvoice(row)} sx={{ textTransform: 'none' }}>Print</Button>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        </TableScroll>
      </Paper>

      {tenant.stay_events?.length > 0 && (
        <Paper elevation={0} sx={{ ...cardSx, height: 'auto', mb: 1.5 }}>
          <Typography sx={{ fontWeight: 800, mb: 1 }}>Vacate and rejoin history</Typography>
          {tenant.stay_events.map((event) => (
            <Box key={event.id} sx={{ py: 0.75, '&:not(:last-of-type)': { borderBottom: '1px solid #E2E8F0' } }}>
              <Typography sx={{ fontSize: 14, fontWeight: 700, color: event.kind === 'rejoined' ? '#15803D' : '#B45309' }}>
                {event.kind === 'rejoined' ? 'Rejoined' : 'Vacated'}{event.date ? ` on ${dayjs(event.date).format('DD/MM/YYYY')}` : ''}{event.place ? ` · ${event.place}` : ''}
              </Typography>
              <Typography sx={{ fontSize: 13, color: '#475569' }}>
                {[
                  `By ${event.by}, ${dayjs(event.at).format('DD/MM/YYYY hh:mm A')}`,
                  event.waived > 0 && `${formatCurrency(event.waived)} waived (${event.waive_reason})`,
                  event.deposit_returned > 0 && `${formatCurrency(event.deposit_returned)} deposit returned`,
                ].filter(Boolean).join(' · ')}
              </Typography>
            </Box>
          ))}
        </Paper>
      )}

      <Paper elevation={0} sx={{ ...cardSx, height: 'auto', mb: 1.5, display: 'flex', justifyContent: 'space-between', gap: 2, alignItems: 'center', flexWrap: 'wrap' }}>
        <Box>
          <Typography sx={{ fontWeight: 800 }}>{canManage ? 'Change monthly rent due date' : 'Monthly rent due date'}</Typography>
          <Typography sx={{ fontSize: 13, fontWeight: 800, color: rentDueLabel(tenant)?.due ? '#DC2626' : '#B45309' }}>Next due: {rentDueLabel(tenant)?.text || 'not set'}</Typography>
        </Box>
        {canManage && (
        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
          <TextField
            size="small"
            type="number"
            label="Day"
            value={dueDay}
            onChange={(event) => setDueDay(event.target.value)}
            inputProps={{ min: 1, max: 28 }}
            sx={{ width: 100 }}
          />
          <Button variant="contained" disabled={savingDay} onClick={saveDueDay} sx={{ textTransform: 'none', bgcolor: '#4F46E5' }}>Save day</Button>
        </Box>
        )}
      </Paper>

      <Paper elevation={0} sx={{ ...cardSx, height: 'auto', mb: 1.5 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap', mb: 1.5 }}>
          <Typography sx={{ fontWeight: 800 }}>Registered device templates ({log?.devices?.length || 0})</Typography>
          {canManage && <Button size="small" variant="outlined" startIcon={<SyncIcon />} disabled={syncing} onClick={syncDevices} sx={{ textTransform: 'none', borderRadius: 2 }}>Sync with devices</Button>}
        </Box>
        {device ? (
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(5, minmax(0, 1fr))' }, gap: 1 }}>
            <Field label="Type" value="Face" />
            <Field label="Source device" value={device.serial} />
            <Field label="Reader" value={device.name} />
            <Field label="Registered" value={device.created_at ? dayjs(device.created_at).format('DD/MM/YYYY, hh:mm A') : '—'} />
            <Field label="Status" value={device.last_seen_at ? 'Active' : 'Linked'} />
          </Box>
        ) : (
          <Typography sx={{ color: '#64748B' }}>No reader is linked to this PG yet. Add one from the Gate page, then issue a face ID.</Typography>
        )}
      </Paper>

      <Paper elevation={0} sx={{ ...cardSx, height: 'auto' }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
          <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
            <FingerprintIcon sx={{ color: '#5B56D6' }} />
            <Box>
              <Typography sx={{ fontWeight: 800 }}>Biometric & gate access logs — day-wise report</Typography>
              <Typography sx={{ fontSize: 13, color: '#64748B' }}>Punches recorded from the gate reader for this resident</Typography>
            </Box>
          </Box>
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <Button size="small" variant="outlined" startIcon={<FileDownloadOutlinedIcon />} onClick={() => download(`gate-${id}.csv`, csvOf(days))} sx={{ textTransform: 'none' }}>Export Excel</Button>
            <Button size="small" variant="outlined" onClick={() => window.print()} sx={{ textTransform: 'none' }}>Export PDF</Button>
            <Button size="small" variant="outlined" onClick={() => download(`gate-${id}.csv`, csvOf(days))} sx={{ textTransform: 'none' }}>CSV</Button>
            <IconButton size="small" onClick={load} aria-label="Refresh logs"><RefreshIcon fontSize="small" /></IconButton>
          </Box>
        </Box>

        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' }, gap: 1.5, my: 2 }}>
          <Box><Typography sx={labelSx}>Total punches recorded</Typography><Typography sx={{ fontSize: 28, fontWeight: 800, color: '#4F46E5' }}>{log?.totals?.punches || 0} punches</Typography></Box>
          <Box><Typography sx={labelSx}>Active days on site</Typography><Typography sx={{ fontSize: 28, fontWeight: 800, color: '#15803D' }}>{log?.totals?.active_days || 0} days</Typography></Box>
          <Box><Typography sx={labelSx}>Latest cycle punch</Typography><Typography sx={{ fontSize: 18, fontWeight: 800 }}>{log?.totals?.latest_label || '—'}</Typography></Box>
          <Box><Typography sx={labelSx}>Hardware device</Typography><Typography sx={{ fontSize: 16, fontWeight: 800 }}>{device?.serial || '—'}</Typography></Box>
        </Box>

        <TableScroll minWidth={720}>
        <Table size="small">
          <TableHead>
            <TableRow sx={{ '& th': { color: '#94A3B8', fontSize: 11, letterSpacing: '0.05em' } }}>
              <TableCell>DATE & DAY</TableCell>
              <TableCell>TOTAL ACTIVITY</TableCell>
              <TableCell>FIRST IN (SCAN)</TableCell>
              <TableCell>LAST OUT (SCAN)</TableCell>
              <TableCell>TIME SPAN ACTIVE</TableCell>
              <TableCell>GATE DEVICE</TableCell>
              <TableCell align="right">ACTION</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {shown.length === 0 && (
              <TableRow><TableCell colSpan={7} sx={{ py: 4, textAlign: 'center', color: '#64748B' }}>No punches recorded for this resident</TableCell></TableRow>
            )}
            {shown.map((day) => (
              <Fragment key={day.date}>
                <TableRow hover>
                  <TableCell sx={{ fontWeight: 700 }}>{day.label}</TableCell>
                  <TableCell>{day.punches} punches</TableCell>
                  <TableCell sx={{ color: '#15803D', fontWeight: 700 }}>{day.first_in}</TableCell>
                  <TableCell sx={{ color: '#B45309', fontWeight: 700 }}>{day.last_out}</TableCell>
                  <TableCell>{day.span}</TableCell>
                  <TableCell>{day.serial || day.device || '—'}</TableCell>
                  <TableCell align="right">
                    <Button size="small" onClick={() => setOpenDay(openDay === day.date ? '' : day.date)} sx={{ textTransform: 'none' }}>
                      {openDay === day.date ? 'Hide punches' : 'View punches'}
                    </Button>
                  </TableCell>
                </TableRow>
                {openDay === day.date && (
                  <TableRow>
                    <TableCell colSpan={7} sx={{ bgcolor: '#F8FAFC' }}>
                      {day.events.map((event) => (
                        <Typography key={`${day.date}-${event.time}`} sx={{ fontSize: 13, py: 0.25 }}>
                          {event.time} · {event.result || 'scan'}
                        </Typography>
                      ))}
                    </TableCell>
                  </TableRow>
                )}
              </Fragment>
            ))}
          </TableBody>
        </Table>
        </TableScroll>
        {days.length > shown.length && (
          <Box sx={{ textAlign: 'center', pt: 1 }}>
            <Button onClick={() => setVisibleDays((count) => count + 10)} sx={{ textTransform: 'none' }}>
              View more logs (+{days.length - shown.length} more days)
            </Button>
          </Box>
        )}

        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mt: 2, gap: 1, flexWrap: 'wrap', pt: 2, borderTop: '1px solid #E2E8F0' }}>
          <Box>
            <Typography sx={{ fontWeight: 800, fontSize: 14 }}>Biometric & hardware access status</Typography>
            <Typography sx={{ fontSize: 12, color: accessOpen ? '#15803D' : '#DC2626', fontWeight: 600 }}>
              {accessOpen ? 'Access Active — reader allows face entry' : 'Access Restricted — reader blocks face entry'}
            </Typography>
          </Box>
          {canManage && (
          <Box sx={{ display: 'flex', gap: 1 }}>
            <Button
              size="small"
              variant={accessOpen ? 'contained' : 'outlined'}
              color="success"
              onClick={async () => {
                const passId = log?.pass?.id || tenant?.gate_pass_id;
                if (!passId) return enableAccess();
                try {
                  const { data } = await api.post(`/gate/passes/${passId}/access`, { access: 'open' });
                  const stillHeld = extractData(data)?.pass?.access === 'hold';
                  enqueueSnackbar(data?.message || 'Access allowed', { variant: stillHeld ? 'warning' : 'success' });
                  load();
                } catch (err) {
                  enqueueSnackbar(getErrorMessage(err) || 'Could not allow access', { variant: 'error' });
                }
              }}
              sx={{
                textTransform: 'none',
                fontWeight: 700,
                transition: 'transform 150ms cubic-bezier(0.22, 1, 0.36, 1), background-color 150ms ease',
                '&:active': { transform: 'scale(0.97)' },
              }}
            >
              Allow Access
            </Button>
            <Button
              size="small"
              variant={!accessOpen ? 'contained' : 'outlined'}
              color="error"
              onClick={async () => {
                const passId = log?.pass?.id || tenant?.gate_pass_id;
                if (!passId) {
                  enqueueSnackbar('No gate pass found for this tenant', { variant: 'error' });
                  return;
                }
                try {
                  await api.post(`/gate/passes/${passId}/access`, { access: 'hold' });
                  enqueueSnackbar('Face access restricted on reader', { variant: 'success' });
                  load();
                } catch (err) {
                  enqueueSnackbar(getErrorMessage(err) || 'Could not restrict access', { variant: 'error' });
                }
              }}
              sx={{
                textTransform: 'none',
                fontWeight: 700,
                transition: 'transform 150ms cubic-bezier(0.22, 1, 0.36, 1), background-color 150ms ease',
                '&:active': { transform: 'scale(0.97)' },
              }}
            >
              Restrict Access
            </Button>
            {log?.extension_active && (
              <Button
                size="small"
                variant="outlined"
                color="warning"
                onClick={async () => {
                  try {
                    const { data } = await api.delete(`/gate/passes/${log.pass.id}/extend`);
                    enqueueSnackbar(data?.message || 'Extension ended', { variant: 'success' });
                    load();
                  } catch (err) {
                    enqueueSnackbar(getErrorMessage(err) || 'Could not end the extension', { variant: 'error' });
                  }
                }}
                sx={{ textTransform: 'none', fontWeight: 700 }}
              >
                End extension
              </Button>
            )}
            {log?.can_extend && (
              <Button
                size="small"
                variant="outlined"
                color="primary"
                onClick={() => setExtendOpen(true)}
                sx={{
                  textTransform: 'none',
                  fontWeight: 700,
                  transition: 'transform 150ms cubic-bezier(0.22, 1, 0.36, 1), background-color 150ms ease',
                  '&:active': { transform: 'scale(0.97)' },
                }}
              >
                Extend
              </Button>
            )}
          </Box>
          )}
        </Box>
        {!accessOpen && log?.reason && (
          <Typography sx={{ mt: 1, color: '#B45309', fontSize: 13 }}>
            {log.reason}
            {log.pass?.exemption_used && !log.extension_active ? `. Extra time was already given for this due.${log.can_extend ? ' As the owner, you can extend it again.' : ' Only the owner can give it again.'}` : ''}
          </Typography>
        )}
        {log?.extension_active && (() => {
          const until = dayjs(log.pass.exemption_until).startOf('day');
          const today = dayjs().startOf('day');
          const daysLeft = until.diff(today, 'day');
          return (
            <Box
              sx={{
                mt: 1.5,
                p: 1.5,
                borderRadius: 2,
                bgcolor: '#EFF6FF',
                border: '1px solid #BFDBFE',
              }}
            >
              <Typography sx={{ fontSize: 13, fontWeight: 700, color: '#1D4ED8' }}>
                Gate access extended until {until.format('DD/MM/YYYY')}
              </Typography>
              <Typography sx={{ fontSize: 12, color: '#1E40AF', mt: 0.25 }}>
                {`${daysLeft <= 0 ? 'Ends tonight' : `${daysLeft} day(s) remaining`} · Bio ID ${log.pass.pin || tenant?.bio_id || '—'} · Reader status: ${log.pass.sync_state === 'acked' ? 'Confirmed' : 'Pending sync'}`}
              </Typography>
              <Typography sx={{ fontSize: 12, color: '#1E40AF', mt: 0.25 }}>
                If the due is still unpaid after this date, the gate is restricted again automatically.
              </Typography>
            </Box>
          );
        })()}
      </Paper>

      <ChangeBedDialog tenant={changeBed ? tenant : null} open={changeBed} onClose={() => setChangeBed(false)} onDone={load} />
      <FaceEnrollDialog path={faceOpen ? `/tenants/${tenant.id}/face-enrollment?hostelId=${tenant.hostel_id || ''}&source=${tenant.source || 'branch'}` : ''} bioId={tenant.bio_id} onClose={() => { setFaceOpen(false); load(); }} />
      <CollectStayDialog tenant={tenant} payments={payments} open={collectOpen} onClose={() => setCollectOpen(false)} onDone={load} />
      <ExtendAccessDialog
        open={extendOpen}
        passId={log?.pass?.id || tenant?.gate_pass_id}
        tenantName={tenant?.full_name}
        bioId={log?.pass?.pin || tenant?.bio_id}
        onClose={() => setExtendOpen(false)}
        onDone={load}
      />
      <RejoinTenantDialog
        tenant={rejoin ? tenant : null}
        onClose={() => setRejoin(false)}
        onDone={() => { setRejoin(false); load(); }}
      />
      <InactivateTenantDialog
        tenant={inactivate ? tenant : null}
        onClose={() => setInactivate(false)}
        onDone={() => navigate(withDemo('/tenants'))}
      />

      {canManage && (
      <Box
        sx={{
          display: { xs: 'flex', md: 'none' },
          position: 'sticky',
          bottom: 0,
          left: 0,
          right: 0,
          bgcolor: 'rgba(255,255,255,0.95)',
          backdropFilter: 'blur(8px)',
          borderTop: '1px solid #E2E8F0',
          p: 1.25,
          gap: 1,
          zIndex: 20,
          mt: 2,
        }}
      >
        <Button
          fullWidth
          variant="contained"
          onClick={() => setCollectOpen(true)}
          sx={{ textTransform: 'none', fontWeight: 700, bgcolor: '#4F46E5', '&:active': { transform: 'scale(0.97)' } }}
        >
          Collect Rent
        </Button>
        <Button
          fullWidth
          variant="outlined"
          color={accessOpen ? 'error' : 'success'}
          onClick={async () => {
            const passId = log?.pass?.id || tenant?.gate_pass_id;
            if (!passId) return enableAccess();
            try {
              await api.post(`/gate/passes/${passId}/access`, { access: accessOpen ? 'hold' : 'open' });
              enqueueSnackbar(accessOpen ? 'Access restricted' : 'Access allowed', { variant: 'success' });
              load();
            } catch (err) {
              enqueueSnackbar(getErrorMessage(err) || 'Action failed', { variant: 'error' });
            }
          }}
          sx={{ textTransform: 'none', fontWeight: 700, '&:active': { transform: 'scale(0.97)' } }}
        >
          {accessOpen ? 'Restrict' : 'Allow'}
        </Button>
      </Box>
      )}
    </Box>
  );
};

export default TenantDeskPage;
