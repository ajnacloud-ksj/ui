import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect, useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { DataTable, type DataTableRowClickProps } from "./data-table";
import {
  DataTableColumnToggle,
  DataTablePagination,
  selectionColumn,
} from "./data-table-controls";
import {
  createDataTableColumnHelper,
  type DataTableInstance,
} from "./data-table-features";
import type { RowSelectionState, SortingState } from "./index";
import { type DataTableProcessing, useDataTable } from "./use-data-table";

interface Plant {
  id: string;
  name: string;
  qty: number;
}

const PLANTS: Plant[] = [
  { id: "p1", name: "Fern", qty: 3 },
  { id: "p2", name: "Aloe", qty: 10 },
  { id: "p3", name: "Cactus", qty: 1 },
  { id: "p4", name: "Basil", qty: 7 },
  { id: "p5", name: "Daisy", qty: 2 },
];

const helper = createDataTableColumnHelper<Plant>();
const COLUMNS = helper.columns([
  selectionColumn<Plant>((p) => p.name, { scope: "page" }),
  helper.accessor("name", { header: "Name", meta: { label: "Name" } }),
  helper.accessor("qty", {
    header: "Quantity",
    meta: { label: "Quantity", align: "right" },
  }),
]);

const getRowId = (p: Plant) => p.id;

interface HarnessProps {
  data?: Plant[];
  processing?: DataTableProcessing;
  pageSize?: number;
  onTable?: (table: DataTableInstance<Plant>) => void;
  onSortingChange?: (sorting: SortingState) => void;
  onRowClick?: (id: string) => void;
  hidePager?: boolean;
  columns?: Parameters<typeof useDataTable<Plant>>[0]["columns"];
  isLoading?: boolean;
}

function Harness({
  data = PLANTS,
  processing = "client",
  pageSize = 10,
  onTable,
  onSortingChange,
  onRowClick,
  hidePager,
  columns = COLUMNS,
  isLoading,
}: HarnessProps) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize });
  const [globalFilter, setGlobalFilter] = useState("");
  const table = useDataTable({
    columns,
    data,
    getRowId,
    processing,
    enableColumnResizing: true,
    state: { sorting, rowSelection, pagination, globalFilter },
    onSortingChange: (updater) => {
      const next = typeof updater === "function" ? updater(sorting) : updater;
      setSorting(next);
      onSortingChange?.(next);
    },
    onRowSelectionChange: setRowSelection,
    onPaginationChange: setPagination,
    onGlobalFilterChange: setGlobalFilter,
  });
  useEffect(() => {
    onTable?.(table);
  }, [table, onTable]);
  const rowClick: DataTableRowClickProps<Plant> = onRowClick
    ? {
        onRowClick: (row) => onRowClick(row.id),
        getRowLabel: (row) => `Open ${row.original.name}`,
      }
    : {};
  return (
    <div>
      <input
        aria-label="Search"
        value={globalFilter}
        onChange={(e) => table.setGlobalFilter(e.target.value)}
      />
      <DataTableColumnToggle table={table} />
      <DataTable<Plant>
        table={table}
        aria-label="Plants"
        stickyHeader
        isLoading={isLoading}
        emptyState="No plants."
        {...rowClick}
      />
      <output data-testid="selected">
        {Object.keys(rowSelection).sort().join(",")}
      </output>
      <DataTablePagination table={table} hideWhenSinglePage={hidePager} />
    </div>
  );
}

const names = () =>
  Array.from(document.querySelectorAll("tbody tr[data-row-id]")).map(
    (tr) => tr.getAttribute("data-row-id") ?? "",
  );

