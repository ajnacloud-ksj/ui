import { describe, expect, it, vi } from "vitest";

import { UNEXPECTED_ANSWER_MESSAGE } from "../shared/platform-request";
import {
  peopleApi,
  PeopleError,
  peopleErrorMessage,
  readPeople,
} from "./people-api";
import { PEOPLE_ERROR_CODES } from "./people-contract";

function fakeFetch(status: number, body: unknown) {
  return vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
    async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
      }),
  );
}

const ANA = { sub: "sub-ana", display_name: "Ana" };

describe("peopleApi", () => {
  it("reads the app's people from its own API, naming the app's tenant", async () => {
    const fetch = fakeFetch(200, { people: [ANA] });
    const api = peopleApi({ apiBase: "/api", tenant: "acme", fetch });
    expect(await api.people()).toEqual([ANA]);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("/api/v1/people");
    expect(init?.method).toBe("GET");
    expect(new Headers(init?.headers).get("X-Tenant-ID")).toBe("acme");
  });

  it("keeps the email only when the server gives it (members.read)", async () => {
    const fetch = fakeFetch(200, {
      people: [
        ANA,
        { sub: "sub-ben", display_name: "Ben", email: "ben@example.test" },
      ],
    });
    const people = await peopleApi({
      apiBase: "",
      tenant: "acme",
      fetch,
    }).people();
    expect(people).toEqual([
      ANA,
      { sub: "sub-ben", display_name: "Ben", email: "ben@example.test" },
    ]);
    expect("email" in people[0]).toBe(false);
  });

  it.each(["", "   "])(
    "refuses to build without a tenant (%j), by name",
    (tenant) => {
      expect(() =>
        peopleApi({ apiBase: "", tenant, fetch: fakeFetch(200, {}) }),
      ).toThrow(PeopleError);
      try {
        peopleApi({ apiBase: "", tenant });
      } catch (error) {
        expect((error as PeopleError).code).toBe("tenant_missing");
      }
    },
  );

  it("passes 503 people_unavailable through as its own code", async () => {
    const api = peopleApi({
      apiBase: "",
      tenant: "acme",
      fetch: fakeFetch(503, { code: "people_unavailable" }),
    });
    await expect(api.people()).rejects.toMatchObject({
      code: "people_unavailable",
      status: 503,
    });
  });

  it("names a code outside the contract", async () => {
    const api = peopleApi({
      apiBase: "",
      tenant: "acme",
      fetch: fakeFetch(500, { code: "x9" }),
    });
    const error = await api.people().catch((e: unknown) => e);
    expect(error).toMatchObject({ raw: "x9" });
    expect(peopleErrorMessage(error)).toBe(UNEXPECTED_ANSWER_MESSAGE);
  });
});

describe("readPeople", () => {
  it("keeps pending only for an invitee (contract 8), and drops a false one", () => {
    expect(
      readPeople({
        people: [
          { sub: "s1", display_name: "ann.lee", pending: true },
          { sub: "s2", display_name: "Ben", pending: false },
        ],
      }),
    ).toEqual([
      { sub: "s1", display_name: "ann.lee", pending: true },
      { sub: "s2", display_name: "Ben" },
    ]);
  });

  it.each([
    [{}, "no people list"],
    [{ people: "x" }, "no people list"],
    [{ people: [{ display_name: "No sub" }] }, "a person outside the contract"],
    [
      { people: [{ sub: "", display_name: "Empty sub" }] },
      "a person outside the contract",
    ],
    [{ people: [{ sub: "s1" }] }, "a person outside the contract"],
    [
      { people: [{ sub: "s1", display_name: "A", email: 7 }] },
      "a person outside the contract",
    ],
    [
      { people: [{ sub: "s1", display_name: "A", pending: "yes" }] },
      "a person outside the contract",
    ],
  ])("refuses an answer outside the contract: %j", (body, raw) => {
    expect(() => readPeople(body)).toThrow(PeopleError);
    try {
      readPeople(body);
    } catch (error) {
      expect(error).toMatchObject({ code: "unexpected", raw });
    }
  });
});

it("has a sentence for every code", () => {
  for (const code of [
    ...PEOPLE_ERROR_CODES,
    "tenant_missing",
    "network",
    "csrf_missing",
  ] as const)
    expect(peopleErrorMessage(new PeopleError(code))).not.toBe(
      peopleErrorMessage(new PeopleError("unexpected")),
    );
});
