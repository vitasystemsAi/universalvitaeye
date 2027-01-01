/**
 * Public legal pages served from /api/platform/pages/:slug.
 */
import { useEffect, useState } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';
import { Alert, Box, Typography } from '@mui/material';
import api, { extractData, getErrorMessage } from '../../services/api';
import { brand } from '../../styles/theme';

const LegalPage = () => {
  const { slug } = useParams();
  const [page, setPage] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setPage(null);
    setError('');
    api.get(`/platform/pages/${slug}`)
      .then(({ data }) => {
        if (!cancelled) setPage(extractData(data));
      })
      .catch((err) => {
        if (!cancelled) setError(getErrorMessage(err));
      });
    return () => { cancelled = true; };
  }, [slug]);

  useEffect(() => {
    if (page?.title) document.title = `${page.title} · Vita Stay`;
  }, [page]);

  return (
    <Box sx={{ maxWidth: 760, mx: 'auto' }}>
      <Typography component="h1" sx={{ fontWeight: 800, fontSize: { xs: '1.8rem', md: '2.1rem' }, color: brand.navy, letterSpacing: '-0.03em' }}>
        {page?.title || 'Legal'}
      </Typography>
      {error ? <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert> : null}
      {(page?.body || '').split('\n\n').filter(Boolean).map((paragraph) => (
        <Typography key={paragraph.slice(0, 40)} sx={{ mt: 2, lineHeight: 1.6 }}>
          {paragraph}
        </Typography>
      ))}
      <Box sx={{ display: 'flex', gap: 2, mt: 3, flexWrap: 'wrap' }}>
        {slug !== 'privacy' && <Typography className="tap-link" component={RouterLink} to="/legal/privacy" sx={{ color: brand.navy }}>Privacy</Typography>}
        {slug !== 'terms' && <Typography className="tap-link" component={RouterLink} to="/legal/terms" sx={{ color: brand.navy }}>Terms</Typography>}
        {slug !== 'cookies' && <Typography className="tap-link" component={RouterLink} to="/legal/cookies" sx={{ color: brand.navy }}>Cookies</Typography>}
      </Box>
    </Box>
  );
};

export default LegalPage;
