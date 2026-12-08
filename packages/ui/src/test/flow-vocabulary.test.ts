import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { de } from "@ui/i18n/de";
import { en } from "@ui/i18n/en";
import { deSamples as S } from "@ui/i18n/samples";
import {
  ENTITY_ICON,
  ENTITY_KINDS,
  ENTITY_TOKEN,
  type EntityRule,
  entityKindOf,
  FLOW_TOKENS,
  flowSummary,
  ROLE_ICON,
  resolveFlow,
  roleAt,
  STEP_ROLES,
  stepKindOf,
  TOKEN_CLASS,
  triggerKindOf,
} from "@ui/lib/flow-vocabulary";
import { lastDays, runHistoryRate, runOutcomeOf, summarizeRuns } from "@ui/lib/run-history";

describe("flow vocabulary contract", () => {
  test("every entity kind has an icon, a token and a label in both languages", () => {
    for (const kind of ENTITY_KINDS) {
      expect(ENTITY_ICON[kind]).toBeDefined();
      expect(FLOW_TOKENS).toContain(ENTITY_TOKEN[kind]);
      expect(de.flow.kind[kind].length).toBeGreaterThan(0);
      expect(en.flow.kind[kind].length).toBeGreaterThan(0);
    }
    expect(Object.keys(ENTITY_ICON).sort()).toEqual([...ENTITY_KINDS].sort());
  });

  test("every role has an icon, a class and a label; every class names its own tokens", () => {
    for (const role of STEP_ROLES) {
      expect(ROLE_ICON[role]).toBeDefined();
      expect(TOKEN_CLASS[role]).toContain(`bg-role-${role} `);
      expect(TOKEN_CLASS[role]).toContain(`border-role-${role}-line`);
      expect(TOKEN_CLASS[role]).toContain(`text-role-${role}-ink`);
      expect(de.flow.role[role].length).toBeGreaterThan(0);
      expect(en.flow.role[role].length).toBeGreaterThan(0);
    }
  });

  test("tokens.css defines every role token in light and dark and maps it into the theme", () => {
    const css = readFileSync(join(import.meta.dir, "../styles/tokens.css"), "utf8");
    for (const role of STEP_ROLES)
      for (const suffix of ["", "-line", "-ink"]) {
        const name = `role-${role}${suffix}`;
        expect(css.match(new RegExp(`--${name}: #[0-9a-f]{6};`, "g"))?.length).toBe(2);
        expect(css).toContain(`--color-${name}: var(--${name});`);
      }
  });
});

describe("entityKindOf", () => {
  test.each([
    [S.publicRepo, "github"],
    ["Gmail", "mail"],
    ["E-Mail an dich", "mail"],
    ["Google Drive", "drive"],
    ["Notion: Team-Wiki", "doc"],
    ["Handbuch.pdf", "doc"],
    ["Google Analytics", "chart"],
    ["Slack #team", "chat"],
    ["HubSpot", "crm"],
    ["Helpdesk", "helpdesk"],
    ["Kalender", "calendar"],
    ["PayPal", "coin"],
    ["Budget", "coin"],
    ["MacBook Pro", "laptop"],
    ["iPhone von Jana", "phone"],
    ["logo.png", "image"],
    ["umsatz.csv", "table"],
    ["Passkey", "lock"],
    ["API key for scripts", "key"],
    ["mike@example.com", "user"],
    ["Eingang", "inbox"],
    ["Umwandeln", "transform"],
    ["Bibliothek", "library"],
    [S.check, "check"],
    ["Anthropic", "ai"],
    ["Claude Desktop", "laptop"],
    ["Cursor", "code"],
    ["wettbewerber.de", "web"],
    ["Websuche", "web"],
    ["Notiz zum Kunden", "collected"],
  ])("%s is %s", (label, kind) => {
    expect(entityKindOf(label)).toBe(kind as ReturnType<typeof entityKindOf>);
  });

  test("an unknown or empty label has no kind", () => {
    expect(entityKindOf("Sonstiges")).toBeNull();
    expect(entityKindOf("   ")).toBeNull();
  });

  test("callers extend the rules with their own brands, checked first", () => {
    const rules: EntityRule[] = [[/acme pay/i, "coin"]];
    expect(entityKindOf("Acme Pay")).toBeNull();
    expect(entityKindOf("Acme Pay", rules)).toBe("coin");
  });

  test("a trigger is a schedule, a form or an event", () => {
    expect(triggerKindOf(S.daily)).toBe("schedule");
    expect(triggerKindOf("Montags 07:00")).toBe("schedule");
    expect(triggerKindOf("Every Monday")).toBe("schedule");
    expect(triggerKindOf("Formular gesendet")).toBe("form");
    expect(triggerKindOf("Bei neuem Lead")).toBe("event");
  });

  test("a step kind falls back to AI, an agent step is always an agent", () => {
    expect(stepKindOf("compute", "Abgleichen")).toBe("ai");
    expect(stepKindOf("agent", "Preise finden")).toBe("agent");
    expect(stepKindOf("trigger", "Manuell")).toBe("event");
  });
});

