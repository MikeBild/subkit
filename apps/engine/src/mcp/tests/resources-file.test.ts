import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type {
  ListResourcesRequest,
  ListResourcesResult,
  ReadResourceRequest,
  ReadResourceResult,
} from "@modelcontextprotocol/client";
import { eq } from "drizzle-orm";
import type { ResolvedPrincipal } from "../../auth/types.ts";
import { conversations, externalApprovalPolicies, files } from "../../db/schema/index.ts";
import { attachInlineForTest } from "../../files/test-helpers.ts";
import { createHttpTestServer, type HttpTestServer } from "../../http/tests/setup.ts";
import { PACKAGE_CONTENT_TYPE } from "../../identity/index.ts";
import { PubSubEmitter } from "../../pubsub/emitter.ts";
import { FROZEN_NOW } from "../../test-helpers/determinism/clock.ts";
import { createDeterministicUuidFactory } from "../../test-helpers/determinism/ids.ts";
import { registerResourcesCapability } from "../capabilities/resources.ts";

const uuid = createDeterministicUuidFactory(0x3c9f11);

type RequestHandlerEntry = {
  method: string;
  handler: (req: unknown) => Promise<unknown>;
};

interface StubServer {
  setRequestHandler: (method: string, handler: (req: unknown) => Promise<unknown>) => void;
  registerCapabilities: (caps: unknown) => void;
  sendResourceUpdated: (p: { uri: string }) => Promise<void>;
  onclose?: () => void;
  handlers: RequestHandlerEntry[];
}

function newStub(): StubServer {
  const handlers: RequestHandlerEntry[] = [];
  return {
    handlers,
    setRequestHandler(method, handler) {
      handlers.push({ method, handler });
    },
    registerCapabilities: () => {},
    sendResourceUpdated: async () => {},
  };
}

function handlerFor(stub: StubServer, method: string) {
  const e = stub.handlers.find((h) => h.method === method);
  if (!e) throw new Error(`no handler for ${method}`);
  return e.handler;
}

let srv: HttpTestServer;
let conversation_id: string;

beforeAll(async () => {
  srv = await createHttpTestServer("mcp-resources-file");

  const [conv] = await srv.db
    .insert(conversations)
    .values({ tenant_id: srv.tenantId, status: "active" })
    .returning();
  if (!conv) throw new Error("seed conversation");
  conversation_id = conv.id;
}, 60_000);

afterAll(async () => {
  await srv.cleanup();
}, 30_000);

async function setWorkspaceEgress(mode: "ask" | "allow"): Promise<void> {
  await srv.db
    .delete(externalApprovalPolicies)
    .where(eq(externalApprovalPolicies.tenant_id, srv.tenantId));
  await srv.db.insert(externalApprovalPolicies).values({
    tenant_id: srv.tenantId,
    revision: 1,
    rules: [
      {
        class: "egress" as const,
        area: "workspace" as const,
        connector_id: null,
        operation: null,
        mode,
      },
    ],
  });
}

function readerFor(principal: ResolvedPrincipal = makePrincipal()) {
  const stub = newStub();
  registerResourcesCapability({
    server: stub as never,
    db: srv.db,
    principal,
    emitter: new PubSubEmitter(),
  });
  const read = handlerFor(stub, "resources/read");
  return (uri: string) =>
    read({ method: "resources/read", params: { uri } } satisfies ReadResourceRequest);
}

async function storedText(name: string, content: string) {
  return attachInlineForTest({
    db: srv.db,
    tenant_id: srv.tenantId,
    conversation_id,
    filename: `${name}.txt`,
    content,
    content_type: "text/plain",
    slug: `${name}-${uuid().slice(0, 8)}`,
  });
}

function makePrincipal(overrides: Partial<ResolvedPrincipal> = {}): ResolvedPrincipal {
  return {
    id: uuid(),
    tenant_id: srv.tenantId,
    kind: "user",
    email: "admin@mcp-file.local",
    roles: ["admin"],
    provider: "api_key",
    scopes: ["*"],
    ...overrides,
  };
}

