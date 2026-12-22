/**
 * Working hub for the public nav: bookings, visits, rent, requests, guests, notices.
 * Uses the existing Vita Stay APIs. Guests are sent to the matching sign-in.
 */
import { useCallback, useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, Button, MenuItem, TextField, Typography } from '@mui/material';
import { useSnackbar } from 'notistack';
import useAuth from '../../hooks/useAuth';
import api, { extractData, extractPaginated, getErrorMessage } from '../../services/api';
import { COMPLAINT_CATEGORIES, ROLES, formatCurrency } from '../../utils/constants';
import { phoneInputProps, tenDigits } from '../../utils/phoneInput';
import { brand } from '../../styles/theme';
import PayRentButton from '../rent/PayRentButton';

const card = { bgcolor: '#fff', borderRadius: 2, p: 2.5, boxShadow: '0 1px 2px rgba(11, 29, 58, 0.04), 0 8px 20px rgba(11, 29, 58, 0.06)' };
const CANCELABLE = ['requested', 'held', 'awaiting_approval'];

const Row = ({ title, meta, children }) => (
  <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1.5, alignItems: 'center', flexWrap: 'wrap', py: 1, borderTop: '1px solid rgba(11, 29, 58, 0.12)' }}>
    <Box>
      <Typography fontWeight={700} sx={{ color: brand.navy }}>{title}</Typography>
      {meta && <Typography variant="body2" color="text.secondary">{meta}</Typography>}
    </Box>
    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>{children}</Box>
  </Box>
);

