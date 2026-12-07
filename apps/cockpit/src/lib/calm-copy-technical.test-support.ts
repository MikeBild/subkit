// Exact Cockpit keys verified inside technical disclosures. Unknown keys and
// keys shared with visible copy remain subject to R7/R8, regardless of spelling.
export const technicalCopyKeys = new Set([
  // apps/cockpit/src/features/workflows/ui/workflow-grants.tsx
  "authority.digest",
  // apps/cockpit/src/features/grants/ui/grant-boundary-proposals.tsx
  "authorityProposals.technical.sample",
  // apps/cockpit/src/features/connectors/ui/connector-detail.tsx
  "connectorDetail.technical.copyId",
  // apps/cockpit/src/features/connectors/ui/connector-detail.tsx
  "connectorDetail.technical.id",
  // apps/cockpit/src/features/connectors/ui/connector-detail.tsx
  "connectorDetail.tools.inputSchema",
  // apps/cockpit/src/features/connectors/ui/connector-credentials.tsx
  "connectorPage.credentials.storedAt",
  // apps/cockpit/src/features/connectors/ui/connector-detail.tsx
  "connectorPage.tools.serverName",
  // apps/cockpit/src/features/workflows/ui/workflow-invocation.tsx
  "invocation.hook.shape",
  // apps/cockpit/src/features/workflows/ui/workflow-invocation.tsx
  "invocation.hook.signature",
  // apps/cockpit/src/features/workflows/ui/workflow-invocation.tsx
  "invocation.http.body",
  // apps/cockpit/src/features/workflows/ui/workflow-invocation.tsx
  "invocation.http.language",
  // apps/cockpit/src/features/workflows/ui/workflow-invocation.tsx
  "invocation.http.method",
  // apps/cockpit/src/features/workflows/ui/workflow-invocation.tsx
  "invocation.http.responses",
  // apps/cockpit/src/features/workflows/ui/workflow-invocation.tsx
  "invocation.http.snippet",
  // apps/cockpit/src/features/workflows/ui/workflow-invocation.tsx
  "invocation.mcp.fallback",
  // apps/cockpit/src/features/workflows/ui/workflow-invocation.tsx
  "invocation.mcp.input",
  // apps/cockpit/src/features/workflows/ui/workflow-invocation.tsx
  "invocation.mcp.tool",
  // apps/cockpit/src/features/workflows/ui/workflow-invocation.tsx
  "invocation.schedule.input",
  // apps/cockpit/src/features/workflows/ui/workflow-invocation.tsx
  "run.environment",
  // apps/cockpit/src/features/runs/ui/runs-detail.tsx
  "runs.detail.errorOfStep",
  // apps/cockpit/src/features/runs/ui/runs-detail.tsx
  "runs.permission.authorizedBy",
  // apps/cockpit/src/features/runs/ui/runs-detail.tsx
  "runs.permission.authorizedByUnknown",
  // apps/cockpit/src/features/runs/ui/runs-detail.tsx
  "runs.permission.label",
  // apps/cockpit/src/features/workflows/ui/step-debugger.tsx
  "stepDebug.raw",
  // apps/cockpit/src/features/workflows/ui/step-debugger.tsx
  "stepDebug.request",
  // apps/cockpit/src/features/workflows/ui/workflow-step-editor.tsx
  "stepEditor.body",
  // apps/cockpit/src/features/workflows/ui/workflow-step-editor.tsx
  "stepEditor.bodyHelp",
  // apps/cockpit/src/features/workflows/ui/workflow-step-editor.tsx
  "stepEditor.codeHelp",
  // apps/cockpit/src/features/workflows/ui/workflow-step-editor.tsx
  "stepEditor.configHelp",
  // apps/cockpit/src/features/workflows/ui/workflow-step-editor.tsx
  "stepEditor.headers",
  // apps/cockpit/src/features/workflows/ui/workflow-step-editor.tsx
  "stepEditor.headersHelp",
  // apps/cockpit/src/features/workflows/ui/workflow-step-editor.tsx
  "stepEditor.query",
  // apps/cockpit/src/features/workflows/ui/workflow-step-editor.tsx
  "stepEditor.queryHelp",
  // apps/cockpit/src/features/workflows/ui/workflow-step-editor.tsx
  "stepEditor.sandboxTools",
  // apps/cockpit/src/features/workflows/ui/workflow-step-editor.tsx
  "stepEditor.sandboxToolsHelp",
  // apps/cockpit/src/features/grants/ui/task-permissions.tsx
  "taskPermissions.technical.id",
  // apps/cockpit/src/features/grants/ui/task-permissions.tsx
  "taskPermissions.technical.since",
  // apps/cockpit/src/features/tasks/ui/tasks-detail.tsx, apps/cockpit/src/features/tasks/ui/tasks-runs.tsx
  "tasks.run.technical.failureCode",
  // apps/cockpit/src/features/tasks/ui/tasks-detail.tsx, apps/cockpit/src/features/tasks/ui/tasks-runs.tsx
  "tasks.run.technical.id",
  // apps/cockpit/src/features/tasks/ui/tasks-runs.tsx
  "tasks.run.technical.revision",
  // apps/cockpit/src/features/tasks/ui/tasks-runs.tsx
  "tasks.run.technical.trace",
  // apps/cockpit/src/features/tasks/ui/tasks-runs.tsx
  "tasks.run.technical.turns",
  // apps/cockpit/src/features/tasks/ui/tasks-detail.tsx
  "tasks.technical.cron",
  // apps/cockpit/src/features/tasks/ui/tasks-detail.tsx
  "tasks.technical.environment",
  // apps/cockpit/src/features/tasks/ui/tasks-detail.tsx
  "tasks.technical.fingerprint",
  // apps/cockpit/src/features/tasks/ui/tasks-detail.tsx
  "tasks.technical.id",
  // apps/cockpit/src/features/tasks/ui/tasks-detail.tsx
  "tasks.technical.limits",
  // apps/cockpit/src/features/tasks/ui/tasks-detail.tsx
  "tasks.technical.limitsValue",
  // apps/cockpit/src/features/tasks/ui/tasks-detail.tsx
  "tasks.technical.revision",
  // apps/cockpit/src/features/usage/breakdown.tsx
  "usage.tech.access",
  // apps/cockpit/src/features/usage/breakdown.tsx
  "usage.tech.budget",
  // apps/cockpit/src/features/usage/breakdown.tsx, apps/cockpit/src/features/usage/dialogs.tsx
  "usage.tech.cacheRead",
  // apps/cockpit/src/features/usage/breakdown.tsx, apps/cockpit/src/features/usage/dialogs.tsx
  "usage.tech.cacheWritten",
  // apps/cockpit/src/features/usage/breakdown.tsx, apps/cockpit/src/features/usage/sheets.tsx
  "usage.tech.flows",
  // apps/cockpit/src/features/usage/breakdown.tsx, apps/cockpit/src/features/usage/dialogs.tsx
  "usage.tech.input",
  // apps/cockpit/src/features/usage/sheets.tsx
  "usage.tech.modelId",
  // apps/cockpit/src/features/usage/breakdown.tsx, apps/cockpit/src/features/usage/dialogs.tsx
  "usage.tech.output",
  // apps/cockpit/src/features/usage/sheets.tsx
  "usage.tech.priceKnown",
  // apps/cockpit/src/features/usage/sheets.tsx
  "usage.tech.priceNone",
  // apps/cockpit/src/features/usage/breakdown.tsx, apps/cockpit/src/features/usage/sheets.tsx
  "usage.tech.priceSource",
  // apps/cockpit/src/features/usage/breakdown.tsx
  "usage.tech.priceSourceValue",
  // apps/cockpit/src/features/usage/breakdown.tsx
  "usage.tech.query",
  // apps/cockpit/src/features/usage/sheets.tsx
  "usage.tech.recordedPrice",
  // apps/cockpit/src/features/usage/breakdown.tsx
  "usage.tech.timeZone",
  // apps/cockpit/src/features/usage/breakdown.tsx
  "usage.tech.total",
  // apps/cockpit/src/features/usage/breakdown.tsx
  "usage.tech.unpriced",
  // apps/cockpit/src/features/usage/sheets.tsx
  "usage.tech.workflowId",
  // apps/cockpit/src/features/workflows/ui/workflow-step-editor.tsx
  "workflow.configuration",
  // apps/cockpit/src/features/workflows/ui/workflow-steps-list.tsx
  "workflow.lastResult",
  // apps/cockpit/src/features/workflows/ui/workflow-steps-list.tsx
  "workflow.preview.code",
  // apps/cockpit/src/features/workflows/ui/change-review.tsx, apps/cockpit/src/features/workflows/ui/step-debugger.tsx, apps/cockpit/src/features/workflows/ui/workflow-steps-list.tsx
  "workflow.preview.error",
  // apps/cockpit/src/features/workflows/ui/workflow-steps-list.tsx
  "workflow.preview.noOutput",
  // apps/cockpit/src/features/workflows/ui/workflow-steps-list.tsx
  "workflow.preview.output",
  // apps/cockpit/src/features/workflows/ui/workflow-steps-list.tsx
  "workflow.preview.stoppedAt",
  // apps/cockpit/src/lib/error-rows.ts (ErrorNotice rows)
  "errorRows.code",
  "errorRows.status",
  "errorRows.request",
  // apps/cockpit/src/lib/error-facts.ts (use-error-detail technical rows)
  "error.code",
  "error.message",
  "error.http",
  "error.request",
  "error.time",
  // apps/cockpit/src/features/workflows/ui/workflow-steps-list.tsx (TECHNICAL_FACTS)
  "workflow.fact.protocol",
  "workflow.fact.maxOutputTokens",
]);
