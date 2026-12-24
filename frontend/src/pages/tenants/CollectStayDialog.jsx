import { useEffect, useMemo, useState } from 'react';
import dayjs from 'dayjs';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Grid,
  MenuItem,
  Paper,
  TextField,
  Typography,
} from '@mui/material';
import PrintIcon from '@mui/icons-material/Print';
import { useSnackbar } from 'notistack';
import api, { extractData, getErrorMessage } from '../../services/api';
import { formatCurrency } from '../../utils/constants';
import { METHOD_LABELS } from '../rent/rentUtils';
import DateField from '../../components/common/DateField';
import { printRentInvoice } from '../../utils/printRentInvoice';

const balanceOf = (row) => Math.max(0, Math.round((Number(row.total_amount || 0) - Number(row.paid_amount || 0)) * 100) / 100);

const invoiceLabel = (row) => {
  const period = row.month_year ? dayjs(`${row.month_year}-01`).format('MMM YYYY') : (row.invoice_number || `Invoice #${row.id}`);
  return `${period} · due ${formatCurrency(balanceOf(row))}`;
};

const CollectStayDialog = ({ tenant, payments, open, onClose, onDone }) => {
  const { enqueueSnackbar } = useSnackbar();
  const [loaded, setLoaded] = useState(payments || []);
  const [loadingInvoices, setLoadingInvoices] = useState(false);

  const openInvoices = useMemo(
    () => (loaded || [])
      .filter((row) => row.status && !['paid', 'cancelled'].includes(row.status) && balanceOf(row) > 0)
      .sort((a, b) => String(a.due_date || '').localeCompare(String(b.due_date || '')) || Number(a.id) - Number(b.id)),
    [loaded],
  );
  const totalDue = useMemo(
    () => Math.round(openInvoices.reduce((sum, row) => sum + balanceOf(row), 0) * 100) / 100,
    [openInvoices],
  );
  const latestPaidInvoice = useMemo(
    () => (loaded || [])
      .filter((row) => row.status !== 'cancelled' && Number(row.paid_amount || 0) > 0)
      .sort((a, b) => String(b.paid_date || b.due_date || '').localeCompare(String(a.paid_date || a.due_date || '')) || Number(b.id) - Number(a.id))[0] || null,
    [loaded],
  );

  // Section 1: Rent Due
  const [invoiceId, setInvoiceId] = useState('');
  const [rentAmount, setRentAmount] = useState('');
  const [rentMethod, setRentMethod] = useState('cash');
  const [rentReference, setRentReference] = useState('');
  const [rentPaidDate, setRentPaidDate] = useState(dayjs().format('YYYY-MM-DD'));

  // Section 2: New Record Payment (Optional)
  const [newNote, setNewNote] = useState('');
  const [newAmount, setNewAmount] = useState('');
  const [newMethod, setNewMethod] = useState('cash');
  const [newReference, setNewReference] = useState('');
  const [newPaidDate, setNewPaidDate] = useState(dayjs().format('YYYY-MM-DD'));

  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !tenant?.id) return undefined;
    if (payments) {
      setLoaded(payments);
      setLoadingInvoices(false);
      return undefined;
    }
    let active = true;
    setLoadingInvoices(true);
    api.get(`/tenants/${tenant.id}/payments`, { params: { hostelId: tenant.hostel_id, source: tenant.source || 'branch' } })
      .then(({ data }) => {
        if (!active) return;
        const history = extractData(data);
        setLoaded(history?.payments || history?.rows || []);
      })
      .catch(() => { if (active) setLoaded([]); })
      .finally(() => { if (active) setLoadingInvoices(false); });
    return () => { active = false; };
  }, [open, tenant, payments]);

  useEffect(() => {
    if (!open) return;
    const first = openInvoices[0];
    setInvoiceId(first ? String(first.id) : '');
    setRentAmount(first ? String(balanceOf(first)) : '');
    setRentMethod('cash');
    setRentReference('');
    setRentPaidDate(dayjs().format('YYYY-MM-DD'));

    setNewNote('');
    setNewAmount('');
    setNewMethod('cash');
    setNewReference('');
    setNewPaidDate(dayjs().format('YYYY-MM-DD'));
  }, [open, openInvoices]);

  const selectedInvoice = openInvoices.find((row) => String(row.id) === String(invoiceId)) || null;
  const selectedBalance = selectedInvoice ? balanceOf(selectedInvoice) : 0;

  const parsedRent = rentAmount !== '' ? Number(rentAmount) : 0;
  const parsedNew = newAmount !== '' ? Number(newAmount) : 0;
  const collectingTotal = Math.round(((parsedRent > 0 ? parsedRent : 0) + (parsedNew > 0 ? parsedNew : 0)) * 100) / 100;

  const handleSubmit = async () => {
    if (parsedRent < 0 || parsedNew < 0 || Number.isNaN(parsedRent) || Number.isNaN(parsedNew)) {
      enqueueSnackbar('Enter valid payment amounts', { variant: 'warning' });
      return;
    }
    if (parsedRent > 0) {
      if (!selectedInvoice) {
        enqueueSnackbar('Choose a rent due invoice to collect', { variant: 'warning' });
        return;
      }
      if (parsedRent - selectedBalance > 0.009) {
        enqueueSnackbar(`Rent due amount cannot exceed ${formatCurrency(selectedBalance)}`, { variant: 'warning' });
        return;
      }
    }
    if (!(parsedRent > 0) && !(parsedNew > 0)) {
      enqueueSnackbar('Enter a rent due amount or an optional new payment amount', { variant: 'warning' });
      return;
    }

    const payload = {
      hostel_id: tenant.hostel_id,
      tenant_id: tenant.id,
      ...(parsedRent > 0 ? {
        rent_due: {
          payment_id: selectedInvoice.id,
          paid_amount: parsedRent,
          payment_method: rentMethod,
          payment_reference: rentReference.trim(),
          paid_date: rentPaidDate,
        },
      } : {}),
      ...(parsedNew > 0 ? {
        new_payment: {
          amount: parsedNew,
          paid_amount: parsedNew,
          payment_method: newMethod,
          payment_reference: newReference.trim(),
          paid_date: newPaidDate,
          notes: newNote.trim() || 'Additional charge',
        },
      } : {}),
    };

    setSaving(true);
    try {
      const { data } = await api.post('/rent/collect-stay', payload);
      enqueueSnackbar(data?.message || 'Payment collected successfully', { variant: 'success' });
      onDone?.();
      onClose();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={saving ? undefined : onClose} maxWidth="md" fullWidth>
      <DialogTitle sx={{ pb: 1 }}>
        <Typography variant="h6" fontWeight={700}>Collect Payment</Typography>
        <Typography variant="body2" color="text.secondary">
          {tenant?.full_name || 'Resident'}
          {openInvoices.length ? ` · ${formatCurrency(totalDue)} rent due across ${openInvoices.length} invoice${openInvoices.length > 1 ? 's' : ''}` : ' · No pending rent due'}
        </Typography>
      </DialogTitle>

      <DialogContent dividers sx={{ display: 'grid', gap: 2.5 }}>
        {/* Section 1: Rent Due */}
        <Paper variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1.5, gap: 1, flexWrap: 'wrap' }}>
            <Box>
              <Typography variant="subtitle1" fontWeight={700}>1. Rent Due</Typography>
              <Typography variant="caption" color="text.secondary">
                Collect full or partial payment against an existing open/overdue rent invoice.
              </Typography>
            </Box>
            {openInvoices.length > 0 ? (
              <Chip size="small" color="error" label={`Due ${formatCurrency(totalDue)}`} />
            ) : (
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <Chip size="small" color="success" label="No pending due" />
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<PrintIcon fontSize="small" />}
                  disabled={!latestPaidInvoice}
                  onClick={() => {
                    if (!latestPaidInvoice) return;
                    printRentInvoice({
                      ...latestPaidInvoice,
                      tenant: latestPaidInvoice.tenant || tenant,
                      hostel: latestPaidInvoice.hostel || tenant?.hostel,
                      room: latestPaidInvoice.room || tenant?.room,
                      bed: latestPaidInvoice.bed || tenant?.bed,
                    });
                  }}
                >
                  Print Invoice
                </Button>
              </Box>
            )}
          </Box>

          {loadingInvoices ? (
            <Typography variant="body2" color="text.secondary">Loading open invoices...</Typography>
          ) : !openInvoices.length ? (
            <Alert severity="success" sx={{ py: 0.5 }}>
              All rent invoices are clear for this tenant. You can still record a new payment below.
            </Alert>
          ) : (
            <Grid container spacing={1.5}>
              <Grid item xs={12} md={6}>
                <TextField
                  select
                  fullWidth
                  size="small"
                  label="Rent Due Invoice"
                  value={invoiceId}
                  onChange={(event) => {
                    const id = event.target.value;
                    setInvoiceId(id);
                    const row = openInvoices.find((item) => String(item.id) === String(id));
                    setRentAmount(row ? String(balanceOf(row)) : '');
                  }}
                >
                  {openInvoices.map((row) => (
                    <MenuItem key={row.id} value={String(row.id)}>
                      {invoiceLabel(row)}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>
              <Grid item xs={12} md={6}>
                <TextField
                  fullWidth
                  size="small"
                  label="Amount to Collect (₹)"
                  type="number"
                  value={rentAmount}
                  onChange={(event) => setRentAmount(event.target.value)}
                  inputProps={{ min: 0, max: selectedBalance, step: '0.01' }}
                  helperText={selectedInvoice ? `Max balance: ${formatCurrency(selectedBalance)}. Leave blank or 0 to skip.` : ''}
                />
              </Grid>
              <Grid item xs={12} sm={4}>
                <TextField
                  select
                  fullWidth
                  size="small"
                  label="Method"
                  value={rentMethod}
                  onChange={(event) => setRentMethod(event.target.value)}
                >
                  {Object.entries(METHOD_LABELS).map(([value, label]) => (
                    <MenuItem key={value} value={value}>{label}</MenuItem>
                  ))}
                </TextField>
              </Grid>
              <Grid item xs={12} sm={4}>
                <TextField
                  fullWidth
                  size="small"
                  label="Reference"
                  value={rentReference}
                  onChange={(event) => setRentReference(event.target.value)}
                  placeholder="UPI / Txn ID"
                />
              </Grid>
              <Grid item xs={12} sm={4}>
                <DateField label="Date" value={rentPaidDate} onChange={setRentPaidDate} size="small" />
              </Grid>
            </Grid>
          )}
        </Paper>

        {/* Section 2: New Record Payment (Optional) */}
        <Paper variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1.5, gap: 1, flexWrap: 'wrap' }}>
            <Box>
              <Typography variant="subtitle1" fontWeight={700}>2. New Record Payment (Optional)</Typography>
              <Typography variant="caption" color="text.secondary">
                Not mandatory — leave Amount empty if you are only collecting rent due above.
              </Typography>
            </Box>
            <Chip size="small" variant="outlined" label="Optional" />
          </Box>

          <Grid container spacing={1.5}>
            <Grid item xs={12} md={6}>
              <TextField
                fullWidth
                size="small"
                label="What is this payment for?"
                value={newNote}
                onChange={(event) => setNewNote(event.target.value)}
                placeholder="Mess, damage, extra stay, key replacement"
              />
            </Grid>
            <Grid item xs={12} md={6}>
              <TextField
                fullWidth
                size="small"
                label="New Payment Amount (₹)"
                type="number"
                value={newAmount}
                onChange={(event) => setNewAmount(event.target.value)}
                inputProps={{ min: 0, step: '0.01' }}
                helperText="Leave empty to skip recording a new payment."
              />
            </Grid>
            <Grid item xs={12} sm={4}>
              <TextField
                select
                fullWidth
                size="small"
                label="Method"
                value={newMethod}
                onChange={(event) => setNewMethod(event.target.value)}
              >
                {Object.entries(METHOD_LABELS).map(([value, label]) => (
                  <MenuItem key={value} value={value}>{label}</MenuItem>
                ))}
              </TextField>
            </Grid>
            <Grid item xs={12} sm={4}>
              <TextField
                fullWidth
                size="small"
                label="Reference"
                value={newReference}
                onChange={(event) => setNewReference(event.target.value)}
                placeholder="UPI / Txn ID"
              />
            </Grid>
            <Grid item xs={12} sm={4}>
              <DateField label="Date" value={newPaidDate} onChange={setNewPaidDate} size="small" />
            </Grid>
          </Grid>
        </Paper>

        <Divider />
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
          <Typography variant="body2" color="text.secondary">
            Rent Due: <strong>{formatCurrency(parsedRent > 0 ? parsedRent : 0)}</strong>
            {' + '}
            New Payment: <strong>{formatCurrency(parsedNew > 0 ? parsedNew : 0)}</strong>
          </Typography>
          <Typography variant="subtitle1" fontWeight={700}>
            Total: {formatCurrency(collectingTotal)}
          </Typography>
        </Box>
      </DialogContent>

      <DialogActions sx={{ px: 3, py: 1.5 }}>
        <Button onClick={onClose} disabled={saving}>Cancel</Button>
        <Button variant="contained" disabled={saving || !(collectingTotal > 0)} onClick={handleSubmit}>
          {saving ? 'Saving...' : collectingTotal > 0 ? `Collect ${formatCurrency(collectingTotal)}` : 'Collect'}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default CollectStayDialog;
