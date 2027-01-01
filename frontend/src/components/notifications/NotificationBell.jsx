import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import {
  Badge, Box, Button, CircularProgress, IconButton, Popover, Tab, Tabs, Typography, alpha,
} from '@mui/material';
import NotificationsNoneIcon from '@mui/icons-material/NotificationsNone';
import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined';
import ReportProblemOutlinedIcon from '@mui/icons-material/ReportProblemOutlined';
import BuildOutlinedIcon from '@mui/icons-material/BuildOutlined';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import CampaignOutlinedIcon from '@mui/icons-material/CampaignOutlined';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline';
import dayjs from 'dayjs';
import api, { extractPaginated, getErrorMessage } from '../../services/api';
import {
  setNotifications, markNotificationRead, markAllNotificationsRead, restoreUnread,
} from '../../redux/slices/uiSlice';
import useAuth from '../../hooks/useAuth';
import { brand } from '../../styles/theme';
import { withDemo } from '../../utils/constants';
import { optimistic } from '../../utils/optimistic';

const noticeData = (row) => {
  const raw = row?.data;
  if (!raw) return {};
  if (typeof raw === 'string') {
    try { return JSON.parse(raw); } catch { return {}; }
  }
  return raw;
};

const ROLE_PAGES = {
  tenant: ['/rent', '/complaints', '/visitors', '/notices', '/dashboard', '/profile'],
  staff: ['/maintenance', '/visitors', '/vacate-notices', '/booking-requests', '/notices', '/gate', '/dashboard', '/profile'],
  seeker: ['/account'],
};

const withinRole = (role, path) => {
  const pages = ROLE_PAGES[role];
  if (!pages || !path) return path;
  const base = `/${String(path).split('/').filter(Boolean)[0] || ''}`;
  return pages.includes(base) ? path : '/dashboard';
};

const actionHref = (row, role) => {
  const data = noticeData(row);
  const id = data.entity_id || data.booking_id;
  let path = null;
  if (String(data.kind || '').startsWith('vacate')) path = role === 'tenant' ? '/dashboard' : '/vacate-notices';
  else if (row.type === 'rent') path = role === 'seeker' ? '/account' : '/rent';
  else if (row.type === 'complaint') path = role === 'tenant' ? '/complaints' : '/maintenance';
  else if (row.type === 'visitor') path = '/visitors';
  else if (row.type === 'maintenance') path = '/maintenance';
  else if (id && (role === 'seeker' || role === 'tenant')) path = `/bookings/${id}`;
  else if (data.kind && String(data.kind).includes('plan')) path = '/settings?tab=plan';
  else if (String(row.title || '').toLowerCase().includes('plan')) path = '/settings?tab=plan';
  else if (id) path = '/booking-requests';
  return path ? withinRole(role, path) : null;
};

export { actionHref };

const iconFor = (row) => {
  if (row.type === 'rent') return PaymentsOutlinedIcon;
  if (row.type === 'complaint') return ReportProblemOutlinedIcon;
  if (row.type === 'maintenance') return BuildOutlinedIcon;
  if (row.type === 'visitor') return GroupsOutlinedIcon;
  if (row.type === 'announcement') return CampaignOutlinedIcon;
  if (row.type === 'success') return CheckCircleOutlineIcon;
  if (row.type === 'error' || row.type === 'warning') return ErrorOutlineIcon;
  const title = String(row.title || '').toLowerCase();
  if (title.includes('declin') || title.includes('cancel')) return ErrorOutlineIcon;
  if (title.includes('accept') || title.includes('confirm') || title.includes('paid')) return CheckCircleOutlineIcon;
  return NotificationsNoneIcon;
};

const ago = (value) => {
  const then = dayjs(value);
  if (!then.isValid()) return '';
  const mins = dayjs().diff(then, 'minute');
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = dayjs().diff(then, 'hour');
  if (hours < 24) return `${hours}h ago`;
  return then.format('DD/MM/YYYY');
};

const groupLabel = (value) => {
  const then = dayjs(value);
  if (then.isSame(dayjs(), 'day')) return 'Today';
  if (then.isSame(dayjs().subtract(1, 'day'), 'day')) return 'Yesterday';
  return 'Earlier';
};

