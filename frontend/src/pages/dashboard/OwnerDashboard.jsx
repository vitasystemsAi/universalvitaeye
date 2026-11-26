import { useEffect, useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import {
  Grid, Card, CardContent, Typography, Box, Button, ToggleButton, ToggleButtonGroup,
  alpha, useTheme,
} from '@mui/material';
import BusinessIcon from '@mui/icons-material/Business';
import MeetingRoomIcon from '@mui/icons-material/MeetingRoom';
import PaymentsIcon from '@mui/icons-material/Payments';
import ReportProblemIcon from '@mui/icons-material/ReportProblem';
import BuildIcon from '@mui/icons-material/Build';
import BadgeIcon from '@mui/icons-material/Badge';
import HotelIcon from '@mui/icons-material/Hotel';
import PersonAddIcon from '@mui/icons-material/PersonAdd';
import CampaignIcon from '@mui/icons-material/Campaign';
import AssessmentIcon from '@mui/icons-material/Assessment';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import PageHeader from '../../components/common/PageHeader';
import LoadingSkeleton from '../../components/common/LoadingSkeleton';
import LineChart from '../../components/charts/LineChart';
import BarChart from '../../components/charts/BarChart';
import DoughnutChart from '../../components/charts/DoughnutChart';
import api, { extractData, getErrorMessage } from '../../services/api';
import { formatCurrency } from '../../utils/constants';
import { useSnackbar } from 'notistack';
import { atmosphereOutlinedBtnSx } from '../../styles/atmosphere';

const RANGES = [
  { value: 3, label: '3M' },
  { value: 6, label: '6M' },
  { value: 12, label: '12M' },
];

const Metric = ({ title, value, hint, icon: Icon, color, to }) => {
  const theme = useTheme();
  const tone = theme.palette[color]?.main || theme.palette.primary.main;

  return (
    <Box
      component={RouterLink}
      to={to}
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        minWidth: 0,
        px: 1.25,
        py: 1,
        textDecoration: 'none',
        color: 'inherit',
        borderRadius: 1.5,
        '&:hover': { bgcolor: alpha(tone, 0.08) },
      }}
    >
      <Box
        sx={{
          width: 30,
          height: 30,
          borderRadius: 1,
          flexShrink: 0,
          display: 'grid',
          placeItems: 'center',
          bgcolor: alpha(tone, 0.14),
          color: tone,
        }}
      >
        <Icon sx={{ fontSize: 16 }} />
      </Box>
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', lineHeight: 1.2 }}>
          {title}
        </Typography>
        <Typography fontWeight={700} noWrap sx={{ fontSize: '0.95rem', lineHeight: 1.25 }}>
          {value}
        </Typography>
        {hint && (
          <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', fontSize: '0.68rem', lineHeight: 1.2 }}>
            {hint}
          </Typography>
        )}
      </Box>
    </Box>
  );
};

const AttentionRow = ({ icon: Icon, label, value, to, tone }) => (
  <Box
    component={RouterLink}
    to={to}
    sx={{
      display: 'flex',
      alignItems: 'center',
      gap: 1,
      px: 1,
      py: 0.75,
      borderRadius: 1.5,
      textDecoration: 'none',
      color: 'inherit',
      '&:hover': { bgcolor: alpha(tone, 0.08) },
    }}
  >
    <Icon sx={{ fontSize: 18, color: tone }} />
    <Typography variant="body2" sx={{ flex: 1 }} noWrap>
      {label}
    </Typography>
    <Typography variant="body2" fontWeight={700}>
      {value}
    </Typography>
    <ChevronRightIcon sx={{ fontSize: 16, color: 'text.disabled' }} />
  </Box>
);

