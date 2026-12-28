import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { type Locale, translate, translatePlural } from "@/lib/i18n";
import { I18nContext, type I18nValue } from "@/lib/i18n-context";
import { RuleCoverage } from "./external-approvals";

const NOTES = "00b1a894-1e5c-4a57-a7f4-e10ddb0a4571";
const RULE = {
  area: "http" as const,
  connector_id: NOTES,
  operation: "POST http://127.0.0.1:18798/notes",
  mode: "allow" as const,
};
const RULE_ID = `http|${NOTES}|POST http://127.0.0.1:18798/notes`;
const OLD_WORKFLOW = {
  id: "4f0d1c9a-2b3e-4d5f-8a6b-7c8d9e0f1a2b",
  name: "Notiz notiz-ja",
  kind: "workflow",
};

function render(locale: Locale, uses: Record<string, number>) {
  const value = {
    locale,
    preference: locale,
    setPreference() {},
    t: (key, values) => translate(locale, key, values),
    tn: (key, count, values) => translatePlural(locale, key, count, values),
    dateTime: (date) => String(date),
  } as I18nValue;
  return renderToStaticMarkup(
    <I18nContext.Provider value={value}>
      <RuleCoverage
        rules={[RULE]}
        connectorName={(id) => (id === NOTES ? "Notizen" : undefined)}
        uses={uses}
        existing={{ legacy: [OLD_WORKFLOW], areaOf: () => "http" }}
        onAdopt={() => {}}
      />
    </I18nContext.Provider>,
  );
}

describe("the rule line after its connector was adopted and saved", () => {
  test("an unused rule does not read as not applied", () => {
    const de = render("de", {});
    expect(de).not.toContain("angewendet");
    expect(de).toContain(translate("de", "workspace.approvals.covers.unused"));
    expect(de).not.toContain('data-testid="external-approvals-coverage-not-yet"');
    const en = render("en", {});
    expect(en).not.toContain("applied");
    expect(en).toContain("Not used yet");
  });

  test("a rule that let writes through counts its uses", () => {
    expect(render("de", { [RULE_ID]: 1 })).toContain("Einmal genutzt");
    expect(render("de", { [RULE_ID]: 2 })).toContain("2-mal genutzt");
    expect(render("en", { [RULE_ID]: 2 })).toContain("Used 2 times");
  });
});

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const SEND = "POST https://a.example/send";
const LIST = "GET https://a.example/list";

