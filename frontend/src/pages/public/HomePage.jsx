/**
 * Public home. One screen for the search, then the live listing, then the booking path.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { Box, Button, TextField, Typography, alpha } from '@mui/material';
import api, { extractData } from '../../services/api';
import { formatCurrency, getMediaUrl } from '../../utils/constants';
import { brand } from '../../styles/theme';
import { demoImage, useStandIn } from '../../utils/demoImages';
import SaveListingButton from '../../components/public/SaveListingButton';

const WRAP = 1120;
const HOME_CARDS = 9;

const HomePage = () => {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);

  useEffect(() => {
    document.title = 'PG and hostel rooms · Vita Stay';
    let cancelled = false;
    api.get('/public/listings', { params: { page: 1, limit: 10 } })
      .then(({ data }) => {
        if (cancelled) return;
        const payload = extractData(data) || {};
        setItems(payload.items || []);
        setTotal(data.pagination?.total || (payload.items || []).length);
      })
      .catch(() => { if (!cancelled) setItems([]); });
    return () => { cancelled = true; };
  }, []);

  const fromRent = useMemo(() => {
    const rents = items.map((row) => Number(row.monthly_rent)).filter((n) => Number.isFinite(n) && n > 0);
    return rents.length ? Math.min(...rents) : null;
  }, [items]);
  const beds = useMemo(
    () => items.reduce((sum, row) => sum + (Number(row.beds_available) || 0), 0),
    [items],
  );

  const fact = fromRent != null
    ? `From ${formatCurrency(fromRent)} a month. ${beds} ${beds === 1 ? 'bed' : 'beds'} free.`
    : 'Published rooms show a price and the beds that are free.';

  return (
    <Box>
      <Box
        component="section"
        sx={{
          position: 'relative',
          overflow: 'hidden',
          color: brand.cream,
          px: { xs: 2, md: 3 },
          py: { xs: 6, md: 9 },
        }}
      >
        <Box aria-hidden sx={{ position: 'absolute', inset: 0, bgcolor: brand.navy }}>
          <Box
            component="img"
            src="/images/demo/exterior-1.jpg"
            alt=""
            sx={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: '72% center', display: 'block' }}
          />
          <Box
            sx={{
              position: 'absolute',
              inset: 0,
              background: `linear-gradient(90deg, ${brand.navy} 0%, ${alpha(brand.navy, 0.92)} 28%, ${alpha(brand.navy, 0.55)} 58%, ${alpha(brand.navy, 0.28)} 100%)`,
            }}
          />
        </Box>
        <Box sx={{ position: 'relative', zIndex: 1, maxWidth: WRAP, width: '100%', mx: 'auto' }}>
          <Box sx={{ maxWidth: 640 }}>
          <Typography
            component="h1"
            sx={{
              fontFamily: '"Syne", "DM Sans", sans-serif',
              fontWeight: 800,
              fontSize: { xs: '2.4rem', md: '3.5rem' },
              letterSpacing: '-0.03em',
              lineHeight: 0.96,
              maxWidth: 820,
            }}
          >
            PG and hostel rooms
          </Typography>
          <Typography sx={{ mt: 2, maxWidth: 520, fontSize: '1.05rem', lineHeight: 1.5 }}>
            {fact} Search an area, compare sharing and food, and request a bed. The PG confirms it.
          </Typography>
          <Box
            component="form"
            onSubmit={(event) => {
              event.preventDefault();
              const q = query.trim();
              navigate(q ? `/search?q=${encodeURIComponent(q)}` : '/search');
            }}
            sx={{ mt: 4, display: 'flex', gap: 1, maxWidth: 640, flexDirection: { xs: 'column', sm: 'row' } }}
          >
            <TextField
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="City, area, or PG name"
              fullWidth
              aria-label="City, area, or PG name"
              sx={{
                bgcolor: brand.cream,
                borderRadius: '10px',
                '& input': { color: brand.ink, WebkitTextFillColor: brand.ink, py: 1.4 },
              }}
            />
            <Button type="submit" variant="contained" size="large" sx={{ px: 3, minHeight: 48, whiteSpace: 'nowrap', flexShrink: 0 }}>
              Find a room
            </Button>
          </Box>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, mt: 2.5 }}>
            {[
              ['Boys', '/search?gender=male'],
              ['Girls', '/search?gender=female'],
              ['Co-living', '/search?gender=unisex'],
              ['With food', '/search?food=1'],
              ['Map', '/map'],
            ].map(([label, to]) => (
              <Typography
                key={label}
                component={RouterLink}
                to={to}
                sx={{ color: brand.cream, fontWeight: 700, textDecoration: 'none', borderBottom: `1px solid ${alpha(brand.cream, 0.35)}`, '&:hover': { borderColor: brand.parrot } }}
              >
                {label}
              </Typography>
            ))}
          </Box>
          </Box>
        </Box>
      </Box>

      <Box component="section" sx={{ px: { xs: 2, md: 3 }, py: { xs: 5, md: 7 } }}>
        <Box sx={{ maxWidth: WRAP, mx: 'auto' }}>
          <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 2, mb: 3, flexWrap: 'wrap' }}>
            <Typography component="h2" sx={{ fontFamily: '"Syne", "DM Sans", sans-serif', fontWeight: 800, fontSize: { xs: '1.6rem', md: '2rem' }, letterSpacing: '-0.03em', color: brand.navy }}>
              {total === 1 ? '1 room listing' : `${total} room listings`}
            </Typography>
            {total > items.length && (
              <Typography
                component={RouterLink}
                to="/search"
                sx={{ fontWeight: 700, color: brand.greenText, textDecoration: 'none', '&:hover': { textDecoration: 'underline' } }}
              >
                See all {total}
              </Typography>
            )}
          </Box>
          {items.length === 0 && (
            <Typography sx={{ color: alpha(brand.navy, 0.72) }}>No public listing yet. Search still opens the full list.</Typography>
          )}
          <Box sx={{ display: 'grid', gap: { xs: 2, md: 3 }, gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))', md: 'repeat(3, minmax(0, 1fr))' } }}>
            {items.slice(0, HOME_CARDS).map((item, index) => {
              const to = `/listings/${encodeURIComponent(item.code || item.id)}`;
              const cover = getMediaUrl(item.cover_thumb_url || item.cover_url);
              const bedsFree = Number(item.beds_available) || 0;
              const meta = [
                bedsFree > 0 ? `${bedsFree} beds free` : null,
                item.monthly_rent != null ? `${formatCurrency(item.monthly_rent)} a month` : null,
              ].filter(Boolean).join(' · ');
              return (
                <Box
                  key={item.id}
                  sx={{
                    display: 'flex',
                    flexDirection: 'column',
                    bgcolor: '#fff',
                    borderRadius: '14px',
                    overflow: 'hidden',
                    border: `1px solid ${alpha(brand.navy, 0.08)}`,
                    boxShadow: '0 1px 2px rgba(11, 29, 58, 0.04)',
                    transition: 'transform 160ms ease, box-shadow 160ms ease',
                    '&:hover': { transform: 'translateY(-2px)', boxShadow: '0 10px 24px rgba(11, 29, 58, 0.08)' },
                    '& img': { transition: 'transform 400ms ease' },
                    '&:hover img': { transform: 'scale(1.03)' },
                  }}
                >
                  <Box component={RouterLink} to={to} sx={{ display: 'block', overflow: 'hidden', bgcolor: brand.navy, aspectRatio: '16 / 10' }}>
                    <Box
                      component="img"
                      src={cover || demoImage('room', index + 1)}
                      alt=""
                      loading="lazy"
                      data-source="stand-in"
                      data-subject="room"
                      onError={(event) => useStandIn(event, 'room', index + 1)}
                      sx={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                    />
                  </Box>
                  <Box sx={{ p: 2, display: 'flex', flexDirection: 'column', flex: 1 }}>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 1 }}>
                      <Typography component={RouterLink} to={to} sx={{ fontFamily: '"Syne", "DM Sans", sans-serif', fontWeight: 800, fontSize: '1.1rem', lineHeight: 1.25, color: brand.navy, textDecoration: 'none' }}>
                        {item.name}
                      </Typography>
                      <Box sx={{ mt: -0.75, mr: -0.75 }}>
                        <SaveListingButton hostelId={item.id} code={item.code} />
                      </Box>
                    </Box>
                    <Typography sx={{ mt: 0.5, fontSize: '0.92rem', color: alpha(brand.navy, 0.72) }}>
                      {[item.area, item.city].filter(Boolean).join(', ')}
                    </Typography>
                    <Box sx={{ mt: 'auto', pt: 2, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                      <Typography sx={{ fontWeight: 800, color: brand.navy, fontSize: '0.95rem' }}>
                        {meta || 'Ask the PG for rent'}
                      </Typography>
                      <Button component={RouterLink} to={to} variant="outlined" size="small" sx={{ flexShrink: 0 }}>
                        See room
                      </Button>
                    </Box>
                  </Box>
                </Box>
              );
            })}
          </Box>
        </Box>
      </Box>

      <Box component="section" sx={{ px: { xs: 2, md: 3 }, pb: { xs: 5, md: 7 } }}>
        <Box
          sx={{
            maxWidth: WRAP,
            mx: 'auto',
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', md: '1fr 1fr 1fr' },
            gap: 3,
            pt: 1,
            borderTop: `1px solid ${alpha(brand.navy, 0.12)}`,
          }}
        >
          {[
            ['Find a room', 'Filter by city, who can stay, food, and budget.', '/search'],
            ['Request a bed', 'The hold waits for the PG to confirm. Track it in your account.', '/community'],
            ['Pay the stay', 'Residents pay rent, register guests, and read notices in the app.', '/community'],
          ].map(([title, body, to]) => (
            <Box key={title} component={RouterLink} to={to} sx={{ textDecoration: 'none', color: 'inherit', pt: 3 }}>
              <Typography sx={{ fontFamily: '"Syne", "DM Sans", sans-serif', fontWeight: 800, fontSize: '1.25rem', color: brand.navy }}>{title}</Typography>
              <Typography sx={{ mt: 1, color: alpha(brand.navy, 0.72), lineHeight: 1.5, maxWidth: 360 }}>{body}</Typography>
            </Box>
          ))}
        </Box>
      </Box>
    </Box>
  );
};

export default HomePage;
