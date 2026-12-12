import { getDriverFetch } from "../drivers/fetch-seam.ts";
import { assertEgressAllowed } from "../egress-guard.ts";
import type { ConnectorTemplate } from "../templates.ts";
import {
  type DiscoveredEndpoint,
  DiscoveryError,
  type DiscoveryResult,
  type DiscoveryStrategy,
  type DiscoveryStrategyOptions,
  type DiscoveryWarning,
} from "./types.ts";

const PROBE_TIMEOUT_MS = 10_000;

type DocumentedEndpoint = ConnectorTemplate["documented_endpoints"][number];

function toEndpoint(doc: DocumentedEndpoint): DiscoveredEndpoint {
  return {
    method: doc.method,
    path: doc.path,
    summary: doc.summary,
    description: [doc.summary, doc.output_text_instructions].filter(Boolean).join("\n"),
    operation_id: null,
    scopes: [],
    params: doc.params.map((p) => ({ name: p.name, in: p.in, required: p.required, type: p.type })),
    request_body_schema: doc.request_body_schema ?? null,
    request_content_type: doc.request_body_schema ? "application/json" : null,
    response_schemas: doc.response_schemas ?? {},
    pagination_hint: null,
    deprecated: false,
  };
}

function probeUrl(template: ConnectorTemplate, doc: DocumentedEndpoint): string | null {
  if (!template.base_url || doc.method !== "GET") return null;
  const url = new URL(doc.path, `${template.base_url.replace(/\/+$/, "")}/`);
  for (const [key, value] of Object.entries(doc.example_query)) url.searchParams.set(key, value);
  return url.toString();
}

async function probeDocumentedEndpoint(
  url: string,
  opts: DiscoveryStrategyOptions,
): Promise<DiscoveryWarning | null> {
  assertEgressAllowed(url, {});
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  if (opts.signal) {
    if (opts.signal.aborted) controller.abort();
    else opts.signal.addEventListener("abort", () => controller.abort(), { once: true });
  }
  try {
    const res = await getDriverFetch()(url, {
      method: "GET",
      headers: { accept: "application/json", ...(opts.headers ?? {}) },
      redirect: "error",
      signal: controller.signal,
    });
    await res.body?.cancel();
    if (res.status === 401 || res.status === 403) {
      throw new DiscoveryError(
        `http_${res.status}`,
        `documented endpoint answered ${res.status}; credentials are required`,
      );
    }
    if (res.status < 200 || res.status >= 300) {
      return {
        code: "template_documented:probe_unexpected_status",
        message: `documented endpoint probe answered ${res.status}; using the template's documented endpoints unchanged`,
      };
    }
    return null;
  } catch (err) {
    if (err instanceof DiscoveryError) throw err;
    return {
      code: "template_documented:probe_failed",
      message: `documented endpoint probe failed (${err instanceof Error ? err.message : String(err)}); using the template's documented endpoints unchanged`,
    };
  } finally {
    clearTimeout(timer);
  }
}

export function templateDocumentedStrategy(template: ConnectorTemplate): DiscoveryStrategy {
  return {
    name: "template-documented",
    canHandle: () => template.documented_endpoints.length > 0,
    async fetch(url: string, opts: DiscoveryStrategyOptions): Promise<DiscoveryResult> {
      const first = template.documented_endpoints[0];
      const target = first ? probeUrl(template, first) : null;
      const warning = target ? await probeDocumentedEndpoint(target, opts) : null;
      return {
        source_url: template.base_url ?? url,
        fetched_at: new Date().toISOString(),
        strategy: "template-documented",
        spec_version: null,
        title: template.name,
        servers: template.base_url ? [template.base_url] : [],
        auth_schemes: [],
        endpoints: template.documented_endpoints.map(toEndpoint),
        warnings: warning ? [warning] : [],
      };
    },
  };
}
