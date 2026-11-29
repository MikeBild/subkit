import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { getConfig, installRuntimeConfig } from "../../config/index.ts";
import { createHttpTestServer } from "../../http/tests/setup.ts";
import { LlmAccessMissing } from "../../llm/errors.ts";
import { createAiConnection, updateAiConnection } from "../../llm/persistence/connections.ts";
import { replaceAiRoleRoute } from "../../llm/persistence/role-routes.ts";
import { createDeterministicUuidFactory } from "../../test-helpers/determinism/ids.ts";
import { embedTextsForWorkspace, queryEmbedder, workspaceEmbedder } from "../index.ts";

const nextId = createDeterministicUuidFactory(5);

let context: Awaited<ReturnType<typeof createHttpTestServer>>;

beforeAll(async () => {
  context = await createHttpTestServer("workspace-embedding-route");
});

afterAll(async () => {
  await context?.cleanup();
});

describe("workspace embedding routes", () => {
  test("the same model ID on different connections has distinct stored vectors", async () => {
    const actor = {
      tenant_id: context.tenantId,
      actor_type: "user" as const,
      actor_id: context.userId,
    };
    const identities = [];
    for (const server of ["first", "second"]) {
      const connection = await createAiConnection(context.db, actor, {
        name: server,
        kind: "openai_compatible",
        base_url: `https://${server}.example.test/v1`,
      });
      if (!connection) throw new Error("Embedding connection was not saved");
      expect(
        await replaceAiRoleRoute(context.db, actor, "embeddings", [
          { connection_id: connection.id, model: "shared-model" },
        ]),
      ).toBe("saved");
      const assigned = await workspaceEmbedder(context.db, context.tenantId);
      expect((await workspaceEmbedder(context.db, context.tenantId)).model).toBe(assigned.model);
      identities.push(assigned.model);
      await updateAiConnection(
        context.db,
        actor,
        connection.id,
        {
          base_url: `https://${server}.example.test/other/v1`,
        },
        undefined,
      );
      expect((await workspaceEmbedder(context.db, context.tenantId)).model).not.toBe(
        assigned.model,
      );
    }
    expect(new Set(identities).size).toBe(2);
  });

  test("uses the allowed assigned gateway for embeddings", async () => {
    const requests: Array<{ path: string; key: string | null; model: string }> = [];
    const gateway = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(request) {
        const body = (await request.json()) as { model?: string; input: string[] };
        requests.push({
          path: new URL(request.url).pathname,
          key: request.headers.get("authorization"),
          model: body.model ?? "",
        });
        return Response.json({
          object: "list",
          data: body.input.map((_, index) => ({
            object: "embedding",
            index,
            embedding: index === 0 ? [1, 0, 0] : [0, 1, 0],
          })),
          model: "text-embedding-fixture",
          usage: { prompt_tokens: 2, total_tokens: 2 },
        });
      },
    });
    const previous = getConfig();
    try {
      const connection = await createAiConnection(
        context.db,
        {
          tenant_id: context.tenantId,
          actor_type: "user",
          actor_id: context.userId,
        },
        {
          name: "Allowed embedding gateway",
          kind: "openai_compatible",
          base_url: new URL("/v1", gateway.url).href,
          api_key: "embedding-fixture-key",
        },
      );
      if (!connection) throw new Error("Could not create embedding connection");
      expect(
        await replaceAiRoleRoute(
          context.db,
          { tenant_id: context.tenantId, actor_type: "user", actor_id: context.userId },
          "embeddings",
          [{ connection_id: connection.id, model: "text-embedding-fixture" }],
        ),
      ).toBe("saved");
      const config = structuredClone(previous);
      config.tenants[context.tenantId] = {
        llm: {
          connection_policy: {
            gateway_id: connection.id,
            allowlist: [{ url: new URL("/v1/*", gateway.url).href }],
          },
        },
      };
      installRuntimeConfig(config);

      expect(
        await embedTextsForWorkspace(context.db, context.tenantId, ["first", "second"]),
      ).toEqual([
        [1, 0, 0],
        [0, 1, 0],
      ]);
      expect(requests).toEqual([
        {
          path: "/v1/embeddings",
          key: "Bearer embedding-fixture-key",
          model: "text-embedding-fixture",
        },
      ]);
      const route = await workspaceEmbedder(context.db, context.tenantId);
      expect(await queryEmbedder(route).embed("search here")).toEqual([1, 0, 0]);
      expect(requests[1]).toEqual(requests[0]);
    } finally {
      installRuntimeConfig(previous);
      gateway.stop(true);
    }
  });

  test("refuses a saved embedding route outside the required gateway before calling it", async () => {
    let calls = 0;
    const gateway = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch() {
        calls++;
        return Response.json({ data: [] });
      },
    });
    const previous = getConfig();
    try {
      const connection = await createAiConnection(
        context.db,
        {
          tenant_id: context.tenantId,
          actor_type: "user",
          actor_id: context.userId,
        },
        {
          name: "Blocked embedding gateway",
          kind: "openai_compatible",
          base_url: new URL("/v1", gateway.url).href,
          api_key: "blocked-key",
        },
      );
      if (!connection) throw new Error("Could not create blocked embedding connection");
      expect(
        await replaceAiRoleRoute(
          context.db,
          { tenant_id: context.tenantId, actor_type: "user", actor_id: context.userId },
          "embeddings",
          [{ connection_id: connection.id, model: "text-embedding-fixture" }],
        ),
      ).toBe("saved");
      const config = structuredClone(previous);
      config.tenants[context.tenantId] = {
        llm: { connection_policy: { gateway_id: nextId() } },
      };
      installRuntimeConfig(config);

      await expect(
        embedTextsForWorkspace(context.db, context.tenantId, ["must not leave the workspace"]),
      ).rejects.toBeInstanceOf(LlmAccessMissing);
      expect(calls).toBe(0);
    } finally {
      installRuntimeConfig(previous);
      gateway.stop(true);
    }
  });
});
