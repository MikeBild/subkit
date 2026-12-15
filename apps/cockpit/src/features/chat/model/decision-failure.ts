import { failureRemedy } from "@/lib/failure-remedy";

export type DecisionFailure = "retry" | "sign_in";

function failureFacts(error: unknown): { status: number | null; code: string | null } | null {
  if (typeof error !== "object" || error === null) return null;
  const { status, code } = error as { status?: unknown; code?: unknown };
  if (typeof status !== "number") return null;
  return { status, code: typeof code === "string" ? code : null };
}

export function decisionFailure(error: unknown): DecisionFailure {
  const facts = failureFacts(error);
  if (!facts) return "retry";
  return failureRemedy({ ...facts, causeClass: null }) === "sign_in" ? "sign_in" : "retry";
}
