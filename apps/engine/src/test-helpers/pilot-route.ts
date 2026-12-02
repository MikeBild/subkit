import type { AiConnectionKind } from "@shared/llm-providers.ts";
import { eq } from "drizzle-orm";
import type { Executor } from "../db/index.ts";
import { tenants } from "../db/schema/index.ts";
import { createAiConnection } from "../llm/persistence/connections.ts";
import { replaceAiRoleRoute } from "../llm/persistence/role-routes.ts";

export async function seedPilotRoute(
  db: Executor,
  tenantId: string,
  input: { kind: AiConnectionKind; model: string; api_key?: string; base_url?: string },
) {
  await db.update(tenants).set({ is_operator: true }).where(eq(tenants.id, tenantId));
  const actor = { tenant_id: tenantId, actor_type: "system" as const, actor_id: null };
  const connection = await createAiConnection(db, actor, {
    name: `Pilot ${input.model}`,
    kind: input.kind,
    api_key: input.api_key,
    base_url: input.base_url,
  });
  if (!connection) throw new Error("pilot connection fixture failed");
  const saved = await replaceAiRoleRoute(db, actor, "pilot", [
    { connection_id: connection.id, model: input.model },
  ]);
  if (saved === "missing_connection" || saved === "policy_refused")
    throw new Error(`pilot role fixture failed: ${saved}`);
  return connection;
}