async function renderEditor(locale: Locale, data: Record<string, unknown>) {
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
    ...data,
  });
  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <I18nContext.Provider
        value={
          {
            locale,
            t: (key, values) => translate(locale, key, values),
            tn: (key, count, values) => translatePlural(locale, key, count, values),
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

function checked(html: string, ruleId: string): string | undefined {
  const at = html.indexOf(`id="approval-rule-${encodeURIComponent(ruleId)}"`);
  if (at < 0) return undefined;
  const group = html.slice(at, html.indexOf("</div>", at));
  return /checked="" value="(\w+)"/.exec(group)?.[1];
}

test("the editor separates operational Allow from default Egress Ask", async () => {
  const html = await renderEditor("en", {
    rules: [{ area: "workspace", connector_id: null, operation: null, mode: "allow" }],
  });
  expect(html).toContain('id="approval-rule-egress%7Cworkspace%7C*%7C*"');
  expect(html).toContain('aria-label="Data for AI clients · Workspace default"');
  expect(checked(html, "workspace|*|*")).toBe("allow");
  expect(checked(html, "egress|workspace|*|*")).toBe("inherit");
  expect(html).toContain("Default · asks");
});

const CATALOG = [
  { id: A, name: "Alpha Mail", area: "http", origin: null, environment: "prod", operations: [] },
  { id: B, name: "Billing API", area: "http", origin: null, environment: "dev", operations: [] },
  {
    id: C,
    name: "Calendar",
    area: "http",
    origin: null,
    environment: "prod",
    operations: [SEND, LIST],
  },
];

describe("PROJ-9: one Rules table", () => {
  test("AC-1: three connectors and two actions are rows of one table without a collapsed section", async () => {
    const html = await renderEditor("en", { catalog: CATALOG });
    expect(html).not.toContain("<details");
    expect(html).not.toContain("<summary");
    expect(html.match(/<table/g)).toHaveLength(1);
    for (const id of [
      "workspace|*|*",
      "http|*|*",
      `http|${A}|*`,
      `http|${B}|*`,
      `http|${C}|*`,
      `http|${C}|${SEND}`,
      `http|${C}|${LIST}`,
    ]) {
      expect(html).toContain(`data-rule-id="${id}"`);
      expect(html).toContain(`data-rule-id="egress|${id}"`);
      expect(checked(html, id)).toBe("inherit");
    }
    expect(html.match(/data-testid="approval-rule-control"/g)).toHaveLength(14);
    expect(html.indexOf('data-rule-id="workspace|*|*"')).toBeLessThan(
      html.indexOf('data-rule-id="http|*|*"'),
    );
    expect(html.indexOf(`data-rule-id="http|${C}|*"`)).toBeLessThan(
      html.indexOf(`data-rule-id="http|${C}|${LIST}"`),
    );
  });

  test("AC-1, AC-8: every row offers Inherit, Ask and Don't ask as one click each", async () => {
    const html = await renderEditor("en", { catalog: CATALOG });
    const control = html.slice(html.indexOf(`id="approval-rule-egress%7Chttp%7C${A}%7C*"`));
    expect(control).toMatch(
      /^[\s\S]*?value="inherit"[\s\S]*?Inherit[\s\S]*?value="ask"[\s\S]*?Ask[\s\S]*?value="allow"[\s\S]*?Don’t ask/,
    );
  });

  test("AC-2: each row says whether it is set here or inherited, and from which level", async () => {
    const html = await renderEditor("en", {
      catalog: CATALOG,
      rules: [
        { area: "http", connector_id: null, operation: null, mode: "ask" },
        { area: "http", connector_id: C, operation: SEND, mode: "allow" },
        { class: "egress", area: "workspace", connector_id: null, operation: null, mode: "allow" },
      ],
    });
    const state = (id: string) =>
      new RegExp(
        `data-rule-id="${id.replace(/[|*]/g, (c) => `\\${c}`)}"[\\s\\S]*?data-testid="approval-rule-state">([^<]*)<`,
      ).exec(html)?.[1];
    expect(state("http|*|*")).toBe("Set here · asks");
    expect(state(`http|${C}|${SEND}`)).toBe("Set here · doesn’t ask");
    expect(state(`http|${C}|${LIST}`)).toBe("Inherited from the driver · asks");
    expect(state(`egress|http|${A}|*`)).toBe("Inherited from the workspace · doesn’t ask");
    expect(state("workspace|*|*")).toBe("Default · asks before writes");
    expect(checked(html, `http|${C}|${SEND}`)).toBe("allow");
  });

  test("AC-3: each row shows its held and let-through calls of the last 7 days", async () => {
    const html = await renderEditor("en", {
      catalog: CATALOG,
      decisions: { [`http|${A}|*`]: { held: 1, allowed: 2 } },
    });
    expect(html).toContain("Last 7 days");
    const counts = (id: string) =>
      new RegExp(
        `data-rule-id="${id.replace(/[|*]/g, (c) => `\\${c}`)}"[\\s\\S]*?data-testid="approval-rule-counts">([\\s\\S]*?)</td>`,
      )
        .exec(html)?.[1]
        ?.replace(/<!-- -->/g, "");
    expect(counts(`http|${A}|*`)).toBe("Held 1 · Let through 2");
    expect(counts(`http|${B}|*`)).toBe("Held 0 · Let through 0");
    const de = await renderEditor("de", {
      catalog: CATALOG,
      decisions: { [`http|${A}|*`]: { held: 1, allowed: 2 } },
    });
    expect(de).toContain("1 angehalten");
    expect(de).toContain("2 durchgelassen");
  });

  test("AC-7: an open change proposal shows on the row its change names", async () => {
    const id = `egress|http|${A}|*`;
    const html = await renderEditor("en", {
      catalog: CATALOG,
      proposals: {
        [id]: [
          {
            approval_id: "44444444-4444-4444-8444-444444444444",
            expires_at: "2026-12-27T00:00:00.000Z",
            proposed_via: "mcp",
            summary: "Egress · Alpha Mail: default → ask",
          },
        ],
      },
    });
    const row = html.slice(html.indexOf(`data-rule-id="${id}"`));
    const cells = row.slice(0, row.indexOf("</tr>"));
    expect(cells).toContain("Change proposal from MCP waits for an administrator");
    expect(cells).toContain('data-testid="approval-rule-proposal-open"');
    expect(cells).toContain(
      'aria-label="Open the approval page for: Egress · Alpha Mail: default → ask"',
    );
    expect(html.match(/data-testid="approval-rule-proposal"/g)).toHaveLength(1);
    expect(html.match(/data-testid="approval-rule-proposal-open"/g)).toHaveLength(1);
  });

  test("edge case: a workspace without connectors shows the default rows and a short empty state", async () => {
    const html = await renderEditor("en", { catalog: [] });
    expect(html).toContain('data-testid="approval-rules-no-connectors"');
    expect(html).toContain('data-rule-id="workspace|*|*"');
    expect(html).not.toContain(`data-rule-level="connector"`);
  });
});

test("AC-9: every new Rules table text exists in German and English", async () => {
  const { approvalSettingsDe, approvalSettingsEn } = await import("@/lib/i18n/approval-settings");
  const keys = Object.keys(approvalSettingsEn).filter((key) =>
    key.startsWith("approvalSettings.table."),
  );
  expect(keys.length).toBeGreaterThan(20);
  for (const key of keys) {
    const k = key as keyof typeof approvalSettingsEn;
    expect(approvalSettingsDe[k], key).toBeTruthy();
    expect(approvalSettingsDe[k], key).not.toBe(approvalSettingsEn[k]);
  }
});
