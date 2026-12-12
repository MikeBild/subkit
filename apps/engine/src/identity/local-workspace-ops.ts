import type { LocalAiStatus } from "@shared/device/local-launch.ts";
import type { WorkspaceAiProvider } from "@shared/llm-providers.ts";
import { isDesktopOpenAiBaseUrl, LOCAL_MODEL_SERVER_KEY } from "@shared/local-model-server.ts";
import { and, count, eq, inArray } from "drizzle-orm";
import { auditAwait } from "../audit/audit.ts";
import { AuditAction } from "../audit/types.ts";
import { getConfig } from "../config/index.ts";
import type { Db } from "../db/client.ts";
import { executions, taskRuns } from "../db/schema/index.ts";
import { type LlmAccessProbe, probeLlmAccess } from "../llm/runtime/access-probe.ts";
import { workspaceAccessFor, workspaceKeyModel } from "../llm/runtime/workspace-access.ts";
import { storeWorkspaceLlmAccess } from "../runtime-config/llm-access.ts";
import { now } from "../utils/index.ts";
import {
  probeModelServer,
  readModelServerCapability,
  saveModelServerCapability,
} from "./local-model-probe.ts";
import { exportTenantPackage } from "./portability/export.ts";
import { loadStoredPackageArchive } from "./portability/registry.ts";

export { LOCAL_MODEL_SERVER_KEY };

export interface LocalOwnerRef {
  tenant_id: string;
  user_id: string;
}

export type LocalAiAccess =
  | { kind: "provider"; provider: WorkspaceAiProvider; api_key: string }
  | { kind: "model_server"; origin: string; model: string };

export type LocalAiRefusal =
  | "llm_key_rejected"
  | "llm_provider_quota_exhausted"
  | "llm_model_unavailable"
  | "llm_provider_unreachable"
  | "llm_provider_unavailable";

const PROBE_REFUSAL = {
  key_rejected: "llm_key_rejected",
  quota_exhausted: "llm_provider_quota_exhausted",
  model_unavailable: "llm_model_unavailable",
  unreachable: "llm_provider_unreachable",
  misconfigured: "llm_provider_unavailable",
} as const;

export async function storeLocalAiAccess(
  db: Db,
  owner: LocalOwnerRef,
  access: LocalAiAccess,
  probe: LlmAccessProbe = probeLlmAccess,
): Promise<{ ok: true } | { ok: false; code: LocalAiRefusal; message: string }> {
  const actor = {
    tenant_id: owner.tenant_id,
    actor_type: "user" as const,
    actor_id: owner.user_id,
  };
  if (access.kind === "provider") {
    const model = workspaceKeyModel(access.provider);
    const checked = await probe({
      provider: access.provider,
      api_key: access.api_key,
      model,
      ...(access.provider === "openai" ? { directOpenAi: true } : {}),
    });
    if (!checked.ok)
      return { ok: false, code: PROBE_REFUSAL[checked.code], message: checked.reason };
    await storeWorkspaceLlmAccess(db, {
      tenant_id: owner.tenant_id,
      change: {
        provider: access.provider,
        model,
        api_key: access.api_key,
        ...(access.provider === "openai" ? { desktopOpenAiBaseUrl: "" } : {}),
      },
      actor,
      source: "local_setup",
    });
    return { ok: true };
  }
  await storeWorkspaceLlmAccess(db, {
    tenant_id: owner.tenant_id,
    change: {
      provider: "openai",
      api_key: LOCAL_MODEL_SERVER_KEY,
      model: access.model,
      desktopOpenAiBaseUrl: `${access.origin}/v1`,
    },
    actor,
    source: "local_setup",
  });
  return { ok: true };
}

export async function localAiStatus(db: Db, tenantId: string): Promise<LocalAiStatus> {
  const { access, route, tools } = await workspaceAccessFor(
    db,
    { id: tenantId, origin: "self_hosted" },
    "chat",
  );
  const configured = access.configured && access.provider !== "mock";
  if (route || access.provider !== "openai")
    return { provider: access.provider, configured, tools };
  const openai = getConfig(tenantId).llm.providers.openai;
  if (openai.api_key !== LOCAL_MODEL_SERVER_KEY)
    return { provider: access.provider, configured, tools };
  const workspace = getConfig().tenants[tenantId]?.llm;
  const model = workspace?.providers?.openai?.model ?? workspace?.model;
  if (!model || !openai.base_url || !isDesktopOpenAiBaseUrl(openai.base_url)) {
    return {
      provider: access.provider,
      configured: false,
      tools: null,
      restore_model: model || null,
    };
  }
  const previous = await readModelServerCapability(db);
  const checked = await probeModelServer(
    new URL(openai.base_url).origin,
    new Date(now()),
    fetch,
    model,
  );
  if (
    checked.model &&
    (previous?.model !== model ||
      previous.origin !== checked.origin ||
      previous.tools !== checked.tools)
  ) {
    const current = getConfig(tenantId).llm.providers.openai;
    if (
      current.base_url === openai.base_url &&
      current.api_key === LOCAL_MODEL_SERVER_KEY &&
      current.model === openai.model
    ) {
      await saveModelServerCapability(db, checked, previous);
    }
  }
  return {
    provider: access.provider,
    configured: checked.model !== null,
    tools: checked.model ? checked.tools : null,
  };
}

export async function exportLocalWorkspace(
  db: Db,
  owner: LocalOwnerRef,
  input: { server_origin?: string | undefined; engine_version: string },
) {
  const exported = await exportTenantPackage(db, {
    tenant_id: owner.tenant_id,
    actor_type: "user",
    actor_id: owner.user_id,
    request_source: "ui",
    source: { instance: null, engine_version: input.engine_version },
  });
  const archive = await loadStoredPackageArchive(db, owner.tenant_id, exported.file_id);
  await auditAwait(
    {
      tenant_id: owner.tenant_id,
      actor_type: "user",
      actor_id: owner.user_id,
      action: AuditAction.WORKSPACE_MOVED_TO_SERVER,
      resource_type: "tenant",
      resource_id: owner.tenant_id,
      result: "success",
      metadata: {
        ...(input.server_origin ? { server_host: new URL(input.server_origin).host } : {}),
        file_id: exported.file_id,
        content_digest: exported.content_digest,
        items: exported.items_summary,
      },
    },
    db,
  );
  return { file_id: exported.file_id, filename: exported.filename, bytes: archive.bytes };
}

export async function localWorkspaceActivity(db: Db, tenantId: string): Promise<number> {
  const [runs] = await db
    .select({ n: count() })
    .from(executions)
    .where(
      and(eq(executions.tenant_id, tenantId), inArray(executions.status, ["queued", "running"])),
    );
  const [tasks] = await db
    .select({ n: count() })
    .from(taskRuns)
    .where(and(eq(taskRuns.tenant_id, tenantId), eq(taskRuns.state, "running")));
  return (runs?.n ?? 0) + (tasks?.n ?? 0);
}
