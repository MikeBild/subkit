import {
  type AiConnectionKind,
  type AiConnectionTestResult,
  requiresAiConnectionUrl,
  suggestedModelRoles,
} from "@shared/llm-providers.ts";
import { parseSecretReference } from "@shared/vault-handle.ts";
import { and, asc, eq, isNull } from "drizzle-orm";
import { AuditAction, auditAwait } from "../../audit/index.ts";
import { connectionPolicyRefusal, getConfig } from "../../config/index.ts";
import {
  type Executor,
  hostedQuotaError,
  llmConnections,
  retryTransient,
  withTenantScope,
} from "../../db/index.ts";
import {
  createSecretVersion,
  getDeep,
  getRuntimeConfigState,
  getRuntimeRevision,
  readSecretVersion,
  revokeSecretVersion,
  settingSecretName,
} from "../../runtime-config/index.ts";
import {
  type ConnectionTlsInput,
  readConnectionTls,
  replaceConnectionTls,
  revokeConnectionTls,
} from "./connection-tls.ts";

export interface ConnectionActor {
  tenant_id: string;
  actor_type: "user" | "system_account" | "system" | "unknown";
  actor_id: string | null;
}

export interface NewAiConnection {
  transport?: ConnectionTlsInput | undefined;
  region?: string | undefined;
  name: string;
  kind: AiConnectionKind;
  base_url?: string | undefined;
  preset_id?: string | undefined;
  api_key?: string | undefined;
}

interface AiConnectionChanges {
  transport?: ConnectionTlsInput | undefined;
  region?: string | null | undefined;
  name?: string | undefined;
  base_url?: string | null | undefined;
  api_key?: string | null | undefined;
}

function connectionSecretName(tenant: string, id: string) {
  return `tenants.${tenant}.settings.llm.connections.${id}.api_key`;
}

function workspaceCredentialName(tenant: string) {
  return settingSecretName(tenant, ["llm", "api_key"]);
}

function isWorkspaceCredential(
  row: Pick<typeof llmConnections.$inferSelect, "tenant_id" | "secret_name">,
) {
  return row.secret_name === workspaceCredentialName(row.tenant_id);
}

async function activeWorkspaceCredential(db: Executor, row: typeof llmConnections.$inferSelect) {
  if (!isWorkspaceCredential(row)) return null;
  const state = await getRuntimeConfigState(db);
  const { document } = await getRuntimeRevision(db, state.active_revision);
  const llm = getDeep(document, ["tenants", row.tenant_id, "llm"]);
  if (!llm || typeof llm !== "object") return null;
  const values = llm as { provider?: unknown; api_key?: unknown };
  if (values.provider !== row.kind || typeof values.api_key !== "string") return null;
  const reference = parseSecretReference(values.api_key);
  if (!reference || reference.name !== workspaceCredentialName(row.tenant_id)) return null;
  return readSecretVersion(db, reference.name, reference.version);
}

async function publicConnection(db: Executor, row: typeof llmConnections.$inferSelect) {
  const previous = row.last_test_result;
  const report = previous && {
    ...previous,
    suggested_roles: suggestedModelRoles(previous.results),
  };
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    base_url: row.base_url,
    preset_id: row.preset_id,
    region: row.region,
    has_key: isWorkspaceCredential(row)
      ? (await activeWorkspaceCredential(db, row)) !== null
      : row.secret_version !== null,
    policy_refusal: connectionPolicyRefusal(getConfig(row.tenant_id).llm.connection_policy, row),
    last_test_at: row.last_test_at?.toISOString() ?? null,
    last_test_result:
      row.kind === "ollama" && report && report.model_max_context_tokens === undefined
        ? { ...report, model_max_context_tokens: report.context_tokens, context_tokens: null }
        : report,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
  };
}

export async function listAiConnections(db: Executor, tenantId: string) {
  return withTenantScope(db, tenantId, async (tx) => {
    const rows = await tx
      .select()
      .from(llmConnections)
      .where(eq(llmConnections.tenant_id, tenantId))
      .orderBy(asc(llmConnections.name), asc(llmConnections.id));
    return Promise.all(rows.map((row) => publicConnection(tx, row)));
  });
}

export async function readAiConnectionForRuntime(db: Executor, tenantId: string, id: string) {
  return withTenantScope(db, tenantId, (scoped) =>
    scoped.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(llmConnections)
        .where(and(eq(llmConnections.tenant_id, tenantId), eq(llmConnections.id, id)))
        .for("share");
      if (!row) return null;
      const key = isWorkspaceCredential(row)
        ? await activeWorkspaceCredential(tx, row)
        : row.secret_name && row.secret_version !== null
          ? await readSecretVersion(tx, row.secret_name, row.secret_version)
          : null;
      const transport = row.transport ?? {};
      return {
        id,
        tenantId,
        kind: row.kind,
        baseUrl: row.base_url,
        presetId: row.preset_id,
        region: row.region,
        key,
        transport: await readConnectionTls(tx, tenantId, id, transport),
        secretVersion: row.secret_version,
        workspaceManagedCredential: isWorkspaceCredential(row),
        transportProfile: transport,
        policyRefusal: connectionPolicyRefusal(getConfig(tenantId).llm.connection_policy, row),
      };
    }),
  );
}

