import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { CircularProgress, Box } from '@mui/material';
import useAuth from './hooks/useAuth';
import { canAccessRoute, getDashboardPath, withDemo } from './utils/constants';
import { EntitlementsProvider, useEntitlements } from './hooks/useEntitlements';
import AuthLayout from './layouts/AuthLayout';
import DashboardLayout from './layouts/DashboardLayout';
import AppThemeProvider from './providers/AppThemeProvider';
import ScrollToTop from './components/layout/ScrollToTop';
import TermsConsent from './components/legal/TermsConsent';
import IdleLogout from './components/auth/IdleLogout';
import DesktopSiteNotice from './components/common/DesktopSiteNotice';
import LoginPopups from './components/popups/LoginPopups';
import authStorage from './utils/authStorage';
import { isStaffSession } from './utils/staffSession';

const LoginPage = lazy(() => import('./pages/auth/LoginPage'));
const ForgotPasswordPage = lazy(() => import('./pages/auth/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('./pages/auth/ResetPasswordPage'));
const OwnerDashboard = lazy(() => import('./pages/dashboard/OwnerDashboard'));
const OwnerToday = lazy(() => import('./pages/dashboard/OwnerToday'));
const SuperAdminDashboard = lazy(() => import('./pages/dashboard/SuperAdminDashboard'));
const SupervisorDashboard = lazy(() => import('./pages/dashboard/SupervisorDashboard'));
const TenantDashboard = lazy(() => import('./pages/dashboard/TenantDashboard'));
const StaffDashboard = lazy(() => import('./pages/dashboard/StaffDashboard'));
const HostelListPage = lazy(() => import('./pages/hostels/HostelListPage'));
const HostelViewPage = lazy(() => import('./pages/hostels/HostelViewPage'));
const HostelFormPage = lazy(() => import('./pages/hostels/HostelFormPage'));
const HostelMediaPage = lazy(() => import('./pages/hostels/HostelMediaPage'));
const HostelListingPreviewPage = lazy(() => import('./pages/hostels/HostelListingPreviewPage'));
const HostelVitaEyePage = lazy(() => import('./pages/hostels/HostelVitaEyePage'));
const PublicListingLayout = lazy(() => import('./layouts/PublicListingLayout'));
const ListingPage = lazy(() => import('./pages/public/ListingPage'));
const SearchPage = lazy(() => import('./pages/public/SearchPage'));
const SeekerRegisterPage = lazy(() => import('./pages/public/SeekerRegisterPage'));
const SeekerLoginPage = lazy(() => import('./pages/public/SeekerLoginPage'));
const SeekerAccountPage = lazy(() => import('./pages/public/SeekerAccountPage'));
const BookingInboxPage = lazy(() => import('./pages/bookings/BookingInboxPage'));
const BookingPage = lazy(() => import('./pages/public/BookingPage'));
const VitaEyePrivacyPage = lazy(() => import('./pages/public/VitaEyePrivacyPage'));
const LegalPage = lazy(() => import('./pages/public/LegalPage'));
const DownloadsPage = lazy(() => import('./pages/public/DownloadsPage'));
const SavedListingsPage = lazy(() => import('./pages/public/SavedListingsPage'));
const ComparePage = lazy(() => import('./pages/public/ComparePage'));
const CityLandingPage = lazy(() => import('./pages/public/CityLandingPage'));
const NotFoundPage = lazy(() => import('./pages/public/NotFoundPage'));
const HomePage = lazy(() => import('./pages/public/HomePage'));
const AboutPage = lazy(() => import('./pages/public/AboutPage'));
const CommunityPage = lazy(() => import('./pages/public/CommunityPage'));
const RegisterHostelPage = lazy(() => import('./pages/super-admin/RegisterHostelPage'));
const SuperAdminUsersPage = lazy(() => import('./pages/super-admin/UsersPage'));
const SuperAdminPlansPage = lazy(() => import('./pages/super-admin/PlansPage'));
const SuperAdminSubscriptionsPage = lazy(() => import('./pages/super-admin/SubscriptionsPage'));
const SuperAdminVitaEyePage = lazy(() => import('./pages/super-admin/VitaEyeQueuePage'));
const SuperAdminLogsPage = lazy(() => import('./pages/super-admin/ApplicationLogsPage'));
const SuperAdminPopupsPage = lazy(() => import('./pages/super-admin/PopupMessagesPage'));
const SuperAdminOperationsPage = lazy(() => import('./pages/super-admin/OperationsPage'));
const RoomListPage = lazy(() => import('./pages/rooms/RoomListPage'));
const RoomFormPage = lazy(() => import('./pages/rooms/RoomFormPage'));
const RoomViewPage = lazy(() => import('./pages/rooms/RoomViewPage'));
const TenantListPage = lazy(() => import('./pages/tenants/TenantListPage'));
const TenantDeskPage = lazy(() => import('./pages/tenants/TenantDeskPage'));
const TenantFormPage = lazy(() => import('./pages/tenants/TenantFormPage'));
const RentListPage = lazy(() => import('./pages/rent/RentListPage'));
const CollectRentPage = lazy(() => import('./pages/rent/CollectRentPage'));
const RevenuePage = lazy(() => import('./pages/revenue/RevenuePage'));
const ExpenseListPage = lazy(() => import('./pages/expenses/ExpenseListPage'));
const VisitorListPage = lazy(() => import('./pages/visitors/VisitorListPage'));
const ComplaintListPage = lazy(() => import('./pages/complaints/ComplaintListPage'));
const MaintenanceListPage = lazy(() => import('./pages/maintenance/MaintenanceListPage'));
const NoticeListPage = lazy(() => import('./pages/notices/NoticeListPage'));
const VacateNoticesPage = lazy(() => import('./pages/tenants/VacateNoticesPage'));
const StaffListPage = lazy(() => import('./pages/staff/StaffListPage'));
const AttendancePage = lazy(() => import('./pages/attendance/AttendancePage'));
const InventoryListPage = lazy(() => import('./pages/inventory/InventoryListPage'));
const GatePage = lazy(() => import('./pages/gate/GatePage'));
const ReportsPage = lazy(() => import('./pages/reports/ReportsPage'));
const ListingAnalyticsPage = lazy(() => import('./pages/reports/ListingAnalyticsPage'));
const SettingsPage = lazy(() => import('./pages/settings/SettingsPage'));
const ProfilePage = lazy(() => import('./pages/profile/ProfilePage'));
const NotificationsPage = lazy(() => import('./pages/notifications/NotificationsPage'));

const PageLoader = () => (
  <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '50vh' }}>
    <CircularProgress />
  </Box>
);

