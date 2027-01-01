import { useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Alert, Box, Typography } from '@mui/material';
import api, { extractData, getErrorMessage } from '../../services/api';
import { formatCurrency } from '../../utils/constants';

const tiles = [
  ['dues', 'Dues', '/rent', true],
  ['vacantBeds', 'Vacant beds', '/rooms', false],
  ['openComplaints', 'Room issues', '/maintenance', false],
  ['bookingRequests', 'Requests', '/booking-requests', false],
];

const OwnerToday = () => {
  const [home, setHome] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/dashboard/owner/home')
      .then(({ data }) => setHome(extractData(data)))
      .catch((err) => setError(getErrorMessage(err)));
  }, []);

  if (error) return <Typography color="error">{error}</Typography>;
  if (!home) return <Typography>Loading</Typography>;

  return (
    <Box sx={{ display: 'grid', gap: 1.5, maxWidth: 720 }}>
      <Typography variant="h5" fontWeight={700}>Today</Typography>
      {home.unavailable?.length > 0 && (
        <Alert severity="warning">
          Could not read the numbers for {home.unavailable.join(', ')}. The totals here leave it out. Please refresh in a minute.
        </Alert>
      )}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', sm: 'repeat(4, 1fr)' }, gap: 1.5 }}>
        {tiles.map(([key, label, to, isMoney]) => (
          <Box
            key={key}
            component={RouterLink}
            to={to}
            sx={{
              minHeight: 96,
              p: 2,
              borderRadius: 2,
              bgcolor: 'background.paper',
              textDecoration: 'none',
              color: 'inherit',
              border: '1px solid',
              borderColor: 'divider',
            }}
          >
            <Typography variant="h4" fontWeight={800}>
              {isMoney ? formatCurrency(home[key] ?? 0) : (home[key] ?? 0)}
            </Typography>
            <Typography>{label}</Typography>
          </Box>
        ))}
      </Box>
      {(home.properties || []).map((row) => (
        <Box key={row.hostel_id} sx={{ p: 1.5, borderRadius: 2, bgcolor: 'background.paper', border: '1px solid', borderColor: 'divider' }}>
          <Typography fontWeight={700}>{row.name}</Typography>
          <Typography variant="body2">
            {row.occupancy_rate}% full · dues {formatCurrency(row.outstanding)} · {row.open_complaints} {row.open_complaints === 1 ? 'complaint' : 'complaints'}
          </Typography>
        </Box>
      ))}
    </Box>
  );
};

export default OwnerToday;
