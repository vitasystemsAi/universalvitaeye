import { useEffect, useState } from 'react';
import { Box, Card, CardContent, Typography, Button, Stack, MenuItem, TextField } from '@mui/material';
import DownloadIcon from '@mui/icons-material/Download';
import BusinessIcon from '@mui/icons-material/Business';
import PeopleIcon from '@mui/icons-material/People';
import PauseCircleIcon from '@mui/icons-material/PauseCircle';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import HourglassTopIcon from '@mui/icons-material/HourglassTop';
import PaymentsIcon from '@mui/icons-material/Payments';
import HotelIcon from '@mui/icons-material/Hotel';
import { useNavigate } from 'react-router-dom';
import { useSnackbar } from 'notistack';
import PageHeader from '../../components/common/PageHeader';
import StatCard from '../../components/common/StatCard';
import LoadingSkeleton from '../../components/common/LoadingSkeleton';
import StatusChip from '../../components/common/StatusChip';
import api, { extractData, getErrorMessage } from '../../services/api';
import { formatCurrency } from '../../utils/constants';
import { atmosphereOutlinedBtnSx } from '../../styles/atmosphere';

const SuperAdminDashboard = () => {
  const navigate = useNavigate();
  const { enqueueSnackbar } = useSnackbar();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [hostels, setHostels] = useState([]);
  const [exportHostelId, setExportHostelId] = useState('');
  const [exportFormat, setExportFormat] = useState('json');
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    api.get('/hostels', { params: { limit: 500 } })
      .then(({ data: res }) => setHostels(res?.data?.items || res?.data || []))
      .catch(() => {});
  }, []);

  const handleDownloadAll = async () => {
    setExporting(true);
    try {
      const { data: res } = await api.get('/super-admin/export', {
        params: exportHostelId ? { hostelId: exportHostelId } : {},
      });
      const payload = extractData(res);
      const pgLabel = exportHostelId
        ? (hostels.find((h) => String(h.id) === String(exportHostelId))?.name || `PG_${exportHostelId}`).replace(/[^\w-]+/g, '_')
        : 'All_PGs';
      const stamp = new Date().toISOString().slice(0, 10);
      let blob;
      let ext = 'json';
      if (exportFormat === 'csv') {
        ext = 'csv';
        const sections = Object.entries(payload)
          .filter(([, v]) => Array.isArray(v) && v.length > 0)
          .map(([section, rows]) => {
            const headers = Object.keys(rows[0]);
            const lines = [
              `### ${section.toUpperCase()} ###`,
              headers.join(','),
              ...rows.map((r) => headers.map((h) => `"${String(r[h] ?? '').replace(/"/g, '""')}"`).join(',')),
            ];
            return lines.join('\n');
          });
        blob = new Blob([sections.join('\n\n') || 'No records'], { type: 'text/csv;charset=utf-8' });
      } else {
        blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `VitaStay_${pgLabel}_${stamp}.${ext}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      enqueueSnackbar('PG data downloaded', { variant: 'success' });
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setExporting(false);
    }
  };

  useEffect(() => {
    const fetchDashboard = async () => {
      try {
        const { data: res } = await api.get('/super-admin/dashboard');
        setData(extractData(res));
      } catch (err) {
        enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
      } finally {
        setLoading(false);
      }
    };
    fetchDashboard();
  }, [enqueueSnackbar]);

  if (loading) return <LoadingSkeleton variant="dashboard" />;

  const stats = data?.stats || {};
  const recentHostels = data?.recentHostels || [];

  return (
    <Box>
      <PageHeader
        title="Platform"
        subtitle="PGs waiting for approval, listing photos, and owner accounts."
        actionLabel="Register Hostel"
        actionTo="/super-admin/register-hostel"
      />
      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }} justifyContent="space-between">
            <Box>
              <Typography variant="subtitle1" fontWeight={700}>Export All PG Data</Typography>
              <Typography variant="caption" color="text.secondary">
                Download complete PG data (rooms, beds, tenants, rent, transactions, expenses, complaints, maintenance, visitors, staff, notices).
              </Typography>
            </Box>
            <Stack direction="row" spacing={1.5} flexWrap="wrap">
              <TextField
                select
                size="small"
                label="Select PG"
                InputLabelProps={{ shrink: true }}
                SelectProps={{ displayEmpty: true }}
                value={exportHostelId}
                onChange={(e) => setExportHostelId(e.target.value)}
                sx={{ minWidth: 200 }}
              >
                <MenuItem value="">All PGs</MenuItem>
                {hostels.map((h) => (
                  <MenuItem key={h.id} value={h.id}>{h.name}</MenuItem>
                ))}
              </TextField>
              <TextField
                select
                size="small"
                label="Format"
                InputLabelProps={{ shrink: true }}
                value={exportFormat}
                onChange={(e) => setExportFormat(e.target.value)}
                sx={{ minWidth: 110 }}
              >
                <MenuItem value="json">JSON</MenuItem>
                <MenuItem value="csv">CSV</MenuItem>
              </TextField>
              <Button
                variant="contained"
                startIcon={<DownloadIcon />}
                onClick={handleDownloadAll}
                disabled={exporting}
              >
                {exporting ? 'Downloading…' : 'Download All Data'}
              </Button>
            </Stack>
          </Stack>
        </CardContent>
      </Card>

      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: 'repeat(4, minmax(0, 1fr))' },
          gap: 1.5,
          mb: 2,
        }}
      >
        <StatCard title="Total Hostels" value={stats.totalHostels || 0} icon={BusinessIcon} color="primary" onClick={() => navigate('/hostels')} />
        <StatCard title="Active Hostels" value={stats.activeHostels || 0} icon={CheckCircleIcon} color="success" onClick={() => navigate('/hostels?status=active')} />
        <StatCard title="Pending Approval" value={stats.pendingApprovalHostels || 0} icon={HourglassTopIcon} color="warning" onClick={() => navigate('/hostels?status=pending_approval')} />
        <StatCard title="On Hold" value={stats.onHoldHostels || 0} icon={PauseCircleIcon} color="warning" onClick={() => navigate('/hostels?status=on_hold')} />
        <StatCard title="Owners" value={stats.totalOwners || 0} icon={PeopleIcon} color="info" onClick={() => navigate('/super-admin/users')} />
        <StatCard title="Users" value={stats.totalUsers || 0} icon={PeopleIcon} color="primary" onClick={() => navigate('/super-admin/users')} />
        <StatCard title="Active Tenants" value={stats.totalTenants || 0} icon={HotelIcon} color="success" onClick={() => navigate('/super-admin/users')} />
        <StatCard title="Pending Rent" value={formatCurrency(stats.pendingRent)} icon={PaymentsIcon} color="warning" onClick={() => navigate('/listing-analytics')} />
      </Box>

      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mb: 2, flexWrap: 'wrap' }}>
        <Button variant="contained" onClick={() => navigate('/super-admin/register-hostel')}>
          Register New Hostel
        </Button>
        <Button variant="outlined" color="warning" onClick={() => navigate('/hostels?status=pending_approval')} sx={atmosphereOutlinedBtnSx}>
          Pending Approvals
        </Button>
        <Button variant="outlined" onClick={() => navigate('/hostels')} sx={atmosphereOutlinedBtnSx}>
          Manage All Hostels
        </Button>
        <Button variant="outlined" onClick={() => navigate('/super-admin/users')} sx={atmosphereOutlinedBtnSx}>
          Users & Password Reset
        </Button>
        <Button variant="outlined" onClick={() => navigate('/listing-analytics')} sx={atmosphereOutlinedBtnSx}>
          Listing stats
        </Button>
        <Button variant="outlined" onClick={() => navigate('/super-admin/plans')} sx={atmosphereOutlinedBtnSx}>
          Owner packages
        </Button>
        <Button variant="outlined" onClick={() => navigate('/super-admin/subscriptions')} sx={atmosphereOutlinedBtnSx}>
          Subscriptions
        </Button>
        <Button variant="outlined" onClick={() => navigate('/super-admin/vita-eye')} sx={atmosphereOutlinedBtnSx}>
          Vita Eye support
        </Button>
        <Button variant="outlined" onClick={() => navigate('/super-admin/operations')} sx={atmosphereOutlinedBtnSx}>
          Moderation & CMS
        </Button>
        <Button variant="outlined" onClick={() => navigate('/super-admin/logs')} sx={atmosphereOutlinedBtnSx}>
          Application Logs
        </Button>
      </Stack>

      <Card>
        <CardContent>
          <Typography variant="h6" fontWeight={600} gutterBottom>
            Recently Registered Hostels
          </Typography>
          {recentHostels.length === 0 ? (
            <Typography color="text.secondary">No hostels yet. Register the first one.</Typography>
          ) : (
            recentHostels.map((hostel) => (
              <Box
                key={hostel.id}
                sx={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  py: 1.5,
                  borderBottom: '1px solid',
                  borderColor: 'divider',
                  gap: 2,
                  flexWrap: 'wrap',
                }}
              >
                <Box>
                  <Typography fontWeight={600}>{hostel.name}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    {hostel.city} · Owner: {hostel.owner?.first_name} {hostel.owner?.last_name} ({hostel.owner?.email})
                  </Typography>
                </Box>
                <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
                  <StatusChip status={hostel.status} />
                  <Button size="small" variant="contained" onClick={() => navigate(`/hostels/${hostel.id}/media`)}>
                    Media
                  </Button>
                  <Button size="small" variant="outlined" onClick={() => navigate(`/hostels/${hostel.id}`)}>
                    Hostel
                  </Button>
                </Box>
              </Box>
            ))
          )}
        </CardContent>
      </Card>
    </Box>
  );
};

export default SuperAdminDashboard;
