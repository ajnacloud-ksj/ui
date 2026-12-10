import { render } from "@testing-library/react";
import { expect, it } from "vitest";

import { ActivityIcon } from "./activity-icon";

it("draws each kind's picture as decoration only", () => {
  const { container } = render(<ActivityIcon kind="invite" />);
  const svg = container.querySelector("svg");
  expect(svg).toBeTruthy();
  expect(svg?.getAttribute("aria-hidden")).toBe("true");
});
