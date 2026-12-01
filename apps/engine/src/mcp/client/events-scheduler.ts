import type { PgBoss } from "pg-boss";
import type { ResolvedPrincipal } from "../../auth/index.ts";
import type { Db } from "../../db/index.ts";
import { runWorkflow } from "../../execution/index.ts";
import { errorFields, logger } from "../../logging/index.ts";
import { enqueueDueMcpTaskPolls } from "../../queue/index.ts";
import { can } from "../../rbac/index.ts";
import {
  dueEventBindingsForSystemSweep,
  eventBindingRole,
  pruneSeenMcpEvents,
} from "../persistence/events.ts";
import { pollExternalMcpEventBinding } from "./events-runner.ts";

async function principalForBinding(
  db: Db,
  binding: { tenant_id: string; actor_id: string; actor_type: string },
): Promise<ResolvedPrincipal> {
  const account = binding.actor_type === "system_account";
  const role = await eventBindingRole(db, binding);
  if (role === null) throw new Error("external_mcp_event_actor_missing");
  return {
    id: binding.actor_id,
    tenant_id: binding.tenant_id,
    kind: account ? "system_account" : "user",
    provider: "external_mcp_event",
    roles: role ? [role] : [],
  };
}

export async function runExternalMcpEvents(db: Db, boss: PgBoss): Promise<void> {
  await enqueueDueMcpTaskPolls(db, boss);

  await pruneSeenMcpEvents(db);
  for (const { id: binding_id, tenant_id } of await dueEventBindingsForSystemSweep(db)) {
    try {
      await pollExternalMcpEventBinding({
        db,
        binding_id,
        tenant_id,
        authorize: async (binding) => {
          const principal = await principalForBinding(db, binding);
          const connector = await can(db, {
            tenant_id: binding.tenant_id,
            principal,
            permission: "connector:read",
            resource: { type: "connector", id: binding.connector_id },
          });
          if (!connector.allow) throw new Error("external_mcp_event_connector_denied");
          const workflow = await can(db, {
            tenant_id: binding.tenant_id,
            principal,
            permission: "workflow:run",
            resource: { type: "workflow", id: binding.workflow_id },
          });
          if (!workflow.allow) throw new Error("external_mcp_event_workflow_denied");
        },
        trigger: async (event, binding) => {
          const principal = await principalForBinding(db, binding);
          const outcome = await runWorkflow(
            {
              principal,
              workflow_id: binding.workflow_id,
              execution_environment: "prod",
              request_source: "mcp",
              input: {
                event: {
                  eventId: event.eventId,
                  name: event.name,
                  timestamp: event.timestamp,
                  data: event.data,
                },
                external_mcp_event_binding_id: binding.id,
              },

              idempotency_key: `external-mcp-event:${binding.id}:${event.eventId}`,
              authorization: { kind: "gate", via: "mcp", tool: "external_mcp_event" },
              dispatch: { mode: "enqueue", boss },
            },
            { db },
          );
          if (outcome.kind === "rejected" || outcome.kind === "enqueue_failed")
            throw new Error("external_mcp_event_admission_failed");
        },
      });
    } catch (error) {
      logger.warn({
        module: "mcp",
        action: "external_event_poll_failed",
        binding_id,
        ...errorFields(error),
      });
    }
  }
}
