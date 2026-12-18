import { describe, expect, it } from "bun:test";
import { approvalClassOf, PROFILE_MODES } from "@shared/approval-classes.ts";
import { decideToolMode } from "../../../conversations/tool-policies.ts";
import { basePromptFor } from "../context-assembler.ts";

function bullet(prompt: string, header: string): string {
  const line = prompt.split("\n").find((l) => l.startsWith(`- ${header}.`));
  if (!line) throw new Error(`bullet ${header} missing`);
  return line;
}

describe("converse base prompt — TURN-ONE DISCIPLINE behaviour skill", () => {
  it("declares the TURN-ONE DISCIPLINE section and marks it as a hard constraint", async () => {
    const p = (await basePromptFor("converse", "sk_interactive")).content;
    expect(p).toContain("TURN-ONE DISCIPLINE");
    expect(p).toContain("hard constraint");
  });

  it("states the answer-before-action rule with the informational-question framing", async () => {
    const p = (await basePromptFor("converse", "sk_interactive")).content;
    expect(p).toMatch(/ANSWER BEFORE ACTION/);
    expect(p).toMatch(/HOW DO I …/i);
    expect(p).toContain('"how do I X?"');
  });

  it("lets the engine gate writes instead of pausing for a go-ahead", async () => {
    const gate = bullet(
      (await basePromptFor("converse", "sk_interactive")).content,
      "THE ENGINE GATES WRITES — NEVER PAUSE FOR A GO-AHEAD",
    );
    expect(gate).toContain("Call the requested tool");
    expect(gate).toContain("Act on stated choices instead of confirming them");
    expect(gate).toContain("with several open cards, ask once which one it answers");
    for (const word of ['"ja"', '"mach"', '"los"', '"passt"']) expect(gate).toContain(word);
    expect(gate).toContain("covers its whole preparatory chain");
  });

  it("keeps MCP draft preparation in one chain and activate and run on one card", async () => {
    const once = bullet(
      (await basePromptFor("converse", "mcp")).content,
      "CREATION APPROVAL GATES",
    );
    expect(once).toContain("a human confirmation at its final run");
    expect(once).toContain("Activate and run on one card count as one gate");
    expect(once).toContain("the engine opens that card itself after the green trial");
    expect(once).toContain("read-only and writing workflows alike");
    for (const step of [
      "start",
      "inspect",
      "validate",
      "probe",
      "save as draft or `needs_sign_in`",
      "`request_connector_reauth` for the sign-in link",
    ]) {
      expect(once).toContain(step);
    }
    expect(once).toContain(
      "continue in the same turn: read the current state, run the active version",
    );
  });

  it("bug #1060: MCP promotion requires approval outside the preparatory chain", async () => {
    const prompt = (await basePromptFor("converse", "mcp")).content;
    const preparation = prompt.match(/The chain before it runs without asking: ([^.]+)\./)?.[1];
    expect(preparation).toBeDefined();
    expect(preparation).toContain("save as draft or `needs_sign_in`");
    expect(preparation).not.toMatch(/production|promot/i);
    expect(prompt).toContain(
      "Moving a connector to production (`promote_connector`) requires a separate human approval through the engine unless the workspace allows connector changes",
    );
    expect(prompt).toContain("not covered by the final-run confirmation");
    expect(prompt).not.toContain("exactly one human confirmation");
    expect(approvalClassOf("promote_connector")).toBe("connector_changes");
    expect(PROFILE_MODES.standard.connector_changes).toBe("ask");
    const decision = decideToolMode({
      tool: "promote_connector",
      category: "tenant_write",
      input: { connector_id: "connector-policy-test" },
      overrides: {},
    });
    expect(decision.mode).toBe("confirm_before_execution");
    expect(decision.rule).toBe("write_gate");
  });

  it("no longer limits a creation to one approval-gated action per turn", async () => {
    const p = (await basePromptFor("converse", "sk_interactive")).content;
    expect(p).not.toContain("ONE APPROVAL-GATED ACTION PER TURN");
    expect(p).not.toContain("EXPLICIT CONFIRMATION GATES WRITES");
  });

  it("drops the blanket one-write-per-turn rule", async () => {
    const p = (await basePromptFor("converse", "sk_interactive")).content;
    expect(p).not.toContain("ONE STATE-CHANGING TOOL PER TURN");
    expect(p).not.toContain("Never chain two `tenant_write` calls");
  });

  it("declares that this block overrides any skill body that says otherwise", async () => {
    const p = (await basePromptFor("converse", "sk_interactive")).content;
    expect(p).toMatch(/SKILL BODY CONFLICTS WITH THIS BLOCK, THIS BLOCK WINS/);
  });

  it("forbids fabricating account-specific values (keys, endpoints, tenant ids)", async () => {
    const p = (await basePromptFor("converse", "sk_interactive")).content;
    expect(p).toContain("NO FABRICATION");
    expect(p).toContain("cannot_help");
  });

  it("lists create_api_key among the tenant_write tool names the rule applies to", async () => {
    const p = (await basePromptFor("converse", "sk_interactive")).content;
    expect(p).toContain("create_api_key");
  });

  it("applies to the mcp surface as well as sk_interactive", async () => {
    const p = (await basePromptFor("converse", "mcp")).content;
    expect(p).toContain("TURN-ONE DISCIPLINE");
    expect(p).toContain("ANSWER BEFORE ACTION");
  });
});
