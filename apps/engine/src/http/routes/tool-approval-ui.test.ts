import { expect, test } from "bun:test";
import type { ApprovalAction, ApprovalPortalView } from "../../tools/index.ts";
import { approvalCopy, approvalDenialCopy } from "./tool-approval-copy.ts";
import {
  answeredResult,
  approvalDisplayTarget,
  buildApprovalDecisionHtml,
  decisionResultPage,
  decisionSubject,
  expiredResult,
  problemResult,
} from "./tool-approval-ui.ts";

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

test("display targets omit credentials, all query values and fragments", () => {
  expect(
    approvalDisplayTarget(
      "postgresql://user:private@database.example.test:5432/ledger?sslpassword=hidden",
    ),
  ).toBe("postgresql://database.example.test:5432/ledger");
  expect(approvalDisplayTarget("s3://test-bucket/reports?credential=hidden")).toBe(
    "s3://test-bucket/reports",
  );
  expect(
    approvalDisplayTarget("https://user:password@example.test/items?key=short-secret#token"),
  ).toBe("https://example.test/items");
  for (const target of [null, "not a URL", "javascript:alert(1)", "data:text/plain,secret"])
    expect(approvalDisplayTarget(target)).toBeNull();
});

for (const locale of ["de", "en"] as const) {
  test(`${locale} direct decisions show the recorded connector environment and target`, () => {
    const copy = approvalCopy(locale);
    const html = buildApprovalDecisionHtml(
      {
        ...view,
        tool: "call_connector",
        preview: {
          would_write: [{ step: "untrusted", method: "GET", url: "https://wrong.example.test" }],
          direct_connector: {
            schema_version: 1,
            tool: "call_connector",
            references: [],
            target: {
              connector_id: "00000000-0000-4000-8000-000000000001",
              environment: "prod",
              configuration_digest: "a".repeat(64),
              credential_binding_digest: null,
              credential_id: null,
              credential_revision: null,
              connection_authority: null,
            },
            review: {
              step: "call_connector: ledger (prod)",
              method: "POST",
              url: "https://ledger.example.test/entries",
            },
          },
        },
      },
      "grant",
      { email: "operator@example.test" },
      "csrf",
      { locale, scheme: null },
    );
    expect(html).toContain(copy.prod);
    expect(html).toContain(copy.directBoundHelp);
    expect(html).toContain(copy.directEffectsHelp);
    expect(html).toContain("ledger.example.test/entries");
    expect(html).not.toContain("wrong.example.test");
    expect(html).not.toContain(copy.limitations);
    expect(html).toContain(copy.titleForWrite.replace("{target}", "ledger.example.test"));
    expect(html).not.toContain(copy.titleForTarget.replace("{operation}", "POST"));
  });
  test(`${locale} names a connector request by the connector and what it does, not by its URL`, () => {
    const copy = approvalCopy(locale);
    const gmailAction: ApprovalAction = {
      reason: "tool_default",
      approval_class: null,
      environment_bound: true,
      target: {
        kind: "connector",
        id: null,
        name: "Gmail",
        slug: "gmail",
        environment: "prod",
      },
      inputs: [],
      omitted_inputs: 0,
    };
    const gmail: ApprovalPortalView = {
      ...view,
      tool: "call_connector",
      preview: {
        would_write: [],
        direct_connector: {
          schema_version: 1,
          tool: "call_connector",
          references: [],
          target: {
            connector_id: "00000000-0000-4000-8000-000000000001",
            environment: "prod",
            configuration_digest: "a".repeat(64),
            credential_binding_digest: null,
            credential_id: null,
            credential_revision: null,
            connection_authority: null,
          },
          review: {
            step: "call_connector: gmail (prod)",
            method: "GET",
            url: "https://gmail.googleapis.com/gmail/v1/users/me/messages",
          },
        },
        action: gmailAction,
      },
    };
    expect(decisionSubject(gmail, copy)).toBe(copy.result.whatRead.replace("{target}", "Gmail"));
    const html = buildApprovalDecisionHtml(
      gmail,
      "grant",
      { email: "operator@example.test" },
      "csrf",
      { locale, scheme: null },
    );
    expect(html).toContain(copy.titleForRead.replace("{target}", "Gmail"));
    expect(
      decisionSubject(
        {
          ...gmail,
          preview: {
            action: gmailAction,
            would_write: [{ step: "x", method: "DELETE", url: "https://gmail.googleapis.com/x" }],
          },
        },
        copy,
      ),
    ).toBe(copy.result.whatDelete.replace("{target}", "Gmail"));
  });
  test(`${locale} shows persisted prepared content, version and retry limits without trusting caller prose`, () => {
    const copy = approvalCopy(locale);
    const version = "00000000-0000-4000-8000-000000000003";
    const html = buildApprovalDecisionHtml(
      {
        ...view,
        preview: {
          would_write: [{ step: "send", method: "DELETE", url: "https://wrong.example.test" }],
          prepared_workflow: {
            schema_version: 1,
            execution_id: "00000000-0000-4000-8000-000000000001",
            workflow_id: "00000000-0000-4000-8000-000000000002",
            workflow_version_id: version,
            execution_mode: "dev",
            input_digest: "a".repeat(64),
            request_proofs: [
              { version: 1, step_key: "send", digest: "b".repeat(64), max_attempts: 5 },
            ],
            request_reviews: [
              {
                step: "send",
                method: "POST",
                url: "https://ledger.example.test/entries",
                max_attempts: 5,
                redacted_request_json:
                  '{"recipient":"reviewed@example.test","message":"<script>never execute</script>"}',
                request_review_truncated: true,
                opaque_payload_omitted: true,
              },
            ],
          },
        },
      },
      "grant",
      { email: "operator@example.test" },
      "csrf",
      { locale, scheme: null },
    );
    expect(html).toContain(version);
    expect(html).toContain(copy.attemptsValue.replace("{count}", "5"));
    expect(html).toContain(copy.boundHelp);
    expect(html).toContain(copy.contentTruncated);
    expect(html).toContain(copy.opaqueContent);
    expect(html).toContain("reviewed@example.test");
    expect(html).not.toContain("wrong.example.test");
    expect(html).not.toContain("<script>");
    expect(html.match(/<img/g)).toEqual(["<img"]);
  });

  test(`${locale} does not invent successful execution from a consumed approval`, () => {
    const copy = approvalCopy(locale);
    const look = { locale, scheme: null };
    const page = decisionResultPage(look, answeredResult({ ...view, state: "consumed" }, look));
    expect(page.html).toContain(copy.result.answeredUsed);
    expect(page.html).not.toContain("has already been carried out");
    expect(page.html).not.toContain("<form");
    expect(page.html).not.toContain("ledger.example.test");
    expect(page.html).not.toContain(view.approval_id);
    expect(approvalDenialCopy("approval_already_used", locale)).toBe(copy.result.answeredUsed);
    expect(approvalDenialCopy("approval_expired", locale)).toBe(copy.result.expired);
  });

  test(`${locale} absence of a preview does not mean the tool is read-only`, () => {
    const copy = approvalCopy(locale);
    const html = buildApprovalDecisionHtml(
      { ...view, preview: null },
      "grant",
      { email: "operator@example.test" },
      "csrf",
      { locale, scheme: null },
    );
    expect(html).toContain(copy.missing);
    expect(html).toContain(copy.changesHelp);
    expect(html).toContain(copy.limitations);
    expect(html).not.toContain("Version 7");
    expect(html).not.toContain("<script");
  });
}

