import { useEffect, useRef, useState } from 'react';
import { Box, IconButton, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import api, { extractData } from '../../services/api';

const roomOf = (label) => String(label || '').replace(/^Room\s+/i, '').trim() || '—';

const lineFor = (log) => {
  const time = new Date(log.created_at).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  });
  return `${roomOf(log.room_or_designation)}:${log.name}:${time}`;
};

const ReaderActivityBanner = () => {
  const [items, setItems] = useState([]);
  const lastId = useRef(null);

  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      try {
        const { data } = await api.get('/gate/reader-activity');
        const logs = extractData(data)?.logs || [];
        if (cancelled || !logs.length) return;
        const source = logs.filter((log) => log.allowed || log.label === 'opened' || log.restricted);
        if (!source.length) return;
        const latest = source[0];
        const fresh = lastId.current === null
          ? source.filter((log) => Date.now() - new Date(log.created_at).getTime() < 10 * 1000).reverse()
          : source.filter((log) => log.id > lastId.current).reverse();
        lastId.current = latest.id;
        if (!fresh.length) return;
        lastId.current = latest.id;
        const stamped = fresh.map((log) => ({
          id: log.id,
          restricted: Boolean(log.restricted),
          line: lineFor(log),
          expires: Date.now() + (log.restricted ? 5000 : 2000),
        }));
        setItems((prev) => [...stamped, ...prev].slice(0, 8));
      } catch {
        // polling continues on the next tick
      }
    };
    tick();
    const timer = setInterval(tick, 5000);
    const sweep = setInterval(() => {
      setItems((prev) => prev.filter((item) => item.expires > Date.now()));
    }, 250);
    return () => {
      cancelled = true;
      clearInterval(timer);
      clearInterval(sweep);
    };
  }, []);

  if (!items.length) return null;

  return (
    <Box sx={{
      position: 'fixed',
      right: { xs: 12, md: 16 },
      bottom: { xs: 'calc(72px + env(safe-area-inset-bottom))', md: 'calc(16px + env(safe-area-inset-bottom))' },
      zIndex: 1400,
      display: 'flex',
      flexDirection: 'column',
      gap: 1,
      width: { xs: 'min(280px, calc(100vw - 24px))', md: 280 },
    }}>
      <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
        <Box
          component="button"
          type="button"
          onClick={() => setItems([])}
          sx={{
            border: 0,
            cursor: 'pointer',
            bgcolor: '#0B1D3A',
            color: '#fff',
            borderRadius: 999,
            px: 1.25,
            py: 0.35,
            fontSize: 12,
            fontWeight: 700,
          }}
        >
          Clear
        </Box>
      </Box>
      {items.map((item) => (
        <Box
          key={item.id}
          sx={{
            position: 'relative',
            pl: 1.5,
            pr: 4,
            py: 1.1,
            borderRadius: 2,
            bgcolor: item.restricted ? '#9B1C1C' : '#0B1D3A',
            color: '#fff',
            boxShadow: '0 8px 24px rgba(11,29,58,0.28)',
          }}
        >
          <IconButton
            size="small"
            aria-label="Close activity"
            onClick={() => setItems((prev) => prev.filter((row) => row.id !== item.id))}
            sx={{ position: 'absolute', top: 4, right: 4, color: '#fff', p: 0.25 }}
          >
            <CloseIcon sx={{ fontSize: 16 }} />
          </IconButton>
          <Typography sx={{ fontSize: 13, fontWeight: 800, lineHeight: 1.2 }}>
            {item.restricted ? 'Restricted Activity' : 'Reader Activity'}
          </Typography>
          <Typography sx={{ fontSize: 12.5, mt: 0.35, lineHeight: 1.35, wordBreak: 'break-word' }}>
            {item.line}
          </Typography>
        </Box>
      ))}
    </Box>
  );
};

export default ReaderActivityBanner;
