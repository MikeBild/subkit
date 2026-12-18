import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import { and, eq } from "drizzle-orm";
import type { ResolvedPrincipal } from "../../../auth/types.ts";
import { auditLog, externalApprovalPolicies, files } from "../../../db/schema/index.ts";
import { clearDocumentTextCache } from "../../../files/document-text.ts";
import { persistInlineUpload } from "../../../files/persist-inline-upload.ts";
import { buildMcpStubCtx } from "../../../mcp/adapter.ts";
import { buildPdfPagesFixture } from "../../../test-helpers/binary-fixtures.ts";
import { grantApproval } from "../../../tools/approval.ts";
import { type DispatchDeps, dispatchTool } from "../../../tools/dispatcher.ts";
import { conversationToolProvider } from "../../../tools/providers/conversation.ts";
import { buildRegistry } from "../../../tools/registry.ts";
import type { ToolEnvelope } from "../../../tools/types.ts";
import {
  ctx,
  seedProbeConnector,
  setNextResponse,
  useProbeConnectorSetup,
} from "./probe-connector-fixtures.ts";

useProbeConnectorSetup();

const PAD_BYTES = 8 * 1024 * 1024;
const LARGE_PDF = buildPdfPagesFixture(["AGB-START Kaufvertrag", "WIDERRUF-END Frist"], PAD_BYTES);

function principalFor(tenant_id: string, id: string, roles = ["admin"]): ResolvedPrincipal {
  return {
    provider: "test",
    kind: "user",
    id,
    tenant_id,
    roles,
    auth_source: {
      kind: "mcp_oauth",
      access_token_id: "51111111-1111-4111-8111-111111111111",
      client_id: "client",
    },
  } as ResolvedPrincipal;
}

function depsFor(principal: ResolvedPrincipal): DispatchDeps {
  return {
    registry: buildRegistry([conversationToolProvider]),
    db: ctx.db,
    principal,
    mcpMode: "product",
    buildMcpStubCtx: () => buildMcpStubCtx({ db: ctx.db, principal }),
  };
}

async function approvedFullCall(
  deps: DispatchDeps,
  connector_id: string,
  path: string,
  extra: Record<string, unknown> = {},
): Promise<ToolEnvelope> {
  const pending = await dispatchTool(deps, {
    surface: "mcp",
    name: "call_connector",
    args: { connector_id, method: "GET", path, response_mode: "full", ...extra },
  });
  expect(pending.status).toBe("needs_confirm");
  if (pending.status !== "needs_confirm") throw new Error("Egress did not ask");
  expect(JSON.stringify(pending.confirm)).toContain("egress");
  const granted = await grantApproval({
    db: ctx.db,
    tenant_id: deps.principal.tenant_id,
    approval_id: pending.confirm.tool_call_id,
    granted_by_user_id: deps.principal.id,
    via: "portal",
  });
  expect(granted.ok).toBe(true);
  return dispatchTool(deps, {
    surface: "mcp",
    name: "call_connector",
    args: {},
    meta: { sk_confirm: true, sk_confirm_id: pending.confirm.tool_call_id },
  });
}

function okData(envelope: ToolEnvelope): Record<string, unknown> {
  if (envelope.status !== "ok") throw new Error(`expected ok, got ${JSON.stringify(envelope)}`);
  return envelope.data as Record<string, unknown>;
}

async function readFile(deps: DispatchDeps, args: Record<string, unknown>) {
  return dispatchTool(deps, { surface: "mcp", name: "read_file", args });
}

type EgressRule = { connector_id: string | null; mode: "ask" | "allow" };

async function setEgressRules(tenant_id: string, rules: EgressRule[]) {
  await ctx.db
    .delete(externalApprovalPolicies)
    .where(eq(externalApprovalPolicies.tenant_id, tenant_id));
  await ctx.db.insert(externalApprovalPolicies).values({
    tenant_id,
    revision: 1,
    rules: rules.map((rule) => ({
      class: "egress" as const,
      area: rule.connector_id ? ("http" as const) : ("workspace" as const),
      connector_id: rule.connector_id,
      operation: null,
      mode: rule.mode,
    })),
  });
}

