import { useEffect, useState } from 'react';
import { Box, Button, Typography } from '@mui/material';

const HIDDEN_KEY = 'vitastay_desktop_site_notice_hidden';

const wasHidden = () => {
  try { return sessionStorage.getItem(HIDDEN_KEY) === '1'; } catch { return false; }
};

/**
 * With "Desktop site" on, a phone browser ignores the page's phone width and lays it out about 980px wide.
 * A page cannot switch that off, so it can only be noticed here. Returns how much the page was shrunk, or 0.
 */
const desktopSiteScale = () => {
  const phoneWidth = Math.min(window.screen.width, window.screen.height);
  const upright = window.innerHeight > window.innerWidth;
  if (!(navigator.maxTouchPoints > 0) || !upright || phoneWidth >= 600) return 0;
  const scale = document.documentElement.clientWidth / phoneWidth;
  return scale > 1.5 ? scale : 0;
};

const DesktopSiteNotice = () => {
  const [hidden, setHidden] = useState(wasHidden);
  const [scale, setScale] = useState(0);

  useEffect(() => {
    const check = () => setScale(desktopSiteScale());
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  if (hidden || !scale) return null;

  const hide = () => {
    try { sessionStorage.setItem(HIDDEN_KEY, '1'); } catch { /* private mode: it hides until the next load */ }
    setHidden(true);
  };
  // Drawn larger by the same amount the browser shrank the page, so it reads at normal phone size.
  const px = (size) => `${Math.round(size * scale)}px`;

  return (
    <Box
      role="status"
      sx={{
        position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: (theme) => theme.zIndex.snackbar,
        display: 'flex', alignItems: 'center', gap: px(12), p: px(14),
        bgcolor: '#0B1D3A', color: '#fff', boxShadow: '0 -4px 20px rgba(0,0,0,0.3)',
      }}
    >
      <Typography sx={{ flex: 1, fontSize: px(14), lineHeight: 1.4 }}>
        <strong>Your browser is showing the computer version.</strong> For the phone version, open the browser menu (⋮) and turn off “Desktop site”.
      </Typography>
      <Button onClick={hide} sx={{ flexShrink: 0, minWidth: px(56), minHeight: px(44), fontSize: px(14), color: '#fff', border: '1px solid rgba(255,255,255,0.5)' }}>
        OK
      </Button>
    </Box>
  );
};

export default DesktopSiteNotice;
