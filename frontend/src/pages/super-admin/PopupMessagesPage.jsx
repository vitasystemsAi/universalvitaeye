/** Festival wishes, offers and news that clients see after they log in. */
import { useCallback, useEffect, useState } from 'react';
import dayjs from 'dayjs';
import {
  Box, Button, Card, Chip, CircularProgress, Typography,
} from '@mui/material';
import { useSnackbar } from 'notistack';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import PageHeader from '../../components/common/PageHeader';
import { daysShown, frequencyLabel, popupState } from '../../components/popups/popupForm';
import { PRESETS } from '../../components/popups/popupPresets';
import api, { extractData, extractPaginated, getErrorMessage } from '../../services/api';
import PopupEditor, { AUDIENCES } from './PopupEditor';

const when = (value) => dayjs(value).format('DD/MM/YYYY, h:mm A');

const STATES = {
  showing: ['success', 'Showing now'],
  scheduled: ['info', 'Scheduled'],
  ended: ['default', 'Ended'],
  draft: ['default', 'Off'],
};

/** Every PG, page by page. */
const loadHostels = async () => {
  const rows = [];
  for (let page = 1; ; page += 1) {
    const { data, pagination } = extractPaginated(await api.get('/super-admin/hostels', { params: { page, limit: 100 } }));
    rows.push(...data.map(({ id, name }) => ({ id, name })));
    if (!data.length || page >= pagination.totalPages) return rows;
  }
};

const PopupMessagesPage = () => {
  const { enqueueSnackbar } = useSnackbar();
  const [popups, setPopups] = useState(null);
  const [hostels, setHostels] = useState([]);
  const [editor, setEditor] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(null);

  const showError = useCallback((err) => enqueueSnackbar(getErrorMessage(err), { variant: 'error' }), [enqueueSnackbar]);
  const load = useCallback(() => api.get('/super-admin/login-popups')
    .then((res) => setPopups(extractData(res)))
    .catch((err) => { setPopups((prev) => prev || []); showError(err); }), [showError]);

  useEffect(() => {
    load();
    loadHostels().then(setHostels, showError);
  }, [load, showError]);

  const change = async (row, work, done) => {
    setBusy(row.id);
    try {
      await work();
      enqueueSnackbar(done, { variant: 'success' });
      await load();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(null);
      setDeleting(null);
    }
  };

  if (editor) {
    return (
      <Box>
        <PageHeader
          title={editor.start && !editor.copy ? 'Edit popup message' : 'New popup message'}
          subtitle="People see this in the middle of the screen after they log in."
        />
        <PopupEditor
          {...editor}
          hostels={hostels}
          onCancel={() => setEditor(null)}
          onDone={() => { setEditor(null); load(); }}
        />
      </Box>
    );
  }

  const audience = (row) => {
    const people = AUDIENCES.filter(({ role }) => row.roles.includes(role)).map(({ label }) => label).join(', ');
    if (!row.hostelIds) return `${people} in all PGs`;
    const only = row.hostelIds.length === 1 && hostels.find((hostel) => hostel.id === row.hostelIds[0])?.name;
    return `${people} in ${only || `${row.hostelIds.length} PGs`}`;
  };

  return (
    <Box>
      <PageHeader
        title="Popup messages"
        subtitle="Festival wishes, offers and news that clients see after they log in."
        actionLabel="New message"
        onAction={() => setEditor({ start: null })}
      />
      {!popups && <Box sx={{ display: 'grid', placeItems: 'center', py: 8 }}><CircularProgress /></Box>}
      {popups && !popups.length && (
        <Card sx={{ p: 5, textAlign: 'center' }}>
          <Typography fontWeight={700}>No popup messages yet</Typography>
          <Typography color="text.secondary" sx={{ mt: 0.5 }}>Choose New message and start from a festival or announcement template.</Typography>
        </Card>
      )}
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'repeat(2, minmax(0, 1fr))' } }}>
        {(popups || []).map((row) => {
          const state = popupState(row);
          const [color, label] = STATES[state];
          const days = daysShown(state === 'showing' ? null : row.startsAt, row.endsAt);
          return (
            <Card key={row.id} sx={{ display: 'flex' }}>
              <Box sx={{ width: 12, flexShrink: 0, background: `linear-gradient(${row.design.from}, ${row.design.accent})` }} />
              <Box sx={{ p: 2, minWidth: 0, flex: 1 }}>
                <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
                  <Typography component="h2" fontWeight={700} noWrap sx={{ minWidth: 0 }}>{row.title}</Typography>
                  <Chip size="small" color={color} label={label} />
                </Box>
                <Typography variant="body2" sx={{ mt: 0.5, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{row.message}</Typography>
                <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1 }}>
                  {PRESETS.find((preset) => preset.template === row.template)?.name || row.template} · {audience(row)} · {frequencyLabel(row)}
                </Typography>
                <Typography variant="caption" color="text.secondary" component="p">
                  {row.startsAt ? `From ${when(row.startsAt)}` : 'Starts straight away'}
                  {row.endsAt ? `, until ${when(row.endsAt)}` : ', no end date'}
                  {state !== 'ended' && days && ` (${days} ${days === 1 ? 'day' : 'days'}${state === 'showing' ? ' left' : ''})`}
                </Typography>
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: 1.5 }}>
                  {state !== 'ended' && (
                    <Button
                      size="small"
                      variant={row.isActive ? 'outlined' : 'contained'}
                      disabled={busy === row.id}
                      onClick={() => change(row, () => api.patch(`/super-admin/login-popups/${row.id}/active`, { isActive: !row.isActive }), row.isActive ? 'Message stopped.' : 'Message is on.')}
                    >
                      {row.isActive ? 'Stop' : 'Send to clients'}
                    </Button>
                  )}
                  <Button size="small" onClick={() => setEditor({ start: row })}>Edit</Button>
                  <Button size="small" onClick={() => setEditor({ start: row, copy: true })}>Use again</Button>
                  <Button size="small" onClick={() => setDeleting(row)}>Delete</Button>
                </Box>
              </Box>
            </Card>
          );
        })}
      </Box>
      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete this message?"
        message={`“${deleting?.title}” is removed and people stop seeing it.`}
        confirmLabel="Delete"
        loading={busy !== null}
        onCancel={() => setDeleting(null)}
        onConfirm={() => change(deleting, () => api.delete(`/super-admin/login-popups/${deleting.id}`), 'Message deleted.')}
      />
    </Box>
  );
};

export default PopupMessagesPage;
