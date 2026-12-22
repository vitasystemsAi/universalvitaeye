import { Outlet, Link as RouterLink } from 'react-router-dom';
import { Box, ThemeProvider, Typography, alpha } from '@mui/material';
import ArrowBackRoundedIcon from '@mui/icons-material/ArrowBackRounded';
import { brand, createAppTheme } from '../styles/theme';
import AtmosphereBackground from '../components/layout/AtmosphereBackground';
import { BrandMark } from '../components/common/BrandLockup';

const lightTheme = createAppTheme('light');

const AuthLayout = () => {
  return (
    <ThemeProvider theme={lightTheme}>
    <Box
      sx={{
        minHeight: '100dvh',
        display: 'grid',
        gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1.1fr) minmax(0, 0.9fr)' },
        position: 'relative',
        overflow: 'hidden',
        bgcolor: brand.navy,
      }}
    >
      <AtmosphereBackground />
      <Box
        component={RouterLink}
        to="/"
        sx={{
          position: 'absolute',
          top: { xs: 16, lg: 28 },
          left: { xs: 16, lg: 28 },
          zIndex: 2,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 0.75,
          color: brand.cream,
          textDecoration: 'none',
          fontFamily: '"DM Sans", sans-serif',
          fontWeight: 600,
          fontSize: '0.95rem',
          lineHeight: 1,
          borderBottom: '1px solid transparent',
          '&:hover': { borderBottomColor: brand.cream },
          '&:focus-visible': { outline: `2px solid ${brand.parrot}`, outlineOffset: 4, borderRadius: '2px' },
        }}
      >
        <ArrowBackRoundedIcon sx={{ fontSize: 18 }} />
        Main page
      </Box>

      <Box
        component="aside"
        sx={{
          position: 'relative',
          zIndex: 1,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          alignItems: 'center',
          textAlign: 'center',
          px: { xs: 3, sm: 5, lg: 6 },
          pt: { xs: 4, lg: 6 },
          pb: { xs: 3, lg: 4 },
          minHeight: { xs: 'auto', lg: '100vh' },
          color: brand.cream,
        }}
      >
        <Box
          sx={{
            flex: 1,
            width: '100%',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            py: { xs: 2, lg: 0 },
            gap: 3,
          }}
        >
          <BrandMark height={72} />

          <Typography
            component="h1"
            sx={{
              fontFamily: '"Syne", sans-serif',
              fontWeight: 800,
              fontSize: { xs: '3rem', sm: '4rem', lg: '5rem' },
              letterSpacing: '-0.03em',
              lineHeight: 0.92,
              m: 0,
            }}
          >
            VITA
            <Box component="span" sx={{ display: 'block', color: brand.parrot }}>
              STAY
            </Box>
          </Typography>

          <Typography
            sx={{
              fontFamily: '"DM Sans", sans-serif',
              fontSize: { xs: '1.05rem', sm: '1.15rem', lg: '1.3rem' },
              fontWeight: 400,
              fontStyle: 'italic',
              lineHeight: 1.5,
              color: brand.cream,
              maxWidth: { xs: 340, lg: 440 },
              px: 1,
              m: 0,
            }}
          >
            Intelligent infrastructure for modern living — every room, resident,
            and rupee syncing in real time.
          </Typography>
        </Box>

        <Box
          data-surface="elevated"
          sx={{
            mt: { xs: 3, lg: 0 },
            px: 2,
            py: 1,
            borderRadius: 2,
            bgcolor: brand.elevated,
            border: `1px solid ${brand.borderOnDark}`,
          }}
        >
          <Typography
            sx={{
              fontFamily: '"DM Sans", sans-serif',
              fontSize: '0.75rem',
              fontWeight: 600,
              letterSpacing: '0.06em',
              textTransform: 'uppercase',
              textAlign: 'center',
              color: brand.cream,
            }}
          >
            Powered by Vita Systems Pvt Ltd
          </Typography>
        </Box>
      </Box>

      <Box
        sx={{
          position: 'relative',
          zIndex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          px: { xs: 2, sm: 4, lg: 6 },
          py: { xs: 3, lg: 6 },
        }}
      >
        <Box
          data-surface="cream"
          sx={{
            width: '100%',
            maxWidth: 420,
            bgcolor: brand.cream,
            color: brand.ink,
            borderRadius: 3,
            p: { xs: 3, sm: 4 },
            boxShadow: `0 8px 24px ${alpha(brand.navy, 0.28)}`,
          }}
        >
          <Outlet />
        </Box>
      </Box>
    </Box>
    </ThemeProvider>
  );
};

export default AuthLayout;