export async function bindAiConnectionToWorkspaceCredential(
  db: Executor,
  actor: ConnectionActor,
  id: string,
  reference: string,
) {
  const parsed = parseSecretReference(reference);
  if (!parsed || parsed.name !== workspaceCredentialName(actor.tenant_id))
    throw new Error("workspace credential reference does not belong to this tenant");
  return withTenantScope(db, actor.tenant_id, (scoped) =>
    scoped.transaction(async (tx) => {
      const [updated] = await tx
        .update(llmConnections)
        .set({ secret_name: parsed.name, secret_version: parsed.version })
        .where(
          and(
            eq(llmConnections.tenant_id, actor.tenant_id),
            eq(llmConnections.id, id),
            isNull(llmConnections.secret_name),
            isNull(llmConnections.secret_version),
          ),
        )
        .returning();
      if (updated) return publicConnection(tx, updated);
      const [existing] = await tx
        .select()
        .from(llmConnections)
        .where(and(eq(llmConnections.tenant_id, actor.tenant_id), eq(llmConnections.id, id)))
        .limit(1);
      if (!existing || !isWorkspaceCredential(existing)) return null;
      return publicConnection(tx, existing);
    }),
  );
}

export function createAiConnection(db: Executor, actor: ConnectionActor, input: NewAiConnection) {
  return retryTransient(() => persistAiConnection(db, actor, input), {
    label: "create_ai_connection",
    shouldRetry: (error) => hostedQuotaError(error)?.code === "40001",
  });
}

async function persistAiConnection(db: Executor, actor: ConnectionActor, input: NewAiConnection) {
  return withTenantScope(db, actor.tenant_id, (scoped) =>
    scoped.transaction(async (tx) => {
      const [created] = await tx
        .insert(llmConnections)
        .values({
          tenant_id: actor.tenant_id,
          name: input.name,
          kind: input.kind,
          base_url: input.base_url ?? null,
          preset_id: input.preset_id ?? null,
          region: input.region ?? null,
        })
        .onConflictDoNothing()
        .returning();
      if (!created) return null;
      let connection = created;
      if (input.transport) {
        const transport = await replaceConnectionTls(
          tx,
          actor.tenant_id,
          created.id,
          actor.actor_id,
          {},
          input.transport,
        );
        await tx
          .update(llmConnections)
          .set({ transport })
          .where(
            and(eq(llmConnections.tenant_id, actor.tenant_id), eq(llmConnections.id, created.id)),
          );
        connection = { ...connection, transport };
      }
      if (input.api_key) {
        const secret = await createSecretVersion(tx, {
          name: connectionSecretName(actor.tenant_id, created.id),
          value: input.api_key,
          created_by: actor.actor_id,
        });
        const [updated] = await tx
          .update(llmConnections)
          .set({ secret_name: secret.name, secret_version: secret.version })
          .where(
            and(eq(llmConnections.tenant_id, actor.tenant_id), eq(llmConnections.id, created.id)),
          )
          .returning();
        if (!updated) throw new Error("AI connection disappeared while saving its key");
        connection = updated;
      }
      await auditAwait(
        {
          ...actor,
          action: AuditAction.SETTINGS_CHANGED,
          resource_type: "llm_connection",
          resource_id: connection.id,
          metadata: { operation: "create", kind: connection.kind },
        },
        tx,
      );
      return publicConnection(tx, connection);
    }),
  );
}

