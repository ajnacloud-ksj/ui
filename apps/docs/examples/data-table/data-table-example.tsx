"use client";

import {
  createDataTableColumnHelper,
  DataTable,
  DataTableColumnToggle,
  DataTablePagination,
  type RowSelectionState,
  SearchInput,
  selectionColumn,
  type SortingState,
  useDataTable,
} from "@ajnacloud/ui";
import { useState } from "react";

interface Project {
  id: string;
  name: string;
  owner: string;
  members: number;
}

const PROJECTS: Project[] = [
  { id: "website", name: "Website", owner: "Ana", members: 4 },
  { id: "api", name: "API", owner: "Raj", members: 12 },
  { id: "dashboard", name: "Dashboard", owner: "Mei", members: 8 },
  { id: "mobile", name: "Mobile app", owner: "Ana", members: 6 },
  { id: "billing", name: "Billing", owner: "Tom", members: 3 },
  { id: "search", name: "Search", owner: "Raj", members: 5 },
];

const column = createDataTableColumnHelper<Project>();
const COLUMNS = column.columns([
  selectionColumn<Project>((project) => project.name, { scope: "page" }),
  column.accessor("name", { header: "Project", meta: { label: "Project" } }),
  column.accessor("owner", { header: "Owner", meta: { label: "Owner" } }),
  column.accessor("members", {
    header: "Members",
    meta: { label: "Members", align: "right" },
  }),
]);

const getRowId = (project: Project) => project.id;

export function DataTableExample() {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 4 });
  const [globalFilter, setGlobalFilter] = useState("");
  const table = useDataTable({
    columns: COLUMNS,
    data: PROJECTS,
    getRowId,
    processing: "client",
    state: { sorting, rowSelection, pagination, globalFilter },
    onSortingChange: setSorting,
    onRowSelectionChange: setRowSelection,
    onPaginationChange: setPagination,
    onGlobalFilterChange: setGlobalFilter,
  });
  return (
    <div style={{ display: "grid", gap: 12, width: "100%" }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <SearchInput
          aria-label="Search projects"
          value={globalFilter}
          onValueChange={(value) => table.setGlobalFilter(value)}
        />
        <DataTableColumnToggle table={table} />
      </div>
      <div style={{ overflowX: "auto" }}>
        <DataTable
          table={table}
          aria-label="Projects"
          emptyState="No projects match."
        />
      </div>
      <DataTablePagination table={table} />
    </div>
  );
}
