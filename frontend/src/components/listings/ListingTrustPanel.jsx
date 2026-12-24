import { useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import {
  Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle,
  Divider, MenuItem, Rating, Stack, TextField, Typography, alpha,
} from '@mui/material';
import FlagOutlinedIcon from '@mui/icons-material/FlagOutlined';
import PolicyOutlinedIcon from '@mui/icons-material/PolicyOutlined';
import RateReviewOutlinedIcon from '@mui/icons-material/RateReviewOutlined';
import { useSnackbar } from 'notistack';
import api, { extractData, getErrorMessage } from '../../services/api';
import { brand } from '../../styles/theme';

const cardSx = {
  p: { xs: 2, md: 2.5 },
  borderRadius: 2.5,
  bgcolor: '#fff',
  border: `1px solid ${alpha(brand.navy, 0.08)}`,
};

const REPORT_REASONS = [
  { value: 'fake_photos', label: 'Fake or misleading photos' },
  { value: 'wrong_price', label: 'Wrong rent or deposit' },
  { value: 'unavailable', label: 'Property closed or unavailable' },
  { value: 'fraud', label: 'Suspected scam or fraud' },
  { value: 'other', label: 'Other issue' },
];

const ListingTrustPanel = ({ idOrSlug, hostelName }) => {
  const { enqueueSnackbar } = useSnackbar();
  const [reviews, setReviews] = useState([]);
  const [refundPolicy, setRefundPolicy] = useState(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reason, setReason] = useState('fake_photos');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (idOrSlug && !String(idOrSlug).startsWith('rds-')) {
      api.get(`/public/listings/${idOrSlug}/reviews`)
        .then(({ data }) => {
          if (cancelled) return;
          const payload = extractData(data);
          setReviews(Array.isArray(payload) ? payload : (payload?.items || payload?.reviews || []));
        })
        .catch(() => { if (!cancelled) setReviews([]); });
    }
    api.get('/public/refund-policy')
      .then(({ data }) => {
        if (!cancelled) setRefundPolicy(extractData(data));
      })
      .catch(() => { if (!cancelled) setRefundPolicy(null); });
    return () => { cancelled = true; };
  }, [idOrSlug]);

  const submitReport = async () => {
    setSubmitting(true);
    try {
      await api.post(`/public/listings/${idOrSlug}/report`, {
        reason,
        details: details.trim() || undefined,
      });
      enqueueSnackbar('Thanks — our team will review this listing.', { variant: 'success' });
      setReportOpen(false);
      setDetails('');
      setReason('fake_photos');
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {/* Reviews */}
      <Box id="reviews" sx={cardSx}>
        <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1.25 }}>
          <RateReviewOutlinedIcon fontSize="small" sx={{ color: brand.navy }} />
          <Typography fontWeight={800} sx={{ color: brand.navy, letterSpacing: '-0.02em' }}>
            Guest reviews ({reviews.length})
          </Typography>
        </Stack>
        {reviews.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            No reviews yet for this PG. Verified residents can share feedback after moving in.
          </Typography>
        ) : (
          <Stack spacing={1.5} divider={<Divider />}>
            {reviews.slice(0, 6).map((rev) => (
              <Box key={rev.id}>
                <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.25 }}>
                  <Rating value={Number(rev.rating) || 0} readOnly size="small" />
                  <Typography variant="caption" color="text.secondary" fontWeight={600}>
                    {rev.author_name || rev.reviewer_name || 'Verified resident'}
                  </Typography>
                </Stack>
                <Typography variant="body2">{rev.comment || rev.body || rev.text}</Typography>
              </Box>
            ))}
          </Stack>
        )}
      </Box>

      {/* Refund / Cancellation Policy */}
      <Box id="refund-policy" sx={cardSx}>
        <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
          <PolicyOutlinedIcon fontSize="small" sx={{ color: brand.navy }} />
          <Typography fontWeight={800} sx={{ color: brand.navy, letterSpacing: '-0.02em' }}>
            Cancellation & refund policy
          </Typography>
        </Stack>
        {refundPolicy?.tiers?.length ? (
          <Stack spacing={0.75} sx={{ mb: 1 }}>
            {refundPolicy.tiers.map((tier, idx) => (
              <Typography key={idx} variant="body2" color="text.secondary">
                • {tier.label || tier.summary || `${tier.refund_pct ?? tier.percent}% refund`}
              </Typography>
            ))}
          </Stack>
        ) : (
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            {refundPolicy?.summary
              || 'Booking refunds follow the published cancellation policy. Rent already collected is settled directly with the PG owner.'}
          </Typography>
        )}
        <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap" sx={{ mt: 1 }}>
          <Chip
            component={RouterLink}
            to="/legal/cancellation"
            clickable
            size="small"
            variant="outlined"
            label="Read full cancellation policy"
          />
          <Button
            size="small"
            color="inherit"
            startIcon={<FlagOutlinedIcon fontSize="small" />}
            onClick={() => setReportOpen(true)}
            sx={{ ml: 'auto', color: alpha(brand.navy, 0.72), fontWeight: 600 }}
          >
            Report listing
          </Button>
        </Stack>
      </Box>

      <Dialog open={reportOpen} onClose={() => { if (!submitting) setReportOpen(false); }} maxWidth="xs" fullWidth>
        <DialogTitle>Report {hostelName || 'listing'}</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} sx={{ mt: 1 }}>
            <TextField
              select
              fullWidth
              size="small"
              label="Reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            >
              {REPORT_REASONS.map((item) => (
                <MenuItem key={item.value} value={item.value}>{item.label}</MenuItem>
              ))}
            </TextField>
            <TextField
              fullWidth
              multiline
              rows={3}
              label="Details (optional)"
              placeholder="Share what looked wrong so our team can verify it quickly."
              value={details}
              onChange={(e) => setDetails(e.target.value)}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setReportOpen(false)} disabled={submitting}>Cancel</Button>
          <Button variant="contained" color="error" disabled={submitting} onClick={submitReport}>
            {submitting ? 'Submitting…' : 'Submit report'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default ListingTrustPanel;
