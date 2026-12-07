import { RECORD_OUTPUT_SCHEMA, RESULT_SAMPLES } from "@catalog/cards/result-samples.ts";
import { schemaFieldTitles } from "@catalog/catalog/record.ts";
import type { components } from "@cli-core/engine-api/openapi";
import type { Decorator, Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "@ui/atoms/button";
import type { StatusState } from "@ui/lib/status-vocabulary";
import { ErrorNotice } from "@ui/molecules/error-notice";
import { expect, userEvent, within } from "storybook/test";
import { ActionMenu } from "@/components/cockpit/patterns";
import { formatDateTime, type Locale, translate, translatePlural } from "@/lib/i18n";
import { I18nContext, type I18nValue, useI18n } from "@/lib/i18n-context";
import { stepsOpenByDefault, stepsSummary } from "../model/run-result-view";
import { RunResultSection, RunStepChain, RunStepsDisclosure } from "./run-page-parts";
import { RunMetaLine } from "./run-result-surface";

type ExecutionStep = components["schemas"]["ExecutionStep"];

const i18n = (locale: Locale): I18nValue => ({
  locale,
  preference: locale,
  setPreference: () => undefined,
  t: (key, values) => translate(locale, key, values),
  tn: (key, count, values) => translatePlural(locale, key, count, values),
  dateTime: (value) =>
    formatDateTime(locale, typeof value === "string" ? value : value.toISOString()),
});

const withI18n: Decorator = (Story, context) => (
  <I18nContext.Provider value={i18n(context.globals.locale === "en" ? "en" : "de")}>
    <div className="mx-auto w-full" style={{ maxWidth: 768 }}>
      <Story />
    </div>
  </I18nContext.Provider>
);

const step = (
  index: number,
  kind: string,
  status: string,
  duration: number | null,
  effect: "read" | "write" | null = null,
): ExecutionStep =>
  ({
    id: `s${index}`,
    step_index: index,
    step_key: `step_${index}`,
    kind,
    status,
    duration_ms: duration,
    request_meta: effect ? { extras: { effect_kind: effect } } : null,
    error: null,
    output_preview: null,
    result_preview: null,
  }) as unknown as ExecutionStep;

interface RunPageProps {
  workflow: string;
  state: StatusState;
  duration: string;
  trigger: string;
  output: unknown;
  steps: ExecutionStep[];
  failure?: { title: string; body: string } | undefined;
  outputSchema?: unknown;
}

function RunPageView({
  workflow,
  state,
  duration,
  trigger,
  output,
  steps,
  failure,
  outputSchema,
}: RunPageProps) {
  const { t, locale } = useI18n();
  const summary = stepsSummary(steps);
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-2">
          <p className="text-2xl font-semibold leading-8">{workflow}</p>
          <RunMetaLine
            state={state}
            startedAt="2026-12-07T10:36:02Z"
            parts={[duration, t("authority.production"), trigger]}
            timeZone="Europe/Berlin"
            testId="story-meta"
          />
        </div>
        <div className="flex gap-2">
          <Button variant="outline" data-testid="story-rerun">
            {t("runs.rerun.open")}
          </Button>
          <ActionMenu
            alwaysMenu
            testId="story-menu"
            items={[{ label: t("runs.menu.openWorkflow"), href: "#" }]}
          />
        </div>
      </header>
      {failure ? (
        <ErrorNotice
          kind="upstream_unauthorized"
          title={failure.title}
          body={failure.body}
          primary={{ label: t("remedy.chat"), onClick: () => undefined }}
          testId="story-failure"
        />
      ) : null}
      <RunResultSection
        report={null}
        output={output === null ? null : JSON.stringify(output)}
        outputLabel={t("runs.result.heading")}
        contract={null}
        empty={t("ops.run.resultNone")}
        fieldTitles={schemaFieldTitles(outputSchema, locale)}
      />
      <RunStepsDisclosure
        summary={summary ? t(summary.key, summary.values) : t("runs.detail.noSteps")}
        defaultOpen={stepsOpenByDefault(steps)}
      >
        <RunStepChain
          steps={steps}
          connectorNames={new Map()}
          kindOf={(item) =>
            item.kind === "model"
              ? "workflow.kind.askAi"
              : item.kind === "transform"
                ? "workflow.kind.transform"
                : "workflow.kind.request"
          }
          roleOf={(item) =>
            item.kind === "model"
              ? "agent"
              : item.kind === "transform"
                ? "compute"
                : item.request_meta
                  ? (item.request_meta as { extras: { effect_kind: "read" | "write" } }).extras
                      .effect_kind
                  : "read"
          }
          onOpen={() => undefined}
        />
      </RunStepsDisclosure>
    </div>
  );
}

