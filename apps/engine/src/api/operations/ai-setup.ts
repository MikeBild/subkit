import { z } from "@hono/zod-openapi";
import { AI_SETUP_CONNECTION_STATES, AI_SETUP_NEXT_STEPS } from "@shared/ai-setup.ts";
import { AI_CONNECTION_KINDS, AI_MODEL_ROLES } from "@shared/llm-providers.ts";
import { AuditAction } from "../../audit/index.ts";
import {
  type AiSetupView,
  ConnectionModelId,
  checkSelectedModel,
  readAiPrimary,
  readAiSetup,
  readSelectionCheck,
  recordSelectionCheck,
  writeAiSelection,
} from "../../llm/index.ts";
import { AI_CONNECTION_CHECK_MESSAGES as AI_CONNECTION_CHECK_MESSAGE } from "../../llm/runtime/connection-check.ts";
import { principalHolds } from "../../rbac/index.ts";
import {
  AiSelectionCheckSchema,
  CHECK_FAILURE_422,
  checkFailureDetails,
} from "./ai-connection-check.ts";
import { defineOperation, type OperationScope, reject } from "./index.ts";
import { SpendLimitSchema, spendBody, spendView } from "./spend-limit.ts";

const Target = z.object({ connection_id: z.uuid(), model: ConnectionModelId }).strict();
const Price = z
  .object({
    input_per_mtok: z.number().nonnegative(),
    output_per_mtok: z.number().nonnegative(),
    currency: z.string(),
    source: z
      .string()
      .describe(
        "catalog, catalog_normalized, override, connection, or catalog_estimate for a gateway that resells a catalog model",
      ),
  })
  .openapi("AiSetupPrice");

const Setup = z
  .object({
    connections: z.array(
      z.object({
        id: z.uuid(),
        name: z.string(),
        kind: z.enum(AI_CONNECTION_KINDS),
        label: z.string().describe("Provider name to show people."),
        has_key: z.boolean(),
        status: z.enum(AI_SETUP_CONNECTION_STATES),
      }),
    ),
    models: z
      .array(
        z.object({
          connection_id: z.uuid(),
          model: z.string(),
          name: z.string(),
          recommended: z.boolean(),
          economical: z.boolean(),
          capable: z.boolean(),
          price: z
            .union([Price, z.null()])
            .describe("null when no price is known; such calls are not counted toward the budget."),
          typical_reply_cost: z
            .number()
            .nonnegative()
            .nullable()
            .describe("Estimated cost of one typical chat reply (3,000 tokens in, 600 out)."),
        }),
      )
      .describe(
        "Chat models the saved keys can reach, live from each provider, with names and prices.",
      ),
    selection: z.object({
      primary: Target.nullable(),
      fallback: Target.nullable(),
      role_overrides: z
        .array(z.enum(AI_MODEL_ROLES))
        .describe(
          "Roles with their own assignment; all other text work follows the primary model.",
        ),
    }),
    budget: z.union([SpendLimitSchema, z.null()]).describe("null without stats:read."),
    next_step: z.enum(AI_SETUP_NEXT_STEPS),
  })
  .openapi("AiSetup");

type SetupBody = z.infer<typeof Setup>;
const SetupQuery = z.object({
  refresh: z
    .enum(["true", "false"])
    .optional()
    .describe("Read the provider model lists again instead of the 10-minute cache."),
});

async function setupBody(scope: OperationScope, view: AiSetupView): Promise<SetupBody> {
  const budget =
    scope.principal && (await principalHolds(scope.db, scope.principal, "stats:read"))
      ? spendBody(await spendView(scope))
      : null;
  return { ...view, budget };
}

export const getAiSetupOperation = defineOperation<z.infer<typeof SetupQuery>, SetupBody>({
  id: "settings.ai.setup.get",
  summary: "Read the AI setup: providers, priced models, selection and budget",
  permission: "settings:read",
  effect: "read",
  async handler(scope, query) {
    const view = await readAiSetup(scope.db, scope.tenant_id, {
      refresh: query.refresh === "true",
    });
    return setupBody(scope, view);
  },
  http: {
    method: "get",
    path: "/v1/settings/ai/setup",
    tags: ["settings"],
    query: SetupQuery,
    response: Setup,
    description:
      "One call for every surface that sets up AI: the saved provider connections and their state, the chat models their keys reach with names and prices, the chosen model and fallback, the monthly budget and the next step.",
    success: { status: 200, description: "AI setup of the current workspace" },
    errors: { 401: "Unauthorized", 403: "Forbidden" },
    toInput: ({ query }) => query as z.infer<typeof SetupQuery>,
    toBody: (result) => result,
    responseHeaders: () => ({ "Cache-Control": "no-store" }),
  },
});

