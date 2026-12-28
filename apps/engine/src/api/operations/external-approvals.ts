import { z } from "@hono/zod-openapi";
import { AuditAction, auditAwait } from "../../audit/index.ts";
import { DriverEnum } from "../../connectors/index.ts";
import {
  type Executor,
  type RunRulePorts,
  readRunRules,
  type ScopedTx,
  withTenantScope,
} from "../../db/index.ts";
import {
  connectorBaseUrls,
  effectiveApproval,
  externalPolicyView,
  httpOperation,
  lockApprovalWorkspace,
  operationWrites,
  type ProposalSurface,
  readConnectorParticipation,
  readExternalPolicy,
  ruleRowChanges,
  sameAction,
  saveExternalPolicy,
} from "../../identity/index.ts";
import {
  loadWorkflowAuthorityEnvironments,
  previewWorkflowAuthority,
} from "../../workflows/index.ts";
import { IdParam } from "../common-schemas.ts";
import {
  isBrowserSession,
  proposeApprovalChange,
  readOpenRuleProposals,
  reissueProposalLink,
} from "./approval-proposals.ts";
import { defineOperation, isRejection, type Rejection, reject } from "./index.ts";
import { applyingAdministrator, readingAdministrator } from "./workspace-approvals-access.ts";

const validMcpOperation = (operation: string) =>
  /^[\w.-]{1,128}$/.test(operation) ||
  [
    "resources/list",
    "resources/templates/list",
    "resources/read",
    "prompts/list",
    "prompts/get",
  ].includes(operation);
const RELATIVE_HTTP_OPERATION = /^(GET|HEAD|POST|PUT|PATCH|DELETE) (\/\S*)$/;

async function withConnectorUrls<R extends z.infer<typeof ApprovalRuleRowSchema>>(
  db: Executor,
  tenant: string,
  rules: readonly R[],
): Promise<R[]> {
  const ids = [
    ...new Set(
      rules.flatMap((r) =>
        r.area === "http" &&
        r.connector_id &&
        r.operation &&
        RELATIVE_HTTP_OPERATION.test(r.operation)
          ? [r.connector_id]
          : [],
      ),
    ),
  ];
  if (ids.length === 0) return [...rules];
  const bases = await connectorBaseUrls(db, tenant, ids);
  return rules.map((r) => {
    const relative = r.operation ? RELATIVE_HTTP_OPERATION.exec(r.operation) : null;
    const base = r.connector_id ? bases.get(r.connector_id) : undefined;
    if (r.area !== "http" || !relative || !base) return r;
    const operation = httpOperation(base, relative[1]!, relative[2]!);
    return operation ? { ...r, operation } : r;
  });
}
const path = "/v1/workspace/approval-rules";
const RUN_RULE_PORTS: RunRulePorts = {
  prodSummary: async (db, tenant_id, workflow) =>
    (await loadWorkflowAuthorityEnvironments(db, tenant_id, workflow)).prod,
  currentManifest: async (db, input) => (await previewWorkflowAuthority(input, db)).manifest,
};
const RunRuleSchema = z
  .object({
    rule_id: z.string().uuid().describe("The approval id; `?rule_id=` lands on this row."),
    workflow_id: z.string().uuid(),
    workflow_name: z.string(),
    version: z.number().int().nullable(),
    state: z.enum(["confirmed", "asks_again"]),
    confirmed_by: z
      .string()
      .nullable()
      .describe("Who confirmed the version; null when that member no longer exists."),
    since: z.string().nullable(),
    until: z.string().nullable().describe("null: until revoked."),
    max_runs: z.number().int().nullable(),
    remaining_runs: z.number().int().nullable(),
    reads: z.array(z.string()),
    writes: z.array(z.string()),
    targets: z.array(z.string()),
    reasons: z.array(
      z.discriminatedUnion("kind", [
        z.object({ kind: z.enum(["new_write", "new_read"]), target: z.string() }),
        z.object({ kind: z.literal("model_call") }),
        z.object({ kind: z.literal("new_version"), version: z.number().int().nullable() }),
        z.object({ kind: z.literal("expired") }),
        z.object({ kind: z.literal("used_up") }),
      ]),
    ),
  })
  .openapi("RunRule");
