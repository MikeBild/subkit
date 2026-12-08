import { describe, expect, mock, test } from "bun:test";
import type { AiModelRole } from "@shared/llm-providers.ts";
import { modelFitsRole } from "@shared/model-role-capability.ts";

const real = await import("../../../llm/index.ts");
const saves: { role: AiModelRole; targets: { connection_id: string; model: string }[] }[] = [];

mock.module("../../../llm/index.ts", () => ({
  ...real,
  replaceAiRoleRoute: async (
    _db: unknown,
    _actor: unknown,
    role: AiModelRole,
    targets: { connection_id: string; model: string }[],
  ) => {
    saves.push({ role, targets });
    return targets.every((target) => modelFitsRole(role, "anthropic", target.model))
      ? "saved"
      : "capability_missing";
  },
}));

const { isRejection } = await import("../index.ts");
const { setAiRoleRouteOperation } = await import("../ai-role-routes.ts");

const scope = {
  db: {} as never,
  tenant_id: "00000000-0000-4000-8000-000000000001",
  principal: null,
  actor: { id: "00000000-0000-4000-8000-000000000002", type: "user" as const },
};
const connection_id = "00000000-0000-4000-8000-000000000003";

async function assign(role: AiModelRole, model: string) {
  return setAiRoleRouteOperation.handler(scope, { role, targets: [{ connection_id, model }] });
}

describe("settings.ai.roles.set", () => {
  test("a chat model for the embeddings role is refused with ai_role_capability_missing", async () => {
    const outcome = await assign("embeddings", "claude-opus-5-5");
    expect(isRejection(outcome)).toBe(true);
    if (!isRejection(outcome)) return;
    expect(outcome.status).toBe(422);
    expect(outcome.code).toBe("ai_role_capability_missing");
    expect(outcome.message).toContain("embeddings");
  });

  test("a chat model for the transcription role is refused", async () => {
    const outcome = await assign("transcription", "claude-sonnet-5-5");
    expect(isRejection(outcome) && outcome.code).toBe("ai_role_capability_missing");
  });

  test("a chat model for a chat role is saved unchanged", async () => {
    const outcome = await assign("summarize", "claude-haiku-5-5");
    expect(isRejection(outcome)).toBe(false);
    expect(outcome).toEqual({
      role: "summarize",
      targets: [{ connection_id, model: "claude-haiku-5-5" }],
    });
    expect(saves.at(-1)?.role).toBe("summarize");
  });

  test("the 422 is part of the documented contract", () => {
    expect(setAiRoleRouteOperation.http?.errors?.[422]).toMatch(/capability/);
  });
});
