import { and, eq, sql } from "drizzle-orm";
import { type Executor, llmConnections, withTenantScope } from "../../db/index.ts";
import { RuntimeSecretInUseError } from "../contracts.ts";

export async function assertAiConnectionKeyUnused(
  db: Executor,
  name: string,
  version: number,
): Promise<void> {
  const match =
    /^tenants\.([a-f0-9-]{36})\.settings\.llm\.connections\.([a-f0-9-]{36})\.(api_key|ca_secret|client_cert_secret|client_key_secret)$/.exec(
      name,
    );
  if (!match) return;
  const [, tenantId, connectionId, key] = match;
  if (!tenantId || !connectionId || !key) return;
  const [connection] = await withTenantScope(db, tenantId, async (tx) =>
    tx
      .select({ id: llmConnections.id })
      .from(llmConnections)
      .where(
        and(
          eq(llmConnections.tenant_id, tenantId),
          eq(llmConnections.id, connectionId),
          key === "api_key"
            ? and(eq(llmConnections.secret_name, name), eq(llmConnections.secret_version, version))
            : sql`${llmConnections.transport} @> ${JSON.stringify({ [key]: { name, version } })}::jsonb`,
        ),
      )
      .limit(1),
  );
  if (connection) throw new RuntimeSecretInUseError("This key is in use by an AI connection.");
}

export async function updateWorkspaceConnectionSecretVersion(
  db: Executor,
  tenantId: string,
  name: string,
  version: number,
) {
  await withTenantScope(db, tenantId, (tx) =>
    tx
      .update(llmConnections)
      .set({ secret_version: version })
      .where(and(eq(llmConnections.tenant_id, tenantId), eq(llmConnections.secret_name, name))),
  );
}