describe("DataTable", () => {
  it("renders the columns' headers and one row per item, by row id", () => {
    render(<Harness />);
    const table = screen.getByRole("table", { name: "Plants" });
    expect(within(table).getByText("Name")).toBeTruthy();
    expect(names()).toEqual(["p1", "p2", "p3", "p4", "p5"]);
  });

  it("sorts on the client when a sortable header is pressed", async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: /^Name/ }));
    expect(names()).toEqual(["p2", "p4", "p3", "p5", "p1"]);
  });

  it("leaves server rows in the server's order and reports the sorting", async () => {
    const onSortingChange = vi.fn();
    render(
      <Harness
        processing={{ server: { rowCount: 120 } }}
        onSortingChange={onSortingChange}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: /^Name/ }));
    expect(onSortingChange).toHaveBeenLastCalledWith([
      { id: "name", desc: false },
    ]);
    expect(names()).toEqual(["p1", "p2", "p3", "p4", "p5"]);
  });

  it("uses the server's row count for the page count", () => {
    let table: DataTableInstance<Plant> | undefined;
    render(
      <Harness
        processing={{ server: { rowCount: 120 } }}
        pageSize={10}
        onTable={(t) => (table = t)}
      />,
    );
    expect(table?.getPageCount()).toBe(12);
    expect(table?.getRowCount()).toBe(120);
  });

  it("filters across columns on the client", async () => {
    render(<Harness />);
    await userEvent.type(screen.getByLabelText("Search"), "ac");
    expect(names()).toEqual(["p3"]);
  });

  it("selects a row by id and all rows of the page", async () => {
    render(<Harness />);
    await userEvent.click(
      screen.getByRole("checkbox", { name: "Select Aloe" }),
    );
    expect(screen.getByTestId("selected").textContent).toBe("p2");
    expect(
      document
        .querySelector('tr[data-row-id="p2"]')
        ?.getAttribute("data-state"),
    ).toBe("selected");
    await userEvent.click(
      screen.getByRole("checkbox", { name: "Select all rows on this page" }),
    );
    expect(screen.getByTestId("selected").textContent).toBe("p1,p2,p3,p4,p5");
  });

  it("pages on the client and moves to the next page", async () => {
    render(<Harness pageSize={2} />);
    expect(names()).toEqual(["p1", "p2"]);
    await userEvent.click(screen.getByRole("button", { name: /next/i }));
    expect(names()).toEqual(["p3", "p4"]);
  });

  it("hides a column from the column menu", async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: "Columns" }));
    await userEvent.click(
      await screen.findByRole("menuitemcheckbox", { name: "Quantity" }),
    );
    expect(screen.queryByRole("button", { name: /^Quantity/ })).toBeNull();
    expect(
      screen.queryByRole("menuitemcheckbox", { name: "Select" }),
    ).toBeNull();
  });

  it("offers a labelled resize handle on a resizable column", () => {
    render(<Harness />);
    expect(screen.getByRole("button", { name: "Resize Name" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Resize Select" })).toBeNull();
  });

  it("aligns a column from its meta", () => {
    render(<Harness />);
    const cell = document.querySelector('tr[data-row-id="p1"] td:nth-child(3)');
    expect(cell?.className).toContain("text-right");
  });

  it("shows loading rows, then the empty state", () => {
    const { rerender } = render(<Harness isLoading />);
    expect(document.querySelectorAll("tr[data-loading-row]")).toHaveLength(5);
    rerender(<Harness data={[]} />);
    expect(screen.getByText("No plants.")).toBeTruthy();
  });

  it("opens a row with a click or the Enter key", async () => {
    const onRowClick = vi.fn();
    render(<Harness onRowClick={onRowClick} />);
    const row = document.querySelector(
      'tr[data-row-id="p3"]',
    ) as HTMLTableRowElement;
    await userEvent.click(row);
    act(() => row.focus());
    await userEvent.keyboard("{Enter}");
    expect(onRowClick.mock.calls).toEqual([["p3"], ["p3"]]);
  });
});

describe("useDataTable refuses what the types cannot stop (no fallbacks)", () => {
  const PAGE = { pageIndex: 0, pageSize: 10 };
  const base = {
    columns: COLUMNS,
    data: PLANTS,
    getRowId,
    processing: "client" as DataTableProcessing,
    state: { pagination: PAGE },
    onPaginationChange: () => {},
  };

  function Probe({ options }: { options: Record<string, unknown> }) {
    useDataTable(
      options as unknown as Parameters<typeof useDataTable<Plant>>[0],
    );
    return null;
  }

  function refused(options: Record<string, unknown>, message: RegExp) {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(() => render(<Probe options={options} />)).toThrow(message);
    } finally {
      quiet.mockRestore();
    }
  }

  it("a getRowId that is not a function", () => {
    refused({ ...base, getRowId: undefined }, /getRowId must be a function/);
  });

  it.each([
    [{ server: {} }],
    [{ server: { rowCount: -1 } }],
    [{ server: { rowCount: Number.NaN } }],
    [{ server: { rowCount: 2.5 } }],
    [{ server: { rowCount: "120" } }],
    ["server"],
  ])("processing %j", (processing) => {
    refused({ ...base, processing }, /processing must be "client" or/);
  });

  it.each([
    [undefined],
    [{ pageIndex: 0 }],
    [{ pageIndex: 0, pageSize: 0 }],
    [{ pageIndex: -1, pageSize: 10 }],
  ])("state.pagination %j (never a default page size)", (pagination) => {
    refused(
      { ...base, state: pagination === undefined ? {} : { pagination } },
      /state\.pagination must give pageIndex/,
    );
  });

  it("an onPaginationChange that is not a function", () => {
    refused(
      { ...base, onPaginationChange: undefined },
      /onPaginationChange must be a function/,
    );
  });

  it("accepts a server rowCount of 0 (an empty result)", () => {
    expect(() =>
      render(
        <Probe
          options={{
            ...base,
            data: [],
            processing: { server: { rowCount: 0 } },
          }}
        />,
      ),
    ).not.toThrow();
  });
});

