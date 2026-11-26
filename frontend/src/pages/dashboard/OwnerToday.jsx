import { useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, Typography } from '@mui/material';
import api, { extractData, getErrorMessage } from '../../services/api';

const tiles = [
  ['dues', 'Dues', '/rent'],
  ['vacantBeds', 'Vacant beds', '/rooms'],
  ['openComplaints', 'Complaints', '/complaints'],
  ['bookingRequests', 'Bookings', '/booking-requests'],
];

const OwnerToday = () => {
  const [home, setHome] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/dashboard/owner/home')
      .then((res) => setHome(extractData(res)))
      .catch((err) => setError(getErrorMessage(err)));
  }, []);

  if (error) return <Typography color="error">{error}</Typography>;
  if (!home) return <Typography>Loading</Typography>;

  return (
    <Box sx={{ display: 'grid', gap: 1.5, maxWidth: 480 }}>
      <Typography variant="h5" fontWeight={700}>Today</Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5 }}>
        {tiles.map(([key, label, to]) => (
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
            <Typography variant="h4" fontWeight={800}>{home[key] ?? 0}</Typography>
            <Typography>{label}</Typography>
          </Box>
        ))}
      </Box>
      {(home.properties || []).map((row) => (
        <Box key={row.hostel_id} sx={{ p: 1.5, borderRadius: 2, bgcolor: 'background.paper' }}>
          <Typography fontWeight={700}>{row.name}</Typography>
          <Typography variant="body2">
            {row.occupancy_rate}% full · dues {row.outstanding} · {row.open_complaints} complaints
          </Typography>
        </Box>
      ))}
    </Box>
  );
};

export default OwnerToday;
