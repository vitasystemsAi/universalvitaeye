import { useState } from 'react';
import { Alert, Autocomplete, Box, Button, MenuItem, TextField, Typography } from '@mui/material';
import FaceEnrollDialog from './FaceEnrollDialog';

const nameOf = (row) => row.full_name
  || [row.first_name || row.user?.first_name, row.last_name || row.user?.last_name].filter(Boolean).join(' ')
  || row.employee_id || `#${row.id}`;
const placeOf = (row) => (row.room?.room_number ? `Room ${row.room.room_number}` : row.designation || '');

/** Pick a tenant or staff member to get the QR that registers only their face. */
export default function EnrollLinkCard({ hostelId, residents, staff, linkLive = false, onEnrolled }) {
  const [type, setType] = useState('resident');
  const [person, setPerson] = useState(null);
  const [path, setPath] = useState('');
  const open = () => setPath(type === 'staff'
    ? `/staff/${person.id}/face-enrollment`
    : `/tenants/${person.id}/face-enrollment?hostelId=${hostelId}&source=${person.source || 'branch'}`);

  return (
    <Box>
      <Typography fontWeight={750} sx={{ mb: 0.5 }}>Face enrollment QR</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
        Each person has their own QR and link. No code is sent. Choose the person, then let them scan it or send them the link.
      </Typography>
      {!linkLive && <Alert severity="info" sx={{ mb: 1.5 }}>Test the Vita Eye connection first, so the saved face can come back here.</Alert>}
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, alignItems: 'center' }}>
        <TextField select size="small" label="Person type" value={type} sx={{ minWidth: 130 }} onChange={(event) => { setType(event.target.value); setPerson(null); }}>
          <MenuItem value="resident">Tenant</MenuItem>
          <MenuItem value="staff">Staff</MenuItem>
        </TextField>
        <Autocomplete
          size="small"
          sx={{ flex: '1 1 220px', maxWidth: 360 }}
          options={type === 'staff' ? staff : residents}
          value={person}
          onChange={(_event, next) => setPerson(next)}
          getOptionLabel={(row) => [nameOf(row), placeOf(row)].filter(Boolean).join(' · ')}
          getOptionKey={(row) => row.id}
          isOptionEqualToValue={(a, b) => a.id === b.id}
          renderInput={(params) => <TextField {...params} label="Person" />}
        />
        <Button variant="contained" disabled={!person} onClick={open}>Show QR</Button>
      </Box>
      <FaceEnrollDialog path={path} onClose={() => setPath('')} onEnrolled={onEnrolled} />
    </Box>
  );
}
