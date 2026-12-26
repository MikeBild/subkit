import { describe, expect, test } from "bun:test";
import { stripVTControlCharacters as plain } from "node:util";
import { EngineError } from "@cli-core/errors";
import {
  formatApprovalClasses,
  formatApprovalRules,
  formatEffectiveApproval,
  formatProposal,
  parseClassesProposal,
  proposalAnswer,
} from "./settings-approvals.ts";

const C = "11111111-1111-4111-8111-111111111111";

describe("subkit settings approvals — human output", () => {
  test("rules name the kind, mode and target with the connector's name", () => {
    const out = plain(
      formatApprovalRules({
        tenant_id: C,
        revision: 3,
        rules: [
          { area: "http", connector_id: C, operation: "POST https://a.example/x", mode: "ask" },
          {
            class: "egress",
            area: "workspace",
            connector_id: null,
            operation: null,
            mode: "allow",
          },
        ],
        areas: ["http"],
        catalog: [
          { id: C, name: "Notes", area: "http", origin: null, environment: "prod", operations: [] },
        ],
        legacy: [],
        uses: {},
        decisions: {},
      }),
    );
    expect(out).toContain("revision 3");
    expect(out).toMatch(/Operational\s+ask\s+Notes · POST https:\/\/a.example\/x/);
    expect(out).toMatch(/Egress\s+allow\s+whole workspace/);
  });

  test("classes list switchable and fixed kinds", () => {
    const out = plain(
      formatApprovalClasses({
        profile: "custom",
        classes: { runs: "allow" },
        fixed: ["credentials"],
      } as unknown as Parameters<typeof formatApprovalClasses>[0]),
    );
    expect(out).toContain("profile custom");
    expect(out).toMatch(/runs\s+allow/);
    expect(out).toMatch(/credentials\s+ask \(fixed\)/);
  });

  test("the effective rule names the deciding level or the default", () => {
    const out = plain(
      formatEffectiveApproval({
        tenant_id: C,
        revision: 1,
        target: { area: "http", connector_id: C, operation: "POST https://a.example/x" },
        operational: {
          decided_by: "rule",
          mode: "ask",
          level: "action",
          rule: {
            area: "http",
            connector_id: C,
            operation: "POST https://a.example/x",
            mode: "ask",
          },
        },
        egress: { decided_by: "default", mode: "ask", level: null, rule: null },
      }),
    );
    expect(out).toMatch(/operational\s+ask decided by the action rule/);
    expect(out).toMatch(/egress\s+ask default, no rule matches/);
  });

  test("a connector the rules do not reach yet says so instead of naming a rule", () => {
    const out = plain(
      formatEffectiveApproval({
        tenant_id: C,
        revision: 2,
        target: { area: "http", connector_id: C, operation: "GET https://a.example/x" },
        operational: { decided_by: "not_adopted", mode: "allow", level: null, rule: null },
        egress: { decided_by: "default", mode: "ask", level: null, rule: null },
      }),
    );
    expect(out).toMatch(
      /operational\s+allow default, the rules do not reach this connector until it is adopted/,
    );
  });
});

describe("subkit settings approvals propose", () => {
  test("an approval_required answer is a stored proposal with its link", () => {
    const answer = proposalAnswer(
      new EngineError(409, {
        code: "approval_required",
        message: "confirm",
        details: {
          approval_id: "a1",
          approval_url: "https://e.example/decide?grant=x",
          summary: "runs: ask → allow without asking",
        },
      }),
    );
    expect(answer).toEqual({
      approval_id: "a1",
      approval_url: "https://e.example/decide?grant=x",
      summary: "runs: ask → allow without asking",
    });
    expect(plain(formatProposal(answer!))).toContain("https://e.example/decide?grant=x");
  });

  test("every other answer stays an error", () => {
    expect(
      proposalAnswer(new EngineError(422, { code: "unprocessable", message: "x" })),
    ).toBeNull();
    expect(proposalAnswer(new Error("boom"))).toBeNull();
  });

  test("--profile and --set build the request body", () => {
    expect(parseClassesProposal({ profile: "quick" })).toEqual({ profile: "quick" });
    expect(parseClassesProposal({ set: "runs=allow, sign_in=ask" }) as unknown).toEqual({
      classes: { runs: "allow", sign_in: "ask" },
    });
    expect(() => parseClassesProposal({ set: "runs=maybe" })).toThrow("kind=ask");
    expect(() => parseClassesProposal({})).toThrow("--profile");
  });
});
