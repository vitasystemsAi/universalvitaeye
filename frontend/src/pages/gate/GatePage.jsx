import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert, Badge, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel,
  IconButton, MenuItem, Switch, Tab, Tabs, Table, TableBody, TableCell, TableHead, TableRow,
  TextField, Typography,
} from '@mui/material';
import TableScroll from '../../components/common/TableScroll';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import { useSnackbar } from 'notistack';
import PageHeader from '../../components/common/PageHeader';
import api, { extractData, getErrorMessage } from '../../services/api';
import useAuth from '../../hooks/useAuth';
import { gateSoundEnabled } from '../../components/gate/GateSoundButton';
import UnknownFaces from '../../components/gate/UnknownFaces';
import { brand } from '../../styles/theme';
import { usePersistentState } from '../../hooks/usePersistentState';

const beep = () => {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  const ctx = new Ctx();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.frequency.value = 880;
  osc.connect(gain);
  gain.connect(ctx.destination);
  gain.gain.setValueAtTime(0.06, ctx.currentTime);
  osc.start();
  osc.stop(ctx.currentTime + 0.18);
  osc.onended = () => ctx.close();
};

const standingChip = (person) => {
  if (person.person_type === 'staff') return <Chip size="small" label="Staff" />;
  const state = person.standing?.state;
  if (state === 'grace') return <Chip size="small" color="warning" label={standingLabel(person.standing)} />;
  if (state === 'hold') return <Chip size="small" color="error" label={standingLabel(person.standing)} />;
  return <Chip size="small" color="success" label="Fee clear" />;
};

const gateStatusChip = (person) => {
  if (person.person_type === 'staff') return null;
  if (person.hold_flags?.manual || person.gate_chip === 'Manual Hold') {
    return <Chip size="small" color="error" label="Manual Hold" />;
  }
  if (person.standing?.state === 'hold' || person.gate_chip === 'Rent Hold') {
    return <Chip size="small" color="error" label="Rent Hold" />;
  }
  if (person.vita_eye?.pending || person.gate_chip === 'Vita Eye Pending (Gate Blocked)') {
    return <Chip size="small" color="warning" label="Vita Eye Pending (Gate Blocked)" />;
  }
  if (person.vita_eye?.required && person.vita_eye?.enrolled) {
    return <Chip size="small" color="success" label="Vita Eye Ready" />;
  }
  return null;
};

