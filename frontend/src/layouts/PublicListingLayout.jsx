/**
 * Guest listing chrome — no ERP drawer. Same brand colours as the operator app.
 */
import { useState } from 'react';
import { Link as RouterLink, useLocation, useNavigate } from 'react-router-dom';
import PageOutlet from '../components/layout/PageOutlet';
import { useDispatch } from 'react-redux';
import { AppBar, Box, Button, IconButton, ThemeProvider, Toolbar, Typography, alpha } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import FavoriteBorderIcon from '@mui/icons-material/FavoriteBorder';
import { brand, createAppTheme } from '../styles/theme';
import BrandLockup from '../components/common/BrandLockup';
import NotificationBell from '../components/notifications/NotificationBell';
import useAuth from '../hooks/useAuth';
import { getDashboardPath } from '../utils/constants';
import InstallAppBanner from '../components/pwa/InstallAppBanner';
import { WishlistProvider } from '../hooks/WishlistContext';
import { enterDemoRole } from '../utils/demoSession';
import { openLegalChoice } from '../utils/legalConsent';

const GUEST_BG = brand.cream;
const publicTheme = createAppTheme('light');
const CONTENT_MAX = 1280;

const PublicListingLayout = () => {
  const { isAuthenticated, user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const isDemoPage = location.pathname === '/demo' || location.pathname.startsWith('/demo/');
  const [openingErp, setOpeningErp] = useState(false);
  const isSeeker = user?.role === 'seeker';
  const homeTo = '/';
  const isSearch = location.pathname === '/'
    || location.pathname === '/demo'
    || location.pathname.startsWith('/demo/')
    || location.pathname === '/search'
    || location.pathname === '/map'
    || location.pathname === '/listings'
    || location.pathname.startsWith('/pg/');
  const navLink = (path) => location.pathname === path;
  const isSavedPage = location.pathname === '/account/saved';

  return (
    <ThemeProvider theme={publicTheme}>
    <WishlistProvider>
      <Box
        sx={{
          minHeight: '100dvh',
          display: 'flex',
          flexDirection: 'column',
          bgcolor: `${GUEST_BG} !important`,
          color: brand.ink,
        }}
        data-public-shell="1"
      >
        <AppBar
          position="sticky"
          elevation={0}
          sx={{
            bgcolor: brand.navy,
            color: brand.cream,
            pt: 'env(safe-area-inset-top)',
            borderBottom: `1px solid ${brand.borderOnDark}`,
          }}
        >
          <Toolbar sx={{ gap: { xs: 0.25, sm: 1 }, minHeight: 64, px: { xs: 1, md: 3 }, maxWidth: CONTENT_MAX, width: '100%', mx: 'auto' }}>
            <Box
              component={RouterLink}
              to={homeTo}
              aria-label="Vita Stay"
              sx={{ display: 'flex', alignItems: 'center', color: brand.cream, textDecoration: 'none', minWidth: 0 }}
            >
              <BrandLockup />
            </Box>
            <Box sx={{ flex: 1, display: { xs: 'none', md: 'flex' }, justifyContent: 'center', gap: 0.5 }}>
              {[
                ['Find rooms', '/search'],
                ['Map', '/map'],
                ['Saved', '/account/saved'],
                ['Community', '/community'],
              ].map(([label, path]) => (
                <Button
                  key={path}
                  component={RouterLink}
                  to={path}
                  color="inherit"
                  size="small"
                  sx={{ fontWeight: 700, bgcolor: navLink(path) ? alpha('#fff', 0.12) : 'transparent' }}
                >
                  {label}
                </Button>
              ))}
            </Box>
            <Box sx={{ flex: { xs: 1, md: 0 } }} />
            {isDemoPage ? (
              <Button
                variant="contained"
                size="small"
                disabled={openingErp}
                onClick={async () => {
                  setOpeningErp(true);
                  try {
                    await enterDemoRole('owner', { dispatch, navigate });
                  } catch {
                    setOpeningErp(false);
                  }
                }}
                sx={{ fontWeight: 800, minHeight: { xs: 44, md: 36 }, px: 1.75 }}
              >
                {openingErp ? 'Opening…' : 'Open ERP'}
              </Button>
            ) : (
            <>
            <IconButton component={RouterLink} to="/search" color="inherit" aria-label="Search PGs" sx={{ display: { xs: 'inline-flex', md: 'none' } }}>
              <SearchIcon />
            </IconButton>
            {isSeeker && (
              <IconButton
                component={RouterLink}
                to="/account/saved"
                color="inherit"
                aria-label="My saved"
                sx={{ bgcolor: isSavedPage ? alpha('#fff', 0.12) : 'transparent' }}
              >
                <FavoriteBorderIcon />
              </IconButton>
            )}
            {isSeeker && <NotificationBell iconColor={brand.cream} />}
            {isAuthenticated ? (
              <Button component={RouterLink} to={getDashboardPath(user?.role)} color="inherit" variant="outlined" size="small">
                {isSeeker ? 'Account' : 'Open the app'}
              </Button>
            ) : (
              <>
                <Button component={RouterLink} to="/account/login" color="inherit" size="small" sx={{ display: 'inline-flex', fontWeight: 700, whiteSpace: 'nowrap' }}>
                  Sign in
                </Button>
                <Button component={RouterLink} to="/search" size="small" variant="contained" sx={{ display: { xs: 'none', sm: 'inline-flex' }, fontWeight: 700, whiteSpace: 'nowrap' }}>
                  Find a room
                </Button>
                <Button component={RouterLink} to="/auth/login" color="inherit" variant="outlined" size="small" sx={{ display: { xs: 'inline-flex', md: 'none' }, fontWeight: 700, whiteSpace: 'nowrap', borderColor: 'rgba(255,255,255,0.4)' }}>
                  PG login
                </Button>
              </>
            )}
            </>
            )}
          </Toolbar>
        </AppBar>
        <Box
          component="main"
          sx={{
            flex: 1,
            width: '100%',
            ...(isSearch
              ? { pb: 'calc(16px + env(safe-area-inset-bottom))' }
              : {
                maxWidth: CONTENT_MAX,
                mx: 'auto',
                px: { xs: 2, md: 3 },
                py: { xs: 2.5, md: 3.5 },
                pb: 'calc(24px + env(safe-area-inset-bottom))',
              }),
          }}
        >
          {!isSearch && <InstallAppBanner />}
          <PageOutlet />
        </Box>

        <Box component="footer" sx={{ bgcolor: brand.navy, color: brand.cream, mt: 'auto' }}>
          <Box
            sx={{
              maxWidth: CONTENT_MAX,
              mx: 'auto',
              px: { xs: 2, md: 3 },
              py: 4,
              pb: 'calc(24px + env(safe-area-inset-bottom))',
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', md: '1.4fr 1fr 1fr 1fr' },
              gap: 3,
            }}
          >
            <Box>
              <Typography sx={{ fontFamily: '"Syne", "DM Sans", sans-serif', fontWeight: 800, fontSize: '1.25rem' }}>Vita Stay</Typography>
              <Typography sx={{ mt: 1, maxWidth: 280, color: alpha(brand.cream, 0.78), lineHeight: 1.5 }}>
                PG and hostel rooms, with the price and the free beds on the listing.
              </Typography>
              <Typography
                component="a"
                href="https://commons.wikimedia.org/"
                sx={{ display: 'flex', alignItems: 'center', minHeight: { xs: 44, md: 0 }, mt: { xs: 0.5, md: 2 }, color: alpha(brand.cream, 0.55), fontSize: '0.75rem', textDecoration: 'none', '&:hover': { color: brand.cream } }}
              >
                Photographs via Wikimedia Commons
              </Typography>
            </Box>
            {[
              ['Rooms', [['Find rooms', '/search'], ['Map', '/map'], ['Saved rooms', '/account/saved'], ['Download app', '/download']]],
              ['Residents', [['Community', '/community'], ['About', '/about'], ['Privacy', '/legal/privacy'], ['Vita Eye privacy', '/legal/vita-eye'], ['Terms', '/legal/terms'], ['Cookies', '/legal/cookies']]],
              ['Owners', [['List a PG', user?.role === 'owner' ? '/hostels/new' : '/auth/login']]],
            ].map(([title, links]) => (
              <Box key={title}>
                <Typography sx={{ fontWeight: 700, mb: 1 }}>{title}</Typography>
                {links.map(([label, to]) => (
                  <Typography key={label} component={RouterLink} to={to} sx={{ display: 'flex', alignItems: 'center', minHeight: { xs: 44, md: 0 }, color: alpha(brand.cream, 0.78), textDecoration: 'none', py: 0.4, '&:hover': { color: brand.cream } }}>
                    {label}
                  </Typography>
                ))}
              </Box>
            ))}
          </Box>
          <Box sx={{ maxWidth: CONTENT_MAX, mx: 'auto', px: { xs: 2, md: 3 }, pb: 'calc(20px + env(safe-area-inset-bottom))' }}>
            <Typography
              component="button"
              type="button"
              onClick={openLegalChoice}
              sx={{
                p: 0,
                minHeight: { xs: 44, md: 0 },
                border: 0,
                bgcolor: 'transparent',
                color: alpha(brand.cream, 0.78),
                font: 'inherit',
                fontSize: '0.875rem',
                cursor: 'pointer',
                textAlign: 'left',
                '&:hover': { color: brand.cream },
              }}
            >
              Privacy choices
            </Typography>
          </Box>
        </Box>
      </Box>
    </WishlistProvider>
    </ThemeProvider>
  );
};

export default PublicListingLayout;