test("all untrusted preview fields and status copy are escaped", () => {
  const html = buildApprovalDecisionHtml(
    {
      ...view,
      tool: "<script>bad</script>",
      preview: {
        would_write: [
          { step: "<img src=x>", method: "<bad>", url: "https://example.test/?secret=short" },
        ],
      },
    },
    "hidden-grant",
    { email: "<operator>" },
    "csrf",
    { locale: "en", scheme: null },
  );
  expect(html).not.toContain("<script>");
  expect(html).not.toContain("<img src=x>");
  expect(html).not.toContain("secret=short");
  expect(html).toContain("&lt;operator&gt;");
  expect(
    decisionResultPage(
      { locale: "de", scheme: null },
      problemResult({ locale: "de", scheme: null }, { title: "<title>", sentence: "<message>" }),
    ).html,
  ).toContain("&lt;message&gt;");
});

const PENDING_HTML = (locale: "de" | "en") =>
  buildApprovalDecisionHtml(view, "grant", { email: "operator@example.test" }, "csrf", {
    locale,
    scheme: null,
  });

test("the decision page is one wide single page with a status chip and the §8.4 verbs", () => {
  const html = PENDING_HTML("de");
  expect(html.match(/<h1[\s>]/g)?.length).toBe(1);
  expect(html).toContain('data-sk-surface="auth"');
  expect(html).toContain('<main class="card wide"');
  expect(html).toContain("<title>SubKit Cockpit</title>");
  expect(html).toContain('<span class="dot warning"></span>Entscheidung ausstehend</span>');
  expect(html).toContain('value="approve">Einmal erlauben</button>');
  expect(html).toContain('value="decline">Ablehnen</button>');
  expect(html).toContain('<footer class="foot" data-sk-slot="auth-meta"><span>SubKit</span>');
  expect(html).not.toContain("SubKit · ");
  expect(html).not.toContain("<a ");
});

