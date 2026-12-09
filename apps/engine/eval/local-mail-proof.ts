import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { RunResult } from "../src/execution/types.ts";
import { inspectHeldMail } from "./held-mail.ts";

const executionId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function recordFirstMailPreview(
  run: RunResult,
  proofDirectory: string,
  recipientFile: string,
) {
  if (!executionId.test(run.execution_id)) return;
  const first = join(proofDirectory, "first");
  try {
    mkdirSync(first, { mode: 0o700 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return;
    throw error;
  }
  const held = run.steps.filter((step) => step.held);
  const writes = held.flatMap((step) => step.held_request ?? []);
  const checks =
    writes.length === held.length
      ? inspectHeldMail(writes, readFileSync(recipientFile, "utf8").trim())
      : { recipient_matches: false, project_specs_match: false };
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
