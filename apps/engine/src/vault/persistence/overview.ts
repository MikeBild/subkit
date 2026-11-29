import type { VaultOverviewEntry, VaultOverviewFilter } from "@shared/vault-overview.ts";
import { cardExpiresAt } from "@shared/vault-validate.ts";
import { and, eq, gte, inArray, isNull, max, ne, notInArray, sql } from "drizzle-orm";
import { dottedPath, listConfigLeaves } from "../../config/index.ts";
import {
  chatWorkspaces,
  type Executor,
  llmConnections,
  llmUsage,
  outboundConnections,
  runtimeConfigRevisions,
  runtimeConfigState,
  runtimeSecretVersions,
  type ScopedTx,
  vaultItems,
  withTenantScope,
} from "../../db/index.ts";
import { onlineDeviceKeys } from "../../devices/index.ts";
import { CONFIG_STATE_KEY, settingSecretName } from "../../runtime-config/index.ts";
import type { VaultViewer } from "../core/vault-item.ts";
import { visibleTo } from "./store.ts";

const workspace = {
  scope: "workspace",
  owner_user_id: null,
  environment: null,
  last_used_at: null,
  expires_at: null,
  auto_renew: null,
  last_refreshed_at: null,
  refresh_failed_at: null,
} as const;

async function storedItems(
  tx: ScopedTx,
  tenant: string,
  viewer: VaultViewer,
  filter: VaultOverviewFilter,
): Promise<VaultOverviewEntry[]> {
  const { source, scope } = filter;
  if (scope === "instance") return [];
  if (source && source !== "vault" && source !== "connector" && source !== "template_client")
    return [];
  if (scope === "person" && !viewer.user_id) return [];
  const rows = await tx
    .select({
      id: vaultItems.id,
      name: vaultItems.name,
      kind: vaultItems.kind,
      mode: vaultItems.mode,
      expMonth: sql<unknown>`${vaultItems.fields}->'exp_month'`,
      expYear: sql<unknown>`${vaultItems.fields}->'exp_year'`,
      renewable: sql<boolean>`${vaultItems.oauth2_refresh_ciphertext} is not null`,
      owner_user_id: vaultItems.owner_user_id,
      environment: vaultItems.environment,
      last_used_at: vaultItems.last_used_at,
      expires_at: vaultItems.oauth2_expires_at,
      connector_id: vaultItems.connector_id,
      template_slug: vaultItems.template_slug,
    })
    .from(vaultItems)
    .where(
      and(
        eq(vaultItems.tenant_id, tenant),
        isNull(vaultItems.deleted_at),
        visibleTo(viewer),
        isNull(vaultItems.connection_id),
        scope === "workspace" ? isNull(vaultItems.owner_user_id) : undefined,
        scope === "person" && viewer.user_id
          ? eq(vaultItems.owner_user_id, viewer.user_id)
          : undefined,
        source === "vault"
          ? notInArray(vaultItems.kind, ["connector", "template_client"])
          : source
            ? eq(vaultItems.kind, source)
            : undefined,
      ),
    );
  return rows.map((row) => {
    const itemSource =
      row.kind === "connector" || row.kind === "template_client" ? row.kind : "vault";
    const expiry = row.kind === "card" ? cardExpiresAt(row.expMonth, row.expYear) : row.expires_at;
    let managePath = `/v1/vault/${row.id}`;
    if (row.connector_id) managePath = `/v1/connectors/${row.connector_id}/credentials`;
    if (row.template_slug)
      managePath = `/v1/connector-templates/${encodeURIComponent(row.template_slug)}/oauth-credentials`;
    return {
      ...workspace,
      id: row.id,
      name: row.name,
      source: itemSource,
      kind: itemSource === "vault" ? row.kind : row.mode,
      scope: row.owner_user_id ? "person" : "workspace",
      owner_user_id: row.owner_user_id,
      environment: row.environment,
      last_used_at: row.last_used_at?.toISOString() ?? null,
      expires_at: expiry?.toISOString() ?? null,
      auto_renew: row.mode === "oauth2" ? row.renewable : null,
      manage_path: managePath,
    };
  });
}

