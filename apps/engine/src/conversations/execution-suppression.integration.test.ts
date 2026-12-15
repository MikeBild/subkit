import { afterAll, beforeAll, expect, test } from "bun:test";
import {
  conversationElicitations,
  conversationMessages,
  conversations,
  tenants,
} from "../db/schema/index.ts";
import { createTestDb, type TestDb } from "../db/tests/setup.ts";
import {
  conversationExecutionSuppression,
  executionSuppressionRefusal,
  turnExecutionSuppression,
} from "./execution-suppression.ts";

let testDb: TestDb;
let tenant_id: string;
let sequence = 0;

beforeAll(async () => {
  testDb = await createTestDb("execution_suppression");
  const [tenant] = await testDb.db
    .insert(tenants)
    .values({ slug: "execution-suppression", display_name: "Execution suppression" })
    .returning();
  if (!tenant) throw new Error("tenant");
  tenant_id = tenant.id;
});

afterAll(async () => {
  await testDb.cleanup();
});

async function conversation() {
  const [created] = await testDb.db
    .insert(conversations)
    .values({
      tenant_id,
      status: "active",
      title: `Suppression ${++sequence}`,
      draft: { workflow: { name: "suppression", steps: [] } },
    })
    .returning();
  if (!created) throw new Error("conversation");
  return created;
}

test("keeps an explicit no-live veto after many neutral turns and a later run request", async () => {
  const created = await conversation();
  await testDb.db.insert(conversationMessages).values([
    {
      tenant_id,
      conversation_id: created.id,
      role: "user",
      content: "Bitte nicht live ausführen.",
    },
    ...Array.from({ length: 33 }, (_, index) => ({
      tenant_id,
      conversation_id: created.id,
      role: "user" as const,
      content: `Neutraler Prüfschritt ${index + 1}`,
    })),
    {
      tenant_id,
      conversation_id: created.id,
      role: "user",
      content: "Führe den Workflow jetzt aus.",
    },
  ]);
  expect(
    (
      await conversationExecutionSuppression({
        db: testDb.db,
        tenant_id,
        conversation_id: created.id,
        recent_user_message: "Führe den Workflow jetzt aus.",
      })
    ).all,
  ).toBe(true);
});

test("honors a current no-live instruction before it is persisted", async () => {
  const created = await conversation();
  expect(
    (
      await conversationExecutionSuppression({
        db: testDb.db,
        tenant_id,
        conversation_id: created.id,
        recent_user_message: "Do not run this workflow live.",
      })
    ).all,
  ).toBe(true);
});

test("does not read a veto from another tenant", async () => {
  const created = await conversation();
  await testDb.db.insert(conversationMessages).values({
    tenant_id,
    conversation_id: created.id,
    role: "user",
    content: "Nicht live ausführen.",
  });
  expect(
    (
      await conversationExecutionSuppression({
        db: testDb.db,
        tenant_id: "00000000-0000-4000-8000-000000000099",
        conversation_id: created.id,
      })
    ).all,
  ).toBe(false);
});

const PREPARE_WITHOUT_LIVE_EFFECTS =
  "Bereite diesen Ablauf für den automatischen Betrieb vor. Nicht aktivieren, keine Live-Wirkungen freigeben oder ausführen. Erlaubte Prüfungen selbst übernehmen.";

test("a no-live-effects preparation suppresses live execution only, also on a resume turn", async () => {
  const created = await conversation();
  await testDb.db.insert(conversationMessages).values([
    {
      tenant_id,
      conversation_id: created.id,
      role: "user",
      content: PREPARE_WITHOUT_LIVE_EFFECTS,
    },
    { tenant_id, conversation_id: created.id, role: "user", content: "PROD" },
  ]);
  expect(
    await conversationExecutionSuppression({
      db: testDb.db,
      tenant_id,
      conversation_id: created.id,
      recent_user_message: "PROD",
    }),
  ).toEqual({ live: true, all: false });
  expect(
    await conversationExecutionSuppression({
      db: testDb.db,
      tenant_id,
      conversation_id: created.id,
      recent_user_message: null,
    }),
  ).toEqual({ live: true, all: false });
  expect(
    (
      await conversationExecutionSuppression({
        db: testDb.db,
        tenant_id,
        conversation_id: created.id,
      })
    ).all,
  ).toBe(false);
});

test("a current no-test instruction suppresses previews before it is persisted", async () => {
  const created = await conversation();
  expect(
    await conversationExecutionSuppression({
      db: testDb.db,
      tenant_id,
      conversation_id: created.id,
      recent_user_message: "Bitte keinen Testlauf starten.",
    }),
  ).toEqual({ live: true, all: true });
});

test("a neutral conversation suppresses nothing", async () => {
  const created = await conversation();
  await testDb.db.insert(conversationMessages).values({
    tenant_id,
    conversation_id: created.id,
    role: "user",
    content: "Run the workflow",
  });
  expect(
    await conversationExecutionSuppression({
      db: testDb.db,
      tenant_id,
      conversation_id: created.id,
      recent_user_message: null,
    }),
  ).toEqual({ live: false, all: false });
});

async function userTurns(conversation_id: string, contents: string[]) {
  const start = Date.parse("2026-01-01T00:00:00.000Z");
  await testDb.db.insert(conversationMessages).values(
    contents.map((content, index) => ({
      tenant_id,
      conversation_id,
      role: "user" as const,
      content,
      created_at: new Date(start + index * 1000),
    })),
  );
}

