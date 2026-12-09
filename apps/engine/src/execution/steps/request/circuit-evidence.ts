import {
  isAvailabilityFailure,
  isAvailabilityFailureFromError,
} from "../../../connectors/availability.ts";
import type { StepResult } from "../../types.ts";
import { RequestError } from "./errors.ts";

export type ConnectorEvidence = "answered" | "unavailable" | "none";

export function evidenceFromStatus(status: number): ConnectorEvidence {
  return isAvailabilityFailure({ status }) ? "unavailable" : "answered";
}

export function evidenceFromThrow(err: unknown): ConnectorEvidence {
  return isAvailabilityFailureFromError(err) ? "unavailable" : "none";
}

export function requestFailureEvidence(err: unknown, step_timed_out: boolean): ConnectorEvidence {
  if (!(err instanceof RequestError)) return evidenceFromThrow(err);
  if (requestRateLimit(err)) return "unavailable";
  if (typeof err.status === "number") return evidenceFromStatus(err.status);
  switch (err.cause_kind) {
    case "http_5xx":
    case "http_429":
    case "upstream_rate_limited":
    case "connection":
    case "timeout":
      return "unavailable";
    case "http_4xx":
    case "filter_fail":
      return "answered";
    case "abort":
      return step_timed_out ? "unavailable" : "none";
    case "authority_invalid":
    case "request_invalid":
    case "pagination_limit_reached":
    case "pagination_link_foreign":
    case "pagination_link_unsupported":
    case "pagination_link_loop":
    case "pagination_short_page":
    case "pagination_cursor_repeated":
    case "pagination_stop_when_failed":
      return "none";
  }
}

export function requestRateLimit(err: unknown): { retry_after: string | null } | null {
  if (!(err instanceof RequestError)) return null;
  if (err.cause_kind !== "upstream_rate_limited" && err.cause_kind !== "http_429") return null;
  const meta = err.meta;
  if (typeof meta?.retry_after === "string") return { retry_after: meta.retry_after };
  const headers = meta?.headers;
  const value =
    headers && typeof headers === "object"
      ? (headers as Record<string, unknown>)["retry-after"]
      : undefined;
  return { retry_after: typeof value === "string" ? value : null };
}

export function graphqlRateLimit(
  result: Pick<StepResult, "error">,
): { retry_after: string | null } | null {
  return result.error?.code === "upstream_rate_limited" ? { retry_after: null } : null;
}

export function graphqlEvidence(
  result: Pick<StepResult, "status" | "request_meta" | "error">,
): ConnectorEvidence {
  if (result.status === "succeeded") return "answered";
  if (graphqlRateLimit(result)) return "unavailable";
  const meta = result.request_meta;
  if (meta && meta.driver === "graphql") return evidenceFromStatus(meta.status);
  return evidenceFromThrow(result.error);
}

export function mcpEvidence(result: Pick<StepResult, "status" | "error">): ConnectorEvidence {
  if (result.status === "succeeded") return "answered";
  const code = result.error?.code;
  if (code === "mcp_unavailable") return "unavailable";
  if (code === "mcp_remote_error") return "answered";
  return "none";
}
