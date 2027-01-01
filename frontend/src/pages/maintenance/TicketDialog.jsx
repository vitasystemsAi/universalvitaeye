import { useEffect, useState } from 'react';
import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField, Typography,
} from '@mui/material';
import dayjs from 'dayjs';
import { useSnackbar } from 'notistack';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import StatusChip from '../../components/common/StatusChip';
import useAuth from '../../hooks/useAuth';
import api, { extractData, getErrorMessage } from '../../services/api';
import { PRIORITY_LABELS, formatCurrency, getMediaUrl } from '../../utils/constants';
import { STAGE_COLORS, STAGE_LABELS, stageAfter, stepsFor } from './ticketRules';

const APPROVAL_LIMIT = 5000;
const ACTION_WORDS = {
  created: 'Issue sent', assigned: 'Given to staff', in_progress: 'Work started', completed: 'Marked done', checked: 'Checked', reopened: 'Not fixed, work started again', rejected: 'Rejected',
};

/** One ticket: what it is, who has it, and the next step. */
const TicketDialog = ({ ticket, canManage, onClose, onChanged, onQuickChange }) => {
  const { enqueueSnackbar } = useSnackbar();
  const { isOwner } = useAuth();
  const [people, setPeople] = useState([]);
  const [step, setStep] = useState(null);
  const [note, setNote] = useState('');
  const [cost, setCost] = useState('');
  const [quote, setQuote] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setStep(null);
    setNote('');
    setCost('');
    setQuote('');
    setDeleting(false);
    setPeople([]);
    if (!ticket || !canManage || ticket.read_only) return;
    api.get('/maintenance/assignees', { params: { hostelId: ticket.hostel_id } })
      .then(({ data }) => setPeople(extractData(data) || []))
      .catch(() => setPeople([]));
  }, [ticket, canManage]);

  if (!ticket) return null;
  const issue = ticket.kind === 'issue';
  const base = `/${issue ? 'complaints' : 'maintenance'}/${ticket.id}`;
  const open = ['new', 'assigned', 'working'].includes(ticket.stage);
  const steps = stepsFor(ticket, canManage);
  const assignee = people.find((row) => row.value === Number(ticket.assigned_to) || row.staff_id === Number(ticket.assigned_to));

  const run = async (work) => {
    setBusy(true);
    try {
      const { data } = await work();
      enqueueSnackbar(data?.message || 'Saved', { variant: 'success' });
      onChanged();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };
  const options = { params: { hostelId: ticket.hostel_id } };
  const send = (path, body) => run(() => api.post(`${base}${path}`, body, options));
  /** One-tap changes: the list shows them at once and the dialog closes. */
  const quick = (path, body, patch) => onQuickChange(ticket, patch, () => api.post(`${base}${path}`, body, options));
  const take = (next) => {
    if (next.note || next.cost) setStep(next);
    else quick('/status', { status: next.status }, { stage: stageAfter(next.status) });
  };
  const finishStep = () => send('/status', {
    status: step.status, notes: note.trim(), ...(step.cost && cost !== '' ? { cost: Number(cost) } : {}),
  });

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth PaperProps={{ sx: { borderRadius: 3 } }}>
      <DialogTitle sx={{ pb: 1 }}>
        {ticket.title}
        <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap sx={{ mt: 1 }}>
          <Chip size="small" color={STAGE_COLORS[ticket.stage]} label={STAGE_LABELS[ticket.stage]} />
          <Chip size="small" variant="outlined" label={issue ? 'Tenant issue' : 'PG job'} />
          <StatusChip status={ticket.priority} label={PRIORITY_LABELS[ticket.priority]} />
          {ticket.overdue && <Chip size="small" color="error" label="Late" />}
        </Stack>
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">
            {[ticket.hostel?.name, ticket.room?.room_number && `Room ${ticket.room.room_number}`, ticket.tenant?.full_name].filter(Boolean).join(' · ')}
            {ticket.due ? ` · Finish by ${dayjs(ticket.due).format(issue ? 'DD/MM/YYYY HH:mm' : 'DD/MM/YYYY')}` : ''}
          </Typography>
          {ticket.description && <Typography sx={{ whiteSpace: 'pre-wrap' }}>{ticket.description}</Typography>}
          {ticket.images.length > 0 && (
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
              {ticket.images.map((path) => (
                <Box key={path} component="a" href={getMediaUrl(path)} target="_blank" rel="noreferrer">
                  <Box component="img" loading="lazy" decoding="async" src={getMediaUrl(path)} alt="Photo of the issue" sx={{ width: 88, height: 88, objectFit: 'cover', borderRadius: 1.5 }} />
                </Box>
              ))}
            </Stack>
          )}

          {canManage && !ticket.read_only && open && (
            <TextField
              select size="small" label="Given to" value={assignee?.value || ''} disabled={busy || !people.length}
              onChange={(event) => quick('/assign', { assigned_to: event.target.value }, {
                assignee_name: people.find((row) => row.value === event.target.value)?.name || ticket.assignee_name,
                stage: ticket.stage === 'new' ? 'assigned' : ticket.stage,
              })}
              helperText={people.length ? 'Choosing a name tells that person at once.' : 'Add staff to this PG to give them jobs.'}
            >
              {people.map((row) => <MenuItem key={`${row.staff_id}-${row.value}`} value={row.value}>{row.name} ({row.role})</MenuItem>)}
            </TextField>
          )}
          {(!canManage || !open) && ticket.assignee_name && <Typography variant="body2">Given to {ticket.assignee_name}</Typography>}

          {!issue && ticket.quoted_cost != null && (
            <Typography variant="body2">Quoted cost {formatCurrency(ticket.quoted_cost)}</Typography>
          )}
          {!issue && ticket.stage === 'done' && Number(ticket.cost) > 0 && (
            <Typography variant="body2">Cost {formatCurrency(ticket.cost)}, added to Expenses.</Typography>
          )}
          {!issue && ticket.approval_status === 'pending' && (
            <Alert
              severity="warning"
              action={isOwner ? (
                <>
                  <Button color="inherit" size="small" disabled={busy} onClick={() => send('/approve', { approved: true })}>Approve</Button>
                  <Button color="inherit" size="small" disabled={busy} onClick={() => send('/approve', { approved: false })}>Refuse</Button>
                </>
              ) : null}
            >
              Work cannot start until the owner approves this cost.
            </Alert>
          )}
          {!issue && ticket.approval_status === 'rejected' && <Alert severity="error">The owner refused this cost. Enter a new one.</Alert>}
          {!issue && canManage && open && !ticket.read_only && (
            <Stack direction="row" spacing={1} alignItems="flex-start">
              <TextField
                size="small" type="number" label="Expected cost (₹)" value={quote} onChange={(event) => setQuote(event.target.value)}
                inputProps={{ min: 0 }} helperText={`Above ${formatCurrency(APPROVAL_LIMIT)} needs the owner's approval.`} sx={{ flex: 1 }}
              />
              <Button disabled={busy || quote === '' || Number(quote) < 0} onClick={() => send('/quote', { quoted_cost: Number(quote) })}>Save cost</Button>
            </Stack>
          )}

          {ticket.timeline.length > 0 && (
            <Box>
              <Typography variant="subtitle2" sx={{ mb: 0.5 }}>What happened</Typography>
              {ticket.timeline.map((row) => (
                <Typography key={row.id} variant="body2" color="text.secondary">
                  {dayjs(row.created_at || row.createdAt).format('DD/MM/YYYY HH:mm')} · {ACTION_WORDS[row.action] || row.action}{row.notes && row.notes !== ACTION_WORDS[row.action] ? `: ${row.notes}` : ''}
                </Typography>
              ))}
            </Box>
          )}

          {step && (
            <Stack spacing={1.5} sx={{ p: 1.5, borderRadius: 2, bgcolor: 'action.hover' }}>
              {step.note && <TextField autoFocus size="small" multiline minRows={2} label={step.note} value={note} onChange={(event) => setNote(event.target.value)} />}
              {step.cost && (
                <TextField
                  autoFocus size="small" type="number" label="Final cost (₹)" value={cost} onChange={(event) => setCost(event.target.value)} inputProps={{ min: 0 }}
                  helperText={ticket.quoted_cost != null ? 'Leave empty to use the quoted cost. It is added to Expenses.' : 'Leave empty if it cost nothing. Any cost is added to Expenses.'}
                />
              )}
              <Stack direction="row" spacing={1}>
                <Button variant="contained" color={step.color || 'primary'} disabled={busy || (step.needsNote && !note.trim())} onClick={finishStep}>{step.label}</Button>
                <Button disabled={busy} onClick={() => setStep(null)}>Back</Button>
              </Stack>
            </Stack>
          )}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2, flexWrap: 'wrap', gap: 1 }}>
        {canManage && !ticket.read_only && <Button color="error" disabled={busy} onClick={() => setDeleting(true)} sx={{ mr: 'auto' }}>Delete</Button>}
        {!step && steps.map((next) => (
          <Button key={next.label} variant="outlined" color={next.color || 'primary'} disabled={busy} onClick={() => take(next)}>{next.label}</Button>
        ))}
        <Button disabled={busy} onClick={onClose}>Close</Button>
      </DialogActions>
      <ConfirmDialog
        open={deleting} title="Delete this ticket?" message={`"${ticket.title}" will be removed from the list.`} confirmLabel="Delete" severity="error" loading={busy}
        onConfirm={() => run(() => api.delete(base, options))} onCancel={() => setDeleting(false)}
      />
    </Dialog>
  );
};

export default TicketDialog;