const weatherSteps = [
  step(0, "transform", "succeeded", 9),
  step(1, "request", "succeeded", 128, "read"),
  step(2, "transform", "succeeded", 19),
];

const meta = {
  title: "Features/Runs/RunPage",
  component: RunPageView,
  decorators: [withI18n],
  tags: ["visual"],
  args: {
    workflow: "Berlin Wetter nach Tag",
    state: "done",
    duration: "156 ms",
    trigger: "Mike Bild",
    output: RESULT_SAMPLES.record.data,
    steps: weatherSteps,
  },
} satisfies Meta<typeof RunPageView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SuccessRecord: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Berlin Wetter nach Tag")).toBeVisible();
    await expect(canvas.getByText("Leichter Regen")).toBeVisible();
    await expect(canvas.getByText(/^6,1\s°C$/)).toBeVisible();
    await expect(canvas.getByText("3 Schritte · alle fertig")).toBeVisible();
    await expect(canvas.queryByTestId("run-detail-step-0")).toBeNull();
    await userEvent.click(canvas.getByTestId("run-detail-steps-toggle"));
    await expect(canvas.getByTestId("run-detail-step-1")).toHaveTextContent("Liest nur");
    await expect(canvas.queryByText(/step_1/)).toBeNull();
  },
};

export const SuccessRecordWithTitles: Story = {
  args: { outputSchema: RECORD_OUTPUT_SCHEMA },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("H\u00f6chsttemperatur")).toBeVisible();
    await expect(canvas.getByText("Regenrisiko")).toBeVisible();
    await expect(canvas.getByTestId("story-meta")).toHaveTextContent("07.12.2026, 11:36");
  },
};

export const SuccessRecordEnglish: Story = {
  globals: { locale: "en" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/^6\.1\s°C$/)).toBeVisible();
    await expect(canvas.getByText("3 steps · all done")).toBeVisible();
  },
};

export const SuccessTable: Story = {
  args: {
    workflow: "Meine offenen Jira-Tickets",
    duration: "1,2 s",
    trigger: "Zeitplan",
    output: RESULT_SAMPLES.table.data.slice(0, 12),
    steps: [step(0, "request", "succeeded", 1100, "read"), step(1, "transform", "succeeded", 12)],
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(/^Liste · 12 Eintr/)).toBeVisible();
  },
};

export const SuccessSeries: Story = {
  args: {
    workflow: "Umsatz pro Monat",
    output: RESULT_SAMPLES.series.data,
    steps: [step(0, "request", "succeeded", 2100, "read")],
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("figure")).toBeVisible();
  },
};

export const SuccessText: Story = {
  args: {
    workflow: "Woche zusammenfassen",
    output: "Drei Kundenanfragen offen. Rechnung an Meyer GmbH bezahlt.",
    steps: [step(0, "request", "succeeded", 1900, "read"), step(1, "model", "succeeded", 6800)],
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(/Drei Kundenanfragen/)).toBeVisible();
  },
};

export const SuccessFile: Story = {
  args: {
    workflow: "Rechnungen exportieren",
    output: RESULT_SAMPLES.file,
    steps: [step(0, "request", "succeeded", 2200, "read"), step(1, "transform", "succeeded", 900)],
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("link", { name: /export\.zip/ })).toBeVisible();
  },
};

export const FailedWithFixInChat: Story = {
  args: {
    workflow: "Meine offenen Jira-Tickets",
    state: "failed",
    duration: "0,4 s",
    trigger: "Zeitplan",
    output: null,
    steps: [step(0, "request", "failed", 400, "read"), step(1, "transform", "skipped", null)],
    failure: {
      title: "Fehlgeschlagen",
      body: "Jira hat die Anmeldung abgelehnt.",
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("button", { name: "Im Chat beheben" })).toBeVisible();
    await expect(canvas.getByText("1 von 2 Schritten fehlgeschlagen")).toBeVisible();
    await expect(canvas.getByTestId("run-detail-step-0")).toHaveTextContent(
      translate("de", "runs.flow.failedStep"),
    );
    await expect(canvas.getByTestId("run-detail-step-1")).toHaveTextContent(
      translate("de", "runs.flow.skipped"),
    );
  },
};
