import { Box, Paper, Typography } from '@mui/material';
import { formatCurrency } from '../../utils/constants';
import {
  balanceOf, currentInvoiceOf, extraChargeLabel, invoiceName, oldDueLabel, oldDuesFor, openInvoicesOf, sumBalances,
} from './oldDues';

/** Every unpaid month on its own line: old balance, earlier months, then this month's rent. Hidden when all is paid. */
const PendingDues = ({ payments, sx }) => {
  const open = openInvoicesOf(payments);
  if (!open.length) return null;
  const old = oldDuesFor(open, currentInvoiceOf(open));
  return (
    <Paper elevation={0} sx={sx}>
      <Typography sx={{ fontWeight: 800, mb: 1 }}>Pending dues</Typography>
      {open.map((row) => {
        const isOld = old.includes(row);
        return (
          <Box key={row.id} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, py: 0.75, borderBottom: '1px solid #E2E8F0' }}>
            <Box>
              <Typography sx={{ fontSize: 14, fontWeight: 650, color: isOld ? '#B45309' : '#0F172A' }}>
                {isOld ? oldDueLabel(row) : `${invoiceName(row)}${extraChargeLabel(row) ? '' : ' rent'}`}
              </Typography>
              {Number(row.paid_amount) > 0 && (
                <Typography sx={{ fontSize: 12, color: '#64748B' }}>
                  {formatCurrency(row.paid_amount)} paid of {formatCurrency(row.total_amount)}
                </Typography>
              )}
            </Box>
            <Typography sx={{ fontSize: 14, fontWeight: 700 }}>{formatCurrency(balanceOf(row))}</Typography>
          </Box>
        );
      })}
      <Box sx={{ display: 'flex', justifyContent: 'space-between', pt: 1 }}>
        <Typography sx={{ fontSize: 14, fontWeight: 800 }}>Total due</Typography>
        <Typography sx={{ fontSize: 14, fontWeight: 800, color: '#DC2626' }}>{formatCurrency(sumBalances(open))}</Typography>
      </Box>
    </Paper>
  );
};

export default PendingDues;
