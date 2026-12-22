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
  sortBy = '',
  sortOrder = 'asc',
  onSort,
}) => {
  if (loading) {
    return <LoadingSkeleton variant="table" rows={rowsPerPage} />;
  }

  const hasActions = showActions && (onView || onEdit || onDelete || customActions || endActions || primaryAction);

  return (
    <Paper
      elevation={0}
      sx={{
        width: '100%',
        overflow: 'hidden',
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
      <TableContainer sx={fill ? { flex: 1 } : undefined}>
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
                    width: '1%',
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
                  key={row.id || index}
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
                    <TableCell key={col.field} align={col.align || 'left'} sx={{ width: col.flex ? 'auto' : '1%', whiteSpace: 'nowrap' }}>
                      {col.renderCell ? col.renderCell({ row, value: row[col.field] }) : row[col.field]}
                    </TableCell>
                  ))}
                  {hasActions && (
                    <TableCell align="right" sx={{ width: '1%', whiteSpace: 'nowrap' }}>
                      {row.read_only ? (
                        <Typography variant="caption" sx={{ color: alpha(brand.navy, 0.62), fontWeight: 650 }}>
                          Live database
                        </Typography>
                      ) : (
                      <Box
                        onClick={(event) => event.stopPropagation()}
                        sx={{ display: 'inline-flex', justifyContent: 'flex-end', gap: 0.25, alignItems: 'center', flexWrap: 'nowrap' }}
                      >
                        {primaryAction?.(row)}
                        {customActions?.(row)}
                        {onView && (
                          <Tooltip title="View">
                            <IconButton size="small" onClick={() => onView(row)} sx={{ color: alpha(brand.navy, 0.7) }}>
                              <VisibilityIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        )}
                        {onEdit && (
                          <Button size="small" variant="outlined" startIcon={<EditIcon />} onClick={() => onEdit(row)} sx={{ minWidth: 0, px: 1, py: 0.15 }}>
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
