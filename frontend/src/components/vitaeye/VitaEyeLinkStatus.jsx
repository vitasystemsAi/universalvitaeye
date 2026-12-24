import { useCallback, useEffect, useState } from 'react';
import { Alert, Box, Button, Chip, CircularProgress, Typography } from '@mui/material';
import { useSnackbar } from 'notistack';
import api, { extractData, getErrorMessage } from '../../services/api';

const formatWhen = (value) => {
  if (!value) return 'Never';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Never';
  return date.toLocaleString();
};

export default function VitaEyeLinkStatus({ hostelId, onHealth }) {
  const { enqueueSnackbar } = useSnackbar();
  const [health, setHealth] = useState(null);
  const [error, setError] = useState('');
  const [testing, setTesting] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const apply = useCallback((next, message = '') => {
    setHealth(next);
    setError(message);
    onHealth?.(next);
  }, [onHealth]);

  const loadHealth = useCallback(async (announce = false) => {
    setTesting(true);
    try {
      const res = await api.get(`/hostels/${hostelId}/vita-eye/health`);
      const data = extractData(res);
      apply(data);
      if (announce) enqueueSnackbar('Vita Eye connection is live', { variant: 'success' });
      return data;
    } catch (err) {
      const message = getErrorMessage(err);
      const payload = err?.response?.data?.errors || {};
      apply({
        ...(payload.health || {}),
        ok: false,
        reachable: Boolean(payload.health?.reachable),
        lastSuccessfulSyncAt: payload.health?.lastSuccessfulSyncAt || payload.lastSuccessfulSyncAt || null,
      }, message);
      if (announce) enqueueSnackbar(message, { variant: 'error' });
      return null;
    } finally {
      setTesting(false);
    }
  }, [hostelId, apply, enqueueSnackbar]);

  useEffect(() => {
    loadHealth(false);
  }, [loadHealth]);

  const syncNow = async () => {
    setSyncing(true);
    try {
      const res = await api.post(`/hostels/${hostelId}/vita-eye/sync`);
      const data = extractData(res);
      apply(data.health || data);
      const copied = Number(data.copied || 0);
      const delivered = Number(data.delivered || 0);
      const parts = [];
      if (copied) parts.push(`copied ${copied} face${copied === 1 ? '' : 's'}`);
      if (delivered) parts.push(`sent ${delivered} pending update${delivered === 1 ? '' : 's'}`);
      enqueueSnackbar(parts.length ? `Synced: ${parts.join(', ')}` : 'Vita Eye is up to date', { variant: 'success' });
    } catch (err) {
      const message = getErrorMessage(err);
      const payload = err?.response?.data?.errors || {};
      apply({
        ...(payload.health || {}),
        ok: false,
        reachable: Boolean(payload.health?.reachable),
        lastSuccessfulSyncAt: payload.health?.lastSuccessfulSyncAt || payload.lastSuccessfulSyncAt || health?.lastSuccessfulSyncAt || null,
      }, message);
      enqueueSnackbar(message, { variant: 'error' });
    } finally {
      setSyncing(false);
    }
  };

  const live = Boolean(health?.ok && health?.reachable && health?.secretAccepted);

  return (
    <Box
      sx={{
        mb: 2,
        p: 2,
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: 1.5,
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1, flexWrap: 'wrap' }}>
        <Typography fontWeight={750}>Vita Eye link</Typography>
        <Chip
          size="small"
          color={live ? 'success' : 'warning'}
          label={live ? 'Connected' : 'Not connected'}
        />
      </Box>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
        Last sync: {formatWhen(health?.lastSuccessfulSyncAt)}
        {health?.latencyMs != null ? ` · ${health.latencyMs} ms` : ''}
      </Typography>
      {error ? <Alert severity="warning" sx={{ mb: 1.5 }}>{error}</Alert> : null}
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
        <Button
          variant="outlined"
          disabled={testing}
          onClick={() => loadHealth(true)}
          startIcon={testing ? <CircularProgress size={16} /> : null}
        >
          Test connection
        </Button>
        <Button
          variant="contained"
          disabled={syncing}
          onClick={syncNow}
          startIcon={syncing ? <CircularProgress size={16} color="inherit" /> : null}
        >
          Sync now
        </Button>
      </Box>
    </Box>
  );
}

export const linkIsLive = (health) => Boolean(health?.ok && health?.reachable && health?.secretAccepted);
