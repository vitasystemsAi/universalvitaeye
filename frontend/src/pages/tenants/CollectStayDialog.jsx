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
import SplitPaymentFields, {
  newSplit, shiftFirstSplit, splitError, splitPayload, splitTotal,
} from '../rent/SplitPaymentFields';
import OldDueOptions from '../rent/OldDueOptions';
import ReceiptsDialog from '../rent/ReceiptsDialog';
import {
  balanceOf, currentInvoiceOf, invoiceName, oldDuesFor, openInvoicesOf, sumBalances,
} from '../rent/oldDues';
import DateField from '../../components/common/DateField';
import { printRentInvoice } from '../../utils/printRentInvoice';

const invoiceLabel = (row) => `${invoiceName(row)} · due ${formatCurrency(balanceOf(row))}`;

const CollectStayDialog = ({ tenant, payments, open, onClose, onDone }) => {
  const { enqueueSnackbar } = useSnackbar();
  const [loaded, setLoaded] = useState(payments || []);
  const [loadingInvoices, setLoadingInvoices] = useState(false);

  const openInvoices = useMemo(() => openInvoicesOf(loaded), [loaded]);
  const totalDue = useMemo(() => sumBalances(openInvoices), [openInvoices]);
  const latestPaidInvoice = useMemo(
    () => (loaded || [])
      .filter((row) => row.status !== 'cancelled' && Number(row.paid_amount || 0) > 0)
      .sort((a, b) => String(b.paid_date || b.due_date || '').localeCompare(String(a.paid_date || a.due_date || '')) || Number(b.id) - Number(a.id))[0] || null,
    [loaded],
  );

  // Section 1: Rent Due
  const [invoiceId, setInvoiceId] = useState('');
  const [oldDueIds, setOldDueIds] = useState([]);
  const [receipts, setReceipts] = useState(null);
  const [rentSplits, setRentSplits] = useState(() => [newSplit()]);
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
    const first = currentInvoiceOf(openInvoices);
    setInvoiceId(first ? String(first.id) : '');
    setOldDueIds([]);
    setRentSplits([newSplit(first ? balanceOf(first) : '')]);
    setRentPaidDate(dayjs().format('YYYY-MM-DD'));

    setNewNote('');
    setNewAmount('');
    setNewMethod('cash');
    setNewReference('');
    setNewPaidDate(dayjs().format('YYYY-MM-DD'));
  }, [open, openInvoices]);

  const selectedInvoice = openInvoices.find((row) => String(row.id) === String(invoiceId)) || null;
  const oldDues = oldDuesFor(openInvoices, selectedInvoice);
  const tickedOldDues = oldDues.filter((row) => oldDueIds.includes(row.id));
  const selectedBalance = selectedInvoice ? sumBalances([selectedInvoice, ...tickedOldDues]) : 0;

  const toggleOldDue = (row, checked) => {
    setOldDueIds((ids) => (checked ? [...ids, row.id] : ids.filter((id) => id !== row.id)));
    setRentSplits((rows) => shiftFirstSplit(rows, checked ? balanceOf(row) : -balanceOf(row)));
  };

  const parsedRent = selectedInvoice ? splitTotal(rentSplits) : 0;
  const rentProblem = selectedInvoice ? splitError(rentSplits, selectedBalance) : '';
  const parsedNew = newAmount !== '' ? Number(newAmount) : 0;
  const collectingTotal = Math.round(((parsedRent > 0 ? parsedRent : 0) + (parsedNew > 0 ? parsedNew : 0)) * 100) / 100;

  const handleSubmit = async () => {
    if (parsedRent < 0 || parsedNew < 0 || Number.isNaN(parsedRent) || Number.isNaN(parsedNew)) {
      enqueueSnackbar('Enter valid payment amounts', { variant: 'warning' });
      return;
    }
    if (rentProblem) {
      enqueueSnackbar(rentProblem, { variant: 'warning' });
      return;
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
          old_payment_ids: tickedOldDues.map((row) => row.id),
          payments: splitPayload(rentSplits),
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
      const done = extractData(data)?.receipts || [];
      if (done.length) {
        setReceipts(done);
      } else {
        onDone?.();
        onClose();
      }
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  if (open && receipts) {
    return (
      <ReceiptsDialog
        receipts={receipts}
        hostelId={tenant?.hostel_id}
        onClose={() => {
          setReceipts(null);
          onClose();
          onDone?.();
        }}
      />
    );
  }

  return (
    <Dialog open={open} onClose={saving ? undefined : onClose} maxWidth="md" fullWidth>
      <DialogTitle component="div" sx={{ pb: 1 }}>
        <Typography component="h2" variant="h6" fontWeight={700}>Collect Payment</Typography>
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
                    setOldDueIds([]);
                    const row = openInvoices.find((item) => String(item.id) === String(id));
                    setRentSplits([newSplit(row ? balanceOf(row) : '')]);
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
                <DateField label="Date" value={rentPaidDate} onChange={setRentPaidDate} size="small" />
              </Grid>
              <Grid item xs={12}>
                <SplitPaymentFields
                  rows={rentSplits}
                  onChange={setRentSplits}
                  balance={selectedBalance}
                  size="small"
                  disabled={saving}
                />
                <OldDueOptions
                  oldDues={oldDues}
                  checkedIds={oldDueIds}
                  onToggle={toggleOldDue}
                  selected={selectedInvoice}
                  total={parsedRent}
                  disabled={saving}
                />
                <Typography variant="caption" color="text.secondary">
                  Leave the amount blank or 0 to skip rent due.
                </Typography>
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
        <Button variant="contained" disabled={saving || !(collectingTotal > 0) || Boolean(rentProblem)} onClick={handleSubmit}>
          {saving ? 'Saving...' : collectingTotal > 0 ? `Collect ${formatCurrency(collectingTotal)}` : 'Collect'}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default CollectStayDialog;
