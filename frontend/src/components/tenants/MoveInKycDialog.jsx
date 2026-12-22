import { useState } from 'react';
import {
  Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, TextField, Typography,
} from '@mui/material';

const ID_TYPES = [
  { value: 'aadhar', label: 'Aadhaar' },
  { value: 'pan', label: 'PAN' },
  { value: 'passport', label: 'Passport' },
  { value: 'driving_license', label: 'Driving licence' },
  { value: 'voter_id', label: 'Voter ID' },
];

/** Owner or supervisor records the ID. Check-in stays blocked until this is saved. */
const MoveInKycDialog = ({ open, residentName, saving, onClose, onConfirm }) => {
  const [idType, setIdType] = useState('aadhar');
  const [idNumber, setIdNumber] = useState('');

  const close = () => {
    if (saving) return;
    setIdNumber('');
    onClose?.();
  };

  return (
    <Dialog open={open} onClose={close} fullWidth maxWidth="xs">
      <DialogTitle>Record ID before move-in</DialogTitle>
      <DialogContent>
        <Typography variant="body2" sx={{ mb: 2 }}>
          {residentName ? `${residentName} cannot move in until an ID is on file. ` : 'This resident cannot move in until an ID is on file. '}
          The owner or supervisor records it here. Guests do not submit KYC when they register.
        </Typography>
        <TextField
          select
          fullWidth
          label="ID type"
          value={idType}
          onChange={(event) => setIdType(event.target.value)}
          sx={{ mb: 2 }}
        >
          {ID_TYPES.map((row) => <MenuItem key={row.value} value={row.value}>{row.label}</MenuItem>)}
        </TextField>
        <TextField
          fullWidth
          label="ID number"
          value={idNumber}
          onChange={(event) => setIdNumber(event.target.value)}
          autoFocus
        />
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={saving}>Cancel</Button>
        <Button
          variant="contained"
          disabled={saving || idNumber.trim().length < 6}
          onClick={() => onConfirm({ id_type: idType, id_number: idNumber.trim() })}
        >
          {saving ? 'Saving…' : 'Save ID and check in'}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default MoveInKycDialog;
