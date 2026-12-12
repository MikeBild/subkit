import type { Translate, TranslationKey } from "@/lib/i18n";

const OUTCOMES: Readonly<Record<string, TranslationKey>> = {
  "review:preview_passed": "reviewWorkflow.check.previewPassed",
  "review:schema_checked": "reviewWorkflow.check.schemaChecked",
  "review:preview_unavailable": "reviewWorkflow.check.previewUnavailable",
};

const READS = new Set(["GET", "HEAD", "OPTIONS"]);
const WRITES = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function readableName(id: string): string {
  const words = id.replace(/[_-]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function reviewCheckLabel(check: string, t: Translate): string {
  const outcome = OUTCOMES[check];
  if (outcome) return t(outcome);
  const [id, action] = check.split(" · ");
  if (!id) return check;
  const name = readableName(id);
  const method = action?.toUpperCase() ?? "";
  if (READS.has(method)) return t("reviewWorkflow.check.stepReads", { name });
  if (WRITES.has(method)) return t("reviewWorkflow.check.stepWrites", { name });
  return t("reviewWorkflow.check.step", { name });
}