describe("resolveFlow", () => {
  test("roles follow the position unless a step names its own", () => {
    expect([0, 1, 2, 3].map((index) => roleAt(index, 4))).toEqual([
      "trigger",
      "read",
      "compute",
      "write",
    ]);
    expect(roleAt(1, 4, "agent")).toBe("agent");
    expect(roleAt(0, 1)).toBe("trigger");
  });

  test("resolves kind, role and the full text for the tooltip", () => {
    const steps = resolveFlow([
      { label: S.daily },
      { label: "Gmail", detail: "Rechnungen" },
      { label: "Drive", detail: "Ablegen" },
    ]);
    expect(steps.map((step) => [step.role, step.kind, step.text])).toEqual([
      ["trigger", "schedule", S.daily],
      ["read", "mail", "Gmail: Rechnungen"],
      ["write", "drive", "Drive: Ablegen"],
    ]);
    expect(flowSummary([{ label: "Daily" }, { label: "Gmail" }, { label: "Drive" }])).toBe(
      "Daily → Gmail → Drive",
    );
  });
});

describe("run history", () => {
  test("pads to 14 days and keeps the most recent days", () => {
    expect(lastDays(["success"]).length).toBe(14);
    expect(lastDays(["success"]).at(-1)).toBe("success");
    expect(lastDays(Array.from({ length: 20 }, () => "fail" as const)).length).toBe(14);
  });

  test("summarizes success, failure and the success rate", () => {
    const summary = summarizeRuns(["success", "success", "fail", "none"]);
    expect(summary).toEqual({ days: 14, success: 2, fail: 1, held: 0, none: 11, rate: 67 });
    expect(summarizeRuns([]).rate).toBeNull();
  });

  test("a day whose writes were held counts as held, outside the success rate", () => {
    const summary = summarizeRuns(["success", "held", "fail", "held"]);
    expect(summary).toMatchObject({ success: 1, fail: 1, held: 2, rate: 50 });
    expect(summarizeRuns(["held"]).rate).toBeNull();
  });

  test("a held run is held wherever it is classified, and the rate counts runs, not days", () => {
    expect(runOutcomeOf({ status: "succeeded", held_effects: true })).toBe("held");
    expect(runOutcomeOf({ status: "succeeded", outcome: { kind: "held" } })).toBe("held");
    expect(runOutcomeOf({ status: "succeeded" })).toBe("success");
    expect(runOutcomeOf({ status: "aborted" })).toBe("fail");
    expect(runOutcomeOf({ status: "running" })).toBeNull();
    expect(runHistoryRate(["fail"], ["success", "held", "fail", "held"])).toBe(50);
    expect(runHistoryRate(["success", "fail"], [])).toBe(50);
    expect(runHistoryRate([], ["held"])).toBeNull();
  });
});
