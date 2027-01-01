import { describe, expect, test } from "bun:test";
import { asksForConnectorTools, mentionsConnectorTools } from "./connector-tools-question.ts";

describe("a question about the tools of a connector", () => {
  test.each([
    "Which tools does my MCP connector docs offer?",
    "List my connectors and their tools",
    "What tools does the docs MCP server have?",
    "Welche Tools bietet mein MCP-Connector docs an?",
    "Zeige meine Connectors und ihre Werkzeuge",
    "Was für Tools hat der Konnektor docs?",
  ])("is recognized: %s", (text) => {
    expect(asksForConnectorTools(text)).toBe(true);
  });

  test.each([
    "Which connectors do I have?",
    "Which tools do I have?",
    "Which connectors and tools do I have?",
    "List my connectors without using tools",
    "Which tools does the SubKit MCP server offer?",
    "Welche Tools und Connectors habe ich?",
    "Zeige meine Connectors, nutze keine Tools",
    "Welche Tools hat dein MCP-Server?",
  ])("is told apart from: %s", (text) => {
    expect(mentionsConnectorTools(text)).toBe(false);
  });

  test("a mention that asks nothing is no question", () => {
    const text = "Use the tools of my connector docs in the workflow";
    expect(mentionsConnectorTools(text)).toBe(true);
    expect(asksForConnectorTools(text)).toBe(false);
  });
});
