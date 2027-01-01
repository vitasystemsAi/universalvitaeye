export const ROLES = {
  SUPER_ADMIN: 'super_admin',
  OWNER: 'owner',
  SUPERVISOR: 'supervisor',
  TENANT: 'tenant',
  STAFF: 'staff',
  SEEKER: 'seeker',
};

export const ROLE_LABELS = {
  super_admin: 'Super Admin',
  owner: 'Owner',
  supervisor: 'Supervisor',
  tenant: 'Tenant',
  staff: 'Staff',
  seeker: 'Guest',
};

export const HOSTEL_FEATURES = [
  { key: 'rooms', label: 'Rooms & Beds' },
  { key: 'tenants', label: 'Tenants' },
  { key: 'rent', label: 'Rent Collection' },
  { key: 'expenses', label: 'Expenses' },
  { key: 'visitors', label: 'Visitors' },
  { key: 'complaints', label: 'Complaints' },
  { key: 'maintenance', label: 'Maintenance' },
  { key: 'notices', label: 'Notices' },
  { key: 'staff', label: 'Staff' },
  { key: 'attendance', label: 'Attendance' },
  { key: 'inventory', label: 'Inventory' },
  { key: 'reports', label: 'Reports' },
];

export const DEFAULT_HOSTEL_FEATURES = HOSTEL_FEATURES.reduce((acc, f) => {
  acc[f.key] = true;
  return acc;
}, {});

export const GENDER_POLICY_OPTIONS = [
  { value: 'unisex', label: 'Unisex / co-ed' },
  { value: 'male', label: 'Men' },
  { value: 'female', label: 'Women' },
];

export const OCCUPANCY_OPTIONS = [
  { value: 'single', label: 'Single' },
  { value: 'double', label: 'Double' },
  { value: 'triple', label: 'Triple' },
  { value: 'dormitory', label: 'Dormitory' },
];

export const AMENITY_OPTIONS = [
  'WiFi',
  'AC',
  'Laundry',
  'Gym',
  'CCTV',
  'Power Backup',
  'Mess / Food',
  'Attached Bath',
  'Parking',
  'Hot Water',
  'Housekeeping',
  'Study Room',
  'RO Water',
];

/** BIC-026 — first-class search chips (maps to ?food=&ac=&attached_bath=). */
export const ESSENTIAL_FILTER_OPTIONS = [
  { key: 'food', label: 'Food / mess', param: 'food' },
  { key: 'ac', label: 'AC', param: 'ac' },
  { key: 'attached_bath', label: 'Attached bath', param: 'attached_bath' },
];

/** BIC-047 — QA-verified safety filters (except ladies_only = gender_policy). */
export const SAFETY_FILTER_OPTIONS = [
  { key: 'ladies_only', label: 'Ladies-only PG', param: 'ladies_only' },
  { key: 'female_warden', label: 'Female warden (verified)', param: 'female_warden' },
  { key: 'biometric', label: 'Biometric entry (verified)', param: 'biometric' },
  { key: 'ladies_floors', label: 'Ladies floors (verified)', param: 'ladies_floors' },
];

export const ROOM_STATUS = {
  VACANT: 'vacant',
  OCCUPIED: 'occupied',
  MAINTENANCE: 'maintenance',
  RESERVED: 'reserved',
};

export const ROOM_STATUS_LABELS = {
  vacant: 'Vacant',
  occupied: 'Occupied',
  maintenance: 'Maintenance',
  reserved: 'Reserved',
};

export const RENT_STATUS = {
  PENDING: 'pending',
  PAID: 'paid',
  PARTIAL: 'partial',
  OVERDUE: 'overdue',
};

export const RENT_STATUS_LABELS = {
  pending: 'Pending',
  paid: 'Paid',
  partial: 'Partial',
  overdue: 'Overdue',
};

export const COMPLAINT_STATUS = {
  OPEN: 'open',
  IN_PROGRESS: 'in_progress',
  RESOLVED: 'resolved',
  REJECTED: 'rejected',
  CLOSED: 'closed',
};

export const COMPLAINT_STATUS_LABELS = {
  open: 'Sent',
  assigned: 'Given to staff',
  in_progress: 'Work started',
  resolved: 'Done, please check',
  rejected: 'Not accepted',
  closed: 'Fixed',
};

export const MAINTENANCE_STATUS = {
  PENDING: 'pending',
  IN_PROGRESS: 'in_progress',
  COMPLETED: 'completed',
  CANCELLED: 'cancelled',
};

export const MAINTENANCE_STATUS_LABELS = {
  pending: 'Pending',
  in_progress: 'In Progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export const VISITOR_STATUS = {
  CHECKED_IN: 'checked_in',
  CHECKED_OUT: 'checked_out',
  PENDING: 'pending',
};

export const VISITOR_STATUS_LABELS = {
  checked_in: 'Checked In',
  checked_out: 'Checked Out',
  pending: 'Pending',
};

