import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, TextField, Typography,
} from '@mui/material';
import { useSnackbar } from 'notistack';
import api, { extractData, getErrorMessage } from '../../services/api';

const STATUS = {
  open: { label: 'Can open the gate', color: 'warning' },
  waiting: { label: 'Waiting for reader', color: 'default' },
  blocked: { label: 'Blocked', color: 'error' },
  allowing: { label: 'Allowing, waiting for reader', color: 'default' },
  failed: { label: 'Reader refused. Try again', color: 'warning' },
};
const keyOf = (face) => `${face.device_id}:${face.pin}`;
const isBlocked = (face) => ['blocked', 'waiting'].includes(face.status);
const canBlock = (face) => face.can_block && !isBlocked(face);

/** Faces on the reader that match nobody in Vita Stay, with Block and Allow. */
const UnknownFaces = ({ hostels, hostelId, onHostelChange }) => {
  const { enqueueSnackbar } = useSnackbar();
  const [faces, setFaces] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(null);

  const load = useCallback(async () => {
    if (!hostelId) return;
    try {
      const { data } = await api.get('/gate/unknown', { params: { hostelId } });
      setFaces(extractData(data)?.faces || []);
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    }
  }, [hostelId, enqueueSnackbar]);

  useEffect(() => {
    setFaces(null);
    load();
    const timer = setInterval(load, 15000);
    return () => clearInterval(timer);
  }, [load]);

  const change = async (access, list) => {
    setBusy(true);
    try {
      const { data } = await api.post('/gate/unknown/access', {
        hostel_id: Number(hostelId),
        access,
        faces: list.map(({ device_id, pin }) => ({ device_id, pin })),
      });
      enqueueSnackbar(data.message, { variant: 'success' });
      setConfirm(null);
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      await load();
      setBusy(false);
    }
  };

  const open = (faces || []).filter(canBlock);

  return (
    <Box>
      <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', flexWrap: 'wrap', mb: 2 }}>
        <TextField select size="small" label="PG" value={hostelId} onChange={(event) => onHostelChange(event.target.value)} sx={{ minWidth: 260 }}>
          {hostels.map((hostel) => <MenuItem key={hostel.id} value={String(hostel.id)}>{hostel.name}</MenuItem>)}
        </TextField>
        <Button variant="contained" color="error" disabled={busy || !open.length} onClick={() => setConfirm(open)}>
          {`Block all unknown (${open.length})`}
        </Button>
      </Box>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        These faces used the gate in the last 30 days but match no current tenant or staff in Vita Stay.
      </Typography>
      {faces && !faces.length && <Alert severity="success">No unknown faces.</Alert>}
      {!faces && <Typography variant="body2" color="text.secondary">Loading…</Typography>}
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        {(faces || []).map((face) => {
          const status = STATUS[face.status] || STATUS.open;
          return (
            <Box key={keyOf(face)} sx={{ border: '1px solid #E6E8EF', borderRadius: 2, p: 1.25, display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
              <Box sx={{ flex: '1 1 200px', minWidth: 0 }}>
                <Typography sx={{ fontWeight: 800 }}>Face {face.pin}</Typography>
                {face.owner && (
                  <Typography variant="body2">
                    {face.owner.name} · {face.owner.active ? `current ${face.owner.type}, fix the face ID on their page` : `old ${face.owner.type}`}
                  </Typography>
                )}
                <Typography variant="body2" color="text.secondary">
                  {face.reader} · {face.last_scan ? `${face.scans} scan(s), last ${new Date(face.last_scan).toLocaleString()}` : 'no recent scan'}
                </Typography>
              </Box>
              <Chip size="small" label={status.label} color={status.color} />
              {canBlock(face) && <Button size="small" color="error" disabled={busy} onClick={() => setConfirm([face])}>Block</Button>}
              {(isBlocked(face) || face.status === 'failed') && <Button size="small" disabled={busy} onClick={() => change('open', [face])}>Allow</Button>}
            </Box>
          );
        })}
      </Box>

      <Dialog open={Boolean(confirm)} onClose={() => !busy && setConfirm(null)} maxWidth="xs" fullWidth>
        <DialogTitle>{confirm?.length === 1 ? `Block face ${confirm[0].pin}?` : `Block ${confirm?.length || 0} unknown faces?`}</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ mb: 1 }}>
            The gate will not open for them. You can press Allow later, because the face stays on the reader.
          </Typography>
          <Alert severity="warning">
            First make sure none of these is the owner, a guard, a cleaner or the reader&apos;s own admin. On the reader, the name changes to “Unknown” with the face ID, and admin rights are removed.
          </Alert>
        </DialogContent>
        <DialogActions>
          <Button disabled={busy} onClick={() => setConfirm(null)}>Cancel</Button>
          <Button variant="contained" color="error" disabled={busy} onClick={() => change('hold', confirm)}>Block</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default UnknownFaces;
