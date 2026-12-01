import { z } from "@hono/zod-openapi";
import { getMcpAppCall, readBoundMcpAppResource } from "../../mcp/index.ts";
import { conversationReadableForOperation } from "./conversation-collection.ts";
import { defineOperation, reject } from "./index.ts";

const Params = z.object({
  id: z.string().uuid(),
  tool_call_id: z.string().uuid(),
});

const Response = z
  .object({
    connector_id: z.string().uuid(),
    tool: z.string(),
    resource: z.object({
      uri: z.string(),
      mime_type: z.string(),
      html: z.string(),
    }),

    result: z.object({
      content: z.unknown(),
      structured_content: z.unknown().optional(),
    }),
  })
  .openapi("ConversationMcpAppResource");

function appResourceRejection(error: unknown) {
  const message = error instanceof Error ? error.message : "MCP App resource could not be loaded";
  if (message.includes("size limit")) return reject.payloadTooLarge(message);
  if (
    message.includes("MIME") ||
    message.includes("text document") ||
    message.includes("response is invalid")
  )
    return reject.unprocessable(message, undefined, "mcp_app_resource_invalid");
  if (
    message.includes("not approved") ||
    message.includes("live tool declaration") ||
    message.includes("integrity check") ||
    message.includes("not connected")
  )
    return reject.conflict(message, undefined, "mcp_app_resource_unavailable");
  return reject.status(
    502,
    "mcp_app_resource_fetch_failed",
    "MCP App resource could not be loaded",
  );
}

export const getConversationMcpAppResourceOperation = defineOperation<
  z.infer<typeof Params>,
  z.infer<typeof Response>
>({
  id: "conversation.mcp_app_resource.get",
  summary: "Load the explicitly bound external MCP App for a successful chat tool call",
  permission: "conversation:read",
  alternatePermissions: ["workflow:read"],
  resource: { type: "conversation", param: "id" },
  effect: "read",
  async handler(scope, { id, tool_call_id }) {
    if (!scope.principal || !scope.ensurePermission) return reject.unauthorized();

    if (!(await conversationReadableForOperation(scope, id)))
      return reject.notFound("conversation");
    const call = await getMcpAppCall(scope.db, scope.tenant_id, id, tool_call_id);
    if (!call) return reject.notFound("MCP App tool call");
    await scope.ensurePermission("connector:read", {
      type: "connector",
      id: call.connector_id,
    });

    try {
      const resource = await readBoundMcpAppResource({
        db: scope.db,
        tenant_id: scope.tenant_id,
        connector_id: call.connector_id,
        actor_id: scope.principal.id,
        tool: call.tool,

        ...(scope.request_source ? { requestSource: scope.request_source } : {}),
      });
      return {
        connector_id: call.connector_id,
        tool: call.tool,
        resource,
        result: {
          content: call.output.content,
          ...(Object.hasOwn(call.output, "structured_content")
            ? { structured_content: call.output.structured_content }
            : {}),
        },
      };
    } catch (error) {
      return appResourceRejection(error);
    }
  },
  http: {
    method: "get",
    path: "/v1/conversations/{id}/mcp-apps/{tool_call_id}",
    tags: ["conversations"],
    params: Params,
    response: Response,
    errors: {
      401: "Unauthenticated",
      403: "Missing conversation or connector permission",
      404: "Not found",
      409: "No bound app resource",
      413: "Resource too large",
      422: "Invalid resource",
      502: "Resource fetch failed",
    },
    toInput: ({ param }) => param as z.infer<typeof Params>,
    toBody: (result) => result,
  },
});