const ProtectedRoute = ({ children, roles }) => {
  const { isAuthenticated, user } = useAuth();
  const { ready, flags } = useEntitlements();
  const location = useLocation();

  if (!isAuthenticated) {
    return <Navigate to="/auth/login" state={{ from: location }} replace />;
  }

  if (user?.role === 'seeker') {
    return <Navigate to="/account" replace />;
  }

  let granted = false;
  if (roles && !roles.includes(user?.role)) {
    const pageKey = {
      '/tenants': 'tenants',
      '/rent': 'rent',
      '/revenue': 'revenue',
      '/expenses': 'expenses',
      '/vacate-notices': 'vacate_intimations',
      '/visitors': 'guests',
      '/booking-requests': 'requests',
      '/maintenance': 'maintenance',
      '/notices': 'notices',
      '/staff': 'staff',
      '/attendance': 'attendance',
      '/inventory': 'inventory',
      '/gate': 'gate',
      '/reports': 'reports',
      '/settings': 'settings',
      '/rooms': 'rooms',
    };
    const match = Object.keys(pageKey).find((path) => location.pathname === path || location.pathname.startsWith(`${path}/`));
    granted = ['staff', 'supervisor'].includes(user?.role)
      && match
      && Array.isArray(user?.allowed_pages)
      && user.allowed_pages.includes(pageKey[match]);
    if (!granted) return <Navigate to={getDashboardPath(user?.role)} replace />;
  }

  // A page the owner gave this staff member is open to them, whatever their role normally sees.
  if (!granted && !canAccessRoute(user?.role, location.pathname, ready ? flags : null)) {
    return <Navigate to={getDashboardPath(user?.role)} replace />;
  }

  return children;
};