const SelectionBody = z
  .object({
    primary: Target,
    fallback: Target.nullable().default(null),
    check: z
      .enum(["run", "skip"])
      .default("run")
      .describe(
        "run — send a short test request to a newly chosen primary model before saving; skip — save without it (Continue anyway).",
      ),
    switched_from: ConnectionModelId.optional().describe(
      "The model that failed the check when primary is the suggested model taken instead. Recorded in the audit log.",
    ),
  })
  .strict()
  .refine(
    (body) =>
      !body.fallback ||
      body.fallback.connection_id !== body.primary.connection_id ||
      body.fallback.model !== body.primary.model,
    "Choose a different model as fallback",
  )
  .openapi("AiSelectionBody");
type SelectionInput = z.infer<typeof SelectionBody>;

const SelectionResult = Setup.extend({ check: AiSelectionCheckSchema }).openapi(
  "AiSelectionResult",
);
type SelectionResultBody = z.infer<typeof SelectionResult>;

const policyRefused = () =>
  reject.conflict(
    "The workspace AI policy refuses this connection.",
    undefined,
    "ai_connection_policy_refused",
  );

export const putAiSelectionOperation = defineOperation<SelectionInput, SelectionResultBody>({
  id: "settings.ai.selection.put",
  summary: "Choose the model that answers and its fallback",
  permission: "settings:write",
  requiredPermissions: [{ permission: "identity:write" }],
  effect: "write",
  audit: AuditAction.SETTINGS_CHANGED,
  async handler(scope, input) {
    const current = await readAiPrimary(scope.db, scope.tenant_id);
    const changed =
      !current ||
      current.connection_id !== input.primary.connection_id ||
      current.model !== input.primary.model;
    const outcome =
      changed && input.check === "run"
        ? await checkSelectedModel(scope.db, scope.tenant_id, input.primary)
        : null;
    if (outcome?.status === "missing_connection") return reject.notFound("AI connection");
    if (outcome?.status === "policy_refused") return policyRefused();
    if (outcome?.status === "failed") {
      const { status: _status, code, ...failure } = outcome;
      return reject.unprocessable(
        AI_CONNECTION_CHECK_MESSAGE[code],
        checkFailureDetails(failure),
        code,
      );
    }
    const saved = await writeAiSelection(
      scope.db,
      { tenant_id: scope.tenant_id, actor_id: scope.actor.id, actor_type: scope.actor.type },
      { primary: input.primary, fallback: input.fallback },
      {
        check: outcome ? outcome.status : changed ? "skipped" : "unchanged",
        ...(input.switched_from ? { switched_from: input.switched_from } : {}),
      },
    );
    if (saved === "policy_refused") return policyRefused();
    if (saved === "missing_connection") return reject.notFound("AI connection");
    const check = outcome
      ? recordSelectionCheck(scope.tenant_id, input.primary, outcome)
      : readSelectionCheck(scope.tenant_id, input.primary);
    return { ...(await setupBody(scope, await readAiSetup(scope.db, scope.tenant_id))), check };
  },
  http: {
    method: "put",
    path: "/v1/settings/ai/selection",
    tags: ["settings"],
    body: SelectionBody,
    response: SelectionResult,
    description:
      "Saves the chat model and its fallback for this workspace. Authoring, background, judging and summaries follow it unless a role has its own assignment. A newly chosen primary model first gets the same short test request as a new connection: when it fails within 20 seconds nothing is saved and the 422 names why, with a smaller model of the same connection that answered when there is one. After 20 seconds the choice is saved and the check finishes in the background; read its result from GET /v1/settings/ai/selection/check.",
    success: { status: 200, description: "Updated AI setup with the result of the model check" },
    errors: {
      400: "Invalid input",
      401: "Unauthorized",
      403: "Forbidden",
      404: "Connection not found",
      409: "Connection refused by workspace policy",
      422: CHECK_FAILURE_422,
    },
    toInput: ({ json }) => json as SelectionInput,
    toBody: (result) => result,
  },
});

export const getAiSelectionCheckOperation = defineOperation<
  Record<string, never>,
  z.infer<typeof AiSelectionCheckSchema>
>({
  id: "settings.ai.selection.check.get",
  summary: "Read the result of the check for the chosen chat model",
  permission: "settings:read",
  effect: "read",
  async handler(scope) {
    return readSelectionCheck(scope.tenant_id, await readAiPrimary(scope.db, scope.tenant_id));
  },
  http: {
    method: "get",
    path: "/v1/settings/ai/selection/check",
    tags: ["settings"],
    response: AiSelectionCheckSchema,
    description:
      "The latest check of the chosen chat model: pending while it still runs in the background, then passed or failed with the reason and a suggested smaller model.",
    success: { status: 200, description: "Check of the chosen chat model" },
    errors: { 401: "Unauthorized", 403: "Forbidden" },
    toInput: () => ({}),
    toBody: (result) => result,
    responseHeaders: () => ({ "Cache-Control": "no-store" }),
  },
});
