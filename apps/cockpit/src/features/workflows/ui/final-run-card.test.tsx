import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { i18nValue } from "@/components/cockpit/patterns/test-utils";
import type { Locale } from "@/lib/i18n";
import { workflowReviewDe as de } from "@/lib/i18n/workflow-review";
import { I18nContext } from "@/lib/i18n-context";
import {
  type FinalRunReceipt,
  type FinalRunState,
  finalRunActions,
  finalRunOutcome,
} from "../model/final-run";
import { FinalRunCardView, type FinalRunNotes } from "./final-run-card";

const grant = {
  environment: "prod" as const,
  valid_from: "2026-12-07T10:00:00.000Z",
  valid_until: "2027-01-06T10:00:00.000Z",
  max_runs: 100,
};

function receipt(overrides: Partial<FinalRunReceipt> = {}): FinalRunReceipt {
  return {
    receipt_id: "00000000-0000-4000-8000-000000000001",
    status: "pending",
    snapshot_digest: "a".repeat(64),
    expires_at: "2099-01-01T00:00:00.000Z",
    workflow_name: "Berlin weather",
    workflow_slug: "berlin-weather",
    reviewed_version_number: null,
    environment: null,
    description: "Tomorrow's weather in Berlin",
    checks: [],
    effects: [
      {
        step_id: "forecast",
        connector_name: "Open-Meteo",
        connector_slug: "open-meteo",
        effect: "read",
        target: "https://api.open-meteo.com/v1/forecast",
      },
    ],
    affected_triggers: [],
    actions: { activate: false, grant: null, schedule: null },
    suggested_actions: { activate: false, grant, schedule: null },
    run_input_available: true,
    environment_blocks: [],
    public_connectors_to_promote: [],
    approval: { required: true, reason: "none" },
    result: null,
    ...overrides,
  };
}

function render(
  state: FinalRunState,
  value: FinalRunReceipt | null,
  locale: Locale = "de",
  message?: string,
  notes?: FinalRunNotes,
) {
  const html = renderToStaticMarkup(
    <I18nContext.Provider value={i18nValue(locale)}>
      <FinalRunCardView
        receipt={value}
        state={state}
        choice={state === "acting" ? "run" : null}
        message={message}
        title={de["finalRun.runNow"]}
        {...(notes ? { notes } : {})}
        onAct={() => {}}
        onDecline={() => {}}
        onRetry={() => {}}
        testId="card"
      />
    </I18nContext.Provider>,
  );
  return {
    html,
    text: html
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
  };
}

const enabled = (html: string, id: string) => {
  const tag = html.match(new RegExp(`<button[^>]*data-testid="${id}"[^>]*>`))?.[0];
  return tag !== undefined && !/\sdisabled(="")?[\s>]/.test(tag);
};

