import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const repoRoot = join(import.meta.dir, "../../../../..");
const read = (relativePath: string) => readFileSync(join(repoRoot, relativePath), "utf8");

const guides = [
  { locale: "en", text: read("apps/engine/src/http/reference/when-subkit-asks.en.md") },
  { locale: "de", text: read("apps/engine/src/http/reference/when-subkit-asks.de.md") },
];
const automationContext = read("apps/engine/src/conversations/automation-context.ts");
const mcpReply = read("apps/engine/src/mcp/capabilities/final-run-link-reply.ts");
const readme = read("README.md");

describe("bug #1698: docs, chat guidance and the MCP reply describe one workflow version rule", () => {
  for (const { locale, text } of guides) {
    test(`${locale}: a non-widening version needs no card and records effects_unchanged`, () => {
      expect(text).toContain("`workflow.updated`");
      expect(text).toContain("`effects_unchanged`");
    });

    test(`${locale}: an MCP answer to the card returns the link and saves nothing`, () => {
      expect(text).toContain("`conversation_respond_elicitation`");
    });
  }

  test("the MCP reply refuses a chat yes and answering the card, as the guides say", () => {
    expect(mcpReply).toContain("do not treat a yes in the chat as the confirmation");
    expect(mcpReply).toContain("Do not answer this card through conversation_respond_elicitation");
  });

  test("the chat guidance no longer claims a typed yes or rule confirms the card everywhere", () => {
    expect(automationContext).not.toContain("click, typed yes or workspace rule");
    expect(automationContext).toContain("only the person who opens the card link in SubKit");
    expect(automationContext).toContain("A changed version whose effects do not grow goes live");
  });

  test("the README names the link for AI clients and the non-widening rule", () => {
    expect(readme).toContain("from an AI client, open the card’s link");
    expect(readme).toContain("A later change that widens nothing goes live without a new card");
  });
});