export async function updateAiConnection(
  db: Executor,
  actor: ConnectionActor,
  id: string,
  changes: AiConnectionChanges,
  testedEndpoint: string | null | undefined,
) {
  try {
    return await withTenantScope(db, actor.tenant_id, (scoped) =>
      scoped.transaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(llmConnections)
          .where(and(eq(llmConnections.tenant_id, actor.tenant_id), eq(llmConnections.id, id)))
          .for("update");
        if (!row) return "missing" as const;
        if (
          changes.base_url !== undefined &&
          changes.base_url !== row.base_url &&
          (row.transport.client_key_secret || row.transport.ca_secret) &&
          !changes.transport
        )
          return "tls_required" as const;
        if (
          (typeof changes.api_key === "string" || changes.transport) &&
          testedEndpoint !== (changes.base_url === undefined ? row.base_url : changes.base_url)
        )
          return "endpoint_changed" as const;
        if (changes.base_url === null && requiresAiConnectionUrl(row.kind))
          return "url_required" as const;
        if (
          changes.base_url !== undefined &&
          changes.base_url !== row.base_url &&
          row.secret_version !== null &&
          changes.api_key === undefined
        )
          return "key_required" as const;

        let secretName = row.secret_name;
        let secretVersion = row.secret_version;
        if (changes.api_key !== undefined) {
          if (isWorkspaceCredential(row)) return "workspace_credential" as const;
          const secret =
            changes.api_key === null
              ? null
              : await createSecretVersion(tx, {
                  name: connectionSecretName(actor.tenant_id, id),
                  value: changes.api_key,
                  created_by: actor.actor_id,
                });
          secretName = secret?.name ?? null;
          secretVersion = secret?.version ?? null;
        }
        const [updated] = await tx
          .update(llmConnections)
          .set({
            name: changes.name,
            base_url: changes.base_url,
            region: changes.region,
            transport: changes.transport
              ? await replaceConnectionTls(
                  tx,
                  actor.tenant_id,
                  id,
                  actor.actor_id,
                  row.transport,
                  changes.transport,
                )
              : undefined,
            secret_name: secretName,
            secret_version: secretVersion,
            ...((changes.base_url !== undefined && changes.base_url !== row.base_url) ||
            changes.api_key !== undefined ||
            changes.transport !== undefined
              ? { last_test_at: null, last_test_result: null }
              : {}),
            updated_at: new Date(),
          })
          .where(and(eq(llmConnections.tenant_id, actor.tenant_id), eq(llmConnections.id, id)))
          .returning();
        if (!updated) throw new Error("AI connection disappeared during update");
        if (changes.transport) await revokeConnectionTls(tx, actor.tenant_id, id, row.transport);
        if (
          changes.api_key !== undefined &&
          row.secret_name &&
          row.secret_version !== null &&
          !isWorkspaceCredential(row)
        ) {
          await revokeSecretVersion(tx, { name: row.secret_name, version: row.secret_version });
        }
        await auditAwait(
          {
            ...actor,
            action: AuditAction.SETTINGS_CHANGED,
            resource_type: "llm_connection",
            resource_id: id,
            metadata: { operation: "update", kind: row.kind },
          },
          tx,
        );
        return publicConnection(tx, updated);
      }),
    );
  } catch (error) {
    const cause =
      error instanceof Error
        ? (error.cause as { code?: string; constraint?: string } | undefined)
        : undefined;
    if (cause?.code === "23505" && cause.constraint === "llm_connections_tenant_name_uq")
      return "name_taken" as const;
    throw error;
  }
}

export async function deleteAiConnection(db: Executor, actor: ConnectionActor, id: string) {
  try {
    return await withTenantScope(db, actor.tenant_id, (scoped) =>
      scoped.transaction(async (tx) => {
        const [deleted] = await tx
          .delete(llmConnections)
          .where(and(eq(llmConnections.tenant_id, actor.tenant_id), eq(llmConnections.id, id)))
          .returning();
        if (!deleted) return false;
        await revokeConnectionTls(tx, actor.tenant_id, id, deleted.transport);
        if (
          deleted.secret_name &&
          deleted.secret_version !== null &&
          !isWorkspaceCredential(deleted)
        ) {
          await revokeSecretVersion(tx, {
            name: deleted.secret_name,
            version: deleted.secret_version,
          });
        }
        await auditAwait(
          {
            ...actor,
            action: AuditAction.SETTINGS_CHANGED,
            resource_type: "llm_connection",
            resource_id: deleted.id,
            metadata: { operation: "delete", kind: deleted.kind },
          },
          tx,
        );
        return true;
      }),
    );
  } catch (error) {
    const cause =
      error instanceof Error
        ? (error.cause as { code?: string; constraint?: string } | undefined)
        : undefined;
    if (cause?.code === "23503" && cause.constraint === "llm_role_routes_connection_fk")
      return "in_use" as const;
    throw error;
  }
}

export async function saveAiConnectionTest(
  db: Executor,
  tenantId: string,
  id: string,
  connection: {
    baseUrl: string | null;
    secretVersion: number | null;
    transportProfile: typeof llmConnections.$inferSelect.transport;
  },
  report: AiConnectionTestResult,
  actor: Omit<ConnectionActor, "tenant_id">,
  auditNote: Readonly<Record<string, unknown>> = {},
) {
  return withTenantScope(db, tenantId, (scoped) =>
    scoped.transaction(async (tx) => {
      const [saved] = await tx
        .update(llmConnections)
        .set({ last_test_at: new Date(), last_test_result: report })
        .where(
          and(
            eq(llmConnections.tenant_id, tenantId),
            eq(llmConnections.id, id),
            eq(llmConnections.transport, connection.transportProfile),
            connection.baseUrl === null
              ? isNull(llmConnections.base_url)
              : eq(llmConnections.base_url, connection.baseUrl),
            connection.secretVersion === null
              ? isNull(llmConnections.secret_version)
              : eq(llmConnections.secret_version, connection.secretVersion),
          ),
        )
        .returning();
      if (!saved) return null;
      await auditAwait(
        {
          tenant_id: tenantId,
          ...actor,
          action: AuditAction.SETTINGS_CHANGED,
          resource_type: "llm_connection",
          resource_id: id,
          metadata: {
            operation: "test",
            model: report.model,
            results: report.results,
            ...auditNote,
          },
        },
        tx,
      );
      return publicConnection(tx, saved);
    }),
  );
}
