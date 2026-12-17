import type { Resource, ResourceTemplateType } from "@modelcontextprotocol/client";
import type { Server } from "@modelcontextprotocol/server";
import { and, eq, isNull } from "drizzle-orm";
import { UNCATEGORIZED } from "../../api/catalog-metadata.ts";
import {
  AuditAction,
  auditAwait,
  bucketSize,
  FileDownloadedMetadataSchema,
} from "../../audit/index.ts";
import type { ResolvedPrincipal } from "../../auth/types.ts";
import * as connectorSvc from "../../connectors/service.ts";
import type { Db } from "../../db/client.ts";
import { executionFixtures, executions, files } from "../../db/index.ts";
import { executionVisibleToPrincipal } from "../../execution/execution-owner.ts";
import { isSensitivePayload } from "../../execution/sensitive-payload.ts";
import { isTextLike } from "../../files/content-type.ts";
import { storedFileForRead } from "../../files/public/stored-files.ts";
import { storageKey } from "../../files/resolver.ts";
import { resolveFileEgress } from "../../identity/index.ts";
import * as knowledgeSvc from "../../knowledge/service.ts";
import { logger } from "../../logging/index.ts";
import { buildOperatorHealthDigest } from "../../operator/health-digest.ts";
import { globalEmitter, type PubSubEmitter } from "../../pubsub/emitter.ts";
import type { EventEnvelope } from "../../pubsub/types.ts";
import { can } from "../../rbac/index.ts";
import * as skillCandidateSvc from "../../skill-candidates/service.ts";
import { getObjectStore } from "../../storage/object-store.ts";
import * as workflowSvc from "../../workflows/service.ts";
import {
  executionApp,
  executionAppAvailable,
  readExecutionApp,
} from "../adapters/execution-app.ts";
import { resourceNotFound } from "../transports/protocol-errors.ts";
import { renderKnowledgeResourceText } from "./knowledge-resource.ts";
import { readOffloadedExecutionResource } from "./offloaded-resource.ts";
import { paginate } from "./pagination.ts";

function catalogResourceDescription(
  category: string,
  description: string | null,
  fallback: string,
): string {
  const text = description?.trim() || fallback;
  return category && category !== UNCATEGORIZED ? `[${category}] ${text}` : text;
}

import { getSkill, readSkillResource, resourcePath } from "../../skills/index.ts";
import { isUuid } from "../../utils/index.ts";
import { readPublishedSkillResource } from "../adapters/skills.ts";

interface RegisterResourcesParams {
  server: Server;
  db: Db;
  principal: ResolvedPrincipal;
  emitter?: PubSubEmitter;
}

function connectorUri(id: string): string {
  return `connector://${id}`;
}
function knowledgeUri(id: string): string {
  return `knowledge://${id}`;
}
function skillCandidateUri(id: string): string {
  return `skill-candidate://${id}`;
}
function workflowUri(id: string): string {
  return `workflow://${id}`;
}
function fileUri(id: string): string {
  return `file://${id}`;
}

const OPERATOR_HEALTH_DIGEST_URI = "subkit://operator/health-digest";
const FILE_RESOURCE_MAX_BYTES = 8 * 1024 * 1024;

function resourceRefused(message: string): Error {
  const err = new Error(message) as Error & { code?: number };
  err.code = -32001;
  return err;
}

const subscriptionResources = [
  { prefix: "connector://", permission: "connector:read", type: "connector" },
  { prefix: "knowledge://", permission: "knowledge:read", type: "knowledge" },
  { prefix: "skill-candidate://", permission: "skill:read", type: "skill_candidate" },
  { prefix: "workflow://", permission: "workflow:read", type: "workflow" },
  { prefix: "file://", permission: "file:read", type: "file" },
] as const;

function subscriptionResource(uri: string) {
  const resource = subscriptionResources.find((entry) => uri.startsWith(entry.prefix));
  if (!resource) return null;
  const id = uri.slice(resource.prefix.length);
  return id ? { permission: resource.permission, resource: { type: resource.type, id } } : null;
}

