/**
 * BIC-040 — seeker ID + selfie + emergency contact before check-in / confirm.
 */
import { useEffect, useState } from 'react';
import {
  Alert, Box, Button, MenuItem, TextField, Typography, alpha,
} from '@mui/material';
import { useSnackbar } from 'notistack';
import api, { extractData, getErrorMessage } from '../../services/api';
import { brand } from '../../styles/theme';
import { phoneInputProps, tenDigits } from '../../utils/phoneInput';

const ID_OPTIONS = [
  { value: 'aadhar', label: 'Aadhaar' },
  { value: 'pan', label: 'PAN' },
  { value: 'passport', label: 'Passport' },
  { value: 'driving_license', label: 'Driving licence' },
  { value: 'voter_id', label: 'Voter ID' },
];

const SeekerKycPanel = () => {
  const { enqueueSnackbar } = useSnackbar();
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    id_type: 'aadhar',
    id_number: '',
    emergency_contact_name: '',
    emergency_contact_phone: '',
    emergency_contact_relation: '',
  });
  const [photo, setPhoto] = useState(null);
  const [idDoc, setIdDoc] = useState(null);

  const load = () => {
    api.get('/seeker/kyc')
      .then(({ data }) => setStatus(extractData(data)))
      .catch(() => setStatus({ status: 'none', complete: false }));
  };

  useEffect(() => { load(); }, []);

  const onSubmit = async (event) => {
    event.preventDefault();
    if (!photo) {
      enqueueSnackbar('Add a clear face photo', { variant: 'warning' });
      return;
    }
    setBusy(true);
    try {
      const body = new FormData();
      Object.entries(form).forEach(([key, value]) => body.append(key, value));
      body.append('photo', photo);
      if (idDoc) body.append('id_doc', idDoc);
      const res = await api.post('/seeker/kyc', body);
      setStatus(extractData(res.data));
      setForm((prev) => ({ ...prev, id_number: '' }));
      setPhoto(null);
      setIdDoc(null);
      enqueueSnackbar('KYC submitted', { variant: 'success' });
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const complete = Boolean(status?.complete);

  return (
    <Box
      component="form"
      onSubmit={onSubmit}
      sx={{
        mb: 3,
        p: 2,
        borderRadius: 2,
        bgcolor: '#fff',
        border: `1px solid ${alpha(brand.navy, 0.1)}`,
      }}
    >
      <Typography fontWeight={800} sx={{ color: brand.navy, mb: 0.5 }}>
        Guest KYC
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
        ID, a face photo, and an emergency contact are required before the PG can hand over keys.
        Aadhaar stays encrypted and never appears on public listings.
      </Typography>

      {complete ? (
        <Alert severity="success" sx={{ mb: 1 }}>
          KYC on file ({status.id_type}
          {status.id_mask ? ` · ${status.id_mask}` : ''}). Emergency: {status.emergency_contact_name}
          {' '}({status.emergency_contact_phone}).
        </Alert>
      ) : (
        <Alert severity="warning" sx={{ mb: 1.5 }}>
          Complete KYC so your booking is not stuck as pending verification.
        </Alert>
      )}

      <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
        <TextField
          select
          label="ID type"
          size="small"
          value={form.id_type}
          onChange={(e) => setForm((prev) => ({ ...prev, id_type: e.target.value }))}
        >
          {ID_OPTIONS.map((opt) => (
            <MenuItem key={opt.value} value={opt.value}>{opt.label}</MenuItem>
          ))}
        </TextField>
        <TextField
          label="ID number"
          size="small"
          required
          value={form.id_number}
          onChange={(e) => setForm((prev) => ({ ...prev, id_number: e.target.value }))}
          helperText={status?.id_mask && !form.id_number ? `On file: ${status.id_mask}` : ' '}
        />
        <TextField
          label="Emergency contact name"
          size="small"
          required
          value={form.emergency_contact_name}
          onChange={(e) => setForm((prev) => ({ ...prev, emergency_contact_name: e.target.value }))}
        />
        <TextField
          label="Emergency mobile"
          size="small"
          required
          value={form.emergency_contact_phone}
          onChange={(e) => setForm((prev) => ({ ...prev, emergency_contact_phone: tenDigits(e.target.value) }))}
          inputProps={phoneInputProps}
          helperText="10 digits"
        />
        <TextField
          label="Relation"
          size="small"
          required
          value={form.emergency_contact_relation}
          onChange={(e) => setForm((prev) => ({ ...prev, emergency_contact_relation: e.target.value }))}
          sx={{ gridColumn: { sm: '1 / -1' } }}
        />
        <Button variant="outlined" component="label" sx={{ justifyContent: 'flex-start' }}>
          {photo ? photo.name : 'Face photo *'}
          <input hidden accept="image/*" type="file" onChange={(e) => setPhoto(e.target.files?.[0] || null)} />
        </Button>
        <Button variant="outlined" component="label" sx={{ justifyContent: 'flex-start' }}>
          {idDoc ? idDoc.name : 'ID scan (optional)'}
          <input hidden accept="image/*,.pdf" type="file" onChange={(e) => setIdDoc(e.target.files?.[0] || null)} />
        </Button>
      </Box>

      <Button type="submit" variant="contained" disabled={busy} sx={{ mt: 2 }}>
        {complete ? 'Update KYC' : 'Submit KYC'}
      </Button>
    </Box>
  );
};

export default SeekerKycPanel;
