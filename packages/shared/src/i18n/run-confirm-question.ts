export function runConfirmQuestion(name: string | null, locale: "de" | "en" | undefined): string {
  if (locale === "de")
    return name
      ? `Möchtest du „${name}“ jetzt ausführen?`
      : "Möchtest du den Workflow jetzt ausführen?";
  return name ? `Run “${name}” now?` : "Run the workflow now?";
}

export function runConfirmSummary(
  name: string,
  environment: string,
  locale: "de" | "en" | undefined,
  preview?: string | null,
): string {
  if (locale === "de")
    return `Run von „${name}“ ${environment === "prod" ? "im Echtbetrieb" : "im Test"}`;
  return `Run workflow "${name}" in ${environment}${preview ? ` · last preview: ${preview.slice(0, 80)}` : ""}`;
}
