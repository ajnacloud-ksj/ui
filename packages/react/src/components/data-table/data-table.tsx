import {
  type Cell,
  FlexRender,
  type Header,
  type Row,
  type RowData,
} from "@tanstack/react-table";
import type { ReactNode } from "react";

import { Skeleton } from "@/components/skeleton";
import { Table, type TableLayout } from "@/components/table";
import { cn } from "@/utils";

import type {
  DataTableColumnMeta,
  DataTableFeatures,
  DataTableInstance,
} from "./data-table-features";

export interface DataTableProps<TData extends RowData> {
  table: DataTableInstance<TData>;
  /** The table's accessible name. */
  "aria-label": string;
  layout?: TableLayout;
  /** Keeps the header visible while the rows scroll. */
  stickyHeader?: boolean;
  className?: string;
  /** Shown in place of the rows when there are none. */
  emptyState?: ReactNode;
  isLoading?: boolean;
  loadingRowCount?: number;
  onRowClick?: (row: Row<DataTableFeatures, TData>) => void;
  getRowClassName?: (row: Row<DataTableFeatures, TData>) => string | undefined;
}

const alignClass = (meta: DataTableColumnMeta | undefined) =>
  cn(
    meta?.align === "center" && "text-center",
    meta?.align === "right" && "text-right",
  );

function columnLabel<TData extends RowData>(
  header: Header<DataTableFeatures, TData, unknown>,
): string {
  const def = header.column.columnDef;
  return (
    def.meta?.label ?? (typeof def.header === "string" ? def.header : header.id)
  );
}

function HeaderCell<TData extends RowData>({
  header,
}: {
  header: Header<DataTableFeatures, TData, unknown>;
}) {
  const column = header.column;
  const meta = column.columnDef.meta;
  const className = cn(alignClass(meta), meta?.headerClassName);
  const style = column.getCanResize() ? { width: header.getSize() } : undefined;
  if (header.isPlaceholder)
    return <Table.Head sticky={meta?.sticky} style={style} />;
  const resizeHandle = column.getCanResize() ? (
    <Table.ResizeHandle
      aria-label={`Resize ${columnLabel(header)}`}
      onMouseDown={header.getResizeHandler()}
      onTouchStart={header.getResizeHandler()}
    />
  ) : undefined;
  if (column.getCanSort()) {
    const toggle = column.getToggleSortingHandler();
    const index = column.getSortIndex();
    return (
      <Table.SortHead
        sticky={meta?.sticky}
        className={className}
        style={style}
        sortDirection={column.getIsSorted()}
        sortPriority={column.getIsSorted() && index > 0 ? index + 1 : undefined}
        onSortChange={(_direction, event) => toggle?.(event)}
        resizeHandle={resizeHandle}
      >
        <FlexRender header={header} />
      </Table.SortHead>
    );
  }
  return (
    <Table.Head sticky={meta?.sticky} className={className} style={style}>
      <FlexRender header={header} />
      {resizeHandle}
    </Table.Head>
  );
}

function BodyCell<TData extends RowData>({
  cell,
}: {
  cell: Cell<DataTableFeatures, TData, unknown>;
}) {
  const meta = cell.column.columnDef.meta;
  return (
    <Table.Cell
      sticky={meta?.sticky}
      className={cn(alignClass(meta), meta?.cellClassName)}
    >
      <FlexRender cell={cell} />
    </Table.Cell>
  );
}

function BodyRow<TData extends RowData>({
  row,
  selected,
  onRowClick,
  getRowClassName,
}: {
  row: Row<DataTableFeatures, TData>;
  /** Passed in, not read here: a memoized row with a stable `row` must still update. */
  selected: boolean;
  onRowClick?: DataTableProps<TData>["onRowClick"];
  getRowClassName?: DataTableProps<TData>["getRowClassName"];
}) {
  return (
    <Table.Row
      variant={selected ? "selected" : "default"}
      data-state={selected ? "selected" : undefined}
      data-row-id={row.id}
      className={cn(onRowClick && "cursor-pointer", getRowClassName?.(row))}
      tabIndex={onRowClick ? 0 : undefined}
      onClick={onRowClick ? () => onRowClick(row) : undefined}
      onKeyDown={
        onRowClick
          ? (event) => {
              if (event.target !== event.currentTarget) return;
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onRowClick(row);
              }
            }
          : undefined
      }
    >
      {row.getVisibleCells().map((cell) => (
        <BodyCell key={cell.id} cell={cell} />
      ))}
    </Table.Row>
  );
}

/**
 * Renders a `useDataTable` table with the library's presentational `Table`: sortable and
 * resizable headers, sticky header and columns, selection state, loading and empty rows.
 */
export function DataTable<TData extends RowData>({
  table,
  "aria-label": ariaLabel,
  layout = "auto",
  stickyHeader = false,
  className,
  emptyState = "No results.",
  isLoading = false,
  loadingRowCount = 5,
  onRowClick,
  getRowClassName,
}: DataTableProps<TData>) {
  const columns = table.getVisibleLeafColumns();
  const rows = table.getRowModel().rows;
  return (
    <Table layout={layout} className={className} aria-label={ariaLabel}>
      <Table.Header sticky={stickyHeader}>
        {table.getHeaderGroups().map((group) => (
          <Table.Row key={group.id}>
            {group.headers.map((header) => (
              <HeaderCell key={header.id} header={header} />
            ))}
          </Table.Row>
        ))}
      </Table.Header>
      <Table.Body aria-busy={isLoading || undefined}>
        {isLoading ? (
          Array.from({ length: loadingRowCount }, (_, r) => (
            <Table.Row key={`loading-${r}`} data-loading-row="">
              {columns.map((column) => (
                <Table.Cell
                  key={column.id}
                  className={alignClass(column.columnDef.meta)}
                >
                  <Skeleton className="h-4 w-4/5" />
                </Table.Cell>
              ))}
            </Table.Row>
          ))
        ) : rows.length > 0 ? (
          rows.map((row) => (
            <BodyRow
              key={row.id}
              row={row}
              selected={row.getIsSelected()}
              onRowClick={onRowClick}
              getRowClassName={getRowClassName}
            />
          ))
        ) : (
          <Table.EmptyRow colSpan={Math.max(1, columns.length)}>
            {emptyState}
          </Table.EmptyRow>
        )}
      </Table.Body>
    </Table>
  );
}
