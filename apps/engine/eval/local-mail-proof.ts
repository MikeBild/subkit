import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { HeldRequest, RunResult } from "../src/execution/types.ts";
import { inspectHeldMail } from "./held-mail.ts";

const executionId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

const preparedChecks = new WeakMap<HeldRequest, ReturnType<typeof inspectHeldMail>>();

export function inspectPreparedMail(
  heldRequest: HeldRequest,
  preparedBody: unknown,
  recipientFile: string,
): void {
  const recipient = readFileSync(recipientFile, "utf8").trim();
  preparedChecks.set(
    heldRequest,
    inspectHeldMail([{ ...heldRequest, body: preparedBody }], recipient),
  );
}

export function recordFirstMailPreview(run: RunResult, proofDirectory: string) {
  if (!executionId.test(run.execution_id)) return;
  const first = join(proofDirectory, "first");
  try {
    mkdirSync(first, { mode: 0o700 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return;
    throw error;
  }
  const held = run.steps.filter((step) => step.held);
  const request = held.length === 1 ? held[0]?.held_request : undefined;
  const checks = (request && preparedChecks.get(request)) ?? {
    recipient_matches: false,
    project_specs_match: false,
  };
  writeFileSync(join(first, run.execution_id), JSON.stringify(checks), { mode: 0o600, flag: "wx" });
}

export function localMailProofPassed(directory: string, id: unknown): boolean {
  if (typeof id !== "string" || !executionId.test(id)) return false;
  try {
    const proof = JSON.parse(readFileSync(join(directory, "first", id), "utf8"));
    return (
      Object.keys(proof).length === 2 &&
      proof.recipient_matches === true &&
      proof.project_specs_match === true
    );
  } catch {
    return false;
  }
}