function expectEgressAsk(envelope: ToolEnvelope): string {
  expect(envelope.status).toBe("needs_confirm");
  if (envelope.status !== "needs_confirm") throw new Error("read_file did not ask");
  expect(JSON.stringify(envelope.confirm)).toContain("egress");
  expect(JSON.stringify(envelope)).not.toContain("AGB-START");
  return envelope.confirm.tool_call_id;
}

function scanOnlyPdf(pages: number): Buffer {
  const pixels = deflateSync(Buffer.alloc(64 * 64 * 3, 200)).toString("binary");
  const pageIds = Array.from({ length: pages }, (_, index) => 3 + index * 3);
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    `2 0 obj\n<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages} >>\nendobj\n`,
  ];
  for (const id of pageIds) {
    const content = "q 595 0 0 842 0 0 cm /Scan Do Q";
    objects.push(
      `${id} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${id + 1} 0 R /Resources << /XObject << /Scan ${id + 2} 0 R >> >> >>\nendobj\n`,
      `${id + 1} 0 obj\n<< /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj\n`,
      `${id + 2} 0 obj\n<< /Type /XObject /Subtype /Image /Width 64 /Height 64 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${pixels.length} >>\nstream\n${pixels}\nendstream\nendobj\n`,
    );
  }
  const header = "%PDF-1.4\n";
  const offsets: number[] = [];
  let body = "";
  for (const object of objects) {
    offsets.push(Buffer.byteLength(header + body, "binary"));
    body += object;
  }
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) xref += `${offset.toString().padStart(10, "0")} 00000 n \n`;
  const start = Buffer.byteLength(header + body, "binary");
  return Buffer.from(
    `${header}${body}${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`,
    "binary",
  );
}

