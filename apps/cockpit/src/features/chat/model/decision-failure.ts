import { ApiError } from "@/api/client";
import { failureRemedy } from "@/lib/failure-remedy";

export type DecisionFailure = "retry" | "sign_in";

export function decisionFailure(error: unknown): DecisionFailure {
  if (!(error instanceof ApiError)) return "retry";
  const remedy = failureRemedy({ status: error.status, code: error.code, causeClass: null });
  return remedy === "sign_in" ? "sign_in" : "retry";
}
