import { App } from "@modelcontextprotocol/ext-apps";
import { createRoot } from "react-dom/client";
import { RunResultCard, runRecordLinks, runStepTally } from "@/features/runs";
import { formatDateTime, type Locale, translate, translatePlural } from "@/lib/i18n";
import { I18nContext, type I18nValue } from "@/lib/i18n-context";
import { statusLabel } from "@/lib/status-label";
import "./index.css";

const app = new App({ name: "SubKit", version: "1.0.0" });
const root = createRoot(document.getElementById("result")!);
let locale: Locale = "en";
let result: Record<string, unknown> | undefined;
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function render() {
  if (!result || !record(result.execution)) return;
  const execution = result.execution;
  const i18n: I18nValue = {
    preference: "auto",
    locale,
    setPreference() {},
    t: (key, values) => translate(locale, key, values),
    tn: (key, count, values) => translatePlural(locale, key, count, values),
    dateTime: (date) => formatDateTime(locale, date),
  };
  const tally = runStepTally(result);
  root.render(
    <I18nContext.Provider value={i18n}>
      <RunResultCard
        title={statusLabel(
          i18n.t,
          typeof execution.status === "string" ? execution.status : "unknown",
        )}
        facts={
          tally
            ? [
                {
                  label: i18n.t("runs.result.steps"),
                  value: i18n.t("runs.result.stepsValue", tally),
                },
              ]
            : []
        }
        links={runRecordLinks(execution)}
        details={
          typeof execution.finished_at === "string" ? (
            <p>
              {i18n.t("runs.detail.finished")} · {i18n.dateTime(execution.finished_at)}
            </p>
          ) : undefined
        }
      />
    </I18nContext.Provider>,
  );
}

app.onhostcontextchanged = (context) => {
  if (context.locale) locale = context.locale.toLowerCase().startsWith("de") ? "de" : "en";
  if (context.theme) document.documentElement.classList.toggle("dark", context.theme === "dark");
  document.documentElement.lang = locale;
  render();
};
app.ontoolresult = (message) => {
  let data: unknown = message.structuredContent;
  if (!record(data)) {
    const text = message.content?.find((part) => part.type === "text");
    if (text?.type !== "text") return;
    try {
      data = JSON.parse(text.text);
    } catch {
      return;
    }
  }
  if (record(data)) result = record(data.data) ? data.data : data;
  render();
};
void app.connect().then(() => app.onhostcontextchanged?.(app.getHostContext() ?? {}));