const PublicRoute = ({ children }) => {
  const { isAuthenticated, user } = useAuth();
  if (isAuthenticated) {
    return <Navigate to={getDashboardPath(user?.role)} replace />;
  }
  return children;
};

/** Staff who open or refresh the site belong on their desk or the staff sign-in page, not the public home. */
const HomeRoute = () => {
  const { isAuthenticated, user } = useAuth();
  if (isAuthenticated) {
    return isStaffSession(user) ? <Navigate to={getDashboardPath(user?.role)} replace /> : <HomePage />;
  }
  return authStorage.isStaffDevice() ? <Navigate to="/auth/login" replace /> : <HomePage />;
};

/** Tenants keep their room issues here. For the PG these are tickets on the Maintenance page. */
const RoomIssuesRoute = () => {
  const { isTenant } = useAuth();
  return isTenant ? <ComplaintListPage /> : <Navigate to={withDemo('/maintenance')} replace />;
};

const DashboardRedirect = () => {
  const { user } = useAuth();
  return <Navigate to={getDashboardPath(user?.role)} replace />;
};

const deskRoutes = (prefix) => [
  <Route key={`${prefix}/dashboard`} path={`${prefix}/dashboard`} element={<DashboardRedirect />} />,
  <Route key={`${prefix}/dashboard/super-admin`} path={`${prefix}/dashboard/super-admin`} element={<ProtectedRoute roles={['super_admin']}><SuperAdminDashboard /></ProtectedRoute>} />,
  <Route key={`${prefix}/dashboard/owner/today`} path={`${prefix}/dashboard/owner/today`} element={<ProtectedRoute roles={['owner']}><OwnerToday /></ProtectedRoute>} />,
  <Route key={`${prefix}/dashboard/owner`} path={`${prefix}/dashboard/owner`} element={<ProtectedRoute roles={['owner']}><OwnerDashboard /></ProtectedRoute>} />,
  <Route key={`${prefix}/dashboard/supervisor`} path={`${prefix}/dashboard/supervisor`} element={<ProtectedRoute roles={['supervisor']}><SupervisorDashboard /></ProtectedRoute>} />,
  <Route key={`${prefix}/dashboard/tenant`} path={`${prefix}/dashboard/tenant`} element={<ProtectedRoute roles={['tenant']}><TenantDashboard /></ProtectedRoute>} />,
  <Route key={`${prefix}/dashboard/staff`} path={`${prefix}/dashboard/staff`} element={<ProtectedRoute roles={['staff']}><StaffDashboard /></ProtectedRoute>} />,
  <Route key={`${prefix}/booking-requests`} path={`${prefix}/booking-requests`} element={<ProtectedRoute roles={['super_admin', 'owner', 'supervisor']}><BookingInboxPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/hostels`} path={`${prefix}/hostels`} element={<ProtectedRoute roles={['super_admin', 'owner', 'supervisor']}><HostelListPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/hostels/new`} path={`${prefix}/hostels/new`} element={<ProtectedRoute roles={['owner']}><HostelFormPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/hostels/:id`} path={`${prefix}/hostels/:id`} element={<ProtectedRoute roles={['super_admin', 'owner', 'supervisor']}><HostelViewPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/hostels/:id/media`} path={`${prefix}/hostels/:id/media`} element={<ProtectedRoute roles={['super_admin', 'owner', 'supervisor']}><HostelMediaPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/hostels/:id/listing`} path={`${prefix}/hostels/:id/listing`} element={<ProtectedRoute roles={['super_admin', 'owner', 'supervisor']}><HostelListingPreviewPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/hostels/:id/vita-eye`} path={`${prefix}/hostels/:id/vita-eye`} element={<ProtectedRoute roles={['super_admin', 'owner', 'supervisor', 'staff']}><HostelVitaEyePage /></ProtectedRoute>} />,
  <Route key={`${prefix}/hostels/:id/edit`} path={`${prefix}/hostels/:id/edit`} element={<ProtectedRoute roles={['super_admin', 'owner', 'supervisor']}><HostelFormPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/super-admin/register-hostel`} path={`${prefix}/super-admin/register-hostel`} element={<ProtectedRoute roles={['super_admin']}><RegisterHostelPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/super-admin/users`} path={`${prefix}/super-admin/users`} element={<ProtectedRoute roles={['super_admin']}><SuperAdminUsersPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/super-admin/plans`} path={`${prefix}/super-admin/plans`} element={<ProtectedRoute roles={['super_admin']}><SuperAdminPlansPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/super-admin/subscriptions`} path={`${prefix}/super-admin/subscriptions`} element={<ProtectedRoute roles={['super_admin']}><SuperAdminSubscriptionsPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/super-admin/vita-eye`} path={`${prefix}/super-admin/vita-eye`} element={<ProtectedRoute roles={['super_admin']}><SuperAdminVitaEyePage /></ProtectedRoute>} />,
  <Route key={`${prefix}/super-admin/logs`} path={`${prefix}/super-admin/logs`} element={<ProtectedRoute roles={['super_admin']}><SuperAdminLogsPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/super-admin/operations`} path={`${prefix}/super-admin/operations`} element={<ProtectedRoute roles={['super_admin']}><SuperAdminOperationsPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/super-admin/popups`} path={`${prefix}/super-admin/popups`} element={<ProtectedRoute roles={['super_admin']}><SuperAdminPopupsPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/rooms`} path={`${prefix}/rooms`} element={<ProtectedRoute roles={['owner', 'supervisor']}><RoomListPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/rooms/new`} path={`${prefix}/rooms/new`} element={<ProtectedRoute roles={['owner', 'supervisor']}><RoomFormPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/rooms/:id/edit`} path={`${prefix}/rooms/:id/edit`} element={<ProtectedRoute roles={['owner', 'supervisor']}><RoomFormPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/rooms/:id`} path={`${prefix}/rooms/:id`} element={<ProtectedRoute roles={['owner', 'supervisor']}><RoomViewPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/tenants`} path={`${prefix}/tenants`} element={<ProtectedRoute roles={['super_admin', 'owner', 'supervisor']}><TenantListPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/tenants/new`} path={`${prefix}/tenants/new`} element={<ProtectedRoute roles={['owner', 'supervisor']}><TenantFormPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/tenants/:id`} path={`${prefix}/tenants/:id`} element={<ProtectedRoute roles={['super_admin', 'owner', 'supervisor']}><TenantDeskPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/tenants/:id/edit`} path={`${prefix}/tenants/:id/edit`} element={<ProtectedRoute roles={['owner', 'supervisor']}><TenantFormPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/rent`} path={`${prefix}/rent`} element={<ProtectedRoute roles={['super_admin', 'owner', 'supervisor', 'tenant']}><RentListPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/rent/collect/:id?`} path={`${prefix}/rent/collect/:id?`} element={<ProtectedRoute roles={['owner', 'supervisor']}><CollectRentPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/revenue`} path={`${prefix}/revenue`} element={<ProtectedRoute roles={['owner', 'supervisor']}><RevenuePage /></ProtectedRoute>} />,
  <Route key={`${prefix}/expenses`} path={`${prefix}/expenses`} element={<ProtectedRoute roles={['owner', 'supervisor']}><ExpenseListPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/visitors`} path={`${prefix}/visitors`} element={<ProtectedRoute roles={['owner', 'supervisor', 'tenant', 'staff']}><VisitorListPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/complaints`} path={`${prefix}/complaints`} element={<ProtectedRoute roles={['owner', 'supervisor', 'tenant', 'staff']}><RoomIssuesRoute /></ProtectedRoute>} />,
  <Route key={`${prefix}/maintenance`} path={`${prefix}/maintenance`} element={<ProtectedRoute roles={['owner', 'supervisor', 'staff']}><MaintenanceListPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/notices`} path={`${prefix}/notices`} element={<ProtectedRoute roles={['owner', 'supervisor', 'tenant', 'staff']}><NoticeListPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/vacate-notices`} path={`${prefix}/vacate-notices`} element={<ProtectedRoute roles={['owner', 'supervisor']}><VacateNoticesPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/staff`} path={`${prefix}/staff`} element={<ProtectedRoute roles={['owner', 'supervisor']}><StaffListPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/attendance`} path={`${prefix}/attendance`} element={<ProtectedRoute roles={['owner', 'supervisor']}><AttendancePage /></ProtectedRoute>} />,
  <Route key={`${prefix}/inventory`} path={`${prefix}/inventory`} element={<ProtectedRoute roles={['owner', 'supervisor']}><InventoryListPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/gate`} path={`${prefix}/gate`} element={<ProtectedRoute roles={['super_admin', 'owner', 'supervisor', 'staff']}><GatePage /></ProtectedRoute>} />,
  <Route key={`${prefix}/reports`} path={`${prefix}/reports`} element={<ProtectedRoute roles={['owner', 'supervisor']}><ReportsPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/listing-analytics`} path={`${prefix}/listing-analytics`} element={<ProtectedRoute roles={['super_admin', 'owner']}><ListingAnalyticsPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/settings`} path={`${prefix}/settings`} element={<ProtectedRoute roles={['owner', 'super_admin']}><SettingsPage /></ProtectedRoute>} />,
  <Route key={`${prefix}/profile`} path={`${prefix}/profile`} element={<ProfilePage />} />,
  <Route key={`${prefix}/notifications`} path={`${prefix}/notifications`} element={<NotificationsPage />} />,
];

const App = () => (
  <AppThemeProvider>
    <ScrollToTop />
    <DesktopSiteNotice />
    <TermsConsent />
    <IdleLogout />
    <LoginPopups />
    <Suspense fallback={<PageLoader />}>
      <Routes>
          <Route path="/auth" element={<AuthLayout />}>
            <Route path="login" element={<PublicRoute><LoginPage /></PublicRoute>} />
            <Route path="forgot-password" element={<PublicRoute><ForgotPasswordPage /></PublicRoute>} />
            <Route path="reset-password" element={<PublicRoute><ResetPasswordPage /></PublicRoute>} />
          </Route>

          <Route path="/auth/register" element={<Navigate to="/account/register" replace />} />
          <Route path="/login" element={<Navigate to="/auth/login" replace />} />
          <Route path="/signin" element={<Navigate to="/auth/login" replace />} />

          <Route element={<PublicListingLayout />}>
            <Route path="/" element={<HomeRoute />} />
            <Route path="/demo" element={<SearchPage />} />
            <Route path="/demo/listings/:idOrSlug" element={<ListingPage />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/map" element={<SearchPage />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/community" element={<CommunityPage />} />
            <Route path="/listings" element={<SearchPage />} />
            <Route path="/listings/:idOrSlug" element={<ListingPage />} />
            <Route path="/pg/:citySlug/:areaSlug" element={<CityLandingPage />} />
            <Route path="/pg/:citySlug" element={<CityLandingPage />} />
            <Route path="/compare" element={<ComparePage />} />
            <Route path="/account/register" element={<PublicRoute><SeekerRegisterPage /></PublicRoute>} />
            <Route path="/account/login" element={<PublicRoute><SeekerLoginPage /></PublicRoute>} />
            <Route path="/account" element={<SeekerAccountPage />} />
            <Route path="/account/saved" element={<SavedListingsPage />} />
            <Route path="/bookings/:id" element={<BookingPage />} />
            <Route path="/legal/vita-eye" element={<VitaEyePrivacyPage />} />
            <Route path="/legal/:slug" element={<LegalPage />} />
            <Route path="/download" element={<DownloadsPage />} />
            <Route path="/downloads" element={<Navigate to="/download" replace />} />
          </Route>

          <Route
            element={
              <ProtectedRoute>
                <EntitlementsProvider>
                  <DashboardLayout />
                </EntitlementsProvider>
              </ProtectedRoute>
            }
          >
            {deskRoutes('')}
            {deskRoutes('/demo')}
          </Route>

          <Route path="/index.html" element={<Navigate to="/" replace />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
    </Suspense>
  </AppThemeProvider>
);

export default App;