describe("final run card", () => {
  test("open: one main action, only save and not now; no separate turn-on button", () => {
    const { html, text } = render("ready", receipt());
    expect(text).toContain(de["finalRun.runNow"]);
    expect(text).not.toContain(de["finalRun.turnOnProd"]);
    expect(html).not.toContain('data-testid="card-turn-on"');
    expect(text).toContain(de["finalRun.saveOnly"]);
    expect(text).toContain(de["finalRun.notNow"]);
    expect(text).not.toContain("Ablehnen");
    expect(text).toContain(
      `@open-meteo · ${de["finalRun.reads"]} · https://api.open-meteo.com/v1/forecast`,
    );
    expect(text).toContain(de["finalRun.firstRun"]);
    expect(enabled(html, "card-run-now")).toBe(true);
    expect(html).not.toContain('role="dialog"');
  });

  test("running: the buttons wait while the click is carried out", () => {
    const { html, text } = render("acting", receipt());
    expect(text).toContain(de["finalRun.acting"]);
    expect(enabled(html, "card-run-now")).toBe(false);
    expect(enabled(html, "card-decline")).toBe(false);
  });

  test("done: the card names the environment and links the started run", () => {
    const done = receipt({
      status: "completed",
      actions: { activate: true, grant, schedule: null },
      result: {
        workflow_id: "00000000-0000-4000-8000-000000000002",
        authority_id: "00000000-0000-4000-8000-000000000003",
        schedule_id: null,
        saved: true,
        activated: true,
        granted: true,
        pair_request_id: null,
        approval_source: "click",
        run: {
          state: "queued",
          execution_id: "00000000-0000-4000-8000-000000000004",
          reason: null,
        },
      },
    });
    const { html, text } = render("done", done, "en");
    expect(text).toContain("Saved and turned on (Production). The first run has started.");
    expect(html).toContain('data-testid="card-run"');
    expect(html).not.toContain('data-testid="card-run-now"');
  });

  test("error: the reason is shown and the person can try again", () => {
    const { html, text } = render("error", receipt(), "en", "The workflow is not ready yet.");
    expect(text).toContain("The workflow is not ready yet.");
    expect(html).toContain('role="alert"');
    expect(enabled(html, "card-retry")).toBe(true);
  });

  test("production blocked: the reason and the fix are on the card, test is offered", () => {
    const { html, text } = render(
      "ready",
      receipt({
        suggested_actions: {
          activate: false,
          grant: { ...grant, environment: "dev" },
          schedule: null,
        },
        environment_blocks: [
          {
            environment: "prod",
            code: "connector_missing",
            step_id: "forecast",
            connector_name: "Open-Meteo",
          },
        ],
      }),
    );
    expect(text).toContain(de["finalRun.prodBlocked"]);
    expect(text).toContain(de["finalRun.block.connector_missing"].replace("{name}", "Open-Meteo"));
    expect(text).toContain(de["finalRun.runNow"]);
    expect(html).toContain('data-testid="card-prod-blocked"');
  });

  test("no dry-run input: the one main action turns it on without a run", () => {
    const { html } = render("ready", receipt({ run_input_available: false }));
    expect(enabled(html, "card-run-now")).toBe(true);
    const main = html.match(/<button[^>]*data-testid="card-run-now"[^>]*>(.*?)<\/button>/)?.[1];
    expect(main).toContain(de["finalRun.turnOnProd"]);
    expect(main).not.toContain(de["finalRun.runNow"]);
  });
});

describe("bug #1699: a finished final-run card keeps dead approve/decline/pending controls", () => {
  const result = (run: NonNullable<FinalRunReceipt["result"]>["run"], activated = true) => ({
    workflow_id: "00000000-0000-4000-8000-000000000002",
    authority_id: activated ? "00000000-0000-4000-8000-000000000003" : null,
    schedule_id: null,
    saved: true,
    activated,
    granted: activated,
    pair_request_id: null,
    approval_source: "click" as const,
    run,
  });
  const cases = [
    ["on", result({ state: "not_requested", execution_id: null, reason: null })],
    ["saved", result(null, false)],
    ["run_blocked", result({ state: "blocked", execution_id: null, reason: null })],
    [
      "running",
      result({
        state: "queued",
        execution_id: "00000000-0000-4000-8000-000000000004",
        reason: null,
      }),
    ],
  ] as const;
  for (const [kind, value] of cases)
    for (const locale of ["de", "en"] as const)
      test(`done (${kind}, ${locale}): only the outcome, no decision controls`, () => {
        const done = receipt({
          status: "completed",
          actions: {
            activate: value.activated,
            grant: value.activated ? grant : null,
            schedule: null,
          },
          result: value,
        });
        expect(finalRunOutcome(done)?.kind).toBe(kind);
        const { html, text } = render("done", done, locale);
        for (const id of ["approve", "decline", "pending", "run-now", "save-only", "retry"])
          expect(html).not.toContain(`data-testid="card-${id}"`);
        expect(html).not.toContain("<button");
        expect(text).not.toMatch(/Einmal erlauben|Ablehnen|Wartet auf dich|Allow once|Deny/);
        expect(html.includes('data-testid="card-run"')).toBe(kind === "running");
      });
});

