import {
  type OnChangeFn,
  type PaginationState,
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
  | "state"
  | "onPaginationChange"
>;

/**
 * Who processes the rows. `"client"`: the table sorts, filters and pages the full `data`.
 * `{ server: { rowCount } }`: `data` is the requested page, already sorted and filtered, and
 * `rowCount` is the server's total (required: without it the last page cannot be known).
 */
export type DataTableProcessing = "client" | { server: { rowCount: number } };

type DataTableState<TData extends RowData> = NonNullable<
  TableOptions<DataTableFeatures, TData>["state"]
>;

export type UseDataTableOptions<TData extends RowData> = BaseOptions<TData> & {
  processing: DataTableProcessing;
  /** A stable id per row (selection is by id, so it survives paging and sorting). */
  getRowId: (row: TData, index: number) => string;
  /**
   * The state you control. `pagination` is required: the page size is always the app's
   * choice, never a default.
   */
  state: DataTableState<TData> & { pagination: PaginationState };
  onPaginationChange: OnChangeFn<PaginationState>;
};

const isCount = (value: unknown, min: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min;

/** Refuses what the types cannot stop a JavaScript caller from passing (no fallbacks). */
function checkOptions<TData extends RowData>(
  options: UseDataTableOptions<TData>,
): void {
  if (typeof options.getRowId !== "function") {
    throw new TypeError(
      "useDataTable: getRowId must be a function (selection is kept by row id).",
    );
  }
  const { processing } = options;
  if (processing !== "client") {
    const rowCount = (processing as { server?: { rowCount?: unknown } } | null)
      ?.server?.rowCount;
    if (!isCount(rowCount, 0)) {
      throw new TypeError(
        'useDataTable: processing must be "client" or { server: { rowCount } } with rowCount a whole number >= 0.',
      );
    }
  }
  const pagination = options.state?.pagination as
    Partial<PaginationState> | undefined;
  if (!isCount(pagination?.pageSize, 1) || !isCount(pagination?.pageIndex, 0)) {
    throw new TypeError(
      "useDataTable: state.pagination must give pageIndex (a whole number >= 0) and pageSize (a whole number >= 1).",
    );
  }
  if (typeof options.onPaginationChange !== "function") {
    throw new TypeError(
      "useDataTable: onPaginationChange must be a function (pagination is controlled).",
    );
  }
}

/**
 * The data table hook on TanStack Table v9 (`useTable`, React-Compiler compatible). Pass
 * `columns` and `data` that are stable (module scope, state or a memo).
 */
export function useDataTable<TData extends RowData>(
  options: UseDataTableOptions<TData>,
): DataTableInstance<TData> {
  checkOptions(options);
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
