import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Box, Button, Card, CardContent, Chip, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField, Typography,
} from '@mui/material';
import dayjs from 'dayjs';
import { useSnackbar } from 'notistack';
import PageHeader from '../../components/common/PageHeader';
import LoadingSkeleton from '../../components/common/LoadingSkeleton';
import api, { extractPaginated, getErrorMessage } from '../../services/api';
import { COMPLAINT_CATEGORIES, COMPLAINT_STATUS_LABELS, getMediaUrl } from '../../utils/constants';
import { optimistic, patchRow, unpatchRow } from '../../utils/optimistic';

const COLORS = { open: 'error', assigned: 'info', in_progress: 'warning', resolved: 'secondary', closed: 'success', rejected: 'default' };
const MAX_PHOTOS = 5;

/** A tenant's own room issues. The PG works them on its Maintenance page. */
const ComplaintListPage = () => {
  const { enqueueSnackbar } = useSnackbar();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [notFixed, setNotFixed] = useState(null);
  const [text, setText] = useState('');
  const [category, setCategory] = useState('room');
  const [photos, setPhotos] = useState([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/complaints', { params: { limit: 200 } });
      setRows(extractPaginated(data).data);
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [enqueueSnackbar]);
  useEffect(() => { load(); }, [load]);

  const run = async (work, message) => {
    setBusy(true);
    try {
      await work();
      enqueueSnackbar(message, { variant: 'success' });
      setAdding(false);
      setNotFixed(null);
      await load();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };
  const start = (open) => { setText(''); setPhotos([]); open(); };

  const send = () => run(() => {
    const form = new FormData();
    form.append('title', COMPLAINT_CATEGORIES.find((row) => row.value === category)?.label || 'Room issue');
    form.append('category', category);
    form.append('description', text.trim());
    photos.forEach((file) => form.append('images', file));
    return api.post('/complaints', form, { headers: { 'Content-Type': 'multipart/form-data' } });
  }, 'Sent to the PG');
  const answer = async (row, status, notes) => {
    setNotFixed(null);
    try {
      await optimistic({
        key: `complaint-${row.id}`,
        apply: () => setRows((prev) => patchRow(prev, row.id, { status })),
        send: () => api.post(`/complaints/${row.id}/status`, { status, notes }),
        undo: () => setRows((prev) => unpatchRow(prev, row, { status })),
      });
      enqueueSnackbar(status === 'closed' ? 'Thank you. The issue is closed.' : 'The PG has been told it is not fixed', { variant: 'success' });
      await load();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
      if (status !== 'closed') setNotFixed(row); // the words typed are still there to send again
    }
  };

  if (loading) return <LoadingSkeleton variant="dashboard" />;

  return (
    <Box sx={{ maxWidth: 820 }}>
      <PageHeader title="Room issues" subtitle="Tell the PG what needs repair, and see when it is done." actionLabel="Report an issue" onAction={() => start(() => setAdding(true))} />
      {!rows.length && <Alert severity="info">You have not reported any issue.</Alert>}
      <Stack spacing={1.5}>
        {rows.map((row) => (
          <Card key={row.id} variant="outlined" sx={{ borderRadius: 3 }}>
            <CardContent>
              <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={1}>
                <Typography fontWeight={700}>{row.title}</Typography>
                <Chip size="small" color={COLORS[row.status]} label={COMPLAINT_STATUS_LABELS[row.status] || row.status} />
              </Stack>
              <Typography variant="body2" sx={{ mt: 0.5, whiteSpace: 'pre-wrap' }}>{row.description}</Typography>
              <Typography variant="caption" color="text.secondary">Sent {dayjs(row.created_at).format('DD/MM/YYYY HH:mm')}</Typography>
              {row.images?.length > 0 && (
                <Stack direction="row" spacing={1} sx={{ mt: 1 }} flexWrap="wrap" useFlexGap>
                  {row.images.map((path) => <Box key={path} component="img" loading="lazy" decoding="async" src={getMediaUrl(path)} alt="Your photo" sx={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 1.5 }} />)}
                </Stack>
              )}
              {row.resolution && ['resolved', 'closed', 'rejected'].includes(row.status) && <Typography variant="body2" sx={{ mt: 1 }}>PG: {row.resolution}</Typography>}
              {row.status === 'resolved' && (
                <Alert severity="info" sx={{ mt: 1.5 }}>
                  The PG says this is done. Is it fixed?
                  <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
                    <Button size="small" variant="contained" color="success" disabled={busy} onClick={() => answer(row, 'closed')}>Yes, fixed</Button>
                    <Button size="small" variant="outlined" color="warning" disabled={busy} onClick={() => start(() => setNotFixed(row))}>Not fixed</Button>
                  </Stack>
                </Alert>
              )}
            </CardContent>
          </Card>
        ))}
      </Stack>

      <Dialog open={adding} onClose={busy ? undefined : () => setAdding(false)} maxWidth="sm" fullWidth PaperProps={{ sx: { borderRadius: 3 } }}>
        <DialogTitle>Report an issue</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField select label="Type" value={category} onChange={(event) => setCategory(event.target.value)}>
              {COMPLAINT_CATEGORIES.map((row) => <MenuItem key={row.value} value={row.value}>{row.label}</MenuItem>)}
            </TextField>
            <TextField required multiline minRows={3} label="What is wrong" value={text} onChange={(event) => setText(event.target.value)} />
            <Button component="label" variant="outlined">
              {photos.length ? `${photos.length} photo(s) added` : 'Add photos (optional)'}
              <input hidden multiple type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setPhotos([...event.target.files].slice(0, MAX_PHOTOS))} />
            </Button>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button disabled={busy} onClick={() => setAdding(false)}>Cancel</Button>
          <Button variant="contained" disabled={busy || !text.trim()} onClick={send}>{busy ? 'Sending…' : 'Send'}</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={Boolean(notFixed)} onClose={busy ? undefined : () => setNotFixed(null)} maxWidth="xs" fullWidth PaperProps={{ sx: { borderRadius: 3 } }}>
        <DialogTitle>Not fixed?</DialogTitle>
        <DialogContent>
          <TextField autoFocus fullWidth multiline minRows={2} sx={{ mt: 1 }} label="What is still wrong" value={text} onChange={(event) => setText(event.target.value)} />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button disabled={busy} onClick={() => setNotFixed(null)}>Back</Button>
          <Button variant="contained" color="warning" disabled={busy} onClick={() => answer(notFixed, 'in_progress', text.trim())}>Tell the PG</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default ComplaintListPage;