test("every status page ends with exactly one way back to the cockpit", () => {
  for (const locale of ["de", "en"] as const) {
    const look = { locale, scheme: null };
    const pages = [
      decisionResultPage(look, expiredResult(look)).html,
      decisionResultPage(look, problemResult(look, "link")).html,
      decisionResultPage(look, problemResult(look, "sign")).html,
      decisionResultPage(look, problemResult(look, "check")).html,
      decisionResultPage(look, problemResult(look, { sentence: "x" })).html,
      ...(["granted", "declined", "consumed"] as const).map(
        (state) => decisionResultPage(look, answeredResult({ ...view, state }, look)).html,
      ),
    ];
    for (const html of pages) {
      expect(html.match(/<a\s/g)?.length).toBe(1);
      expect(html).toContain('href="/cockpit"');
      expect(html).toContain(locale === "de" ? ">Zum Cockpit</a>" : ">Back to Cockpit</a>");
      expect(html).not.toContain("<form");
    }
  }
});

test("the German portal carries none of the English copy", () => {
  const english = approvalCopy("en");
  const german = [
    PENDING_HTML("de"),
    decisionResultPage(
      { locale: "de", scheme: null },
      answeredResult({ ...view, state: "declined" }, { locale: "de", scheme: null }),
    ).html,
  ].join("");
  const leaks = [...Object.entries(english), ...Object.entries(english.result)]
    .filter(
      ([key]) =>
        !["tool", "workflow", "method", "language", "details", "result", "whatTool"].includes(key),
    )
    .flatMap(([key, text]): [string, string][] =>
      typeof text === "string" ? [[key, text.split("{")[0] ?? ""]] : [],
    )
    .filter(([, prefix]) => prefix !== "" && german.includes(prefix));
  expect(leaks).toEqual([]);
});

for (const locale of ["de", "en"] as const) {
  test(`${locale} separates a snapshot-backed requester from the deciding user and marks self requests`, () => {
    const copy = approvalCopy(locale);
    const html = buildApprovalDecisionHtml(
      {
        ...view,
        requester: { kind: "user", id: "requesting-user", label: "requester@example.test" },
      },
      "grant",
      { user_id: "requesting-user", email: "decider@example.test" },
      "csrf",
      { locale, scheme: null },
    );
    expect(html).toContain(copy.requester);
    expect(html).toContain(copy.decider);
    expect(html).toContain(copy.ownRequest);
    expect(html).toContain("requester@example.test");
    expect(html).toContain("decider@example.test");
    expect(html).not.toContain("requesting-user");
  });

  test(`${locale} does not infer a requester or promote a caller-supplied preview into the title`, () => {
    const copy = approvalCopy(locale);
    const html = buildApprovalDecisionHtml(
      { ...view, requester: null },
      "grant",
      { email: "decider@example.test" },
      "csrf",
      { locale, scheme: null },
    );
    expect(html).toContain(`<dt>${copy.requester}</dt><dd>${copy.unspecified}</dd>`);
    expect(html).toContain(copy.title);
    expect(html).not.toContain(copy.ownRequest);
  });
}