const tags = ["settings"];
export const ApprovalRuleRowSchema = z.object({
  class: z.literal("egress").optional(),
  area: z.enum(["workspace", ...DriverEnum.options] as const),
  connector_id: z.string().uuid().nullable(),
  operation: z.string().min(1).max(2048).nullable(),
  mode: z.enum(["ask", "allow"]),
});
const output = z
  .object({
    tenant_id: z.string().uuid(),
    revision: z.number().int(),
    rules: z.array(ApprovalRuleRowSchema),
    areas: z.array(DriverEnum),
    catalog: z.array(
      z.object({
        id: z.string().uuid(),
        name: z.string(),
        area: z.string(),
        origin: z.string().nullable(),
        environment: z.enum(["dev", "prod"]),
        operations: z.array(z.string()),
      }),
    ),
    legacy: z.array(z.object({ id: z.string().uuid(), name: z.string(), kind: z.string() })),
    uses: z.record(z.string(), z.number().int().nonnegative()),
    decisions: z
      .record(
        z.string(),
        z.object({
          held: z.number().int().nonnegative(),
          allowed: z.number().int().nonnegative(),
        }),
      )
      .describe(
        "Per rule id: calls the row held for approval and let through in the last 7 days, this workspace only.",
      ),
    proposals: z
      .record(
        z.string(),
        z.array(
          z.object({
            approval_id: z.string().uuid(),
            expires_at: z.string(),
            proposed_via: z.string(),
            summary: z.string(),
          }),
        ),
      )
      .optional()
      .describe("Per rule id: open change proposals that name the row, oldest first."),
    runs: z
      .array(RunRuleSchema)
      .optional()
      .describe(
        "Run rows: per workflow, the production approval that is confirmed or that asks again. Revoked and dev approvals are not listed.",
      ),
  })
  .openapi("WorkspaceExternalApprovals");
export const RulesUpdateSchema = z.object({
  expected_tenant_id: z.string().uuid(),
  revision: z.number().int().nonnegative(),
  rules: z.array(ApprovalRuleRowSchema).max(4096),
  adopt: z.array(z.string().uuid()).max(4096),
});
type View = z.infer<typeof output>;
export const getExternalApprovals = defineOperation<null, View>({
  id: "workspace.external_approvals.get",
  permission: "rbac:write",
  effect: "read",
  handler: async (scope) => {
    const person = readingAdministrator(scope.principal, scope.tenant_id);
    if (isRejection(person)) return person;
    return {
      ...(await externalPolicyView(scope.db, scope.tenant_id)),
      proposals: await readOpenRuleProposals(scope.db, scope.tenant_id),
      runs: await readRunRules(scope.db, scope.tenant_id, RUN_RULE_PORTS),
    };
  },
  http: {
    method: "get",
    path,
    tags,
    response: output,
    description:
      "Administrators read the rules with any credential: a browser session, an API key or an MCP OAuth token.",
    errors: { 403: "Administrator required" },
    toInput: () => null,
    toBody: (v) => v,
  },
});
type RulesUpdate = z.infer<typeof RulesUpdateSchema>;
type Policy = Awaited<ReturnType<typeof readExternalPolicy>>;
type Rule = z.infer<typeof ApprovalRuleRowSchema>;
interface ValidRulesChange {
  readonly rules: Rule[];
  readonly adopted: string[];
  readonly names: ReadonlyMap<string, string>;
}
export interface ProposalProvenance {
  readonly proposal_id: string;
  readonly proposed_by: string;
  readonly proposed_via: ProposalSurface;
}

