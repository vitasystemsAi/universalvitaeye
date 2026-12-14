import { useEffect, useState } from 'react';
import { IconButton, Tooltip } from '@mui/material';
import VolumeUpIcon from '@mui/icons-material/VolumeUp';
import VolumeOffIcon from '@mui/icons-material/VolumeOff';

const KEY = 'vita-gate-alert-sound';

export const gateSoundEnabled = () => {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
};

const GateSoundButton = ({ iconColor }) => {
  const [on, setOn] = useState(gateSoundEnabled);

  useEffect(() => {
    const sync = () => setOn(gateSoundEnabled());
    window.addEventListener('storage', sync);
    window.addEventListener('gate-sound', sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('gate-sound', sync);
    };
  }, []);

  const toggle = () => {
    const next = !gateSoundEnabled();
    try {
      localStorage.setItem(KEY, next ? 'on' : 'off');
    } catch {
      /* private mode keeps the in-memory toggle */
    }
    setOn(next);
    window.dispatchEvent(new Event('gate-sound'));
  };

  return (
    <Tooltip title={on ? 'Mute gate alerts' : 'Enable gate alert sound'}>
      <IconButton onClick={toggle} aria-label={on ? 'Mute gate alerts' : 'Enable gate alert sound'} sx={{ color: iconColor }}>
        {on ? <VolumeUpIcon /> : <VolumeOffIcon />}
      </IconButton>
    </Tooltip>
  );
};

export default GateSoundButton;
