import type { Translate, TranslationKey } from "@/lib/i18n";

export function changeFieldLabel(field: string, t: Translate): string {
  if (field === "name" || field === "display_name" || field === "title")
    return t("audit.meta.name");
  if (field === "workflow_approvals") return t("approvalPolicy.label");
  if (field === "status") return t("audit.meta.status");
  if (field === "enabled") return t("audit.timeline.enabledField");
  if (field === "filename") return t("audit.timeline.fileNameField");
  return t("audit.timeline.otherField");
}
export function changedFieldsDescription(fields: readonly string[], t: Translate): string {
  return fields.map((field) => changeFieldLabel(field, t)).join(", ");
}
export function auditChangeValue(
  field: string,
  value: string | number | boolean | null,
  resourceType: string,
  t: Translate,
): string {
  if (value === null) return t("audit.timeline.emptyValue");
  if (field === "status" && resourceType === "knowledge_source" && typeof value === "string") {
    const statuses: Record<string, TranslationKey> = {
      active: "audit.timeline.knowledgeStatus.active",
      inactive: "audit.timeline.knowledgeStatus.inactive",
      processing: "audit.timeline.knowledgeStatus.processing",
      error: "audit.timeline.knowledgeStatus.error",
    };
    const key = statuses[value];
    if (key) return `${t(key)} (${value})`;
  }
  return String(value);
}
