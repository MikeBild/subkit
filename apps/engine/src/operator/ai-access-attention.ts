import { eq } from "drizzle-orm";
import { currentDeploymentMode } from "../config/deployment-mode.ts";
import { tenants } from "../db/schema/index.ts";
import { localModelTools } from "../identity/local-model-probe.ts";
import { workspaceAccessFor } from "../llm/runtime/workspace-access.ts";
import type { TenantReader } from "./attention-readers.ts";
import { readRetiringModels } from "./model-retirement-attention.ts";

export const AI_SETTINGS_HREF = "/cockpit/settings?area=ai";

function settingsItem(tenantId: string, reason: AiAttentionReason) {
  const missing = reason === "ai_access_missing";
  const mock = reason === "ai_test_responses";
  return {
    source: "ai_access" as const,
    item: {
      id: missing ? "ai-access" : mock ? "ai-test-responses" : "model-tools",
      class: missing ? ("stopped" as const) : ("decide" as const),
      severity: missing ? ("critical" as const) : ("notice" as const),
      kind: "no_access" as const,
      subject: { kind: "settings" as const, id: tenantId, name: "AI access" },
      reason,
      trigger: null,
      cause_class: null,
      counts: {},
      since: null,
      deadline: null,
      detail: missing
        ? "Set up AI access for chat and workflows."
        : mock
          ? "AI test mode is selected. Switch to an AI provider for real responses."
          : "You can chat with this model. Choose a model with tool support for actions and workflow design.",
      actions: [
        {
          verb: "open" as const,
          href: AI_SETTINGS_HREF,
          primary: true,
          permission: "identity:write" as const,
        },
      ],
    },
  };
}

export type AiAttentionReason = "ai_access_missing" | "ai_test_responses" | "model_tools_missing";

export function aiAttentionReason(input: {
  local: boolean;
  mock: boolean;
  configured: () => boolean;
  tools: () => Promise<boolean | null>;
}): Promise<AiAttentionReason | null> {
  if (input.mock) return Promise.resolve("ai_test_responses");
  if (!input.configured()) return Promise.resolve("ai_access_missing");
  if (!input.local) return Promise.resolve(null);
  return input.tools().then((tools) => (tools === false ? "model_tools_missing" : null));
}

export const readAiAccess: TenantReader = async (db, tenantId, now) => {
  const [tenant] = await db
    .select({ origin: tenants.origin })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);
  if (!tenant) return [];
  const { access, route, tools } = await workspaceAccessFor(
    db,
    { id: tenantId, origin: tenant.origin },
    "chat",
  );
  const reason = await aiAttentionReason({
    local: currentDeploymentMode() === "local_workspace",
    mock: access.test_responses !== undefined,
    configured: () => access.configured,
    tools: async () =>
      route || access.provider !== "openai" ? tools : localModelTools(db, tenantId, access.model),
  });
  if (reason === "ai_access_missing" || reason === "ai_test_responses")
    return [settingsItem(tenantId, reason)];
  const retiring = await readRetiringModels(db, tenantId, access.provider, now);
  return [...(reason ? [settingsItem(tenantId, reason)] : []), ...retiring];
};