const CommunityPage = () => {
  const { user, isAuthenticated } = useAuth();
  const { enqueueSnackbar } = useSnackbar();
  const role = user?.role;
  const [error, setError] = useState('');
  const [bookings, setBookings] = useState([]);
  const [visits, setVisits] = useState([]);
  const [stay, setStay] = useState(null);
  const [complaints, setComplaints] = useState([]);
  const [visitors, setVisitors] = useState([]);
  const [notices, setNotices] = useState([]);
  const [requestText, setRequestText] = useState('');
  const [requestCategory, setRequestCategory] = useState('other');
  const [guest, setGuest] = useState({ name: '', phone: '', id_proof_type: 'aadhar', id_proof_number: '', purpose: '' });
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    if (!isAuthenticated) return;
    setError('');
    try {
      if (role === ROLES.SEEKER || role === ROLES.TENANT || role === ROLES.OWNER || role === ROLES.SUPERVISOR || role === ROLES.SUPER_ADMIN) {
        const { data } = await api.get('/bookings', { params: { status: 'all' } });
        setBookings(extractData(data) || []);
      }
      if (role === ROLES.SEEKER) {
        const { data } = await api.get('/visits');
        setVisits(extractData(data)?.items || []);
      }
      if (role === ROLES.TENANT) {
        const [dash, complaintRes, visitorRes, noticeRes] = await Promise.all([
          api.get('/dashboard/tenant'),
          api.get('/complaints', { params: { page: 1, limit: 8 } }),
          api.get('/visitors', { params: { page: 1, limit: 8 } }),
          api.get('/notices', { params: { page: 1, limit: 8 } }),
        ]);
        setStay(extractData(dash.data));
        setComplaints(extractPaginated(complaintRes.data).data);
        setVisitors(extractPaginated(visitorRes.data).data);
        setNotices(extractPaginated(noticeRes.data).data);
      }
      if (role === ROLES.STAFF) {
        const [complaintRes, noticeRes] = await Promise.all([
          api.get('/complaints', { params: { page: 1, limit: 8 } }),
          api.get('/notices', { params: { page: 1, limit: 8 } }),
        ]);
        setComplaints(extractPaginated(complaintRes.data).data);
        setNotices(extractPaginated(noticeRes.data).data);
      }
    } catch (err) {
      setError(getErrorMessage(err));
    }
  }, [isAuthenticated, role]);

  useEffect(() => {
    document.title = 'Community · Vita Stay';
    load();
  }, [load]);

  const run = async (key, work, ok) => {
    setBusy(key);
    try {
      await work();
      enqueueSnackbar(ok, { variant: 'success' });
      await load();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setBusy('');
    }
  };

  if (!isAuthenticated) {
    return (
      <Box sx={{ maxWidth: 720, mx: 'auto' }}>
        <Typography component="h1" sx={{ fontWeight: 800, fontSize: '1.8rem', color: brand.navy }}>Your stay and your requests</Typography>
        <Typography sx={{ mt: 1.5, lineHeight: 1.5 }}>
          Sign in to see booking requests, visits, rent, complaints, guests, and notices. Browsing listings does not need an account.
        </Typography>
        <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', mt: 2.5 }}>
          <Button component={RouterLink} to="/account/login?next=%2Fcommunity" variant="contained">Guest sign in</Button>
          <Button component={RouterLink} to="/auth/login" variant="outlined" state={{ from: { pathname: '/community' } }}>Resident or owner sign in</Button>
        </Box>
      </Box>
    );
  }

  const profile = stay?.profile || {};
  const rentDue = stay?.rentDue;
  const dueAmount = rentDue
    ? Math.max(0, parseFloat(rentDue.total_amount || 0) - parseFloat(rentDue.paid_amount || 0))
    : 0;
  const isOperator = role === ROLES.OWNER || role === ROLES.SUPERVISOR || role === ROLES.SUPER_ADMIN;

  return (
    <Box sx={{ maxWidth: 760, mx: 'auto', display: 'grid', gap: 2 }}>
      <Typography component="h1" sx={{ fontWeight: 800, fontSize: '1.8rem', color: brand.navy }}>
        {profile.hostel?.name || 'Community'}
      </Typography>
      {error && <Typography color="error">{error}</Typography>}

      {(role === ROLES.SEEKER || isOperator) && (
        <Box sx={card}>
          <Typography fontWeight={800} sx={{ color: brand.navy }}>Booking requests</Typography>
          {bookings.length === 0 && <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>None yet.</Typography>}
          {bookings.map((row) => (
            <Row
              key={row.id}
              title={row.listing_name || `Booking ${row.code || row.id}`}
              meta={`${row.status}${row.room_type ? ` · ${row.room_type}` : ''}${row.amount_payable != null ? ` · ${formatCurrency(row.amount_payable)}` : ''}`}
            >
              <Button component={RouterLink} to={`/bookings/${row.id}`} size="small">Open</Button>
              {role === ROLES.SEEKER && CANCELABLE.includes(row.status) && (
                <Button size="small" disabled={busy === `c-${row.id}`} onClick={() => run(`c-${row.id}`, () => api.post(`/bookings/${row.id}/cancel`), 'Request cancelled')}>
                  Cancel
                </Button>
              )}
              {isOperator && ['requested', 'held', 'awaiting_approval'].includes(row.status) && (
                <>
                  <Button size="small" variant="contained" disabled={busy === `y-${row.id}`} onClick={() => run(`y-${row.id}`, () => api.post(`/bookings/${row.id}/confirm`), 'Booking confirmed')}>
                    Confirm
                  </Button>
                  <Button size="small" disabled={busy === `n-${row.id}`} onClick={() => run(`n-${row.id}`, () => api.post(`/bookings/${row.id}/reject`, { reason: 'Declined from community' }), 'Booking declined')}>
                    Decline
                  </Button>
                </>
              )}
            </Row>
          ))}
          {role === ROLES.SEEKER && (
            <Button component={RouterLink} to="/search" size="small" sx={{ mt: 1 }}>Find a room</Button>
          )}
          {isOperator && (
            <Button component={RouterLink} to="/booking-requests" size="small" sx={{ mt: 1 }}>Open booking inbox</Button>
          )}
        </Box>
      )}

      {role === ROLES.SEEKER && (
        <Box sx={card}>
          <Typography fontWeight={800} sx={{ color: brand.navy }}>Visits</Typography>
          {visits.length === 0 && <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>No visits requested.</Typography>}
          {visits.map((row) => (
            <Row key={row.id} title={row.name || 'Visit'} meta={`${row.status}${row.starts_at ? ` · ${row.starts_at}` : ''}`}>
              {['requested', 'confirmed'].includes(row.status) && (
                <Button size="small" disabled={busy === `v-${row.id}`} onClick={() => run(`v-${row.id}`, () => api.delete(`/visits/${row.id}`), 'Visit cancelled')}>
                  Cancel
                </Button>
              )}
            </Row>
          ))}
          <Button component={RouterLink} to="/account/saved" size="small" sx={{ mt: 1 }}>Saved rooms</Button>
        </Box>
      )}

      {role === ROLES.TENANT && (
        <>
          <Box sx={card}>
            <Typography fontWeight={800} sx={{ color: brand.navy }}>My stay</Typography>
            <Typography sx={{ mt: 1 }}>
              {profile.hostel?.name || 'No hostel on your profile'}
              {profile.room?.room_number ? ` · Room ${profile.room.room_number}` : ''}
            </Typography>
            <Typography sx={{ mt: 0.5 }}>
              {dueAmount > 0 ? `${formatCurrency(dueAmount)} due` : 'No rent due'}
            </Typography>
            {dueAmount > 0 && rentDue?.id && (
              <Box sx={{ mt: 1.5 }}>
                <PayRentButton invoiceId={rentDue.id} amount={dueAmount} onPaid={load} label={`Pay ${formatCurrency(dueAmount)}`} />
              </Box>
            )}
            <Button component={RouterLink} to="/rent" size="small" sx={{ mt: 1 }}>Rent history</Button>
          </Box>

          <Box sx={card}>
            <Typography fontWeight={800} sx={{ color: brand.navy, mb: 1 }}>Raise a request</Typography>
            <Box sx={{ display: 'grid', gap: 1 }}>
              <TextField select label="Category" value={requestCategory} onChange={(e) => setRequestCategory(e.target.value)} size="small">
                {COMPLAINT_CATEGORIES.map((row) => <MenuItem key={row.value} value={row.value}>{row.label}</MenuItem>)}
              </TextField>
              <TextField label="What needs attention" value={requestText} onChange={(e) => setRequestText(e.target.value)} multiline minRows={2} />
              <Button
                variant="contained"
                disabled={busy === 'request' || !requestText.trim()}
                onClick={() => run('request', async () => {
                  const label = COMPLAINT_CATEGORIES.find((row) => row.value === requestCategory)?.label || 'Request';
                  await api.post('/complaints', { title: label, category: requestCategory, description: requestText.trim(), priority: 'medium' });
                  setRequestText('');
                }, 'Request sent')}
              >
                Send request
              </Button>
            </Box>
            {complaints.map((row) => (
              <Row key={row.id} title={row.title || row.category} meta={row.status} />
            ))}
          </Box>

          <Box sx={card}>
            <Typography fontWeight={800} sx={{ color: brand.navy, mb: 1 }}>Register a guest</Typography>
            <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
              <TextField label="Name" value={guest.name} onChange={(e) => setGuest({ ...guest, name: e.target.value })} size="small" />
              <TextField label="Phone" value={guest.phone} onChange={(e) => setGuest({ ...guest, phone: tenDigits(e.target.value) })} inputProps={phoneInputProps} helperText="10 digits" size="small" />
              <TextField select label="ID type" value={guest.id_proof_type} onChange={(e) => setGuest({ ...guest, id_proof_type: e.target.value })} size="small">
                {['aadhar', 'pan', 'passport', 'driving_license', 'voter_id', 'other'].map((value) => (
                  <MenuItem key={value} value={value}>{value}</MenuItem>
                ))}
              </TextField>
              <TextField label="ID number" value={guest.id_proof_number} onChange={(e) => setGuest({ ...guest, id_proof_number: e.target.value })} size="small" />
              <TextField label="Purpose" value={guest.purpose} onChange={(e) => setGuest({ ...guest, purpose: e.target.value })} size="small" sx={{ gridColumn: { sm: '1 / -1' } }} />
            </Box>
            <Button
              variant="contained"
              sx={{ mt: 1 }}
              disabled={busy === 'guest' || !guest.name.trim() || !guest.phone.trim() || !guest.id_proof_number.trim() || !guest.purpose.trim()}
              onClick={() => run('guest', async () => {
                await api.post('/visitors', guest);
                setGuest({ name: '', phone: '', id_proof_type: 'aadhar', id_proof_number: '', purpose: '' });
              }, 'Guest registered')}
            >
              Register guest
            </Button>
            {visitors.map((row) => (
              <Row key={row.id} title={row.name} meta={`${row.status || 'pending'}${row.purpose ? ` · ${row.purpose}` : ''}`} />
            ))}
          </Box>

          <Box sx={card}>
            <Typography fontWeight={800} sx={{ color: brand.navy }}>Notices</Typography>
            {notices.length === 0 && <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>No notices.</Typography>}
            {notices.map((row) => (
              <Row key={row.id} title={row.title} meta={row.content} />
            ))}
          </Box>
        </>
      )}

      {role === ROLES.STAFF && (
        <Box sx={card}>
          <Typography fontWeight={800} sx={{ color: brand.navy }}>Requests and notices</Typography>
          {complaints.map((row) => <Row key={row.id} title={row.title || row.category} meta={row.status} />)}
          {notices.map((row) => <Row key={`n-${row.id}`} title={row.title} meta={row.content} />)}
          <Button component={RouterLink} to="/complaints" size="small" sx={{ mt: 1 }}>Open requests</Button>
        </Box>
      )}

      {role === ROLES.OWNER && (
        <Button component={RouterLink} to="/hostels/new" variant="outlined">List a PG</Button>
      )}
    </Box>
  );
};

export default CommunityPage;