const NotificationBell = ({
  iconColor = 'inherit',
  anchorOrigin = { vertical: 'bottom', horizontal: 'right' },
  transformOrigin = { vertical: 'top', horizontal: 'right' },
}) => {
  const { user } = useAuth();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const items = useSelector((state) => state.ui.notifications);
  const unreadCount = useSelector((state) => state.ui.unreadCount);
  const [anchor, setAnchor] = useState(null);
  const [tab, setTab] = useState('all');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const seen = useRef(new Set());
  const [freshIds, setFreshIds] = useState(() => new Set());

  useEffect(() => {
    const fresh = [];
    items.forEach((row) => {
      if (seen.current.has(row.id)) return;
      seen.current.add(row.id);
      fresh.push(row.id);
    });
    if (fresh.length) setFreshIds((prev) => new Set([...prev, ...fresh]));
  }, [items]);

  const load = useCallback(async ({ quiet } = {}) => {
    if (!quiet) setLoading(true);
    setError('');
    try {
      const [allRes, unreadRes] = await Promise.all([
        api.get('/settings/notifications', { params: { limit: 40 }, skipPageError: true }),
        api.get('/settings/notifications', { params: { unreadOnly: 'true', limit: 1 }, skipPageError: true }),
      ]);
      const list = extractPaginated(allRes.data).data || [];
      const unreadTotal = extractPaginated(unreadRes.data).pagination?.total || 0;
      dispatch(setNotifications({ items: list, unreadCount: unreadTotal }));
    } catch (err) {
      if (!quiet) setError(getErrorMessage(err));
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [dispatch]);

  useEffect(() => {
    if (!user) return undefined;
    load({ quiet: true });
    const timer = setInterval(() => load({ quiet: true }), 20000);
    return () => clearInterval(timer);
  }, [user, load]);

  const visible = useMemo(
    () => (tab === 'unread' ? items.filter((row) => !row.is_read) : items),
    [items, tab],
  );

  const groups = useMemo(() => {
    const order = ['Today', 'Yesterday', 'Earlier'];
    const buckets = new Map();
    visible.forEach((row) => {
      const label = groupLabel(row.created_at);
      const list = buckets.get(label) || [];
      list.push(row);
      buckets.set(label, list);
    });
    return order.filter((label) => buckets.has(label)).map((label) => ({ label, rows: buckets.get(label) }));
  }, [visible]);

  const open = (event) => {
    setAnchor(event.currentTarget);
    load();
  };

  const markRead = async (row) => {
    if (row.is_read) return;
    await optimistic({
      key: 'notifications',
      apply: () => dispatch(markNotificationRead(row.id)),
      send: () => api.patch(`/settings/notifications/${row.id}/read`),
      undo: () => dispatch(restoreUnread({ ids: [row.id], count: 1 })),
    }).catch(() => { /* the row goes back to unread */ });
  };

  const markAll = async () => {
    const ids = items.filter((row) => !row.is_read).map((row) => row.id);
    const count = unreadCount;
    setError('');
    try {
      await optimistic({
        key: 'notifications',
        apply: () => dispatch(markAllNotificationsRead()),
        send: () => api.patch('/settings/notifications/read-all'),
        undo: () => dispatch(restoreUnread({ ids, count })),
      });
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  const openRow = (row) => {
    markRead(row);
    const to = actionHref(row, user?.role);
    setAnchor(null);
    if (to) navigate(withDemo(to));
  };

  return (
    <>
      <IconButton onClick={open} aria-label="Notifications" sx={{ color: iconColor }}>
        <Badge badgeContent={unreadCount} color="error" max={9}>
          <NotificationsNoneIcon />
        </Badge>
      </IconButton>
      <Popover
        open={Boolean(anchor)}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={anchorOrigin}
        transformOrigin={transformOrigin}
        slotProps={{
          paper: {
            sx: {
              width: { xs: 'min(100vw - 24px, 400px)', sm: 400 },
              maxHeight: 'min(70vh, 560px)',
              display: 'flex',
              flexDirection: 'column',
              bgcolor: '#fff',
              color: brand.ink,
              borderRadius: '14px',
              mt: 1,
            },
          },
        }}
      >
        <Box sx={{ px: 2, pt: 1.5, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
          <Typography sx={{ fontFamily: '"Syne", "DM Sans", sans-serif', fontWeight: 800, color: brand.navy }}>
            Updates
          </Typography>
          <Button
            size="small"
            variant="text"
            onClick={markAll}
            disabled={!unreadCount}
            sx={{ color: brand.greenText, fontWeight: 700, whiteSpace: 'nowrap', '&.Mui-disabled': { color: alpha(brand.navy, 0.35) } }}
          >
            Mark all as read
          </Button>
        </Box>
        <Tabs
          value={tab}
          onChange={(_, value) => setTab(value)}
          sx={{ px: 1, minHeight: 44, '& .MuiTab-root': { minHeight: 44, fontWeight: 700, color: alpha(brand.navy, 0.55) }, '& .Mui-selected': { color: `${brand.navy} !important` }, '& .MuiTabs-indicator': { bgcolor: brand.greenText } }}
        >
          <Tab value="all" label="All" />
          <Tab value="unread" label={unreadCount ? `Unread ${unreadCount}` : 'Unread'} />
        </Tabs>
        <Box sx={{ overflow: 'auto', flex: 1, px: 1, pb: 1 }}>
          {loading && items.length === 0 && (
            <Box sx={{ py: 6, display: 'flex', justifyContent: 'center' }}>
              <CircularProgress size={22} sx={{ color: brand.greenText }} />
            </Box>
          )}
          {!loading && error && (
            <Typography sx={{ px: 1.5, py: 3, color: brand.ink }}>{error}</Typography>
          )}
          {!loading && !error && visible.length === 0 && (
            <Box sx={{ py: 6, textAlign: 'center', color: alpha(brand.navy, 0.62) }}>
              <NotificationsNoneIcon sx={{ fontSize: 36, mb: 1 }} />
              <Typography fontWeight={700} sx={{ color: brand.navy }}>
                {tab === 'unread' ? 'No unread updates' : 'No updates yet'}
              </Typography>
              <Typography variant="body2">Booking and stay notices show up here.</Typography>
            </Box>
          )}
          {groups.map((group) => (
            <Box key={group.label} sx={{ mt: 1 }}>
              <Typography sx={{ px: 1, py: 0.5, fontSize: '0.72rem', fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase', color: alpha(brand.navy, 0.5) }}>
                {group.label}
              </Typography>
              {group.rows.map((row) => {
                const Icon = iconFor(row);
                const fresh = freshIds.has(row.id);
                return (
                  <Box
                    key={row.id}
                    component="button"
                    type="button"
                    onClick={() => openRow(row)}
                    sx={{
                      width: '100%',
                      textAlign: 'left',
                      border: 0,
                      cursor: 'pointer',
                      display: 'grid',
                      gridTemplateColumns: '36px minmax(0, 1fr)',
                      gap: 1.25,
                      p: 1.25,
                      mb: 0.5,
                      borderRadius: '12px',
                      bgcolor: row.is_read ? 'transparent' : alpha(brand.navy, 0.04),
                      color: brand.ink,
                      animation: fresh ? 'inboxIn 280ms ease' : 'none',
                      '@keyframes inboxIn': {
                        from: { opacity: 0, transform: 'translateY(-4px)' },
                        to: { opacity: 1, transform: 'none' },
                      },
                      '&:hover': { bgcolor: alpha(brand.navy, 0.06) },
                    }}
                  >
                    <Box sx={{ width: 36, height: 36, borderRadius: '10px', bgcolor: alpha(brand.navy, 0.06), color: brand.greenText, display: 'grid', placeItems: 'center' }}>
                      <Icon sx={{ fontSize: 18 }} />
                    </Box>
                    <Box sx={{ minWidth: 0 }}>
                      <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1 }}>
                        <Typography sx={{ fontWeight: row.is_read ? 650 : 800, color: brand.navy, fontSize: '0.92rem' }}>
                          {row.title}
                        </Typography>
                        <Typography sx={{ flexShrink: 0, fontSize: '0.75rem', color: alpha(brand.navy, 0.5) }}>
                          {ago(row.created_at)}
                        </Typography>
                      </Box>
                      <Typography sx={{ mt: 0.25, fontSize: '0.84rem', color: alpha(brand.navy, 0.72), lineHeight: 1.4 }}>
                        {row.message}
                      </Typography>
                    </Box>
                  </Box>
                );
              })}
            </Box>
          ))}
        </Box>
      </Popover>
    </>
  );
};

export default NotificationBell;
