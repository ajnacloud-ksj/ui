import { describe, expect, it, vi } from "vitest";

import {
  orgSettingsApi,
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
  it("saves only the changes with the expected version and a reason", async () => {
    const fetch = routes({
      "/api/v1/scopes/org%3Aacme/settings": [200, SETTINGS],
    });
    const api = orgSettingsApi({ apiBase: "/api", fetch, csrf: () => "c1" });
    await api.save("org:acme", { display_name: "Acme Ltd" }, 4, "rename");
    const [url, init] = fetch.mock.calls[0] as Call;
    expect([init?.method, url, init?.body]).toEqual([
      "PUT",
      "/api/v1/scopes/org%3Aacme/settings",
      JSON.stringify({
        changes: { display_name: "Acme Ltd" },
        expected_version: 4,
        reason: "rename",
      }),
    ]);
  });

  it("uploads a logo: asks for the address, puts the file there without credentials, gives the public address", async () => {
    const fetch = routes({
      "/v1/scopes/org%3Aacme/settings/logo-upload": [
        200,
        {
          upload_url: "https://files.example.test/up",
          public_url: "https://files.example.test/logo.png",
          expires_in: 300,
          max_bytes: 262144,
          allowed_types: ["image/png"],
        },
      ],
      "https://files.example.test/up": [200, {}],
    });
    const api = orgSettingsApi({ apiBase: "", fetch, csrf: () => "c1" });
    const file = new File(["png"], "logo.png", { type: "image/png" });
    expect(await api.uploadLogo("org:acme", file)).toBe(
      "https://files.example.test/logo.png",
    );
    const [first, second] = fetch.mock.calls as Call[];
    expect(first[1]?.body).toBe(
      JSON.stringify({ content_type: "image/png", size: 3 }),
    );
    expect(second[1]).toMatchObject({ method: "PUT", credentials: "omit" });
  });

  it("names the refused field of invalid_value, and a refused logo", async () => {
    const api = orgSettingsApi({
      apiBase: "",
      fetch: routes({
        "/v1/scopes/org%3Aacme/settings": [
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
    const api = orgSettingsApi({ apiBase: "", fetch, csrf: () => null });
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
