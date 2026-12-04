"use client";

import {
  createDataTableColumnHelper,
  DataTable,
  DataTablePagination,
  type SortingState,
  useDataTable,
} from "@ajnacloud/ui";
import { useEffect, useState } from "react";

interface Order {
  id: string;
  customer: string;
  total: number;
}

// Stands in for your API: one sorted page and the total count.
const ALL_ORDERS: Order[] = Array.from({ length: 23 }, (_, i) => ({
  id: `ord-${i + 1}`,
  customer: ["Ana", "Raj", "Mei", "Tom"][i % 4],
  total: ((i * 37) % 200) + 10,
}));

async function fetchOrders(
  sorting: SortingState,
  pageIndex: number,
  pageSize: number,
) {
  const [sort] = sorting;
  const rows = sort
    ? [...ALL_ORDERS].sort((a, b) => {
        const result =
          sort.id === "total"
            ? a.total - b.total
            : a.customer.localeCompare(b.customer);
        return sort.desc ? -result : result;
      })
    : ALL_ORDERS;
  return {
    rows: rows.slice(pageIndex * pageSize, (pageIndex + 1) * pageSize),
    total: ALL_ORDERS.length,
  };
}

const column = createDataTableColumnHelper<Order>();
const COLUMNS = column.columns([
  column.accessor("id", {
    header: "Order",
    enableSorting: false,
    meta: { label: "Order" },
  }),
  column.accessor("customer", {
    header: "Customer",
    meta: { label: "Customer" },
  }),
  column.accessor("total", {
    header: "Total",
    meta: { label: "Total", align: "right" },
    cell: (info) => `$${info.getValue().toFixed(2)}`,
  }),
]);

const getRowId = (order: Order) => order.id;
const NO_ROWS: Order[] = [];

export function DataTableServerExample() {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 5 });
  const [page, setPage] = useState<{ rows: Order[]; total: number } | null>(
    null,
  );
  useEffect(() => {
    let current = true;
    void fetchOrders(sorting, pagination.pageIndex, pagination.pageSize).then(
      (next) => {
        if (current) setPage(next);
      },
    );
    return () => {
      current = false;
    };
  }, [sorting, pagination]);
  const table = useDataTable({
    columns: COLUMNS,
    data: page?.rows ?? NO_ROWS,
    getRowId,
    processing: { server: { rowCount: page?.total ?? 0 } },
    state: { sorting, pagination },
    onSortingChange: setSorting,
    onPaginationChange: setPagination,
  });
  return (
    <div style={{ display: "grid", gap: 12, width: "100%" }}>
      <div style={{ overflowX: "auto" }}>
        <DataTable
          table={table}
          aria-label="Orders"
          isLoading={page === null}
        />
      </div>
      <DataTablePagination table={table} />
    </div>
  );
}
