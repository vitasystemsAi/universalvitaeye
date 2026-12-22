import { useState, useEffect, useMemo } from 'react';
import { Outlet, useNavigate, useLocation, Link as RouterLink, NavLink, Navigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import {
  Box, Drawer, AppBar, Toolbar, ListItemButton, ListItemIcon, ListItemText,
  IconButton, Avatar, Typography, Menu, MenuItem, Divider, Tooltip, Button,
  ThemeProvider, useMediaQuery, useTheme,
} from '@mui/material';
import MenuIcon from '@mui/icons-material/Menu';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import DashboardIcon from '@mui/icons-material/Dashboard';
import BusinessIcon from '@mui/icons-material/Business';
import MeetingRoomIcon from '@mui/icons-material/MeetingRoom';
import PeopleIcon from '@mui/icons-material/People';
import PaymentsIcon from '@mui/icons-material/Payments';
import ReceiptIcon from '@mui/icons-material/Receipt';
import BadgeIcon from '@mui/icons-material/Badge';
import ReportProblemIcon from '@mui/icons-material/ReportProblem';
import BuildIcon from '@mui/icons-material/Build';
import CampaignIcon from '@mui/icons-material/Campaign';
import EventBusyIcon from '@mui/icons-material/EventBusy';
import GroupsIcon from '@mui/icons-material/Groups';
import EventAvailableIcon from '@mui/icons-material/EventAvailable';
import InventoryIcon from '@mui/icons-material/Inventory';
import SensorDoorIcon from '@mui/icons-material/SensorDoor';
import AssessmentIcon from '@mui/icons-material/Assessment';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import SettingsIcon from '@mui/icons-material/Settings';
import EventNoteIcon from '@mui/icons-material/EventNote';
import InsightsIcon from '@mui/icons-material/Insights';
import CardMembershipIcon from '@mui/icons-material/CardMembership';
import SupportAgentIcon from '@mui/icons-material/SupportAgent';
import LogoutIcon from '@mui/icons-material/Logout';
import PersonIcon from '@mui/icons-material/Person';
import useAuth from '../hooks/useAuth';
import { useEntitlements } from '../hooks/useEntitlements';
import SearchBar from '../components/common/SearchBar';
import { NAV_ITEMS, ROLE_LABELS, getInitials, getDashboardPath, getMediaUrl, withDemo, bareAppPath } from '../utils/constants';
import { setSidebarOpen, toggleSidebarCollapsed } from '../redux/slices/uiSlice';
import api, { extractData } from '../services/api';
import NotificationBell from '../components/notifications/NotificationBell';
import GateSoundButton from '../components/gate/GateSoundButton';
import { brand, createAppTheme } from '../styles/theme';
import DemoRoleList from '../components/demo/DemoRoleList';
import {
  clearDemoSession,
  enterDemoRole,
  isDemoSession,
  readDemoHostel,
  readDemoPeople,
  rememberDemoPack,
} from '../utils/demoSession';

const pageTheme = createAppTheme('light');
import BrandLockup from '../components/common/BrandLockup';
import ReaderActivityBanner from '../components/gate/ReaderActivityBanner';

const DRAWER_COLLAPSED = 72;
const LABEL_CHAR_PX = 7.6;
const NAV_CHROME_PX = 12 + 20 + 8 + 14;
const BRAND_SIZE = 40;

const brandLockupWidth = (size) => {
  const mark = Math.round((1054 / 734) * size);
  const name = size >= 36 ? 128 : 112;
  return mark + 10 + name;
};

const drawerWidthForLabels = (labels) => {
  const longest = labels.reduce((max, label) => Math.max(max, String(label || '').length), 8);
  const fromLabels = Math.ceil(NAV_CHROME_PX + longest * LABEL_CHAR_PX);
  const fromBrand = Math.ceil(20 + brandLockupWidth(BRAND_SIZE));
  return Math.min(220, Math.max(148, fromLabels, fromBrand));
};

const NAV_SECTIONS = [
  { id: 'home', label: 'Home' },
  { id: 'property', label: 'Property' },
  { id: 'finance', label: 'Finance' },
  { id: 'ops', label: 'Operations' },
  { id: 'admin', label: 'More' },
];

const sectionForPath = (path) => {
  if (path.startsWith('/dashboard')) return 'home';
  if (path.startsWith('/hostels') || path.startsWith('/booking-requests') || path.startsWith('/listing-analytics') || path.startsWith('/rooms') || path.startsWith('/tenants') || path.startsWith('/super-admin')) return 'property';
  if (path.startsWith('/rent') || path.startsWith('/revenue') || path.startsWith('/expenses')) return 'finance';
  if (
    path.startsWith('/visitors') || path.startsWith('/complaints') || path.startsWith('/maintenance')
    || path.startsWith('/notices') || path.startsWith('/vacate-notices') || path.startsWith('/staff') || path.startsWith('/attendance')
    || path.startsWith('/inventory') || path.startsWith('/gate')
  ) return 'ops';
  return 'admin';
};

const ICON_MAP = {
  Dashboard: DashboardIcon,
  Business: BusinessIcon,
  MeetingRoom: MeetingRoomIcon,
  People: PeopleIcon,
  Payments: PaymentsIcon,
  Receipt: ReceiptIcon,
  Badge: BadgeIcon,
  ReportProblem: ReportProblemIcon,
  Build: BuildIcon,
  Campaign: CampaignIcon,
  EventBusy: EventBusyIcon,
  Groups: GroupsIcon,
  EventAvailable: EventAvailableIcon,
  Inventory: InventoryIcon,
  SensorDoor: SensorDoorIcon,
  Assessment: AssessmentIcon,
  TrendingUp: TrendingUpIcon,
  Settings: SettingsIcon,
  Person: PersonIcon,
  EventNote: EventNoteIcon,
  Insights: InsightsIcon,
  CardMembership: CardMembershipIcon,
  SupportAgent: SupportAgentIcon,
};

const DashboardLayout = () => {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const navigate = useNavigate();
  const location = useLocation();
  const dispatch = useDispatch();
  const { user, logout, isSuperAdmin } = useAuth();
  const { ready: entitlementsReady, flags: entitlementFlags } = useEntitlements();
  const { sidebarOpen, sidebarCollapsed } = useSelector((state) => state.ui);
  const [anchorEl, setAnchorEl] = useState(null);
  const [quickEl, setQuickEl] = useState(null);
  const [demoOn] = useState(() => isDemoSession());
  const [demoPeople, setDemoPeople] = useState(() => readDemoPeople());
  const [demoHostel, setDemoHostel] = useState(() => readDemoHostel());
  const [switching, setSwitching] = useState('');
  const [switchError, setSwitchError] = useState('');

  useEffect(() => {
    dispatch(setSidebarOpen(!isMobile));
  }, [isMobile, dispatch]);

  useEffect(() => {
    if (!demoOn) return undefined;
    let cancelled = false;
    api.get('/public/demo')
      .then(({ data }) => {
        if (cancelled) return;
        rememberDemoPack(extractData(data));
        setDemoPeople(readDemoPeople());
        setDemoHostel(readDemoHostel());
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [demoOn, user?.id]);

  const switchDemoRole = async (person) => {
    if (!person || person.role === user?.role) {
      setAnchorEl(null);
      return;
    }
    setSwitching(person.role);
    setSwitchError('');
    try {
      await enterDemoRole(person.role, { dispatch, navigate });
      setAnchorEl(null);
    } catch (err) {
      setSwitchError(err.response?.data?.message || 'Could not switch that desk');
    } finally {
      setSwitching('');
    }
  };

  const displayName = [user?.first_name, user?.last_name].filter(Boolean).join(' ').trim() || 'Vita Stay';

  const navLabel = (item) => {
    const labels = {
      tenant: {
        '/dashboard': 'My stay',
        '/rent': 'Pay rent',
        '/complaints': 'Requests',
        '/visitors': 'Guests',
        '/notices': 'Notices',
        '/vacate-notices': 'Vacate Intimations',
      },
      owner: {
        '/dashboard': 'Today',
        '/hostels': 'PGs',
        '/tenants': 'Tenants',
        '/complaints': 'Requests',
        '/visitors': 'Guests',
        '/booking-requests': 'Booking requests',
      },
      supervisor: {
        '/dashboard': 'Today',
        '/hostels': 'PGs',
        '/tenants': 'Tenants',
        '/complaints': 'Requests',
        '/visitors': 'Guests',
      },
      staff: {
        '/dashboard': 'Today',
        '/complaints': 'Requests',
      },
    };
    return labels[user?.role]?.[item.path] || item.label;
  };

  const navSections = useMemo(() => {
    const PATH_TO_PAGE_KEY = {
      '/tenants': 'tenants',
      '/rent': 'rent',
      '/revenue': 'revenue',
      '/expenses': 'expenses',
      '/vacate-notices': 'vacate_intimations',
      '/visitors': 'guests',
      '/complaints': 'requests',
      '/maintenance': 'maintenance',
      '/notices': 'notices',
      '/staff': 'staff',
      '/attendance': 'attendance',
      '/inventory': 'inventory',
      '/gate': 'gate',
      '/reports': 'reports',
      '/settings': 'settings',
    };
    const hasCustomStaffPages = ['staff', 'supervisor'].includes(user?.role)
      && Array.isArray(user?.allowed_pages)
      && user.allowed_pages.length > 0;

    const navItems = NAV_ITEMS.filter((item) => {
      if (hasCustomStaffPages) {
        if (item.path === '/dashboard' || item.path === '/profile') return true;
        const pageKey = PATH_TO_PAGE_KEY[item.path];
        if (!pageKey || !user.allowed_pages.includes(pageKey)) return false;
      } else if (!item.roles.includes(user?.role)) {
        return false;
      }
      if (isSuperAdmin || !item.entitlement) return true;
      if (!entitlementsReady) return false;
      return Boolean(entitlementFlags[item.entitlement]);
    }).map((item) => ({ ...item, label: navLabel(item) }));
    return NAV_SECTIONS
      .map((section) => ({
        ...section,
        items: navItems.filter((item) => sectionForPath(item.path) === section.id),
      }))
      .filter((section) => section.items.length > 0);
  }, [user?.role, user?.allowed_pages, isSuperAdmin, entitlementsReady, entitlementFlags]);

  const expandedDrawerWidth = useMemo(
    () => drawerWidthForLabels(navSections.flatMap((section) => [
      section.label,
      ...section.items.map((item) => item.label),
    ])),
    [navSections],
  );
  const quickItems = navSections.flatMap((section) => section.items);
  const mobileTabs = [
    { label: 'Today', path: '/dashboard' },
    { label: 'Gate', path: '/gate' },
    { label: 'Tenants', path: '/tenants' },
    { label: 'Rent', path: '/rent' },
  ].flatMap((tab) => {
    const item = quickItems.find((row) => row.path === tab.path);
    return item ? [{ ...tab, icon: item.icon }] : [];
  });
  const demoTitle = demoPeople.find((person) => person.role === user?.role)?.title;
  const drawerWidth = sidebarCollapsed ? DRAWER_COLLAPSED : expandedDrawerWidth;

  const closeMobileNav = () => {
    if (isMobile) dispatch(setSidebarOpen(false));
  };

  const here = bareAppPath(location.pathname);
  const mobileTitle = quickItems.find((item) => here === item.path || here.startsWith(`${item.path}/`))?.label
    || (here.startsWith('/dashboard') ? 'Today' : 'Vita Stay');
  const onDemoUrl = location.pathname.startsWith('/demo/');
  if (isDemoSession() && !onDemoUrl) {
    return <Navigate to={`/demo${location.pathname}${location.search}`} replace />;
  }
  if (!isDemoSession() && onDemoUrl) {
    return <Navigate to={`${here}${location.search}`} replace />;
  }

  const drawerContent = (
    <Box sx={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, color: brand.ink }}>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: sidebarCollapsed ? 'center' : 'space-between',
          px: sidebarCollapsed ? 0.75 : 1.25,
          py: 1.25,
          minHeight: 56,
          width: '100%',
          overflow: 'hidden',
          boxSizing: 'border-box',
        }}
      >
        <BrandLockup size={BRAND_SIZE} showName={!sidebarCollapsed} nameColor={brand.ink} name={displayName} />
      </Box>
      {demoOn && !sidebarCollapsed && (
        <Box sx={{ px: 1.5, pb: 1.25 }}>
          <Typography sx={{ fontWeight: 750, fontSize: '0.92rem', lineHeight: 1.2, color: brand.ink }}>
            {user?.first_name} {user?.last_name}
          </Typography>
          <Typography sx={{ fontSize: '0.75rem', color: brand.parrot, fontWeight: 700 }}>
            {demoTitle || user?.role}
          </Typography>
        </Box>
      )}
      <Divider sx={{ borderColor: '#E6E8EF' }} />
      <Box sx={{ flex: 1, px: 0.5, py: 0.75, overflowY: 'auto' }}>
        {navSections.map((section, sectionIndex) => (
          <Box key={section.id} sx={{ mb: 0.5, pt: sidebarCollapsed && sectionIndex ? 0.5 : 0, mt: sidebarCollapsed && sectionIndex ? 0.5 : 0, borderTop: sidebarCollapsed && sectionIndex ? '1px solid #E6E8EF' : 'none' }}>
            {!sidebarCollapsed && (
              <Typography
                sx={{
                  px: 1,
                  pt: 1,
                  pb: 0.25,
                  fontSize: '0.62rem',
                  fontWeight: 700,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  color: '#8B93A7',
                }}
              >
                {section.label}
              </Typography>
            )}
            {section.items.map((item) => {
              const Icon = ICON_MAP[item.icon] || DashboardIcon;
              const to = item.path === '/dashboard' ? getDashboardPath(user?.role) : withDemo(item.path);
              const isActive = here === item.path || here.startsWith(`${item.path}/`);
              return (
                <Tooltip key={item.path} title={sidebarCollapsed ? item.label : ''} placement="right">
                  <ListItemButton
                    component={NavLink}
                    to={to}
                    onClick={closeMobileNav}
                    selected={isActive}
                    disableRipple
                    sx={{
                      borderRadius: 2,
                      mb: 0.25,
                      minHeight: 40,
                      py: 0.75,
                      justifyContent: sidebarCollapsed ? 'center' : 'flex-start',
                      px: sidebarCollapsed ? 0 : 1.25,
                      color: '#3C4458',
                      '&:hover': {
                        bgcolor: '#EEF0F6',
                        color: brand.greenText,
                        '& .MuiListItemIcon-root': { color: brand.greenText },
                      },
                      '&.Mui-selected': {
                        bgcolor: '#E8F7EE',
                        color: brand.greenText,
                        '&:hover': { bgcolor: '#DCF2E4', color: brand.greenText },
                      },
                    }}
                  >
                    <ListItemIcon
                      sx={{
                        minWidth: sidebarCollapsed ? 0 : 28,
                        justifyContent: 'center',
                        color: isActive ? brand.greenText : '#6B7288',
                      }}
                    >
                      <Icon sx={{ fontSize: 18 }} />
                    </ListItemIcon>
                    {!sidebarCollapsed && (
                      <ListItemText
                        primary={item.label}
                        sx={{ flex: '0 1 auto', m: 0 }}
                        primaryTypographyProps={{
                          fontSize: '0.8125rem',
                          fontWeight: isActive ? 600 : 400,
                          lineHeight: 1.2,
                          noWrap: true,
                        }}
                      />
                    )}
                  </ListItemButton>
                </Tooltip>
              );
            })}
          </Box>
        ))}
      </Box>
    </Box>
  );

  return (
    <Box data-surface="canvas" sx={{ display: 'flex', minHeight: '100dvh', position: 'relative', bgcolor: 'transparent' }}>
      <AppBar
          position="fixed"
        color="inherit"
        sx={{
          width: { md: sidebarOpen ? `calc(100% - ${drawerWidth}px)` : '100%' },
          ml: { md: sidebarOpen ? `${drawerWidth}px` : 0 },
          transition: theme.transitions.create(['width', 'margin'], { duration: theme.transitions.duration.shorter }),
          bgcolor: 'rgba(255, 255, 255, 0.72)',
          backdropFilter: 'saturate(180%) blur(20px)',
          WebkitBackdropFilter: 'saturate(180%) blur(20px)',
          borderBottom: '1px solid rgba(0, 0, 0, 0.06)',
          color: brand.ink,
          boxShadow: 'none',
          pt: 'env(safe-area-inset-top)',
        }}
      >
        <Toolbar sx={{ gap: 1, minHeight: '52px !important', px: { xs: 1.5, sm: 2 } }}>
          {isMobile && (
            <Typography sx={{ fontWeight: 800, fontSize: '1.05rem', color: brand.ink, flexShrink: 0 }}>
              {mobileTitle}
            </Typography>
          )}
          {demoOn && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexShrink: 0 }}>
              <Box sx={{ px: 1.25, py: 0.45, borderRadius: 999, bgcolor: brand.cream, color: brand.navy, fontSize: '0.68rem', fontWeight: 800, letterSpacing: '0.04em', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>
                Demo · sample locked
              </Box>
              {demoHostel?.name && (
                <Box sx={{ display: { xs: 'none', lg: 'block' }, px: 1.25, py: 0.45, borderRadius: 999, border: '1px solid #E6E8EF', color: brand.ink, fontSize: '0.75rem', fontWeight: 700, whiteSpace: 'nowrap', maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {demoHostel.name}
                </Box>
              )}
            </Box>
          )}
          {!isMobile && ['super_admin', 'owner', 'supervisor'].includes(user?.role) && !['/tenants', '/rooms', '/staff', '/rent'].includes(here) && (
            <Box sx={{ width: '100%', maxWidth: demoOn ? 320 : 480, display: { xs: 'none', md: 'block' } }}>
              <SearchBar placeholder="Search tenants, rooms, hostels..." globalSearch />
            </Box>
          )}
          <Box sx={{ flex: 1 }} />
          {demoOn && (
            <Button
              onClick={(event) => setQuickEl(event.currentTarget)}
              sx={{ display: { xs: 'none', sm: 'inline-flex' }, bgcolor: brand.parrot, color: brand.ink, borderRadius: '10px', px: 1.5, minHeight: 36, '&:hover': { bgcolor: brand.parrotHover } }}
            >
              Quick action
            </Button>
          )}
          <GateSoundButton iconColor={brand.ink} />
          <NotificationBell iconColor={brand.ink} />
          <IconButton
            onClick={(e) => setAnchorEl(e.currentTarget)}
            aria-label={demoOn ? 'Switch demo role' : 'Account'}
            sx={{ borderRadius: '12px', gap: 1, px: demoOn ? 0.75 : 0.5, color: brand.ink }}
          >
            <Avatar
              src={getMediaUrl(user?.avatar) || undefined}
              sx={{ width: 36, height: 36, bgcolor: brand.parrot, color: brand.ink, fontSize: '0.875rem' }}
            >
              {getInitials(user?.first_name, user?.last_name)}
            </Avatar>
            {demoOn && (
              <Box sx={{ display: { xs: 'none', sm: 'block' }, textAlign: 'left' }}>
                <Typography sx={{ fontSize: '0.82rem', fontWeight: 750, lineHeight: 1.15, color: brand.ink }}>
                  {user?.first_name} {user?.last_name}
                </Typography>
                <Typography sx={{ fontSize: '0.7rem', color: brand.parrot, fontWeight: 700, lineHeight: 1.2 }}>
                  {demoTitle || user?.role}
                </Typography>
              </Box>
            )}
          </IconButton>
          <Menu
            anchorEl={quickEl}
            open={Boolean(quickEl)}
            onClose={() => setQuickEl(null)}
            transformOrigin={{ horizontal: 'right', vertical: 'top' }}
            anchorOrigin={{ horizontal: 'right', vertical: 'bottom' }}
            PaperProps={{ sx: { minWidth: 220, borderRadius: 2, mt: 1, bgcolor: '#fff', color: brand.ink } }}
          >
            {quickItems.map((item) => (
              <MenuItem
                key={item.path}
                onClick={() => { setQuickEl(null); navigate(item.path === '/dashboard' ? getDashboardPath(user?.role) : withDemo(item.path)); }}
              >
                {item.label}
              </MenuItem>
            ))}
          </Menu>
          <Menu
            anchorEl={anchorEl}
            open={Boolean(anchorEl)}
            onClose={() => setAnchorEl(null)}
            transformOrigin={{ horizontal: 'right', vertical: 'top' }}
            anchorOrigin={{ horizontal: 'right', vertical: 'bottom' }}
            PaperProps={{ sx: { minWidth: demoOn ? 300 : 200, borderRadius: 2, mt: 1, p: demoOn ? 0.5 : 0, bgcolor: '#fff', color: brand.ink } }}
          >
            {demoOn ? (
              <Box>
                <Typography sx={{ px: 1.5, pt: 1, pb: 0.5, fontSize: '0.72rem', fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: brand.greenText }}>
                  Switch demo role
                </Typography>
                <DemoRoleList
                  people={demoPeople}
                  currentRole={user?.role}
                  busy={switching}
                  onPick={switchDemoRole}
                />
                {switchError && (
                  <Typography role="alert" sx={{ px: 1.5, py: 0.5, color: '#9B1C1C', fontSize: '0.8rem', fontWeight: 700 }}>
                    {switchError}
                  </Typography>
                )}
                <Divider sx={{ my: 0.5 }} />
              </Box>
            ) : (
              <Box sx={{ px: 2, py: 1.5 }}>
                <Typography variant="subtitle2" fontWeight={600}>
                  {user?.first_name} {user?.last_name}
                </Typography>
                <Typography variant="caption" sx={{ display: 'block', color: 'rgba(11, 29, 58, 0.62)', userSelect: 'none' }}>
                  {ROLE_LABELS[user?.role] || user?.role}
                </Typography>
              </Box>
            )}
            {!demoOn && <Divider />}
            <MenuItem component={RouterLink} to={withDemo('/profile')} onClick={() => setAnchorEl(null)}>
              <ListItemIcon><PersonIcon fontSize="small" /></ListItemIcon>
              Profile
            </MenuItem>
            <MenuItem onClick={() => { setAnchorEl(null); clearDemoSession(); logout(); }}>
              <ListItemIcon><LogoutIcon fontSize="small" /></ListItemIcon>
              Logout
            </MenuItem>
          </Menu>
        </Toolbar>
      </AppBar>

      <Drawer
        variant={isMobile ? 'temporary' : 'persistent'}
        open={sidebarOpen}
        onClose={() => dispatch(setSidebarOpen(false))}
        ModalProps={{ keepMounted: true }}
        sx={{
          width: isMobile ? 0 : (sidebarOpen ? drawerWidth : 0),
          flexShrink: 0,
          zIndex: (t) => (isMobile ? t.zIndex.modal : 'auto'),
          '& .MuiDrawer-paper': {
            width: drawerWidth,
            boxSizing: 'border-box',
            transition: theme.transitions.create('width', { duration: theme.transitions.duration.shorter }),
            overflowX: 'hidden',
            bgcolor: 'rgba(245, 245, 247, 0.78)',
            backdropFilter: 'saturate(180%) blur(20px)',
            WebkitBackdropFilter: 'saturate(180%) blur(20px)',
            borderRight: '1px solid rgba(0, 0, 0, 0.06)',
            color: brand.ink,
            backgroundImage: 'none',
            display: 'flex',
            flexDirection: 'column',
          },
        }}
      >
        {drawerContent}
        {!isMobile && (
          <Box sx={{ p: 1, borderTop: '1px solid #E6E8EF' }}>
            <IconButton
              onClick={() => dispatch(toggleSidebarCollapsed())}
              sx={{ width: '100%', borderRadius: 2, color: brand.ink }}
            >
              <ChevronLeftIcon sx={{ transform: sidebarCollapsed ? 'rotate(180deg)' : 'none', transition: '0.2s' }} />
            </IconButton>
          </Box>
        )}
      </Drawer>

      <ThemeProvider theme={pageTheme}>
      <Box
        component="main"
        sx={{
          position: 'relative',
          zIndex: 1,
          flex: 1,
          minWidth: 0,
          width: '100%',
          p: { xs: 1.5, sm: 2.5 },
          pb: { xs: 'calc(76px + env(safe-area-inset-bottom))', md: 2.5 },
          mt: '52px',
          transition: theme.transitions.create(['margin', 'width'], { duration: theme.transitions.duration.shorter }),
          bgcolor: '#F4F6FA',
          color: brand.ink,
          minHeight: 'calc(100dvh - 52px)',
        }}
        className="page-container"
      >
        <Outlet />
        {['super_admin', 'owner', 'supervisor', 'staff'].includes(user?.role) && <ReaderActivityBanner />}
      </Box>
      {isMobile && (
        <Box
          component="nav"
          aria-label="Desk"
          sx={{
            position: 'fixed',
            left: 0,
            right: 0,
            bottom: 0,
            zIndex: 1200,
            display: 'flex',
            bgcolor: 'rgba(255, 255, 255, 0.94)',
            borderTop: '1px solid rgba(0, 0, 0, 0.08)',
            pb: 'env(safe-area-inset-bottom)',
            backdropFilter: 'blur(16px)',
          }}
        >
          {mobileTabs.map((tab) => {
            const Icon = ICON_MAP[tab.icon] || DashboardIcon;
            const to = tab.path === '/dashboard' ? getDashboardPath(user?.role) : withDemo(tab.path);
            const active = tab.path === '/dashboard' ? here.startsWith('/dashboard') : (here === tab.path || here.startsWith(`${tab.path}/`));
            return (
              <Button
                key={tab.path}
                component={RouterLink}
                to={to}
                onClick={closeMobileNav}
                sx={{
                  flex: 1,
                  minHeight: 56,
                  borderRadius: 0,
                  flexDirection: 'column',
                  gap: 0.25,
                  color: active ? brand.greenText : '#5C6578',
                  fontSize: '0.68rem',
                  fontWeight: 700,
                  textTransform: 'none',
                }}
              >
                <Icon sx={{ fontSize: 22 }} />
                {tab.label}
              </Button>
            );
          })}
          <Button
            onClick={() => dispatch(setSidebarOpen(true))}
            sx={{
              flex: 1,
              minHeight: 56,
              borderRadius: 0,
              flexDirection: 'column',
              gap: 0.25,
              color: '#5C6578',
              fontSize: '0.68rem',
              fontWeight: 700,
              textTransform: 'none',
            }}
          >
            <MenuIcon sx={{ fontSize: 22 }} />
            More
          </Button>
        </Box>
      )}
      </ThemeProvider>
    </Box>
  );
};

export default DashboardLayout;
