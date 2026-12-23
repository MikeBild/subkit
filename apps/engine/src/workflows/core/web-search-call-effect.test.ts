import { describe, expect, test } from "bun:test";
import { compileWorkflowEffectManifest } from "./effect-manifest.ts";

const TENANT = "00000000-0000-4000-8000-000000000001";
const WORKFLOW = "00000000-0000-4000-8000-000000000002";
const VERSION = "00000000-0000-4000-8000-000000000003";

function compile(steps: unknown[]) {
  return compileWorkflowEffectManifest({
    tenant_id: TENANT,
    workflow_id: WORKFLOW,
    workflow_version_id: VERSION,
    execution_environment: "prod",
    execution_options_digest: "a".repeat(64),
    definition: { name: "watch", steps },
    bindings: [],
  });
}

const search = {
  id: "search",
  kind: "web_search",
  query: "Tesla ${input.market} 0% financing Model Y",
  instructions: "Answer for ${scope.prefs.data.language}",
  connection: "OpenAI",
  output_schema: { type: ["object", "null"] },
};

describe("a web_search step in the effect manifest", () => {
  test("is declared as a model call with the data paths it sends to the provider", () => {
    const result = compile([search]);
    expect(result.manifest.model_calls).toEqual([
      {
        step_id: "search",
        flow: "workflow_step",
        effect: "read",
        max_output_tokens: 4096,
        repeated: false,
        data_paths: ["input.market", "scope.prefs.data.language"],
      },
    ]);
  });

  test("a for_each web search repeats its model call", () => {
    const result = compile([{ ...search, for_each: "${input.markets}" }]);
    expect(result.manifest.model_calls?.[0]?.repeated).toBe(true);
  });
});