export const PRIORITY = {
  LOW: 'low',
  MEDIUM: 'medium',
  HIGH: 'high',
  URGENT: 'urgent',
};

export const PRIORITY_LABELS = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  urgent: 'Urgent',
};

export const COMPLAINT_CATEGORIES = [
  { value: 'room', label: 'Room' },
  { value: 'electric', label: 'Electric' },
  { value: 'plumbing', label: 'Plumbing' },
  { value: 'cleaning', label: 'Cleaning' },
  { value: 'food', label: 'Food' },
  { value: 'security', label: 'Security' },
  { value: 'other', label: 'Other' },
];

export const EXPENSE_CATEGORIES = [
  'electricity',
  'water',
  'internet',
  'food',
  'maintenance',
  'salary',
  'fuel',
  'cleaning',
  'purchase',
  'other',
];

export const PAYMENT_MODES = ['cash', 'upi', 'card', 'bank', 'online'];

export const STORAGE_KEYS = {
  ACCESS_TOKEN: 'vitastay_access_token',
  REFRESH_TOKEN: 'vitastay_refresh_token',
  USER: 'vitastay_user',
  REMEMBER_ME: 'vitastay_remember_me',
  SAVED_EMAIL: 'vitastay_saved_email',
  THEME: 'vitastay_theme',
  LAST_ACTIVITY: 'vitastay_last_activity',
  SESSION_ENDED: 'vitastay_session_ended',
  STAFF_DEVICE: 'vitastay_staff_device',
  DEMO_LOGIN: 'vitastay_demo_login',
};

export const ROUTE_ACCESS = {
  super_admin: [
    '/dashboard', '/hostels', '/booking-requests', '/listing-analytics', '/super-admin', '/settings', '/profile', '/notifications',
    '/super-admin/plans',
    '/super-admin/subscriptions',
    '/super-admin/vita-eye',
    '/super-admin/logs',
    '/super-admin/operations',
    '/tenants',
    '/rent',
    '/gate',
  ],
  owner: [
    '/dashboard', '/hostels', '/booking-requests', '/listing-analytics', '/rooms', '/tenants', '/rent', '/revenue', '/expenses',
    '/visitors', '/complaints', '/maintenance', '/notices', '/vacate-notices', '/staff',
    '/attendance', '/inventory', '/reports', '/settings', '/profile', '/notifications',
    '/gate',
  ],
  supervisor: [
    '/dashboard', '/hostels', '/booking-requests', '/rooms', '/tenants', '/rent', '/revenue', '/expenses',
    '/visitors', '/complaints', '/maintenance', '/notices', '/vacate-notices', '/staff',
    '/attendance', '/inventory', '/reports', '/profile', '/notifications',
    '/gate',
  ],
  tenant: [
    '/dashboard', '/rent', '/complaints', '/visitors', '/notices',
    '/profile', '/notifications',
  ],
  staff: [
    '/dashboard', '/booking-requests', '/visitors', '/complaints', '/maintenance', '/vacate-notices', '/notices', '/profile', '/notifications',
    '/gate',
  ],
  seeker: ['/account'],
};

export const NAV_ITEMS = [
  { label: 'Dashboard', path: '/dashboard', icon: 'Dashboard', roles: ['super_admin', 'owner', 'supervisor', 'tenant', 'staff'] },
  { label: 'Hostels', path: '/hostels', icon: 'Business', roles: ['super_admin', 'owner', 'supervisor'] },
  { label: 'Requests', path: '/booking-requests', icon: 'EventNote', roles: ['super_admin', 'owner', 'supervisor'] },
  { label: 'Listing stats', path: '/listing-analytics', icon: 'Insights', roles: ['super_admin', 'owner'], entitlement: 'listing_analytics' },
  { label: 'Register Hostel', path: '/super-admin/register-hostel', icon: 'Business', roles: ['super_admin'] },
  { label: 'Users', path: '/super-admin/users', icon: 'People', roles: ['super_admin'] },
  { label: 'Tenants', path: '/tenants', icon: 'People', roles: ['super_admin', 'owner', 'supervisor'] },
  { label: 'Owner packages', path: '/super-admin/plans', icon: 'CardMembership', roles: ['super_admin'] },
  { label: 'Subscriptions', path: '/super-admin/subscriptions', icon: 'Receipt', roles: ['super_admin'] },
  { label: 'Popup messages', path: '/super-admin/popups', icon: 'Campaign', roles: ['super_admin'] },
  { label: 'Vita Eye support', path: '/super-admin/vita-eye', icon: 'SupportAgent', roles: ['super_admin'] },
  { label: 'Application Logs', path: '/super-admin/logs', icon: 'ReportProblem', roles: ['super_admin'] },
  { label: 'Moderation & CMS', path: '/super-admin/operations', icon: 'Assessment', roles: ['super_admin'] },
  { label: 'Rooms', path: '/rooms', icon: 'MeetingRoom', roles: ['owner', 'supervisor'] },
  { label: 'Rent', path: '/rent', icon: 'Payments', roles: ['super_admin', 'owner', 'supervisor', 'tenant'] },
  { label: 'Revenue', path: '/revenue', icon: 'TrendingUp', roles: ['owner', 'supervisor'] },
  { label: 'Expenses', path: '/expenses', icon: 'Receipt', roles: ['owner', 'supervisor'] },
  { label: 'Vacate Intimations', path: '/vacate-notices', icon: 'EventBusy', roles: ['owner', 'supervisor'] },
  { label: 'Visitors', path: '/visitors', icon: 'Badge', roles: ['owner', 'supervisor', 'tenant', 'staff'] },
  { label: 'Room issues', path: '/complaints', icon: 'ReportProblem', roles: ['tenant'] },
  { label: 'Maintenance', path: '/maintenance', icon: 'Build', roles: ['owner', 'supervisor', 'staff'] },
  { label: 'Notices', path: '/notices', icon: 'Campaign', roles: ['owner', 'supervisor', 'tenant', 'staff'] },
  { label: 'Staff', path: '/staff', icon: 'Groups', roles: ['owner', 'supervisor'] },
  { label: 'Attendance', path: '/attendance', icon: 'EventAvailable', roles: ['owner', 'supervisor'] },
  { label: 'Inventory', path: '/inventory', icon: 'Inventory', roles: ['owner', 'supervisor'] },
  { label: 'Gate', path: '/gate', icon: 'SensorDoor', roles: ['super_admin', 'owner', 'supervisor', 'staff'] },
  { label: 'Reports', path: '/reports', icon: 'Assessment', roles: ['owner', 'supervisor'] },
  { label: 'Settings', path: '/settings', icon: 'Settings', roles: ['super_admin', 'owner'] },
  { label: 'Profile', path: '/profile', icon: 'Person', roles: ['super_admin', 'owner', 'supervisor', 'tenant', 'staff'] },
];

