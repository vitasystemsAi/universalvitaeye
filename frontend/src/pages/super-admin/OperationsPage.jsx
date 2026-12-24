import { useCallback, useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import {
  Alert, Box, Button, Card, CardContent, Chip, Dialog, DialogActions, DialogContent,
  DialogTitle, Divider, FormControlLabel, Grid, MenuItem, Paper, Stack, Switch,
  Tab, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tabs,
  TextField, Typography,
} from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import { useSnackbar } from 'notistack';
import PageHeader from '../../components/common/PageHeader';
import api, { extractData, getErrorMessage } from '../../services/api';
import { atmosphereOutlinedBtnSx } from '../../styles/atmosphere';
import { visibleOverrideReason } from '../../utils/displayCopy';

const CMS_SLUGS = [
  { slug: 'privacy', label: 'Privacy policy' },
  { slug: 'terms', label: 'Terms' },
  { slug: 'cookies', label: 'Cookie policy' },
  { slug: 'cancellation', label: 'Cancellation' },
  { slug: 'hostel-rules', label: 'Hostel rules template' },
  { slug: 'photo-shot-list', label: 'Photo shot list' },
];

const OperationsPage = () => {
  const { enqueueSnackbar } = useSnackbar();
  const [tab, setTab] = useState(0);

  // Listing Reports & Review moderation
  const [reportStatus, setReportStatus] = useState('open');
  const [reports, setReports] = useState([]);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [resolveTarget, setResolveTarget] = useState(null);
  const [resolveState, setResolveState] = useState('resolved');
  const [resolveNote, setResolveNote] = useState('');
  const [hideReviewId, setHideReviewId] = useState('');
  const [busy, setBusy] = useState(false);

  // Listing QA, Onboarding Leads & Media Hash Check
  const [qaItems, setQaItems] = useState([]);
  const [leads, setLeads] = useState([]);
  const [qaLoading, setQaLoading] = useState(false);
  const [hashHostelId, setHashHostelId] = useState('');
  const [hashSha, setHashSha] = useState('');
  const [hashResult, setHashResult] = useState(null);

  // Legal / CMS Pages
  const [slug, setSlug] = useState('privacy');
  const [pageTitle, setPageTitle] = useState('');
  const [pageBody, setPageBody] = useState('');
  const [pagePublished, setPagePublished] = useState(true);
  const [pageLoading, setPageLoading] = useState(false);

  // Data Requests & Support Tickets
  const [dataRequests, setDataRequests] = useState([]);
  const [requestsLoading, setRequestsLoading] = useState(false);
  const [ticketId, setTicketId] = useState('');
  const [ticketReply, setTicketReply] = useState('');

  const loadReports = useCallback(async () => {
    setReportsLoading(true);
    try {
      const { data } = await api.get('/super-admin/listing-reports', { params: { status: reportStatus } });
      setReports(extractData(data)?.items || []);
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setReportsLoading(false);
    }
  }, [reportStatus, enqueueSnackbar]);

  const loadQa = useCallback(async () => {
    setQaLoading(true);
    try {
      const [qaRes, leadsRes] = await Promise.all([
        api.get('/super-admin/listing-qa'),
        api.get('/super-admin/onboarding-leads'),
      ]);
      setQaItems(extractData(qaRes) || []);
      setLeads(extractData(leadsRes) || []);
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setQaLoading(false);
    }
  }, [enqueueSnackbar]);

  const loadCmsPage = useCallback(async (targetSlug) => {
    setPageLoading(true);
    try {
      const { data } = await api.get(`/platform/pages/${targetSlug}`);
      const payload = extractData(data);
      setPageTitle(payload?.title || '');
      setPageBody(payload?.body || '');
      setPagePublished(payload?.published !== false);
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setPageLoading(false);
    }
  }, [enqueueSnackbar]);

  const loadDataRequests = useCallback(async () => {
    setRequestsLoading(true);
    try {
      const { data } = await api.get('/super-admin/data-requests');
      setDataRequests(extractData(data) || []);
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setRequestsLoading(false);
    }
  }, [enqueueSnackbar]);

  useEffect(() => {
    if (tab === 0) loadReports();
    else if (tab === 1) loadQa();
    else if (tab === 2) loadCmsPage(slug);
    else if (tab === 3) loadDataRequests();
  }, [tab, slug, loadReports, loadQa, loadCmsPage, loadDataRequests]);

  const handleResolveReport = async () => {
    if (!resolveTarget) return;
    setBusy(true);
    try {
      await api.post(`/super-admin/listing-reports/${resolveTarget.id}/resolve`, {
        status: resolveState,
        note: resolveNote.trim() || undefined,
      });
      enqueueSnackbar('Report updated', { variant: 'success' });
      setResolveTarget(null);
      setResolveNote('');
      loadReports();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const handleHideReview = async () => {
    if (!hideReviewId.trim()) return;
    setBusy(true);
    try {
      await api.post(`/super-admin/reviews/${hideReviewId.trim()}/hide`);
      enqueueSnackbar(`Review #${hideReviewId.trim()} hidden`, { variant: 'success' });
      setHideReviewId('');
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const handleRecordHash = async () => {
    setBusy(true);
    setHashResult(null);
    try {
      const { data } = await api.post('/super-admin/media-hashes', {
        hostel_id: Number(hashHostelId),
        sha256: hashSha.trim().toLowerCase(),
      });
      setHashResult(extractData(data));
      enqueueSnackbar('Media hash checked and recorded', { variant: 'success' });
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCmsPage = async () => {
    setBusy(true);
    try {
      await api.put(`/super-admin/pages/${slug}`, {
        title: pageTitle.trim(),
        body: pageBody.trim(),
        published: pagePublished,
      });
      enqueueSnackbar(`Saved "${slug}" page`, { variant: 'success' });
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const handleReplyTicket = async () => {
    if (!ticketId.trim() || !ticketReply.trim()) return;
    setBusy(true);
    try {
      await api.post(`/super-admin/support/${ticketId.trim()}/reply`, {
        reply: ticketReply.trim(),
      });
      enqueueSnackbar(`Reply sent for ticket #${ticketId.trim()}`, { variant: 'success' });
      setTicketId('');
      setTicketReply('');
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const refreshActiveTab = () => {
    if (tab === 0) loadReports();
    else if (tab === 1) loadQa();
    else if (tab === 2) loadCmsPage(slug);
    else loadDataRequests();
  };

  return (
    <Box>
      <PageHeader
        title="Moderation & CMS"
        subtitle="Listing reports, review moderation, QA & onboarding leads, legal/CMS pages, and privacy/support workflows."
      >
        <Button variant="outlined" startIcon={<RefreshIcon />} onClick={refreshActiveTab} sx={atmosphereOutlinedBtnSx}>
          Refresh
        </Button>
      </PageHeader>

      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 2 }} variant="scrollable" scrollButtons="auto">
        <Tab label="Listing Reports & Reviews" />
        <Tab label="Listing QA & Leads" />
        <Tab label="Legal / CMS Pages" />
        <Tab label="Data Requests & Support" />
      </Tabs>

      {tab === 0 && (
        <Stack spacing={2}>
          <Paper variant="outlined" sx={{ p: 2 }}>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} justifyContent="space-between" alignItems={{ sm: 'center' }} sx={{ mb: 2 }}>
              <Typography variant="h6" fontWeight={700}>Listing Reports</Typography>
              <TextField
                select
                size="small"
                label="Status"
                value={reportStatus}
                onChange={(e) => setReportStatus(e.target.value)}
                sx={{ minWidth: 160 }}
              >
                <MenuItem value="open">Open</MenuItem>
                <MenuItem value="resolved">Resolved</MenuItem>
                <MenuItem value="dismissed">Dismissed</MenuItem>
              </TextField>
            </Stack>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>ID</TableCell>
                    <TableCell>Hostel</TableCell>
                    <TableCell>Reason</TableCell>
                    <TableCell>Details</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell align="right">Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {reportsLoading ? (
                    <TableRow><TableCell colSpan={6} align="center">Loading reports...</TableCell></TableRow>
                  ) : reports.length === 0 ? (
                    <TableRow><TableCell colSpan={6} align="center" sx={{ color: 'text.secondary', py: 3 }}>No {reportStatus} listing reports.</TableCell></TableRow>
                  ) : reports.map((r) => (
                    <TableRow key={r.id} hover>
                      <TableCell>{r.id}</TableCell>
                      <TableCell>{r.hostel_id || r.hostel?.name || '—'}</TableCell>
                      <TableCell>{r.reason || '—'}</TableCell>
                      <TableCell>{r.details || '—'}</TableCell>
                      <TableCell><Chip size="small" label={r.status || reportStatus} /></TableCell>
                      <TableCell align="right">
                        {reportStatus === 'open' && (
                          <Button size="small" variant="contained" onClick={() => { setResolveTarget(r); setResolveState('resolved'); setResolveNote(''); }}>
                            Resolve
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Paper>

          <Card>
            <CardContent>
              <Typography variant="h6" fontWeight={700} gutterBottom>Hide a Review</Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
                Enter a review ID to hide it from the public listing page.
              </Typography>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }}>
                <TextField
                  size="small"
                  label="Review ID"
                  type="number"
                  value={hideReviewId}
                  onChange={(e) => setHideReviewId(e.target.value)}
                  sx={{ maxWidth: 200 }}
                />
                <Button variant="outlined" color="warning" disabled={busy || !hideReviewId.trim()} onClick={handleHideReview}>
                  Hide Review
                </Button>
              </Stack>
            </CardContent>
          </Card>
        </Stack>
      )}

      {tab === 1 && (
        <Stack spacing={2}>
          <Paper variant="outlined" sx={{ p: 2 }}>
            <Typography variant="h6" fontWeight={700} gutterBottom>Listing QA Queue ({qaItems.length})</Typography>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>ID</TableCell>
                    <TableCell>Name</TableCell>
                    <TableCell>Code</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell>Published</TableCell>
                    <TableCell>Override Reason</TableCell>
                    <TableCell align="right">Links</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {qaLoading ? (
                    <TableRow><TableCell colSpan={7} align="center">Loading QA queue...</TableCell></TableRow>
                  ) : qaItems.length === 0 ? (
                    <TableRow><TableCell colSpan={7} align="center" sx={{ color: 'text.secondary', py: 3 }}>No hostels waiting on listing QA.</TableCell></TableRow>
                  ) : qaItems.map((h) => (
                    <TableRow key={h.id} hover>
                      <TableCell>{h.id}</TableCell>
                      <TableCell>{h.name}</TableCell>
                      <TableCell>{h.code || '—'}</TableCell>
                      <TableCell>{h.status}</TableCell>
                      <TableCell>
                        <Chip size="small" color={h.listing_published ? 'success' : 'default'} label={h.listing_published ? 'Live' : 'Hidden'} />
                      </TableCell>
                      <TableCell>{visibleOverrideReason(h.media_override_reason) || (h.listing_published ? 'Published with override' : '—')}</TableCell>
                      <TableCell align="right">
                        <Stack direction="row" spacing={1} justifyContent="flex-end">
                          <Button size="small" component={RouterLink} to={`/hostels/${h.id}/listing`}>Preview</Button>
                          <Button size="small" component={RouterLink} to={`/hostels/${h.id}/media`}>Media</Button>
                        </Stack>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Paper>

          <Paper variant="outlined" sx={{ p: 2 }}>
            <Typography variant="h6" fontWeight={700} gutterBottom>Onboarding Leads — Active & Unpublished ({leads.length})</Typography>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>ID</TableCell>
                    <TableCell>Name</TableCell>
                    <TableCell>Code</TableCell>
                    <TableCell>Owner ID</TableCell>
                    <TableCell align="right">Open</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {leads.length === 0 ? (
                    <TableRow><TableCell colSpan={5} align="center" sx={{ color: 'text.secondary', py: 2 }}>No active unpublished leads.</TableCell></TableRow>
                  ) : leads.map((l) => (
                    <TableRow key={l.id} hover>
                      <TableCell>{l.id}</TableCell>
                      <TableCell>{l.name}</TableCell>
                      <TableCell>{l.code || '—'}</TableCell>
                      <TableCell>{l.owner_id}</TableCell>
                      <TableCell align="right">
                        <Button size="small" component={RouterLink} to={`/hostels/${l.id}`}>Hostel</Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Paper>

          <Card>
            <CardContent>
              <Typography variant="h6" fontWeight={700} gutterBottom>Duplicate Media Hash Check</Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
                Check and record a 64-character SHA-256 media hash against other hostels.
              </Typography>
              <Grid container spacing={1.5} alignItems="center">
                <Grid item xs={12} sm={3}>
                  <TextField fullWidth size="small" type="number" label="Hostel ID" value={hashHostelId} onChange={(e) => setHashHostelId(e.target.value)} />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <TextField fullWidth size="small" label="SHA-256 Hash (64 hex)" value={hashSha} onChange={(e) => setHashSha(e.target.value)} />
                </Grid>
                <Grid item xs={12} sm={3}>
                  <Button fullWidth variant="contained" disabled={busy || !hashHostelId || hashSha.trim().length !== 64} onClick={handleRecordHash}>
                    Check & Record
                  </Button>
                </Grid>
              </Grid>
              {hashResult && (
                <Alert severity={hashResult.duplicate ? 'warning' : 'success'} sx={{ mt: 1.5 }}>
                  {hashResult.duplicate
                    ? `Duplicate hash found on hostel ID(s): ${(hashResult.matches || []).join(', ')}`
                    : 'No duplicates found. Hash recorded.'}
                </Alert>
              )}
            </CardContent>
          </Card>
        </Stack>
      )}

      {tab === 2 && (
        <Card>
          <CardContent>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} justifyContent="space-between" alignItems={{ sm: 'center' }} sx={{ mb: 2 }}>
              <TextField
                select
                size="small"
                label="Page Slug"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                sx={{ minWidth: 240 }}
              >
                {CMS_SLUGS.map((item) => (
                  <MenuItem key={item.slug} value={item.slug}>{item.label} ({item.slug})</MenuItem>
                ))}
              </TextField>
              <Button
                component={RouterLink}
                to={`/legal/${slug}`}
                target="_blank"
                rel="noopener"
                endIcon={<OpenInNewIcon fontSize="small" />}
                variant="outlined"
              >
                Preview /legal/{slug}
              </Button>
            </Stack>
            <Stack spacing={2}>
              <TextField
                fullWidth
                label="Title"
                value={pageTitle}
                onChange={(e) => setPageTitle(e.target.value)}
                disabled={pageLoading}
              />
              <TextField
                fullWidth
                multiline
                minRows={10}
                label="Body"
                value={pageBody}
                onChange={(e) => setPageBody(e.target.value)}
                disabled={pageLoading}
              />
              <FormControlLabel
                control={<Switch checked={pagePublished} onChange={(e) => setPagePublished(e.target.checked)} />}
                label="Published"
              />
              <Box>
                <Button variant="contained" disabled={busy || pageLoading || !pageTitle.trim() || !pageBody.trim()} onClick={handleSaveCmsPage}>
                  Save Page
                </Button>
              </Box>
            </Stack>
          </CardContent>
        </Card>
      )}

      {tab === 3 && (
        <Stack spacing={2}>
          <Paper variant="outlined" sx={{ p: 2 }}>
            <Typography variant="h6" fontWeight={700} gutterBottom>Open Data Requests ({dataRequests.length})</Typography>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>ID</TableCell>
                    <TableCell>User ID</TableCell>
                    <TableCell>Type</TableCell>
                    <TableCell>Status</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {requestsLoading ? (
                    <TableRow><TableCell colSpan={4} align="center">Loading data requests...</TableCell></TableRow>
                  ) : dataRequests.length === 0 ? (
                    <TableRow><TableCell colSpan={4} align="center" sx={{ color: 'text.secondary', py: 3 }}>No open export/deletion requests.</TableCell></TableRow>
                  ) : dataRequests.map((req) => (
                    <TableRow key={req.id} hover>
                      <TableCell>{req.id}</TableCell>
                      <TableCell>{req.user_id}</TableCell>
                      <TableCell>{req.kind}</TableCell>
                      <TableCell><Chip size="small" label={req.status} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Paper>

          <Card>
            <CardContent>
              <Typography variant="h6" fontWeight={700} gutterBottom>Reply to Support Ticket</Typography>
              <Divider sx={{ mb: 2 }} />
              <Stack spacing={1.5} sx={{ maxWidth: 640 }}>
                <TextField
                  size="small"
                  type="number"
                  label="Ticket ID"
                  value={ticketId}
                  onChange={(e) => setTicketId(e.target.value)}
                  sx={{ maxWidth: 200 }}
                />
                <TextField
                  fullWidth
                  multiline
                  rows={4}
                  label="Reply message"
                  value={ticketReply}
                  onChange={(e) => setTicketReply(e.target.value)}
                />
                <Box>
                  <Button variant="contained" disabled={busy || !ticketId.trim() || !ticketReply.trim()} onClick={handleReplyTicket}>
                    Send Reply
                  </Button>
                </Box>
              </Stack>
            </CardContent>
          </Card>
        </Stack>
      )}

      <Dialog open={Boolean(resolveTarget)} onClose={() => { if (!busy) setResolveTarget(null); }} maxWidth="xs" fullWidth>
        <DialogTitle>Resolve Report #{resolveTarget?.id}</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} sx={{ mt: 1 }}>
            <TextField
              select
              fullWidth
              size="small"
              label="Outcome"
              value={resolveState}
              onChange={(e) => setResolveState(e.target.value)}
            >
              <MenuItem value="resolved">Resolved</MenuItem>
              <MenuItem value="dismissed">Dismissed</MenuItem>
            </TextField>
            <TextField
              fullWidth
              multiline
              rows={2}
              label="Resolution note (optional)"
              value={resolveNote}
              onChange={(e) => setResolveNote(e.target.value)}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setResolveTarget(null)} disabled={busy}>Cancel</Button>
          <Button variant="contained" disabled={busy} onClick={handleResolveReport}>Save</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default OperationsPage;
