import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CustomDomainCard } from "./custom-domain-card";
import { DNS_NOTE } from "./domain-status";
import type { DomainsApi } from "./domains-api";
import { DomainsError } from "./domains-api";
import type { DomainRow } from "./domains-contract";

function row(over: Partial<DomainRow> = {}): DomainRow {
  return {
    id: "dom_1",
    domain: "app.example.com",
    domain_unicode: "app.example.com",
    kind: "app",
    shape: "exact",
    status: "requested",
    status_code: "",
    dns_mode: "external",
    records: [],
    requested_role: "app_admin",
    requested_at: "2026-12-17T10:00:00Z",
    approved_at: "",
    active_at: "",
    checked_at: "",
    ...over,
  };
}

const RECORDS = [
  {
    type: "CNAME",
    name: "_x.app.example.com",
    value: "_y.acm-validations.aws",
    purpose: "validation",
  },
  {
    type: "CNAME",
    name: "app.example.com",
    value: "d1.cloudfront.net",
    purpose: "routing",
  },
];

function api(rows: DomainRow[], over: Partial<DomainsApi> = {}): DomainsApi {
  return {
    list: vi.fn(async () => rows),
    request: vi.fn(async (d) => row({ domain: d, domain_unicode: d })),
    ...over,
  };
}

afterEach(() => vi.useRealTimers());

