import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { PgBoss } from "pg-boss";
import { SYSTEM_TENANT_ID } from "../../audit/types.ts";
import { ChatAdapterRegistry } from "../../chat/registry.ts";
import type { ChatDelivery, ChatEvent, ChatPlatform } from "../../chat/types.ts";
import { getConfig, installRuntimeConfig } from "../../config/index.ts";
import { chatIdentities, chatWorkspaces, users } from "../../db/schema/index.ts";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import { createAiConnection } from "../../llm/persistence/connections.ts";
import { replaceAiRoleRoute } from "../../llm/persistence/role-routes.ts";
import { getContext, type LogContext, withContext } from "../../logging/context.ts";
import { builtinRoleId } from "../../rbac/roles.ts";
import { createDeterministicHexFactory } from "../../test-helpers/determinism/ids.ts";
import { stubWorkspaceAi } from "../../test-helpers/provider-http.ts";
import { seedTenant } from "../../test-helpers/seed.ts";
import { ensureTestConfig } from "../../test-helpers/test-config.ts";
import { createBoss, disposeBoss } from "../boss.ts";
import { registerChatEventHandler } from "../handlers/chat-event.ts";
import { CHAT_EVENT_QUEUE } from "../queues.ts";

const KEY = "sk-ant-chat-event-context-fixture";
const ANSWER = "The workspace model answered.";
const THREAD = "1700000007.000100";
const nextHex = createDeterministicHexFactory(0x1815);
const detBytes = (): Buffer => Buffer.from(nextHex(1), "hex");

class ContextRecordingAdapter {
  sends: Array<{ delivery: ChatDelivery; context: LogContext }> = [];
  refused: ChatDelivery[] = [];
  refuseNext = false;
  constructor(readonly platform: ChatPlatform) {}
  async send(delivery: ChatDelivery) {
    if (this.refuseNext) {
      this.refuseNext = false;
      this.refused.push(delivery);
      throw new Error("the channel is unreachable");
    }
    this.sends.push({ delivery, context: getContext() });
    return { platform_message_id: `ctx-${this.sends.length}` };
  }
  async update(_d: ChatDelivery, _id: string) {}
}

let testDb: TestDb;
let boss: PgBoss;
let provider: ReturnType<typeof stubWorkspaceAi>;
let previousConfig: ReturnType<typeof getConfig>;
const registry = new ChatAdapterRegistry();

beforeAll(async () => {
  await ensureTestConfig();
  previousConfig = getConfig();
  const config = structuredClone(previousConfig);
  config.llm.provider = null;
  installRuntimeConfig(config);
  provider = stubWorkspaceAi(KEY, ANSWER);
  testDb = await createTestDb("chat-event-context");
  // The Engine starts its workers inside the boot context (engine-main.ts).
  await withContext(
    { tenant_id: SYSTEM_TENANT_ID, actor_id: "boot", request_source: "cli" },
    async () => {
      boss = await createBoss({ connectionString: testDb.url });
      await registerChatEventHandler({ boss, db: testDb.db, chatRegistry: registry });
    },
  );
});

afterAll(async () => {
  await disposeBoss(boss);
  provider.restore();
  installRuntimeConfig(previousConfig);
  await testDb.cleanup();
});

async function linkedChannel(platform: ChatPlatform, name: string = platform) {
  const tenant = await seedTenant(testDb.db, {
    slug: `t-ctx-${name.replace("_", "-")}`,
    display_name: `Context ${name}`,
  });
  const [user] = await testDb.db
    .insert(users)
    .values({
      tenant_id: tenant.id,
      email: `${name}@context.test`,
      role_id: await builtinRoleId(testDb.db, "member"),
    })
    .returning();
  if (!user) throw new Error("seed user");
  const actor = { tenant_id: tenant.id, actor_type: "user" as const, actor_id: user.id };
  const connection = await createAiConnection(testDb.db, actor, {
    name: "Anthropic",
    kind: "anthropic",
    api_key: KEY,
  });
  if (!connection) throw new Error("seed AI connection");
  expect(
    await replaceAiRoleRoute(testDb.db, actor, "chat", [
      { connection_id: connection.id, model: "claude-opus-5-5" },
    ]),
  ).toBe("saved");

  const workspace_id = `W_CTX_${name}`;
  await testDb.db.insert(chatWorkspaces).values({
    tenant_id: tenant.id,
    platform,
    workspace_id,
    bot_ciphertext: detBytes(),
    bot_iv: detBytes(),
    bot_auth_tag: detBytes(),
  });
  await testDb.db.insert(chatIdentities).values({
    tenant_id: tenant.id,
    user_id: user.id,
    platform,
    workspace_id,
    platform_user_id: "U_LINKED",
  });
  const gateway = new ContextRecordingAdapter(platform);
  registry.register({ tenant_id: tenant.id, platform, workspace_id }, gateway);

  const say = (text: string, user_id = "U_LINKED") =>
    boss.send(CHAT_EVENT_QUEUE, {
      event: {
        platform,
        workspace_id,
        channel_id: "C_CTX",
        thread_id: THREAD,
        user_id,
        kind: "mention",
        text,
        event_key: `Ev_CTX_${name}`,
        raw: {},
      } satisfies ChatEvent,
    });
  const firstSend = async () => {
    // allow-wall-clock: real-time polling for queue completion
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline && gateway.sends.length === 0)
      await new Promise((r) => setTimeout(r, 50)); // allow-wall-clock: poll cadence
    const sent = gateway.sends[0];
    if (!sent) throw new Error(`no reply on ${name}`);
    return sent;
  };
  return { tenant, user, gateway, say, firstSend };
}

describe("bug #1815: a queued chat job runs in the context of its workspace and linked user", () => {
  test.each(["slack", "teams", "google_chat", "telegram"] as const)(
    "%s: the message reaches the workspace's model and the answer arrives in the thread",
    async (platform) => {
      const { tenant, user, say, firstSend } = await linkedChannel(platform);
      const callsBefore = provider.calls.length;
      await say("Which workflows do I have?");
      const { delivery, context } = await firstSend();
      expect(delivery).toMatchObject({
        tenant_id: tenant.id,
        channel_id: "C_CTX",
        thread_id: THREAD,
        text: ANSWER,
      });
      expect(provider.calls.length).toBeGreaterThan(callsBefore);
      expect(context).toMatchObject({
        tenant_id: tenant.id,
        actor_id: user.id,
        request_source: "queue",
      });
    },
    90_000,
  );

  test("a deferred reply is delivered in the context of its workspace", async () => {
    const { tenant, gateway, say, firstSend } = await linkedChannel("slack", "deferred");
    gateway.refuseNext = true;
    await say("Which workflows do I have?");
    const { delivery, context } = await firstSend();
    expect(gateway.refused).toHaveLength(1);
    expect(delivery.text).toBe(ANSWER);
    expect(context).toMatchObject({ tenant_id: tenant.id, request_source: "queue" });
  }, 90_000);

  test("an unlinked sender still gets no model call", async () => {
    const { user, say, firstSend } = await linkedChannel("slack", "unlinked");
    const callsBefore = provider.calls.length;
    await say("Which workflows do I have?", "U_STRANGER");
    const { delivery, context } = await firstSend();
    expect(delivery.kind).toBe("ephemeral");
    expect(delivery.text).toContain("isn't linked to a subkit user");
    expect(context.actor_id).not.toBe(user.id);
    expect(provider.calls).toHaveLength(callsBefore);
  }, 90_000);
});
