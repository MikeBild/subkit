import { describe, expect, it } from "bun:test";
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

  it("requires explicit user confirmation before a tenant_write", async () => {
    const p = (await basePromptFor("converse", "sk_interactive")).content;
    expect(p).toContain("EXPLICIT CONFIRMATION GATES WRITES");
    expect(p).toMatch(/in their own words/);
  });

  it("still makes the user wait after every approval-gated or external action", async () => {
    const [gated] = bullet(
      (await basePromptFor("converse", "sk_interactive")).content,
      "ONE APPROVAL-GATED ACTION PER TURN",
    ).split("not gated this way");
    for (const action of ["activate", "run", "send", "delete", "credential", "schedule"]) {
      expect(gated).toContain(action);
    }
    expect(gated).toContain("one call per turn");
    expect(gated).toContain("wait for the user before the next");
  });

  it("lets the preparatory chain of one draft run in one turn up to the first approval prompt", async () => {
    const [, chain] = bullet(
      (await basePromptFor("converse", "sk_interactive")).content,
      "ONE APPROVAL-GATED ACTION PER TURN",
    ).split("not gated this way");
    for (const step of [
      "start",
      "inspect",
      "validate",
      "probe",
      "save as draft or `needs_sign_in`",
      "`request_connector_reauth` for the sign-in link",
    ]) {
      expect(chain).toContain(step);
    }
    expect(chain).toContain("run in one turn until the first approval prompt");
  });

  it("treats a direct instruction to finish as confirmation of the preparatory chain only", async () => {
    const confirm = bullet(
      (await basePromptFor("converse", "sk_interactive")).content,
      "EXPLICIT CONFIRMATION GATES WRITES",
    );
    expect(confirm).toContain('"do all steps now"');
    expect(confirm).toContain("confirms its preparatory chain");
    expect(confirm).not.toContain("in a subsequent turn");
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
