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

test("the editor separates operational Allow from default Egress Ask", async () => {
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
    rules: [{ area: "workspace", connector_id: null, operation: null, mode: "allow" }],
  });
  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <I18nContext.Provider
        value={{ locale: "en", t: (key, values) => translate("en", key, values) } as I18nValue}
      >
        <ExternalApprovals tenant="tenant" />
      </I18nContext.Provider>
    </QueryClientProvider>,
  );
  expect(html).toContain('id="approval-rule-egress%7Cworkspace%7C*%7C*"');
  expect(html).toContain('aria-label="Egress · Workspace default"');
  expect(html).toContain('value="default" selected="">Default · ask before disclosure');
  expect(html).toContain('value="allow" selected="">');
  client.clear();
});
