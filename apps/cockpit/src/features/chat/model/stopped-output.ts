const STOPPED: ReadonlySet<unknown> = new Set(["conversation_cancelled", "device_stopped"]);
const RUN_STOPPED = "cancelled";

export function outputWasStopped(output: unknown): boolean {
  if (!output || typeof output !== "object") return false;
  const { error, error_code, status } = output as {
    error?: unknown;
    error_code?: unknown;
    status?: unknown;
  };
  if (STOPPED.has(error_code) || STOPPED.has(error)) return true;
  return error_code === RUN_STOPPED && status === "aborted";
}
