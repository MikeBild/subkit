import { describe, expect, test } from "bun:test";
import {
  type ConnectorEditDraft,
  type ConnectorEditPrior,
  connectorCreateBody,
  connectorEditPlan,
  connectorEditProblem,
  EMPTY_OAUTH_CLIENT,
  EMPTY_SIGNED_JWT,
  editOAuthFieldsOf,
  mcpClientCredential,
  mcpClientIdOf,
  mcpClientProblem,
  oauthClientOf,
  offersMcpClientId,
} from "./create-connector-model";

const withClientId = (clientId: string) => ({ ...EMPTY_OAUTH_CLIENT, clientId });

const createMcp = (overrides: Partial<Parameters<typeof connectorCreateBody>[0]> = {}) =>
  connectorCreateBody({
    target: "mcp",
    signIn: "account",
    name: "Tracker",
    slug: "tracker",
    address: "https://mcp.example.com/mcp",
    ...overrides,
  });

describe("an MCP connector with an entered client ID", () => {
  test("only MCP sign-in with an account offers the field", () => {
    expect(offersMcpClientId("mcp", "account")).toBe(true);
    expect(offersMcpClientId("mcp", "key")).toBe(false);
    expect(offersMcpClientId("mcp", "none")).toBe(false);
    expect(offersMcpClientId("web", "account")).toBe(false);
  });

  test("a new connector sends the client ID as one the operator entered", () => {
    expect(createMcp({ oauth: withClientId("  public-app  ") }).config).toEqual({
      mcp: {
        transport: "http",
        auth: { kind: "oauth2", client_id: "public-app", client_id_source: "operator" },
      },
    });
  });

  test("an empty or blank client ID leaves registration to the server", () => {
    expect(createMcp({ oauth: withClientId("") }).config).toBeUndefined();
    expect(createMcp({ oauth: withClientId("   ") }).config).toBeUndefined();
    expect(createMcp().config).toBeUndefined();
  });

  test("a local HTTPS server keeps its TLS settings next to the client ID", () => {
    const config = createMcp({
      address: "https://localhost:8443/mcp",
      oauth: withClientId("public-app"),
      tls: { caPem: "", skipVerify: true },
    }).config as { mcp: Record<string, unknown> };
    expect(config.mcp.transport).toBe("http");
    expect(config.mcp.auth).toEqual({
      kind: "oauth2",
      client_id: "public-app",
      client_id_source: "operator",
    });
    expect(config.mcp.tls).toBeDefined();
  });

  test("a key sign-in ignores a typed client ID", () => {
    expect(createMcp({ signIn: "key", oauth: withClientId("public-app") }).config).toBeUndefined();
  });

  test("a web connector still sends its client in the oauth block", () => {
    const config = connectorCreateBody({
      target: "web",
      signIn: "account",
      name: "Billing",
      slug: "billing",
      address: "https://api.example.com",
      oauth: { ...withClientId("web-app"), issuer: "https://accounts.example.com" },
    }).config as Record<string, unknown>;
    expect(config.mcp).toBeUndefined();
    expect(config.oauth).toMatchObject({ client_id: "web-app" });
  });

  test("only an operator-entered client ID is shown back", () => {
    const entered = {
      mcp: { auth: { kind: "oauth2", client_id: "a", client_id_source: "operator" } },
    };
    const registered = { mcp: { auth: { kind: "oauth2", client_id: "dynamic" } } };
    expect(mcpClientIdOf(entered)).toBe("a");
    expect(mcpClientIdOf(registered)).toBe("");
    expect(mcpClientIdOf(null)).toBe("");
    expect(mcpClientIdOf({ mcp: "broken" })).toBe("");
    expect(editOAuthFieldsOf("mcp", entered).clientId).toBe("a");
    expect(editOAuthFieldsOf("mcp", registered).clientId).toBe("");
    expect(oauthClientOf(entered).clientId).toBe("");
  });
});

const MCP_PRIOR: ConnectorEditPrior = {
  driver: "mcp",
  authType: "oauth2",
  name: "Tracker",
  address: "https://mcp.example.com/mcp",
  config: {
    mcp: {
      transport: "http",
      trusted_tools: ["search"],
      auth: { kind: "oauth2", scope: "read", issuer: "https://auth.example.com" },
    },
    note: "kept",
  },
  headerNames: [],
};

function draftOf(overrides: Partial<ConnectorEditDraft> = {}): ConnectorEditDraft {
  return {
    name: "Tracker",
    address: "https://mcp.example.com/mcp",
    signIn: "account",
    secret: "",
    header: "",
    headerValues: {},
    oauth: EMPTY_OAUTH_CLIENT,
    signedJwt: EMPTY_SIGNED_JWT,
    ...overrides,
  };
}