const OwnerDashboard = () => {
  const theme = useTheme();
  const { enqueueSnackbar } = useSnackbar();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [range, setRange] = useState(6);

  useEffect(() => {
    const fetchDashboard = async () => {
      try {
        const { data: res } = await api.get('/dashboard/owner');
        setData(extractData(res));
      } catch (err) {
        enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
      } finally {
        setLoading(false);
      }
    };
    fetchDashboard();
  }, [enqueueSnackbar]);

  const stats = data?.stats || {};
  const charts = data?.charts || {};
  const occupancy = charts.occupancyRate?.[0] || { occupied: 0, vacant: 0 };

  const incomeSeries = useMemo(() => {
    const items = charts.monthlyIncome || [];
    return items.slice(-range);
  }, [charts.monthlyIncome, range]);

  const incomeLabels = incomeSeries.map((item) => item.month_year);
  const incomeValues = incomeSeries.map((item) => parseFloat(item.total || 0));

  const expenseLabels = (charts.expenses || []).map((item) =>
    item.category?.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
  );
  const expenseValues = (charts.expenses || []).map((item) => parseFloat(item.total || 0));

  if (loading) return <LoadingSkeleton variant="dashboard" />;

  const metrics = [
    { title: 'Hostels', value: stats.totalHostels || 0, icon: BusinessIcon, color: 'primary', to: '/hostels' },
    { title: 'Occupied', value: stats.occupiedRooms || 0, hint: `${stats.occupancyRate || 0}% full`, icon: MeetingRoomIcon, color: 'success', to: '/rooms' },
    { title: 'Vacant', value: stats.vacantRooms || 0, icon: HotelIcon, color: 'info', to: '/rooms' },
    { title: 'Income', value: formatCurrency(stats.monthlyIncome), icon: PaymentsIcon, color: 'primary', to: '/revenue' },
    { title: 'Pending', value: formatCurrency(stats.pendingRent), icon: PaymentsIcon, color: 'warning', to: '/rent' },
    { title: 'Complaints', value: stats.complaints || 0, icon: ReportProblemIcon, color: 'error', to: '/complaints' },
    { title: 'Maintenance', value: stats.maintenance || 0, icon: BuildIcon, color: 'warning', to: '/maintenance' },
    { title: 'Visitors', value: stats.visitorsToday || 0, hint: 'today', icon: BadgeIcon, color: 'secondary', to: '/visitors' },
  ];

  return (
    <Box>
      <PageHeader
        dense
        title="Owner Dashboard"
        subtitle="Portfolio, collections, and what needs attention"
      >
        <Button size="small" variant="contained" startIcon={<PaymentsIcon />} component={RouterLink} to="/rent/collect">
          Collect rent
        </Button>
        <Button size="small" variant="outlined" startIcon={<PersonAddIcon />} component={RouterLink} to="/tenants/new" sx={atmosphereOutlinedBtnSx}>
          Tenant
        </Button>
        <Button size="small" variant="outlined" startIcon={<CampaignIcon />} component={RouterLink} to="/notices" sx={atmosphereOutlinedBtnSx}>
          Notice
        </Button>
        <Button size="small" variant="outlined" startIcon={<AssessmentIcon />} component={RouterLink} to="/reports" sx={atmosphereOutlinedBtnSx}>
          Reports
        </Button>
      </PageHeader>

      <Card sx={{ mb: 1.5 }}>
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: {
              xs: 'repeat(2, minmax(0, 1fr))',
              sm: 'repeat(4, minmax(0, 1fr))',
              lg: 'repeat(8, minmax(0, 1fr))',
            },
          }}
        >
          {metrics.map((metric) => (
            <Metric key={metric.title} {...metric} />
          ))}
        </Box>
      </Card>

      <Grid container spacing={1.5}>
        <Grid item xs={12} lg={8}>
          <Card>
            <CardContent sx={{ p: 1.75, '&:last-child': { pb: 1.5 } }}>
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, mb: 0.5 }}>
                <Typography variant="subtitle1" fontWeight={700}>
                  Rent collection
                </Typography>
                <ToggleButtonGroup
                  exclusive
                  size="small"
                  value={range}
                  onChange={(_, value) => value && setRange(value)}
                  sx={{
                    '& .MuiToggleButton-root': {
                      py: 0.15,
                      px: 1,
                      fontSize: '0.7rem',
                      lineHeight: 1.6,
                    },
                  }}
                >
                  {RANGES.map((item) => (
                    <ToggleButton key={item.value} value={item.value}>
                      {item.label}
                    </ToggleButton>
                  ))}
                </ToggleButtonGroup>
              </Box>
              <LineChart
                labels={incomeLabels.length ? incomeLabels : ['No data']}
                datasets={[{
                  label: 'Income (₹)',
                  data: incomeValues.length ? incomeValues : [0],
                  borderColor: theme.palette.primary.main,
                  backgroundColor: `${theme.palette.primary.main}33`,
                }]}
                height={210}
              />
            </CardContent>
          </Card>
        </Grid>
        <Grid item xs={12} lg={4}>
          <Card sx={{ height: '100%' }}>
            <CardContent sx={{ p: 1.75, '&:last-child': { pb: 1.25 }, height: '100%', display: 'flex', flexDirection: 'column' }}>
              <Typography variant="subtitle1" fontWeight={700}>
                Needs attention
              </Typography>
              <Box sx={{ mt: 0.5 }}>
                <AttentionRow icon={PaymentsIcon} label="Pending rent" value={formatCurrency(stats.pendingRent)} to="/rent" tone={theme.palette.warning.main} />
                <AttentionRow icon={ReportProblemIcon} label="Open complaints" value={stats.complaints || 0} to="/complaints" tone={theme.palette.error.main} />
                <AttentionRow icon={BuildIcon} label="Maintenance" value={stats.maintenance || 0} to="/maintenance" tone={theme.palette.warning.dark} />
                <AttentionRow icon={BadgeIcon} label="Visitors today" value={stats.visitorsToday || 0} to="/visitors" tone={theme.palette.secondary.main} />
              </Box>
              <Box sx={{ mt: 'auto', pt: 1 }}>
                <Typography variant="caption" color="text.secondary" fontWeight={600}>
                  Rooms · {stats.occupancyRate || 0}% occupied
                </Typography>
                <DoughnutChart
                  compact
                  labels={['Occupied', 'Vacant']}
                  data={[occupancy.occupied || 0, occupancy.vacant || 0]}
                  height={156}
                />
              </Box>
            </CardContent>
          </Card>
        </Grid>
        <Grid item xs={12}>
          <Card>
            <CardContent sx={{ p: 1.75, '&:last-child': { pb: 1.5 } }}>
              <Typography variant="subtitle1" fontWeight={700} gutterBottom>
                Expenses by category
              </Typography>
              <BarChart
                labels={expenseLabels.length ? expenseLabels : ['No data']}
                datasets={[{
                  label: 'Amount (₹)',
                  data: expenseValues.length ? expenseValues : [0],
                  backgroundColor: theme.palette.secondary.main,
                }]}
                height={180}
              />
            </CardContent>
          </Card>
        </Grid>
      </Grid>
    </Box>
  );
};

export default OwnerDashboard;
