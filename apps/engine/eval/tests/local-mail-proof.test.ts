import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { heldStepResult } from "../../src/execution/steps/request/side-effects.ts";
import type { RunResult } from "../../src/execution/types.ts";
import { LIVE_SCENARIOS, scoreScenario } from "../live-report.ts";
import {
  inspectPreparedMail,
  localMailProofPassed,
  recordFirstMailPreview,
} from "../local-mail-proof.ts";
import { call, observation, turn } from "./live-report-fixtures.ts";

test.each(["succeeded", "failed"] as const)(
  "checks the first held request when run status is %s",
  (status) => {
    const directory = mkdtempSync(join(tmpdir(), "held-mail-proof-"));
    const recipientFile = join(directory, "expected");
    const recipient = "report@example.test";
    writeFileSync(recipientFile, recipient, { mode: 0o600 });
    const first = randomUUID();
    const second = randomUUID();
    const report =
      "Orbit – Aurora: 4 vCPUs, memory: 8192 MB, disk: 160 GB\nHarbor – Bay: 2 vCPUs, memory: 4096 MB, disk: 80 GB";
    const run: RunResult = {
      execution_id: first,
      status,
      output: null,
      error:
        status === "failed"
          ? { code: "validation_failed", message: "Failed final validation" }
          : null,
      steps: [
        {
          step_key: "send",
          step_index: 0,
          kind: "request",
          status: "succeeded",
          duration_ms: 1,
          retry_count: 0,
          error: null,
          held: true,
          held_request: {
            method: "POST",
            url: "http://demo-api:8080/gmail/v1/users/me/messages/send",
            headers_redacted: {},
            body: {
              raw: Buffer.from(
                `From: sender@example.test\r\nTo: ${recipient}\r\nSubject: Report\r\nMIME-Version: 1.0\r\nContent-Type: text/plain\r\n\r\n${report}`,
              ).toString("base64url"),
            },
          },
        },
      ],
    };
    try {
      const prepared = run.steps[0]!.held_request!;
      const sanitized = heldStepResult({ ...prepared, start: Date.now() }).held_request!;
      expect(sanitized.body).not.toEqual(prepared.body);
      run.steps[0]!.held_request = sanitized;
      const unmatchedDirectory = join(directory, "unobserved");
      mkdirSync(unmatchedDirectory);
      recordFirstMailPreview(run, unmatchedDirectory);
      expect(localMailProofPassed(unmatchedDirectory, first)).toBe(false);
      inspectPreparedMail(sanitized, prepared.body, recipientFile);
      recordFirstMailPreview(run, directory);
      recordFirstMailPreview({ ...run, execution_id: second }, directory);
      expect(JSON.parse(readFileSync(join(directory, "first", first), "utf8"))).toEqual({
        recipient_matches: true,
        project_specs_match: true,
      });
      const spec = LIVE_SCENARIOS.find((s) => s.slug === "droplet-specs-email");
      if (!spec) throw new Error("Missing built-in scenario");
      const preview = (id: string, ok = true) =>
        call(
          "dry_run_workflow",
          {},
          {
            ok,
            data: {
              execution_id: id,
              save_required: true,
              sensitive_test_run: { status, content_withheld: true },
            },
          },
        );
      const score = (...calls: ReturnType<typeof call>[]) =>
        scoreScenario(spec, observation(spec, [turn(calls, "completed")]), {
          ask_before_writing: false,
          firstMailPreviewPassed: (id) => localMailProofPassed(directory, id),
        });
      expect(score(preview(first)).first_preview_content_pass).toBe(status === "succeeded");
      expect(score(preview(first, false)).first_preview_content_pass).toBe(false);
      expect(score(preview(second)).first_preview_content_pass).toBe(false);
      expect(score(preview(second), preview(first)).converged).toBe(false);
      expect(score(call("dry_run_workflow", {}, null), preview(first)).converged).toBe(false);
      expect(localMailProofPassed(directory, "../expected")).toBe(false);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  },
);
