import { Box } from '@mui/material';

/** Keeps a wide table inside its card: on a narrow screen the table scrolls sideways, not the page. */
const TableScroll = ({ minWidth = 560, children }) => (
  <Box sx={{ width: '100%', overflowX: 'auto', '& > .MuiTable-root': { minWidth } }}>
    {children}
  </Box>
);

export default TableScroll;