describe("clickable rows, select-all scope and the single-page pager (ui#40)", () => {
  it("a clickable row is named by getRowLabel and shows the focus ring", () => {
    render(<Harness onRowClick={() => {}} />);
    const row = screen.getByRole("row", { name: "Open Cactus" });
    expect(row.getAttribute("tabindex")).toBe("0");
    expect(row.className).toContain("focus-visible:ring-2");
  });

  it("onRowClick without getRowLabel is refused (a clickable row is never unnamed)", () => {
    function Unnamed() {
      const table = useDataTable({
        columns: COLUMNS,
        data: PLANTS,
        getRowId,
        processing: "client",
        state: { pagination: { pageIndex: 0, pageSize: 10 } },
        onPaginationChange: () => {},
      });
      const props = { table, "aria-label": "Plants", onRowClick: () => {} };
      return (
        <DataTable<Plant>
          {...(props as unknown as Parameters<typeof DataTable<Plant>>[0])}
        />
      );
    }
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(() => render(<Unnamed />)).toThrow(
        /getRowLabel must be a function/,
      );
    } finally {
      quiet.mockRestore();
    }
  });

  it('scope "all" selects every filtered row on every page (client mode)', async () => {
    const all = helper.columns([
      selectionColumn<Plant>((p) => p.name, { scope: "all" }),
      helper.accessor("name", { header: "Name" }),
    ]);
    render(<Harness columns={all} pageSize={2} />);
    await userEvent.click(
      screen.getByRole("checkbox", { name: "Select all rows" }),
    );
    expect(screen.getByTestId("selected").textContent).toBe("p1,p2,p3,p4,p5");
  });

  it('scope "all" on a server-mode table is refused (it holds one page only)', () => {
    const all = helper.columns([
      selectionColumn<Plant>((p) => p.name, { scope: "all" }),
      helper.accessor("name", { header: "Name" }),
    ]);
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(() =>
        render(
          <Harness columns={all} processing={{ server: { rowCount: 120 } }} />,
        ),
      ).toThrow(/scope "all" needs processing "client"/);
    } finally {
      quiet.mockRestore();
    }
  });

  it("hideWhenSinglePage hides the pager only when one page holds every row", () => {
    const { unmount } = render(<Harness hidePager pageSize={10} />);
    expect(screen.queryByRole("navigation", { name: "Pagination" })).toBeNull();
    unmount();
    render(<Harness hidePager pageSize={2} />);
    expect(screen.getByRole("navigation", { name: "Pagination" })).toBeTruthy();
  });
});
