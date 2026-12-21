import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import { Sidebar } from "@/components/sidebar";

import { BuildInfo } from ".";
import { readBuildEnv } from "./build-env";

// Vitest fixes import.meta.env when it transforms a module, so the env read is mocked here.
vi.mock("./build-env", () => ({
  readBuildEnv: vi.fn(() => ({ commit: null, ref: null, time: null })),
}));

const UI_SHA = "0123456789abcdef0123456789abcdef01234567";
const API_SHA = "fedcba9876543210fedcba9876543210fedcba98";
const MISMATCH = "The UI and the API run different commits.";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("renders nothing when the commit is unknown", () => {
  const { container } = render(<BuildInfo commit={null} gitRef="main" />);
  expect(container.innerHTML).toBe("");
});

it("renders nothing when the build variables are unset", () => {
  const { container } = render(<BuildInfo />);
  expect(container.innerHTML).toBe("");
});

it("reads the VITE_AJNA_BUILD_* variables by default, and props override them", () => {
  vi.mocked(readBuildEnv).mockReturnValue({
    commit: `${UI_SHA}-dirty`,
    ref: "main",
    time: null,
  });
  const { rerender } = render(<BuildInfo />);
  expect(screen.getByText("main · 0123456-dirty")).toBeTruthy();
  rerender(<BuildInfo gitRef={null} />);
  expect(screen.getByText("0123456-dirty")).toBeTruthy();
  rerender(<BuildInfo commit={null} />);
  expect(screen.queryByText(/0123456/)).toBeNull();
});

it("shows the ref and short commit from props, without a trigger", () => {
  render(<BuildInfo commit={UI_SHA} gitRef="develop" />);
  expect(screen.getByText("develop · 0123456")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});

it("works inside Sidebar.Footer", () => {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
  render(
    <Sidebar.Provider>
      <Sidebar>
        <Sidebar.Footer>
          <BuildInfo commit={UI_SHA} gitRef="main" />
        </Sidebar.Footer>
      </Sidebar>
    </Sidebar.Provider>,
  );
  const label = screen.getByText("main · 0123456");
  expect(label.closest('[data-sidebar="footer"]')).not.toBeNull();
});

it("opens the UI and API builds and flags a mismatch", async () => {
  const fetchApiBuild = vi.fn().mockResolvedValue({
    commit: API_SHA,
    ref: "main",
    built_at: "2026-12-20T09:00:00Z",
    sdk: "1.4.0",
  });
  render(
    <BuildInfo
      commit={UI_SHA}
      gitRef="main"
      time="2026-12-21T10:00:00Z"
      fetchApiBuild={fetchApiBuild}
    />,
  );
  await userEvent.click(screen.getByRole("button", { name: "main · 0123456" }));
  const popup = await screen.findByRole("dialog", { name: "Build" });
  expect(await screen.findByText("main · fedcba9")).toBeTruthy();
  expect(popup.textContent).toContain("2026-12-21T10:00:00Z");
  expect(popup.textContent).toContain("2026-12-20T09:00:00Z");
  expect(popup.textContent).toContain("1.4.0");
  expect(screen.getByText(MISMATCH)).toBeTruthy();
  expect(fetchApiBuild).toHaveBeenCalledTimes(1);
});

it("does not flag a mismatch when the commits match", async () => {
  const fetchApiBuild = vi
    .fn()
    .mockResolvedValue({ commit: UI_SHA, ref: "main", built_at: null });
  render(
    <BuildInfo commit={UI_SHA} gitRef="main" fetchApiBuild={fetchApiBuild} />,
  );
  await userEvent.click(screen.getByRole("button", { name: "main · 0123456" }));
  const popup = await screen.findByRole("dialog", { name: "Build" });
  await waitFor(() =>
    expect(popup.querySelectorAll("[data-build-label]")).toHaveLength(2),
  );
  expect(screen.queryByText(MISMATCH)).toBeNull();
});

it("says the API build is unavailable when the fetcher fails", async () => {
  const fetchApiBuild = vi.fn().mockRejectedValue(new Error("401"));
  render(
    <BuildInfo commit={UI_SHA} gitRef="main" fetchApiBuild={fetchApiBuild} />,
  );
  await userEvent.click(screen.getByRole("button", { name: "main · 0123456" }));
  expect(await screen.findByText("Unavailable")).toBeTruthy();
  expect(screen.queryByText(MISMATCH)).toBeNull();
});
