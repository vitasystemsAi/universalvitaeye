import api, { extractData } from '../services/api';
import authStorage from './authStorage';
import { setCredentials } from '../redux/slices/authSlice';
import { getDashboardPath } from './constants';

export const DEMO_FLAG = 'vitastay_demo';
export const DEMO_HOSTEL_KEY = 'vitastay_demo_hostel';
export const DEMO_PEOPLE_KEY = 'vitastay_demo_people';

export const FALLBACK_PEOPLE = [
  { role: 'owner', name: 'Rajesh Kumar', title: 'PG owner' },
  { role: 'supervisor', name: 'Priya Sharma', title: 'Supervisor' },
  { role: 'staff', name: 'Amit Rao', title: 'Floor staff' },
  { role: 'tenant', name: 'Amit Patel', title: 'Resident' },
  { role: 'seeker', name: 'Guest seeker', title: 'Public search' },
];

export const isDemoSession = () => localStorage.getItem(DEMO_FLAG) === '1';

export const readDemoHostel = () => {
  try {
    return JSON.parse(localStorage.getItem(DEMO_HOSTEL_KEY) || 'null');
  } catch {
    return null;
  }
};

export const readDemoPeople = () => {
  try {
    const stored = JSON.parse(localStorage.getItem(DEMO_PEOPLE_KEY) || 'null');
    if (Array.isArray(stored) && stored.length) {
      return withSeeker(stored.filter((row) => row.role !== 'super_admin'));
    }
  } catch {
    // fall through
  }
  return FALLBACK_PEOPLE;
};

const withSeeker = (people) => {
  if (people.some((row) => row.role === 'seeker')) return people;
  return [...people, FALLBACK_PEOPLE.find((row) => row.role === 'seeker')];
};

export const rememberDemoPack = (pack) => {
  if (pack?.hostel) localStorage.setItem(DEMO_HOSTEL_KEY, JSON.stringify(pack.hostel));
  if (Array.isArray(pack?.people) && pack.people.length) {
    localStorage.setItem(DEMO_PEOPLE_KEY, JSON.stringify(pack.people));
  }
};

export const clearDemoSession = () => {
  localStorage.removeItem(DEMO_FLAG);
  localStorage.removeItem(DEMO_HOSTEL_KEY);
  localStorage.removeItem(DEMO_PEOPLE_KEY);
};

export const enterDemoRole = async (role, { dispatch, navigate }) => {
  localStorage.setItem(DEMO_FLAG, '1');
  if (role === 'seeker') {
    navigate('/search');
    return;
  }
  const { data } = await api.post('/public/demo/enter', { role });
  const session = extractData(data);
  authStorage.setAuth({
    accessToken: session.accessToken,
    refreshToken: session.refreshToken,
    user: session.user,
    rememberMe: true,
  });
  dispatch(setCredentials({ accessToken: session.accessToken, user: session.user }));
  if (session.hostel) localStorage.setItem(DEMO_HOSTEL_KEY, JSON.stringify(session.hostel));
  navigate(getDashboardPath(session.user?.role || role));
};