describe("MCP file:// resource", () => {
  test("read_resource returns text content for a text/plain file", async () => {
    await setWorkspaceEgress("allow");
    const att = await attachInlineForTest({
      db: srv.db,
      tenant_id: srv.tenantId,
      conversation_id,
      filename: "mcp-read.txt",
      content: "mcp-content-hello",
      content_type: "text/plain",
      slug: `mcp-read-${uuid().slice(0, 8)}`,
    });

    const stub = newStub();
    registerResourcesCapability({
      server: stub as never,
      db: srv.db,
      principal: makePrincipal(),
      emitter: new PubSubEmitter(),
    });

    const readHandler = handlerFor(stub, "resources/read");
    const req: ReadResourceRequest = {
      method: "resources/read",
      params: { uri: `file://${att.file_uuid}` },
    };
    const result = (await readHandler(req)) as ReadResourceResult;
    expect(result.contents).toHaveLength(1);
    const c = result.contents[0]!;
    expect(c.uri).toBe(`file://${att.file_uuid}`);
    expect((c as { text?: string }).text).toBe("mcp-content-hello");
    expect(c.mimeType).toBe("text/plain");
  });

  test("list_resources includes ready file UUID", async () => {
    const att = await attachInlineForTest({
      db: srv.db,
      tenant_id: srv.tenantId,
      conversation_id,
      filename: "mcp-listed.txt",
      content: "listed-content",
      slug: `mcp-listed-${uuid().slice(0, 8)}`,
    });

    const stub = newStub();
    registerResourcesCapability({
      server: stub as never,
      db: srv.db,
      principal: makePrincipal(),
      emitter: new PubSubEmitter(),
    });

    const listHandler = handlerFor(stub, "resources/list");
    const req: ListResourcesRequest = { method: "resources/list", params: {} };
    const result = (await listHandler(req)) as ListResourcesResult;
    const uris = result.resources.map((r) => r.uri);
    expect(uris).toContain(`file://${att.file_uuid}`);
  });

  test("soft-deleted files NOT in list_resources", async () => {
    const att = await attachInlineForTest({
      db: srv.db,
      tenant_id: srv.tenantId,
      conversation_id,
      filename: "mcp-deleted.txt",
      content: "deleted-content",
      slug: `mcp-deleted-${uuid().slice(0, 8)}`,
    });

    await srv.db
      .update(files)
      .set({ deleted_at: new Date(FROZEN_NOW) })
      .where(eq(files.id, att.file_uuid));

    const stub = newStub();
    registerResourcesCapability({
      server: stub as never,
      db: srv.db,
      principal: makePrincipal(),
      emitter: new PubSubEmitter(),
    });

    const listHandler = handlerFor(stub, "resources/list");
    const req: ListResourcesRequest = { method: "resources/list", params: {} };
    const result = (await listHandler(req)) as ListResourcesResult;
    const uris = result.resources.map((r) => r.uri);
    expect(uris).not.toContain(`file://${att.file_uuid}`);
  });

  test("read_resource for unknown fid → throws", async () => {
    const stub = newStub();
    registerResourcesCapability({
      server: stub as never,
      db: srv.db,
      principal: makePrincipal(),
      emitter: new PubSubEmitter(),
    });

    const readHandler = handlerFor(stub, "resources/read");
    const req: ReadResourceRequest = {
      method: "resources/read",
      params: { uri: `file://${uuid()}` },
    };
    await expect(readHandler(req)).rejects.toThrow();
  });
});

describe("MCP file:// resource follows the same checks as read_file", () => {
  test("without an Egress allow rule the file is not sent and the reader is pointed to the tools", async () => {
    await setWorkspaceEgress("ask");
    const att = await storedText("egress-ask", "egress-secret-body");
    const read = readerFor();
    const outcome = read(`file://${att.file_uuid}`);
    await expect(outcome).rejects.toThrow(/download_file/);
    await setWorkspaceEgress("allow");
    const result = (await read(`file://${att.file_uuid}`)) as ReadResourceResult;
    expect((result.contents[0] as { text?: string }).text).toBe("egress-secret-body");
  });

  test("a file the malware scan flagged is refused", async () => {
    await setWorkspaceEgress("allow");
    const att = await storedText("flagged", "flagged-body");
    await srv.db.update(files).set({ status: "failed" }).where(eq(files.id, att.file_uuid));
    await expect(readerFor()(`file://${att.file_uuid}`)).rejects.toThrow(/malware/);
  });

  test("a file that is still being checked is refused", async () => {
    await setWorkspaceEgress("allow");
    const att = await storedText("pending", "pending-body");
    await srv.db.update(files).set({ status: "pending" }).where(eq(files.id, att.file_uuid));
    await expect(readerFor()(`file://${att.file_uuid}`)).rejects.toThrow(/still being checked/);
  });

  test("a workspace package is not served as a file", async () => {
    await setWorkspaceEgress("allow");
    const att = await storedText("package", "package-body");
    await srv.db
      .update(files)
      .set({ content_type: PACKAGE_CONTENT_TYPE })
      .where(eq(files.id, att.file_uuid));
    await expect(readerFor()(`file://${att.file_uuid}`)).rejects.toThrow(/file not found/);
  });

  test("a file above the resource size cap points to download_file", async () => {
    await setWorkspaceEgress("allow");
    const att = await storedText("oversized", "oversized-body");
    await srv.db
      .update(files)
      .set({ size_bytes: 9 * 1024 * 1024 })
      .where(eq(files.id, att.file_uuid));
    await expect(readerFor()(`file://${att.file_uuid}`)).rejects.toThrow(/download_file/);
  });

  test("a principal without file:read is refused", async () => {
    await setWorkspaceEgress("allow");
    const att = await storedText("no-read", "no-read-body");
    const viewer = makePrincipal({ roles: [], scopes: [] });
    await expect(readerFor(viewer)(`file://${att.file_uuid}`)).rejects.toThrow(
      /permission_denied:file:read/,
    );
  });
});
