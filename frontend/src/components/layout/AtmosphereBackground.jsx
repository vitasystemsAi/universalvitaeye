import { memo } from 'react';
import { Box, alpha } from '@mui/material';
import { brand } from '../../styles/theme';

/**
 * Sign-in canvas. The same building photograph as the public home,
 * held under a navy wash so the wordmark and the form stay readable.
 */
const AtmosphereBackground = () => (
  <Box
    aria-hidden
    data-surface="canvas"
    sx={{
      position: 'absolute',
      inset: 0,
      zIndex: 0,
      overflow: 'hidden',
      pointerEvents: 'none',
      bgcolor: brand.navy,
    }}
  >
    <Box
      component="img"
      src="/images/demo/exterior-1.jpg"
      alt=""
      sx={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        objectFit: 'cover',
        objectPosition: 'center 28%',
      }}
    />
    <Box
      sx={{
        position: 'absolute',
        inset: 0,
        background: `linear-gradient(102deg, ${alpha(brand.navy, 0.58)} 0%, ${alpha(brand.navy, 0.72)} 36%, ${alpha(brand.navy, 0.9)} 58%, ${brand.navy} 78%)`,
      }}
    />
  </Box>
);

export default memo(AtmosphereBackground);
