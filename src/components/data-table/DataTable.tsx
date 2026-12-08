'use client';

import * as React from 'react';
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type Row,
  type SortingState,
} from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

export interface DataTableProps<TData> {
  data: TData[];
  columns: ColumnDef<TData, unknown>[];
  ariaLabel: string;
  emptyText?: string;
  initialSorting?: SortingState;
  globalFilter?: string;
  virtualized?: boolean;
  estimateRowHeight?: number;
  maxHeightClassName?: string;
  tableMinWidth?: number;
  variant?: 'default' | 'toys';
  onRowClick?: (row: TData) => void;
  getRowClassName?: (row: TData) => string;
  getRowId?: (row: TData, index: number) => string;
  className?: string;
}

export function DataTable<TData>({
  data,
  columns,
  ariaLabel,
  emptyText = '暂无记录',
  initialSorting = [],
  globalFilter,
  virtualized = false,
  estimateRowHeight = 40,
  maxHeightClassName = 'max-h-[560px]',
  tableMinWidth,
  variant = 'toys',
  onRowClick,
  getRowClassName,
  getRowId,
  className,
}: DataTableProps<TData>) {
  const [sorting, setSorting] = React.useState<SortingState>(initialSorting);
  const scrollRef = React.useRef<HTMLDivElement>(null);

  const table = useReactTable({
    data,
    columns,
    state: {
      sorting,
      ...(globalFilter !== undefined ? { globalFilter } : {}),
    },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    ...(getRowId ? { getRowId } : {}),
  });

  const rows = table.getRowModel().rows;

  const rowVirtualizer = useVirtualizer({
    count: virtualized ? rows.length : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => estimateRowHeight,
    overscan: 16,
    enabled: virtualized,
  });

  const virtualItems = virtualized ? rowVirtualizer.getVirtualItems() : [];
  const paddingTop = virtualItems.length > 0 ? virtualItems[0]!.start : 0;
  const paddingBottom =
    virtualItems.length > 0
      ? rowVirtualizer.getTotalSize() - virtualItems[virtualItems.length - 1]!.end
      : 0;

  const isToys = variant === 'toys';

  const renderRow = (row: Row<TData>) => {
    const customClass = getRowClassName?.(row.original);
    return (
      <TableRow
        key={row.id}
        onClick={onRowClick ? () => onRowClick(row.original) : undefined}
        className={cn(
          onRowClick && 'cursor-pointer',
          !isToys && onRowClick && 'hover:bg-muted/50',
          customClass,
        )}
      >
        {row.getVisibleCells().map((cell) => (
          <TableCell key={cell.id} className="align-middle">
            {flexRender(cell.column.columnDef.cell, cell.getContext())}
          </TableCell>
        ))}
      </TableRow>
    );
  };

  return (
    <div
      ref={scrollRef}
      tabIndex={0}
      role="region"
      aria-label={ariaLabel}
      className={cn(
        isToys
          ? 'toys-datatable-wrap table-scroll-wrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
          : 'relative w-full overflow-auto rounded-lg border border-border bg-card/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        maxHeightClassName,
        className,
      )}
    >
      <Table
        className={cn(isToys ? 'light-table' : 'w-full text-sm')}
        style={tableMinWidth ? { minWidth: tableMinWidth } : undefined}
      >
        <TableHeader
          className={cn(
            'sticky top-0 z-10',
            !isToys && 'bg-card/95 backdrop-blur-sm border-b border-border',
          )}
        >
          {table.getHeaderGroups().map((headerGroup) => (
            <TableRow key={headerGroup.id} className="hover:bg-transparent">
              {headerGroup.headers.map((header) => {
                const canSort = header.column.getCanSort();
                const sorted = header.column.getIsSorted();
                return (
                  <TableHead
                    key={header.id}
                    scope="col"
                    style={
                      header.column.columnDef.size
                        ? { width: header.column.columnDef.size }
                        : undefined
                    }
                    className={cn(
                      'whitespace-nowrap select-none',
                      canSort && 'cursor-pointer',
                    )}
                    onClick={canSort ? header.column.getToggleSortingHandler() : undefined}
                  >
                    {header.isPlaceholder ? null : (
                      <span className="inline-flex items-center gap-1">
                        {flexRender(header.column.columnDef.header, header.getContext())}
                        {canSort &&
                          (sorted === 'asc' ? (
                            <ArrowUp className="size-3.5 text-[var(--gp-pink)]" />
                          ) : sorted === 'desc' ? (
                            <ArrowDown className="size-3.5 text-[var(--gp-pink)]" />
                          ) : (
                            <ArrowUpDown className="size-3 opacity-35" />
                          ))}
                      </span>
                    )}
                  </TableHead>
                );
              })}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell
                colSpan={columns.length}
                className="h-24 text-center text-[var(--gp-text-muted)]"
              >
                {emptyText}
              </TableCell>
            </TableRow>
          ) : virtualized ? (
            <>
              {paddingTop > 0 && (
                <tr>
                  <td style={{ height: `${paddingTop}px`, padding: 0, border: 0 }} colSpan={columns.length} />
                </tr>
              )}
              {virtualItems.map((vi) => {
                const row = rows[vi.index]!;
                return renderRow(row);
              })}
              {paddingBottom > 0 && (
                <tr>
                  <td style={{ height: `${paddingBottom}px`, padding: 0, border: 0 }} colSpan={columns.length} />
                </tr>
              )}
            </>
          ) : (
            rows.map(renderRow)
          )}
        </TableBody>
      </Table>
    </div>
  );
}
