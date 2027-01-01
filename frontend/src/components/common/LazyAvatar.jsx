/**
 * An Avatar whose photo is fetched only when it is near the screen. MUI's own `src` downloads the
 * photo straight away, even with loading="lazy". Shows `children` when there is no photo or it fails.
 */
import { useState } from 'react';
import { Avatar } from '@mui/material';

const LazyAvatar = ({ src, alt = '', children, ...props }) => {
  const [failedSrc, setFailedSrc] = useState(null);
  return (
    <Avatar {...props}>
      {src && src !== failedSrc ? (
        <img
          loading="lazy"
          decoding="async"
          src={src}
          alt={alt}
          onError={() => setFailedSrc(src)}
          style={{ width: '100%', height: '100%', objectFit: 'cover', textAlign: 'center' }}
        />
      ) : children}
    </Avatar>
  );
};

export default LazyAvatar;
