import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import type { ResolvedPrincipal } from "../../../auth/types.ts";
import { getConfig, loadConfig, setConfigKey } from "../../../config/loader.ts";
import { auditLog, externalApprovalPolicies, files, users } from "../../../db/schema/index.ts";
import { mintFileDownloadToken } from "../../../files/download-link.ts";
import { persistInlineUpload } from "../../../files/persist-inline-upload.ts";
import { buildDefaultRegistry, createApp } from "../../../http/server.ts";
import { PACKAGE_CONTENT_TYPE } from "../../../identity/index.ts";
import { ALWAYS_AVAILABLE } from "../../../llm/runtime/step-router.ts";
import { buildMcpStubCtx } from "../../../mcp/adapter.ts";
import { builtinRoleId } from "../../../rbac/roles.ts";
import { FROZEN_NOW } from "../../../test-helpers/determinism/clock.ts";
import { grantApproval } from "../../../tools/approval.ts";
import { type DispatchDeps, dispatchTool } from "../../../tools/dispatcher.ts";
import { conversationToolProvider } from "../../../tools/providers/conversation.ts";
import { buildRegistry } from "../../../tools/registry.ts";
import type { ToolEnvelope } from "../../../tools/types.ts";
import { CHAT_READONLY_TOOLS, TASK_RUN_TOOLS } from "../authoring-palette.ts";
import { ctx, seedProbeConnector, useProbeConnectorSetup } from "./probe-connector-fixtures.ts";

useProbeConnectorSetup();

const PUBLIC_BASE = "https://subkit.example.test";
let configuredBefore: string | undefined;

beforeAll(async () => {
  try {
    getConfig();
  } catch {
    await loadConfig({
      env: { DATABASE_URL: ctx.url, NODE_ENV: "test" },
      configPathOverride: join(mkdtempSync(join(tmpdir(), "subkit-cfg-download-")), "c.json"),
    });
  }
  configuredBefore = getConfig().server.public_base_url;
  await setConfigKey("server.public_base_url", `${PUBLIC_BASE}/`, { force: true });
});

afterAll(async () => {
  await setConfigKey("server.public_base_url", configuredBefore ?? "", { force: true });
});

interface Workspace {
  tenant_id: string;
  user_id: string;
  deps: DispatchDeps;
}

async function workspace(slug: string): Promise<Workspace> {
  const env = await seedProbeConnector({ slug });
  const [person] = await ctx.db
    .insert(users)
    .values({
      tenant_id: env.tenant_id,
      email: `${slug}@download.test.local`,
      role_id: await builtinRoleId(ctx.db, "admin"),
    })
    .returning();
  if (!person) throw new Error("seed user");
  const principal = {
    provider: "test",
    kind: "user",
    id: person.id,
    tenant_id: env.tenant_id,
    roles: ["admin"],
    auth_source: {
      kind: "mcp_oauth",
      access_token_id: "51111111-1111-4111-8111-111111111111",
      client_id: "client",
    },
  } as ResolvedPrincipal;
  return {
    tenant_id: env.tenant_id,
    user_id: person.id,
    deps: {
      registry: buildRegistry([conversationToolProvider]),
      db: ctx.db,
      principal,
      mcpMode: "product",
      buildMcpStubCtx: () => buildMcpStubCtx({ db: ctx.db, principal }),
    },
  };
}

