import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { initialSessionState, type SkSessionState } from "@cli-core/index.ts";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import type { ResolvedProfile } from "../../../../subkit/src/config.ts";
import { EngineClient } from "../../../../subkit/src/engine-client.ts";
import { runMcpProxy } from "../../../../subkit/src/mcp-proxy.ts";
import { handleSlash } from "../../../../subkit/src/repl/slash/handler.ts";
import * as conversationsSvc from "../../conversations/service/index.ts";
import { skills } from "../../db/schema/index.ts";
import { createAiConnection } from "../../llm/persistence/connections.ts";
import { replaceAiRoleRoute } from "../../llm/persistence/role-routes.ts";
import { createJourneyCtx, JOURNEY_HOOK_TIMEOUT, type JourneyCtx } from "./setup.ts";

describe("the subkit terminal chat proxies MCP and answers slash commands", () => {
  describe("the MCP stdio proxy", () => {
    let ctx: JourneyCtx;

    let client: Client;
    let server: Awaited<ReturnType<typeof runMcpProxy>>;
    const listTools = () => client.listTools();
    const callTool = (name: string, args: Record<string, unknown>) =>
      client.callTool({ name, arguments: args });

    interface ToolResponse {
      content: Array<{ type: string; text?: string }>;
      isError?: boolean;
    }

    beforeAll(async () => {
      ctx = await createJourneyCtx("subkit-cli-13-mcp-stdio");
      const [local, remote] = InMemoryTransport.createLinkedPair();
      client = new Client({ name: "journey", version: "1.0.0" });
      server = await runMcpProxy(
        {
          name: "journey",
          engine_url: ctx.baseUrl,
          api_key: ctx.apiKey,
          active_tenant_id: ctx.tenantId,
          persona_hint: "admin",
        },
        remote,
      );
      await client.connect(local);
    }, JOURNEY_HOOK_TIMEOUT);

    afterAll(async () => {
      await client?.close();
      await server?.close();
      await ctx.cleanup();
    }, JOURNEY_HOOK_TIMEOUT);

    test("AC1: ListTools returns all five CLI tools", async () => {
      const out = (await listTools()) as { tools: Array<{ name: string; inputSchema: unknown }> };
      const names = out.tools.map((t) => t.name);
      expect(names).toHaveLength(5);
      expect(names).toContain("subkit_ping");
      expect(names).toContain("subkit_conversation_create");
      expect(names).toContain("subkit_conversation_append");
      expect(names).toContain("subkit_conversation_get");
      expect(names).toContain("subkit_conversation_list");
      for (const t of out.tools) expect(t.inputSchema).toBeDefined();
    });

    test("AC2: subkit_ping returns the engine URL + health status", async () => {
      const out = (await callTool("subkit_ping", {})) as ToolResponse;
      expect(out.isError).toBeFalsy();
      expect(out.content[0]?.text).toContain("engine=");
      expect(out.content[0]?.text).toContain(ctx.baseUrl);
    });

    test("AC3: subkit_conversation_create creates a conversation on the engine side", async () => {
      const out = (await callTool("subkit_conversation_create", {
        initial_message: "list my workflows",
      })) as ToolResponse;
      expect(out.isError).toBeFalsy();
      const parsed = JSON.parse(out.content[0]?.text ?? "{}") as {
        conversation?: { id?: string };
      };
      expect(parsed.conversation?.id).toBeDefined();
    });

    test("AC4: subkit_conversation_list returns conversations owned by me", async () => {
      await callTool("subkit_conversation_create", { initial_message: "first" });
      await callTool("subkit_conversation_create", { initial_message: "second" });
      const out = (await callTool("subkit_conversation_list", { limit: 5 })) as ToolResponse;
      expect(out.isError).toBeFalsy();
      const parsed = JSON.parse(out.content[0]?.text ?? "{}") as {
        items?: Array<{ owner_id?: string | null }>;
      };
      expect(parsed.items).toBeDefined();
      expect((parsed.items ?? []).length).toBeGreaterThanOrEqual(2);
      for (const item of parsed.items ?? []) {
        expect(item.owner_id).toBe(ctx.userId);
      }
    });
  });

  describe("slash commands", () => {
    let ctx: JourneyCtx;

    let client: EngineClient;

    let profile: ResolvedProfile;

    let session: SkSessionState;

    function setConversationId(id: string | null): void {
      session = initialSessionState(id);
    }

    const ALLOWED = [
      "conversation:read",
      "conversation:write",
      "conversation:approve",
      "conversation:cancel",
      "conversation:list",
      "memory:write",
      "mcp:read",
      "skill:read",
      "audit:read",
      "identity:read",
    ];

    function slashCtx() {
      return {
        client,
        profile,
        session,
        setConversationId,
        allowedPermissions: ALLOWED,
      };
    }

    beforeAll(async () => {
      ctx = await createJourneyCtx("subkit-cli-14-slash");
      profile = {
        name: "journey",
        engine_url: ctx.baseUrl,
        api_key: ctx.apiKey,
        active_tenant_id: ctx.tenantId,
        persona_hint: "admin",
      };
      client = new EngineClient({
        engine_url: profile.engine_url,
        api_key: profile.api_key,
        tenant: profile.active_tenant_id,
        user_agent: "subkit-cli/0.0.1 (test)",
      });

      await ctx.db.insert(skills).values({
        tenant_id: ctx.tenantId,
        scope: "global",
        title: "Prefer list-users response shapes",
        body: "Keep list responses under 100 rows per page.",
        lifecycle: "active",
        version: 1,
      });

      session = initialSessionState(null);
    }, JOURNEY_HOOK_TIMEOUT);

    afterAll(async () => {
      await ctx.cleanup();
    }, JOURNEY_HOOK_TIMEOUT);

    test("AC1: /status reports profile + persona + session (multi-line when no openPane host)", async () => {
      const line = await handleSlash("status", [], slashCtx());
      expect(line).not.toBeNull();
      expect(line).toMatch(/profile\s+journey/);
      expect(line).toMatch(/persona\s+admin/);
      expect(line).toMatch(/engine\s+http/);
      expect(line).toMatch(/tenant/);
    });

    test("AC1b: /status in an Ink host opens a StatusPane via openPane", async () => {
      const opened: Array<
        Parameters<NonNullable<Parameters<typeof handleSlash>[2]["openPane"]>>[0]
      > = [];
      const line = await handleSlash("status", [], {
        ...slashCtx(),
        openPane: (spec) => opened.push(spec),
      });
      expect(line).toBeNull();
      expect(opened.length).toBe(1);
      const spec = opened[0];
      if (spec?.kind !== "status") throw new Error("expected status pane");
      const labels = spec.rows.map(([label]) => label);
      expect(labels).toContain("profile");
      expect(labels).toContain("persona");
      expect(labels).toContain("engine");
      expect(labels).toContain("tenant");
    });

    test("AC2: /clear resets the session id", async () => {
      setConversationId("fake-id");
      const line = await handleSlash("clear", [], slashCtx());
      expect(line).toBe("session cleared");
      expect(session.conversationId).toBeNull();
    });

    test("AC3: /compact on an active session calls the engine and reports the count", async () => {
      const outcome = await conversationsSvc.createConversation(
        {
          tenant_id: ctx.tenantId,
          actor_id: ctx.userId,
          initial_message: "list users",
        },
        ctx.db,
      );
      setConversationId(outcome.conversation.id);
      const line = await handleSlash("compact", [], slashCtx());
      expect(line).toMatch(/collapsed \d+ message/);
    });

    test("AC4: /model lists the chat models, switches to one and refuses others", async () => {
      const actor = { tenant_id: ctx.tenantId, actor_type: "user" as const, actor_id: ctx.userId };
      const anthropic = await createAiConnection(ctx.db, actor, {
        name: "Anthropic",
        kind: "anthropic",
        api_key: "fixture-journey-anthropic-key",
      });
      if (!anthropic) throw new Error("AI connection fixture failed");
      expect(
        await replaceAiRoleRoute(ctx.db, actor, "chat", [
          { connection_id: anthropic.id, model: "claude-opus-5-5" },
          { connection_id: anthropic.id, model: "claude-sonnet-5-5" },
        ]),
      ).toBe("saved");
      const outcome = await conversationsSvc.createConversation(
        { tenant_id: ctx.tenantId, actor_id: ctx.userId },
        ctx.db,
      );
      setConversationId(outcome.conversation.id);
      const listing = await handleSlash("model", [], slashCtx());
      expect(listing).toContain("claude-opus-5-5");
      expect(listing).toContain("claude-sonnet-5-5");
      const switched = await handleSlash("model", ["claude-sonnet-5-5"], slashCtx());
      expect(switched).toContain("chat model:");
      expect(switched).toContain("(claude-sonnet-5-5)");
      const refused = await handleSlash("model", ["made-up-model"], slashCtx());
      expect(refused).toContain("is not a chat model of this workspace");
    });

    test("AC5: /resume without an active session attaches to the most recent", async () => {
      setConversationId(null);
      const line = await handleSlash("resume", [], slashCtx());
      expect(typeof line).toBe("string");
      expect(session.conversationId).not.toBeNull();
    });

    test("AC6: /skills lists seeded skills", async () => {
      const line = await handleSlash("skills", [], slashCtx());
      expect(line).toContain("Prefer list-users response shapes");
    });

    test("AC7: /mcp renders prompts / resources / callable entries sections", async () => {
      const line = await handleSlash("mcp", [], slashCtx());
      expect(line).toContain("prompts (");
      expect(line).toContain("resources (");
      expect(line).toContain("callable entries (");
      expect(line).toContain("/mcp__skill_");
    });

    test("AC8: /permissions lists the granted permissions", async () => {
      const line = await handleSlash("permissions", [], slashCtx());
      expect(line).toContain("permissions");
      for (const p of ALLOWED) expect(line).toContain(p);
    });

    test("AC9: /audit tails the audit log for an admin", async () => {
      const line = await handleSlash("audit", [], slashCtx());
      expect(line).not.toBe("no audit rows visible to this principal");
      expect(typeof line).toBe("string");
      expect((line as string).split("\n").length).toBeGreaterThan(0);
    });
  });
});
