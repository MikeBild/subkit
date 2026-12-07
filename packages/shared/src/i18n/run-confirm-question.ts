export function runConfirmQuestion(name: string | null, locale: "de" | "en" | undefined): string {
  if (locale === "de")
    return name
      ? `Möchtest du „${name}“ jetzt ausführen?`
      : "Möchtest du den Workflow jetzt ausführen?";
  return name ? `Run “${name}” now?` : "Run the workflow now?";
}