export const DEFAULT_PAGE_SIZE = 100;
export const PAGE_SIZE_OPTIONS = [5, 10, 25, 50];

export const MOBILE_REGEX = /^[6-9]\d{9}$/;

/** Tenants registered without login get a generated email on this domain; never show it. */
export const NO_LOGIN_EMAIL_DOMAIN = 'nologin.vitastay.local';
export const displayEmail = (email) => (email && !email.endsWith(`@${NO_LOGIN_EMAIL_DOMAIN}`) ? email : '');

export const formatCurrency = (amount) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(Number(amount) || 0);

export const getInitials = (firstName, lastName) => {
  const first = firstName?.charAt(0) || '';
  const last = lastName?.charAt(0) || '';
  return `${first}${last}`.toUpperCase() || '?';
};

/** Resolve uploaded media paths (e.g. /uploads/avatars/x.jpg) to a browser URL */
export const getMediaUrl = (path) => {
  if (!path) return null;
  if (/^(https?:|blob:|data:)/i.test(path)) return path;
  // Stand-in photos ship with this site, not with the API.
  if (path.startsWith('/images/')) return path;
  const apiBase = import.meta.env.VITE_API_URL || '/api';
  if (apiBase.startsWith('http')) {
    try {
      const origin = new URL(apiBase).origin;
      return `${origin}${path.startsWith('/') ? path : `/${path}`}`;
    } catch {
      // fall through
    }
  }
  return path.startsWith('/') ? path : `/${path}`;
};

/** Demo desks live under /demo so they do not share a URL with the real desk. */
export const bareAppPath = (path = '') => String(path).replace(/^\/demo(?=\/)/, '') || '/';

export const withDemo = (path) => {
  if (!path || !path.startsWith('/') || path.startsWith('/demo')) return path;
  if (typeof localStorage === 'undefined' || localStorage.getItem('vitastay_demo') !== '1') return path;
  return `/demo${path}`;
};

export const getDashboardPath = (role) => {
  let path = '/dashboard';
  switch (role) {
    case ROLES.SUPER_ADMIN:
      path = '/dashboard/super-admin';
      break;
    case ROLES.OWNER:
      path = '/dashboard/owner';
      break;
    case ROLES.SUPERVISOR:
      path = '/dashboard/supervisor';
      break;
    case ROLES.TENANT:
      path = '/dashboard/tenant';
      break;
    case ROLES.STAFF:
      path = '/dashboard/staff';
      break;
    case ROLES.SEEKER:
      return '/account';
    default:
      break;
  }
  return withDemo(path);
};

export const canAccessRoute = (role, path, entitlements = null) => {
  const bare = bareAppPath(path);
  const allowed = ROUTE_ACCESS[role] || [];
  const basePath = `/${bare.split('/').filter(Boolean)[0] || ''}`;
  if (!allowed.some((route) => bare.startsWith(route) || basePath === route)) return false;
  if (role === 'super_admin' || entitlements == null) return true;
  const item = NAV_ITEMS.find((row) => bare === row.path || bare.startsWith(`${row.path}/`));
  const flag = item?.entitlement;
  if (flag && !entitlements[flag]) return false;
  return true;
};
