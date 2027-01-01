import { useState } from 'react';
import {
  Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  IconButton, Tooltip, Typography,
} from '@mui/material';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import { useSnackbar } from 'notistack';
import api, { extractData, getErrorMessage } from '../../services/api';

const formatCode = (code) => String(code || '').replace(/(\d{4})(?=\d)/g, '$1 ');

export default function EyeLinkCodeCard({ hostelId, code, onRegenerated, compact = false }) {
  const { enqueueSnackbar } = useSnackbar();
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      enqueueSnackbar('Vita Eye link code copied', { variant: 'success' });
    } catch {
      enqueueSnackbar('Copy failed. Select the code and copy it.', { variant: 'warning' });
    }
  };

  const regenerate = async () => {
    setSaving(true);
    try {
      const res = await api.post(`/hostels/${hostelId}/eye-link-code/regenerate`);
      const next = extractData(res)?.eye_link_code;
      if (next) onRegenerated?.(next);
      setConfirmOpen(false);
      enqueueSnackbar('New Vita Eye link code issued. Show people a new enrollment QR.', { variant: 'success' });
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Box sx={compact ? { mt: 2, p: 1.5, border: '1px dashed', borderColor: 'divider', borderRadius: 1.5 } : undefined}>
      {compact ? (
        <Typography variant="caption" color="text.secondary" display="block">
          Vita Eye link code
        </Typography>
      ) : (
        <Typography fontWeight={750} sx={{ mb: 0.5 }}>Vita Eye link code</Typography>
      )}
      {!compact && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          Regenerating this code updates Vita Eye automatically. Enrollment links already sent stop working after a regenerate.
        </Typography>
      )}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: compact ? 0 : 1 }}>
        <Typography fontWeight={750} sx={{ fontFamily: 'monospace', fontSize: compact ? '1.05rem' : '1.1rem', letterSpacing: 1, userSelect: 'all' }}>
          {formatCode(code)}
        </Typography>
        <Tooltip title="Copy">
          <IconButton size="small" onClick={copy} aria-label="Copy Vita Eye link code">
            <ContentCopyIcon fontSize="inherit" />
          </IconButton>
        </Tooltip>
      </Box>
      <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
        {compact
          ? 'Keep this private. Regenerating updates Vita Eye automatically.'
          : 'Keep this private. If it leaks, issue a new code. The old QR and link stop working.'}
      </Typography>
      <Button size="small" variant="outlined" color="warning" disabled={saving} onClick={() => setConfirmOpen(true)}>
        Regenerate code
      </Button>
      <Dialog open={confirmOpen} onClose={() => !saving && setConfirmOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Issue a new link code?</DialogTitle>
        <DialogContent>
          <Typography variant="body2">
            The current code and every enrollment link already sent will stop working. Vita Eye will receive the new code automatically.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmOpen(false)} disabled={saving}>Cancel</Button>
          <Button color="warning" variant="contained" onClick={regenerate} disabled={saving}>
            {saving ? <CircularProgress size={18} /> : 'Issue new code'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