async function validateRulesChange(
  tx: Executor,
  tenant: string,
  current: Policy,
  input: Pick<RulesUpdate, "rules" | "adopt">,
): Promise<ValidRulesChange | Rejection> {
  const view = await externalPolicyView(tx, tenant);
  const rules = await withConnectorUrls(tx, tenant, input.rules);
  for (const [i, r] of rules.entries()) {
    if (rules.slice(0, i).some((other) => sameAction(other, r)))
      return reject.unprocessable("Duplicate approval rule");
    const connector = view.catalog.find((c) => c.id === r.connector_id && c.area === r.area);
    if ((r.connector_id && !connector) || (r.operation && !connector))
      return reject.unprocessable("Unknown approval target");
    if (r.operation && r.area === "http") {
      const match = /^(GET|HEAD|POST|PUT|PATCH|DELETE) (https?:\/\/\S+)$/.exec(r.operation);
      if (
        !match ||
        !connector?.origin ||
        httpOperation(connector.origin, match[1]!, match[2]!) !== r.operation
      )
        return reject.unprocessable("Use an exact HTTP method and URL on the connector origin.");
    }
    if (
      r.operation &&
      r.area !== "mcp" &&
      r.area !== "http" &&
      !connector?.operations.includes(r.operation)
    )
      return reject.unprocessable("Unknown driver operation");
    if (r.operation && r.area === "mcp" && !validMcpOperation(r.operation))
      return reject.unprocessable("Invalid MCP tool");
  }
  if (input.adopt.some((id) => !view.legacy.some((r) => r.id === id)))
    return reject.unprocessable("Unknown existing resource");
  const adopted = [...new Set([...current.adopted, ...input.adopt])];
  if (adopted.length > 65536) return reject.unprocessable("Too many existing resources selected");
  return { rules, adopted, names: new Map(view.catalog.map((c) => [c.id, c.name])) };
}

async function saveRulesChange(
  tx: ScopedTx,
  tenant: string,
  actor_id: string,
  current: Policy,
  valid: ValidRulesChange,
  adopt: readonly string[],
  provenance?: ProposalProvenance,
) {
  const values = {
    legacy_before: current.legacy_before,
    revision: current.revision + 1,
    rules: valid.rules,
    adopted: valid.adopted,
  };
  await saveExternalPolicy(tx, tenant, values);
  await auditAwait(
    {
      tenant_id: tenant,
      actor_id,
      actor_type: "user",
      action: AuditAction.WORKSPACE_EXTERNAL_APPROVALS_CHANGED,
      resource_type: "tenant",
      resource_id: tenant,
      result: "success",
      before: { revision: current.revision, rules: current.rules },
      after: { revision: values.revision, rules: values.rules, adopted: [...adopt] },
      ...(provenance ? { metadata: { ...provenance } } : {}),
    },
    tx,
  );
  return externalPolicyView(tx, tenant);
}

export async function applyRulesProposal(
  db: Executor,
  tenant: string,
  approver_id: string,
  change: { base_revision: number; rules: readonly Rule[]; adopt: readonly string[] },
  provenance: ProposalProvenance,
): Promise<View | Rejection> {
  return withTenantScope(db, tenant, async (tx) => {
    await lockApprovalWorkspace(tx, tenant);
    const current = await readExternalPolicy(tx, tenant);
    if (current.revision !== change.base_revision)
      return reject.conflict(
        "Workspace approvals changed after this proposal. Propose the change again.",
        { revision: current.revision, base_revision: change.base_revision },
        "proposal_stale",
      );
    const valid = await validateRulesChange(tx, tenant, current, {
      rules: [...change.rules],
      adopt: [...change.adopt],
    });
    if (isRejection(valid)) return valid;
    return saveRulesChange(tx, tenant, approver_id, current, valid, change.adopt, provenance);
  });
}

