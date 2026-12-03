import { describe, expect, test } from "bun:test";
import type { readAiRoleRoutes } from "../persistence/role-routes.ts";
import { modelRouteFromAssignments } from "./role-route.ts";

type RoleAssignment = Awaited<ReturnType<typeof readAiRoleRoutes>>[number];

function assignment(results: Record<string, boolean | null | undefined>): RoleAssignment {
  return {
    role: "chat",
    model: "tool-capable-model",
    kind: "openai_compatible",
    connection_id: "connection-id",
    region: null,
    base_url: null,
    preset_id: null,
    has_key: true,
    workspace_credential: false,
    last_test: {
      model: "tool-capable-model",
      results,
      checks: ["streaming"],
      estimated_usd: null,
      max_output_tokens_per_call: 1024,
      suggested_roles: [],
      context_tokens: 8_192,
    },
  };
}

describe("modelRouteFromAssignments", () => {
  test("keeps tools available when an older capability report omitted the tools result", () => {
    const route = modelRouteFromAssignments("tenant-id", [assignment({ streaming: true })]);

    expect(route?.targets?.[0]).toMatchObject({
      model: "tool-capable-model",
      text_only: false,
    });
  });

  test("uses text-only mode only after an explicit failed tools check", () => {
    const route = modelRouteFromAssignments("tenant-id", [
      assignment({ streaming: true, tools: false }),
    ]);

    expect(route?.targets?.[0]).toMatchObject({ text_only: true });
  });
});
