import { afterAll, beforeAll, expect, test } from "bun:test";
import { createAiSettingsTestServer } from "./ai-settings-fixture.ts";

let context: Awaited<ReturnType<typeof createAiSettingsTestServer>>;
let anthropicId: string;

beforeAll(async () => {
  context = await createAiSettingsTestServer("workspace-ai-role-capability");
  const created = await context.request("POST", "", {
    name: "Anthropic",
    kind: "anthropic",
    api_key: "sk-ant-role-capability-fixture",
  });
  expect(created.status).toBe(201);
  anthropicId = ((await created.json()) as { id: string }).id;
});

afterAll(async () => {
  await context?.cleanup();
});

async function assign(role: string, model: string) {
  const response = await fetch(`${context.baseUrl}/v1/settings/ai/roles/${role}`, {
    method: "PUT",
    headers: { authorization: `Bearer ${context.apiKey}`, "content-type": "application/json" },
    body: JSON.stringify({ targets: [{ connection_id: anthropicId, model }] }),
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

test("a chat model is refused for the embeddings role", async () => {
  const outcome = await assign("embeddings", "claude-opus-5-5");
  expect(outcome.status, JSON.stringify(outcome.body)).toBe(422);
});

test("a chat model is refused for the transcription role", async () => {
  const outcome = await assign("transcription", "claude-opus-5-5");
  expect(outcome.status, JSON.stringify(outcome.body)).toBe(422);
});

test("a chat model stays assignable to the chat role", async () => {
  const outcome = await assign("chat", "claude-opus-5-5");
  expect(outcome.status, JSON.stringify(outcome.body)).toBe(200);
});
