import { describe, expect, it, vi } from "vitest";

import {
  orgSettingsApi,
  type OrgSettingsApi,
  OrgSettingsError,
  orgSettingsErrorMessage,
} from "./settings-api";
import type { OrgSettings } from "./settings-contract";
import {
  changesOf,
  describeChanges,
  draftProblems,
  unknownSources,
} from "./settings-rules";

const SETTINGS: OrgSettings = {
  version: 4,
  values: {
    display_name: "Acme",
    primary_color: "#112233",
    logo_url: null,
    door_host: "acme.example.test",
    require_authenticator: false,
  },
  source: {
    display_name: "org",
    primary_color: "onboarding",
    logo_url: "default",
    door_host: "onboarding",
    require_authenticator: "default",
  },
};

type Call = [string, RequestInit | undefined];

function routes(answers: Record<string, [number, unknown]>) {
  return vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
    async (url) => {
      const [status, body] = answers[url] ?? [404, { code: "nope" }];
      return new Response(body === undefined ? null : JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
      });
    },
  );
}

describe("orgSettingsApi", () => {
  it("refuses to build without a known env, by name", () => {
    expect(() =>
      orgSettingsApi({ env: "qa" as unknown as "dev", apiBase: "" }),
    ).toThrow(/needs env "dev" or "prod"/);
  });

  it("reads the activity, and the older page with the cursor the platform gave", async () => {
    const fetch = routes({
      "/api/v1/scopes/org%3Aacme/audit?env=dev": [
        200,
        { entries: [], next: "c2" },
      ],
      "/api/v1/scopes/org%3Aacme/audit?cursor=c2&env=dev": [
        200,
        { entries: [] },
      ],
    });
    const api = orgSettingsApi({
      env: "dev",
      apiBase: "/api",
      fetch,
      csrf: () => "c1",
    });
    expect((await api.audit("org:acme")).next).toBe("c2");
    expect((await api.audit("org:acme", "c2")).next).toBeUndefined();
    expect(fetch.mock.calls.map((c) => c[0])).toEqual([
      "/api/v1/scopes/org%3Aacme/audit?env=dev",
      "/api/v1/scopes/org%3Aacme/audit?cursor=c2&env=dev",
    ]);
  });

  it("a settings read refused with scope_not_open names the org, never 'does not know'", async () => {
    const fetch = routes({
      "/api/v1/scopes/org%3Aacme/settings?env=dev": [
        403,
        {
          code: "scope_not_open",
          error: "This org or app does not exist, or you cannot open it.",
        },
      ],
    });
    const api = orgSettingsApi({
      env: "dev",
      apiBase: "/api",
      fetch,
      csrf: () => "c1",
    });
    const error = await api.settings("org:acme").catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "scope_not_open", status: 403 });
    expect(orgSettingsErrorMessage(error)).toBe(
      "This org does not exist, or you cannot open it.",
    );
  });

  it("saves only the changes with the expected version and a reason", async () => {
    const fetch = routes({
      "/api/v1/scopes/org%3Aacme/settings?env=dev": [200, SETTINGS],
    });
    const api = orgSettingsApi({
      env: "dev",
      apiBase: "/api",
      fetch,
      csrf: () => "c1",
    });
    await api.save("org:acme", { display_name: "Acme Ltd" }, 4, "rename");
    const [url, init] = fetch.mock.calls[0] as Call;
    expect([init?.method, url, init?.body]).toEqual([
      "PUT",
      "/api/v1/scopes/org%3Aacme/settings?env=dev",
      JSON.stringify({
        changes: { display_name: "Acme Ltd" },
        expected_version: 4,
        reason: "rename",
      }),
    ]);
  });

  it("sends the logo to the platform API as the body, with its type, and gets the saved logo", async () => {
    const fetch = routes({
      "/v1/scopes/org%3Aacme/settings/logo?env=dev": [
        200,
        { logo_url: "https://cdn.example.test/acme/logo.png", version: 5 },
      ],
    });
    const api = orgSettingsApi({
      env: "dev",
      apiBase: "",
      fetch,
      csrf: () => "c1",
    });
    const file = new File(["png"], "logo.png", { type: "image/png" });
    expect(await api.uploadLogo("org:acme", file)).toEqual({
      logo_url: "https://cdn.example.test/acme/logo.png",
      version: 5,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [, init] = fetch.mock.calls[0] as Call;
    expect(init?.method).toBe("PUT");
    expect(init?.body).toBe(file);
    expect(init?.credentials).toBe("same-origin");
    expect(init?.headers).toMatchObject({
      "Content-Type": "image/png",
      "X-Ajna-CSRF": "c1",
    });
  });

  const OUTAGE =
    "The settings are not available right now. Try again in a few minutes.";
  const NO_LOGOS = "Logos cannot be uploaded on this platform yet.";
  const CALLS = {
    me: [
      "/v1/scopes/org%3Aacme/me?env=dev",
      (api: OrgSettingsApi) => api.me("org:acme"),
    ],
    read: [
      "/v1/scopes/org%3Aacme/settings?env=dev",
      (api: OrgSettingsApi) => api.settings("org:acme"),
    ],
    save: [
      "/v1/scopes/org%3Aacme/settings?env=dev",
      (api: OrgSettingsApi) =>
        api.save("org:acme", { display_name: "Acme Ltd" }, 4),
    ],
    "logo PUT": [
      "/v1/scopes/org%3Aacme/settings/logo?env=dev",
      (api: OrgSettingsApi) =>
        api.uploadLogo(
          "org:acme",
          new File(["png"], "logo.png", { type: "image/png" }),
        ),
    ],
  } as const;
  const UNAVAILABLE = [
    ["membership_unavailable", OUTAGE],
    ["branding_unavailable", NO_LOGOS],
    ["logo_upload_unavailable", NO_LOGOS],
  ] as const;

  it.each(
    Object.keys(CALLS).flatMap((call) =>
      UNAVAILABLE.map(([code, text]) => [call, code, text] as const),
    ),
  )(
    "the %s knows the platform's 503 %s by name, never 'does not know'",
    async (call, code, text) => {
      const [url, run] = CALLS[call as keyof typeof CALLS];
      const api = orgSettingsApi({
        env: "dev",
        apiBase: "",
        fetch: routes({ [url]: [503, { code, error: "down" }] }),
        csrf: () => "c1",
      });
      const error = await run(api).catch((e: unknown) => e);
      expect(error).toMatchObject({ code, status: 503, raw: null });
      expect(orgSettingsErrorMessage(error)).toBe(text);
      expect(orgSettingsErrorMessage(error)).not.toContain("does not know");
    },
  );

  it("refuses an SVG by name before asking for an upload address", async () => {
    const fetch = routes({});
    const api = orgSettingsApi({
      env: "dev",
      apiBase: "",
      fetch,
      csrf: () => "c1",
    });
    const svg = new File(["<svg/>"], "logo.svg", { type: "image/svg+xml" });
    await expect(api.uploadLogo("org:acme", svg)).rejects.toMatchObject({
      code: "logo_type_refused",
      raw: "image/svg+xml",
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ["a type outside the allowed ones", "image/gif", 3, "logo_type_refused"],
    ["a file over the size", "image/png", 262_145, "logo_too_large"],
  ])("refuses %s before sending anything", async (_name, type, size, code) => {
    const fetch = routes({});
    const api = orgSettingsApi({
      env: "dev",
      apiBase: "",
      fetch,
      csrf: () => "c1",
    });
    const file = new File(["x".repeat(size)], "logo", { type });
    await expect(api.uploadLogo("org:acme", file)).rejects.toMatchObject({
      code,
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(
      orgSettingsErrorMessage(new OrgSettingsError(code as never)),
    ).toMatch(/\.$/);
  });

  it("names the refused field of invalid_value, and a refused logo", async () => {
    const api = orgSettingsApi({
      env: "dev",
      apiBase: "",
      fetch: routes({
        "/v1/scopes/org%3Aacme/settings?env=dev": [
          422,
          { code: "invalid_value", field: "primary_color" },
        ],
      }),
      csrf: () => "c1",
    });
    const error = await api
      .save("org:acme", { primary_color: "#zz" }, 4)
      .catch((e: unknown) => e);
    expect(error).toMatchObject({
      code: "invalid_value",
      field: "primary_color",
    });
    expect(orgSettingsErrorMessage(error)).toContain('"primary_color"');
    expect(
      orgSettingsErrorMessage(new OrgSettingsError("logo_rejected", 422)),
    ).toContain("did not accept this image");
  });

  it("refuses a write with no CSRF value and sends nothing", async () => {
    const fetch = routes({});
    const api = orgSettingsApi({
      env: "dev",
      apiBase: "",
      fetch,
      csrf: () => null,
    });
    await expect(
      api.save("org:acme", { display_name: "x" }, 1),
    ).rejects.toMatchObject({ code: "csrf_missing" });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("settings rules", () => {
  const draft = {
    display_name: "Acme",
    primary_color: "#112233",
    require_authenticator: false,
  };

  it("names an empty or long name and a bad colour", () => {
    expect(
      draftProblems({ ...draft, display_name: " ", primary_color: "red" }).map(
        (p) => p.field,
      ),
    ).toEqual(["display_name", "primary_color"]);
    expect(
      draftProblems({ ...draft, display_name: "x".repeat(81) }),
    ).toHaveLength(1);
    expect(draftProblems(draft)).toEqual([]);
  });

  it("sends only what changed", () => {
    expect(changesOf(SETTINGS, draft)).toEqual({});
    expect(
      changesOf(SETTINGS, {
        ...draft,
        display_name: " Acme Ltd ",
        require_authenticator: true,
      }),
    ).toEqual({ display_name: "Acme Ltd", require_authenticator: true });
  });

  it("names a field whose source is missing or outside the contract", () => {
    expect(unknownSources(SETTINGS)).toEqual([]);
    expect(
      unknownSources({
        ...SETTINGS,
        source: { ...SETTINGS.source, logo_url: "guess" as never },
      }),
    ).toEqual(["logo_url"]);
  });

  it("describes a change for the confirmation", () => {
    expect(describeChanges({ require_authenticator: true, logo_url: "" })).toBe(
      "every member must use an authenticator; the org logo is removed.",
    );
  });
});
