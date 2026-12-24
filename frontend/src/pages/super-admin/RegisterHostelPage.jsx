import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm, Controller } from 'react-hook-form';
import {
  Autocomplete, Box, Grid, TextField, Button, MenuItem, CircularProgress, Card, CardContent,
  Typography, FormGroup, FormControlLabel, Checkbox, Divider, IconButton, InputAdornment,
} from '@mui/material';
import Visibility from '@mui/icons-material/Visibility';
import VisibilityOff from '@mui/icons-material/VisibilityOff';
import { useSnackbar } from 'notistack';
import PageHeader from '../../components/common/PageHeader';
import LocationPinField from '../../components/hostels/LocationPinField';
import api, { extractData, getErrorMessage } from '../../services/api';
import { INDIAN_STATES, useIndiaPlaces } from '../../hooks/useIndiaPlaces';
import { bindPhone } from '../../utils/phoneInput';
import {
  HOSTEL_FEATURES,
  DEFAULT_HOSTEL_FEATURES,
  AMENITY_OPTIONS,
} from '../../utils/constants';

const RegisterHostelPage = () => {
  const navigate = useNavigate();
  const { enqueueSnackbar } = useSnackbar();
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [features, setFeatures] = useState({ ...DEFAULT_HOSTEL_FEATURES });
  const [amenities, setAmenities] = useState(['WiFi', 'CCTV', 'Power Backup']);

  const { register, handleSubmit, control, watch, setValue, getValues, formState: { errors } } = useForm({
    defaultValues: {
      owner_first_name: '',
      owner_last_name: '',
      owner_email: '',
      owner_password: '',
      owner_phone: '',
      name: '',
      code: '',
      description: '',
      address: '',
      city: '',
      area: '',
      gender_policy: 'unisex',
      state: '',
      pincode: '',
      country: 'India',
      latitude: '',
      longitude: '',
      total_floors: 1,
      capacity: 1,
      plan: 'silver',
      security_deposit: 0,
      notice_period_value: 1,
      notice_period_unit: 'months',
      contact_phone: '',
      contact_email: '',
      status: 'pending_approval',
    },
  });

  const { cities, areas, loadingCities, onPincodeBlur } = useIndiaPlaces({ watch, setValue, getValues });
  const pinField = register('pincode', {
    required: 'Required',
    pattern: { value: /^\d{6}$/, message: 'Enter a 6-digit pincode' },
  });

  const toggleFeature = (key) => {
    setFeatures((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleAmenity = (amenity) => {
    setAmenities((prev) =>
      prev.includes(amenity) ? prev.filter((a) => a !== amenity) : [...prev, amenity]
    );
  };

  const onSubmit = async (formData) => {
    setSubmitting(true);
    try {
      const res = await api.post('/super-admin/hostels', {
        owner: {
          first_name: formData.owner_first_name,
          last_name: formData.owner_last_name,
          email: formData.owner_email,
          password: formData.owner_password,
          phone: formData.owner_phone || undefined,
        },
        hostel: {
          name: formData.name,
          code: formData.code || undefined,
          description: formData.description || undefined,
          address: formData.address,
          city: formData.city,
          area: formData.area || undefined,
          gender_policy: formData.gender_policy,
          state: formData.state,
          pincode: formData.pincode,
          country: formData.country,
          total_floors: formData.total_floors,
          capacity: formData.capacity,
          plan: formData.plan,
          security_deposit: formData.security_deposit,
          notice_period_value: formData.notice_period_value,
          notice_period_unit: formData.notice_period_unit,
          ...(formData.latitude !== '' && formData.longitude !== ''
            ? { latitude: Number(formData.latitude), longitude: Number(formData.longitude) }
            : {}),
          contact_phone: formData.contact_phone || formData.owner_phone,
          contact_email: formData.contact_email || formData.owner_email,
          status: formData.status,
          amenities,
          features,
        },
      }, { timeout: 120000 });
      const hostel = extractData(res);
      if (formData.status === 'pending_approval') {
        enqueueSnackbar('Hostel submitted for approval. After Approve, open Media to verify the owner and publish.', { variant: 'success' });
        navigate('/hostels?status=pending_approval');
        return;
      }
      enqueueSnackbar('Hostel registered. Finish owner verification, photos, then publish.', { variant: 'success' });
      if (hostel?.id) navigate(`/hostels/${hostel.id}/media`);
      else navigate('/hostels');
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Box>
      <PageHeader
        title="Register New Hostel"
        subtitle="Create owner account, hostel profile, amenities and module features"
        breadcrumbs={[
          { label: 'Dashboard', path: '/dashboard/super-admin' },
          { label: 'Register Hostel' },
        ]}
      />

      <Box component="form" onSubmit={handleSubmit(onSubmit)}>
        <Card sx={{ mb: 2 }}>
          <CardContent>
            <Typography variant="h6" fontWeight={600} gutterBottom>Owner Account</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              Login credentials for the hostel owner
            </Typography>
            <Grid container spacing={2}>
              <Grid item xs={12} md={6}>
                <TextField fullWidth label="First Name" {...register('owner_first_name', { required: 'Required' })} error={!!errors.owner_first_name} helperText={errors.owner_first_name?.message} />
              </Grid>
              <Grid item xs={12} md={6}>
                <TextField fullWidth label="Last Name" {...register('owner_last_name', { required: 'Required' })} error={!!errors.owner_last_name} helperText={errors.owner_last_name?.message} />
              </Grid>
              <Grid item xs={12} md={6}>
                <TextField fullWidth label="Owner Email" type="email" {...register('owner_email', { required: 'Required' })} error={!!errors.owner_email} helperText={errors.owner_email?.message} />
              </Grid>
              <Grid item xs={12} md={6}>
                <TextField
                  fullWidth
                  label="Owner Password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  {...register('owner_password', { required: 'Required', minLength: { value: 6, message: 'Min 6 characters' } })}
                  error={!!errors.owner_password}
                  helperText={errors.owner_password?.message}
                  InputProps={{
                    endAdornment: (
                      <InputAdornment position="end">
                        <IconButton
                          type="button"
                          edge="end"
                          size="small"
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          onClick={() => setShowPassword((current) => !current)}
                        >
                          {showPassword ? <VisibilityOff fontSize="small" /> : <Visibility fontSize="small" />}
                        </IconButton>
                      </InputAdornment>
                    ),
                  }}
                />
              </Grid>
              <Grid item xs={12} md={6}>
                <TextField fullWidth label="Owner Phone" {...bindPhone(register, 'owner_phone', errors)} />
              </Grid>
            </Grid>
          </CardContent>
        </Card>

        <Card sx={{ mb: 2 }}>
          <CardContent>
            <Typography variant="h6" fontWeight={600} gutterBottom>Hostel Details</Typography>
            <Grid container spacing={2}>
              <Grid item xs={12} md={6}>
                <TextField fullWidth label="Hostel Name" {...register('name', { required: 'Required' })} error={!!errors.name} helperText={errors.name?.message} />
              </Grid>
              <Grid item xs={12} md={6}>
                <TextField fullWidth label="Code" {...register('code')} />
              </Grid>
              <Grid item xs={12}>
                <TextField fullWidth label="Description" multiline rows={2} {...register('description')} />
              </Grid>
              <Grid item xs={12}>
                <TextField fullWidth label="Address" {...register('address', { required: 'Required' })} error={!!errors.address} helperText={errors.address?.message} />
              </Grid>
              <Grid item xs={12} md={4}>
                <Controller
                  name="state"
                  control={control}
                  rules={{ required: 'Required' }}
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
                  rules={{ required: 'Required' }}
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
                    <TextField select fullWidth label="Guest gender" InputLabelProps={{ shrink: true }} {...field}>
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
              <Grid item xs={12} md={6}>
                <TextField fullWidth label="Contact Phone" {...bindPhone(register, 'contact_phone', errors)} />
              </Grid>
              <Grid item xs={12} md={6}>
                <TextField fullWidth label="Contact Email" type="email" {...register('contact_email')} />
              </Grid>
              <Grid item xs={12} md={4}>
                <Controller
                  name="plan"
                  control={control}
                  render={({ field }) => (
                    <TextField
                      select
                      fullWidth
                      label="Plan"
                      helperText="Silver is the default so this PG can be listed after approval, KYC, and photos. Choose Regular only for management-only."
                      {...field}
                    >
                      <MenuItem value="regular">Regular</MenuItem>
                      <MenuItem value="silver">Silver</MenuItem>
                      <MenuItem value="gold">Gold</MenuItem>
                    </TextField>
                  )}
                />
              </Grid>
              <Grid item xs={12} md={4}>
                <Controller
                  name="status"
                  control={control}
                  render={({ field }) => (
                    <TextField
                      select
                      fullWidth
                      label="Status"
                      helperText="Pending Approval shows Approve and Reject on Hostels. Active PGs skip that step."
                      {...field}
                    >
                      <MenuItem value="pending_approval">Pending Approval</MenuItem>
                      <MenuItem value="active">Active</MenuItem>
                      <MenuItem value="inactive">Inactive</MenuItem>
                      <MenuItem value="maintenance">Maintenance</MenuItem>
                      <MenuItem value="on_hold">On Hold</MenuItem>
                    </TextField>
                  )}
                />
              </Grid>
            </Grid>
          </CardContent>
        </Card>

        <Card sx={{ mb: 2 }}>
          <CardContent>
            <Typography variant="h6" fontWeight={600} gutterBottom>Amenities</Typography>
            <FormGroup row>
              {AMENITY_OPTIONS.map((amenity) => (
                <FormControlLabel
                  key={amenity}
                  control={<Checkbox checked={amenities.includes(amenity)} onChange={() => toggleAmenity(amenity)} />}
                  label={amenity}
                />
              ))}
            </FormGroup>

            <Divider sx={{ my: 2 }} />

            <Typography variant="h6" fontWeight={600} gutterBottom>Module Features</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
              Enable or disable modules available for this hostel
            </Typography>
            <FormGroup row>
              {HOSTEL_FEATURES.map((feature) => (
                <FormControlLabel
                  key={feature.key}
                  control={<Checkbox checked={Boolean(features[feature.key])} onChange={() => toggleFeature(feature.key)} />}
                  label={feature.label}
                  sx={{ minWidth: 180 }}
                />
              ))}
            </FormGroup>
          </CardContent>
        </Card>

        <Box sx={{ display: 'flex', gap: 2 }}>
          <Button variant="outlined" onClick={() => navigate('/hostels')}>Cancel</Button>
          <Button type="submit" variant="contained" disabled={submitting}>
            {submitting ? <CircularProgress size={24} /> : 'Register Hostel'}
          </Button>
        </Box>
      </Box>
    </Box>
  );
};

export default RegisterHostelPage;
