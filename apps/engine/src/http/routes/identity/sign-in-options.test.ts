import { describe, expect, test } from "bun:test";
import {
  planSignIn,
  type SignInFacts,
  type SignInProviderFact,
  shownClientName,
  signInPurpose,
} from "./sign-in-options.ts";

const ACCOUNT: SignInProviderFact = { id: "acme", protocol: "oidc", label: "Acme ID" };
const HARBOR: SignInProviderFact = { id: "harbor", protocol: "oidc", label: "Harbor" };
const API_KEY: SignInProviderFact = { id: "api-key", protocol: "api_key", label: "API key" };
const NO_LOCAL = { password: false, passkey: false };
const PASSWORDS = { password: true, passkey: false };
const PASSKEYS = { password: false, passkey: true };
const BOTH = { password: true, passkey: true };

function facts(overrides: Partial<SignInFacts>): SignInFacts {
  return {
    providers: [],
    local: NO_LOCAL,
    hosted: false,
    purpose: { kind: "default" },
    ...overrides,
  };
}

function offered(input: Partial<SignInFacts>) {
  return planSignIn(facts(input)).options.map((option) =>
    [option.kind, option.displayName ?? "", option.primary ? "primary" : "secondary"].join(":"),
  );
}

describe("which sign-in methods a deployment offers", () => {
  const matrix: [string, Partial<SignInFacts>, string[]][] = [
    ["self-hosted, local accounts only", { local: PASSWORDS }, ["password::primary"]],
    ["self-hosted, OIDC only", { providers: [ACCOUNT] }, ["oidc::primary"]],
    [
      "self-hosted, OIDC and local accounts",
      { providers: [ACCOUNT], local: BOTH },
      ["oidc::primary", "password::secondary"],
    ],
    [
      "self-hosted, two OIDC providers are named by their label",
      { providers: [ACCOUNT, HARBOR] },
      ["oidc:Acme ID:primary", "oidc:Harbor:secondary"],
    ],
    [
      "self-hosted, API key provider only",
      { providers: [API_KEY], local: null },
      ["api_key::primary"],
    ],
    [
      "self-hosted, local accounts and an API key provider",
      { providers: [API_KEY], local: PASSWORDS },
      ["password::primary", "api_key::secondary"],
    ],
    [
      "self-hosted, only passkeys exist",
      { providers: [ACCOUNT], local: PASSKEYS },
      ["oidc::primary", "passkey::secondary"],
    ],
    [
      "hosted cloud with local passwords: the hosted account only",
      { providers: [ACCOUNT], local: PASSWORDS, hosted: true },
      ["oidc::primary"],
    ],
    [
      "hosted cloud with registered passkeys: the hosted account only",
      { providers: [ACCOUNT], local: BOTH, hosted: true },
      ["oidc::primary"],
    ],
    [
      "hosted cloud with passkeys only: the hosted account only",
      { providers: [ACCOUNT], local: PASSKEYS, hosted: true },
      ["oidc::primary"],
    ],
    [
      "hosted cloud without an account provider offers nothing local",
      { local: BOTH, hosted: true },
      [],
    ],
    [
      "installed Cockpit app: only OIDC can renew it",
      {
        providers: [ACCOUNT, API_KEY],
        local: BOTH,
        purpose: { kind: "installation" },
      },
      ["oidc::primary"],
    ],
    ["nothing configured", { local: null }, []],
    ["database without any local credential", { local: NO_LOCAL }, []],
  ];

  for (const [scenario, input, expected] of matrix)
    test(scenario, () => expect(offered(input)).toEqual(expected));

  test("exactly one option is primary whenever something is offered", () => {
    for (const [, input, expected] of matrix) {
      const primaries = planSignIn(facts(input)).options.filter((option) => option.primary);
      expect(primaries).toHaveLength(expected.length > 0 ? 1 : 0);
    }
  });

  test("local methods use the fixed SubKit provider id", () => {
    const plan = planSignIn(facts({ local: PASSWORDS }));
    expect(plan.options[0]?.providerId).toBe("subkit");
  });

  test("the purpose is passed through to the page", () => {
    const purpose = { kind: "mcp_client" as const, clientName: "Claude" };
    expect(planSignIn(facts({ purpose })).purpose).toEqual(purpose);
  });
});

describe("why the person is signing in", () => {
  const base = {
    installationId: undefined,
    publicBaseUrl: "https://subkit.example",
    desktopConfirmPath: "/v1/identity/desktop-login/confirm",
  };

  test("an OAuth authorize request names its client", () => {
    expect(
      signInPurpose({
        ...base,
        redirectTo: "https://subkit.example/v1/oauth/authorize?client_id=abc&response_type=code",
      }),
    ).toEqual({ kind: "mcp_client", clientId: "abc" });
  });

  test("the desktop confirmation is the desktop app", () => {
    expect(
      signInPurpose({ ...base, redirectTo: "/v1/identity/desktop-login/confirm?request=x" }),
    ).toEqual({ kind: "desktop" });
  });

  test("an installation id wins over the return address", () => {
    expect(
      signInPurpose({
        ...base,
        installationId: "inst",
        redirectTo: "/v1/oauth/authorize?client_id=abc",
      }),
    ).toEqual({ kind: "installation" });
  });

  test("anything else is a plain sign-in", () => {
    expect(signInPurpose({ ...base, redirectTo: "/cockpit" })).toEqual({ kind: "default" });
    expect(signInPurpose({ ...base, redirectTo: "/v1/oauth/authorize" })).toEqual({
      kind: "default",
    });
    expect(signInPurpose({ ...base, redirectTo: null })).toEqual({ kind: "default" });
  });

  test("client names are trimmed, collapsed and shortened", () => {
    expect(shownClientName("  Claude \n Code ")).toBe("Claude Code");
    expect(shownClientName("   ")).toBeNull();
    expect(shownClientName(undefined)).toBeNull();
    expect(shownClientName("x".repeat(200))).toHaveLength(80);
  });
});
