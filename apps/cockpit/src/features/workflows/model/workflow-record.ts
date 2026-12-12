type RecordValue = Record<string, unknown>;

export function recordText(record: RecordValue, key: string): string | null {
  const value = record[key];
  return typeof value === "string" && value ? value : null;
}

export function workflowSummary(record: RecordValue) {
  return {
    lifecycle: recordText(record, "lifecycle"),
    current_version_id: recordText(record, "current_version_id"),
    draft_version_id: recordText(record, "draft_version_id"),
    current_version: typeof record.current_version === "number" ? record.current_version : null,
    webhooks_active: typeof record.webhooks_active === "number" ? record.webhooks_active : 0,
    invalid: record.invalid === true,
  };
}

export function workflowStepRecords(record: RecordValue): RecordValue[] {
  return Array.isArray(record.steps)
    ? record.steps.filter((step): step is RecordValue => Boolean(step) && typeof step === "object")
    : [];
}

export function workflowDefinition(record: RecordValue): RecordValue | null {
  return record.definition && typeof record.definition === "object"
    ? (record.definition as RecordValue)
    : null;
}