const readerLabel = (pass) => {
  if (!pass || pass.access === 'removed') return 'No face';
  if (pass.sync_state !== 'acked') return 'Waiting for face';
  return pass.access === 'hold' ? 'Restricted' : 'Active';
};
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
  const [hostelId, setHostelId] = usePersistentState('hostelId', '');
  const [desk, setDesk] = useState(null);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('Main gate');
  const [serial, setSerial] = useState('');
  const [busy, setBusy] = useState(false);
  const [gateTab, setGateTab] = usePersistentState('gateTab', 0);
  const [liveAlerts, setLiveAlerts] = useState([]);
  const [alertsOpen, setAlertsOpen] = useState(true);
  const [setupOpen, setSetupOpen] = useState(false);
  const [rosterQuery, setRosterQuery] = usePersistentState('rosterQuery', '');
  const [rosterFilter, setRosterFilter] = usePersistentState('rosterFilter', 'all');
  const [issueProgress, setIssueProgress] = useState(null);
  const [ruleConfirm, setRuleConfirm] = useState(null);
  const [ruleBusy, setRuleBusy] = useState(false);
  const ignoreRuleToggle = useRef(false);
  const ruleConfirmMode = useRef(null);
  const seenScan = useRef(0);
  const load = useCallback(async (id) => {
    if (!id) return;
    setLoading(true);
    try {
      const { data } = await api.get('/gate', { params: { hostelId: id } });
      setDesk(extractData(data));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api.get('/gate', { params: hostelId ? { hostelId } : {} })
      .then(({ data }) => {
        if (cancelled) return;
        const payload = extractData(data);
        const list = payload?.hostels || [];
        setDesk(payload);
        setHostels(list);
        const valid = list.some((h) => String(h.id) === String(hostelId));
        if ((!hostelId || (list.length > 0 && !valid)) && payload?.hostel_id) {
          setHostelId(String(payload.hostel_id));
        }
      })
      .catch((err) => {
        if (!cancelled) enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [hostelId, enqueueSnackbar, setHostelId]);

  useEffect(() => {
    let stopped = false;
    const pull = async () => {
      try {
        const { data } = await api.get('/gate/alerts', {
          params: { since: seenScan.current || undefined },
        });
        if (stopped) return;
        const payload = extractData(data);
        const latest = Number(payload?.latest) || 0;
        if (!seenScan.current) {
          seenScan.current = latest;
          return;
        }
        const scans = payload?.scans || [];
        if (latest > seenScan.current) seenScan.current = latest;
        if (!scans.length) return;
        setAlertsOpen(true);
        setLiveAlerts((prev) => [...scans, ...prev].slice(0, 8));
        if (gateSoundEnabled()) beep();
        if (hostelId) load(hostelId).catch(() => {});
        enqueueSnackbar(
          scans.map((scan) => `Face ${scan.pin} ${scan.result}`).join(', '),
          { variant: 'warning' },
        );
      } catch {
        /* next poll retries */
      }
    };
    pull();
    const timer = setInterval(pull, 8000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [enqueueSnackbar, hostelId, load]);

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
    setIssueProgress({ done: 0, total: missing.length });
    let ok = 0;
    try {
      for (let index = 0; index < missing.length; index += 1) {
        const person = missing[index];
        setIssueProgress({ done: index + 1, total: missing.length });
        try {
          await api.post(`/gate/devices/${deviceId}/passes`, {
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
      setIssueProgress(null);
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
  const personForPin = (pin) => {
    const pass = passes.find((row) => String(row.pin) === String(pin) || String(Number(row.pin)) === String(Number(pin)));
    if (!pass) return null;
    return people.find((person) => person.person_type === pass.person_type && person.person_id === pass.person_id) || null;
  };
  const scanWho = (scan) => {
    const person = personForPin(scan.pin);
    if (!person) return `Face ${scan.pin}`;
    return person.detail && person.detail !== 'Resident' ? `${person.name} · ${person.detail}` : person.name;
  };
  const commandLabel = (command) => {
    const answer = command.state === 'failed' ? 'refused by the reader' : 'waiting for the reader';
    if (command.kind === 'zone') return `Closed schedule used to block people · ${answer}`;
    const action = { open: 'Allow', unknown_open: 'Allow', hold: 'Block', unknown_hold: 'Block', removed: 'Remove', purge: 'Remove' }[command.kind] || command.kind;
    return `${action} ${command.pin ? scanWho({ pin: command.pin }) : ''} · ${answer}`;
  };
  const visiblePeople = (deviceId) => people.filter((person) => {
    const pass = passFor(deviceId, person);
    const q = rosterQuery.trim().toLowerCase();
    if (q && !`${person.name} ${person.detail} ${pass?.pin || ''}`.toLowerCase().includes(q)) return false;
    if (rosterFilter === 'hold') return person.person_type !== 'staff' && person.standing?.state === 'hold';
    if (rosterFilter === 'grace') return person.person_type !== 'staff' && person.standing?.state === 'grace';
    if (rosterFilter === 'missing') return !pass || pass.access === 'removed';
    if (rosterFilter === 'waiting') return Boolean(pass) && pass.access !== 'removed' && pass.sync_state !== 'acked';
    return true;
  });
  const copyUrl = async (url) => {
    try {
      await navigator.clipboard.writeText(url);
      enqueueSnackbar('Cloud server URL copied', { variant: 'success' });
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    }
  };
  const setupVisible = devices.length === 0 || setupOpen;
  const eyeGate = desk?.vita_eye_gate;
  const showEyeRule = Boolean(eyeGate?.can_enable || eyeGate?.enabled);
  const requestRuleChange = (next) => {
    if (ignoreRuleToggle.current || ruleConfirm || ruleBusy) return;
    const mode = next ? 'on' : 'off';
    ruleConfirmMode.current = mode;
    setRuleConfirm(mode);
  };
  const closeRuleConfirm = (event) => {
    event?.preventDefault?.();
    event?.stopPropagation?.();
    ignoreRuleToggle.current = true;
    setRuleConfirm(null);
    window.setTimeout(() => {
      ignoreRuleToggle.current = false;
    }, 400);
  };
  const applyRuleChange = async () => {
    if (!hostelId || !ruleConfirm) return;
    setRuleBusy(true);
    try {
      const enabled = ruleConfirm === 'on';
      const { data } = await api.patch('/gate/settings', {
        hostel_id: Number(hostelId),
        require_vita_eye_before_gate: enabled,
      });
      enqueueSnackbar(data.message || (enabled ? 'Vita Eye is now required before gate access' : 'Vita Eye rule turned off'), { variant: 'success' });
      setRuleConfirm(null);
      await load(hostelId);
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setRuleBusy(false);
    }
  };

  return (
    <Box>
      <PageHeader
        title="Gate"
        subtitle="Each person gets one face ID on the eSSL reader for this PG. The gate stays open through the rent due date and 3 more days. After that, an unpaid fee puts the face on hold."
      />

      <Tabs
        value={gateTab === 2 && !canEdit ? 0 : gateTab}
        onChange={(_, v) => setGateTab(v)}
        sx={{ mb: 2, borderBottom: 1, borderColor: 'divider', overflow: 'visible', '& .MuiTab-root': { overflow: 'visible' } }}
      >
        <Tab label="Face Scan Enroll" />
        <Tab label={(
          <Badge color="error" badgeContent={liveAlerts.length} invisible={!liveAlerts.length}>
            {`Face Scanned Log (${(desk?.scans || []).length})`}
          </Badge>
        )} />
        {canEdit && <Tab label="Unknown Faces" />}
      </Tabs>

      {gateTab === 2 && canEdit && (
        <UnknownFaces hostels={hostels} hostelId={hostelId} onHostelChange={setHostelId} />
      )}

      {(gateTab === 0 || (gateTab === 2 && !canEdit)) && (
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

      {showEyeRule && (
        <Box sx={{ mb: 2, p: 2, border: '1px solid rgba(11, 29, 58, 0.12)', borderRadius: 2 }}>
          <FormControlLabel
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              if (!canEdit || ruleBusy || ruleConfirm) return;
              if (!eyeGate?.can_enable && !eyeGate?.enabled) return;
              requestRuleChange(!eyeGate?.enabled);
            }}
            control={(
              <Switch
                checked={Boolean(eyeGate?.enabled)}
                disabled={!canEdit || ruleBusy || (!eyeGate?.can_enable && !eyeGate?.enabled)}
                tabIndex={-1}
                sx={{ pointerEvents: 'none' }}
              />
            )}
            label="Require Vita Eye before Gate Access"
          />
          <Typography variant="body2" color="text.secondary">
            Tenants must complete Vita Eye enrollment (straight, left and right face angles) before gate access is allowed on eSSL.
          </Typography>
          {eyeGate?.warning && (
            <Alert severity="warning" sx={{ mt: 1 }}>{eyeGate.warning}</Alert>
          )}
        </Box>
      )}

      {desk?.push && devices.length > 0 && (
        <Button size="small" sx={{ mb: 2 }} onClick={() => setSetupOpen((open) => !open)}>
          {setupOpen ? 'Hide reader setup' : 'Link / setup reader'}
        </Button>
      )}

      {setupVisible && desk?.push && (
        <Alert severity="info" sx={{ mb: 2 }}>
          {desk.push.local
            ? 'Reader setup uses the live Vita Stay cloud address. This desk is running on a local server, so a reader at the PG cannot connect until the live address is in place.'
            : `On the eSSL reader open Comm, then Cloud server. Server address ${desk.push.host}, port ${desk.push.port}, HTTPS on. Leave the address as the domain only. The reader adds /iclock/cdata itself.`}
        </Alert>
      )}

      {setupVisible && canEdit && (
        <Box sx={{ display: 'flex', gap: 1, mb: 2, flexWrap: 'wrap' }}>
          <TextField label="Reader name" value={name} onChange={(event) => setName(event.target.value)} />
          <TextField label="Serial number" value={serial} onChange={(event) => setSerial(event.target.value)} />
          <Button variant="contained" disabled={busy || !hostelId} onClick={addReader}>Add reader</Button>
        </Box>
      )}

      {(desk?.stuck_commands || []).length > 0 && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          <Typography sx={{ fontWeight: 700, fontSize: 13, mb: 0.5 }}>
            {`Reader has not confirmed ${desk.stuck_commands.length} change(s)`}
          </Typography>
          {desk.stuck_commands.slice(0, 10).map((command) => (
            <Typography key={command.id} variant="caption" component="div">
              {commandLabel(command)} · {command.updated_at ? new Date(command.updated_at).toLocaleString() : '—'}
            </Typography>
          ))}
          {desk.stuck_commands.length > 10 && (
            <Typography variant="caption" component="div">and {desk.stuck_commands.length - 10} more</Typography>
          )}
        </Alert>
      )}

      {(desk?.jobs || []).some((job) => job.last_error) && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {(desk.jobs || []).filter((job) => job.last_error).map((job) => (
            <Typography key={job.name} variant="body2">
              {job.name === 'gate_sync' ? 'Gate sync' : 'Rent cycle'} last failed
              {job.last_error_at ? ` at ${new Date(job.last_error_at).toLocaleString()}` : ''}: {job.last_error}
            </Typography>
          ))}
        </Alert>
      )}

      {devices.map((device) => (
        <Box key={device.id} sx={{ mb: 3 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
            <Typography variant="h6" sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
              {device.name} · {device.serial}
              <Chip
                size="small"
                color={device.offline ? 'error' : 'success'}
                label={device.offline ? 'Offline' : 'Online'}
              />
              {device.last_seen_at ? `last seen ${new Date(device.last_seen_at).toLocaleString()}` : 'reader has not called in yet'}
            </Typography>
            {canEdit && people.some((p) => !passFor(device.id, p)) && (
              <Button size="small" variant="contained" disabled={busy} onClick={() => issueAll(device.id)}>
                {issueProgress ? `Issuing ${issueProgress.done} of ${issueProgress.total}…` : 'Issue to All'}
              </Button>
            )}
          </Box>
          {desk?.push?.host && !desk.push.local && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 1 }}>
              <Typography variant="body2" sx={{ wordBreak: 'break-all' }}>
                Cloud server address: {desk.push.host}
              </Typography>
              <IconButton size="small" aria-label="Copy cloud server address" onClick={() => copyUrl(desk.push.host)}>
                <ContentCopyIcon fontSize="small" />
              </IconButton>
            </Box>
          )}
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center', mb: 1 }}>
            <TextField
              size="small"
              label="Search name, room, or face ID"
              value={rosterQuery}
              onChange={(event) => setRosterQuery(event.target.value)}
              sx={{ flex: '1 1 180px', minWidth: 0, maxWidth: { xs: '100%', sm: 360 } }}
            />
            {[
              ['all', 'All'],
              ['hold', 'On Hold'],
              ['grace', 'Grace'],
              ['missing', 'Not Issued'],
              ['waiting', 'Waiting for Reader'],
            ].map(([id, label]) => {
              const selected = rosterFilter === id;
              return (
                <Chip
                  key={id}
                  label={label}
                  size="small"
                  variant={selected ? 'filled' : 'outlined'}
                  onClick={() => setRosterFilter(id)}
                  sx={selected ? {
                    bgcolor: brand.navy,
                    color: '#fff',
                    '& .MuiChip-label': { color: '#fff' },
                  } : {
                    color: brand.ink,
                    borderColor: 'rgba(11, 29, 58, 0.25)',
                  }}
                />
              );
            })}
          </Box>
          <Box sx={{ display: { xs: 'flex', md: 'none' }, flexDirection: 'column', gap: 1 }}>
            {visiblePeople(device.id).map((person) => {
              const pass = passFor(device.id, person);
              return (
                <Box key={`${person.person_type}-${person.person_id}`} sx={{ border: '1px solid #E6E8EF', borderRadius: 2, p: 1.25 }}>
                  <Typography sx={{ fontWeight: 800 }}>{person.name}</Typography>
                  <Typography variant="body2" color="text.secondary">{person.detail}</Typography>
                  <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center', mt: 1 }}>
                    {standingChip(person)}
                    {gateStatusChip(person)}
                    <Typography variant="body2">Face ID {pass ? pass.pin : '—'}</Typography>
                    <Typography variant="body2">{readerLabel(pass)}</Typography>
                  </Box>
                  <Box sx={{ mt: 1 }}>
                    {canEdit && !pass && (
                      <Button size="small" disabled={busy} onClick={() => issue(device.id, person)}>Issue face ID</Button>
                    )}
                    {canEdit && pass && pass.access === 'removed' && (
                      <Button size="small" disabled={busy} onClick={() => issue(device.id, person)}>Restore face ID</Button>
                    )}
                    {canEdit && pass && pass.access !== 'removed' && (
                      <Button size="small" color="warning" disabled={busy} onClick={() => remove(pass.id)}>Remove</Button>
                    )}
                  </Box>
                </Box>
              );
            })}
          </Box>
          <Box sx={{ display: { xs: 'none', md: 'block' }, overflowX: 'auto' }}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Person</TableCell>
                <TableCell>Fee</TableCell>
                <TableCell>Gate</TableCell>
                <TableCell>Face ID</TableCell>
                <TableCell>Reader</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {visiblePeople(device.id).map((person) => {
                const pass = passFor(device.id, person);
                return (
                  <TableRow key={`${person.person_type}-${person.person_id}`}>
                    <TableCell>{person.name}<br />{person.detail}</TableCell>
                    <TableCell>{standingChip(person)}</TableCell>
                    <TableCell>{gateStatusChip(person) || '—'}</TableCell>
                    <TableCell>{pass ? pass.pin : '—'}</TableCell>
                    <TableCell>{readerLabel(pass)}</TableCell>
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
        </Box>
      ))}

        </Box>
      )}

      {gateTab === 1 && (
        <Box>
          <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', flexWrap: 'wrap', mb: 2 }}>
            <TextField
              select
              size="small"
              label="PG"
              value={hostelId}
              onChange={(event) => setHostelId(event.target.value)}
              sx={{ minWidth: 260 }}
            >
              {hostels.map((hostel) => (
                <MenuItem key={hostel.id} value={String(hostel.id)}>{hostel.name}</MenuItem>
              ))}
            </TextField>
            <Button size="small" variant="outlined" disabled={loading || !hostelId} onClick={() => load(hostelId)}>
              Refresh
            </Button>
          </Box>
          {alertsOpen && liveAlerts.length > 0 && (
            <Alert severity="error" sx={{ mb: 2 }} onClose={() => setAlertsOpen(false)}>
              <Typography sx={{ fontWeight: 700, fontSize: 13, mb: 0.5 }}>Denied scans</Typography>
              {liveAlerts.map((scan) => (
                <Typography key={scan.id} variant="caption" component="div">
                  {scanWho(scan)} · {scan.result} · {scan.scanned_at ? new Date(scan.scanned_at).toLocaleTimeString() : ''}
                </Typography>
              ))}
            </Alert>
          )}
          <Typography variant="h6" sx={{ mt: 1 }}>Recent scans</Typography>
          {loading ? (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
              Loading scans…
            </Typography>
          ) : (desk?.scans || []).length === 0 && (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
              No face scans yet. Each tenant and staff scan from a reader will appear here.
            </Typography>
          )}
      <TableScroll minWidth={640}>
      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell>When</TableCell>
            <TableCell>Person</TableCell>
            <TableCell>Result</TableCell>
            <TableCell>Note</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {(desk?.scans || []).map((scan) => (
            <TableRow key={scan.id}>
              <TableCell>{scan.scanned_at ? new Date(scan.scanned_at).toLocaleString() : '—'}</TableCell>
              <TableCell>{scanWho(scan)}</TableCell>
              <TableCell>{scan.result}</TableCell>
              <TableCell>{scan.note || ''}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      </TableScroll>
        </Box>
      )}

      <Dialog
        open={ruleConfirm === 'on' || ruleConfirm === 'off'}
        disableRestoreFocus
        onClose={(event) => !ruleBusy && closeRuleConfirm(event)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>
          {(ruleConfirm || ruleConfirmMode.current) === 'on' ? 'Require Vita Eye before gate access?' : 'Turn off the Vita Eye gate rule?'}
        </DialogTitle>
        <DialogContent>
          <Typography variant="body2">
            {(ruleConfirm || ruleConfirmMode.current) === 'on'
              ? `${eyeGate?.preview?.held || 0} currently active tenant(s) with gate access are missing Vita Eye enrollment and will be placed on hold. ${eyeGate?.preview?.allowed || 0} already enrolled tenant(s) stay open.`
              : 'Gate passes will re-sync. Only Vita Eye pending holds are cleared. Rent holds and manual holds stay in place.'}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onMouseDown={(event) => event.preventDefault()} onClick={closeRuleConfirm} disabled={ruleBusy}>Cancel</Button>
          <Button variant="contained" onClick={applyRuleChange} disabled={ruleBusy}>
            {(ruleConfirm || ruleConfirmMode.current) === 'on' ? 'Turn on' : 'Turn off'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default GatePage;
