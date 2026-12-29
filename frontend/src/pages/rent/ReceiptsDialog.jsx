import { useState } from 'react';
import {
  Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography,
} from '@mui/material';
import PrintIcon from '@mui/icons-material/Print';
import { useSnackbar } from 'notistack';
import api, { extractData, getErrorMessage } from '../../services/api';
import { formatCurrency } from '../../utils/constants';
import { printRentInvoice } from '../../utils/printRentInvoice';
import { monthLabel } from './oldDues';

const KIND_LABELS = { rent: 'Rent', old_due: 'Old due', extra: 'New payment' };

/** After a collection: one separately printable invoice for each month that received money. */
const ReceiptsDialog = ({ receipts, hostelId, onClose }) => {
  const { enqueueSnackbar } = useSnackbar();
  const [printing, setPrinting] = useState(null);

  const print = async (receipt) => {
    setPrinting(receipt.payment_id);
    try {
      const { data } = await api.get(`/rent/${receipt.payment_id}`, { params: { hostelId } });
      printRentInvoice({ ...extractData(data), receipt_amount: receipt.amount });
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setPrinting(null);
    }
  };

  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Payment collected</DialogTitle>
      <DialogContent dividers sx={{ display: 'grid', gap: 1.5 }}>
        {receipts.map((receipt) => (
          <Box key={receipt.payment_id} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
            <Box>
              <Typography variant="body2" fontWeight={700}>
                {KIND_LABELS[receipt.kind]}{receipt.kind === 'rent' ? ` · ${monthLabel(receipt)}` : ''}
              </Typography>
              <Typography variant="body2" color="text.secondary">{formatCurrency(receipt.amount)} received</Typography>
            </Box>
            <Button
              size="small"
              variant="outlined"
              startIcon={<PrintIcon />}
              disabled={printing !== null}
              onClick={() => print(receipt)}
            >
              Print invoice
            </Button>
          </Box>
        ))}
      </DialogContent>
      <DialogActions><Button variant="contained" onClick={onClose}>Done</Button></DialogActions>
    </Dialog>
  );
};

export default ReceiptsDialog;