async function namedAiKeys(tx: ScopedTx, tenant: string): Promise<VaultOverviewEntry[]> {
  const keys = await tx
    .select({ id: llmConnections.id, name: llmConnections.name, lastUse: max(llmUsage.created_at) })
    .from(llmConnections)
    .innerJoin(
      runtimeSecretVersions,
      and(
        eq(llmConnections.secret_name, runtimeSecretVersions.name),
        eq(llmConnections.secret_version, runtimeSecretVersions.version),
      ),
    )
    .leftJoin(
      llmUsage,
      and(
        eq(llmUsage.tenant_id, tenant),
        eq(llmUsage.connection_id, llmConnections.id),
        eq(llmUsage.result, "success"),
        gte(llmUsage.created_at, runtimeSecretVersions.created_at),
      ),
    )
    .where(
      and(
        eq(llmConnections.tenant_id, tenant),
        eq(runtimeSecretVersions.tenant_id, tenant),
        ne(runtimeSecretVersions.name, settingSecretName(tenant, ["llm", "api_key"])),
        isNull(runtimeSecretVersions.revoked_at),
        isNull(runtimeSecretVersions.pending_since),
      ),
    )
    .groupBy(llmConnections.id, llmConnections.name);
  const transportRows = await tx
    .select({
      id: llmConnections.id,
      name: llmConnections.name,
      transport: llmConnections.transport,
    })
    .from(llmConnections)
    .where(
      and(eq(llmConnections.tenant_id, tenant), sql`${llmConnections.transport} <> '{}'::jsonb`),
    );
  const tlsItems = transportRows.flatMap(({ id, name, transport }) =>
    (["ca_secret", "client_cert_secret", "client_key_secret"] as const)
      .filter((kind) => Boolean(transport[kind]))
      .map((kind) => ({
        ...workspace,
        id: `${id}/${kind}`,
        name,
        source: "ai_connection" as const,
        kind,
        manage_path: `/v1/settings/ai/connections/${id}`,
      })),
  );
  return [
    ...tlsItems,
    ...keys.map(({ id, name, lastUse }) => ({
      ...workspace,
      id,
      name,
      source: "ai_connection" as const,
      last_used_at: lastUse?.toISOString() ?? null,
      kind: "api_key",
      manage_path: `/v1/settings/ai/connections/${id}`,
    })),
  ];
}

async function settingKeys(
  tx: ScopedTx,
  tenant: string | null,
  group: "llm" | "platform",
): Promise<VaultOverviewEntry[]> {
  const prefix = tenant ? `tenants.${tenant}.settings.` : "settings.";
  const paths = listConfigLeaves()
    .filter(
      (leaf) =>
        leaf.path[0] === group && leaf.meta.secret && (!tenant || leaf.meta.scope === "tenant"),
    )
    .map(dottedPath);
  if (!paths.length) return [];
  const secret = runtimeSecretVersions;
  const path = sql<string>`substr(${secret.name}, ${prefix.length + 1}::int)`;
  const document = tenant
    ? sql`(${runtimeConfigRevisions.document}->'tenants'->${tenant}::text)`
    : runtimeConfigRevisions.document;
  const binding = sql`${document} #>> string_to_array(${path}, '.')`;
  const rows = await tx
    .select({ path })
    .from(secret)
    .innerJoin(runtimeConfigState, eq(runtimeConfigState.key, CONFIG_STATE_KEY))
    .innerJoin(
      runtimeConfigRevisions,
      eq(runtimeConfigRevisions.revision, runtimeConfigState.active_revision),
    )
    .where(
      and(
        tenant ? eq(secret.tenant_id, tenant) : isNull(secret.tenant_id),
        inArray(
          secret.name,
          paths.map((p) => prefix + p),
        ),
        isNull(secret.revoked_at),
        isNull(secret.pending_since),
        sql`${binding} = 'secret://' || ${secret.name} || '/' || ${secret.version}::text`,
      ),
    );
  return rows.map(({ path }) => ({
    ...workspace,
    id: path,
    name: path,
    source: group === "llm" ? "ai_setting" : "channel_setting",
    scope: tenant ? "workspace" : "instance",
    kind: path.split(".").at(-1) ?? path,
    manage_path: `/v1/settings/${encodeURIComponent(path)}${tenant ? `?tenant=${tenant}` : ""}`,
  }));
}

