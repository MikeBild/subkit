import { ApiError } from "@/api/transport";
import { causeClassKey } from "@/lib/cause-class";
import { engineSentenceKey } from "@/lib/engine-sentence";
import { failureFacts } from "@/lib/failure-remedy";
import type { Translate, TranslationKey } from "@/lib/i18n";
import { modelFailureCause, modelFailureText } from "@/lib/model-failure";
import { reportsFault } from "@/lib/remedy";

export interface ErrorTechnicalRow {
  key: "code" | "message" | "http" | "request" | "time";
  value: string;
}

const ROW_LABEL: Record<ErrorTechnicalRow["key"], TranslationKey> = {
  code: "error.code",
  message: "error.message",
  http: "error.http",
  request: "error.request",
  time: "error.time",
};

const MISSING = "–";

export function errorTechnicalRows(error: unknown, at: Date): ErrorTechnicalRow[] {
  const api = error instanceof ApiError ? error : null;
  const named = error instanceof Error && !api ? error.name : null;
  const message = api?.message.trim() ?? "";
  const refusal =
    message && !/^Request failed \(\d+\)$/.test(message)
      ? [{ key: "message" as const, value: message }]
      : [];
  return [
    { key: "code", value: api?.code ?? named ?? MISSING },
    ...refusal,
    { key: "http", value: api && api.status > 0 ? String(api.status) : MISSING },
    { key: "request", value: api?.traceId ?? MISSING },
    { key: "time", value: at.toISOString() },
  ];
}

export function labelledTechnicalRows(error: unknown, at: Date, t: Translate): [string, string][] {
  const rows = errorTechnicalRows(error, at).map((row): [string, string] => [
    t(ROW_LABEL[row.key]),
    row.value,
  ]);
  const cause = failureFacts(error).causeClass;
  if (!cause) return rows;
  const key = causeClassKey(cause);
  return [[t("error.cause"), key ? t(key) : cause], ...rows];
}

export function errorReportable(error: unknown): boolean {
  return reportsFault(failureFacts(error).code);
}

export function technicalKind(error: unknown): string {
  return errorTechnicalRows(error, new Date(0))[0]?.value ?? MISSING;
}

function errorDetails(error: unknown): Record<string, unknown> {
  const details =
    typeof error === "object" && error !== null && "details" in error ? error.details : null;
  return typeof details === "object" && details !== null
    ? (details as Record<string, unknown>)
    : {};
}

export function errorSentence(
  error: unknown,
  t: Translate,
  formatTime: (iso: string) => string = (iso) => iso,
): string | null {
  if (error === undefined || error === null) return null;
  const facts = failureFacts(error);
  const details = errorDetails(error);
  const model = modelFailureCause(facts.code, details.kind, details.retry_at, {
    timeout_ms: details.timeout_ms,
    phase: details.phase,
  });
  if (model) {
    const text = modelFailureText(model, t, formatTime);
    return `${text.sentence} ${text.next}`;
  }
  const key = engineSentenceKey({ code: facts.code, cause_class: facts.causeClass });
  return key ? t(key) : null;
}
