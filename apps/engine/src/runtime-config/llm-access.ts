import { parseSecretReference, secretReference } from "@shared/vault-handle.ts";
import { auditAwait } from "../audit/audit.ts";
import { AuditAction, type AuditActorType } from "../audit/types.ts";
import { getConfig, setConfigKey, setDesktopOpenAiAccess } from "../config/loader.ts";
import type { Db, Executor } from "../db/client.ts";
import { readEnv } from "../env.ts";
import { logger } from "../logging/index.ts";
import {
  RuntimeConfigConflictError,
  RuntimeConfigNotFoundError,
  RuntimeConfigPendingError,
} from "./contracts.ts";
import { getDeep } from "./document.ts";
import { HOSTED_WORKSPACE_ALLOWLIST } from "./hosted-workspace-allowlist.ts";
import type { RuntimeConfigPatch } from "./patch-document.ts";
import { waitOutWorkspaceChange } from "./pending-engine-change.ts";
import { updateWorkspaceConnectionSecretVersion } from "./persistence/ai-connection-secret.ts";
import { settingSecretName } from "./secret-reference.ts";
import { removeUnreferencedSecretVersion } from "./secret-removal.ts";
import {
  activateRuntimeRevision,
  createSecretVersion,
  getRuntimeRevision,
  saveRuntimeConfigPatches,
} from "./service.ts";
import { maskedSettingValue } from "./settings-read.ts";
import { lockRuntimeConfigState } from "./state-columns.ts";

export interface LlmAccessChange {
  provider: string;
  api_key?: string;
  model?: string;
  desktopOpenAiBaseUrl?: string;
}

interface LlmAccessActor {
  tenant_id: string;
  actor_type: AuditActorType;
  actor_id: string | null;
}

interface PersistLlmAccess {
  tenant_id?: string;
  restricted?: boolean;
  initializeInstanceDefault?: true;
  replaceInstanceDefaultAt?: number;
  change: LlmAccessChange;
  actor: LlmAccessActor;
  source: string;
}

type SecretVersion = Awaited<ReturnType<typeof createSecretVersion>>;

const RACED_SAVE_ATTEMPTS = 5;
const RACED_SAVE_BACKOFF_MS = 50;

function auditSecret(
  db: Executor,
  input: PersistLlmAccess,
  action: typeof AuditAction.SECRET_VERSION_CREATED | typeof AuditAction.SECRET_VERSION_REVOKED,
  secret: { name: string; version: number },
  reason?: string,
): Promise<unknown> {
  return auditAwait(
    {
      tenant_id: input.actor.tenant_id,
      actor_type: input.actor.actor_type,
      actor_id: input.actor.actor_id,
      action,
      resource_type: "runtime_secret",
      resource_id: secretReference(secret.name, secret.version),
      ...(reason ? { reason } : {}),
      metadata: { name: secret.name, version: secret.version, source: input.source },
    },
    db,
  );
}

