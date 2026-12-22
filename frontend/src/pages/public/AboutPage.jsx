import { useEffect } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, Button, Typography } from '@mui/material';
import { brand } from '../../styles/theme';

const blocks = [
  ['Looking for a room', ['Rooms, beds, prices, and what is free', 'Search by area or on the map', 'Boys, girls, and co-living filters', 'Request a bed without browsing behind a login']],
  ['Living in a PG', ['Pay rent and keep receipts', 'Raise requests and see them through', 'Register guests', 'Read notices and give notice']],
  ['Running a PG', ['Publish the listing from the owner app', 'See rooms, tenants, and payments together', 'Confirm booking requests', 'Collect rent and send receipts']],
];

const AboutPage = () => {
  useEffect(() => { document.title = 'About · Vita Stay'; }, []);
  return (
    <Box sx={{ maxWidth: 880, mx: 'auto' }}>
      <Typography component="h1" sx={{ fontWeight: 800, fontSize: { xs: '1.8rem', md: '2.2rem' }, letterSpacing: '-0.03em', color: brand.navy, lineHeight: 1.15 }}>
        Find a bed, then run the stay from the same product
      </Typography>
      <Typography sx={{ mt: 1.5, lineHeight: 1.5, maxWidth: 640 }}>
        Vita Stay shows published PG and hostel rooms with price and free beds. Guests can browse first. Residents and owners use the signed-in app for rent, requests, guests, and notices.
      </Typography>
      <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', mt: 2.5 }}>
        <Button component={RouterLink} to="/search" variant="contained">Find a room</Button>
        <Button component={RouterLink} to="/auth/login" variant="outlined">List your PG</Button>
      </Box>
      <Box sx={{ display: 'grid', gap: 2, mt: 4 }}>
        {blocks.map(([title, lines]) => (
          <Box key={title} sx={{ bgcolor: '#fff', borderRadius: 2, p: 2.5, boxShadow: '0 1px 2px rgba(11, 29, 58, 0.04), 0 8px 20px rgba(11, 29, 58, 0.06)' }}>
            <Typography fontWeight={800} sx={{ color: brand.navy, mb: 1 }}>{title}</Typography>
            <Box component="ul" sx={{ m: 0, pl: 2.25 }}>
              {lines.map((line) => <Typography component="li" key={line} sx={{ lineHeight: 1.5 }}>{line}</Typography>)}
            </Box>
          </Box>
        ))}
      </Box>
    </Box>
  );
};

export default AboutPage;