export const putExternalApprovals = defineOperation<RulesUpdate, View>({
  id: "workspace.external_approvals.put",
  permission: "rbac:write",
  effect: "write",
  audit: AuditAction.WORKSPACE_EXTERNAL_APPROVALS_CHANGED,
  async handler(scope, input) {
    const person = readingAdministrator(scope.principal, scope.tenant_id);
    if (isRejection(person)) return person;
    const tenant = scope.tenant_id;
    if (input.expected_tenant_id !== tenant)
      return reject.conflict("The active workspace changed. Reload before saving.");
    const outcome = await withTenantScope(scope.db, tenant, async (tx) => {
      await lockApprovalWorkspace(tx, tenant);
      const current = await readExternalPolicy(tx, tenant);
      if (current.revision !== input.revision)
        return reject.conflict("Workspace approvals changed. Reload before saving.");
      const valid = await validateRulesChange(tx, tenant, current, input);
      if (isRejection(valid)) return valid;
      if (!isBrowserSession(person)) return { proposal: { current, valid } } as const;
      return { view: await saveRulesChange(tx, tenant, person.id, current, valid, input.adopt) };
    });
    if (isRejection(outcome)) return outcome;
    if ("view" in outcome) return outcome.view;
    const { current, valid } = outcome.proposal;
    return proposeApprovalChange(
      scope,
      person,
      {
        kind: "rules",
        base_revision: current.revision,
        rules: valid.rules,
        adopt: [...input.adopt],
        changes: ruleRowChanges(current.rules, valid.rules),
      },
      valid.names,
    );
  },
  http: {
    method: "put",
    path,
    tags,
    body: RulesUpdateSchema,
    response: output,
    description:
      "From an administrator browser session the change applies at once. From an API key, an MCP OAuth token or the CLI it is validated and stored as a proposal: the answer is `409 approval_required` with `approval_id`, `approval_url` and a plain-language `summary`, and nothing changes until an administrator approves it in the browser.",
    errors: {
      403: "Administrator required",
      409: "Stale revision, or approval_required: the change is stored as a proposal",
      422: "Unknown target",
    },
    toInput: ({ json }) => json as z.infer<typeof RulesUpdateSchema>,
    toBody: (v) => v,
  },
});

const effectiveQuery = z.object({
  connector_id: z.string().uuid().describe("The connector the action runs on."),
  operation: z
    .string()
    .min(1)
    .max(2048)
    .optional()
    .describe(
      "The action, e.g. `POST /v1/messages` (relative to the connector), an exact URL, a driver operation or an MCP tool. Omitted: the connector as a whole.",
    ),
});
const decision = z.object({
  decided_by: z
    .enum(["rule", "default", "not_adopted"])
    .describe(
      "rule: a stored row decides. default: no row matches and the built-in default applies. not_adopted: the connector existed before the rules were first saved and was not adopted, so the operational rows do not reach it and the built-in default applies (Egress rows reach every connector).",
    ),
  mode: z.enum(["ask", "allow"]),
  level: z
    .enum(["action", "connector", "driver", "workspace"])
    .nullable()
    .describe("The level of the deciding row; null for the default."),
  rule: ApprovalRuleRowSchema.nullable(),
});
const effectiveOutput = z
  .object({
    tenant_id: z.string().uuid(),
    revision: z.number().int(),
    target: z.object({
      area: z.string(),
      connector_id: z.string().uuid(),
      operation: z.string().nullable(),
    }),
    operational: decision,
    egress: decision,
  })
  .openapi("WorkspaceEffectiveApproval");
type EffectiveInput = z.infer<typeof effectiveQuery>;
export type EffectiveApprovalView = z.infer<typeof effectiveOutput>;