describe("editing the client ID of an MCP connector", () => {
  test("entering one keeps every other setting of the connector", () => {
    const plan = connectorEditPlan(MCP_PRIOR, draftOf({ oauth: withClientId(" public-app ") }));
    expect(plan.patch.config).toEqual({
      mcp: {
        transport: "http",
        trusted_tools: ["search"],
        auth: {
          kind: "oauth2",
          scope: "read",
          issuer: "https://auth.example.com",
          client_id: "public-app",
          client_id_source: "operator",
        },
      },
      note: "kept",
    });
    expect(plan.startSignIn).toBe(false);
    expect(plan.patch.auth_type).toBeUndefined();
  });

  test("renaming a connector with a client from elsewhere leaves its sign-in alone", () => {
    const prior: ConnectorEditPrior = {
      ...MCP_PRIOR,
      config: {
        oauth: { client_id: "template-client", issuer_url: "https://auth.example.com" },
        mcp: { transport: "http", auth: { kind: "oauth2", client_id: "dynamic" } },
      },
    };
    const draft = draftOf({
      name: "Tracker v2",
      oauth: editOAuthFieldsOf(prior.driver, prior.config),
    });
    expect(draft.oauth.clientId).toBe("");
    expect(connectorEditPlan(prior, draft).patch).toEqual({ name: "Tracker v2" });
  });

  test("a web connector still loads its full OAuth client for editing", () => {
    const config = { oauth: { client_id: "web-app", issuer_url: "https://accounts.example.com" } };
    expect(editOAuthFieldsOf("http", config)).toMatchObject({
      clientId: "web-app",
      issuer: "https://accounts.example.com",
    });
  });

  test("an unchanged client ID sends no config", () => {
    const prior = {
      ...MCP_PRIOR,
      config: {
        mcp: { auth: { kind: "oauth2", client_id: "public-app", client_id_source: "operator" } },
      },
    };
    const plan = connectorEditPlan(prior, draftOf({ oauth: withClientId("public-app ") }));
    expect(plan.patch.config).toBeUndefined();
  });

  test("clearing it hands registration back to the server", () => {
    const prior = {
      ...MCP_PRIOR,
      config: {
        mcp: {
          transport: "http",
          auth: { kind: "oauth2", scope: "read", client_id: "a", client_id_source: "operator" },
        },
      },
    };
    const plan = connectorEditPlan(prior, draftOf({ oauth: withClientId("") }));
    expect(plan.patch.config).toEqual({
      mcp: { transport: "http", auth: { kind: "oauth2", scope: "read" } },
    });
  });

  test("a registered client is left alone while the field stays empty", () => {
    const prior = {
      ...MCP_PRIOR,
      config: { mcp: { transport: "http", auth: { kind: "oauth2", client_id: "dynamic" } } },
    };
    expect(connectorEditPlan(prior, draftOf()).patch.config).toBeUndefined();
  });

  test("switching from a key to an account takes the client ID along", () => {
    const prior: ConnectorEditPrior = {
      ...MCP_PRIOR,
      authType: "bearer",
      config: { mcp: { transport: "http", auth: { kind: "bearer" } } },
    };
    const plan = connectorEditPlan(prior, draftOf({ oauth: withClientId("public-app") }));
    expect(plan.startSignIn).toBe(true);
    expect(plan.patch.auth_type).toBe("oauth2");
    expect(plan.patch.config).toEqual({
      mcp: {
        transport: "http",
        auth: { kind: "oauth2", client_id: "public-app", client_id_source: "operator" },
      },
    });
  });

  test("switching to an account without a client ID only changes the sign-in kind", () => {
    const prior: ConnectorEditPrior = {
      ...MCP_PRIOR,
      authType: "bearer",
      config: { mcp: { transport: "http", auth: { kind: "bearer" } } },
    };
    const plan = connectorEditPlan(prior, draftOf());
    expect(plan.patch).toEqual({ name: "Tracker", auth_type: "oauth2" });
    expect(plan.startSignIn).toBe(true);
  });

  test("the client ID stays optional", () => {
    expect(connectorEditProblem(MCP_PRIOR, draftOf(), "https://x/cb")).toBeNull();
    expect(
      connectorEditProblem(MCP_PRIOR, draftOf({ oauth: withClientId("a") }), "https://x/cb"),
    ).toBeNull();
  });
});

describe("an entered client secret for an MCP server", () => {
  const oauth = { ...EMPTY_OAUTH_CLIENT, clientId: " app ", clientSecret: " hidden " };

  test("goes into the encrypted credential and never into the configuration", () => {
    expect(mcpClientCredential("mcp", "account", oauth)).toEqual({
      mode: "oauth2_client",
      client_id: "app",
      client_secret: "hidden",
    });
    expect(JSON.stringify(createMcp({ oauth }))).not.toContain("hidden");
    const plan = connectorEditPlan(MCP_PRIOR, draftOf({ oauth }));
    expect(plan.credential).toMatchObject({ mode: "oauth2_client", client_secret: "hidden" });
    expect(JSON.stringify(plan.patch)).not.toContain("hidden");
  });

  test("is only sent for an MCP account sign-in and only with its client ID", () => {
    expect(mcpClientCredential("mcp", "key", oauth)).toBeNull();
    expect(mcpClientCredential("web", "account", oauth)).toBeNull();
    const alone = { ...oauth, clientId: "" };
    expect(mcpClientCredential("mcp", "account", alone)).toBeNull();
    expect(mcpClientProblem("mcp", "account", alone)).toBe("create.connector.mcpClientIdMissing");
    expect(mcpClientProblem("mcp", "account", oauth)).toBeNull();
  });
});
