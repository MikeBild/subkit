import { describe, expect, test } from "bun:test";
import { stripVTControlCharacters as plain } from "node:util";
import {
  formatApprovalClasses,
  formatApprovalRules,
  formatEffectiveApproval,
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
});
