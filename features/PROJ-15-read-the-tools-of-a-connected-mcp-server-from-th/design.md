# PROJ-15 design: read the tools of a connected MCP server

## Components

Reused
- `api/operations/connector-mcp.ts`: `inspectMcpConnectorOperation` does the handshake, the permission scope and the error codes. The tool is a second binding of the same operation.
- `api/operations/tool.ts` (`toConversationTool`), the unified registry and dispatcher: one registration serves the chat and MCP.
- `@shared/untrusted-content.ts` (`wrapUntrusted`) and `external_output`: the existing marking of outside content.
- `tools/truncate.ts` (`rememberRaw`) and `get_raw_result`: reading a cut input schema in full.

New / changed
- `api/operations/connector-mcp-page.ts` (new, pure): selects one tool or one bounded page and shortens long content.
- `api/operations/connector-mcp-tool.ts` (new): input schema, refusals with their next step, marking for MCP clients.
- `api/operations/connector-mcp.ts`: `tool` binding `inspect_mcp_connector`.
- `conversations/tools/engine-api/connectors.ts`: registers the tool, declares `external_output: "mcp"`.
- `mcp/capabilities/tool-meta.ts`: the tool reaches an external system (`openWorldHint`).
- `workflows/issue-remedies.ts`, connector guidance, MCP tool catalog, MCP client chapter.

## Types and functions (pure core)

```ts
type ToolSelection =
  | { kind: "page"; tools: ShownTool[]; total: number; next_cursor: string | null }
  | { kind: "tool"; tool: ShownTool; total: number; cut_schema: Record<string, unknown> | null }
  | { kind: "unknown_tool" } | { kind: "invalid_cursor" } | { kind: "stale_cursor" };
selectTools(tools: InspectedTool[], view: { tool_name?: string; cursor?: string }): ToolSelection
```

A shown tool carries `shortened: ["description", "input_schema", …]` when something was cut. `boundary_descriptor` is never touched. A page stays below the 8000 characters at which the chat would cut a tool result by itself.

## Edges
- Remote server: the MCP client pool. Tests replace it with `__setMcpPoolFactoriesForTests`.
- Chat marks the whole result through `external_output`; a direct MCP call gets the same frame from the tool binding, because MCP clients receive the plain result.

## Inputs and triggers
- Tool list: `connectServerById` (`mcp/client/pool.ts`), called by the operation for HTTP today.
- Chat palette: every `tenant_read` tool is offered (`filterByAuthoringPalette`, `conversations/tools/authoring-palette.ts`).
- MCP catalog: `conversationToolProvider.list` (`tools/providers/conversation.ts`), permission from `derivedRbac`.
- Boundary check: `previewWorkflowAuthority` compares `mcp.boundary.descriptor` with the live tool.

## Test plan
- `api/operations/connector-mcp-page.test.ts`: page limits, cursor, shortening, one tool, no tools (AC-3, edge cases).
- `mcp/tests/inspect-mcp-connector.mcp.test.ts`: AC-1 equality with HTTP, AC-3 paging, AC-4 codes equal to HTTP, AC-5 permission and foreign workspace, AC-6 frame, no credentials.
- `execution/tests/mcp-authority-review.integration.test.ts`: AC-2, a descriptor from the tool passes the review unchanged.
- `conversations/tools/sdk-wrap/model-output.test.ts`: AC-6 in the chat.
- `workflows/issue-remedies.test.ts` and `skills/seeds/tests/connector-creation-guidance-dialogue.test.ts`: AC-7.

## Decisions
- Argument `connector_id`, like `test_connector`, not `id`.
- The cursor carries a digest of the tool list. Each page is a new handshake; a changed list answers `stale_cursor` instead of skipping tools silently.
- A refused permission answers `policy_denied` over MCP and `permission_denied` in the chat, as for every tool there; the decision is the same `can` check as over HTTP.
- Rejected: marking all external tools in the MCP adapter. It would change the answers of other tools.
- The HTTP answer keeps its fields. It changes in one case: tools over `connectors.mcp.per_server_manifest_byte_cap` are now listed there too (see below).
- No own Cockpit label for the chat step; it shows the generic name of the tool. The spec does not ask for one.

## After acceptance round 1
- `packages/shared/src/i18n/connector-tools-question.ts` (new, pure) recognizes a question about the tools of a connector, in English and German. `intent-detector.ts` then keeps the tools available instead of answering from the snapshot, which holds no tools. `turn-routing.ts` points such a question to `inspect_mcp_connector` instead of explaining SubKit's own MCP transports. Questions that only list connectors keep their rule.
- The manifest cap stays and still decides what enters the chat palette, the manifest hash and the tool count. `readRemoteTools` (`mcp/client/manifest.ts`) now also returns what stays outside: tools over the cap, entries that are not valid MCP, and whether pages were left unread.
- Tools over the cap are listed by the operation (tool and HTTP, AC-1) and known to the boundary check and the dispatch of a workflow step, so their descriptor is accepted (AC-2). The chat still cannot call them directly.
- Entries that cannot be used and unread pages are named in `next_step` and in the answer for an unknown `tool_name`. HTTP does not carry this hint.
