/**
 * A person with a LIVE portal session can reach /auth/login with ?error=<code> (an app-level
 * refusal keeps the portal session: the coordinator's ruling). The host then shows this refusal
 * instead of routing them away: the named state, and a way on that they choose. Nothing
 * navigates on its own.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ContinueRefusal } from "./continue-refusal";

describe("ContinueRefusal (a live session with ?error=)", () => {
  it("shows the named state and does not navigate by itself", () => {
    const onBack = vi.fn();
    render(<ContinueRefusal error="NOT_A_MEMBER" onBack={onBack} />);
    expect(screen.getByRole("alert").textContent).toContain(
      "You don't have access to this app in this organisation. Ask your organisation admin.",
    );
    expect(onBack).not.toHaveBeenCalled();
  });

  it("goes back to the apps only when the person asks", async () => {
    const onBack = vi.fn();
    render(<ContinueRefusal error="MEMBERSHIP_SUSPENDED" onBack={onBack} />);
    await userEvent.click(
      screen.getByRole("button", { name: "Back to your apps" }),
    );
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("shows an unknown value as the generic state, never the value", () => {
    render(<ContinueRefusal error="unknown" onBack={vi.fn()} />);
    expect(screen.getByRole("alert").textContent).toContain(
      "Sign-in could not be completed. Start again from the app.",
    );
  });
});
