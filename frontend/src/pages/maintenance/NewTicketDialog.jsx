import { useEffect, useState } from 'react';
import {
  Autocomplete, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField, ToggleButton, ToggleButtonGroup,
} from '@mui/material';
import { useSnackbar } from 'notistack';
import DateField from '../../components/common/DateField';
import api, { extractData, extractPaginated, getErrorMessage } from '../../services/api';
import { COMPLAINT_CATEGORIES, PRIORITY, PRIORITY_LABELS } from '../../utils/constants';

const JOB_TYPES = [['room_repair', 'Room repair'], ['electric', 'Electric'], ['plumbing', 'Plumbing'], ['painting', 'Painting'], ['furniture', 'Furniture'], ['other', 'Other']];
const EMPTY = { title: '', description: '', category: 'other', type: 'other', priority: 'medium', scheduled_date: '', assigned_to: '', room: null, resident: null };

/** The desk adds a tenant's issue told by phone or in person, or the PG's own job. */
const NewTicketDialog = ({ open, hostels, onClose, onSaved }) => {
  const { enqueueSnackbar } = useSnackbar();
  const [kind, setKind] = useState('issue');
  const [hostelId, setHostelId] = useState('');
  const [form, setForm] = useState(EMPTY);
  const [residents, setResidents] = useState([]);
  const [rooms, setRooms] = useState([]);
  const [people, setPeople] = useState([]);
  const [saving, setSaving] = useState(false);
  const set = (field) => (event) => setForm((old) => ({ ...old, [field]: event.target.value }));

  useEffect(() => {
    if (!open) return;
    setForm(EMPTY);
    setKind('issue');
    setHostelId(hostels[0]?.id || '');
  }, [open, hostels]);

  useEffect(() => {
    if (!open || !hostelId) return;
    setForm((old) => ({ ...old, room: null, resident: null, assigned_to: '' }));
    const params = { hostelId };
    api.get('/visitors/residents', { params }).then(({ data }) => setResidents(extractData(data) || [])).catch(() => setResidents([]));
    api.get('/rooms', { params: { ...params, limit: 1000 } }).then(({ data }) => setRooms(extractPaginated(data).data || [])).catch(() => setRooms([]));
    api.get('/maintenance/assignees', { params }).then(({ data }) => setPeople(extractData(data) || [])).catch(() => setPeople([]));
  }, [open, hostelId]);

  const issue = kind === 'issue';
  const ready = hostelId && form.title.trim() && (!issue || form.resident);

  const save = async () => {
    setSaving(true);
    try {
      const shared = { hostel_id: Number(hostelId), title: form.title.trim(), description: form.description.trim(), priority: form.priority };
      if (issue) await api.post('/complaints', { ...shared, tenant_id: form.resident.id, category: form.category });
      else {
        await api.post('/maintenance', {
          ...shared, type: form.type, scheduled_date: form.scheduled_date || null, room_id: form.room?.id || null, assigned_to: form.assigned_to || null,
        });
      }
      enqueueSnackbar('Ticket added', { variant: 'success' });
      onSaved();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={saving ? undefined : onClose} maxWidth="sm" fullWidth PaperProps={{ sx: { borderRadius: 3 } }}>
      <DialogTitle>New ticket</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <ToggleButtonGroup exclusive size="small" fullWidth value={kind} onChange={(_, value) => value && setKind(value)}>
            <ToggleButton value="issue">A tenant&apos;s room issue</ToggleButton>
            <ToggleButton value="job">A PG job</ToggleButton>
          </ToggleButtonGroup>
          {hostels.length > 1 && (
            <TextField select label="PG" value={hostelId} onChange={(event) => setHostelId(event.target.value)}>
              {hostels.map((row) => <MenuItem key={row.id} value={row.id}>{row.name}</MenuItem>)}
            </TextField>
          )}
          {issue ? (
            <Autocomplete
              options={residents} value={form.resident} onChange={(_, resident) => setForm((old) => ({ ...old, resident }))}
              getOptionLabel={(row) => `${row.full_name}${row.room_number ? ` · Room ${row.room_number}` : ''}`}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              renderOption={(props, row) => <li {...props} key={row.id}>{row.full_name}{row.room_number ? ` · Room ${row.room_number}` : ''}</li>}
              renderInput={(params) => <TextField {...params} required label="Tenant" placeholder="Type a name or room" />}
            />
          ) : (
            <Autocomplete
              options={rooms} value={form.room} onChange={(_, room) => setForm((old) => ({ ...old, room }))}
              getOptionLabel={(row) => String(row.room_number)} isOptionEqualToValue={(a, b) => a.id === b.id}
              renderOption={(props, row) => <li {...props} key={row.id}>{row.room_number}</li>}
              renderInput={(params) => <TextField {...params} label="Room (leave empty for the building)" />}
            />
          )}
          <TextField required label="What needs to be done" value={form.title} onChange={set('title')} inputProps={{ maxLength: 255 }} />
          <TextField label="Details" multiline minRows={2} value={form.description} onChange={set('description')} />
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            {issue ? (
              <TextField select fullWidth label="Type" value={form.category} onChange={set('category')}>
                {COMPLAINT_CATEGORIES.map((row) => <MenuItem key={row.value} value={row.value}>{row.label}</MenuItem>)}
              </TextField>
            ) : (
              <TextField select fullWidth label="Type" value={form.type} onChange={set('type')}>
                {JOB_TYPES.map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
              </TextField>
            )}
            <TextField select fullWidth label="Priority" value={form.priority} onChange={set('priority')}>
              {Object.values(PRIORITY).map((value) => <MenuItem key={value} value={value}>{PRIORITY_LABELS[value]}</MenuItem>)}
            </TextField>
          </Stack>
          {!issue && (
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <DateField fullWidth label="Finish by" value={form.scheduled_date} onChange={(value) => setForm((old) => ({ ...old, scheduled_date: value }))} helperText="dd/mm/yyyy" />
              <TextField select fullWidth label="Give to" value={form.assigned_to} onChange={set('assigned_to')}>
                <MenuItem value="">Decide later</MenuItem>
                {people.map((row) => <MenuItem key={`${row.staff_id}-${row.value}`} value={row.value}>{row.name} ({row.role})</MenuItem>)}
              </TextField>
            </Stack>
          )}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={saving}>Cancel</Button>
        <Button variant="contained" onClick={save} disabled={saving || !ready}>{saving ? 'Saving…' : 'Add ticket'}</Button>
      </DialogActions>
    </Dialog>
  );
};

export default NewTicketDialog;
