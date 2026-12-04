import { type RowData, Subscribe } from "@tanstack/react-table";

import { Button } from "@/components/button";
import { Checkbox } from "@/components/checkbox";
import { DropdownMenu } from "@/components/dropdown-menu";
import { Pagination, type PaginationProps } from "@/components/pagination";

import type {
  DataTableColumnDef,
  DataTableInstance,
} from "./data-table-features";

export interface DataTablePaginationProps<TData extends RowData> extends Omit<
  PaginationProps,
  "page" | "pageSize" | "totalCount" | "onPaginationChange"
> {
  table: DataTableInstance<TData>;
}

/**
 * The library's Pagination, driven by the table: client mode counts the filtered rows,
 * server mode shows the server's `rowCount`.
 */
export function DataTablePagination<TData extends RowData>({
  table,
  ...props
}: DataTablePaginationProps<TData>) {
  const { pageIndex, pageSize } = table.state.pagination;
  return (
    <Pagination
      {...props}
      page={pageIndex + 1}
      pageSize={pageSize}
      totalCount={table.getRowCount()}
      onPaginationChange={(next) =>
        table.setPagination({
          pageIndex: next.page - 1,
          pageSize: next.pageSize,
        })
      }
    />
  );
}

export interface DataTableColumnToggleProps<TData extends RowData> {
  table: DataTableInstance<TData>;
  /** The trigger button's text. */
  label?: string;
}

/** A menu to show or hide each column that can be hidden. */
export function DataTableColumnToggle<TData extends RowData>({
  table,
  label = "Columns",
}: DataTableColumnToggleProps<TData>) {
  const columns = table.getAllLeafColumns().filter((c) => c.getCanHide());
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger render={<Button variant="secondary" />}>
        {label}
      </DropdownMenu.Trigger>
      <DropdownMenu.Content>
        {columns.map((column) => (
          <DropdownMenu.CheckboxItem
            key={column.id}
            checked={column.getIsVisible()}
            onCheckedChange={(checked) => column.toggleVisibility(checked)}
            data-column-id={column.id}
          >
            {column.columnDef.meta?.label ?? column.id}
          </DropdownMenu.CheckboxItem>
        ))}
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  );
}

/**
 * The row-selection column: a select-all checkbox in the header (the current page) and one
 * per row. `rowLabel` names each row for screen readers. Each checkbox subscribes to the
 * selection itself, so a memoized cell (React Compiler) still updates.
 */
export function selectionColumn<TData extends RowData>(
  rowLabel: (row: TData) => string,
): DataTableColumnDef<TData> {
  return {
    id: "select",
    enableSorting: false,
    enableHiding: false,
    enableResizing: false,
    size: 40,
    meta: { label: "Select" },
    header: ({ table }) => (
      <Subscribe source={table.atoms.rowSelection}>
        {() => (
          <Checkbox
            aria-label="Select all rows on this page"
            checked={table.getIsAllPageRowsSelected()}
            indeterminate={
              table.getIsSomePageRowsSelected() &&
              !table.getIsAllPageRowsSelected()
            }
            onCheckedChange={(checked) =>
              table.toggleAllPageRowsSelected(checked)
            }
            onClick={(event) => event.stopPropagation()}
          />
        )}
      </Subscribe>
    ),
    cell: ({ row }) => (
      <Subscribe
        source={row.table.atoms.rowSelection}
        selector={(selection) => Boolean(selection?.[row.id])}
      >
        {(selected) => (
          <Checkbox
            aria-label={`Select ${rowLabel(row.original)}`}
            checked={selected}
            disabled={!row.getCanSelect()}
            onCheckedChange={(checked) => row.toggleSelected(checked)}
            onClick={(event) => event.stopPropagation()}
          />
        )}
      </Subscribe>
    ),
  };
}
