/**
 * First visit: accept or reject the terms, privacy policy, and cookie notice.
 * shortcut: the choice stays on this device. Reject does not remove the sign-in cookie, which is required to open private files.
 */
import { useEffect, useState } from 'react';
import { Link as RouterLink, useLocation } from 'react-router-dom';
import { Box, Button, Typography, alpha } from '@mui/material';
import { brand } from '../../styles/theme';
import { openLegalChoice, readLegalChoice, saveLegalChoice } from '../../utils/legalConsent';

const TermsConsent = () => {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(() => readLegalChoice() == null);

  useEffect(() => {
    const sync = () => setOpen(readLegalChoice() == null);
    const force = () => setOpen(true);
    window.addEventListener('vitastay-legal', sync);
    window.addEventListener('vitastay-legal-open', force);
    return () => {
      window.removeEventListener('vitastay-legal', sync);
      window.removeEventListener('vitastay-legal-open', force);
    };
  }, []);

  if (!open || pathname.startsWith('/auth')) return null;

  const choose = (value) => {
    saveLegalChoice(value);
    setOpen(false);
  };

  return (
    <Box
      role="dialog"
      aria-label="Terms and cookies"
      sx={{
        position: 'fixed',
        left: 0,
        right: 0,
        bottom: 0,
        // Above the desk's bottom tab bar (1200), which used to cover Accept and Reject on phones.
        zIndex: 1250,
        px: { xs: 1.5, md: 3 },
        pb: 'calc(12px + env(safe-area-inset-bottom))',
        pt: 1.5,
        pointerEvents: 'none',
      }}
    >
      <Box
        sx={{
          pointerEvents: 'auto',
          maxWidth: 880,
          mx: 'auto',
          p: { xs: 2, sm: 2.5 },
          borderRadius: 2.5,
          bgcolor: '#fff',
          color: brand.ink,
          border: `1px solid ${alpha(brand.navy, 0.12)}`,
          boxShadow: `0 12px 40px ${alpha(brand.navy, 0.18)}`,
        }}
      >
        <Typography fontWeight={800} sx={{ color: brand.navy, mb: 0.75 }}>
          Terms, privacy, and cookies
        </Typography>
        <Typography variant="body2" sx={{ lineHeight: 1.55, mb: 1.5 }}>
          Vita Stay uses a sign-in cookie and, if you agree, saves choices such as theme and a commute address on this device. Read the{' '}
          <Typography component={RouterLink} to="/legal/terms" sx={{ color: brand.greenText, fontWeight: 700 }}>terms</Typography>,{' '}
          <Typography component={RouterLink} to="/legal/privacy" sx={{ color: brand.greenText, fontWeight: 700 }}>privacy policy</Typography>, and{' '}
          <Typography component={RouterLink} to="/legal/cookies" sx={{ color: brand.greenText, fontWeight: 700 }}>cookie policy</Typography>
          {' '}before you continue. This choice is stored in the browser and in the installed app.
        </Typography>
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          <Button variant="contained" onClick={() => choose('accepted')}>Accept</Button>
          <Button variant="outlined" onClick={() => choose('rejected')}>Reject</Button>
        </Box>
      </Box>
    </Box>
  );
};

export { openLegalChoice };
export default TermsConsent;
