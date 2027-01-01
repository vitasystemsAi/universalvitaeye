import { useCallback, useEffect, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { useLocation, useNavigate } from 'react-router-dom';
import api, { extractData } from '../../services/api';
import { isDemoSession } from '../../utils/demoSession';
import { PopupDialog } from './PopupPoster';
import { isPopupSeen, markPopupSeen } from './popupSeen';

/** People who stay signed in also get a new message, within a few minutes. */
const CHECK_EVERY_MS = 5 * 60_000;

/** Shows the super admin's popup messages, one after the other, after sign-in. */
const LoginPopups = () => {
  const { user, isAuthenticated } = useSelector((state) => state.auth);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [queue, setQueue] = useState([]);
  const busy = useRef(false);
  const userId = isAuthenticated && user?.role !== 'super_admin' ? user?.id : null;

  const check = useCallback(async () => {
    if (!userId || busy.current || document.hidden || isDemoSession()) return;
    busy.current = true;
    try {
      const popups = extractData(await api.get('/login-popups/active')) || [];
      const fresh = await Promise.all(popups.filter((popup) => !isPopupSeen(userId, popup)).map(async (popup) => {
        if (!popup.hasImage) return popup;
        // Without its picture the message still shows, with the drawing of its template.
        const image = await api.get(`/login-popups/${popup.id}/image`).then((res) => extractData(res).image, () => null);
        return { ...popup, image };
      }));
      setQueue((showing) => (showing.length ? showing : fresh));
    } catch {
      // A greeting is never worth an error message; the next check tries again.
    } finally {
      busy.current = false;
    }
  }, [userId]);

  useEffect(() => {
    check();
    const timer = setInterval(check, CHECK_EVERY_MS);
    return () => {
      clearInterval(timer);
      setQueue([]);
    };
  }, [check]);

  const popup = queue[0];
  if (!popup || !userId || pathname.startsWith('/auth')) return null;

  const close = () => {
    markPopupSeen(userId, popup);
    setQueue((rows) => rows.slice(1));
  };
  const act = () => {
    close();
    if (!popup.buttonUrl) return;
    if (popup.buttonUrl.startsWith('/')) navigate(popup.buttonUrl);
    else window.open(popup.buttonUrl, '_blank', 'noopener');
  };
  return <PopupDialog key={`${popup.id}-${popup.version}`} popup={popup} image={popup.image} onAction={act} onClose={close} />;
};

export default LoginPopups;
