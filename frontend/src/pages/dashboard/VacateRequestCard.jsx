import { useCallback, useEffect, useState } from 'react';
import { Alert, Box, Button, Card, CardContent, Stack, Typography } from '@mui/material';
import { useSnackbar } from 'notistack';
import DateField from '../../components/common/DateField';
import api, { extractData, getErrorMessage } from '../../services/api';
import { isoToDisplay, todayIso } from '../../utils/dateFormat';

/** The tenant tells the PG they want to leave. Nothing changes until the PG approves the date. */
const VacateRequestCard = () => {
  const { enqueueSnackbar } = useSnackbar();
  const [info, setInfo] = useState(null);
  const [date, setDate] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => api.get('/ops/notice/mine', { skipPageError: true })
    .then(({ data }) => setInfo(extractData(data)))
    .catch(() => setInfo(null)), []);
  useEffect(() => { load(); }, [load]);

  if (!info) return null;
  const { request, notice } = info;
  const waiting = request?.status === 'pending';

  const send = async () => {
    setSaving(true);
    try {
      await api.post('/ops/notice', { last_day: date });
      enqueueSnackbar('Request sent to the PG', { variant: 'success' });
      setDate('');
      await load();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card sx={{ mb: 2, borderRadius: 3 }}>
      <CardContent>
        <Typography variant="h6" fontWeight={700} fontSize="1.05rem" sx={{ mb: 1 }}>Leaving the PG?</Typography>
        {info.move_out_date && <Alert severity="info">Your vacate date is {isoToDisplay(info.move_out_date)}. Speak to the PG office to change it.</Alert>}
        {!info.move_out_date && waiting && (
          <Alert severity="info">Your request{request.last_day ? ` to leave on ${isoToDisplay(request.last_day)}` : ''} is with the PG. You will get a message when they answer.</Alert>
        )}
        {!info.move_out_date && !waiting && (
          <Box>
            {request?.status === 'rejected' && <Alert severity="warning" sx={{ mb: 1.5 }}>Your last request was not approved. Speak to the PG office.</Alert>}
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>Notice period: {notice.label}. If you ask today, that ends on {isoToDisplay(notice.date)}.</Typography>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'flex-start' }}>
              <DateField size="small" label="Last day" value={date} min={todayIso()} onChange={setDate} helperText="dd/mm/yyyy" />
              <Button variant="outlined" disabled={saving || !date} onClick={send}>{saving ? 'Sending…' : 'Ask to vacate'}</Button>
            </Stack>
          </Box>
        )}
      </CardContent>
    </Card>
  );
};

export default VacateRequestCard;
