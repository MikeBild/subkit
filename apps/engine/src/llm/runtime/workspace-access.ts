import { readableModelName } from "@shared/ai-setup.ts";
import { type AiModelRole, aiConnectionPreset } from "@shared/llm-providers.ts";
import { getConfig } from "../../config/loader.ts";
import type { Executor } from "../../db/index.ts";
import { readEnv } from "../../env.ts";
import { WORKSPACE_AI_ACCESS_MISSING } from "../errors.ts";
import {
  CATALOG_MODEL_PROVIDERS,
  type CatalogModelProvider,
  DEFAULT_MODELS,
} from "../model-catalog-view.ts";
import { modelDisplayName } from "../model-names.ts";
import { tenantOrigin } from "../persistence/tenant-origin.ts";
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
  chat_models?: WorkspaceChatModel[];
}

export interface WorkspaceChatModel {
  model: string;
  name: string;
  provider: string;
  checked: boolean | null;
}

export function chatModelName(model: string): string {
  return modelDisplayName(model) ?? readableModelName(model);
}

function chatModelOf(row: {
  model: string;
  kind: string;
  last_test: { model?: string; results: Record<string, boolean | null> } | null;
}): WorkspaceChatModel {
  const results = row.last_test?.model === row.model ? Object.values(row.last_test.results) : [];
  return {
    model: row.model,
    name: chatModelName(row.model),
    provider: row.kind,
    checked: results.length === 0 ? null : !results.includes(false) && results.includes(true),
  };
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

async function roleAssignmentsFor(db: Executor, tenantId: string, role: AiModelRole) {
  const rows = await eligibleRoleAssignments(db, tenantId, role);
  return rows.length || role === "chat" ? rows : eligibleRoleAssignments(db, tenantId, "chat");
}

function roleLabel(role: AiModelRole): string {
  return role === "chat" ? "chat" : `${role} or chat`;
}

export async function workspaceRoleSetup(db: Executor, tenant: WorkspaceRef, role: AiModelRole) {
  const policy = getConfig(tenant.id).llm.connection_policy;
  const allowed = await roleAssignmentsFor(db, tenant.id, role);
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
          message: `Assign an AI connection allowed by this workspace policy to the ${roleLabel(role)} role.`,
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
    ...(role === "chat" ? { chat_models: allowed.map(chatModelOf) } : {}),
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
        ? `The assigned connection does not support ${role === "chat" ? "chat" : `the ${role} role`}.`
        : needsKey
          ? `The assigned ${role} connection requires an API key.`
          : `The ${role} model is assigned to a workspace connection.`,
      missing: needsKey ? ["api_key"] : [],
    },
  };
}

export type AiAccessSource = "named_route" | "own_key" | "operator" | "trial";

export type AiAccessGap =
  | "workspace_missing"
  | "policy_requires_connection"
  | "connection_unusable"
  | "access_missing";

export type AiAccess =
  | { readonly configured: true; readonly role: AiModelRole; readonly source: AiAccessSource }
  | {
      readonly configured: false;
      readonly role: AiModelRole;
      readonly gap: AiAccessGap;
      readonly message: string;
    };

const INTERACTIVE_ROLES: ReadonlySet<AiModelRole> = new Set(["chat", "authoring"]);

export function aiAccessMissingMessage(role: AiModelRole): string {
  return `Assign an AI connection to the ${roleLabel(role)} role, or add an AI key for this workspace.`;
}

type WorkspaceRoleSetup = Awaited<ReturnType<typeof workspaceRoleSetup>>;

async function resolveAiAccess(
  tenant: WorkspaceRef,
  role: AiModelRole,
  { access, route, setup }: WorkspaceRoleSetup,
  trialAvailable?: (tenantId: string) => Promise<boolean>,
): Promise<AiAccess> {
  if (route)
    return access.configured
      ? { configured: true, role, source: "named_route" }
      : { configured: false, role, gap: "connection_unusable", message: setup.message };
  const policy = getConfig(tenant.id).llm.connection_policy;
  if (policy.allowlist !== undefined || policy.gateway_id)
    return { configured: false, role, gap: "policy_requires_connection", message: setup.message };
  if (access.configured)
    return { configured: true, role, source: access.own_key ? "own_key" : "operator" };
  if (tenant.origin !== "self_service" && !INTERACTIVE_ROLES.has(role))
    return { configured: true, role, source: "operator" };
  if (INTERACTIVE_ROLES.has(role) && trialAvailable && (await trialAvailable(tenant.id)))
    return { configured: true, role, source: "trial" };
  return { configured: false, role, gap: "access_missing", message: aiAccessMissingMessage(role) };
}

export async function workspaceAccessFor(
  db: Executor,
  tenant: WorkspaceRef,
  role: AiModelRole,
  trialAvailable?: (tenantId: string) => Promise<boolean>,
) {
  const setup = await workspaceRoleSetup(db, tenant, role);
  const resolved = await resolveAiAccess(tenant, role, setup, trialAvailable);
  const access: WorkspaceAiAccess = { ...setup.access, configured: resolved.configured };
  return { ...setup, access, resolved };
}

export async function aiAccessFor(
  db: Executor,
  tenantId: string,
  role: AiModelRole,
  trialAvailable?: (tenantId: string) => Promise<boolean>,
): Promise<AiAccess> {
  const origin = await tenantOrigin(db, tenantId);
  if (!origin)
    return { configured: false, role, gap: "workspace_missing", message: "Workspace not found." };
  return (await workspaceAccessFor(db, { id: tenantId, origin }, role, trialAvailable)).resolved;
}

export function aiAccessIsWorkspaceOwned(access: AiAccess): boolean {
  return access.configured && (access.source === "named_route" || access.source === "own_key");
}