/** Move the fake clock by `ms` inside act(), running the timers and the promises they start. */
async function flush(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe("CustomDomainCard", () => {
  it("offers the form to the app's admin when there is no name", async () => {
    const a = api([]);
    render(<CustomDomainCard api={a} canRequest />);
    const input = await screen.findByTestId("custom-domain-input");
    await userEvent.type(input, "app.example.com");
    await userEvent.click(screen.getByTestId("custom-domain-submit"));
    expect(a.request).toHaveBeenCalledWith("app.example.com");
    expect(
      (await screen.findByTestId("custom-domain-status")).textContent,
    ).toContain("Waiting for approval");
  });

  it("tells someone without the admin role who can ask", async () => {
    render(<CustomDomainCard api={api([])} canRequest={false} />);
    expect(await screen.findByTestId("custom-domain-admin-only")).toBeTruthy();
    expect(screen.queryByTestId("custom-domain-input")).toBeNull();
  });

  it("shows the exact records, a copy button for each, and the DNS-only note", async () => {
    render(
      <CustomDomainCard
        api={api([row({ status: "waiting_dns", records: RECORDS })])}
        canRequest
      />,
    );
    expect(
      (await screen.findByTestId("custom-domain-status")).textContent,
    ).toContain("Add the DNS records");
    expect(
      screen.getByTestId("custom-domain-record-validation").textContent,
    ).toContain("_y.acm-validations.aws");
    expect(
      screen.getByTestId("custom-domain-record-routing").textContent,
    ).toContain("d1.cloudfront.net");
    expect(screen.getByText(DNS_NOTE)).toBeTruthy();
    expect(
      screen.getAllByRole("button", { name: /copy the (name|value)/i }),
    ).toHaveLength(4);
    expect(screen.queryByTestId("custom-domain-input")).toBeNull();
  });

  it("says Live, and drops the setup note, once the name serves", async () => {
    render(
      <CustomDomainCard
        api={api([row({ status: "active", records: RECORDS })])}
        canRequest
      />,
    );
    expect(
      (await screen.findByTestId("custom-domain-status")).textContent,
    ).toContain("Live");
    expect(screen.queryByText(DNS_NOTE)).toBeNull();
  });

  it("names a failure in plain words with its code and what to do", async () => {
    render(
      <CustomDomainCard
        api={api([
          row({ status: "failed", status_code: "validation_timed_out" }),
        ])}
        canRequest
      />,
    );
    expect(
      (await screen.findByTestId("custom-domain-status")).textContent,
    ).toContain("Needs attention");
    const sentence = screen.getByTestId("custom-domain-sentence");
    expect(sentence.textContent).toMatch(/DNS only/);
    expect(sentence.textContent).not.toMatch(/validation_timed_out/);
    const reference = screen.getByTestId("custom-domain-reference");
    expect(reference.getAttribute("data-code")).toBe("validation_timed_out");
  });

  it("offers the form again after a refused name, and shows that it was refused", async () => {
    render(
      <CustomDomainCard api={api([row({ status: "refused" })])} canRequest />,
    );
    expect(
      (await screen.findByTestId("custom-domain-status")).textContent,
    ).toContain("Refused");
    expect(screen.getByTestId("custom-domain-input")).toBeTruthy();
  });

  it("shows a refusal's own sentence", async () => {
    const a = api([], {
      request: vi.fn(async () => {
        throw new DomainsError("domain_not_available", 409);
      }),
    });
    render(<CustomDomainCard api={a} canRequest />);
    await userEvent.type(
      await screen.findByTestId("custom-domain-input"),
      "taken.example.com",
    );
    await userEvent.click(screen.getByTestId("custom-domain-submit"));
    expect(
      (await screen.findByTestId("custom-domain-error")).textContent,
    ).toMatch(/not available/);
  });

  it("reads a moving row again, and stops once it settles", async () => {
    // Pure fake timers, advanced by hand: no wall-clock wait anywhere (CI-safe).
    vi.useFakeTimers();
    const list = vi
      .fn()
      .mockResolvedValueOnce([row({ status: "waiting_dns", records: RECORDS })])
      .mockResolvedValue([row({ status: "active", records: RECORDS })]);
    render(
      <CustomDomainCard api={api([], { list })} canRequest refreshMs={1000} />,
    );
    await flush(0); // the first read resolves
    expect(screen.getByTestId("custom-domain-status").textContent).toContain(
      "Add the DNS records",
    );
    expect(list).toHaveBeenCalledTimes(1);
    await flush(1000); // one poll: the second read resolves
    expect(list).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("custom-domain-status").textContent).toContain(
      "Live",
    );
    await flush(5000); // settled: no more reads
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("reads once when the host builds the api inline on every render", async () => {
    const list = vi.fn(async () => [] as DomainRow[]);
    function Host() {
      const [n, setN] = useState(0);
      return (
        <>
          <button onClick={() => setN(n + 1)}>render again</button>
          <CustomDomainCard api={{ list, request: vi.fn() }} canRequest />
        </>
      );
    }
    render(<Host />);
    await screen.findByTestId("custom-domain-input");
    await userEvent.click(screen.getByText("render again"));
    await userEvent.click(screen.getByText("render again"));
    await new Promise((r) => setTimeout(r, 50));
    expect(list).toHaveBeenCalledTimes(1);
  });

  it("stops reading when the card is gone", async () => {
    vi.useFakeTimers();
    const list = vi.fn(async () => [
      row({ status: "waiting_dns", records: RECORDS }),
    ]);
    const { unmount } = render(
      <CustomDomainCard api={api([], { list })} canRequest refreshMs={1000} />,
    );
    await flush(0);
    expect(screen.getByTestId("custom-domain-status")).toBeTruthy();
    await flush(1000); // still moving: it polls while shown
    expect(list).toHaveBeenCalledTimes(2);
    unmount();
    await flush(5000);
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("keeps a refusal's code out of the sentence, on a reference line", async () => {
    const a = api([], {
      request: vi.fn(async () => {
        throw new DomainsError("domain_not_available", 409);
      }),
    });
    render(<CustomDomainCard api={a} canRequest />);
    await userEvent.type(
      await screen.findByTestId("custom-domain-input"),
      "taken.example.com",
    );
    await userEvent.click(screen.getByTestId("custom-domain-submit"));
    const banner = await screen.findByTestId("custom-domain-error");
    expect(banner.getAttribute("data-code")).toBe("domain_not_available");
  });

  it("announces a status change politely", async () => {
    render(<CustomDomainCard api={api([row()])} canRequest />);
    expect(
      (await screen.findByTestId("custom-domain-state")).getAttribute(
        "aria-live",
      ),
    ).toBe("polite");
  });

  it("stops reading once the session has ended (no polling with a dead session)", async () => {
    vi.useFakeTimers();
    const ended = new DomainsError(
      "person_session_required",
      401,
      null,
      "refused",
    );
    const list = vi
      .fn()
      .mockResolvedValueOnce([row({ status: "waiting_dns", records: RECORDS })])
      .mockRejectedValue(ended);
    render(
      <CustomDomainCard api={api([], { list })} canRequest refreshMs={1000} />,
    );
    await flush(0);
    await flush(1000); // the poll meets an ended session
    expect(screen.getByTestId("custom-domain-error").textContent).toMatch(
      /session ended/i,
    );
    expect(list).toHaveBeenCalledTimes(2);
    await flush(60_000);
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("keeps reading, slower, after a refresh that failed for a moment", async () => {
    vi.useFakeTimers();
    const blip = new DomainsError(
      "person_session_required",
      401,
      null,
      "failed",
    );
    const list = vi
      .fn()
      .mockResolvedValueOnce([row({ status: "waiting_dns", records: RECORDS })])
      .mockRejectedValueOnce(blip)
      .mockResolvedValue([row({ status: "active", records: RECORDS })]);
    render(
      <CustomDomainCard api={api([], { list })} canRequest refreshMs={1000} />,
    );
    await flush(0);
    await flush(1000); // the blip
    expect(list).toHaveBeenCalledTimes(2);
    await flush(1000); // backed off: not yet
    expect(list).toHaveBeenCalledTimes(2);
    await flush(1000); // 2 s after the blip: it reads again, and settles
    expect(list).toHaveBeenCalledTimes(3);
    expect(screen.getByTestId("custom-domain-status").textContent).toContain(
      "Live",
    );
  });

  it("gives up after a bounded number of failed reads", async () => {
    vi.useFakeTimers();
    const blip = new DomainsError("domain_relay_unreachable", 502);
    const list = vi
      .fn()
      .mockResolvedValueOnce([row({ status: "waiting_dns", records: RECORDS })])
      .mockRejectedValue(blip);
    render(
      <CustomDomainCard api={api([], { list })} canRequest refreshMs={1000} />,
    );
    await flush(0);
    for (let i = 0; i < 20; i++) await flush(600_000);
    const calls = list.mock.calls.length;
    expect(calls).toBeLessThanOrEqual(1 + 6);
    await flush(3_600_000);
    expect(list.mock.calls.length).toBe(calls);
  });

  it("keeps polling a row that stays in DNS, at the base interval", async () => {
    vi.useFakeTimers();
    const list = vi.fn(async () => [
      row({ status: "waiting_dns", records: RECORDS }),
    ]);
    render(
      <CustomDomainCard api={api([], { list })} canRequest refreshMs={1000} />,
    );
    await flush(0);
    expect(list).toHaveBeenCalledTimes(1);
    await flush(1000);
    await flush(1000);
    await flush(1000);
    expect(list).toHaveBeenCalledTimes(4);
  });
});