test("a later explicit run request lifts an earlier no-run veto for the turn", async () => {
  const created = await conversation();
  await userTurns(created.id, ["Bitte nicht ausführen.", "Führe den Workflow jetzt aus."]);
  const input = {
    db: testDb.db,
    tenant_id,
    conversation_id: created.id,
    recent_user_message: "Führe den Workflow jetzt aus.",
  };
  expect(await turnExecutionSuppression(input)).toEqual({ live: false, all: false });
  expect(await executionSuppressionRefusal({ ...input, live_tool: true })).toBeNull();
  expect(await turnExecutionSuppression({ ...input, recent_user_message: null })).toEqual({
    live: false,
    all: false,
  });
});

test("a later explicit delivery request lifts an earlier draft-only instruction", async () => {
  const created = await conversation();
  await userTurns(created.id, [
    "Erstelle einen Entwurf, aber führe ihn nicht aus.",
    "Bitte sende dieses Problem jetzt an den Dienst.",
  ]);
  expect(
    await turnExecutionSuppression({
      db: testDb.db,
      tenant_id,
      conversation_id: created.id,
      recent_user_message: "Bitte sende dieses Problem jetzt an den Dienst.",
    }),
  ).toEqual({ live: false, all: false });
});

test("“as a draft” holds live effects until the person asks to run it", async () => {
  const created = await conversation();
  await userTurns(created.id, ["Save the workflow as a draft.", "what now?"]);
  const input = { db: testDb.db, tenant_id, conversation_id: created.id };
  expect(
    (await turnExecutionSuppression({ ...input, recent_user_message: "what now?" })).live,
  ).toBe(true);
  await userTurns(created.id, ["Run the workflow now."]);
  expect(
    (await turnExecutionSuppression({ ...input, recent_user_message: "Run the workflow now." }))
      .live,
  ).toBe(false);
});

test("a later case status request permits a saved read after a draft-only instruction", async () => {
  const created = await conversation();
  await userTurns(created.id, [
    "Erstelle einen Entwurf, aber führe ihn nicht aus.",
    "Wie steht meine Anfrage Nummer 5?",
  ]);
  expect(
    await turnExecutionSuppression({
      db: testDb.db,
      tenant_id,
      conversation_id: created.id,
      recent_user_message: "Wie steht meine Anfrage Nummer 5?",
    }),
  ).toEqual({ live: false, all: false });
});

test("a no-run veto still holds for neutral turns after it", async () => {
  const created = await conversation();
  await userTurns(created.id, [
    "Run the workflow",
    "Bitte nicht ausführen.",
    "Zeig mir die Schritte",
  ]);
  const input = {
    db: testDb.db,
    tenant_id,
    conversation_id: created.id,
    recent_user_message: "Zeig mir die Schritte",
  };
  expect(await turnExecutionSuppression(input)).toEqual({ live: true, all: true });
  expect((await executionSuppressionRefusal({ ...input, live_tool: true }))?.error_code).toBe(
    "explicit_no_run",
  );
});

test("a no-live preparation after an older run request still holds on an answered choice", async () => {
  const created = await conversation();
  await userTurns(created.id, ["Führe den Workflow aus", PREPARE_WITHOUT_LIVE_EFFECTS, "PROD"]);
  expect(
    await turnExecutionSuppression({
      db: testDb.db,
      tenant_id,
      conversation_id: created.id,
      recent_user_message: "PROD",
    }),
  ).toEqual({ live: true, all: false });
});

async function resolvedConfirm(conversation_id: string, kind: string, at: string) {
  await testDb.db.insert(conversationElicitations).values({
    tenant_id,
    conversation_id,
    tool_name: "ask_user_confirm",
    summary: kind,
    input: { question: "Run it?", commit_intent: { kind, payload: {}, description: kind } },
    output: { confirmed: true },
    status: "resolved",
    decided_at: new Date(at),
  });
}

test("a confirmed run card after a no-run instruction lifts it", async () => {
  const created = await conversation();
  await userTurns(created.id, ["Build it, but don't run it yet."]);
  await resolvedConfirm(created.id, "run_workflow", "2026-01-01T00:00:05.000Z");
  const input = { db: testDb.db, tenant_id, conversation_id: created.id };
  expect(await turnExecutionSuppression(input)).toEqual({ live: false, all: false });
  expect(await conversationExecutionSuppression(input)).toEqual({ live: false, all: false });
  expect(await executionSuppressionRefusal({ ...input, live_tool: true })).toBeNull();
});

test("a no-run instruction after a confirmed run card holds again", async () => {
  const created = await conversation();
  await resolvedConfirm(created.id, "run_workflow", "2025-12-31T00:00:00.000Z");
  await userTurns(created.id, ["Build it, but don't run it yet."]);
  expect(
    await turnExecutionSuppression({ db: testDb.db, tenant_id, conversation_id: created.id }),
  ).toEqual({ live: true, all: true });
});

test("a bare yes or a confirmed save keeps a no-run instruction", async () => {
  const created = await conversation();
  await userTurns(created.id, ["Build it, but don't run it yet.", "ja"]);
  await resolvedConfirm(created.id, "save_workflow_draft", "2026-01-01T00:00:05.000Z");
  expect(
    await turnExecutionSuppression({
      db: testDb.db,
      tenant_id,
      conversation_id: created.id,
      recent_user_message: "ja",
    }),
  ).toEqual({ live: true, all: true });
});