describe("large documents over MCP call_connector", () => {
  test("a Gmail attachment of more than 8 MB is stored as a file and its text is read in pages", async () => {
    clearDocumentTextCache();
    const env = await seedProbeConnector({ slug: "gmail_large_attachment" });
    const principal = principalFor(env.tenant_id, "21111111-1111-4111-8111-111111111111");
    const deps = depsFor(principal);
    setNextResponse({
      status: 200,
      headers: { "content-type": "application/json; charset=UTF-8" },
      body: JSON.stringify({ size: LARGE_PDF.byteLength, data: LARGE_PDF.toString("base64url") }),
    });

    const shape = okData(
      await dispatchTool(deps, {
        surface: "mcp",
        name: "call_connector",
        args: {
          connector_id: env.connector_id,
          method: "GET",
          path: "/gmail/v1/users/me/messages/m1/attachments/a1",
        },
      }),
    );
    expect(shape.files).toBeUndefined();
    expect(shape.binary_content).toEqual([
      expect.objectContaining({
        content_type: "application/pdf",
        size_bytes: LARGE_PDF.byteLength,
      }),
    ]);
    expect(String(shape.binary_content_note)).toContain('response_mode:"full"');

    const full = await approvedFullCall(
      deps,
      env.connector_id,
      "/gmail/v1/users/me/messages/m1/attachments/a1",
    );
    const data = okData(full);
    const serialized = JSON.stringify(data);
    expect(serialized.length).toBeLessThan(8_000);
    expect(serialized).not.toContain(LARGE_PDF.subarray(0, 64).toString("base64url"));
    const [stored] = data.files as Array<Record<string, unknown>>;
    expect(stored).toMatchObject({
      content_type: "application/pdf",
      size_bytes: LARGE_PDF.byteLength,
      sha256: createHash("sha256").update(LARGE_PDF).digest("hex"),
      path: ["data"],
      read_with: "read_file",
    });
    expect((data.body as Record<string, unknown>).data).toMatchObject({ $file: stored?.$file });
    expect(data.next_best_actions).toContain("read_file");

    const askId = expectEgressAsk(await readFile(deps, { file: stored?.$file, limit: 500 }));
    const granted = await grantApproval({
      db: ctx.db,
      tenant_id: env.tenant_id,
      approval_id: askId,
      granted_by_user_id: principal.id,
      via: "portal",
    });
    expect(granted.ok).toBe(true);
    const first = okData(
      await dispatchTool(deps, {
        surface: "mcp",
        name: "read_file",
        args: {},
        meta: { sk_confirm: true, sk_confirm_id: askId },
      }),
    );
    expect(first).toMatchObject({ format: "pdf", page: 1, total_pages: 2, offset: 0 });
    expect(String(first.text)).toContain("AGB-START");
    expectEgressAsk(await readFile(deps, { file: stored?.$file, page: 2 }));
    await setEgressRules(env.tenant_id, [{ connector_id: env.connector_id, mode: "allow" }]);
    const second = okData(await readFile(deps, { file: stored?.$file, page: 2 }));
    expect(String(second.text)).toContain("WIDERRUF-END");
    expect(second.next_offset).toBeNull();
    const secondStart = String(first.text).indexOf("WIDERRUF-END");
    const paged = okData(await readFile(deps, { file: stored?.$file, offset: secondStart }));
    expect(paged).toMatchObject({ offset: secondStart, page: 2 });
    expect(String(paged.text).startsWith("WIDERRUF-END")).toBe(true);

    const fileId = String(stored?.$file).slice(4);
    const audits = await ctx.db
      .select({ action: auditLog.action, result: auditLog.result })
      .from(auditLog)
      .where(eq(auditLog.tenant_id, env.tenant_id));
    expect(audits).toContainEqual({ action: "connector.invoked", result: "success" });
    const created = await ctx.db
      .select({ id: auditLog.id })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.tenant_id, env.tenant_id),
          eq(auditLog.action, "file.created"),
          eq(auditLog.resource_id, fileId),
        ),
      );
    expect(created).toHaveLength(1);

    const downloads = await ctx.db
      .select({ id: auditLog.id })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.tenant_id, env.tenant_id),
          eq(auditLog.action, "file.downloaded"),
          eq(auditLog.resource_id, fileId),
        ),
      );
    expect(downloads.length).toBeGreaterThanOrEqual(3);

    const colleague = depsFor(
      principalFor(env.tenant_id, "71111111-1111-4111-8111-111111111111", []),
    );
    const forbidden = await readFile(colleague, { file: stored?.$file });
    expect(forbidden.status).toBe("error");
    expect(JSON.stringify(forbidden)).toContain("file:read");
    expect(JSON.stringify(forbidden)).not.toContain("AGB-START");

    const other = await seedProbeConnector({ slug: "gmail_other_tenant" });
    const stranger = depsFor(principalFor(other.tenant_id, "31111111-1111-4111-8111-111111111111"));
    expectEgressAsk(await readFile(stranger, { file: stored?.$file }));
    await setEgressRules(other.tenant_id, [{ connector_id: null, mode: "allow" }]);
    const denied = await readFile(stranger, { file: stored?.$file });
    expect(denied.status).toBe("error");
    expect(JSON.stringify(denied)).toContain("file_not_found");
    expect(JSON.stringify(denied)).not.toContain("AGB-START");
  }, 120_000);

  test("a binary PDF response body is stored as one file", async () => {
    const env = await seedProbeConnector({ slug: "pdf_download" });
    const deps = depsFor(principalFor(env.tenant_id, "41111111-1111-4111-8111-111111111111"));
    const small = buildPdfPagesFixture(["Rechnung"], 1024);
    setNextResponse({
      status: 200,
      headers: {
        "content-type": "application/pdf",
        "content-disposition": 'attachment; filename="Rechnung.pdf"',
      },
      body: small,
    });
    const data = okData(await approvedFullCall(deps, env.connector_id, "/download"));
    const [stored] = data.files as Array<Record<string, unknown>>;
    expect(stored).toMatchObject({
      filename: "Rechnung.pdf",
      path: [],
      size_bytes: small.byteLength,
    });
    const [row] = await ctx.db
      .select({ size: files.size_bytes })
      .from(files)
      .where(eq(files.id, String(stored?.$file).slice(4)));
    expect(row?.size).toBe(small.byteLength);
    await setEgressRules(env.tenant_id, [{ connector_id: env.connector_id, mode: "allow" }]);
    const text = okData(await readFile(deps, { file: stored?.$file }));
    expect(String(text.text)).toContain("Rechnung");
  }, 60_000);

  test("a Gmail attachment keeps the name the caller passes from the message part", async () => {
    const env = await seedProbeConnector({ slug: "gmail_named_attachment" });
    const deps = depsFor(principalFor(env.tenant_id, "81111111-1111-4111-8111-111111111111"));
    const pdf = buildPdfPagesFixture(["Rechnung 2602064"], 16 * 1024);
    const attachment = {
      status: 200,
      headers: { "content-type": "application/json; charset=UTF-8" },
      body: JSON.stringify({ size: pdf.byteLength, data: pdf.toString("base64url") }),
    };
    const path = "/gmail/v1/users/me/messages/m2/attachments/a2";

    setNextResponse(attachment);
    const unnamed = okData(await approvedFullCall(deps, env.connector_id, path));
    expect((unnamed.files as Array<{ filename: string }>)[0]?.filename).toBe(
      "gmail_named_attachment-file.pdf",
    );

    setNextResponse(attachment);
    const shape = okData(
      await dispatchTool(deps, {
        surface: "mcp",
        name: "call_connector",
        args: { connector_id: env.connector_id, method: "GET", path, filename: "2602064.pdf" },
      }),
    );
    expect(shape.binary_content).toEqual([expect.objectContaining({ filename: "2602064.pdf" })]);

    setNextResponse(attachment);
    const named = okData(
      await approvedFullCall(deps, env.connector_id, path, { filename: "2602064.pdf" }),
    );
    const [stored] = named.files as Array<Record<string, unknown>>;
    expect(stored).toMatchObject({ filename: "2602064.pdf", content_type: "application/pdf" });
    const [row] = await ctx.db
      .select({ filename: files.filename })
      .from(files)
      .where(eq(files.id, String(stored?.$file).slice(4)));
    expect(row?.filename).toBe("2602064.pdf");
    expect(String(stored?.$file)).toBe(
      String((unnamed.files as Array<{ $file: string }>)[0]?.$file),
    );

    setNextResponse(attachment);
    const later = okData(
      await approvedFullCall(deps, env.connector_id, path, { filename: "Kopie.pdf" }),
    );
    expect((later.files as Array<{ filename: string }>)[0]?.filename).toBe("2602064.pdf");
    const renames = await ctx.db
      .select({ id: auditLog.id })
      .from(auditLog)
      .where(and(eq(auditLog.tenant_id, env.tenant_id), eq(auditLog.action, "file.renamed")));
    expect(renames).toHaveLength(1);
  }, 60_000);

  test("a passed name fills in for a binary body but never overrides Content-Disposition", async () => {
    const env = await seedProbeConnector({ slug: "pdf_named_download" });
    const deps = depsFor(principalFor(env.tenant_id, "91111111-1111-4111-8111-111111111111"));
    const pdf = buildPdfPagesFixture(["Beleg"], 1024);

    setNextResponse({ status: 200, headers: { "content-type": "application/pdf" }, body: pdf });
    const bare = okData(
      await approvedFullCall(deps, env.connector_id, "/blob/123", { filename: "Beleg 7" }),
    );
    expect((bare.files as Array<{ filename: string }>)[0]?.filename).toBe("Beleg 7.pdf");

    setNextResponse({
      status: 200,
      headers: {
        "content-type": "application/pdf",
        "content-disposition": 'attachment; filename="Server.pdf"',
      },
      body: buildPdfPagesFixture(["Beleg Server"], 1024),
    });
    const disposed = okData(
      await approvedFullCall(deps, env.connector_id, "/blob/124", { filename: "Mine.pdf" }),
    );
    expect((disposed.files as Array<{ filename: string }>)[0]?.filename).toBe("Server.pdf");
  }, 60_000);

  test("a PDF made only of scanned pages says it has no text layer", async () => {
    const env = await seedProbeConnector({ slug: "scan_only" });
    const deps = depsFor(principalFor(env.tenant_id, "71111111-1111-4111-8111-111111111111"));
    const { row } = await persistInlineUpload(ctx.db, {
      tenant_id: env.tenant_id,
      actor_id: null,
      filename: "Vertrag.pdf",
      content_type: "application/pdf",
      bytes: scanOnlyPdf(3),
    });
    await setEgressRules(env.tenant_id, [{ connector_id: null, mode: "allow" }]);
    const result = await readFile(deps, { file: `fid_${row.id}` });
    expect(result.status).toBe("error");
    if (result.status !== "error") throw new Error("expected an error");
    expect(result.error_code).toBe("file_no_text_layer");
    expect(result.message).toContain("scanned images");
  }, 60_000);

  test("read_file pages long text with next_offset until it is null", async () => {
    const env = await seedProbeConnector({ slug: "paging_text" });
    const deps = depsFor(principalFor(env.tenant_id, "61111111-1111-4111-8111-111111111111"));
    const text = Array.from({ length: 3_000 }, (_, i) => `Zeile ${i}`).join("\n");
    const { row } = await persistInlineUpload(ctx.db, {
      tenant_id: env.tenant_id,
      actor_id: null,
      filename: "agb.txt",
      content_type: "text/plain",
      bytes: Buffer.from(text),
    });
    const file = `fid_${row.id}`;
    expectEgressAsk(await readFile(deps, { file, limit: 12_000 }));
    await setEgressRules(env.tenant_id, [{ connector_id: null, mode: "allow" }]);
    let offset: unknown = 0;
    let collected = "";
    let calls = 0;
    while (offset !== null) {
      const part = okData(await readFile(deps, { file, offset, limit: 12_000 }));
      expect(part.format).toBe("text");
      expect(part.total_chars).toBe(text.length);
      collected += String(part.text);
      offset = part.next_offset;
      calls += 1;
    }
    expect(collected).toBe(text);
    expect(calls).toBe(Math.ceil(text.length / 12_000));
    const beyond = await readFile(deps, { file, offset: text.length + 1 });
    expect(JSON.stringify(beyond)).toContain("offset_out_of_range");
  });

  test("a connector's Egress rule governs read_file on its stored output", async () => {
    clearDocumentTextCache();
    const env = await seedProbeConnector({ slug: "egress_scoped_read" });
    const deps = depsFor(principalFor(env.tenant_id, "81111111-1111-4111-8111-111111111111"));
    const pdf = buildPdfPagesFixture(["AGB-START Vertrag"], 1024);
    setNextResponse({
      status: 200,
      headers: { "content-type": "application/pdf" },
      body: pdf,
    });
    const data = okData(await approvedFullCall(deps, env.connector_id, "/terms.pdf"));
    const [stored] = data.files as Array<Record<string, unknown>>;
    const { row } = await persistInlineUpload(ctx.db, {
      tenant_id: env.tenant_id,
      actor_id: null,
      filename: "notiz.txt",
      content_type: "text/plain",
      bytes: Buffer.from("Hochgeladene Notiz"),
    });

    await setEgressRules(env.tenant_id, [
      { connector_id: null, mode: "allow" },
      { connector_id: env.connector_id, mode: "ask" },
    ]);
    expectEgressAsk(await readFile(deps, { file: stored?.$file }));
    const upload = okData(await readFile(deps, { file: `fid_${row.id}` }));
    expect(String(upload.text)).toContain("Hochgeladene Notiz");

    await setEgressRules(env.tenant_id, [{ connector_id: env.connector_id, mode: "allow" }]);
    const allowed = okData(await readFile(deps, { file: stored?.$file }));
    expect(String(allowed.text)).toContain("AGB-START");
    expectEgressAsk(await readFile(deps, { file: `fid_${row.id}` }));
  }, 60_000);
});
