import { useEffect } from 'react';
import { Link as RouterLink, useLocation, useNavigate } from 'react-router-dom';
import { Box, Button, Typography } from '@mui/material';
import useAuth from '../../hooks/useAuth';
import { getDashboardPath } from '../../utils/constants';

/** One look for every full-page error: code, title, reason, then where to go next. */
const ErrorView = ({ code, title, reason, detail, onRetry, children, fullScreen = false }) => {
  const { isAuthenticated, user } = useAuth();
  const { key } = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const previous = document.title;
    document.title = `${title} · Vita Stay`;
    // The server answers 200 for every address, so tell search engines not to list this one.
    const robots = document.createElement('meta');
    robots.name = 'robots';
    robots.content = 'noindex';
    document.head.appendChild(robots);
    return () => { document.title = previous; robots.remove(); };
  }, [title]);

  const homeLabel = user?.role === 'seeker' ? 'Go to my account' : 'Go to my dashboard';
  const buttonSx = { borderRadius: 2, textTransform: 'none', fontWeight: 700, px: 3 };

  return (
    <Box
      component={fullScreen ? 'main' : 'section'}
      sx={{ minHeight: fullScreen ? '100dvh' : '70vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', px: 2, py: 4 }}
    >
      {children}
      <Typography sx={{ fontSize: { xs: 88, sm: 128 }, fontWeight: 800, lineHeight: 1, letterSpacing: '-0.04em', color: '#0B1D3A' }}>{code}</Typography>
      <Typography component="h1" sx={{ mt: 1.5, fontSize: { xs: 22, sm: 26 }, fontWeight: 800, color: '#0F172A' }}>{title}</Typography>
      <Typography role="alert" sx={{ mt: 1, maxWidth: 520, color: '#475569', overflowWrap: 'anywhere' }}>{reason}</Typography>
      {detail && <Typography sx={{ mt: 1.5, maxWidth: '100%', fontSize: 13, color: '#64748B', overflowWrap: 'anywhere' }}>{detail}</Typography>}
      <Box sx={{ mt: 3.5, display: 'flex', flexWrap: 'wrap', gap: 1.5, justifyContent: 'center' }}>
        {onRetry && <Button variant="contained" onClick={onRetry} sx={buttonSx}>Try again</Button>}
        <Button component={RouterLink} to={isAuthenticated ? getDashboardPath(user?.role) : '/'} variant={onRetry ? 'outlined' : 'contained'} sx={buttonSx}>
          {isAuthenticated ? homeLabel : 'Go to home page'}
        </Button>
        {/* "default" means this is the first page opened, so there is nothing to go back to. */}
        {key !== 'default' && <Button variant="outlined" onClick={() => navigate(-1)} sx={buttonSx}>Go back</Button>}
        {!isAuthenticated && <Button component={RouterLink} to="/auth/login" variant="outlined" sx={buttonSx}>Sign in</Button>}
      </Box>
    </Box>
  );
};

export default ErrorView;
