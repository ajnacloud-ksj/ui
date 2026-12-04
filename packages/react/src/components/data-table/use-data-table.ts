import {
  type RowData,
  type TableOptions,
  useTable,
} from "@tanstack/react-table";

import {
  type DataTableFeatures,
  dataTableFeatures,
  type DataTableInstance,
} from "./data-table-features";

type BaseOptions<TData extends RowData> = Omit<
  TableOptions<DataTableFeatures, TData>,
  | "features"
  | "getRowId"
  | "manualSorting"
  | "manualFiltering"
  | "manualPagination"
  | "rowCount"
  | "pageCount"
>;

/**
 * Who processes the rows. `"client"`: the table sorts, filters and pages the full `data`.
 * `{ server: { rowCount } }`: `data` is the requested page, already sorted and filtered, and
 * `rowCount` is the server's total (required: without it the last page cannot be known).
 */
export type DataTableProcessing = "client" | { server: { rowCount: number } };

export type UseDataTableOptions<TData extends RowData> = BaseOptions<TData> & {
  processing: DataTableProcessing;
  /** A stable id per row (selection is by id, so it survives paging and sorting). */
  getRowId: (row: TData, index: number) => string;
};

/**
 * The data table hook on TanStack Table v9 (`useTable`, React-Compiler compatible). Pass
 * `columns` and `data` that are stable (module scope, state or a memo).
 */
export function useDataTable<TData extends RowData>(
  options: UseDataTableOptions<TData>,
): DataTableInstance<TData> {
  const { processing, ...rest } = options;
  const manual =
    processing === "client"
      ? {}
      : {
          manualSorting: true,
          manualFiltering: true,
          manualPagination: true,
          rowCount: processing.server.rowCount,
        };
  return useTable<DataTableFeatures, TData>({
    ...rest,
    ...manual,
    features: dataTableFeatures,
  });
}