describe("final run model", () => {
  test("turning on bundles the suggested schedule unless a second person must approve", () => {
    const schedule = { cron: "0 7 * * *", timezone: "Europe/Berlin" };
    const value = receipt({ suggested_actions: { activate: false, grant, schedule } });
    const untilRevoked = { ...grant, valid_until: null, max_runs: null };
    expect(finalRunActions(value, false)).toEqual({
      activate: true,
      grant: untilRevoked,
      schedule,
    });
    expect(finalRunActions(value, true)).toEqual({
      activate: true,
      grant: untilRevoked,
      schedule: null,
    });
  });

  test("a saved-only result reads as saved", () => {
    expect(
      finalRunOutcome(
        receipt({
          status: "completed",
          result: {
            workflow_id: "00000000-0000-4000-8000-000000000002",
            authority_id: null,
            schedule_id: null,
            saved: true,
            activated: false,
            granted: false,
            pair_request_id: null,
            approval_source: "click",
            run: null,
          },
        }),
      ),
    ).toEqual({ kind: "saved" });
  });

  test("done by a workspace rule: the card names the rule that confirmed it", () => {
    const confirmed = receipt({
      status: "completed",
      approval: { required: false, reason: "rule" },
      result: {
        workflow_id: "00000000-0000-4000-8000-000000000002",
        authority_id: "00000000-0000-4000-8000-000000000003",
        schedule_id: null,
        saved: true,
        activated: true,
        granted: true,
        pair_request_id: null,
        approval_source: "rule",
        approval_rule: { ids: ["http|*|*"], revision: 2, name: "Weather workflows always" },
        run: { state: "queued", execution_id: null, reason: null },
      },
    });
    expect(render("done", confirmed, "de").text).toContain(
      de["finalRun.confirmedByRule"].replace("{name}", "Weather workflows always"),
    );
    expect(render("done", confirmed, "en").text).toContain(
      "Confirmed by rule “Weather workflows always”.",
    );
  });

  test("open: the card names the public connectors that move to production", () => {
    const open = receipt({
      public_connectors_to_promote: [
        {
          connector_id: "00000000-0000-4000-8000-000000000006",
          slug: "open-meteo",
          display_name: "Open-Meteo",
        },
      ],
    });
    expect(render("ready", open, "de").text).toContain(
      de["finalRun.promotes.one"].replace("{names}", "Open-Meteo"),
    );
    expect(render("ready", open, "en").text).toContain(
      "Moves 1 public Connector to production: Open-Meteo",
    );
  });

  test("names an unchecked model and an advisory judge gap in one short line each", () => {
    const plain = render("ready", receipt());
    expect(plain.html).not.toContain('data-testid="card-model-trust"');
    expect(plain.html).not.toContain('data-testid="card-judge-gap"');
    const noted = render("ready", receipt(), "de", undefined, {
      modelUnchecked: true,
      judgeGap: true,
    });
    expect(noted.text).toContain(de["finalRun.modelUnchecked"]);
    expect(noted.text).toContain(de["finalRun.judgeGap"]);
    expect(enabled(noted.html, "card-run-now")).toBe(true);
    for (const key of ["finalRun.modelUnchecked", "finalRun.judgeGap"] as const) {
      expect(de[key].split(/\s+/).length).toBeLessThanOrEqual(30);
      expect(de[key]).toContain("du ");
    }
  });
});

test("AC-5: the final-run card displays yellow findings next to its confirmation", () => {
  const { text } = render("ready", receipt(), "en", undefined, {
    modelUnchecked: false,
    judgeGap: false,
    scrapeFindings: [
      { target_url: "https://example.com/cars", message: "Cannot verify robots.txt." },
    ],
  } as FinalRunNotes);
  expect(text).toContain("https://example.com/cars");
  expect(text).toContain("Cannot verify robots.txt.");
});
