/**
 * Guest seeker signup (BKG-001). Separate from /auth/login.
 */
import { useState } from 'react';
import { Link as RouterLink, useNavigate, useSearchParams } from 'react-router-dom';
import { useDispatch } from 'react-redux';
import {
  Alert, Box, Button, Checkbox, CircularProgress, FormControlLabel, IconButton, InputAdornment, Link, TextField, Typography, alpha,
} from '@mui/material';
import Visibility from '@mui/icons-material/Visibility';
import VisibilityOff from '@mui/icons-material/VisibilityOff';
import { useSnackbar } from 'notistack';
import authService from '../../services/authService';
import { auth } from '../../services/firebase';
import { createUserWithEmailAndPassword, sendEmailVerification } from 'firebase/auth';
import { setCredentials } from '../../redux/slices/authSlice';
import { brand } from '../../styles/theme';
import { MOBILE_REGEX } from '../../utils/constants';
import { phoneInputProps, tenDigits } from '../../utils/phoneInput';
import { seekerCardSx, seekerFieldSx, seekerSubtitleSx, seekerTitleSx } from './seekerAuthStyles';
import { saveLegalChoice } from '../../utils/legalConsent';

const safeNext = (value) => (value && value.startsWith('/') && !value.startsWith('//') ? value : '/account');