async function setWorkspaceEgress(tenant_id: string, mode: "ask" | "allow") {
  await ctx.db
    .delete(externalApprovalPolicies)
    .where(eq(externalApprovalPolicies.tenant_id, tenant_id));
  await ctx.db.insert(externalApprovalPolicies).values({
    tenant_id,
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

async function storeFile(
  tenant_id: string,
  filename: string,
  bytes: Buffer,
  content_type = "application/pdf",
) {
  const { row } = await persistInlineUpload(ctx.db, {
    tenant_id,
    actor_id: null,
    filename,
    content_type,
    bytes,
  });
  return row;
}

function downloadFile(deps: DispatchDeps, file: string): Promise<ToolEnvelope> {
  return dispatchTool(deps, { surface: "mcp", name: "download_file", args: { file } });
}

function linkOf(envelope: ToolEnvelope): string {
  if (envelope.status !== "ok") throw new Error(`expected ok, got ${JSON.stringify(envelope)}`);
  const data = envelope.data as { download_url?: unknown };
  if (typeof data.download_url !== "string") throw new Error("no download_url");
  return data.download_url;
}

function errorCodeOf(envelope: ToolEnvelope): string | undefined {
  return envelope.status === "error" ? envelope.error_code : undefined;
}

const app = () => createApp({ db: ctx.db, registry: buildDefaultRegistry(ctx.db) });

function localPath(url: string): string {
  expect(url.startsWith(`${PUBLIC_BASE}/v1/file-download?token=`)).toBe(true);
  return url.slice(PUBLIC_BASE.length);
}

async function fetchLink(url: string, init?: RequestInit): Promise<Response> {
  return app().request(localPath(url), init);
}

const SCAN = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(4096, 0x5a)]);

describe("download_file over MCP", () => {
  test("Egress asks first; after the approval the link returns the original bytes", async () => {
    const ws = await workspace("dl_happy");
    const row = await storeFile(ws.tenant_id, "Scan 2602064.pdf", SCAN);
    const file = `fid_${row.id}`;

    const pending = await downloadFile(ws.deps, file);
    expect(pending.status).toBe("needs_confirm");
    if (pending.status !== "needs_confirm") throw new Error("Egress did not ask");
    expect(JSON.stringify(pending.confirm)).toContain("egress");
    expect(JSON.stringify(pending)).not.toContain("file-download");

    const granted = await grantApproval({
      db: ctx.db,
      tenant_id: ws.tenant_id,
      approval_id: pending.confirm.tool_call_id,
      granted_by_user_id: ws.user_id,
      via: "portal",
    });
    expect(granted.ok).toBe(true);
    const confirmed = await dispatchTool(ws.deps, {
      surface: "mcp",
      name: "download_file",
      args: {},
      meta: { sk_confirm: true, sk_confirm_id: pending.confirm.tool_call_id },
    });
    const url = linkOf(confirmed);
    if (confirmed.status !== "ok") throw new Error("unreachable");
    expect(confirmed.data).toMatchObject({
      file: { $file: file, filename: "Scan 2602064.pdf", size_bytes: SCAN.length },
      expires_in_seconds: 600,
    });

    const written: string[] = [];
    const originalWrite = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string | Uint8Array, ...rest: unknown[]) => {
      written.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
      return (originalWrite as (...args: unknown[]) => boolean)(chunk, ...rest);
    }) as typeof process.stdout.write;
    let response: Response;
    try {
      response = await fetchLink(url, {
        headers: { accept: "text/html", "sec-fetch-mode": "navigate" },
      });
    } finally {
      process.stdout.write = originalWrite;
    }
    expect(response.status).toBe(200);
    expect(Buffer.from(await response.arrayBuffer()).equals(SCAN)).toBe(true);
    expect(response.headers.get("content-type")).toContain("application/pdf");
    expect(response.headers.get("content-disposition")).toStartWith("attachment;");
    expect(response.headers.get("content-disposition")).toContain("Scan%202602064.pdf");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    const token = new URL(url).searchParams.get("token") ?? "";
    expect(token.length).toBeGreaterThan(40);
    expect(written.join("")).toContain("/v1/file-download");
    expect(written.join("")).not.toContain(token);
    expect(written.join("")).not.toContain(token.split(".")[2] ?? "missing");

    const audit = await ctx.db
      .select({ action: auditLog.action, actor_id: auditLog.actor_id, metadata: auditLog.metadata })
      .from(auditLog)
      .where(and(eq(auditLog.tenant_id, ws.tenant_id), eq(auditLog.resource_id, row.id)));
    const created = audit.find((entry) => entry.action === "file.download_link_created");
    const downloaded = audit.find(
      (entry) =>
        entry.action === "file.downloaded" &&
        (entry.metadata as { link_id?: string } | null)?.link_id !== undefined,
    );
    if (!created || !downloaded) throw new Error("missing audit entries for the link");
    expect(created.actor_id).toBe(ws.user_id);
    expect(downloaded.actor_id).toBe(ws.user_id);
    expect((downloaded.metadata as { link_id?: string }).link_id).toBe(
      (created.metadata as { link_id?: string }).link_id,
    );
  }, 60_000);

  test("a changed, foreign or expired token is refused", async () => {
    const ws = await workspace("dl_tamper");
    const row = await storeFile(ws.tenant_id, "a.pdf", SCAN);
    await setWorkspaceEgress(ws.tenant_id, "allow");
    const url = linkOf(await downloadFile(ws.deps, `fid_${row.id}`));
    const token = new URL(url).searchParams.get("token") ?? "";
    const [prefix, body, signature] = token.split(".") as [string, string, string];
    const claims = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    const other = await workspace("dl_tamper_other");
    const foreign = Buffer.from(JSON.stringify({ ...claims, t: other.tenant_id })).toString(
      "base64url",
    );

    for (const forged of [
      `${prefix}.${foreign}.${signature}`,
      `${prefix}.${body}.${signature.slice(0, -2)}00`,
      "v1.e30.00",
    ]) {
      const response = await app().request(`/v1/file-download?token=${encodeURIComponent(forged)}`);
      expect(response.status).toBe(403);
      expect(((await response.json()) as { code: string }).code).toBe("link_invalid");
    }
    expect((await app().request("/v1/file-download")).status).toBe(400);

    const expired = mintFileDownloadToken(
      {
        tenant_id: ws.tenant_id,
        file_id: row.id,
        version: row.version,
        sha256: row.sha256,
        principal_kind: "user",
        principal_id: ws.user_id,
      },
      new Date(FROZEN_NOW),
    );
    const late = await app().request(
      `/v1/file-download?token=${encodeURIComponent(expired.token)}`,
    );
    expect(late.status).toBe(410);
    expect(((await late.json()) as { code: string }).code).toBe("link_expired");
  }, 60_000);

  test("the link stops working when the file changes, is flagged or removed", async () => {
    const ws = await workspace("dl_changes");
    await setWorkspaceEgress(ws.tenant_id, "allow");
    const cases: Array<{
      name: string;
      change: (id: string) => Promise<unknown>;
      status: number;
      code: string;
    }> = [
      {
        name: "replaced",
        change: (id) => ctx.db.update(files).set({ version: 2 }).where(eq(files.id, id)),
        status: 410,
        code: "link_stale",
      },
      {
        name: "flagged",
        change: (id) => ctx.db.update(files).set({ status: "failed" }).where(eq(files.id, id)),
        status: 404,
        code: "file_unavailable",
      },
      {
        name: "deleted",
        change: (id) =>
          ctx.db
            .update(files)
            .set({ deleted_at: new Date(FROZEN_NOW) })
            .where(eq(files.id, id)),
        status: 404,
        code: "file_unavailable",
      },
    ];
    for (const item of cases) {
      const row = await storeFile(
        ws.tenant_id,
        `${item.name}.pdf`,
        Buffer.concat([SCAN, Buffer.from(item.name)]),
      );
      const url = linkOf(await downloadFile(ws.deps, `fid_${row.id}`));
      await item.change(row.id);
      const response = await fetchLink(url);
      expect(response.status, item.name).toBe(item.status);
      expect(((await response.json()) as { code: string }).code, item.name).toBe(item.code);
    }
  }, 60_000);

  test("the link stops working when the person who created it is disabled", async () => {
    const ws = await workspace("dl_disabled");
    await setWorkspaceEgress(ws.tenant_id, "allow");
    const row = await storeFile(ws.tenant_id, "b.pdf", SCAN);
    const url = linkOf(await downloadFile(ws.deps, `fid_${row.id}`));
    await ctx.db.update(users).set({ status: "disabled" }).where(eq(users.id, ws.user_id));
    const response = await fetchLink(url);
    expect(response.status).toBe(403);
    expect(((await response.json()) as { code: string }).code).toBe("link_invalid");
  }, 60_000);

  test("files read_file does not hand out get no link either", async () => {
    const ws = await workspace("dl_refused");
    await setWorkspaceEgress(ws.tenant_id, "allow");
    const flagged = await storeFile(ws.tenant_id, "flagged.pdf", Buffer.from("%PDF-flagged"));
    await ctx.db.update(files).set({ status: "failed" }).where(eq(files.id, flagged.id));
    expect(errorCodeOf(await downloadFile(ws.deps, `fid_${flagged.id}`))).toBe("file_blocked");

    const pending = await storeFile(ws.tenant_id, "pending.pdf", Buffer.from("%PDF-pending"));
    await ctx.db.update(files).set({ status: "pending" }).where(eq(files.id, pending.id));
    expect(errorCodeOf(await downloadFile(ws.deps, `fid_${pending.id}`))).toBe("file_not_ready");

    const pkg = await storeFile(
      ws.tenant_id,
      "workspace.zip",
      Buffer.from("PK-package"),
      PACKAGE_CONTENT_TYPE,
    );
    expect(errorCodeOf(await downloadFile(ws.deps, `fid_${pkg.id}`))).toBe("file_not_found");

    const other = await workspace("dl_refused_other");
    const foreign = await storeFile(other.tenant_id, "foreign.pdf", Buffer.from("%PDF-foreign"));
    expect(errorCodeOf(await downloadFile(ws.deps, `fid_${foreign.id}`))).toBe("file_not_found");
  }, 60_000);

  test("in a Cockpit chat the tool is offered and returns a link without an Egress question", async () => {
    expect(ALWAYS_AVAILABLE.has("download_file")).toBe(true);
    expect(CHAT_READONLY_TOOLS.has("download_file")).toBe(true);
    expect(TASK_RUN_TOOLS.has("download_file")).toBe(true);
    const ws = await workspace("dl_chat");
    await setWorkspaceEgress(ws.tenant_id, "ask");
    const row = await storeFile(ws.tenant_id, "chat.pdf", SCAN);
    const { auth_source: _external, ...session } = ws.deps.principal;
    const principal = { ...session, provider: "browser_session" } as ResolvedPrincipal;
    const result = await dispatchTool(
      {
        ...ws.deps,
        principal,
        conversationCtx: { ...buildMcpStubCtx({ db: ctx.db, principal }), surface: "chat" },
      },
      { surface: "chat", name: "download_file", args: { file: `fid_${row.id}` } },
    );
    const response = await fetchLink(linkOf(result));
    expect(response.status).toBe(200);
    expect(Buffer.from(await response.arrayBuffer()).equals(SCAN)).toBe(true);
  }, 60_000);

  test("without a public address there is no link and the reason is named", async () => {
    const ws = await workspace("dl_no_base");
    await setWorkspaceEgress(ws.tenant_id, "allow");
    const row = await storeFile(ws.tenant_id, "c.pdf", SCAN);
    await setConfigKey("server.public_base_url", "", { force: true });
    try {
      const result = await downloadFile(ws.deps, `fid_${row.id}`);
      expect(errorCodeOf(result)).toBe("download_link_unavailable");
    } finally {
      await setConfigKey("server.public_base_url", `${PUBLIC_BASE}/`, { force: true });
    }
  }, 60_000);
});
