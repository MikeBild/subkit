import { afterAll, beforeAll, expect, test } from "bun:test";
import { type ServerType, serve } from "@hono/node-server";
import { eq } from "drizzle-orm";
import { LocalLauncher } from "../../../../desktop/src/main/local-workspace-launcher.ts";
import { signBrowserCsrf, verifyBrowserSession } from "../../auth/browser-session.ts";
import { getConfig, installRuntimeConfig } from "../../config/loader.ts";
import { conversationMessages, conversationTurns } from "../../db/schema/index.ts";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import { createPowerState } from "../../scheduler/power-state.ts";
import { waitFor } from "../../test-helpers/determinism/wait.ts";
import { stubProviderHttp } from "../../test-helpers/provider-http.ts";
import { ensureTestConfig } from "../../test-helpers/test-config.ts";
import { buildDefaultRegistry, createApp } from "../server.ts";

const PORT = 47_323;
const SECRET = "d".repeat(43);
const FIXTURE_KEY = "fixture-desktop-openai-key";
const FIRST_ANSWER = "The first answer arrived through the configured provider.";

let database: TestDb;
let server: ServerType;
let previousConfig: ReturnType<typeof getConfig>;

function openAiResponse(model: string, text: string, stream: boolean): Response {
  const response = {
    id: "resp_desktop_first_answer",
    object: "response",
    created_at: 1,
    status: "completed",
    model,
    output: [
      {
        type: "message",
        id: "msg_desktop_first_answer",
        role: "assistant",
        status: "completed",
        content: [{ type: "output_text", text, annotations: [] }],
      },
    ],
    usage: { input_tokens: 4, output_tokens: 7, total_tokens: 11 },
  };
  if (!stream) return Response.json(response);
  const events = [
    { type: "response.created", response: { ...response, status: "in_progress", output: [] } },
    {
      type: "response.output_item.added",
      output_index: 0,
      item: { type: "message", id: "msg_desktop_first_answer", role: "assistant", content: [] },
    },
    {
      type: "response.output_text.delta",
      item_id: "msg_desktop_first_answer",
      output_index: 0,
      content_index: 0,
      delta: text,
    },
    {
      type: "response.output_text.done",
      item_id: "msg_desktop_first_answer",
      output_index: 0,
      content_index: 0,
      text,
    },
    {
      type: "response.output_item.done",
      output_index: 0,
      item: response.output[0],
    },
    { type: "response.completed", response },
  ];
  return new Response(
    events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""),
    { headers: { "content-type": "text/event-stream" } },
  );
}

beforeAll(async () => {
  await ensureTestConfig();
  previousConfig = structuredClone(getConfig());
  database = await createTestDb("desktop-first-answer");
  const app = createApp({
    db: database.db,
    registry: buildDefaultRegistry(database.db),
    localWorkspace: {
      preferredPort: PORT,
      port: PORT,
      launchSecret: SECRET,
      power: createPowerState(),
    },
  });
  server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: PORT });
  await fetch(`http://127.0.0.1:${PORT}/health`);
}, 120_000);

afterAll(async () => {
  if (previousConfig) installRuntimeConfig(previousConfig);
  await new Promise<void>((resolve) => server?.close(() => resolve()));
  await database?.cleanup();
}, 120_000);

test("a fresh Desktop profile reaches its first non-mock answer without advanced settings", async () => {
  let cookie = "";
  const desktop = new LocalLauncher({ port: PORT, launchSecret: SECRET }, () => ({
    fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      if (cookie) headers.set("cookie", cookie);
      const response = await fetch(input, { ...init, headers });
      const issued = response.headers.get("set-cookie");
      if (issued) cookie = issued.split(";", 1)[0] ?? "";
      return response;
    },
  }));
  const transport = stubProviderHttp(async (call, request) => {
    expect(call.url).toBe("https://api.openai.com/v1/responses");
    expect(request.headers.get("authorization")).toBe(`Bearer ${FIXTURE_KEY}`);
    const body = (await request.json()) as { model: string; stream?: boolean };
    return openAiResponse(body.model, FIRST_ANSWER, body.stream === true);
  });
  try {
    const signedIn = await desktop.signIn({
      deviceId: "9c7e9388-c4e7-43d7-a53b-30b61384e4b8",
      deviceLabel: "Anna's Mac",
      name: "Anna",
    });
    expect(signedIn.ai).toMatchObject({ configured: false, tools: null });
    expect(cookie).toStartWith("subkit_installation_");

    expect(
      await desktop.storeAi({ kind: "provider", provider: "openai", key: FIXTURE_KEY }),
    ).toEqual({ accepted: true, tools: null });
    const session = await verifyBrowserSession(decodeURIComponent(cookie.split("=")[1] ?? ""));
    if (!session) throw new Error("desktop did not issue a verifiable installation session");

    const response = await fetch(`${desktop.origin}${signedIn.cockpitPath}api/v1/conversations`, {
      method: "POST",
      headers: {
        cookie,
        "content-type": "application/json",
        "x-subkit-client": "desktop",
        "x-subkit-csrf": await signBrowserCsrf(session),
      },
      body: JSON.stringify({ initial_message: "Say hello." }),
    });
    expect(response.status).toBe(201);
    const body = (await response.json()) as { conversation: { id: string } };
    expect(body.conversation.id).toBeString();
    let saved: Array<{ role: string; content: unknown }> = [];
    let turnState: string | undefined;
    await waitFor(
      async () => {
        saved = await database.db
          .select({ role: conversationMessages.role, content: conversationMessages.content })
          .from(conversationMessages)
          .where(eq(conversationMessages.conversation_id, body.conversation.id));
        [turnState] = (
          await database.db
            .select({ state: conversationTurns.state })
            .from(conversationTurns)
            .where(eq(conversationTurns.conversation_id, body.conversation.id))
        ).map((turn) => turn.state);
        return (
          turnState === "failed" ||
          turnState === "cancelled" ||
          (turnState === "completed" && saved.some((message) => message.role === "assistant"))
        );
      },
      { tries: 100, sleepMs: 100, label: "desktop first chat turn" },
    );
    expect(turnState).toBe("completed");
    expect(saved.some((message) => message.role === "assistant")).toBe(true);
    expect(JSON.stringify(saved)).toContain(FIRST_ANSWER);
    expect(transport.calls.length).toBeGreaterThanOrEqual(2);
  } finally {
    transport.restore();
  }
}, 120_000);
