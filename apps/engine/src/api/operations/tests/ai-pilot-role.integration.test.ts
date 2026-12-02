import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { tenants } from "../../../db/schema/index.ts";
import { createSecondaryTenant } from "../../../http/tests/setup.ts";
import { createAiSettingsTestServer } from "./ai-settings-fixture.ts";

let context: Awaited<ReturnType<typeof createAiSettingsTestServer>>;
beforeAll(async () => {
  context = await createAiSettingsTestServer("workspace-ai-pilot-role");
});
afterAll(async () => {
  await context?.cleanup();
});

function roles(key: string, method = "GET", role = "", body?: unknown) {
  return fetch(`${context.baseUrl}/v1/settings/ai/roles${role ? `/${role}` : ""}`, {
    method,
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function connection(key: string, name: string) {
  const created = await context.request("POST", "", { name, kind: "anthropic" }, key);
  expect(created.status).toBe(201);
  return ((await created.json()) as { id: string }).id;
}

describe("hosted trial pilot role", () => {
  test("only the operator workspace can assign it, with one target, and sees its status", async () => {
    await context.db.update(tenants).set({ is_operator: false });
    await context.db
      .update(tenants)
      .set({ is_operator: true })
      .where(eq(tenants.id, context.tenantId));
    const workspace = await createSecondaryTenant(context, "pilot-member");
    const foreign = await connection(workspace.admin.apiKey, "Member access");
    const refused = await roles(workspace.admin.apiKey, "PUT", "pilot", {
      targets: [{ connection_id: foreign, model: "claude-haiku-4-5" }],
    });
    expect(refused.status).toBe(403);
    expect(await (await roles(workspace.admin.apiKey)).json()).toEqual({ items: [] });

    const first = await connection(context.apiKey, "Pilot access");
    const second = await connection(context.apiKey, "Second access");
    const tooMany = await roles(context.apiKey, "PUT", "pilot", {
      targets: [
        { connection_id: first, model: "claude-haiku-4-5" },
        { connection_id: second, model: "claude-haiku-4-5" },
      ],
    });
    expect(tooMany.status).toBe(422);
    expect(await (await roles(context.apiKey)).json()).toMatchObject({
      pilot: { status: "not_assigned" },
    });
    const saved = await roles(context.apiKey, "PUT", "pilot", {
      targets: [{ connection_id: first, model: "claude-haiku-4-5" }],
    });
    expect(saved.status).toBe(200);
    expect(await (await roles(context.apiKey)).json()).toMatchObject({
      items: [{ role: "pilot", connection_id: first, model: "claude-haiku-4-5" }],
      pilot: { status: "missing_key" },
    });
  });
});
