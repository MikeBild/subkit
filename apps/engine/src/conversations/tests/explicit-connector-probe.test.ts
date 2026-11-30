import { describe, expect, test } from "bun:test";
import { startLocalTargetServer } from "../../test-helpers/local-http.ts";
import { withConnectorInspection, withConnectorValidation } from "../authoring-state/index.ts";
import { validateConnectorDraft } from "../connector-draft.ts";
import { setDraftCredential } from "../persistence/draft-credential-cache.ts";
import { probeConnectorDraftTool } from "../tools/probe-connector-draft.ts";
import type { DraftDocument } from "../types.ts";
import {
  buildBearerDraft,
  buildToolCtx,
  seedConversation,
  tenant_id,
  useDraftProbeCredentialDescribeSetup,
  useDraftProbeCredentialSetup,
} from "./draft-probe-credential-fixtures.ts";

useDraftProbeCredentialSetup();

describe("probe_connector_draft + draft credential", () => {
  useDraftProbeCredentialDescribeSetup();

  test("temporarily checks an MCP health URL anonymously without changing the draft", async () => {
    let requestCount = 0;
    let authorization: string | null = null;
    const server = await startLocalTargetServer((request) => {
      requestCount += 1;
      authorization = request.headers.get("authorization");
      expect(new URL(request.url).pathname).toBe("/health");
      return new Response("ok", { status: 204 });
    });
    try {
      const conversation_id = await seedConversation();
      const draft: DraftDocument = {
        mode: "connector_authoring",
        connector: {
          name: "MCP draft",
          slug: "mcp-draft",
          driver: "mcp",
          environment: "dev",
          auth_type: "none",
          base_url: "http://original.example.test:3100/mcp",
          config: { mcp: { transport: "http", auth: { kind: "none" } } },
        },
        workflow: { name: "", steps: [] },
      };
      const ready = withConnectorValidation(
        withConnectorInspection(draft),
        { ...draft.connector, validation: validateConnectorDraft(draft.connector ?? null, []) },
        true,
        "validated",
      );
      const toolCtx = await buildToolCtx(conversation_id, ready);
      toolCtx.principal = {
        kind: "user",
        provider: "test",
        tenant_id,
        id: conversation_id,
        roles: ["admin"],
      };
      toolCtx.recentUserMessage = `curl ${server.url}/health`;

      const result = await probeConnectorDraftTool.execute(toolCtx, {
        base_url: server.url,
        method: "GET",
        path: "/health",
      });

      expect(result.ok).toBe(true);
      expect(requestCount).toBe(1);
      expect(authorization).toBeNull();
      expect((result.data as { persistence?: string }).persistence).toBe("none");
      expect(toolCtx.getDraft().connector).toEqual(ready.connector);
    } finally {
      await server.stop();
    }
  });

  test("a tool-supplied address cannot authorize a temporary test", async () => {
    const id = await seedConversation();
    const draft = buildBearerDraft("https://original.example.test");
    const context = await buildToolCtx(id, draft);
    const target = "https://other.example.test/health";
    const injected = await probeConnectorDraftTool.execute(context, { base_url: target });
    expect(injected).toMatchObject({
      ok: false,
      data: { error_code: "explicit_address_required" },
    });
    context.recentUserMessage = `curl ${target}`;
    const unauthenticated = await probeConnectorDraftTool.execute(context, {});
    expect(unauthenticated).toMatchObject({ ok: false, data: { error: "permission_denied" } });
    expect(context.getDraft()).toEqual(draft);
  });

  test("uses an anonymous explicit target despite an authenticated draft", async () => {
    let requestCount = 0;
    let authorization: string | null = null;
    const server = await startLocalTargetServer((request) => {
      requestCount += 1;
      authorization = request.headers.get("authorization");
      return new Response("ok", { status: 200 });
    });
    try {
      const conversation_id = await seedConversation();
      const draft = buildBearerDraft("http://original.example.test:3100");
      const toolCtx = await buildToolCtx(conversation_id, draft);
      toolCtx.principal = {
        kind: "user",
        provider: "test",
        tenant_id,
        id: conversation_id,
        roles: ["admin"],
      };
      toolCtx.recentUserMessage = `test ${server.url}/health`;
      setDraftCredential(conversation_id, { mode: "bearer", token: "DO-NOT-FORWARD" });

      const result = await probeConnectorDraftTool.execute(toolCtx, {
        base_url: server.url,
        method: "GET",
        path: "/health",
      });

      expect(result.ok).toBe(true);
      expect(requestCount).toBe(1);
      expect(authorization).toBeNull();
      expect(toolCtx.getDraft()).toEqual(draft);
    } finally {
      await server.stop();
    }
  });
});
