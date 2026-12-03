import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert, Box, Button, Chip, MenuItem, Snackbar, Tab, Tabs, Table, TableBody, TableCell, TableHead, TableRow,
  TextField, Typography,
} from '@mui/material';
import { useSnackbar } from 'notistack';
import PageHeader from '../../components/common/PageHeader';
import api, { extractData, getErrorMessage } from '../../services/api';
import useAuth from '../../hooks/useAuth';

const standingLabel = (standing) => {
  if (!standing || standing.state === 'clear') return 'Fee clear';
  if (standing.state === 'grace') return `Grace until ${standing.payBy}`;
  return `On hold · due ${standing.due}`;
};

const GatePage = () => {
  const { enqueueSnackbar } = useSnackbar();
  const { user } = useAuth();
  const canEdit = user?.role !== 'staff';
  const [hostels, setHostels] = useState([]);
  const [hostelId, setHostelId] = useState('');
  const [desk, setDesk] = useState(null);
  const [name, setName] = useState('Main gate');
  const [serial, setSerial] = useState('');
  const [busy, setBusy] = useState(false);
  const [gateTab, setGateTab] = useState(0);
  const [faceLogs, setFaceLogs] = useState([]);
  const [scanBanner, setScanBanner] = useState({ open: false, severity: 'success', message: '' });
  const lastScanIdRef = useRef(null);

  const loadFaceLogs = useCallback(async (id) => {
    if (!id) return;
    try {
      const { data } = await api.get('/gate/face-logs', { params: { hostelId: id } });
      const logs = extractData(data)?.logs || [];
      setFaceLogs(logs);
      if (logs.length > 0) {
        const latest = logs[0];
        if (lastScanIdRef.current !== null && latest.id > lastScanIdRef.current) {
          setScanBanner({
            open: true,
            severity: latest.restricted ? 'error' : 'success',
            message: latest.restricted
              ? `FACE RESTRICTED: ${latest.name} (${latest.room_or_designation})`
              : `Face Scanned: ${latest.name} — ${latest.room_or_designation}`,
          });
        }
        lastScanIdRef.current = latest.id;
      }
    } catch {
      // ignore polling errors
    }
  }, []);

  useEffect(() => {
    if (!hostelId) return undefined;
    loadFaceLogs(hostelId);
    const timer = setInterval(() => loadFaceLogs(hostelId), 5000);
    return () => clearInterval(timer);
  }, [hostelId, loadFaceLogs]);

  const load = useCallback(async (id) => {
    if (!id) return;
    const { data } = await api.get('/gate', { params: { hostelId: id } });
    setDesk(extractData(data));
  }, []);

  useEffect(() => {
    let cancelled = false;
    api.get('/gate', { params: hostelId ? { hostelId } : {} })
      .then(({ data }) => {
        if (cancelled) return;
        const payload = extractData(data);
        setDesk(payload);
        setHostels(payload?.hostels || []);
        if (!hostelId && payload?.hostel_id) setHostelId(String(payload.hostel_id));
      })
      .catch((err) => {
        if (!cancelled) enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
      });
    return () => { cancelled = true; };
  }, [hostelId, enqueueSnackbar]);

  const addReader = async () => {
    setBusy(true);
    try {
      await api.post('/gate/devices', { hostel_id: Number(hostelId), name, serial });
      setSerial('');
      await load(hostelId);
      enqueueSnackbar('Reader linked', { variant: 'success' });
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const issue = async (deviceId, person) => {
    setBusy(true);
    try {
      const { data } = await api.post(`/gate/devices/${deviceId}/passes`, {
        person_type: person.person_type,
        person_id: person.person_id,
      });
      enqueueSnackbar(data.message || 'Face ID issued', { variant: 'success' });
      await load(hostelId);
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const issueAll = async (deviceId) => {
    const missing = people.filter((p) => !passFor(deviceId, p));
    if (!missing.length) {
      enqueueSnackbar('All people already have Face IDs issued', { variant: 'info' });
      return;
    }
    setBusy(true);
    let ok = 0;
    try {
      for (const person of missing) {
        try {
          await api.post(`/gate/devices/${deviceId}/issue`, {
            person_type: person.person_type,
            person_id: person.person_id,
          });
          ok += 1;
        } catch {
          // continue issuing remaining
        }
      }
      enqueueSnackbar(`Issued Face IDs to ${ok} of ${missing.length} person(s)`, { variant: ok > 0 ? 'success' : 'error' });
      await load(hostelId);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (passId) => {
    setBusy(true);
    try {
      await api.delete(`/gate/passes/${passId}`);
      await load(hostelId);
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const devices = desk?.devices || [];
  const passes = desk?.passes || [];
  const people = desk?.people || [];
  const passFor = (deviceId, person) => passes.find((row) => (
    row.device_id === deviceId
    && row.person_type === person.person_type
    && row.person_id === person.person_id
  ));

  return (
    <Box>
      <PageHeader
        title="Gate"
        subtitle="Each person gets one face ID on the eSSL reader for this PG. The gate stays open through the rent due date and 3 more days. After that, an unpaid fee puts the face on hold."
      />

      <Tabs value={gateTab} onChange={(_, v) => setGateTab(v)} sx={{ mb: 2, borderBottom: 1, borderColor: 'divider' }}>
        <Tab label="Face Scan Enroll" />
        <Tab label="Face Scanned Log" />
      </Tabs>

      {gateTab === 0 && (
        <Box>
      <TextField
        select
        label="PG"
        value={hostelId}
        onChange={(event) => setHostelId(event.target.value)}
        sx={{ minWidth: 280, mb: 2 }}
      >
        {hostels.map((hostel) => (
          <MenuItem key={hostel.id} value={String(hostel.id)}>{hostel.name}</MenuItem>
        ))}
      </TextField>

      {desk?.push && (
        <Alert severity="info" sx={{ mb: 2 }}>
          On the eSSL reader open Comm, then Cloud server. Server address {desk.push.host}, port {desk.push.port}.
          Paste the cloud server URL shown on that reader. Use only a face ID issued here. A face added with any other ID is deleted the next time that face is scanned.
        </Alert>
      )}

      {canEdit && (
        <Box sx={{ display: 'flex', gap: 1, mb: 2, flexWrap: 'wrap' }}>
          <TextField label="Reader name" value={name} onChange={(event) => setName(event.target.value)} />
          <TextField label="Serial number" value={serial} onChange={(event) => setSerial(event.target.value)} />
          <Button variant="contained" disabled={busy || !hostelId} onClick={addReader}>Add reader</Button>
        </Box>
      )}

      {devices.map((device) => (
        <Box key={device.id} sx={{ mb: 3 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
            <Typography variant="h6">
              {device.name} · {device.serial}
              {device.last_seen_at ? ` · last seen ${new Date(device.last_seen_at).toLocaleString()}` : ' · reader has not called in yet'}
            </Typography>
            {canEdit && people.some((p) => !passFor(device.id, p)) && (
              <Button size="small" variant="contained" disabled={busy} onClick={() => issueAll(device.id)}>
                Issue to All
              </Button>
            )}
          </Box>
          {device.push_url && (
            <Typography variant="body2" sx={{ mb: 1, wordBreak: 'break-all' }}>
              Cloud server URL: {device.push_url}
            </Typography>
          )}
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Person</TableCell>
                <TableCell>Fee</TableCell>
                <TableCell>Face ID</TableCell>
                <TableCell>Reader</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {people.map((person) => {
                const pass = passFor(device.id, person);
                return (
                  <TableRow key={`${person.person_type}-${person.person_id}`}>
                    <TableCell>{person.name}<br />{person.detail}</TableCell>
                    <TableCell>{person.person_type === 'staff' ? 'Staff' : standingLabel(person.standing)}</TableCell>
                    <TableCell>{pass ? pass.pin : '—'}</TableCell>
                    <TableCell>
                      {!pass && 'Not issued'}
                      {pass?.access === 'removed' && 'Removing'}
                      {pass && pass.access !== 'removed' && (pass.sync_state === 'acked' ? 'On reader' : 'Waiting for reader')}
                      {pass?.access === 'hold' && ' · held'}
                    </TableCell>
                    <TableCell>
                      {canEdit && !pass && (
                        <Button size="small" disabled={busy} onClick={() => issue(device.id, person)}>Issue face ID</Button>
                      )}
                      {canEdit && pass && pass.access === 'removed' && (
                        <Button size="small" disabled={busy} onClick={() => issue(device.id, person)}>Restore face ID</Button>
                      )}
                      {canEdit && pass && pass.access !== 'removed' && (
                        <Button size="small" color="warning" disabled={busy} onClick={() => remove(pass.id)}>Remove</Button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Box>
      ))}

        </Box>
      )}

      {gateTab === 1 && (
        <Box>
          {(() => {
            const alerts = scans.filter((s) => ['held', 'blocked', 'unknown'].includes(s.result)).slice(0, 5);
            if (!alerts.length) return null;
            return (
              <Alert severity="warning" sx={{ mb: 2, borderRadius: 2 }}>
                <Typography sx={{ fontWeight: 700, fontSize: 13, mb: 0.5 }}>
                  Live Gate Alerts ({alerts.length} recent restricted/unknown scans)
                </Typography>
                {alerts.map((a) => (
                  <Box key={a.id} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, py: 0.25 }}>
                    <Typography variant="caption">
                      <b>Face #{a.pin}</b> · {a.result} · {new Date(a.scanned_at).toLocaleTimeString()}
                    </Typography>
                    {a.result === 'held' && a.pass_id && (
                      <Button
                        size="small"
                        variant="outlined"
                        color="success"
                        sx={{ textTransform: 'none', py: 0, fontSize: 11 }}
                        onClick={async () => {
                          try {
                            await api.post(`/gate/passes/${a.pass_id}/access`, { access: 'open' });
                            toast.success(`Allowed Face #${a.pin}`);
                            load();
                          } catch {
                            toast.error('Could not allow access');
                          }
                        }}
                      >
                        Allow
                      </Button>
                    )}
                  </Box>
                ))}
              </Alert>
            );
          })()}
          <Typography variant="h6" sx={{ mt: 1 }}>Recent scans</Typography>
      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell>When</TableCell>
            <TableCell>Face ID</TableCell>
            <TableCell>Result</TableCell>
            <TableCell>Note</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {(desk?.scans || []).map((scan) => (
            <TableRow key={scan.id}>
              <TableCell>{new Date(scan.scanned_at).toLocaleString()}</TableCell>
              <TableCell>{scan.pin}</TableCell>
              <TableCell>{scan.result}</TableCell>
              <TableCell>{scan.note || ''}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
        </Box>
      )}

      <Snackbar
        open={scanBanner.open}
        autoHideDuration={6000}
        onClose={() => setScanBanner((prev) => ({ ...prev, open: false }))}
        anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
      >
        <Alert
          severity={scanBanner.severity}
          variant="filled"
          onClose={() => setScanBanner((prev) => ({ ...prev, open: false }))}
          sx={{ width: '100%', fontWeight: 600 }}
        >
          {scanBanner.message}
        </Alert>
      </Snackbar>
    </Box>
  );
};

export default GatePage;
