import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useForm, Controller } from 'react-hook-form';
import {
  Box, Grid, Button, CircularProgress, Card, CardContent, Typography, Divider,
} from '@mui/material';
import PrintIcon from '@mui/icons-material/Print';
import { useSnackbar } from 'notistack';
import dayjs from 'dayjs';
import PageHeader from '../../components/common/PageHeader';
import LoadingSkeleton from '../../components/common/LoadingSkeleton';
import StatusChip from '../../components/common/StatusChip';
import api, { extractData, getErrorMessage } from '../../services/api';
import { formatCurrency } from '../../utils/constants';
import { printRentInvoice } from '../../utils/printRentInvoice';
import SplitPaymentFields, {
  newSplit, shiftFirstSplit, splitError, splitPayload, splitTotal,
} from './SplitPaymentFields';
import OldDueOptions from './OldDueOptions';
import ReceiptsDialog from './ReceiptsDialog';
import { balanceOf, oldDuesFor, openInvoicesOf, sumBalances } from './oldDues';
import DateField from '../../components/common/DateField';
import { dateInputRules } from '../../utils/dateFormat';

const CollectRentPage = () => {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const hostelId = searchParams.get('hostelId') || undefined;
  const navigate = useNavigate();
  const { enqueueSnackbar } = useSnackbar();
  const [payment, setPayment] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [splits, setSplits] = useState(() => [newSplit()]);
  const [oldDues, setOldDues] = useState([]);
  const [oldDueIds, setOldDueIds] = useState([]);
  const [receipts, setReceipts] = useState(null);

  const { handleSubmit, control, formState: { errors } } = useForm({
    defaultValues: { paid_date: dayjs().format('YYYY-MM-DD') },
  });

  useEffect(() => {
    const fetchPayment = async () => {
      try {
        const { data } = await api.get(`/rent/${id}`, { params: { hostelId } });
        const record = extractData(data);
        setPayment(record);
        const remainingAmt = Math.max(
          0,
          parseFloat(record?.total_amount || 0) - parseFloat(record?.paid_amount || 0)
        );
        setSplits([newSplit(Math.round(remainingAmt * 100) / 100)]);
        setOldDueIds([]);
        const history = await api.get(`/tenants/${record.tenant_id}/payments`, {
          params: { hostelId: record.hostel_id, source: 'branch' },
        }).catch(() => null);
        setOldDues(history ? oldDuesFor(openInvoicesOf(extractData(history.data)?.payments), record) : []);
      } catch (err) {
        enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
        navigate('/rent');
      } finally {
        setLoading(false);
      }
    };
    if (id) fetchPayment();
    else {
      enqueueSnackbar('Select a rent invoice to collect', { variant: 'warning' });
      navigate('/rent');
    }
  }, [id, hostelId, navigate, enqueueSnackbar]);

  const remaining = balanceOf(payment);
  const tickedOldDues = oldDues.filter((row) => oldDueIds.includes(row.id));
  const collectable = sumBalances([payment, ...tickedOldDues]);

  const toggleOldDue = (row, checked) => {
    setOldDueIds((ids) => (checked ? [...ids, row.id] : ids.filter((rowId) => rowId !== row.id)));
    setSplits((rows) => shiftFirstSplit(rows, checked ? balanceOf(row) : -balanceOf(row)));
  };

  const onSubmit = async (formData) => {
    const payments = splitPayload(splits);
    const problem = splitError(splits, collectable) || (payments.length ? '' : 'Enter an amount to collect');
    if (problem) {
      enqueueSnackbar(problem, { variant: 'warning' });
      return;
    }
    setSubmitting(true);
    try {
      if (tickedOldDues.length) {
        const { data: result } = await api.post('/rent/collect-stay', {
          hostel_id: payment.hostel_id,
          tenant_id: payment.tenant_id,
          rent_due: {
            payment_id: payment.id,
            old_payment_ids: tickedOldDues.map((row) => row.id),
            payments,
            paid_date: formData.paid_date,
          },
        });
        enqueueSnackbar('Payment collected successfully', { variant: 'success' });
        setReceipts(extractData(result)?.receipts || []);
        return;
      }
      await api.post(`/rent/${id}/collect`, { paid_date: formData.paid_date, payments }, { params: { hostelId } });
      enqueueSnackbar('Payment collected successfully', { variant: 'success' });
      const { data } = await api.get(`/rent/${id}`, { params: { hostelId } });
      const updated = extractData(data);
      setPayment(updated);
      printRentInvoice({
        ...updated,
        receipt_amount: splitTotal(splits),
        paid_date: formData.paid_date,
      });
      navigate('/rent');
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <LoadingSkeleton variant="form" />;

  const tenantName = payment?.tenant?.full_name?.trim()
    || (payment?.tenant?.user ? `${payment.tenant.user.first_name || ''} ${payment.tenant.user.last_name || ''}`.trim() : '')
    || '—';

  return (
    <Box>
      {receipts && <ReceiptsDialog receipts={receipts} hostelId={payment.hostel_id} onClose={() => navigate('/rent')} />}
      <PageHeader
        title={`Collect Rent — ${payment?.month_year || ''}`}
        subtitle={payment?.hostel?.name ? `Hostel: ${payment.hostel.name}` : 'Collect payment for this month'}
        breadcrumbs={[{ label: 'Rent', path: '/rent' }, { label: 'Collect' }]}
      />

      <Grid container spacing={2.5}>
        <Grid item xs={12} md={5}>
          <Card>
            <CardContent>
              <Typography variant="h6" fontWeight={600} gutterBottom>Payment Details</Typography>
              <Box sx={{ display: 'grid', gap: 1.5 }}>
                <Box>
                  <Typography variant="caption" color="text.secondary">Hostel</Typography>
                  <Typography fontWeight={600}>{payment?.hostel?.name || '—'}</Typography>
                </Box>
                <Box><Typography variant="caption" color="text.secondary">Tenant</Typography><Typography fontWeight={500}>{tenantName}</Typography></Box>
                <Box><Typography variant="caption" color="text.secondary">Month</Typography><Typography fontWeight={500}>{payment?.month_year}</Typography></Box>
                <Box><Typography variant="caption" color="text.secondary">Room</Typography><Typography fontWeight={500}>{payment?.room?.room_number || '—'}</Typography></Box>
                <Box>
                  <Typography variant="caption" color="text.secondary">Due Date</Typography>
                  <Typography fontWeight={500}>{payment?.due_date ? dayjs(payment.due_date).format('DD/MM/YYYY') : '—'}</Typography>
                  {payment?.original_due_date && (
                    <Typography variant="caption" color="text.secondary">
                      Extended from {dayjs(payment.original_due_date).format('DD/MM/YYYY')} (+{payment.extension_days} days)
                    </Typography>
                  )}
                </Box>
                {Number(payment?.extension_charge) > 0 && (
                  <Box>
                    <Typography variant="caption" color="text.secondary">Due Date Extension Charge</Typography>
                    <Typography fontWeight={500}>{formatCurrency(payment.extension_charge)}</Typography>
                  </Box>
                )}
                <Box><Typography variant="caption" color="text.secondary">Total Amount</Typography><Typography fontWeight={500}>{formatCurrency(payment?.total_amount)}</Typography></Box>
                <Box><Typography variant="caption" color="text.secondary">Paid So Far</Typography><Typography fontWeight={500}>{formatCurrency(payment?.paid_amount)}</Typography></Box>
                <Box><Typography variant="caption" color="text.secondary">Remaining</Typography><Typography fontWeight={700} color="warning.main">{formatCurrency(remaining)}</Typography></Box>
                <Box><Typography variant="caption" color="text.secondary">Status</Typography><Box sx={{ mt: 0.5 }}><StatusChip status={payment?.status} /></Box></Box>
              </Box>
              <Button
                variant="outlined"
                startIcon={<PrintIcon />}
                sx={{ mt: 2.5 }}
                disabled={!(Number(payment?.paid_amount) > 0) || payment?.status === 'cancelled'}
                onClick={() => printRentInvoice(payment)}
              >
                Print Invoice
              </Button>
              {!(Number(payment?.paid_amount) > 0) && (
                <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.75 }}>
                  Record a payment before printing the invoice.
                </Typography>
              )}
            </CardContent>
          </Card>
        </Grid>

        <Grid item xs={12} md={7}>
          <Card>
            <CardContent>
              <Typography variant="h6" fontWeight={600} gutterBottom>
                Collect Amount for {payment?.month_year}
              </Typography>
              <Box component="form" onSubmit={handleSubmit(onSubmit)}>
                <Grid container spacing={2}>
                  <Grid item xs={12}>
                    <SplitPaymentFields rows={splits} onChange={setSplits} balance={collectable} disabled={submitting} />
                    <OldDueOptions
                      oldDues={oldDues}
                      checkedIds={oldDueIds}
                      onToggle={toggleOldDue}
                      selected={payment}
                      total={splitTotal(splits)}
                      disabled={submitting}
                    />
                  </Grid>
                  <Grid item xs={12} md={6}>
                    <Controller
                      name="paid_date"
                      control={control}
                      rules={dateInputRules({ required: true })}
                      render={({ field }) => (
                        <DateField
                          fullWidth
                          required
                          label="Payment Date"
                          propagateDraft
                          value={field.value}
                          onChange={field.onChange}
                          onBlur={field.onBlur}
                          error={!!errors.paid_date}
                          helperText={errors.paid_date ? 'Use dd/mm/yyyy' : 'dd/mm/yyyy'}
                        />
                      )}
                    />
                  </Grid>
                </Grid>

                <Divider sx={{ my: 2 }} />

                <Box sx={{ display: 'flex', gap: 2 }}>
                  <Button variant="outlined" onClick={() => navigate('/rent')}>Cancel</Button>
                  <Button type="submit" variant="contained" disabled={submitting || remaining <= 0 || !(splitTotal(splits) > 0) || Boolean(splitError(splits, collectable))}>
                    {submitting ? <CircularProgress size={24} /> : 'Collect Payment'}
                  </Button>
                </Box>
              </Box>
            </CardContent>
          </Card>
        </Grid>
      </Grid>
    </Box>
  );
};

export default CollectRentPage;
