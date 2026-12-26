import type { z } from "@hono/zod-openapi";
import { AuditAction, auditAwait, recordRuleDecision } from "../../audit/index.ts";
import { type CallConnectorMethod, callConnector } from "../../connectors/index.ts";
import {
  askBeforeWritingFor,
  graphqlApprovalOperation,
  resolveExternalPolicy,
  verifyExternalReceipt,
} from "../../identity/index.ts";
import { requestApproval } from "../../tools/index.ts";
import { IdParam } from "../common-schemas.ts";
import { ConnectorCallRequestSchema, ConnectorCallResponseSchema } from "../connector-schemas.ts";
import { defineOperation, reject } from "./index.ts";

type CallInput = { readonly id: string } & z.infer<typeof ConnectorCallRequestSchema>;
type CallBody = z.infer<typeof ConnectorCallResponseSchema>;

export const callConnectorOperation = defineOperation<CallInput, CallBody>({
  id: "connector.call",
  summary: "Invoke an HTTP/GraphQL endpoint against a persisted connector",
  permission: "connector:read",
  resource: { type: "connector", param: "id" },
  effect: "write",
  audit: AuditAction.CONNECTOR_INVOKED,
  async handler(scope, body) {
    const principal = scope.principal;
    if (!principal) return reject.unauthorized();
    const call = {
      driver_operation: graphqlApprovalOperation(body.body),
      connector_id: body.id,
      method: body.method ?? "GET",
      path: body.path ?? "/",
      task_id: principal.auth_source?.kind === "task_run" ? principal.auth_source.task_id : null,
    };
    const policy = await resolveExternalPolicy(scope.db, scope.tenant_id, call);
    const source = principal.auth_source?.kind;
    const external = source === "api_key" || source === "mcp_oauth" || source === "token_exchange";
    const egress = external
      ? await resolveExternalPolicy(scope.db, scope.tenant_id, { ...call, class: "egress" })
      : null;
    const supported = (rule: typeof policy) =>
      rule && (rule.area === "http" || rule.area === "graphql");
    const personalAsk =
      supported(policy) &&
      policy?.write &&
      (await askBeforeWritingFor(scope.db, { tenant_id: scope.tenant_id, principal }, false));
    const operationalAsk = supported(policy) && (policy?.mode === "ask" || personalAsk);
    const egressAsk = supported(egress) && egress?.mode === "ask";
    if (operationalAsk || egressAsk) {
      const deciding = operationalAsk ? policy : egress;
      const ruleId = personalAsk
        ? "ask_before_writing"
        : (deciding?.rule_id ?? (!operationalAsk ? "egress|workspace|*|*" : "write_gate"));
      const reasonClass = personalAsk
        ? ("guard" as const)
        : !operationalAsk
          ? ("egress" as const)
          : deciding?.rule_id
            ? deciding.write
              ? ("write" as const)
              : ("read" as const)
            : ("guard" as const);
      const reason = {
        class: reasonClass,
        rule_id: ruleId,
        scope:
          reasonClass === "guard"
            ? ("builtin" as const)
            : (deciding?.scope ?? ("workspace" as const)),
        change_url:
          reasonClass === "guard"
            ? "/cockpit/settings?area=rules"
            : `/cockpit/settings?area=rules&rule_id=${encodeURIComponent(ruleId)}`,
      };
      const id = crypto.randomUUID();
      const { id: _id, ...args } = body;
      const requested = await requestApproval({
        db: scope.db,
        principal,
        approval_id: id,
        tool: "call_connector",
        surface: "mcp",
        via: "api",
        reason: personalAsk ? "ask_before_writing" : (deciding?.reason ?? "write_gate"),
        confirmation_reason: reason,
        ...(!operationalAsk && egress?.connector_id && egress.operation
          ? {
              egress_target: {
                class: "egress" as const,
                area: egress.area,
                connector_id: egress.connector_id,
                operation: egress.operation,
                revision: egress.revision,
              },
            }
          : {}),
        execution_mode: null,
        args: { ...args, connector_id: body.id, response_mode: "full" },
      });
      return reject.conflict(
        "A person must approve this external request.",
        { needs_confirm: true, reason, approval_id: id, approval_url: requested.approval_url },
        "approval_required",
      );
    }
    const result = await callConnector({
      ...(supported(policy) || supported(egress)
        ? {
            before_dispatch: async (_credential, request) => {
              let guard: { redirect: "manual" } | undefined;
              for (const receipt of [policy, egress]) {
                if (!receipt || !supported(receipt)) continue;
                guard = await verifyExternalReceipt(
                  scope.db,
                  scope.tenant_id,
                  { ...call, class: receipt.class, method: request.method, path: request.url },
                  receipt,
                );
              }
              for (const receipt of [policy, egress]) {
                if (!receipt || !supported(receipt) || receipt.mode !== "allow") continue;
                await auditAwait(
                  {
                    tenant_id: scope.tenant_id,
                    actor_id: principal.id,
                    actor_type: principal.kind,
                    action: AuditAction.TOOL_POLICY_CONFIRMATION_SKIPPED,
                    resource_type: "connector",
                    resource_id: body.id,
                    result: "success",
                    metadata: {
                      class: receipt.class ?? (receipt.write ? "write" : "read"),
                      rule_id: receipt.rule_id,
                      actor: principal.id,
                    },
                  },
                  scope.db,
                );
                if (receipt.rule_id)
                  await recordRuleDecision(
                    {
                      tenant_id: scope.tenant_id,
                      actor_id: principal.id,
                      actor_type: principal.kind,
                      rule_id: receipt.rule_id,
                      outcome: "allowed",
                    },
                    scope.db,
                  );
              }
              if (policy) {
                await auditAwait(
                  {
                    tenant_id: scope.tenant_id,
                    actor_id: principal.id,
                    actor_type: principal.kind,
                    action: AuditAction.WORKSPACE_EXTERNAL_APPROVAL_USED,
                    resource_type: "connector",
                    resource_id: body.id,
                    result: "success",
                    metadata: {
                      ...(policy.mode === "allow"
                        ? {
                            approval_kind: "rule",
                            rule_ids: policy.rule_id ? [policy.rule_id] : [],
                          }
                        : {}),
                      revision: policy.revision,
                      operation: policy.operation,
                    },
                  },
                  scope.db,
                );
              }
              return guard;
            },
          }
        : {}),
      db: scope.db,
      tenant_id: scope.tenant_id,
      actor_id: principal.id,
      actor_type: principal.kind,
      connector_id: body.id,
      method: (body.method ?? "GET") as CallConnectorMethod,
      path: body.path ?? "",
      ...(body.query ? { query: body.query } : {}),
      ...(body.headers ? { headers: body.headers } : {}),
      ...(body.body !== undefined ? { body: body.body } : {}),
      ...(body.timeout_ms !== undefined ? { timeout_ms: body.timeout_ms } : {}),
    });
    if (result.kind === "ok") {
      return {
        status: result.status,
        headers: result.headers,
        body: result.body,
        latency_ms: result.latency_ms,
        truncated: result.truncated,
        body_byte_count: result.body_byte_count,
        health: result.health,
        metadata: result.metadata,
        ...(result.raw_ref ? { raw_ref: result.raw_ref } : {}),
        ...(result.health_suggestion ? { health_suggestion: result.health_suggestion } : {}),
        ...(result.next_best_actions ? { next_best_actions: result.next_best_actions } : {}),
        ...(result.files ? { files: result.files } : {}),
        ...(result.files_not_stored ? { files_not_stored: result.files_not_stored } : {}),
      };
    }
    if (result.error_code === "connector_not_found") return reject.notFound("connector");
    const details: Record<string, unknown> = {
      error_code: result.error_code,
      driver: result.driver,
      latency_ms: result.latency_ms,
    };
    if (result.next_best_actions) details.next_best_actions = result.next_best_actions;
    if (result.metadata) details.metadata = result.metadata;
    return reject.unprocessable(result.message, details, "unprocessable_entity");
  },
  http: {
    method: "post",
    path: "/v1/connectors/{id}/call",
    tags: ["connectors"],
    description:
      "Programmatic surface for ad-hoc connector invocation. Mirrors the call_connector conversation tool: applies the saved credential, audits as connector.invoked, and returns {status, headers, body, latency_ms} with truncation flags for response bodies > 8KB. Driver coverage at this surface is HTTP and GraphQL only — a `postgres` or `s3` connector returns a 422 envelope pointing at workflow-step authoring, and an `mcp` connector one naming the request step's `mcp` sub-block, because an MCP call names a tool and its arguments rather than a method and a path.",
    params: IdParam,
    body: ConnectorCallRequestSchema,
    response: ConnectorCallResponseSchema,
    errors: {
      409: "A person must approve this external request",
      403: "Forbidden",
      404: "Not found",
      422: "Unprocessable entity — `details.error_code` says why: `connector_disabled` (the connector is switched off; nothing was sent), `credential_required`, `driver_not_supported_for_call_connector`, `invalid_input` or `call_failed`.",
    },
    toInput: ({ param, json }) => ({
      id: (param as { id: string }).id,
      ...(json as z.infer<typeof ConnectorCallRequestSchema>),
    }),
    toBody: (result) => result,
  },
});
