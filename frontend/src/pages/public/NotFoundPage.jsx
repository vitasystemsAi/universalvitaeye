import { useLocation } from 'react-router-dom';
import { Box } from '@mui/material';
import BrandLockup from '../../components/common/BrandLockup';
import ErrorView from '../../components/common/ErrorView';

/** Shown for any address the app does not have, signed in or not. */
const NotFoundPage = () => (
  <ErrorView
    fullScreen
    code="404"
    title="Page not found"
    reason="This page doesn't exist or has moved. Check the address, or use a button below."
    detail={useLocation().pathname}
  >
    <Box sx={{ mb: 4 }}><BrandLockup size={52} nameColor="#0B1D3A" /></Box>
  </ErrorView>
);

export default NotFoundPage;
