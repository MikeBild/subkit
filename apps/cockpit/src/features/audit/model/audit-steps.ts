export interface NamedStep {
  readonly id?: string | undefined;
  readonly label: string;
}

export interface AuditStepLabel {
  readonly key: string;
  readonly label: string;
}

export function auditStepLabels(
  keys: readonly string[],
  named: readonly NamedStep[],
): AuditStepLabel[] {
  const labels = new Map(
    named.flatMap((step) => (step.id && step.label.trim() ? [[step.id, step.label] as const] : [])),
  );
  return keys.map((key) => ({ key, label: labels.get(key) ?? key }));
}
