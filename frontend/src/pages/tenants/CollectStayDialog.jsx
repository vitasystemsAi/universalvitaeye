import { useEffect, useMemo, useState } from 'react';
import dayjs from 'dayjs';
import {
  Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, TextField, Typography,
} from '@mui/material';
import { useSnackbar } from 'notistack';
import api, { extractData, getErrorMessage } from '../../services/api';
import { formatCurrency } from '../../utils/constants';
import { METHOD_LABELS } from '../rent/rentUtils';
import DateField from '../../components/common/DateField';

const balanceOf = (row) => Math.max(0, Number(row.total_amount) - Number(row.paid_amount));

const CollectStayDialog = ({ tenant, payments, open, onClose, onDone }) => {
  const { enqueueSnackbar } = useSnackbar();
  const [loaded, setLoaded] = useState(payments || []);
  const openInvoices = useMemo(
    () => (loaded || []).filter((row) => row.status && !['paid', 'cancelled'].includes(row.status) && balanceOf(row) > 0),
    [loaded],
  );
  const [invoiceId, setInvoiceId] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cash');
  const [reference, setReference] = useState('');
  const [paidDate, setPaidDate] = useState(dayjs().format('YYYY-MM-DD'));
  const [note, setNote] = useState('');
  const [mode, setMode] = useState('pending');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !tenant?.id) return undefined;
    if (payments) {
      setLoaded(payments);
      return undefined;
    }
    let active = true;
    api.get(`/tenants/${tenant.id}/payments`, { params: { hostelId: tenant.hostel_id, source: tenant.source || 'branch' } })
      .then(({ data }) => {
        if (!active) return;
        const history = extractData(data);
        setLoaded(history?.payments || history?.rows || []);
      })
      .catch(() => { if (active) setLoaded([]); });
    return () => { active = false; };
  }, [open, tenant, payments]);

  useEffect(() => {
    if (!open) return;
    const first = openInvoices[0];
    setMode(first ? 'pending' : 'new');
    setInvoiceId(first ? String(first.id) : '');
    setAmount(first ? String(balanceOf(first)) : '');
    setMethod('cash');
    setReference('');
    setPaidDate(dayjs().format('YYYY-MM-DD'));
    setNote('');
  }, [open, openInvoices]);

  const selected = openInvoices.find((row) => String(row.id) === String(invoiceId));
  const pendingBalance = selected ? balanceOf(selected) : 0;

  const collectPending = async () => {
    const paid = Number(amount);
    if (!selected) {
      enqueueSnackbar('Choose the invoice to collect', { variant: 'warning' });
      return;
    }
    if (!(paid > 0) || paid - pendingBalance > 0.009) {
      enqueueSnackbar(`Enter an amount up to ${formatCurrency(pendingBalance)}`, { variant: 'warning' });
      return;
    }
    setSaving(true);
    try {
      await api.post(`/rent/${selected.id}/collect`, {
        paid_amount: paid,
        payment_method: method,
        payment_reference: reference,
        paid_date: paidDate,
      }, { params: { hostelId: tenant.hostel_id } });
      enqueueSnackbar('Payment collected', { variant: 'success' });
      onDone?.();
      onClose();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const recordNew = async () => {
    const paid = Number(amount);
    if (!(paid > 0)) {
      enqueueSnackbar('Enter the amount to record', { variant: 'warning' });
      return;
    }
    setSaving(true);
    try {
      await api.post('/rent/charges', {
        hostel_id: tenant.hostel_id,
        tenant_id: tenant.id,
        amount: paid,
        paid_amount: paid,
        payment_method: method,
        payment_reference: reference,
        paid_date: paidDate,
        notes: note || 'Additional charge',
      });
      enqueueSnackbar('Payment recorded', { variant: 'success' });
      onDone?.();
      onClose();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Collect payment</DialogTitle>
      <DialogContent sx={{ display: 'grid', gap: 1.5, pt: 1 }}>
        <Typography sx={{ color: '#64748B', fontSize: 14 }}>
          {tenant?.full_name || 'Resident'} · {openInvoices.length ? `${formatCurrency(openInvoices.reduce((sum, row) => sum + balanceOf(row), 0))} still due` : 'No open invoice'}
        </Typography>
        <TextField select label="What are you collecting?" value={mode} onChange={(event) => {
          const next = event.target.value;
          setMode(next);
          if (next === 'pending' && selected) setAmount(String(balanceOf(selected)));
          if (next === 'new') setAmount('');
        }}>
          <MenuItem value="pending" disabled={!openInvoices.length}>Pending invoice</MenuItem>
          <MenuItem value="new">New charge</MenuItem>
        </TextField>
        {mode === 'pending' && (
          <TextField select label="Invoice" value={invoiceId} onChange={(event) => {
            const id = event.target.value;
            setInvoiceId(id);
            const row = openInvoices.find((item) => String(item.id) === String(id));
            if (row) setAmount(String(balanceOf(row)));
          }}>
            {openInvoices.map((row) => (
              <MenuItem key={row.id} value={String(row.id)}>
                {row.month_year ? dayjs(`${row.month_year}-01`).format('MMM YYYY') : row.invoice_number || `Invoice ${row.id}`}
                {` · due ${formatCurrency(balanceOf(row))}`}
              </MenuItem>
            ))}
          </TextField>
        )}
        {mode === 'new' && (
          <TextField label="What is this payment for?" value={note} onChange={(event) => setNote(event.target.value)} placeholder="Mess, damage, extra stay" />
        )}
        <TextField label="Amount (₹)" type="number" value={amount} onChange={(event) => setAmount(event.target.value)} inputProps={{ min: 1, max: mode === 'pending' ? pendingBalance : undefined }} />
        <TextField select label="Method" value={method} onChange={(event) => setMethod(event.target.value)}>
          {Object.entries(METHOD_LABELS).map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
        </TextField>
        <TextField label="Reference" value={reference} onChange={(event) => setReference(event.target.value)} />
        <DateField label="Date" value={paidDate} onChange={setPaidDate} helperText="dd/mm/yyyy" />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" disabled={saving} onClick={mode === 'pending' ? collectPending : recordNew}>
          {mode === 'pending' ? 'Collect' : 'Record payment'}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default CollectStayDialog;