const SUBSCRIBE_CAP = 256;
const RESOURCE_LIST_CHANGED_DEBOUNCE_MS = 250;

export function registerResourcesCapability(p: RegisterResourcesParams): void {
  const { server, db, principal } = p;
  const emitter = p.emitter ?? globalEmitter;
  const subscribed = new Set<string>();
  let listChangedTimer: ReturnType<typeof setTimeout> | undefined;

  function scheduleResourceListChanged(): void {
    if (listChangedTimer) return;
    listChangedTimer = setTimeout(() => {
      listChangedTimer = undefined;
      void server.sendResourceListChanged().catch((err: unknown) => {
        logger.warn({
          module: "mcp",
          action: "mcp.resources.list_changed.failed",
          msg: "failed to send mcp resources list_changed",
          error: err instanceof Error ? err.message : String(err),
        });
      });
    }, RESOURCE_LIST_CHANGED_DEBOUNCE_MS);
    listChangedTimer.unref?.();
  }

  async function forwardIfSubscribed(args: {
    event: EventEnvelope<unknown>;
    uri: string;
  }): Promise<void> {
    if (args.event.tenant_id !== principal.tenant_id || principal.product_id) return;
    const access = subscriptionResource(args.uri);
    if (!access) return;
    const decision = await can(db, {
      tenant_id: principal.tenant_id,
      principal,
      ...access,
      quiet: true,
    });
    if (!decision.allow) return;
    scheduleResourceListChanged();
    if (!subscribed.has(args.uri)) return;
    try {
      await server.sendResourceUpdated({ uri: args.uri });
      logger.debug({
        module: "mcp",
        action: "mcp.resource.updated",
        msg: "mcp resource update notification sent",
        uri: args.uri,
        event_type: args.event.type,
      });
    } catch (err) {
      logger.warn({
        module: "mcp",
        action: "mcp.resource.updated.failed",
        msg: "failed to send mcp resource update",
        uri: args.uri,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const offConnectorOauth = emitter.on("connector.oauth", async (event: EventEnvelope<unknown>) => {
    const payload = (event.payload ?? {}) as { connector_id?: string };
    if (payload.connector_id)
      await forwardIfSubscribed({ event, uri: connectorUri(payload.connector_id) });
  });

  const offWorkflowLifecycle = emitter.on(
    "workflow.lifecycle",
    async (event: EventEnvelope<unknown>) => {
      const payload = (event.payload ?? {}) as { workflow_id?: string };
      if (payload.workflow_id)
        await forwardIfSubscribed({ event, uri: workflowUri(payload.workflow_id) });
    },
  );

  const offNotification = emitter.on(
    "notification.emitted",
    async (event: EventEnvelope<unknown>) => {
      const payload = (event.payload ?? {}) as Record<string, unknown>;
      if (typeof payload.knowledge_source_id === "string")
        await forwardIfSubscribed({ event, uri: knowledgeUri(payload.knowledge_source_id) });
      if (typeof payload.skill_candidate_id === "string")
        await forwardIfSubscribed({ event, uri: skillCandidateUri(payload.skill_candidate_id) });
      if (typeof payload.file_id === "string")
        await forwardIfSubscribed({ event, uri: fileUri(payload.file_id) });
    },
  );

  const priorOnClose = server.onclose;
  server.onclose = (): void => {
    offConnectorOauth();
    offNotification();
    offWorkflowLifecycle();
    subscribed.clear();
    if (listChangedTimer) {
      clearTimeout(listChangedTimer);
      listChangedTimer = undefined;
    }
    if (typeof priorOnClose === "function") {
      try {
        priorOnClose();
      } catch {}
    }
  };

  server.registerCapabilities({
    resources: { listChanged: true, subscribe: true },
  });

  server.setRequestHandler("resources/list", async (req) => {
    const { rows: items } = await connectorSvc.listConnectors(principal.tenant_id, {}, db);
    const resources: Resource[] = (await executionAppAvailable()) ? [executionApp] : [];
    for (const cn of items) {
      if (principal.allowed_connectors && principal.allowed_connectors !== "all") {
        if (!principal.allowed_connectors.includes(cn.id)) continue;
      }
      const decision = await can(db, {
        tenant_id: principal.tenant_id,
        principal,
        permission: "connector:read",
        resource: { type: "connector", id: cn.id },
        quiet: true,
      });
      if (!decision.allow) continue;
      resources.push({
        uri: connectorUri(cn.id),
        name: cn.display_name,
        title: cn.display_name,
        description: catalogResourceDescription(
          cn.category,
          cn.description,
          `${cn.driver} (${cn.environment})`,
        ),
        mimeType: "application/json",
      });
    }
    const knowledgeSources = await knowledgeSvc.listKnowledgeSources(
      { tenant_id: principal.tenant_id, status: "active" },
      db,
    );
    for (const ks of knowledgeSources) {
      const decision = await can(db, {
        tenant_id: principal.tenant_id,
        principal,
        permission: "knowledge:read",
        resource: { type: "knowledge", id: ks.id },
        quiet: true,
      });
      if (!decision.allow) continue;
      resources.push({
        uri: knowledgeUri(ks.id),
        name: ks.name,
        title: ks.name,
        description: catalogResourceDescription(
          ks.category,
          ks.description,
          `Knowledge (${ks.scope}): ${ks.source_uri}`,
        ),
        mimeType: "text/markdown",
      });
    }

    const candidates = await skillCandidateSvc.listSkillCandidates(
      { tenant_id: principal.tenant_id, status: "proposed" },
      db,
    );
    for (const sc of candidates) {
      const decision = await can(db, {
        tenant_id: principal.tenant_id,
        principal,
        permission: "skill:read",
        resource: { type: "skill_candidate", id: sc.id },
        quiet: true,
      });
      if (!decision.allow) continue;
      resources.push({
        uri: skillCandidateUri(sc.id),
        name: `Suggestion: ${sc.title}`,
        title: sc.title,
        description: `${sc.pattern_kind} (${sc.confidence}) — ${sc.body.slice(0, 120)}`,
        mimeType: "application/json",
      });
    }

    const { rows: workflowList } = await workflowSvc.listWorkflowSummaries(
      principal.tenant_id,
      { status: "active" },
      db,
    );
    for (const wf of workflowList) {
      if (principal.allowed_workflows && principal.allowed_workflows !== "all") {
        if (!principal.allowed_workflows.includes(wf.id)) continue;
      }
      const decision = await can(db, {
        tenant_id: principal.tenant_id,
        principal,
        permission: "workflow:read",
        resource: { type: "workflow", id: wf.id },
        quiet: true,
      });
      if (!decision.allow) continue;
      resources.push({
        uri: workflowUri(wf.id),
        name: wf.name,
        title: wf.name,
        description: catalogResourceDescription(
          wf.category,
          wf.description,
          `Workflow (${wf.slug}) — v${wf.current_version ?? 0}, ${wf.step_count} steps`,
        ),
        mimeType: "application/json",
      });
    }

    const fileRows = await db
      .select({
        id: files.id,
        filename: files.filename,
        content_type: files.content_type,
        size_bytes: files.size_bytes,
        description: files.description,
        category: files.category,
      })
      .from(files)
      .where(
        and(
          eq(files.tenant_id, principal.tenant_id),
          eq(files.status, "ready"),
          isNull(files.deleted_at),
        ),
      );
    for (const f of fileRows) {
      const decision = await can(db, {
        tenant_id: principal.tenant_id,
        principal,
        permission: "file:read",
        resource: { type: "file", id: f.id },
        quiet: true,
      });
      if (!decision.allow) continue;
      resources.push({
        uri: fileUri(f.id),
        name: f.filename,
        title: f.filename,
        description: catalogResourceDescription(
          f.category,
          f.description,
          `File (${f.content_type ?? "application/octet-stream"}, ${f.size_bytes} bytes)`,
        ),
        mimeType: f.content_type ?? "application/octet-stream",
        size: f.size_bytes,
      });
    }

    const digestDecision = await can(db, {
      tenant_id: principal.tenant_id,
      principal,
      permission: "stats:read",
      quiet: true,
    });
    if (digestDecision.allow) {
      resources.push({
        uri: OPERATOR_HEALTH_DIGEST_URI,
        name: "Operator health digest",
        title: "Operator health digest",
        description:
          "Deterministic, LLM-free summary of failing runs, pending self-healing fixes, and leading-indicator risk signals.",
        mimeType: "application/json",
      });
    }

    const page = paginate("resources/list", resources, req.params?.cursor);
    return {
      resources: page.page,
      ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}),
    };
  });

  server.setRequestHandler("resources/templates/list", async (req) => {
    const templates: ResourceTemplateType[] = [];
    const checks: Array<{
      permission: string;
      template: ResourceTemplateType;
    }> = [
      {
        permission: "connector:read",
        template: {
          uriTemplate: "connector://{id}",
          name: "Connector",
          title: "Connector",
          description: "Tenant connector metadata without credentials.",
          mimeType: "application/json",
        },
      },
      {
        permission: "knowledge:read",
        template: {
          uriTemplate: "knowledge://{id}",
          name: "Knowledge source",
          title: "Knowledge source",
          description: "Tenant knowledge source metadata.",
          mimeType: "application/json",
        },
      },
      {
        permission: "skill:read",
        template: {
          uriTemplate: "skill-resource://{id}/{version}/{+path}",
          name: "Skill resource",
          title: "Skill resource",
          description: "Read one file of a published skill version.",
        },
      },
      {
        permission: "skill:read",
        template: {
          uriTemplate: "skill-candidate://{id}",
          name: "Skill candidate",
          title: "Skill candidate",
          description: "Proposed skill improvement awaiting operator approval.",
          mimeType: "application/json",
        },
      },
      {
        permission: "workflow:read",
        template: {
          uriTemplate: "workflow://{id}",
          name: "Workflow",
          title: "Workflow",
          description: "Committed workflow definition.",
          mimeType: "application/json",
        },
      },
      {
        permission: "file:read",
        template: {
          uriTemplate: "file://{id}",
          name: "File",
          title: "File",
          description: "Tenant file metadata and content.",
          mimeType: "application/octet-stream",
        },
      },
      {
        permission: "execution:read",
        template: {
          uriTemplate: "fixture://{id}",
          name: "Execution fixture",
          title: "Execution fixture",
          description: "Offloaded execution payload returned from a tool result.",
          mimeType: "application/json",
        },
      },
      {
        permission: "stats:read",
        template: {
          uriTemplate: OPERATOR_HEALTH_DIGEST_URI,
          name: "Operator health digest",
          title: "Operator health digest",
          description: "Singleton tenant operator health digest.",
          mimeType: "application/json",
        },
      },
    ];
    for (const check of checks) {
      const decision = await can(db, {
        tenant_id: principal.tenant_id,
        principal,
        permission: check.permission,
        quiet: true,
      });
      if (decision.allow) templates.push(check.template);
    }
    const page = paginate("resources/templates/list", templates, req.params?.cursor);
    return {
      resourceTemplates: page.page,
      ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}),
    };
  });

  server.setRequestHandler("resources/read", async (req) => {
    const uri = req.params.uri;
    if (uri === executionApp.uri) {
      const resource = await readExecutionApp();
      if (!resource) throw resourceNotFound(uri, "Execution result view unavailable");
      return { contents: [resource] };
    }

    if (uri.startsWith("skill://")) {
      const resource = await readPublishedSkillResource(db, principal, uri);
      if (!resource) throw resourceNotFound(uri, "Unknown published skill resource");
      return { contents: [{ uri, ...resource }] };
    }

    if (uri === OPERATOR_HEALTH_DIGEST_URI) {
      const decision = await can(db, {
        tenant_id: principal.tenant_id,
        principal,
        permission: "stats:read",
      });
      if (!decision.allow) {
        const err = new Error(decision.reason ?? "permission_denied") as Error & { code?: number };
        err.code = -32001;
        throw err;
      }
      const digest = await buildOperatorHealthDigest(db, principal);
      return {
        contents: [
          {
            uri,
            mimeType: "application/json",
            text: JSON.stringify(digest, null, 2),
          },
        ],
      };
    }

    if (uri.startsWith("file://")) {
      const fid = uri.slice("file://".length);
      const access = await storedFileForRead(db, principal.tenant_id, fid);
      if (!access.ok) {
        if (access.code === "file_not_found") throw resourceNotFound(uri, `file not found: ${fid}`);
        throw resourceRefused(access.message);
      }
      const row = access.row;
      const decision = await can(db, {
        tenant_id: principal.tenant_id,
        principal,
        permission: "file:read",
        resource: { type: "file", id: row.id },
      });
      if (!decision.allow) {
        const err = new Error(decision.reason ?? "permission_denied") as Error & {
          code?: number;
        };
        err.code = -32001;
        throw err;
      }
      const egress = await resolveFileEgress(db, principal.tenant_id, row.id);
      if (egress.mode !== "allow")
        throw resourceRefused(
          "This file needs a person's approval under the Egress rule before it leaves SubKit. Call the download_file or read_file tool with this file; it asks for the approval.",
        );
      if (row.size_bytes > FILE_RESOURCE_MAX_BYTES)
        throw resourceRefused(
          `The file is larger than ${FILE_RESOURCE_MAX_BYTES / (1024 * 1024)} MB, too large to send as a resource. Call the download_file tool with this file for a download link.`,
        );
      await auditAwait(
        {
          tenant_id: principal.tenant_id,
          actor_type: principal.kind === "user" ? "user" : "system_account",
          actor_id: principal.id,
          action: AuditAction.FILE_DOWNLOADED,
          resource_type: "file",
          resource_id: row.id,
          result: "success",
          metadata: FileDownloadedMetadataSchema.parse({
            file_id: row.id,
            content_type: row.content_type,
            size_bytes_bucket: bucketSize(row.size_bytes),
            range: false,
            request_source: "mcp",
          }),
        },
        db,
      );
      const stream = await getObjectStore().openRead(storageKey(row.storage_uri));
      const chunks: Uint8Array[] = [];
      for await (const chunk of stream) chunks.push(chunk);
      const buf = Buffer.concat(chunks);
      const mimeType = row.content_type ?? "application/octet-stream";
      const body = isTextLike(row.content_type)
        ? { uri, mimeType, text: buf.toString("utf8") }
        : { uri, mimeType, blob: buf.toString("base64") };
      return { contents: [body] };
    }

    if (uri.startsWith("knowledge://")) {
      const id = uri.slice("knowledge://".length);
      const ks = await knowledgeSvc.getKnowledgeSource(principal.tenant_id, id, db);
      if (!ks) throw resourceNotFound(uri, `knowledge source not found: ${id}`);
      const decision = await can(db, {
        tenant_id: principal.tenant_id,
        principal,
        permission: "knowledge:read",
        resource: { type: "knowledge", id: ks.id },
      });
      if (!decision.allow) {
        const err = new Error(decision.reason ?? "permission_denied") as Error & { code?: number };
        err.code = -32001;
        throw err;
      }
      const text = await renderKnowledgeResourceText(ks, principal.tenant_id, db);
      return {
        contents: [{ uri, mimeType: "text/markdown", text }],
      };
    }

    if (uri.startsWith("skill-resource://")) {
      const [, id, number, path] = /^skill-resource:\/\/([^/]+)\/([0-9]+)\/(.+)$/.exec(uri) ?? [];
      if (!id || !isUuid(id) || !number || !path || !resourcePath.safeParse(path).success)
        throw resourceNotFound(uri, "Unknown skill resource");
      const decision = await can(db, {
        tenant_id: principal.tenant_id,
        principal,
        permission: "skill:read",
        resource: { type: "skill", id },
      });
      if (!decision.allow) throw resourceNotFound(uri, "Unknown skill resource");
      const skill = await getSkill(principal.tenant_id, id, db);
      const version = Number(number);
      if (skill?.status !== "active" || version < 1 || version > skill.version)
        throw resourceNotFound(uri, "Unknown skill version");
      const file = await readSkillResource(db, principal.tenant_id, id, version, path);
      if (!file) throw resourceNotFound(uri, "Unknown skill resource");
      return { contents: [{ uri, mimeType: file.media_type, blob: file.content_base64 }] };
    }

    if (uri.startsWith("skill-candidate://")) {
      const id = uri.slice("skill-candidate://".length);
      const sc = await skillCandidateSvc.getSkillCandidate(principal.tenant_id, id, db);
      if (!sc) throw resourceNotFound(uri, `skill candidate not found: ${id}`);
      const decision = await can(db, {
        tenant_id: principal.tenant_id,
        principal,
        permission: "skill:read",
        resource: { type: "skill_candidate", id: sc.id },
      });
      if (!decision.allow) {
        const err = new Error(decision.reason ?? "permission_denied") as Error & { code?: number };
        err.code = -32001;
        throw err;
      }
      return {
        contents: [
          {
            uri,
            mimeType: "application/json",
            text: JSON.stringify(
              {
                id: sc.id,
                title: sc.title,
                body: sc.body,
                pattern_kind: sc.pattern_kind,
                confidence: sc.confidence,
                evidence_count: sc.evidence_count,
                scope: sc.scope,
                status: sc.status,
              },
              null,
              2,
            ),
          },
        ],
      };
    }

    if (uri.startsWith("workflow://")) {
      const id = uri.slice("workflow://".length);
      const wf = await workflowSvc.getWorkflow(principal.tenant_id, id, db);
      if (!wf) throw resourceNotFound(uri, `workflow not found: ${id}`);
      const decision = await can(db, {
        tenant_id: principal.tenant_id,
        principal,
        permission: "workflow:read",
        resource: { type: "workflow", id: wf.id },
      });
      if (!decision.allow) {
        const err = new Error(decision.reason ?? "permission_denied") as Error & {
          code?: number;
        };
        err.code = -32001;
        throw err;
      }
      return {
        contents: [
          {
            uri,
            mimeType: "application/json",
            text: JSON.stringify(
              {
                id: wf.id,
                slug: wf.slug,
                name: wf.name,
                description: wf.description,
                category: wf.category,
                lifecycle: wf.lifecycle,
                current_version: wf.current_version,
                definition: wf.definition,
              },
              null,
              2,
            ),
          },
        ],
      };
    }

    if (uri.startsWith("s3://")) {
      const { executionId, body } = await readOffloadedExecutionResource(db, principal, uri);
      logger.debug({
        module: "mcp",
        action: "mcp.resource.read",
        msg: "mcp read object-store offload",
        execution_id: executionId,
      });
      return {
        contents: [
          {
            uri,
            mimeType: "application/json",
            text: JSON.stringify(body),
          },
        ],
      };
    }

    if (uri.startsWith("fixture://")) {
      const id = uri.slice("fixture://".length);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
        throw new Error(`invalid fixture id: ${id}`);
      }
      const rows = await db
        .select({
          id: executionFixtures.id,
          execution_id: executionFixtures.execution_id,
          body: executionFixtures.body,
          kind: executionFixtures.kind,
          byte_size: executionFixtures.byte_size,
        })
        .from(executionFixtures)
        .where(
          and(eq(executionFixtures.tenant_id, principal.tenant_id), eq(executionFixtures.id, id)),
        )
        .limit(1);
      const row = rows[0];
      if (!row) throw resourceNotFound(uri, `fixture not found: ${id}`);
      if (row.kind === "offload" && !row.execution_id) {
        const { body } = await readOffloadedExecutionResource(db, principal, uri);
        return { contents: [{ uri, mimeType: "application/json", text: JSON.stringify(body) }] };
      }
      if (!row.execution_id && principal.product_id)
        throw resourceNotFound(uri, "fixture not found");
      if (row.execution_id) {
        const [owner] = await db
          .select({
            caller: executions.caller_context,
            input: executions.input,
            result: executions.sensitive_result,
          })
          .from(executions)
          .where(
            and(eq(executions.tenant_id, principal.tenant_id), eq(executions.id, row.execution_id)),
          )
          .limit(1);
        if (
          !owner ||
          !executionVisibleToPrincipal(owner.caller, principal) ||
          isSensitivePayload(owner.input) ||
          isSensitivePayload(owner.result)
        )
          throw resourceNotFound(uri, "fixture not found");
        const decision = await can(db, {
          tenant_id: principal.tenant_id,
          principal,
          permission: "execution:read",
          resource: { type: "execution", id: row.execution_id },
        });
        if (!decision.allow) {
          const err = new Error(decision.reason ?? "permission_denied") as Error & {
            code?: number;
          };
          err.code = -32001;
          throw err;
        }
      }
      logger.debug({
        module: "mcp",
        action: "mcp.resource.read",
        msg: "mcp read fixture",
        fixture_id: row.id,
        execution_id: row.execution_id ?? null,
        kind: row.kind,
        bytes: row.byte_size ?? null,
      });
      return {
        contents: [
          {
            uri,
            mimeType: "application/json",
            text: JSON.stringify(row.body ?? null),
          },
        ],
      };
    }

    if (!uri.startsWith("connector://")) {
      throw new Error(`unsupported uri: ${uri}`);
    }
    const id = uri.slice("connector://".length);
    const cn = await connectorSvc.getConnector(principal.tenant_id, id, db);
    if (!cn) {
      throw resourceNotFound(uri, `connector not found: ${id}`);
    }
    const decision = await can(db, {
      tenant_id: principal.tenant_id,
      principal,
      permission: "connector:read",
      resource: { type: "connector", id: cn.id },
    });
    if (!decision.allow) {
      const err = new Error(decision.reason ?? "permission_denied") as Error & {
        code?: number;
      };
      err.code = -32001;
      throw err;
    }
    logger.debug({
      module: "mcp",
      action: "mcp.resource.read",
      msg: "mcp read connector",
      connector_id: cn.id,
      principal_id: principal.id,
    });
    const body = {
      id: cn.id,
      name: cn.display_name,
      slug: cn.slug,
      driver: cn.driver,
      environment: cn.environment,
      auth_type: cn.auth_type,
      base_url: cn.base_url,
    };
    return {
      contents: [
        {
          uri,
          mimeType: "application/json",
          text: JSON.stringify(body, null, 2),
        },
      ],
    };
  });

  server.setRequestHandler("resources/subscribe", async (req) => {
    const uri = req.params.uri;
    const access = subscriptionResource(uri);
    if (!access) {
      logger.debug({
        module: "mcp",
        action: "mcp.resource.subscribe.rejected",
        msg: "subscribe rejected — unsupported uri prefix",
        uri,
        principal_id: principal.id,
      });
      return {};
    }
    if (principal.product_id) return {};
    const decision = await can(db, {
      tenant_id: principal.tenant_id,
      principal,
      ...access,
      quiet: true,
    });
    if (!decision.allow) return {};
    if (!subscribed.has(uri) && subscribed.size >= SUBSCRIBE_CAP) {
      logger.warn({
        module: "mcp",
        action: "mcp.resource.subscribe.capped",
        msg: "subscribe rejected — per-session cap reached",
        uri,
        cap: SUBSCRIBE_CAP,
        principal_id: principal.id,
      });
      return {};
    }
    subscribed.add(uri);
    return {};
  });
  server.setRequestHandler("resources/unsubscribe", async (req) => {
    subscribed.delete(req.params.uri);
    return {};
  });
}
