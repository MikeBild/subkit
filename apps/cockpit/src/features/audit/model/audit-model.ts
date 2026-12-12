export function auditQuery(
  search: string,
  linkParams: Record<string, string>,
  scopeParams: Record<string, string>,
): Record<string, string> {
  const params = new URLSearchParams(search);
  const extra: Record<string, string> = {};
  for (const key of [
    "result",
    "correlation_id",
    "workflow_id",
    "execution_id",
    "conversation_id",
    "task_id",
  ]) {
    const v = params.get(key);
    if (v) extra[key] = v;
  }
  return { ...scopeParams, ...linkParams, ...extra };
}

export function highlightedEntry(search: string): string | null {
  const v = new URLSearchParams(search).get("entry");
  return v && /^[0-9a-zA-Z-]{8,64}$/.test(v) ? v : null;
}
