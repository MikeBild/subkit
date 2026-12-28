import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { type Locale, translate, translatePlural } from "@/lib/i18n";
import { I18nContext, type I18nValue } from "@/lib/i18n-context";
import type { RunRule } from "./run-rules-model";

const WORKFLOW = "44444444-4444-4444-8444-444444444444";
const APPROVAL = "55555555-5555-4555-8555-555555555555";
const CHANGED = "66666666-6666-4666-8666-666666666666";

const confirmed: RunRule = {
  rule_id: APPROVAL,
  workflow_id: WORKFLOW,
  workflow_name: "Weekly mail",
  version: 3,
  state: "confirmed",
  confirmed_by: "Ada Admin",
  since: "2026-12-01T10:00:00.000Z",
  until: null,
  max_runs: 10,
  remaining_runs: 7,
  reads: ["https://crm.example/contacts"],
  writes: ["https://mail.example/send"],
  targets: [
    "https://crm.example/contacts",
    "https://mail.example/send",
    "https://chat.example/post",
    "https://sheet.example/rows",
    "https://log.example/entries",
  ],
  reasons: [],
};

const asksAgain: RunRule = {
  ...confirmed,
  rule_id: CHANGED,
  workflow_id: "77777777-7777-4777-8777-777777777777",
  workflow_name: "Invoice sync",
  state: "asks_again",
  confirmed_by: null,
  until: "2027-01-01T00:00:00.000Z",
  max_runs: null,
  remaining_runs: null,
  targets: ["https://mail.example/send"],
  reasons: [{ kind: "new_write", target: "https://chat.example/post" }],
};

async function render(locale: Locale, runs: RunRule[]) {
  const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
  const { ExternalApprovals } = await import("./external-approvals");
  const client = new QueryClient();
  client.setQueryData(["external-approvals", "tenant"], {
    tenant_id: "tenant",
    revision: 1,
    areas: ["http"],
    catalog: [],
    legacy: [],
    uses: {},
    decisions: {},
    rules: [],
    runs,
  });
  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <I18nContext.Provider
        value={
          {
            locale,
            t: (key, values) => translate(locale, key, values),
            tn: (key, count, values) => translatePlural(locale, key, count, values),
            dateTime: (date) => `at ${String(date).slice(0, 10)}`,
          } as I18nValue
        }
      >
        <ExternalApprovals tenant="tenant" />
      </I18nContext.Provider>
    </QueryClientProvider>,
  );
  client.clear();
  return html;
}

function row(html: string, ruleId: string): string {
  const at = html.indexOf(`data-rule-id="${ruleId}"`);
  expect(at).toBeGreaterThan(-1);
  return html.slice(at, html.indexOf("</tr>", at));
}

