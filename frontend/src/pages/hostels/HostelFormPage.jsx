import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useForm, Controller } from 'react-hook-form';
import {
  Autocomplete, Box, Grid, TextField, Button, MenuItem, CircularProgress, Card, CardContent, Alert,
  Typography, alpha, FormControlLabel, Switch, Checkbox, Stack,
} from '@mui/material';
import CloudUploadIcon from '@mui/icons-material/CloudUpload';
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import { useSnackbar } from 'notistack';
import PageHeader from '../../components/common/PageHeader';
import LoadingSkeleton from '../../components/common/LoadingSkeleton';
import useAuth from '../../hooks/useAuth';
import api, { extractData, getErrorMessage } from '../../services/api';
import { getMediaUrl } from '../../utils/constants';
import { brand } from '../../styles/theme';
import LegacyMediaNotice from '../../components/media/LegacyMediaNotice';
import ImageSourceBar from '../../components/media/ImageSourceBar';
import LocationPinField from '../../components/hostels/LocationPinField';
import { INDIAN_STATES, useIndiaPlaces } from '../../hooks/useIndiaPlaces';
import { bindPhone } from '../../utils/phoneInput';

const LOGO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const LOGO_MAX_BYTES = 2 * 1024 * 1024;

const HostelFormPage = () => {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const { enqueueSnackbar } = useSnackbar();
  const { isSuperAdmin, isOwner, isSupervisor } = useAuth();
  const [loading, setLoading] = useState(isEdit);
  const [submitting, setSubmitting] = useState(false);
  const [logoFile, setLogoFile] = useState(null);
  const [logoPreview, setLogoPreview] = useState('');
  const [logoRemoved, setLogoRemoved] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [legacyImages, setLegacyImages] = useState([]);
  const logoInputRef = useRef(null);

  const { register, handleSubmit, control, reset, watch, setValue, getValues, formState: { errors } } = useForm({
    defaultValues: {
      name: '', name_hi: '', code: '', description: '', description_hi: '', address: '', city: '', area: '', state: '', gender_policy: 'unisex',
      latitude: '', longitude: '',
      pincode: '', country: 'India', total_floors: 1, capacity: 1,
      electricity_charge: 0, security_deposit: 0, notice_period_value: 1, notice_period_unit: 'months',
      booking_model: 'approval_first', advance_percent: 20,
      supervisor_media_upload: true,
      contact_phone: '', contact_email: '', gstin: '', gst_rate: 0,
      sos_warden_phone: '', sos_police_number: '112', sos_notes: '',
      claim_female_warden: false,
      claim_biometric_entry: false,
      claim_ladies_floors: false,
      status: 'pending_approval',
    },
  });

  const currentStatus = watch('status');
  const bookingModel = watch('booking_model');
  const { cities, areas, loadingCities, onPincodeBlur } = useIndiaPlaces({ watch, setValue, getValues });
  const pinField = register('pincode', { required: 'Pincode is required', pattern: { value: /^\d{6}$/, message: 'Enter a 6-digit pincode' } });

  useEffect(() => {
    if (!isEdit) return;
    const fetchHostel = async () => {
      try {
        const { data } = await api.get(`/hostels/${id}`);
        const hostel = extractData(data);
        reset({
          name: hostel.name || '',
          code: hostel.code || '',
          description: hostel.description || '',
          description_hi: hostel.description_hi || '',
          name_hi: hostel.name_hi || '',
          address: hostel.address || '',
          city: hostel.city || '',
          area: hostel.area || '',
          latitude: hostel.latitude == null ? '' : Number(hostel.latitude),
          longitude: hostel.longitude == null ? '' : Number(hostel.longitude),
          gender_policy: hostel.gender_policy || 'unisex',
          state: hostel.state || '',
          pincode: hostel.pincode || '',
          country: hostel.country || 'India',
          total_floors: hostel.total_floors || 1,
          capacity: hostel.capacity == null || hostel.capacity === '' ? 1 : Number(hostel.capacity),
          security_deposit: hostel.security_deposit || 0,
          notice_period_unit: hostel.notice_period_unit === 'days' ? 'days' : 'months',
          notice_period_value: hostel.notice_period_unit === 'days'
            ? (hostel.notice_period_days || 0)
            : (hostel.notice_period_months ?? 1),
          booking_model: hostel.booking_model || 'approval_first',
          advance_percent: hostel.advance_percent == null ? 20 : Number(hostel.advance_percent),
          supervisor_media_upload: hostel.supervisor_media_upload !== false,
          contact_phone: hostel.contact_phone || '',
          contact_email: hostel.contact_email || '',
          gstin: hostel.gstin || '',
          gst_rate: hostel.gst_rate == null ? 0 : Number(hostel.gst_rate),
          sos_warden_phone: hostel.sos_warden_phone || '',
          sos_police_number: hostel.sos_police_number || '112',
          sos_notes: hostel.sos_notes || '',
          claim_female_warden: Boolean(hostel.claim_female_warden),
          claim_biometric_entry: Boolean(hostel.claim_biometric_entry),
          claim_ladies_floors: Boolean(hostel.claim_ladies_floors),
          status: hostel.status || 'pending_approval',
        });
        setLogoPreview(hostel.logo ? getMediaUrl(hostel.logo) : '');
        setLogoFile(null);
        setLogoRemoved(false);
        setLegacyImages(Array.isArray(hostel.images) ? hostel.images.filter(Boolean) : []);
      } catch (err) {
        enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
        navigate('/hostels');
      } finally {
        setLoading(false);
      }
    };
    fetchHostel();
  }, [id, isEdit, reset, navigate, enqueueSnackbar]);

  const acceptLogo = (file) => {
    if (!file) return;
    if (!LOGO_TYPES.includes(file.type) || file.size > LOGO_MAX_BYTES) {
      enqueueSnackbar('Use a PNG, JPG, WEBP, or GIF under 2 MB', { variant: 'warning' });
      return;
    }
    setLogoFile(file);
    setLogoRemoved(false);
    setLogoPreview(URL.createObjectURL(file));
  };

  const clearLogo = () => {
    setLogoFile(null);
    setLogoPreview('');
    setLogoRemoved(true);
    if (logoInputRef.current) logoInputRef.current.value = '';
  };

  const onSubmit = async (formData) => {
    setSubmitting(true);
    try {
      const safetyKeys = ['claim_female_warden', 'claim_biometric_entry', 'claim_ladies_floors'];
      const payload = new FormData();
      Object.entries(formData).forEach(([key, value]) => {
        if (key === 'status' && !isSuperAdmin) return;
        if (safetyKeys.includes(key)) return;
        if (value === undefined || value === null) return;
        payload.append(key, value);
      });
      if (logoFile) payload.append('logo', logoFile);
      else if (logoRemoved) payload.append('remove_logo', 'true');

      let hostelId = id;
      if (isEdit) {
        await api.put(`/hostels/${id}`, payload);
        enqueueSnackbar('Hostel updated successfully', { variant: 'success' });
      } else {
        const { data } = await api.post('/hostels', payload);
        hostelId = extractData(data)?.id;
        const message = data?.message || (isSuperAdmin
          ? 'Hostel created successfully'
          : 'Branch submitted for Super Admin approval');
        enqueueSnackbar(message, { variant: 'success' });
      }
      if (hostelId && (isOwner || isSuperAdmin)) {
        await api.put(`/hostels/${hostelId}/safety-claims`, {
          female_warden: Boolean(formData.claim_female_warden),
          biometric_entry: Boolean(formData.claim_biometric_entry),
          ladies_floors: Boolean(formData.claim_ladies_floors),
        }).catch(() => null);
      }
      navigate('/hostels');
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <LoadingSkeleton variant="form" />;

  return (
    <Box>
      <PageHeader
        title={isEdit ? (isSuperAdmin ? 'Edit Hostel' : 'Edit Branch') : isSuperAdmin ? 'Add Hostel' : 'Add Branch'}
        breadcrumbs={[
          { label: 'Hostels', path: '/hostels' },
          { label: isEdit ? 'Edit' : isSuperAdmin ? 'New' : 'New Branch' },
        ]}
        subtitle={!isEdit && !isSuperAdmin ? 'New branches require Super Admin approval before going live' : undefined}
      />

      {!isEdit && !isSuperAdmin && (
        <Alert severity="info" sx={{ mb: 2 }}>
          After you create this branch, its status will be <strong>Pending Approval</strong> until a Super Admin reviews and activates it.
        </Alert>
      )}

      {isEdit && currentStatus === 'pending_approval' && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          This branch is waiting for Super Admin approval.
        </Alert>
      )}

      {isEdit && currentStatus === 'rejected' && (
        <Alert severity="error" sx={{ mb: 2 }}>
          This branch registration was rejected by Super Admin.
        </Alert>
      )}

      <LegacyMediaNotice images={legacyImages} />

      <Card>
        <CardContent>
          <Box component="form" onSubmit={handleSubmit(onSubmit)}>
            <Grid container spacing={2}>
              <Grid item xs={12}>
                <Box
                  onClick={() => logoInputRef.current?.click()}
                  onDragOver={(event) => { event.preventDefault(); setDragOver(true); }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(event) => {
                    event.preventDefault();
                    setDragOver(false);
                    acceptLogo(event.dataTransfer.files?.[0]);
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') logoInputRef.current?.click();
                  }}
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 2,
                    p: 1.5,
                    borderRadius: 2,
                    cursor: 'pointer',
                    border: '1.5px dashed',
                    borderColor: dragOver ? brand.teal : alpha(brand.navy, 0.2),
                    bgcolor: dragOver ? alpha(brand.teal, 0.08) : alpha(brand.navy, 0.03),
                  }}
                >
                  <Box
                    sx={{
                      width: 72,
                      height: 72,
                      borderRadius: 2,
                      flexShrink: 0,
                      overflow: 'hidden',
                      display: 'grid',
                      placeItems: 'center',
                      bgcolor: '#fff',
                      border: `1px solid ${alpha(brand.navy, 0.08)}`,
                    }}
                  >
                    {logoPreview ? (
                      <Box component="img" src={logoPreview} alt="Branch logo preview" sx={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                    ) : (
                      <ImageOutlinedIcon sx={{ color: alpha(brand.navy, 0.35) }} />
                    )}
                  </Box>
                  <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Typography fontWeight={700} sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                      <CloudUploadIcon fontSize="small" color="primary" />
                      Branch logo
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      Drop an image, choose from the gallery, or use the camera. Square PNG or JPG looks best. Max 2 MB.
                    </Typography>
                    <ImageSourceBar
                      multiple={false}
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      libraryLabel="Choose logo"
                      cameraLabel="Use camera"
                      onFiles={(files) => acceptLogo(files?.[0])}
                    />
                    {logoFile && (
                      <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
                        {logoFile.name}
                      </Typography>
                    )}
                  </Box>
                  {logoPreview && (
                    <Button
                      size="small"
                      color="inherit"
                      onClick={(event) => { event.stopPropagation(); clearLogo(); }}
                    >
                      Remove
                    </Button>
                  )}
                </Box>
                <input
                  ref={logoInputRef}
                  type="file"
                  hidden
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={(event) => acceptLogo(event.target.files?.[0])}
                />
              </Grid>
              <Grid item xs={12} md={6}>
                <TextField fullWidth label="Hostel Name" {...register('name', { required: 'Name is required' })} error={!!errors.name} helperText={errors.name?.message} />
              </Grid>
              <Grid item xs={12} md={6}>
                <TextField fullWidth label="Code" {...register('code')} />
              </Grid>
              <Grid item xs={12}>
                <TextField fullWidth label="Description (English)" multiline rows={2} {...register('description')} />
              </Grid>
              <Grid item xs={12} md={6}>
                <TextField fullWidth label="Name (Hindi, optional)" {...register('name_hi')} helperText="Shown when seekers switch to हिन्दी" />
              </Grid>
              <Grid item xs={12} md={6}>
                <TextField fullWidth label="Description (Hindi, optional)" multiline rows={2} {...register('description_hi')} />
              </Grid>
              <Grid item xs={12}>
                <TextField fullWidth label="Address" {...register('address', { required: 'Address is required' })} error={!!errors.address} helperText={errors.address?.message} />
              </Grid>
              <Grid item xs={12} md={4}>
                <Controller
                  name="state"
                  control={control}
                  rules={{ required: 'State is required' }}
                  render={({ field }) => (
                    <TextField
                      select
                      fullWidth
                      label="State"
                      value={field.value || ''}
                      onChange={(event) => {
                        field.onChange(event.target.value);
                        setValue('city', '');
                      }}
                      error={!!errors.state}
                      helperText={errors.state?.message}
                    >
                      <MenuItem value="">Select state</MenuItem>
                      {INDIAN_STATES.map((name) => <MenuItem key={name} value={name}>{name}</MenuItem>)}
                    </TextField>
                  )}
                />
              </Grid>
              <Grid item xs={12} md={4}>
                <Controller
                  name="city"
                  control={control}
                  rules={{ required: 'City is required' }}
                  render={({ field }) => (
                    <Autocomplete
                      options={cities}
                      value={field.value || null}
                      onChange={(_, value) => field.onChange(value || '')}
                      disabled={!watch('state')}
                      sx={{ width: '100%' }}
                      renderInput={(params) => (
                        <TextField
                          {...params}
                          fullWidth
                          label="City"
                          required
                          error={!!errors.city}
                          helperText={errors.city?.message || (loadingCities ? 'Loading districts…' : 'Official district')}
                        />
                      )}
                    />
                  )}
                />
              </Grid>
              <Grid item xs={12} md={4}>
                <TextField
                  fullWidth
                  label="Pincode"
                  {...pinField}
                  onBlur={(event) => {
                    pinField.onBlur(event);
                    onPincodeBlur(event);
                  }}
                  error={!!errors.pincode}
                  helperText={errors.pincode?.message || 'India Post pincode'}
                />
              </Grid>
              <Grid item xs={12} md={8}>
                <Controller
                  name="area"
                  control={control}
                  render={({ field }) => (
                    <Autocomplete
                      freeSolo
                      openOnFocus
                      forcePopupIcon={areas.length > 0}
                      options={areas}
                      value={field.value || ''}
                      onChange={(_, value) => field.onChange(value || '')}
                      onInputChange={(_, value, reason) => {
                        if (reason === 'input' || reason === 'clear') field.onChange(value || '');
                      }}
                      sx={{ width: '100%' }}
                      renderInput={(params) => (
                        <TextField
                          {...params}
                          fullWidth
                          label="Area"
                          helperText={areas.length ? `Official post offices (${areas.length}) for this pincode. A typed area is kept.` : 'Enter the pincode to load official areas'}
                        />
                      )}
                    />
                  )}
                />
              </Grid>
              <Grid item xs={12} md={4}>
                <Controller
                  name="gender_policy"
                  control={control}
                  render={({ field }) => (
                    <TextField select fullWidth label="Guest gender" {...field}>
                      <MenuItem value="unisex">Unisex / co-ed</MenuItem>
                      <MenuItem value="male">Men</MenuItem>
                      <MenuItem value="female">Women</MenuItem>
                    </TextField>
                  )}
                />
              </Grid>
              <Grid item xs={12}>
                <LocationPinField
                  latitude={watch('latitude')}
                  longitude={watch('longitude')}
                  address={watch('address')}
                  area={watch('area')}
                  city={watch('city')}
                  state={watch('state')}
                  onChange={(lat, lng) => {
                    setValue('latitude', lat, { shouldDirty: true });
                    setValue('longitude', lng, { shouldDirty: true });
                  }}
                />
              </Grid>
              {(isOwner || isSuperAdmin) && (
                <Grid item xs={12}>
                  <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 0.5 }}>
                    Safety claims
                  </Typography>
                  <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
                    Declared by you; Vita Stay must verify before seekers see badges. Ladies-only is the guest gender above.
                  </Typography>
                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} flexWrap="wrap">
                    <Controller
                      name="claim_female_warden"
                      control={control}
                      render={({ field }) => (
                        <FormControlLabel
                          control={<Checkbox checked={Boolean(field.value)} onChange={(e) => field.onChange(e.target.checked)} />}
                          label="Female warden"
                        />
                      )}
                    />
                    <Controller
                      name="claim_biometric_entry"
                      control={control}
                      render={({ field }) => (
                        <FormControlLabel
                          control={<Checkbox checked={Boolean(field.value)} onChange={(e) => field.onChange(e.target.checked)} />}
                          label="Biometric entry"
                        />
                      )}
                    />
                    <Controller
                      name="claim_ladies_floors"
                      control={control}
                      render={({ field }) => (
                        <FormControlLabel
                          control={<Checkbox checked={Boolean(field.value)} onChange={(e) => field.onChange(e.target.checked)} />}
                          label="Ladies-only floors"
                        />
                      )}
                    />
                  </Stack>
                </Grid>
              )}
              <Grid item xs={12} md={4}>
                <TextField fullWidth label="Country" {...register('country')} />
              </Grid>
              <Grid item xs={12} md={4}>
                <TextField fullWidth label="Total Floors" type="number" {...register('total_floors', { valueAsNumber: true })} />
              </Grid>
              <Grid item xs={12} md={4}>
                <TextField
                  fullWidth
                  label="Capacity"
                  type="number"
                  inputProps={{ min: 1 }}
                  {...register('capacity', {
                    valueAsNumber: true,
                    required: 'Required',
                    min: { value: 1, message: 'At least 1 bed' },
                    validate: (value) => Number.isInteger(Number(value)) || 'At least 1 bed',
                  })}
                  error={!!errors.capacity}
                  helperText={errors.capacity?.message || 'Beds this PG can hold'}
                />
              </Grid>
              <Grid item xs={12} md={4}>
                <TextField fullWidth label="Security Deposit (₹)" type="number" {...register('security_deposit', { valueAsNumber: true })} />
              </Grid>
              <Grid item xs={12} md={4}>
                <TextField
                  fullWidth
                  label="Notice period"
                  type="number"
                  inputProps={{ min: 0 }}
                  {...register('notice_period_value', { valueAsNumber: true, min: { value: 0, message: 'Invalid' } })}
                  error={!!errors.notice_period_value}
                  helperText={errors.notice_period_value?.message || 'Tenant notice period before vacating'}
                />
              </Grid>
              <Grid item xs={12} md={4}>
                <Controller
                  name="notice_period_unit"
                  control={control}
                  render={({ field }) => (
                    <TextField select fullWidth label="Notice period in" {...field}>
                      <MenuItem value="days">Days</MenuItem>
                      <MenuItem value="months">Months</MenuItem>
                    </TextField>
                  )}
                />
              </Grid>
              <Grid item xs={12} md={4}>
                <Controller
                  name="booking_model"
                  control={control}
                  render={({ field }) => (
                    <TextField
                      select
                      fullWidth
                      label="How guests book"
                      helperText="Seekers see this on search and the listing page."
                      {...field}
                    >
                      <MenuItem value="approval_first">Request to book — pay does not occupy until you Confirm</MenuItem>
                      <MenuItem value="instant">Instant book — pay occupies the bed</MenuItem>
                      <MenuItem value="request_advance">Hold with advance — guest pays a percent; you still Confirm</MenuItem>
                    </TextField>
                  )}
                />
              </Grid>
              {bookingModel === 'request_advance' && (
                <Grid item xs={12} md={4}>
                  <TextField
                    fullWidth
                    label="Advance percent"
                    type="number"
                    inputProps={{ min: 1, max: 100, step: 1 }}
                    {...register('advance_percent', { valueAsNumber: true, min: 1, max: 100 })}
                    helperText="Percent of first month + deposit to hold. Not platform commission."
                  />
                </Grid>
              )}
              {(isOwner || isSuperAdmin) && (
                <Grid item xs={12}>
                  <Controller
                    name="supervisor_media_upload"
                    control={control}
                    render={({ field }) => (
                      <FormControlLabel
                        control={(
                          <Switch
                            checked={field.value !== false}
                            onChange={(event) => field.onChange(event.target.checked)}
                            color="primary"
                          />
                        )}
                        label="Supervisors may upload listing photos for this branch"
                      />
                    )}
                  />
                  <Typography variant="caption" color="text.secondary" display="block" sx={{ ml: 0.5, mt: -0.5 }}>
                    On by default — the warden usually has the phone camera. Turn off if only you or Vita tech should change public photos.
                  </Typography>
                </Grid>
              )}
              {isSupervisor && (
                <Grid item xs={12}>
                  <Alert severity="info">
                    Listing photo upload for this branch is controlled by the owner. You can upload when they leave it on.
                  </Alert>
                </Grid>
              )}
              <Grid item xs={12} md={6}>
                <TextField fullWidth label="Contact Phone" {...bindPhone(register, 'contact_phone', errors)} />
              </Grid>
              <Grid item xs={12} md={6}>
                <TextField fullWidth label="Contact Email" type="email" {...register('contact_email')} />
              </Grid>
              <Grid item xs={12} md={6}>
                <TextField fullWidth label="GSTIN" helperText="Leave blank if not registered. Never a placeholder." {...register('gstin')} />
              </Grid>
              <Grid item xs={12} md={6}>
                <Controller
                  name="gst_rate"
                  control={control}
                  render={({ field }) => (
                    <TextField select fullWidth label="GST %" helperText="Applied only when GSTIN is set. CGST + SGST on the print." {...field}>
                      <MenuItem value={0}>0</MenuItem>
                      <MenuItem value={5}>5</MenuItem>
                      <MenuItem value={12}>12</MenuItem>
                      <MenuItem value={18}>18</MenuItem>
                    </TextField>
                  )}
                />
              </Grid>
              <Grid item xs={12} md={4}>
                <TextField
                  fullWidth
                  label="SOS warden phone"
                  {...bindPhone(register, 'sos_warden_phone', errors, {
                    hint: 'Shown on resident SOS. 10 digits. Falls back to contact phone if empty.',
                  })}
                />
              </Grid>
              <Grid item xs={12} md={4}>
                <TextField
                  fullWidth
                  label="SOS police number"
                  helperText="Default 112 — opens the resident’s dialer only."
                  {...register('sos_police_number')}
                />
              </Grid>
              <Grid item xs={12} md={4}>
                <TextField
                  fullWidth
                  label="SOS notes"
                  helperText="Optional tip shown under Emergency (e.g. night desk)."
                  {...register('sos_notes')}
                />
              </Grid>
              {isSuperAdmin && (
                <Grid item xs={12} md={4}>
                  <Controller
                    name="status"
                    control={control}
                    render={({ field }) => (
                      <TextField
                        select
                        fullWidth
                        label="Status"
                        helperText="Operations only (active / hold). Not the seeker listing — publish from Photos."
                        {...field}
                      >
                        <MenuItem value="pending_approval">Pending Approval</MenuItem>
                        <MenuItem value="active">Active</MenuItem>
                        <MenuItem value="inactive">Inactive</MenuItem>
                        <MenuItem value="maintenance">Maintenance</MenuItem>
                        <MenuItem value="on_hold">On Hold</MenuItem>
                        <MenuItem value="rejected">Rejected</MenuItem>
                      </TextField>
                    )}
                  />
                </Grid>
              )}
            </Grid>

            <Box sx={{ display: 'flex', gap: 2, mt: 3 }}>
              <Button variant="outlined" onClick={() => navigate('/hostels')}>Cancel</Button>
              <Button type="submit" variant="contained" disabled={submitting}>
                {submitting
                  ? <CircularProgress size={24} />
                  : isEdit
                    ? (isSuperAdmin ? 'Update Hostel' : 'Update Branch')
                    : isSuperAdmin
                      ? 'Create Hostel'
                      : 'Submit Branch for Approval'}
              </Button>
            </Box>
          </Box>
        </CardContent>
      </Card>
    </Box>
  );
};

export default HostelFormPage;
