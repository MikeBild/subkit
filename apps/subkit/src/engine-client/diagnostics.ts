import {
  DIAGNOSTICS_LOG_STREAM_PATH,
  DIAGNOSTICS_LOG_TAIL_PATH,
} from "@cli-core/diagnostics-paths.ts";
import type { components } from "@cli-core/engine-api/openapi.d.ts";
import { isEngineError, TransportError } from "@cli-core/errors.ts";
import { LLM_SETUP_STATUSES } from "@shared/llm-providers.ts";
import type { EngineClient } from "../engine-client.ts";
import type { ApiQuery } from "./http.ts";

type Schemas = components["schemas"];

export type DiagnosticsRuntime = Schemas["DiagnosticsRuntime"];

export type EngineErrorEntry = Schemas["ErrorRingEntry"];
export type SetupValidationIssue = Schemas["DiagnosticsSetupIssue"];
export type SetupValidationValue = Schemas["DiagnosticsSetupValue"];
export type SetupValidationSection = Schemas["DiagnosticsSetupSection"];
export type SetupValidationResponse = Schemas["DiagnosticsSetupResponse"];
export type AuditLogQuery = ApiQuery<"/v1/audit-log", "get">;
export type AuditEntry = Schemas["AuditEntry"];

export type StatusSummary = Schemas["StatusSummary"];

type CheckState = "pass" | "fail" | "unknown";

function checkState(value: unknown): CheckState {
  return value === "pass" || value === "fail" ? value : "unknown";
}

export interface EngineReadiness {
  status: "ready" | "not_ready";
  service: "subkit";
  llm?: Schemas["ReadyResponse"]["llm"];
  checks: { lifecycle: CheckState; database: CheckState; schema: "pass" | "drift" | "unknown" };
  failing: string[];
}

export function readinessOf(raw: unknown): EngineReadiness {
  const body = (raw && typeof raw === "object" ? raw : {}) as {
    status?: unknown;
    llm?: unknown;
    checks?: { lifecycle?: unknown; database?: unknown; schema?: unknown };
    failing?: unknown;
  };
  const schema = body.checks?.schema;
  const llm = LLM_SETUP_STATUSES.find((status) => status === body.llm);
  return {
    status: body.status === "ready" || body.status === "ok" ? "ready" : "not_ready",
    service: "subkit",
    ...(llm ? { llm } : {}),
    checks: {
      lifecycle: checkState(body.checks?.lifecycle),
      database: checkState(body.checks?.database),
      schema: schema === "pass" || schema === "drift" ? schema : "unknown",
    },
    failing: Array.isArray(body.failing)
      ? body.failing.filter((name): name is string => typeof name === "string")
      : [],
  };
}

