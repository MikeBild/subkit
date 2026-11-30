const PROBE_REQUEST =
  /^(?:(?:please|bitte|dann)\s+)*(?:(?:kannst du (?:das )?(?:ausführen|testen)|can you (?:run|test) (?:this|it))\s*[?:]\s*)?(curl|(?:probiere?|teste|prüfe|try|test|probe)(?:\s+(?:das|es|mal|this|it|out|bitte))*)\s*:?\s+(https?:\/\/[^\s<>"'`|;&]+(?:&[^\s<>"'`|;&]+)*)$/iu;

export function explicitProbeRequest(message: string | null | undefined) {
  const match = PROBE_REQUEST.exec(message?.trim() ?? "");
  if (!match?.[2] || !URL.canParse(match[2])) return null;
  const url = new URL(match[2]);
  if (url.username || url.password || url.hash) return null;
  return { url, httpGet: match[1]?.toLowerCase() === "curl" };
}
