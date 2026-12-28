import { describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { flagConnectorAuthFailure } from "../connectors/reauth.ts";
import { getConnector, updateConnector } from "../connectors/service.ts";
import { connectors } from "../db/schema/index.ts";
import { adminPrincipal } from "../test-helpers/principals.ts";
import { buildAttention, invalidateAttention } from "./attention.ts";
import { tenant_id, testDb, useAttentionTenant } from "./attention-fixtures.ts";

useAttentionTenant();

async function entriesFor(connectorId: string) {
  invalidateAttention();
  const attention = await buildAttention(testDb.db, adminPrincipal(tenant_id));
  return attention.items.filter((entry) => entry.subject?.id === connectorId);
}

async function seedRejectedClient(slug: string): Promise<string> {
  const [row] = await testDb.db
    .insert(connectors)
    .values({
      tenant_id,
      slug,
      display_name: `Rejected ${slug}`,
      driver: "http",
      environment: "dev",
      auth_type: "oauth2",
      base_url: "https://example.test",
      config: {
        oauth: {
          issuer_url: "https://idp.example.test",
          client_id: "deleted-client",
          client_secret: "deleted-secret",
          scope: "read",
        },
      },
    })
    .returning();
  if (!row) throw new Error("seed connector failed");
  const connector = await getConnector(tenant_id, row.id, testDb.db);
  if (!connector) throw new Error("connector not readable");
  await flagConnectorAuthFailure(testDb.db, connector, {
    reason: "oauth2_client_rejected:deleted_client",
  });
  return row.id;
}

describe("bug #1746: a connector whose OAuth client was rejected", () => {
  test("the inbox names the rejected client and leads to the connector, not to signing in", async () => {
    const id = await seedRejectedClient("client-rejected-inbox");
    const [entry] = await entriesFor(id);
    expect(entry?.reason).toBe("oauth_client_rejected");
    expect(entry?.actions[0]).toMatchObject({
      verb: "open",
      href: `/cockpit/connectors/${id}`,
      permission: "connector:write",
    });
  });

  test("an expired refresh token keeps the sign-in action", async () => {
    const id = await seedRejectedClient("refresh-token-rejected-inbox");
    await testDb.db
      .update(connectors)
      .set({ auth_failed_reason: "oauth2 refresh token rejected by the IdP" })
      .where(eq(connectors.id, id));
    const [entry] = await entriesFor(id);
    expect(entry?.reason).toBe("needs_reauth");
    expect(entry?.actions[0]?.verb).toBe("reauth");
  });

  test("storing a new client ID and secret offers the normal sign-in again", async () => {
    const id = await seedRejectedClient("client-rejected-replaced");
    await updateConnector(
      tenant_id,
      id,
      {
        config: {
          oauth: {
            issuer_url: "https://idp.example.test",
            client_id: "new-client",
            client_secret: "new-secret",
            scope: "read",
          },
        },
      },
      null,
      testDb.db,
    );
    const [row] = await testDb.db.select().from(connectors).where(eq(connectors.id, id));
    expect(row?.needs_reauth).toBe(true);
    expect(row?.auth_failed_reason).toBe("oauth client replaced — sign in again");
    const [entry] = await entriesFor(id);
    expect(entry?.reason).toBe("needs_reauth");
    expect(entry?.actions[0]?.verb).toBe("reauth");
  });

  test("saving the connector without a new client keeps the rejected-client cause", async () => {
    const id = await seedRejectedClient("client-rejected-unchanged");
    await updateConnector(
      tenant_id,
      id,
      {
        config: {
          oauth: {
            issuer_url: "https://idp.example.test",
            client_id: "deleted-client",
            client_secret: "deleted-secret",
            scope: "read",
          },
        },
      },
      null,
      testDb.db,
    );
    const [row] = await testDb.db.select().from(connectors).where(eq(connectors.id, id));
    expect(row?.auth_failed_reason).toBe("oauth2_client_rejected:deleted_client");
  });
});