export const diagnosticsMethods = {
  async hasInstallBundle(this: EngineClient): Promise<boolean> {
    const res = await this.fetchImpl(`${this.base}/install/SHA256SUMS.sig`, {
      method: "HEAD",
      signal: AbortSignal.timeout(5000),
    });
    return res.ok;
  },

  async health(this: EngineClient): Promise<{
    status: "ok";
    service: "subkit";
    version: string;
  }> {
    const body = (await this.api.GET("/health")).data as { status?: string; version?: unknown };
    if (typeof body.version === "string") {
      return { status: "ok", service: "subkit", version: body.version };
    }
    const descriptor = await this.api
      .GET("/.well-known/service-descriptor.json")
      .then(({ data }) => data as { version?: unknown })
      .catch(() => null);
    return {
      status: "ok",
      service: "subkit",
      version: typeof descriptor?.version === "string" ? descriptor.version : "unknown",
    };
  },

  async ready(this: EngineClient): Promise<EngineReadiness> {
    const body = await this.api.GET("/ready").then(
      ({ data }) => data as unknown,
      (error: unknown) => {
        if (isEngineError(error) && error.status === 503) return error.body;
        throw error;
      },
    );
    return readinessOf(body);
  },

  async diagnosticsVersion(this: EngineClient): Promise<Schemas["DiagnosticsVersionResponse"]> {
    const { data } = await this.api.GET("/v1/diagnostics/version");
    return data as Schemas["DiagnosticsVersionResponse"];
  },

  async integrationsHealth(
    this: EngineClient,
  ): Promise<Schemas["DiagnosticsIntegrationsResponse"]> {
    const { data } = await this.api.GET("/v1/diagnostics/integrations");
    return data as Schemas["DiagnosticsIntegrationsResponse"];
  },

  async driftReport(this: EngineClient): Promise<Schemas["DriftReport"]> {
    const { data } = await this.api.GET("/v1/diagnostics/drift");
    return data as Schemas["DriftReport"];
  },

  logsTailWindow(
    this: EngineClient,
    opts: {
      since_ms?: number;
      limit?: number;
      module?: string;
      action?: string;
      level?: string;
    },
  ): Promise<Schemas["LogTailResponse"]> {
    const params = new URLSearchParams();
    if (typeof opts.since_ms === "number") params.set("since", String(opts.since_ms));
    if (typeof opts.limit === "number") params.set("limit", String(opts.limit));
    if (opts.module) params.set("module", opts.module);
    if (opts.action) params.set("action", opts.action);
    if (opts.level) params.set("level", opts.level);
    const qs = params.toString();
    return this.request("GET", `${DIAGNOSTICS_LOG_TAIL_PATH}${qs ? `?${qs}` : ""}`);
  },

  async openLogsTailStream(
    this: EngineClient,
    opts: {
      since_ms?: number;
      module?: string;
      action?: string;
      level?: string;
    },
    signal: AbortSignal,
  ): Promise<Response> {
    const params = new URLSearchParams();
    if (typeof opts.since_ms === "number") params.set("since", String(opts.since_ms));
    if (opts.module) params.set("module", opts.module);
    if (opts.action) params.set("action", opts.action);
    if (opts.level) params.set("level", opts.level);
    const qs = params.toString();
    try {
      return await this.fetchImpl(
        `${this.base}${DIAGNOSTICS_LOG_STREAM_PATH}${qs ? `?${qs}` : ""}`,
        {
          headers: this.headers({ accept: "text/event-stream" }),
          signal,
        },
      );
    } catch (err) {
      throw new TransportError(
        `logs stream connect failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  },

  async statusSummary(this: EngineClient): Promise<Schemas["StatusSummary"]> {
    const { data } = await this.api.GET("/v1/status");
    return data as Schemas["StatusSummary"];
  },

  async tailAuditLog(
    this: EngineClient,
    query: Pick<AuditLogQuery, "actor_id" | "action" | "limit"> = {},
  ): Promise<Schemas["AuditLogListResponse"]> {
    const { data } = await this.api.GET("/v1/audit-log", { params: { query } });
    return data as Schemas["AuditLogListResponse"];
  },

  async tailEngineErrors(
    this: EngineClient,
    query: ApiQuery<"/v1/diagnostics/errors", "get"> = {},
  ): Promise<Schemas["DiagnosticsErrorListResponse"]> {
    const { data } = await this.api.GET("/v1/diagnostics/errors", { params: { query } });
    return data as Schemas["DiagnosticsErrorListResponse"];
  },

  async setupValidation(this: EngineClient): Promise<SetupValidationResponse> {
    const { data } = await this.api.GET("/v1/diagnostics/setup");
    return data as SetupValidationResponse;
  },

  async diagnosticsRuntime(this: EngineClient): Promise<DiagnosticsRuntime> {
    const { data } = await this.api.GET("/v1/diagnostics/runtime");
    return data as DiagnosticsRuntime;
  },

  async getDiagnosticsLlm(this: EngineClient): Promise<Schemas["DiagnosticsLlmStatus"]> {
    const { data } = await this.api.GET("/v1/diagnostics/llm");
    return data as Schemas["DiagnosticsLlmStatus"];
  },

  async queryAuditLog(
    this: EngineClient,
    query: AuditLogQuery = {},
  ): Promise<Schemas["AuditLogListResponse"]> {
    const { data } = await this.api.GET("/v1/audit-log", { params: { query } });
    return data as Schemas["AuditLogListResponse"];
  },
  async getAuditEvent(this: EngineClient, id: string): Promise<AuditEntry> {
    const { data } = await this.api.GET("/v1/audit-log/{id}", { params: { path: { id } } });
    return data as AuditEntry;
  },
  exportAuditLog(
    this: EngineClient,
    query: Record<string, string | number | undefined> = {},
  ): Promise<Response> {
    return this.stream("/v1/audit-log/export.ndjson", query);
  },
};
