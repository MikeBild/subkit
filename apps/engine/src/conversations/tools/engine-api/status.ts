import { z } from "@hono/zod-openapi";
import type { ConversationTool } from "../index.ts";

const EmptyInput = z.object({}).openapi("StatusSummaryInput");

export const getStatusSummaryTool: ConversationTool = {
  name: "get_engine_status",
  description:
    "Return a one-shot tenant-state summary (counts of workflows, connectors, executions, audit entries, and self-healing fixes open for review).",
  inputSchema: EmptyInput,
  category: "tenant_read",
  async execute(ctx) {
    const summary = await ctx.engineClient.status.summary();
    return { ok: true, data: summary };
  },
};

const aiConnectionStatusTool: ConversationTool = {
  name: "ai_connection_status",
  description:
    "Read this workspace’s AI access, default chat route and latest capability checks. access.chat_models lists the chat models a conversation can choose, with display names. For the model recorded for an actual call, use get_llm_usage.",
  inputSchema: z.object({}).strict(),
  category: "tenant_read",
  permission: { action: "settings:read", resourceType: "settings" },
  async execute(ctx, args) {
    const { listAiConnectionsOperation, toConversationTool } = await import(
      "../../../api/index.ts"
    );
    return toConversationTool(listAiConnectionsOperation).execute(ctx, args);
  },
};

export const statusReadTools: ConversationTool[] = [getStatusSummaryTool, aiConnectionStatusTool];
