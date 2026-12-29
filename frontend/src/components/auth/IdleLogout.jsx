import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { clearAuth } from '../../redux/slices/authSlice';
import authStorage from '../../utils/authStorage';
import {
  endIdleSession, isIdleExpired, isStaffSession, noteActivity,
} from '../../utils/staffSession';

const EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'];
const NOTE_EVERY_MS = 5000;
const CHECK_EVERY_MS = 15000;

/** Signs an unused owner or staff login out and leaves the staff sign-in page on screen. */
const IdleLogout = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { user, isAuthenticated } = useSelector((state) => state.auth);
  const watched = isAuthenticated && isStaffSession(user);

  useEffect(() => {
    if (!watched) return undefined;
    authStorage.markStaffDevice();
    let noted = 0;
    let ended = false;
    const check = () => {
      if (ended) return true;
      if (!isIdleExpired()) return false;
      ended = true;
      endIdleSession();
      dispatch(clearAuth());
      navigate('/auth/login', { replace: true });
      return true;
    };
    const onActivity = () => {
      // Waking a laptop fires events before the timer runs, so check first.
      if (check()) return;
      const now = Date.now();
      if (now - noted < NOTE_EVERY_MS) return;
      noted = now;
      noteActivity();
    };
    if (!check()) onActivity();
    const options = { passive: true, capture: true };
    EVENTS.forEach((name) => window.addEventListener(name, onActivity, options));
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    const timer = setInterval(check, CHECK_EVERY_MS);
    return () => {
      EVENTS.forEach((name) => window.removeEventListener(name, onActivity, options));
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
      clearInterval(timer);
    };
  }, [watched, dispatch, navigate]);

  return null;
};

export default IdleLogout;
