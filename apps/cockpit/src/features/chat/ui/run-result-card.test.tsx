import { expect, test } from "bun:test";
import { UiProvider } from "@ui/lib/ui-context";
import { renderToStaticMarkup } from "react-dom/server";
import { type Locale, translate, translatePlural } from "@/lib/i18n";
import { I18nContext, type I18nValue } from "@/lib/i18n-context";
import { liveRunExecutionId } from "@/lib/tool-presentation";
import { ChatPreviewResultView, ChatRunResultView } from "./run-result-card";

function wrap(locale: Locale, node: React.ReactNode): string {
  const i18n = {
    locale,
    preference: locale,
    setPreference() {},
    t: (key, values) => translate(locale, key, values),
    tn: (key, count, values) => translatePlural(locale, key, count, values),
    dateTime: (date) => String(date),
  } as I18nValue;
  return renderToStaticMarkup(
    <UiProvider lang={locale}>
      <I18nContext.Provider value={i18n}>{node}</I18nContext.Provider>
    </UiProvider>,
  );
}

function render(locale: Locale, detail: unknown, output: string | null = null): string {
  return wrap(
    locale,
    <ChatRunResultView
      executionId="run-7"
      detail={detail}
      output={output}
      testId="t"
      timeZone="Europe/Berlin"
    />,
  );
}

const detail = {
  status: "succeeded",
  workflow_name: "Berlin Wetter nach Tag",
  started_at: "2026-03-02T08:00:00.000Z",
  finished_at: "2026-03-02T08:00:02.000Z",
  outcome: { steps: { succeeded: 1, total: 1 } },
  record_links: [
    {
      label: "ENG-12",
      url: "https://linear.app/acme/issue/ENG-12",
      connector: "linear",
      connector_name: "Linear",
      step_key: "create",
    },
  ],
};

const weather = JSON.stringify({
  datum: "2026-12-08",
  wetterlage: "Leichter Regen",
  tiefsttemperatur_c: 0.7,
  hoechsttemperatur_c: 6.1,
  maximale_niederschlagswahrscheinlichkeit_prozent: 100,
});

test("a live chat run shows the compact result card with the source system button", () => {
  const de = render("de", detail);
  expect(de).toContain(translate("de", "runs.result.recordsLine.one", { systems: "Linear" }));
  expect(de).toContain("In Linear ansehen");
  expect(de).toContain('href="https://linear.app/acme/issue/ENG-12"');
  expect(render("en", detail)).toContain("View in Linear");
});

test("a chat run whose output is one object shows labelled stat tiles without record links", () => {
  const de = render("de", { ...detail, record_links: [] }, weather);
  expect(de).not.toBe("");
  expect(de).toContain("Berlin Wetter nach Tag");
  expect(de).toContain("Leichter Regen");
  expect(de).toContain("Hoechsttemperatur");
  expect(de).toMatch(/6,1\s°C/);
  expect(de).toMatch(/100\s%/);
  expect(de).not.toContain("hoechsttemperatur_c");
  expect(de).toContain(translate("de", "chat.liveTest.openRun"));
  expect(de).toContain('href="/cockpit/runs/run-7"');
  const en = render("en", { ...detail, record_links: [] }, weather);
  expect(en).toMatch(/6\.1\s°C/);
  expect(en).toContain("Result");
});

test("a chat run without output or links still names its outcome and links the run", () => {
  const html = render("de", { ...detail, record_links: [] });
  expect(html).toContain(translate("de", "chat.liveTest.openRun"));
  expect(html).toContain("Berlin Wetter nach Tag");
});

test("the test-run preview shows its output through the same result surface", () => {
  const html = wrap(
    "de",
    <ChatPreviewResultView output={JSON.parse(weather)} executionId="run-8" testId="p" />,
  );
  expect(html).toContain(translate("de", "runs.result.preview"));
  expect(html).toContain(translate("de", "runs.result.previewLine"));
  expect(html).toMatch(/6,1\s°C/);
  expect(html).toContain('href="/cockpit/runs/run-8"');
});

test("only a live workflow run hands its execution to the card", () => {
  expect(liveRunExecutionId({ ok: true, data: { execution_id: "run-7" } })).toBe("run-7");
  expect(liveRunExecutionId({ data: { execution_id: "run-7", hold_writes: true } })).toBeNull();
  expect(liveRunExecutionId({ ok: false, error: "permission_denied" })).toBeNull();
});

test("a chat run names its environment next to the duration", () => {
  const de = render("de", { ...detail, record_links: [], execution_environment: "prod" });
  expect(de).toContain(translate("de", "authority.production"));
  const en = render("en", { ...detail, record_links: [], execution_environment: "dev" });
  expect(en).toContain(translate("en", "authority.development"));
});

test("a failed chat run offers to fix it in the chat; a successful one does not", () => {
  const failed = { ...detail, status: "failed", record_links: [] };
  const withFix = wrap(
    "de",
    <ChatRunResultView
      executionId="run-7"
      detail={failed}
      testId="t"
      timeZone="UTC"
      onFix={() => undefined}
    />,
  );
  expect(withFix).toContain('data-testid="t-fix"');
  expect(withFix).toContain(translate("de", "remedy.chat"));
  const succeeded = wrap(
    "de",
    <ChatRunResultView
      executionId="run-7"
      detail={detail}
      testId="t"
      timeZone="UTC"
      onFix={() => undefined}
    />,
  );
  expect(succeeded).not.toContain('data-testid="t-fix"');
  expect(render("de", failed)).not.toContain('data-testid="t-fix"');
});

test("the chat run start reads as date and minute in the display zone with the full time as title", () => {
  const de = render("de", { ...detail, started_at: "2026-12-07T10:36:02.000Z" });
  expect(de).toContain(">07.12.2026, 11:36</time>");
  expect(de).not.toContain(">2026-12-07T10:36:02.000Z<");
  expect(de).toMatch(/title="Montag, 7\. Dezember 2026 um 11:36:02 [^"]+"/);
});

test("a chat run labels its fields with the titles its output schema declares", () => {
  const high = `H${String.fromCodePoint(0xf6)}chsttemperatur`;
  const html = wrap(
    "de",
    <ChatRunResultView
      executionId="run-7"
      detail={{ ...detail, record_links: [] }}
      output={weather}
      testId="t"
      timeZone="UTC"
      fieldTitles={{ hoechsttemperatur_c: high }}
    />,
  );
  expect(html).toContain(high);
  expect(html).not.toContain(">Hoechsttemperatur<");
});
