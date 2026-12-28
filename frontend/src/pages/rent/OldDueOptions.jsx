import { Box, Checkbox, FormControlLabel, Typography } from '@mui/material';
import { formatCurrency } from '../../utils/constants';
import {
  allocate, balanceOf, extraChargeLabel, invoiceName, oldDueLabel,
} from './oldDues';

/** One tick box per old due. Renders nothing when the resident has none. */
const OldDueOptions = ({ oldDues, checkedIds, onToggle, selected, total, disabled = false }) => {
  if (!oldDues.length) return null;
  const checked = oldDues.filter((row) => checkedIds.includes(row.id));
  return (
    <Box sx={{ mt: 1.5, px: 1.5, py: 1, border: '1px solid', borderColor: 'warning.main', borderRadius: 2 }}>
      {oldDues.map((row) => (
        <FormControlLabel
          key={row.id}
          sx={{ display: 'flex', mr: 0 }}
          control={(
            <Checkbox
              size="small"
              checked={checkedIds.includes(row.id)}
              disabled={disabled}
              onChange={(event) => onToggle(row, event.target.checked)}
            />
          )}
          label={(
            <Typography variant="body2">
              {oldDueLabel(row)}: <strong>{formatCurrency(balanceOf(row))}</strong>
            </Typography>
          )}
        />
      ))}
      <Typography variant="caption" color="text.secondary" display="block">
        {checked.length
          ? `Separate invoices: ${allocate(total, checked, selected)
            .map(({ row, amount, old }) => `${old ? oldDueLabel(row) : `${invoiceName(row)}${extraChargeLabel(row) ? '' : ' rent'}`} ${formatCurrency(amount)}`)
            .join(' + ')}`
          : 'Tick to collect the old due together with this rent.'}
      </Typography>
    </Box>
  );
};

export default OldDueOptions;