async function outboundItems(tx: ScopedTx, tenant: string): Promise<VaultOverviewEntry[]> {
  const table = outboundConnections;
  const rows = await tx
    .select({
      id: table.id,
      name: table.name,
      used: table.last_used_at,
      expires: table.expires_at,
      auto_renew: sql<boolean>`${table.refresh_token_version} is not null`,
      refreshed: table.last_refreshed_at,
      failed: table.refresh_failed_at,
    })
    .from(table)
    .where(eq(table.tenant_id, tenant));
  return rows.map((row) => ({
    ...workspace,
    id: row.id,
    name: row.name,
    source: "outbound_connection",
    kind: "oauth2",
    last_used_at: row.used?.toISOString() ?? null,
    expires_at: row.expires?.toISOString() ?? null,
    auto_renew: row.auto_renew,
    last_refreshed_at: row.refreshed?.toISOString() ?? null,
    refresh_failed_at: row.failed?.toISOString() ?? null,
    manage_path: `/v1/connections/${row.id}`,
  }));
}

async function chatTokens(tx: ScopedTx, tenant: string): Promise<VaultOverviewEntry[]> {
  const rows = await tx
    .select({ id: chatWorkspaces.id, name: chatWorkspaces.workspace_id })
    .from(chatWorkspaces)
    .where(and(eq(chatWorkspaces.tenant_id, tenant), eq(chatWorkspaces.platform, "slack")));
  return rows.map(({ id, name }) => ({
    ...workspace,
    id,
    name,
    kind: "bot_token",
    source: "chat_workspace",
    manage_path: `/v1/chat/workspaces/${id}`,
  }));
}

export async function listVaultOverview(
  db: Executor,
  tenant: string,
  viewer: VaultViewer,
  filter: VaultOverviewFilter,
) {
  const includes = (
    source: VaultOverviewEntry["source"],
    permission: string,
    scope: VaultOverviewEntry["scope"] = "workspace",
  ) =>
    (!filter.scope || scope === filter.scope) &&
    (!filter.source || filter.source === source) &&
    viewer.permissions.has("vault:read") &&
    viewer.permissions.has(permission);
  return withTenantScope(db, tenant, async (tx) => {
    const items = await storedItems(tx, tenant, viewer, filter);
    if (viewer.user_id && includes("device", "device:read", "person")) {
      for (const device of await onlineDeviceKeys(tx, tenant, viewer.user_id)) {
        items.push({
          ...workspace,
          id: `${device.deviceId}/${device.key}`,
          name: device.name,
          kind: device.key,
          scope: "person",
          source: "device",
          owner_user_id: viewer.user_id,
          manage_path: `/v1/devices/${device.deviceId}`,
        });
      }
    }
    if (includes("ai_connection", "settings:read")) items.push(...(await namedAiKeys(tx, tenant)));
    if (includes("ai_setting", "settings:read"))
      items.push(...(await settingKeys(tx, tenant, "llm")));
    if (
      viewer.permissions.has("settings:read") &&
      includes("ai_setting", "settings:read:global", "instance")
    )
      items.push(...(await settingKeys(tx, null, "llm")));
    if (
      viewer.permissions.has("settings:read") &&
      includes("channel_setting", "settings:read:global", "instance")
    )
      items.push(...(await settingKeys(tx, null, "platform")));
    if (includes("chat_workspace", "chat_workspace:read"))
      items.push(...(await chatTokens(tx, tenant)));
    if (includes("outbound_connection", "connection:read"))
      items.push(...(await outboundItems(tx, tenant)));
    return items.sort(
      (a, b) =>
        a.name.localeCompare(b.name) ||
        a.source.localeCompare(b.source) ||
        a.scope.localeCompare(b.scope) ||
        a.id.localeCompare(b.id),
    );
  });
}
