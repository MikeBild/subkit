import type { components } from "@cli-core/engine-api/openapi";
import { latenessText } from "@shared/schedule-lateness.ts";
import type { Locale, TranslationKey } from "@/lib/i18n";

type LateRun = Pick<
  components["schemas"]["Execution"],
  "schedule_occurrence" | "started_at" | "created_at"
>;
type Translate = (key: TranslationKey, values?: Record<string, string | number>) => string;

export function lateRunSentence(run: LateRun, t: Translate, locale: Locale): string | null {
  const occurrence = run.schedule_occurrence;
  if (occurrence?.state !== "ran_late") return null;
  const late = latenessText(
    occurrence.planned_at,
    run.started_at ?? run.created_at,
    locale === "de" ? "de" : "en",
  );
  const lead = t(
    occurrence.reason_code === "computer_asleep" ? "runs.late.asleep" : "runs.late.generic",
    { late },
  );
  if (occurrence.skipped_count === 0) return lead;
  const merged = t(
    occurrence.skipped_count === 1 ? "runs.late.merged.one" : "runs.late.merged.other",
    { count: occurrence.skipped_count },
  );
  return `${lead} ${merged}`;
}
