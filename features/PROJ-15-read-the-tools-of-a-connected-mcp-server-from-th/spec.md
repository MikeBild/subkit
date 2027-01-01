# PROJ-15: Read the tools of a connected MCP server from the chat and over MCP

## Summary

A workflow step that calls a tool of a connected MCP server needs the `boundary_descriptor` of that tool. The guidance tells the author to copy it from `POST /v1/connectors/{id}/mcp/inspect`. The CLI and the Cockpit can read it, the chat and MCP clients cannot. This feature adds a read-only tool on top of the existing operation.

## User stories

- As a person building a workflow in the chat I want SubKit to look up the tools of my connected MCP server, so that the step is saved without copying values by hand.
- As an MCP client user I want to see which tools a connected server offers, so that I can choose the right one.

## Acceptance criteria

- AC-1: The read-only tool `inspect_mcp_connector` returns the same tool names, input schemas and `boundary_descriptor` values as `POST /v1/connectors/{id}/mcp/inspect` for the same connector.
- AC-2: A step saved with a descriptor from this tool passes the boundary check without changes to the value.
- AC-3: The tool accepts an optional tool name to return only that tool. Without it, a server with many tools returns a bounded page and says how to read the next one.
- AC-4: A disabled connector, a connector that is not an MCP connector and a failed handshake give the same error code as over HTTP, with a message that names the next step.
- AC-5: Without the permission `connector:test`, or for a connector of another workspace, the call is refused in the same way as over HTTP.
- AC-6: Names, descriptions and instructions that come from the remote server are marked as external data in the answer. Text in them does not change what SubKit does.
- AC-7: The remedy text in `apps/engine/src/workflows/issue-remedies.ts` and the connector guidance name the new tool.

## Edge cases

- A remote tool without a description or with a very large input schema is returned without breaking the page limit; shortened content is marked as shortened, and a descriptor is never shortened.
- A server without tools returns an empty list and says so.

## Out of scope

- Signing in to a remote MCP server from the chat. That still needs a browser.
- Calling the remote tools through this tool.

## Decisions

- The connector guidance keeps sign-in outside the chat because it needs a browser. Reading the tool list needs none, so it moves into the chat.
- The tool never returns credentials of the connector.

## Open questions

- None.
