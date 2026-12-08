import { useEffect, useRef, useState } from 'react';
import { Box, Typography } from '@mui/material';
import api, { extractData } from '../../services/api';

const roomOf = (label) => String(label || '').replace(/^Room\s+/i, '').trim() || '—';

const lineFor = (log) => {
  const time = new Date(log.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return `${roomOf(log.room_or_designation)}:${log.name}:${time}`;
};

const ReaderActivityBanner = () => {
  const [items, setItems] = useState([]);
  const lastId = useRef(null);

  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      try {
        const { data } = await api.get('/gate/face-logs');
        const logs = extractData(data)?.logs || [];
        if (cancelled || !logs.length) return;
        const latest = logs[0];
        if (lastId.current === null) {
          lastId.current = latest.id;
          return;
        }
        if (latest.id <= lastId.current) return;
        const fresh = logs.filter((log) => log.id > lastId.current).reverse();
        lastId.current = latest.id;
        const stamped = fresh.map((log) => ({
          id: log.id,
          restricted: Boolean(log.restricted),
          line: lineFor(log),
          expires: Date.now() + 8000,
        }));
        setItems((prev) => [...stamped, ...prev].slice(0, 4));
      } catch {
        // polling continues on the next tick
      }
    };
    tick();
    const timer = setInterval(tick, 5000);
    const sweep = setInterval(() => {
      setItems((prev) => prev.filter((item) => item.expires > Date.now()));
    }, 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
      clearInterval(sweep);
    };
  }, []);

  if (!items.length) return null;

  return (
    <Box sx={{ position: 'fixed', right: 16, bottom: 16, zIndex: 1400, display: 'flex', flexDirection: 'column', gap: 1, width: 280 }}>
      {items.map((item) => (
        <Box
          key={item.id}
          sx={{
            px: 1.5,
            py: 1.1,
            borderRadius: 2,
            bgcolor: item.restricted ? '#9B1C1C' : '#0B1D3A',
            color: '#fff',
            boxShadow: '0 8px 24px rgba(11,29,58,0.28)',
          }}
        >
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