function visibleText(html: string): string {
  return html
    .replace(/<details[\s\S]*?<\/details>/g, " ")
    .replace(/<head[\s\S]*?<\/head>/g, " ")
    .replace(/<(script|style)[\s\S]*?<\/\1>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z#0-9]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

for (const locale of ["de", "en"] as const) {
  test(`${locale} the one-time page reads like the chat card and folds the technical binding away`, () => {
    const copy = approvalCopy(locale);
    const prepared = buildApprovalDecisionHtml(
      {
        ...view,
        preview: {
          would_write: [],
          prepared_workflow: {
            schema_version: 1,
            execution_id: "00000000-0000-4000-8000-000000000001",
            workflow_id: "00000000-0000-4000-8000-000000000002",
            workflow_version_id: "00000000-0000-4000-8000-000000000003",
            execution_mode: "dev",
            input_digest: "a".repeat(64),
            request_proofs: [
              { version: 1, step_key: "send", digest: "b".repeat(64), max_attempts: 5 },
            ],
            request_reviews: [
              {
                step: "send",
                method: "POST",
                url: "https://ledger.example.test/entries",
                max_attempts: 5,
                redacted_request_json: '{"message":"hello"}',
                request_review_truncated: false,
                opaque_payload_omitted: false,
              },
            ],
          },
        },
      },
      "grant",
      { email: "operator@example.test" },
      "csrf",
      { locale, scheme: null },
    );
    for (const html of [prepared, PENDING_HTML(locale)]) {
      const text = visibleText(html);
      expect(text.split(" ").length).toBeLessThanOrEqual(100);
      expect(text).toContain(locale === "de" ? "einmal erlauben?" : "once?");
      expect(text).toContain(copy.expiry);
      expect(text).not.toMatch(/materiali|digest/i);
      expect(text).not.toContain(copy.boundHelp);
      expect(text).not.toContain(copy.outcomeHelp);
      expect(html).toContain(copy.outcomeHelp);
    }
    expect(visibleText(prepared)).toContain("https://ledger.example.test/entries");
    expect(visibleText(PENDING_HTML(locale))).toContain(copy.unknownEffect);
    expect(PENDING_HTML(locale)).toContain("ledger.example.test/entries");
  });
}

for (const locale of ["de", "en"] as const) {
  test(`${locale} a workflow metadata update names the affected workflow and the proposed change`, () => {
    const copy = approvalCopy(locale);
    const renameView = (current_name: string, current_slug: string): ApprovalPortalView => ({
      ...view,
      tool: "update_workflow",
      workflow_slug: null,
      preview: {
        would_write: [],
        subject: {
          resource_type: "workflow",
          resource_id: "00000000-0000-4000-8000-000000000002",
          current_name,
          current_slug,
          changes: [{ field: "name", to: "Invoice sync (legacy)" }],
        },
      },
    });
    const render = (target: ApprovalPortalView) =>
      buildApprovalDecisionHtml(target, "grant", { email: "operator@example.test" }, "csrf", {
        locale,
        scheme: null,
      });
    const first = render(renameView("Invoice sync <b>", "invoice-sync"));
    const second = render(renameView("Invoice sync 2", "invoice-sync-2"));
    const text = visibleText(first);
    expect(text).toContain(copy.proposedName);
    expect(text).toContain("Invoice sync (legacy)");
    expect(text).toContain("invoice-sync");
    expect(text).not.toContain(copy.unknownEffect);
    expect(first).toContain(copy.titleForRename.replace("{workflow}", "Invoice sync &lt;b&gt;"));
    expect(first).not.toContain("Invoice sync <b>");
    expect(visibleText(second)).toContain("invoice-sync-2");
    expect(visibleText(second)).not.toContain("Invoice sync <b>");
  });
}

for (const locale of ["de", "en"] as const) {
  test(`${locale} an approval rule proposal never shows the generic reach line`, () => {
    const copy = approvalCopy(locale);
    const html = buildApprovalDecisionHtml(
      {
        ...view,
        tool: "workspace_approval_change",
        workflow_slug: null,
        execution_mode: null,
        preview: {
          would_write: [],
          approval_change: {
            change: {
              kind: "classes",
              base: { runs: "ask" },
              next: { runs: "allow" },
              changes: [{ class: "runs", from: "ask", to: "allow" }],
            },
            summary: "runs: ask → allow",
            proposed_by: { id: "user", label: "admin@example.test" },
            proposed_via: "cli",
            labels: { runs: "runs" },
          },
        },
      },
      "grant",
      { email: "operator@example.test" },
      "csrf",
      { locale, scheme: null },
    );
    expect(html).toContain('data-testid="rule-change"');
    expect(visibleText(html)).not.toContain(copy.unknownEffect);
  });
}

for (const locale of ["de", "en"] as const) {
  test(`bug #1739 (${locale}): a path change on an existing named connector shows the new address and the connector name`, () => {
    const copy = approvalCopy(locale);
    const action: ApprovalAction = {
      reason: "ask_before_writing",
      approval_class: null,
      environment_bound: true,
      target: {
        kind: "workflow",
        id: null,
        name: null,
        slug: "qa14499-synthetic-transform",
        environment: "dev",
      },
      inputs: [],
      omitted_inputs: 0,
      authority_change: {
        workflow_version_id: "00000000-0000-4000-8000-000000001739",
        version: 2,
        environment: "dev",
        growth: [
          {
            kind: "new_target",
            connector_id: "00000000-0000-4000-8000-000000000017",
            connector_name: "Synthetic notice receiver",
            target: "https://receiver.example.invalid/api/new-destination",
            effect: "write",
          },
          {
            kind: "new_target",
            connector_id: "00000000-0000-4000-8000-000000000017",
            connector_name: "Synthetic notice receiver",
            target:
              "https://user:hidden-password@receiver.example.invalid/api/other?token=hidden-query",
            effect: "write",
          },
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
    expect(items[0]).toBe(
      `${copy.growth.new_target.replace("{name}", "https://receiver.example.invalid/api/new-destination")} (Synthetic notice receiver, ${writes})`,
    );
    expect(items[1]).toBe(
      `${copy.growth.new_target.replace("{name}", "https://receiver.example.invalid/api/other")} (Synthetic notice receiver, ${writes})`,
    );
    expect(html).not.toContain("hidden-password");
    expect(html).not.toContain("hidden-query");
  });
}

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
    const title = literal(
      literal(copy.titleForToolTarget, "{tool}", "run_workflow"),
      "{target}",
      "R$&D {target} $$",
    );
    expect(html).toContain(htmlText(title));
  });
}
