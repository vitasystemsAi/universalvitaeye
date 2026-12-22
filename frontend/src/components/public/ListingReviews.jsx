/**
 * BIC-043 — public reviews on a listing (newest first).
 */
import { useEffect, useState } from 'react';
import { Box, Typography, Rating, alpha } from '@mui/material';
import api, { extractData } from '../../services/api';
import { brand } from '../../styles/theme';

const ListingReviews = ({ idOrSlug }) => {
  const [data, setData] = useState({ items: [], rating_avg: null, rating_count: 0 });

  useEffect(() => {
    if (!idOrSlug) return undefined;
    let cancelled = false;
    api.get(`/public/listings/${encodeURIComponent(idOrSlug)}/reviews`)
      .then(({ data: res }) => {
        if (!cancelled) setData(extractData(res) || { items: [] });
      })
      .catch(() => {
        if (!cancelled) setData({ items: [], rating_avg: null, rating_count: 0 });
      });
    return () => { cancelled = true; };
  }, [idOrSlug]);

  if (!data.rating_count) return null;

  return (
    <Box sx={{ mt: 3, mb: 2 }}>
      <Typography fontWeight={800} sx={{ color: brand.navy, mb: 0.5 }}>
        Guest reviews
      </Typography>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5 }}>
        <Rating value={Number(data.rating_avg) || 0} precision={0.1} readOnly size="small" />
        <Typography variant="body2" color="text.secondary">
          {Number(data.rating_avg).toFixed(1)} · {data.rating_count} review{data.rating_count === 1 ? '' : 's'}
        </Typography>
      </Box>
      <Box sx={{ display: 'grid', gap: 1.25 }}>
        {(data.items || []).map((row) => (
          <Box
            key={row.id}
            sx={{
              p: 1.5,
              borderRadius: 2,
              border: `1px solid ${alpha(brand.navy, 0.08)}`,
              bgcolor: '#fff',
            }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
              <Rating value={row.rating} readOnly size="small" />
              <Typography variant="body2" fontWeight={700} sx={{ color: brand.navy }}>
                {row.author?.first_name || 'Guest'}
                {row.author?.last_initial ? ` ${row.author.last_initial}` : ''}
              </Typography>
            </Box>
            {row.body && (
              <Typography variant="body2" color="text.secondary">{row.body}</Typography>
            )}
            {row.owner_reply && (
              <Typography variant="body2" sx={{ mt: 1, pl: 1.5, borderLeft: `3px solid ${brand.teal}` }}>
                PG reply: {row.owner_reply}
              </Typography>
            )}
          </Box>
        ))}
      </Box>
    </Box>
  );
};

export default ListingReviews;