describe("PROJ-10: Run rows in the Rules table", () => {
  test("AC-1: a confirmed version is a Run row with confirmer, validity, remaining runs and covered effects", async () => {
    const html = await render("en", [confirmed]);
    expect(html.match(/<table/g)).toHaveLength(1);
    expect(html).not.toContain("<details");
    const run = row(html, APPROVAL);
    expect(run).toContain("Run · Weekly mail · version 3");
    expect(run).toContain(
      "Confirmed by Ada Admin · since at 2026-12-01 · until revoked · 7 of 10 runs left",
    );
    expect(run).toContain("Confirmed · runs without asking");
    expect(run).toContain("Reads: https://crm.example/contacts");
    expect(run).toContain("Writes: https://mail.example/send");
    expect(run).toContain('data-testid="approval-run-revoke"');
  });

  test("edge: many targets show the first three and +n more with the full list on click", async () => {
    const run = row(await render("en", [confirmed]), APPROVAL);
    expect(run).toContain(
      "Targets: https://crm.example/contacts, https://mail.example/send, https://chat.example/post",
    );
    expect(run).not.toContain("https://sheet.example/rows");
    expect(run).toContain("+2 more");
    expect(run).toContain('aria-label="Show all 5 targets of Run · Weekly mail · version 3"');
  });

  test("AC-3: a version that asks again names the new target in plain words; edge: former member", async () => {
    const run = row(await render("en", [asksAgain]), CHANGED);
    expect(run).toContain('data-run-state="asks_again"');
    expect(run).toContain("Asks again: writes to a new target: https://chat.example/post");
    expect(run).toContain("Confirmed by former member");
    expect(run).toContain("until at 2027-01-01");
    expect(run).toContain('data-testid="approval-run-open"');
    expect(run).not.toContain('data-testid="approval-run-revoke"');
  });

  test("AC-4: the Run row carries the control the rule_id deep link focuses", async () => {
    const html = await render("en", [confirmed]);
    expect(html).toContain(`id="approval-rule-${encodeURIComponent(APPROVAL)}"`);
    expect(row(html, APPROVAL)).toContain(`id="approval-rule-${APPROVAL}"`);
  });

  test("AC-7: the Run row reads in German", async () => {
    const run = row(await render("de", [asksAgain]), CHANGED);
    const de = (key: Parameters<typeof translate>[1], values?: Record<string, string>) =>
      translate("de", key, values);
    expect(run).toContain(de("approvalSettings.runs.name", { name: "Invoice sync", version: "3" }));
    expect(run).toContain(
      de("approvalSettings.runs.asksAgain", {
        explanation: de("approvalSettings.runs.reason.new_write", {
          target: "https://chat.example/post",
        }),
      }),
    );
    expect(run).toContain(
      de("approvalSettings.runs.confirmedBy", { person: de("approvalSettings.runs.formerMember") }),
    );
    expect(de("approvalSettings.runs.name", { name: "x", version: "3" })).not.toBe(
      translate("en", "approvalSettings.runs.name", { name: "x", version: "3" }),
    );
  });

  test("AC-7: every new Run row text exists in German and English", async () => {
    const { approvalSettingsDe, approvalSettingsEn } = await import("@/lib/i18n/approval-settings");
    const keys = Object.keys(approvalSettingsEn).filter((key) =>
      key.startsWith("approvalSettings.runs."),
    );
    expect(keys.length).toBeGreaterThan(20);
    for (const key of keys) {
      const k = key as keyof typeof approvalSettingsEn;
      expect(approvalSettingsDe[k], key).toBeTruthy();
      if (k !== "approvalSettings.runs.targets")
        expect(approvalSettingsDe[k], key).not.toBe(approvalSettingsEn[k]);
    }
  });
});

function cells(rowHtml: string): string[] {
  return [...rowHtml.matchAll(/<(td|th)\b[^>]*>/g)].map((match) => match[0]);
}

describe("PROJ-10: Run rows never widen the Rules table past its panel", () => {
  test("AC-1, AC-3: every text cell of a Run row breaks a long target, also in the asks-again reason", async () => {
    for (const locale of ["en", "de"] as const) {
      const run = row(await render(locale, [asksAgain]), CHANGED);
      const [name, state, control, effects] = cells(run);
      expect(cells(run)).toHaveLength(4);
      expect(state).toContain('data-testid="approval-run-state"');
      expect(effects).toContain('data-testid="approval-run-effects"');
      expect(control).not.toContain("data-testid");
      for (const cell of [name, state, effects]) expect(cell).toContain("[overflow-wrap:anywhere]");
    }
  });

  test("AC-1: the table stacks by the width of its own panel and scrolls instead of clipping", async () => {
    const html = await render("de", [confirmed, asksAgain]);
    const table = html.indexOf('<table id="approval-rules-table"');
    expect(table).toBeGreaterThan(-1);
    const wrapper = html.slice(html.lastIndexOf("<div", table), table);
    expect(wrapper).toContain('data-testid="approval-rules-frame"');
    expect(wrapper).toContain("@container/rules");
    expect(wrapper).toContain("overflow-x-auto");
    const tableHtml = html.slice(table, html.indexOf("</table>", table));
    expect(tableHtml).not.toContain("max-md:");
    expect(tableHtml).toContain("@max-[52rem]/rules:block");
  });
});
