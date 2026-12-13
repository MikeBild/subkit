const RETIRED_PROBE_PATHS = [
  { slug: "jira", from: "/rest/api/3/myself", to: "/myself" },
  { slug: "salesforce", from: "/services/data", to: "/sobjects" },
];

export const PROBE_PATH_TEMPLATE_SLUGS = RETIRED_PROBE_PATHS.map(({ slug }) => slug);

export type ProbePathRewrite =
  | { changed: false }
  | { changed: true; config: Record<string, unknown> };

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown> | null)
    : null;
}

export function rewriteRetiredProbePath(
  templateSlug: string | null,
  config: unknown,
): ProbePathRewrite {
  const retired = RETIRED_PROBE_PATHS.find(({ slug }) => slug === templateSlug);
  const current = record(config);
  const probe = record(current?.probe_endpoint);
  if (!retired || !current || !probe || probe.path !== retired.from) return { changed: false };
  return {
    changed: true,
    config: { ...current, probe_endpoint: { ...probe, path: retired.to } },
  };
}