async function removeSecret(
  db: Db,
  input: PersistLlmAccess,
  secret: { name: string; version: number },
  reason: "not_activated" | "superseded",
): Promise<void> {
  try {
    if (await removeUnreferencedSecretVersion(db, secret)) {
      await auditSecret(db, input, AuditAction.SECRET_VERSION_REVOKED, secret, reason);
    }
  } catch (error) {
    logger.error({
      module: "runtime_config",
      action: "llm_access.secret_not_removed",
      msg: "a provider key version that is no longer used could not be removed",
      name: secret.name,
      version: secret.version,
      reason,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

export function llmKeySecretName(tenantId: string | undefined): string {
  return settingSecretName(tenantId, ["llm", "api_key"]);
}

async function saveLlmAccess(db: Executor, input: PersistLlmAccess, restricted: boolean) {
  const { change, actor, tenant_id: tenantId } = input;
  for (let attempt = 1; ; attempt += 1) {
    if (restricted || input.initializeInstanceDefault) await waitOutWorkspaceChange(db);
    try {
      return await db.transaction(async (tx) => {
        const state = await lockRuntimeConfigState(tx);
        if (
          (restricted || input.initializeInstanceDefault) &&
          state.saved_revision !== state.active_revision
        )
          throw new RuntimeConfigPendingError();
        const { document } = await getRuntimeRevision(tx, state.saved_revision);
        const replaced: { name: string; version: number }[] = [];
        const created: SecretVersion[] = [];
        const patchFor = async (scopeTenant?: string): Promise<RuntimeConfigPatch> => {
          const changes: Record<string, unknown> = { "llm.provider": change.provider };
          if (change.model !== undefined) changes["llm.model"] = change.model;
          if (change.api_key !== undefined) {
            const prefix = scopeTenant ? ["tenants", scopeTenant] : [];
            const stored = getDeep(document, [...prefix, "llm", "api_key"]);
            const previous = typeof stored === "string" ? parseSecretReference(stored) : null;
            const name = llmKeySecretName(scopeTenant);
            if (previous?.name === name) replaced.push(previous);
            const key = await createSecretVersion(tx, {
              name,
              value: change.api_key,
              created_by: actor.actor_id,
            });
            created.push(key);
            await auditSecret(tx, input, AuditAction.SECRET_VERSION_CREATED, key);
            changes["llm.api_key"] = key.reference;
          }
          if (!scopeTenant && input.initializeInstanceDefault) {
            for (const field of ["api_key", "model"]) {
              const specific = ["llm", "providers", change.provider, field];
              const value = changes[`llm.${field}`];
              if (value !== undefined && getDeep(document, specific))
                changes[specific.join(".")] = value;
            }
          }
          return scopeTenant
            ? { scope: "tenant", tenant_id: scopeTenant, changes }
            : { scope: "global", changes };
        };
        const patch = await patchFor(tenantId);
        if (restricted && tenantId) patch.restrict_to_tenant = tenantId;
        if (change.desktopOpenAiBaseUrl !== undefined)
          patch.desktopOpenAiBaseUrl = change.desktopOpenAiBaseUrl;
        const patches: [RuntimeConfigPatch, ...RuntimeConfigPatch[]] = [patch];
        if (
          input.initializeInstanceDefault &&
          tenantId &&
          !restricted &&
          change.provider !== "mock" &&
          (getDeep(document, ["llm", "provider"]) == null ||
            input.replaceInstanceDefaultAt === state.active_revision)
        ) {
          patches.push(await patchFor());
        }
        const saved = await saveRuntimeConfigPatches(
          tx,
          {
            expected_revision: state.saved_revision,
            created_by: actor.actor_id,
          },
          patches,
        );
        return { saved, replaced, created, initializedInstanceDefault: patches.length === 2 };
      });
    } catch (error) {
      const raced =
        error instanceof RuntimeConfigConflictError || error instanceof RuntimeConfigPendingError;
      if (
        (!restricted && !input.initializeInstanceDefault) ||
        !raced ||
        attempt >= RACED_SAVE_ATTEMPTS
      )
        throw error;
      await Bun.sleep(RACED_SAVE_BACKOFF_MS * attempt);
    }
  }
}

export async function stageLlmAccess(db: Executor, input: PersistLlmAccess) {
  const restricted = input.restricted === true && input.tenant_id !== undefined;
  const staged = await saveLlmAccess(db, input, restricted);
  return {
    revision: staged.saved.saved_revision,
    initializedInstanceDefault: staged.initializedInstanceDefault,
    activate: (engine: Db) => activateLlmAccess(engine, input, staged),
  };
}

export async function persistLlmAccess(db: Db, input: PersistLlmAccess): Promise<void> {
  const { activate } = await stageLlmAccess(db, input);
  await activate(db);
}

async function activateLlmAccess(
  db: Db,
  input: PersistLlmAccess,
  { saved, replaced, created }: Awaited<ReturnType<typeof saveLlmAccess>>,
): Promise<void> {
  const { change, actor, tenant_id: tenantId } = input;
  try {
    const activated = await activateRuntimeRevision(
      db,
      saved.saved_revision,
      { ...actor, source: input.source },
      input.restricted && tenantId ? { restrict_to_tenant: tenantId } : {},
    );
    if (activated.activation_status !== "active") {
      throw new Error(`llm access activation failed: ${activated.activation_status}`);
    }
  } catch (error) {
    for (const key of created) await removeSecret(db, input, key, "not_activated");
    throw error;
  }
  if (tenantId) {
    const { document } = await getRuntimeRevision(db, saved.saved_revision);
    const reference = getDeep(document, ["tenants", tenantId, "llm", "api_key"]);
    const credential = typeof reference === "string" ? parseSecretReference(reference) : null;
    if (credential?.name === llmKeySecretName(tenantId))
      await updateWorkspaceConnectionSecretVersion(
        db,
        tenantId,
        credential.name,
        credential.version,
      );
  }
  for (const key of replaced) await removeSecret(db, input, key, "superseded");
  await untilLlmAccessApplied(tenantId, change);
}

const APPLY_WAIT_MS = 5_000;

function appliedHere(tenantId: string | undefined, change: LlmAccessChange): boolean {
  const config = getConfig();
  const llm = tenantId ? config.tenants[tenantId]?.llm : config.llm;
  return (
    (change.desktopOpenAiBaseUrl === undefined ||
      (tenantId !== undefined &&
        config.tenants[tenantId]?.llm?.providers?.openai?.base_url ===
          change.desktopOpenAiBaseUrl)) &&
    llm?.provider === change.provider &&
    (change.api_key === undefined || llm.api_key === change.api_key) &&
    (change.model === undefined || llm.model === change.model)
  );
}

export async function untilLlmAccessApplied(
  tenantId: string | undefined,
  change: LlmAccessChange,
): Promise<void> {
  const deadline = Date.now() + APPLY_WAIT_MS;
  while (!appliedHere(tenantId, change) && Date.now() < deadline) await Bun.sleep(50);
  if (!appliedHere(tenantId, change))
    throw new RuntimeConfigConflictError("the active AI configuration has not reached this engine");
}

async function applyWorkspaceLlmAccessInProcess(
  tenantId: string,
  change: LlmAccessChange,
): Promise<void> {
  if (change.desktopOpenAiBaseUrl !== undefined) {
    if (change.provider !== "openai" || !change.api_key || change.model === undefined)
      throw new Error("Desktop AI setup requires an OpenAI-compatible model and key");
    return setDesktopOpenAiAccess(
      tenantId,
      change.api_key,
      change.model,
      change.desktopOpenAiBaseUrl,
    );
  }
  const options = { tenantId, force: true };
  await setConfigKey(["llm", "provider"], change.provider, options);
  if (change.model !== undefined) await setConfigKey(["llm", "model"], change.model, options);
  if (change.api_key !== undefined) {
    await setConfigKey(["llm", "api_key"], change.api_key, options);
  }
}

function workspaceLlmValues(tenantId: string): Record<string, unknown> {
  const overlay = getConfig().tenants[tenantId]?.llm;
  return {
    "llm.provider": overlay?.provider,
    "llm.model": overlay?.model,
    "llm.providers.openai.base_url": overlay?.providers?.openai?.base_url,
    "llm.api_key": overlay?.api_key,
  };
}

export async function storeWorkspaceLlmAccess(
  db: Db,
  input: { tenant_id: string; change: LlmAccessChange; actor: LlmAccessActor; source: string },
): Promise<void> {
  const { tenant_id: tenantId, change, actor } = input;
  const before = workspaceLlmValues(tenantId);
  let revised = false;
  if (readEnv("NODE_ENV") === "production") {
    try {
      await persistLlmAccess(db, { ...input, restricted: true });
      revised = true;
    } catch (error) {
      if (!(error instanceof RuntimeConfigNotFoundError)) throw error;
    }
  }
  if (!revised) await applyWorkspaceLlmAccessInProcess(tenantId, change);
  const after: Record<string, unknown> = {
    "llm.provider": change.provider,
    "llm.model": change.model,
    "llm.providers.openai.base_url": change.desktopOpenAiBaseUrl,
    "llm.api_key": change.api_key,
  };
  for (const path of Object.keys(after)) {
    if (after[path] === undefined) continue;
    const secret = (HOSTED_WORKSPACE_ALLOWLIST.secrets as readonly string[]).includes(path);
    await auditAwait(
      {
        tenant_id: actor.tenant_id,
        actor_type: actor.actor_type,
        actor_id: actor.actor_id,
        action: AuditAction.SETTINGS_CHANGED,
        resource_type: "setting",
        resource_id: path,
        before: maskedSettingValue(secret, before[path]),
        after: maskedSettingValue(secret, after[path]),
        metadata: { scope: `tenant:${tenantId}`, revision_service: revised, source: input.source },
      },
      db,
    );
  }
}
