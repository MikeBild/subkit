import { z } from "@hono/zod-openapi";
import type { ResolvedPrincipal } from "../../auth/index.ts";
import type { Db } from "../../db/index.ts";
import { type RunnerIdentity, runnerStanding } from "../../devices/index.ts";

export const Failure = z
  .object({ code: z.string(), message: z.string().optional() })
  .openapi("DeviceRunnerFailure");
export const runnerFailures = {
  401: {
    description: "Runner credential missing or invalid",
    content: { "application/json": { schema: Failure } },
  },
  403: {
    description: "Not a runner credential, or the device was revoked",
    content: { "application/json": { schema: Failure } },
  },
};
export const CommandParam = z.object({
  id: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .openapi({ param: { name: "id", in: "path" } }),
});

export const commandFailures = {
  ...runnerFailures,
  404: {
    description: "No such command on this device",
    content: { "application/json": { schema: Failure } },
  },
  409: {
    description:
      "The command cannot be taken: already claimed, closed, past its deadline or from a stopped generation",
    content: { "application/json": { schema: Failure } },
  },
};

export async function runnerOf(
  db: Db,
  principal: ResolvedPrincipal | undefined,
): Promise<RunnerIdentity | null> {
  const source = principal?.auth_source;
  if (source?.kind !== "device_runner") return null;
  const standing = await runnerStanding(db, source.device_id);
  return standing.ok && standing.runner.tenant_id === principal?.tenant_id ? standing.runner : null;
}

export const NOT_A_RUNNER = {
  code: "device_runner_required",
  message: "a device runner token is required",
};
