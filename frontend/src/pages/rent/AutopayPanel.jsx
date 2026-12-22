/**
 * BIC-050 — tenant UPI Autopay consent / revoke.
 */
import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Box, Button, CircularProgress, Stack, TextField, Typography,
} from '@mui/material';
import { useSnackbar } from 'notistack';
import api, { extractData, getErrorMessage } from '../../services/api';
import { formatCurrency } from '../../utils/constants';

const AutopayPanel = () => {
  const { enqueueSnackbar } = useSnackbar();
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [maxAmount, setMaxAmount] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/rent/autopay');
      const row = extractData(data);
      setStatus(row);
      if (row?.max_amount) setMaxAmount(String(row.max_amount));
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [enqueueSnackbar]);

  useEffect(() => { load(); }, [load]);

  const enable = async () => {
    setBusy(true);
    try {
      const { data } = await api.post('/rent/autopay', {
        max_amount: maxAmount ? Number(maxAmount) : undefined,
      });
      setStatus(extractData(data));
      enqueueSnackbar('Autopay enabled — we notify before each debit', { variant: 'success' });
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    setBusy(true);
    try {
      const { data } = await api.delete('/rent/autopay');
      setStatus(extractData(data));
      enqueueSnackbar('Autopay revoked', { variant: 'info' });
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <Box sx={{ py: 2, display: 'grid', placeItems: 'center' }}>
        <CircularProgress size={22} />
      </Box>
    );
  }

  const active = status?.active;

  return (
    <Alert
      severity={active ? 'success' : 'info'}
      sx={{ mb: 2 }}
      action={(
        <Stack direction="row" spacing={1} alignItems="center">
          {!active && (
            <TextField
              size="small"
              label="Max ₹ / debit"
              value={maxAmount}
              onChange={(e) => setMaxAmount(e.target.value.replace(/[^\d.]/g, ''))}
              sx={{ width: 130 }}
            />
          )}
          {active ? (
            <Button color="inherit" size="small" disabled={busy} onClick={revoke}>Revoke</Button>
          ) : (
            <Button color="inherit" size="small" variant="outlined" disabled={busy} onClick={enable}>
              Enable Autopay
            </Button>
          )}
        </Stack>
      )}
    >
      <Typography fontWeight={700} variant="body2">
        UPI Autopay {active ? 'on' : 'off'}
      </Typography>
      <Typography variant="caption" display="block">
        {active
          ? `Mandate ${status.mandate_id} · max ${formatCurrency(status.max_amount || 0)} per debit · notified 24h before.`
          : 'Consent once; we auto-debit open rent within your max amount. Honour RBI e-mandate rules — revoke anytime.'}
      </Typography>
    </Alert>
  );
};

export default AutopayPanel;