export const getEffectiveApproval = defineOperation<EffectiveInput, EffectiveApprovalView>({
  id: "workspace.external_approvals.effective",
  summary: "Read which approval rule decides one connector action, and at which level",
  permission: "rbac:write",
  effect: "read",
  async handler(scope, input) {
    const person = readingAdministrator(scope.principal, scope.tenant_id);
    if (isRejection(person)) return person;
    const tenant = scope.tenant_id;
    const view = await externalPolicyView(scope.db, tenant);
    const connector = view.catalog.find((c) => c.id === input.connector_id);
    if (!connector) return reject.unprocessable("Unknown approval target");
    const [target] = await withConnectorUrls(scope.db, tenant, [
      {
        area: connector.area as View["areas"][number],
        connector_id: connector.id,
        operation: input.operation ?? null,
        mode: "ask" as const,
      },
    ]);
    const operation = target?.operation ?? null;
    const policy = await readExternalPolicy(scope.db, tenant);
    const participation = await readConnectorParticipation(scope.db, tenant, policy, connector.id);
    if (!participation) return reject.unprocessable("Unknown approval target");
    const decided = effectiveApproval(
      policy.rules,
      { area: connector.area, connector_id: connector.id, operation },
      operationWrites(connector.area, operation),
      participation,
    );
    return {
      tenant_id: tenant,
      revision: policy.revision,
      target: { area: connector.area, connector_id: connector.id, operation },
      operational: decided.operational,
      egress: decided.egress,
    };
  },
  http: {
    method: "get",
    path: `${path}/effective`,
    tags,
    query: effectiveQuery,
    response: effectiveOutput,
    description:
      "The row that decides the action for the operational class and for Egress, with its level (action, connector, driver or workspace). Without a matching row the default applies: Egress asks, a write asks, a read runs. A connector that existed before the rules were first saved and was not adopted follows the default for the operational class (`decided_by: not_adopted`).",
    errors: { 403: "Administrator required", 422: "Unknown target" },
    toInput: ({ query }) => query as EffectiveInput,
    toBody: (v) => v,
  },
});

const proposalLinkOutput = z
  .object({
    approval_id: z.string().uuid(),
    approval_url: z.string().url(),
    expires_at: z.string(),
  })
  .openapi("WorkspaceApprovalProposalLink");
type ProposalLink = z.infer<typeof proposalLinkOutput>;

export const openApprovalProposal = defineOperation<{ id: string }, ProposalLink>({
  id: "workspace.external_approvals.proposal_link",
  summary: "Create a fresh single-use link to the approval page of an open change proposal",
  permission: "rbac:write",
  effect: "write",
  audit: AuditAction.APPROVAL_LINK_REISSUED,
  async handler(scope, { id }) {
    const person = applyingAdministrator(scope.principal, scope.tenant_id);
    if (isRejection(person)) return person;
    const link = await reissueProposalLink(scope.db, scope.tenant_id, id);
    if (!link.ok)
      return link.error === "proposal_not_open"
        ? reject.conflict(
            "This change proposal is no longer open. Reload the Rules table.",
            undefined,
            "proposal_not_open",
          )
        : reject.status(
            503,
            "approval_link_unavailable",
            "The approval page cannot be linked because the public engine URL is not configured.",
          );
    await auditAwait(
      {
        tenant_id: scope.tenant_id,
        actor_id: person.id,
        actor_type: "user",
        action: AuditAction.APPROVAL_LINK_REISSUED,
        resource_type: "tool_approval",
        resource_id: id,
        result: "success",
        metadata: { reason: "rules_table_open" },
      },
      scope.db,
    );
    return { approval_id: id, approval_url: link.approval_url, expires_at: link.expires_at };
  },
  http: {
    method: "post",
    path: `${path}/proposals/{id}/link`,
    tags,
    params: IdParam,
    response: proposalLinkOutput,
    description:
      "Only an administrator in a browser session of the same workspace, only for a proposal that is still open. The link is single-use and replaces the stored token, so earlier links to this proposal stop working. Opening the page approves nothing.",
    errors: {
      401: "Unauthorized",
      403: "Administrator browser session required",
      409: "proposal_not_open: the proposal was decided, expired or does not exist in this workspace",
    },
    toInput: ({ param }) => ({ id: (param as { id: string }).id }),
    toBody: (v) => v,
  },
});
