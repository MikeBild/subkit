import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { __resetOAuth2CacheForTests } from "../../../credentials/oauth2/client.ts";
import { connectorOauthStates, connectors } from "../../../db/schema/index.ts";
import {
  breakConnector,
  connectorId,
  getConnectorApi,
  getConnectorRow,
  mock,
  server,
  setupConnectorOauth,
} from "../../tests/connector-oauth-fixtures.ts";

setupConnectorOauth();

const start = () =>
  fetch(`${server.baseUrl}/v1/connectors/${connectorId}/oauth/start`, {
    method: "POST",
    headers: { authorization: `Bearer ${server.apiKey}` },
  });

async function issuedStates(): Promise<number> {
  const rows = await server.db
    .select({ state: connectorOauthStates.state })
    .from(connectorOauthStates)
    .where(eq(connectorOauthStates.connector_id, connectorId));
  return rows.length;
}

beforeEach(() => {
  __resetOAuth2CacheForTests();
  mock.setTokenError(null);
});

afterEach(() => mock.setTokenError(null));

describe("bug #1746: signing in again for an already flagged connector checks its OAuth client", () => {
  for (const code of ["deleted_client", "invalid_client", "unauthorized_client"]) {
    test(`${code}: no sign-in link, the connector names the rejected client`, async () => {
      await breakConnector();
      mock.setTokenError({
        status: 401,
        body: { error: code, error_description: "The OAuth client was deleted. secret-detail" },
      });
      const before = await issuedStates();
      const res = await start();
      expect(res.status).toBe(409);
      const body = (await res.json()) as { code?: string; message?: string; hint?: string };
      expect(body.code).toBe("oauth_client_rejected");
      expect(JSON.stringify(body)).not.toContain("secret-detail");
      expect(await issuedStates()).toBe(before);
      const row = await getConnectorRow();
      expect(row.needs_reauth).toBe(true);
      expect(row.auth_failed_reason).toBe(`oauth2_client_rejected:${code}`);
      expect((await getConnectorApi()).auth_failed_reason).toBe(`oauth2_client_rejected:${code}`);
    });
  }

  test("a valid client still gets the sign-in link", async () => {
    await breakConnector();
    mock.setTokenError({ status: 400, body: { error: "invalid_grant" } });
    const res = await start();
    expect(res.status).toBe(200);
    const body = (await res.json()) as { authorization_url: string };
    expect(body.authorization_url).toContain("/authorize");
    expect((await getConnectorRow()).auth_failed_reason).toBe("credential rejected");
  });

  test("a temporary failure of the check does not block the sign-in", async () => {
    await breakConnector();
    mock.setTokenError({ status: 503, body: { error: "temporarily_unavailable" } });
    const res = await start();
    expect(res.status).toBe(200);
    expect((await getConnectorRow()).auth_failed_reason).toBe("credential rejected");
  });

  test("a connector that is not flagged signs in without a check", async () => {
    await server.db
      .update(connectors)
      .set({ needs_reauth: false, auth_failed_at: null, auth_failed_reason: null })
      .where(eq(connectors.id, connectorId));
    mock.setTokenError({ status: 401, body: { error: "deleted_client" } });
    const res = await start();
    expect(res.status).toBe(200);
    expect((await getConnectorRow()).needs_reauth).toBe(false);
  });
});
