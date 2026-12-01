import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ChatMcpApp } from "./mcp-app";

test("web hosts keep external MCP Apps scriptless and render no frame", () => {
  const markup = renderToStaticMarkup(
    <ChatMcpApp
      conversationId="conversation"
      callId="call"
      toolName="mcp_example__search"
      succeeded
    />,
  );
  expect(markup).toBe("");
  expect(markup).not.toContain("iframe");
});
