import {
  Box, Button, Grid, IconButton, MenuItem, Stack, TextField, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import { formatCurrency } from '../../utils/constants';
import { METHOD_LABELS } from './rentUtils';

const MAX_SPLITS = 5;
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

let nextKey = 0;
export const newSplit = (amount = '', method = 'cash') => {
  nextKey += 1;
  return { key: nextKey, method, amount: amount === '' ? '' : String(amount), reference: '' };
};

export const splitTotal = (rows) => round2(rows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0));

/** Add (or take away) an old due from the first row, leaving the other rows as typed. */
export const shiftFirstSplit = (rows, delta) => rows.map((row, index) => (index === 0
  ? { ...row, amount: String(Math.max(0, round2(Number(row.amount || 0) + delta))) }
  : row));

/** First problem with the rows, or an empty string when they can be submitted. */
export const splitError = (rows, balance) => {
  if (rows.some((row) => Number(row.amount) < 0 || Number.isNaN(Number(row.amount)))) return 'Enter valid payment amounts';
  if (rows.length > 1 && rows.some((row) => !(Number(row.amount) > 0))) return 'Enter an amount for each split, or remove the empty one';
  if (splitTotal(rows) - balance > 0.009) return `Total cannot exceed ${formatCurrency(balance)}`;
  const refs = rows.map((row) => row.reference.trim().toLowerCase()).filter(Boolean);
  if (new Set(refs).size !== refs.length) return 'Each split needs its own reference number';
  return '';
};

export const splitPayload = (rows) => rows
  .filter((row) => Number(row.amount) > 0)
  .map((row) => ({ method: row.method, amount: round2(row.amount), reference: row.reference.trim() }));

const SplitPaymentFields = ({ rows, onChange, balance, size = 'medium', disabled = false }) => {
  const split = rows.length > 1;
  const total = splitTotal(rows);
  const left = round2(balance - total);
  const problem = splitError(rows, balance);

  const patch = (key, values) => onChange(rows.map((row) => (row.key === key ? { ...row, ...values } : row)));

  const addSplit = () => {
    const used = rows.map((row) => row.method);
    const method = Object.keys(METHOD_LABELS).find((value) => !used.includes(value)) || 'cash';
    onChange([...rows, newSplit(left > 0 ? left : '', method)]);
  };

  return (
    <Box>
      {rows.map((row, index) => (
        <Grid container spacing={1.5} key={row.key} sx={{ mb: 1.5 }} alignItems="center">
          <Grid item xs={12} sm={4}>
            <TextField
              fullWidth
              size={size}
              type="number"
              label={split ? `Amount ${index + 1} (₹)` : 'Amount to Collect (₹)'}
              value={row.amount}
              disabled={disabled}
              onChange={(event) => patch(row.key, { amount: event.target.value })}
              inputProps={{ min: 0, max: balance, step: '0.01' }}
            />
          </Grid>
          <Grid item xs={12} sm={3}>
            <TextField
              select
              fullWidth
              size={size}
              label="Payment Method"
              value={row.method}
              disabled={disabled}
              onChange={(event) => patch(row.key, { method: event.target.value })}
            >
              {Object.entries(METHOD_LABELS).map(([value, label]) => (
                <MenuItem key={value} value={value}>{label}</MenuItem>
              ))}
            </TextField>
          </Grid>
          <Grid item xs={split ? 10 : 12} sm={split ? 4 : 5}>
            <TextField
              fullWidth
              size={size}
              label="Reference / Transaction ID"
              value={row.reference}
              disabled={disabled}
              onChange={(event) => patch(row.key, { reference: event.target.value })}
            />
          </Grid>
          {split && (
            <Grid item xs={2} sm={1}>
              <IconButton
                color="error"
                aria-label={`Remove payment ${index + 1}`}
                disabled={disabled}
                onClick={() => onChange(rows.filter((item) => item.key !== row.key))}
              >
                <DeleteOutlineIcon />
              </IconButton>
            </Grid>
          )}
        </Grid>
      ))}
      <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1}>
        <Button
          size="small"
          startIcon={<AddIcon />}
          onClick={addSplit}
          disabled={disabled || rows.length >= MAX_SPLITS}
        >
          Add split payment
        </Button>
        <Typography variant="body2" color={problem ? 'error' : 'text.secondary'}>
          {problem || `Collecting ${formatCurrency(total)} · Balance left ${formatCurrency(Math.max(0, left))}`}
        </Typography>
      </Stack>
    </Box>
  );
};

export default SplitPaymentFields;
