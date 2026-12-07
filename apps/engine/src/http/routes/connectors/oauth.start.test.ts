import { describe, expect, test } from "bun:test";
import { connectors } from "../../../db/schema/index.ts";
import {
  cockpitSession,
  connectorId,
  getStateRow,
  server,
  setupConnectorOauth,
} from "../../tests/connector-oauth-fixtures.ts";

setupConnectorOauth();

describe("POST /v1/connectors/{id}/oauth/start records where the flow began", () => {
  async function originOf(state: string): Promise<string | null | undefined> {
    return (await getStateRow(state))?.origin;
  }

  test("an API key is a terminal flow", async () => {
    const res = await fetch(`${server.baseUrl}/v1/connectors/${connectorId}/oauth/start`, {
      method: "POST",
      headers: { authorization: `Bearer ${server.apiKey}` },
    });
    expect(res.status).toBe(200);
    const { state } = (await res.json()) as { state: string };
    expect(await originOf(state)).toBe("cli");
  });

  test("the Cockpit's own request under a live session is a Cockpit flow", async () => {
    const { headers } = await cockpitSession();
    const res = await fetch(`${server.baseUrl}/v1/connectors/${connectorId}/oauth/start`, {
      method: "POST",
      headers,
    });
    expect(res.status).toBe(200);
    const { state } = (await res.json()) as { state: string };
    expect(await originOf(state)).toBe("cockpit");
  });

  test("claiming to be the Cockpit with an API key is still a terminal flow", async () => {
    const res = await fetch(`${server.baseUrl}/v1/connectors/${connectorId}/oauth/start`, {
      method: "POST",
      headers: { authorization: `Bearer ${server.apiKey}`, "x-subkit-client": "cockpit" },
    });
    expect(res.status).toBe(200);
    const { state } = (await res.json()) as { state: string };
    expect(await originOf(state)).toBe("cli");
  });
});

describe("POST /v1/connectors/{id}/oauth/start refuses a confidential client without a secret", () => {
  test("no state is issued and the error names the missing secret", async () => {
    const [row] = await server.db
      .insert(connectors)
      .values({
        tenant_id: server.tenantId,
        slug: "mock-oauth-no-secret",
        display_name: "Mock OAuth without secret",
        driver: "http",
        environment: "dev",
        auth_type: "oauth2",
        base_url: "https://mock-oauth.test",
        config: {
          oauth: {
            issuer_url: "https://accounts.example.test",
            authorization_endpoint: "https://accounts.example.test/authorize",
            token_endpoint: "https://accounts.example.test/token",
            client_id: "public-id-only",
            scope: "read",
            use_pkce: false,
          },
        },
      })
      .returning();
    if (!row) throw new Error("seed connector failed");
    const res = await fetch(`${server.baseUrl}/v1/connectors/${row.id}/oauth/start`, {
      method: "POST",
      headers: { authorization: `Bearer ${server.apiKey}` },
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { code?: string; error?: { code?: string } };
    expect(body.code ?? body.error?.code).toBe("oauth_client_secret_missing");
  });
});
