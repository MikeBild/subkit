export interface EndpointStep {
  readonly method?: unknown;
  readonly path?: unknown;
  readonly url?: unknown;
  readonly headers?: unknown;
}

export function versionHeaders(headers: unknown): Record<string, string> {
  if (!headers || typeof headers !== "object" || Array.isArray(headers)) return {};
  return Object.fromEntries(
    Object.entries(headers)
      .filter(
        (entry): entry is [string, string] =>
          /version/i.test(entry[0]) && typeof entry[1] === "string",
      )
      .map(([name, value]): [string, string] => [name.toLowerCase(), value])
      .sort(([a], [b]) => a.localeCompare(b)),
  );
}

export function endpointKey(step: EndpointStep): string {
  const method = typeof step.method === "string" ? step.method.toUpperCase() : "GET";
  const target =
    typeof step.path === "string" ? step.path : typeof step.url === "string" ? step.url : "/";
  const versions = Object.entries(versionHeaders(step.headers)).map(
    ([name, value]) => `${name}: ${value}`,
  );
  return [`${method} ${target.split("?", 1)[0]}`, ...versions].join(" · ");
}
