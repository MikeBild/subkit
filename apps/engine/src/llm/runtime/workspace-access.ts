import { aiConnectionPreset } from "@shared/llm-providers.ts";
import { getConfig } from "../../config/loader.ts";
import type { Executor } from "../../db/index.ts";
import { readEnv } from "../../env.ts";
import { WORKSPACE_AI_ACCESS_MISSING } from "../errors.ts";
import {
  CATALOG_MODEL_PROVIDERS,
  type CatalogModelProvider,
  DEFAULT_MODELS,
} from "../model-catalog-view.ts";
import { aiConnectionEndpoint } from "./connection-transport.ts";
import { validateProviderSetup, workspaceOwnsProviderKey } from "./model-init.ts";
import { eligibleRoleAssignments, modelRouteFromAssignments } from "./role-route.ts";

export const WORKSPACE_KEY_PROVIDERS = CATALOG_MODEL_PROVIDERS;

export function workspaceKeyModel(provider: CatalogModelProvider, chosen?: string | null): string {
  return chosen?.trim() || DEFAULT_MODELS[provider].primary;
}

export interface WorkspaceAiAccess {
  configured: boolean;
  provider: string | null;
  model: string | null;
  own_key: boolean;
  test_responses?: "enabled" | "blocked";
}

const NO_ACCESS: WorkspaceAiAccess = {
  configured: false,
  provider: null,
  model: null,
  own_key: false,
};

interface WorkspaceRef {
  id: string;
  origin: "self_hosted" | "self_service";
}

export function workspaceProviderSetup(tenant: WorkspaceRef) {
  const report = validateProviderSetup(tenant.id);
  const own_key = workspaceOwnsProviderKey(tenant.id, report.detected);
  if (tenant.origin === "self_service" && report.detected !== "mock" && !own_key) {
    return {
      ...report,
      status: "unconfigured" as const,
      ok: false,
      message: WORKSPACE_AI_ACCESS_MISSING,
      missing: [],
      own_key,
    };
  }
  return { ...report, own_key };
}

export function workspaceAiAccess(
  tenant: WorkspaceRef,
  report?: ReturnType<typeof workspaceProviderSetup>,
): WorkspaceAiAccess {
  let config: ReturnType<typeof getConfig>;
  try {
    config = getConfig();
  } catch {
    return NO_ACCESS;
  }
  const setup = report ?? workspaceProviderSetup(tenant);
  if (setup.detected === "unconfigured") return NO_ACCESS;
  const provider = setup.detected;
  const model = config.tenants[tenant.id]?.llm?.model || null;
  const access: WorkspaceAiAccess = {
    configured: setup.ok,
    provider,
    model,
    own_key: setup.own_key,
  };
  if (provider === "mock" && readEnv("NODE_ENV") === "production")
    access.test_responses = setup.ok ? "enabled" : "blocked";
  return access;
}

export async function workspaceChatSetup(db: Executor, tenant: WorkspaceRef) {
  const policy = getConfig(tenant.id).llm.connection_policy;
  const allowed = await eligibleRoleAssignments(db, tenant.id, "chat");
  const first = allowed[0];
  const route = modelRouteFromAssignments(tenant.id, allowed);
  if (!first || !route) {
    if (policy.allowlist !== undefined || policy.gateway_id)
      return {
        access: NO_ACCESS,
        route: null,
        tools: null,
        setup: {
          detected: "unconfigured" as const,
          ok: false,
          status: "unconfigured" as const,
          own_key: false,
          message: "Assign an AI connection allowed by this workspace policy to the chat role.",
          missing: [],
        },
      };
    const setup = workspaceProviderSetup(tenant);
    return { access: workspaceAiAccess(tenant, setup), setup, route: null, tools: null };
  }
  const supported =
    aiConnectionEndpoint({ kind: first.kind, baseUrl: first.base_url, key: null }) !== null;
  const preset = aiConnectionPreset(first.kind, first.base_url, first.preset_id ?? null);
  const needsKey = !first.has_key && (preset?.requiresKey ?? !first.base_url);
  const ok = supported && !needsKey;
  const access: WorkspaceAiAccess = {
    configured: ok,
    provider: first.kind,
    model: first.model,
    own_key: first.has_key,
  };
  const tools =
    first.last_test?.model === first.model ? (first.last_test.results.tools ?? null) : null;
  return {
    access,
    route,
    tools,
    setup: {
      detected: first.kind,
      ok,
      status: ok ? ("ok" as const) : ("unconfigured" as const),
      own_key: first.has_key,
      message: !supported
        ? "The assigned connection does not support chat."
        : needsKey
          ? "The assigned chat connection requires an API key."
          : "The chat model is assigned to a workspace connection.",
      missing: needsKey ? ["api_key"] : [],
    },
  };
}