const SeekerRegisterPage = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { enqueueSnackbar } = useSnackbar();
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [devNote, setDevNote] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [form, setForm] = useState({
    first_name: '',
    last_name: '',
    email: '',
    phone: '',
    password: '',
    email_otp: '',
    phone_otp: '',
  });

  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));

  const sendCodes = async (event) => {
    event.preventDefault();
    setError('');
    if (!acceptedTerms) {
      setError('Tick the terms, privacy policy, and cookie policy to continue');
      return;
    }
    const digits = String(form.phone).replace(/\D/g, '');
    const mobile = digits.length >= 10 ? digits.slice(-10) : digits;
    if (!MOBILE_REGEX.test(mobile)) {
      setError('Enter a 10-digit Indian mobile number');
      return;
    }
    setBusy(true);
    try {
      try {
        const cred = await createUserWithEmailAndPassword(auth, form.email, form.password);
        await sendEmailVerification(cred.user);
      } catch {
        // Ignore if already registered in Firebase or network restricted
      }
      const result = await authService.requestSeekerOtp({ email: form.email, phone: form.phone });
      if (result?.dev_codes) {
        setForm((prev) => ({
          ...prev,
          email_otp: result.dev_codes.email,
          phone_otp: result.dev_codes.phone,
        }));
        setDevNote('Mail and SMS are not configured, so the codes are filled in. Press Create account.');
      } else {
        setDevNote('');
        enqueueSnackbar('Codes sent to email and mobile', { variant: 'success' });
      }
      setStep(2);
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Could not send codes');
    } finally {
      setBusy(false);
    }
  };

  const createAccount = async (event) => {
    event.preventDefault();
    setError('');
    if (!acceptedTerms) {
      setError('Tick the terms, privacy policy, and cookie policy to continue');
      return;
    }
    setBusy(true);
    try {
      const data = await authService.registerSeeker({ ...form, accepted_terms: true });
      saveLegalChoice('accepted');
      dispatch(setCredentials(data));
      enqueueSnackbar('Account created', { variant: 'success' });
      navigate(safeNext(params.get('next')), { replace: true });
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Could not create account');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box component="form" onSubmit={step === 1 ? sendCodes : createAccount} noValidate sx={{ ...seekerCardSx, maxWidth: 520 }}>
      <Typography sx={seekerTitleSx}>Guest account</Typography>
      <Typography sx={seekerSubtitleSx}>
        For booking a bed. Staff sign in on the operator page.
      </Typography>

      {error && <Alert severity="error" sx={{ mb: 2.5, borderRadius: 2 }} onClose={() => setError('')}>{error}</Alert>}

      {step === 1 ? (
        <>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 2, mb: 2 }}>
            <TextField required label="First name" value={form.first_name} onChange={set('first_name')} sx={seekerFieldSx} />
            <TextField required label="Last name" value={form.last_name} onChange={set('last_name')} sx={seekerFieldSx} />
          </Box>
          <TextField required fullWidth type="email" label="Email" value={form.email} onChange={set('email')} sx={{ ...seekerFieldSx, mb: 2 }} />
          <TextField required fullWidth label="Mobile" value={form.phone} onChange={(event) => setForm((prev) => ({ ...prev, phone: tenDigits(event.target.value) }))} inputProps={phoneInputProps} helperText="10 digits starting with 6, 7, 8 or 9" sx={{ ...seekerFieldSx, mb: 2 }} />
          <TextField
            required
            fullWidth
            type={showPassword ? 'text' : 'password'}
            label="Password"
            value={form.password}
            onChange={set('password')}
            helperText="At least 8 characters"
            sx={{ ...seekerFieldSx, mb: 2.5 }}
            InputProps={{
              endAdornment: (
                <InputAdornment position="end">
                  <IconButton type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword((v) => !v)} edge="end">
                    {showPassword ? <VisibilityOff /> : <Visibility />}
                  </IconButton>
                </InputAdornment>
              ),
            }}
          />
          <FormControlLabel
            sx={{ alignItems: 'flex-start', mb: 2, ml: 0 }}
            control={
              <Checkbox
                checked={acceptedTerms}
                onChange={(event) => setAcceptedTerms(event.target.checked)}
                inputProps={{ 'aria-label': 'Agree to the terms' }}
                sx={{ pt: 0.25 }}
              />
            }
            label={(
              <Typography variant="body2" sx={{ color: alpha(brand.navy, 0.8), lineHeight: 1.45 }}>
                I agree to the{' '}
                <Link component={RouterLink} to="/legal/terms" onClick={(event) => event.stopPropagation()}>terms</Link>,{' '}
                <Link component={RouterLink} to="/legal/privacy" onClick={(event) => event.stopPropagation()}>privacy policy</Link>, and{' '}
                <Link component={RouterLink} to="/legal/cookies" onClick={(event) => event.stopPropagation()}>cookie policy</Link>.
              </Typography>
            )}
          />
          <Button type="submit" fullWidth variant="contained" size="large" disabled={busy || !acceptedTerms} sx={{ fontWeight: 800, py: 1.25 }}>
            {busy ? <CircularProgress size={22} color="inherit" /> : 'Send email and mobile codes'}
          </Button>
        </>
      ) : (
        <>
          {devNote && <Alert severity="info" sx={{ mb: 2, borderRadius: 2 }}>{devNote}</Alert>}
          <Typography variant="body2" sx={{ color: alpha(brand.navy, 0.75), mb: 2 }}>
            Enter <strong>either</strong> the email code <strong>or</strong> the mobile code to verify your account.
          </Typography>
          <TextField fullWidth label="Email code (optional if mobile code entered)" value={form.email_otp} onChange={set('email_otp')} inputProps={{ maxLength: 6 }} sx={{ ...seekerFieldSx, mb: 2 }} />
          <TextField fullWidth label="Mobile code (optional if email code entered)" value={form.phone_otp} onChange={set('phone_otp')} inputProps={{ maxLength: 6 }} sx={{ ...seekerFieldSx, mb: 2 }} />
          <FormControlLabel
            sx={{ alignItems: 'flex-start', mb: 2, ml: 0 }}
            control={
              <Checkbox
                checked={acceptedTerms}
                onChange={(event) => setAcceptedTerms(event.target.checked)}
                inputProps={{ 'aria-label': 'Agree to the terms' }}
                sx={{ pt: 0.25 }}
              />
            }
            label={(
              <Typography variant="body2" sx={{ color: alpha(brand.navy, 0.8), lineHeight: 1.45 }}>
                I agree to the{' '}
                <Link component={RouterLink} to="/legal/terms" onClick={(event) => event.stopPropagation()}>terms</Link>,{' '}
                <Link component={RouterLink} to="/legal/privacy" onClick={(event) => event.stopPropagation()}>privacy policy</Link>, and{' '}
                <Link component={RouterLink} to="/legal/cookies" onClick={(event) => event.stopPropagation()}>cookie policy</Link>.
              </Typography>
            )}
          />
          <Button type="submit" fullWidth variant="contained" size="large" disabled={busy || !acceptedTerms} sx={{ fontWeight: 800, py: 1.25 }}>
            {busy ? <CircularProgress size={22} color="inherit" /> : 'Create account'}
          </Button>
          <Button type="button" fullWidth sx={{ mt: 1 }} onClick={() => setStep(1)} disabled={busy}>
            Back
          </Button>
        </>
      )}

      <Typography sx={{ mt: 3, color: alpha(brand.navy, 0.65) }}>
        Already have an account?{' '}
        <Link component={RouterLink} to={`/account/login${params.get('next') ? `?next=${encodeURIComponent(params.get('next'))}` : ''}`} fontWeight={700}>
          Sign in
        </Link>
      </Typography>
      <Typography sx={{ mt: 1, color: alpha(brand.navy, 0.5), fontSize: 13 }}>
        Operator / resident?{' '}
        <Link component={RouterLink} to="/auth/login">Staff login</Link>
      </Typography>
    </Box>
  );
};

export default SeekerRegisterPage;
