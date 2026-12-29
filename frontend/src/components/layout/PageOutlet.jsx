import { useEffect, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import ErrorView from '../common/ErrorView';
import { listenForPageErrors, resetPageLoad } from '../../services/pageErrors';

const TITLES = {
  400: 'This page could not be opened',
  403: 'You do not have access',
  404: 'Not found',
  410: 'No longer available',
  500: 'The server had a problem',
  502: 'The server is not responding',
  503: 'The server is not available',
  504: 'The server took too long',
};

const describe = (error) => {
  const status = error.response?.status;
  if (!status) {
    const timedOut = ['ECONNABORTED', 'ETIMEDOUT'].includes(error.code);
    return {
      code: 'Error',
      title: timedOut ? 'The server took too long' : 'Could not reach the server',
      reason: timedOut
        ? 'No answer came back in time. Please try again.'
        : 'Check your internet connection. If it is working, the server may be restarting.',
    };
  }
  const body = error.response.data;
  return {
    code: status,
    title: TITLES[status] || (status >= 500 ? TITLES[500] : 'This page could not be opened'),
    reason: body?.message || body?.error?.message || 'The server did not give a reason. Please try again in a moment.',
  };
};

/** The page area. When the page's main data cannot load, it shows the error code and reason instead. */
const PageOutlet = () => {
  const { key, pathname } = useLocation();
  const [failure, setFailure] = useState(null);
  const keyRef = useRef(key);
  keyRef.current = key;

  useEffect(() => { resetPageLoad(); }, [pathname]);
  useEffect(() => listenForPageErrors((error) => setFailure({ key: keyRef.current, error })), []);

  if (failure && failure.key === key) {
    const status = failure.error.response?.status;
    return (
      <ErrorView
        {...describe(failure.error)}
        detail={pathname}
        onRetry={!status || status >= 500 ? () => window.location.reload() : undefined}
      />
    );
  }
  return <Outlet />;
};

export default PageOutlet;
