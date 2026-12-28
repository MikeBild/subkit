import { expect, test } from "bun:test";
import { actionPhrase } from "@shared/i18n/action-phrases.ts";
import type { ApprovalAction, ApprovalPortalView } from "../../tools/index.ts";
import { approvalCopy } from "./tool-approval-copy.ts";
import { buildApprovalDecisionHtml } from "./tool-approval-ui.ts";

const view: ApprovalPortalView = {
  approval_id: "never-render-the-handle",
  tenant_id: "tenant",
  tool: "wf_example",
  workflow_slug: "example",
  surface: "chat",
  execution_mode: "dev",
  expires_at: new Date("2026-09-10T12:00:00Z"),
  state: "pending",
  preview: {
    would_write: [{ step: "send", method: "POST", url: "https://ledger.example.test/entries" }],
  },
};

const htmlText = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/'/g, "&#x27;").replace(/"/g, "&quot;");
const literal = (template: string, placeholder: string, value: string) =>
  template.split(placeholder).join(value);

for (const locale of ["de", "en"] as const) {
  test(`bug #1739 (${locale}): runtime values with $$, $&, $\`, $' or a placeholder appear exactly as given`, () => {
    const copy = approvalCopy(locale);
    const connectorName = "Receiver $& {name} $` $'";
    const growth = (
      target: string | null,
      kind: "new_target" | "new_connector" = "new_target",
    ) => ({
      kind,
      connector_id: "00000000-0000-4000-8000-000000000017",
      connector_name: connectorName,
      target,
      effect: "write" as const,
    });
    const action: ApprovalAction = {
      reason: "ask_before_writing",
      approval_class: null,
      environment_bound: true,
      target: {
        kind: "workflow",
        id: null,
        name: "R$&D {target} $$",
        slug: null,
        environment: "dev",
      },
      inputs: [],
      omitted_inputs: 0,
      authority_change: {
        workflow_version_id: "00000000-0000-4000-8000-000000001739",
        version: 2,
        environment: "dev",
        growth: [
          growth("https://receiver.example.invalid/api/prices/$$/new-destination"),
          growth("https://receiver.example.invalid/api/team/R$&D/submit"),
          growth(null, "new_connector"),
        ],
      },
    };
    const html = buildApprovalDecisionHtml(
      { ...view, tool: "run_workflow", preview: { would_write: [], action } },
      "grant",
      { email: "operator@example.test" },
      "csrf",
      { locale, scheme: null },
    );
    const section = html.slice(html.indexOf('data-testid="authority-change"'));
    const items = [...section.matchAll(/<li class="mono">([^<]*)<\/li>/g)].map((m) => m[1]);
    const writes = copy.growthEffect.write;
    expect(items).toEqual([
      htmlText(
        `${literal(copy.growth.new_target, "{name}", "https://receiver.example.invalid/api/prices/$$/new-destination")} (${connectorName}, ${writes})`,
      ),
      htmlText(
        `${literal(copy.growth.new_target, "{name}", "https://receiver.example.invalid/api/team/R$&D/submit")} (${connectorName}, ${writes})`,
      ),
      htmlText(`${literal(copy.growth.new_connector, "{name}", connectorName)} (${writes})`),
    ]);
    const title = `${actionPhrase("run_workflow", "R$&D {target} $$", locale)}?`;
    expect(html).toContain(htmlText(title));
  });
}
