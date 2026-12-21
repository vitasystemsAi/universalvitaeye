import { useMemo } from 'react';
import { TableCell, TableSortLabel } from '@mui/material';
import { usePersistentState } from '../hooks/usePersistentState';

export function useTableSort(rows, accessors = {}, defaultKey = '', defaultDir = 'asc', persistKey = 'sort') {
  const [sortState, setSortState] = usePersistentState(persistKey, {
    orderBy: defaultKey,
    order: defaultDir,
  });
  const orderBy = sortState?.orderBy ?? defaultKey;
  const order = sortState?.order === 'desc' ? 'desc' : (sortState?.order === 'asc' ? 'asc' : defaultDir);

  const handleSort = (key) => {
    setSortState((prev) => {
      const currentKey = prev?.orderBy ?? defaultKey;
      const currentDir = prev?.order ?? defaultDir;
      if (currentKey === key) {
        return { orderBy: key, order: currentDir === 'asc' ? 'desc' : 'asc' };
      }
      return { orderBy: key, order: 'asc' };
    });
  };

  const sortedRows = useMemo(() => {
    if (!orderBy || !Array.isArray(rows)) return rows || [];
    const getter = accessors[orderBy] || ((row) => row?.[orderBy]);
    return [...rows].sort((a, b) => {
      const av = getter(a);
      const bv = getter(b);
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      const cmp = typeof av === 'number' && typeof bv === 'number'
        ? av - bv
        : String(av).localeCompare(String(bv), undefined, { numeric: true, sensitivity: 'base' });
      return order === 'asc' ? cmp : -cmp;
    });
  }, [rows, orderBy, order, accessors]);

  return { orderBy, order, handleSort, sortedRows };
}

export function SortableCell({ sortKey, orderBy, order, onSort, children, ...props }) {
  return (
    <TableCell {...props} sortDirection={orderBy === sortKey ? order : false}>
      <TableSortLabel
        active={orderBy === sortKey}
        direction={orderBy === sortKey ? order : 'asc'}
        onClick={() => onSort(sortKey)}
      >
        {children}
      </TableSortLabel>
    </TableCell>
  );
}
