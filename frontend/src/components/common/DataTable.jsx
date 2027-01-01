import { memo } from 'react';
import {
  Box, Table, TableBody, TableCell, TableContainer, TableHead, TableRow,
  TablePagination, TableSortLabel, Paper, Typography, IconButton, Tooltip, Button, alpha,
} from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import VisibilityIcon from '@mui/icons-material/Visibility';
import LoadingSkeleton from './LoadingSkeleton';
import { brand } from '../../styles/theme';

const DataTable = ({
  columns,
  rows,
  loading = false,
  page = 0,
  rowsPerPage = 100,
  totalCount = 0,
  onPageChange,
  onRowsPerPageChange,
  onRowClick,
  onView,
  onEdit,
  onDelete,
  primaryAction,
  customActions,
  endActions,
  emptyMessage = 'No records found',
  showActions = true,
  fill = false,
  stickyActions = true,
  actionsMinWidth = 260,
  sortBy = '',
  sortOrder = 'asc',
  onSort,
}) => {
  if (loading) {
    return <LoadingSkeleton variant="table" rows={rowsPerPage} />;
  }

  // Actions stay pinned on wide screens only. On a phone the pinned column covered the data under it.
  const hasActions = showActions && (onView || onEdit || onDelete || customActions || endActions || primaryAction);

  return (
    <Paper
      elevation={0}
      sx={{
        width: '100%',
        overflow: 'auto',
        border: `1px solid ${alpha(brand.navy, 0.08)}`,
        ...(fill ? { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 } : {}),
      }}
    >
      {totalCount > 0 && (
        <TablePagination
          component="div"
          count={totalCount}
          page={page}
          onPageChange={(_, newPage) => onPageChange?.(newPage)}
          rowsPerPage={rowsPerPage}
          onRowsPerPageChange={(e) => onRowsPerPageChange?.(parseInt(e.target.value, 10))}
          rowsPerPageOptions={[100, 200, 300, 500]}
        />
      )}
      <TableContainer sx={{ overflowX: 'auto', ...(fill ? { flex: 1 } : {}) }}>
        <Table size="small" stickyHeader>
          <TableHead>
            <TableRow>
              {columns.map((col) => (
                <TableCell
                  key={col.field}
                  align={col.align || 'left'}
                  sx={{
                    fontWeight: 700,
                    whiteSpace: 'nowrap',
                    width: col.flex ? 'auto' : '1%',
                    minWidth: col.minWidth,
                    bgcolor: alpha(brand.navy, 0.06),
                    color: brand.ink,
                    borderBottom: `1px solid ${alpha(brand.navy, 0.1)}`,
                    py: 0.75,
                    px: 1.25,
                    fontSize: '0.72rem',
                    letterSpacing: '0.04em',
                    textTransform: 'uppercase',
                  }}
                >
                  {col.sortable && onSort ? (
                    <TableSortLabel
                      active={sortBy === col.field}
                      direction={sortBy === col.field ? sortOrder : 'asc'}
                      onClick={() => onSort(col.field)}
                    >
                      {col.headerName}
                    </TableSortLabel>
                  ) : col.headerName}
                </TableCell>
              ))}
              {hasActions && (
                <TableCell
                  align="right"
                  sx={{
                    fontWeight: 700,
                    whiteSpace: 'nowrap',
                    ...(stickyActions ? { right: { xs: 'auto', md: 0 }, zIndex: { md: 3 } } : {}),
                    minWidth: actionsMinWidth,
                    bgcolor: alpha(brand.navy, 0.06),
                    color: brand.ink,
                    borderBottom: `1px solid ${alpha(brand.navy, 0.1)}`,
                    py: 0.75,
                    px: 1.25,
                    fontSize: '0.72rem',
                    letterSpacing: '0.04em',
                    textTransform: 'uppercase',
                  }}
                >
                  Actions
                </TableCell>
              )}
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={columns.length + (hasActions ? 1 : 0)} align="center" sx={{ py: 6 }}>
                  <Typography color="text.secondary">{emptyMessage}</Typography>
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row, index) => (
                <TableRow
                  key={row.key || (row.id && row.hostel_id ? `${row.hostel_id}-${row.id}` : row.id) || index}
                  hover
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  sx={{
                    cursor: onRowClick ? 'pointer' : undefined,
                    '& td': {
                      borderBottom: `1px solid ${alpha(brand.navy, 0.06)}`,
                      py: 0.6,
                      px: 1.25,
                      color: brand.ink,
                      verticalAlign: 'middle',
                    },
                  }}
                >
                  {columns.map((col) => (
                    <TableCell key={col.field} align={col.align || 'left'} sx={{ width: col.flex ? 'auto' : '1%', minWidth: col.minWidth, whiteSpace: 'nowrap' }}>
                      {col.renderCell ? col.renderCell({ row, value: row[col.field] }) : row[col.field]}
                    </TableCell>
                  ))}
                  {hasActions && (
                    <TableCell align="right" sx={{ whiteSpace: 'normal', minWidth: actionsMinWidth, ...(stickyActions ? { position: { md: 'sticky' }, right: { md: 0 }, bgcolor: '#fff', zIndex: { md: 1 } } : {}) }}>
                      {row.read_only ? (
                        <Typography variant="caption" sx={{ color: alpha(brand.navy, 0.62), fontWeight: 650 }}>
                          Live database
                        </Typography>
                      ) : (
                      <Box
                        onClick={(event) => event.stopPropagation()}
                        sx={{ display: 'flex', justifyContent: 'flex-end', gap: 0.5, alignItems: 'center', flexWrap: 'wrap' }}
                      >
                        {primaryAction?.(row)}
                        {customActions?.(row)}
                        {onView && (
                          <Button
                            size="small"
                            variant="outlined"
                            startIcon={<VisibilityIcon />}
                            aria-label="View"
                            onClick={() => onView(row)}
                            sx={{ minWidth: 0, px: 0.75, py: 0.15, whiteSpace: 'nowrap' }}
                          >
                            View
                          </Button>
                        )}
                        {onEdit && (
                          <Button size="small" variant="outlined" startIcon={<EditIcon />} onClick={() => onEdit(row)} sx={{ minWidth: 0, px: 0.75, py: 0.15, whiteSpace: 'nowrap' }}>
                            Edit
                          </Button>
                        )}
                        {endActions?.(row)}
                        {onDelete && (
                          <Tooltip title="Delete">
                            <IconButton size="small" color="error" onClick={() => onDelete(row)}>
                              <DeleteIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        )}
                      </Box>
                      )}
                    </TableCell>
                  )}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </TableContainer>
    </Paper>
  );
};

export default memo(DataTable);
