import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Reporter, TestCase, TestResult } from "@playwright/test/reporter";
import {
  type JourneyStep,
  journeyReceipt,
  PLAYWRIGHT_RECEIPT,
  type PlaywrightTestRecord,
  STEP_ATTACHMENT,
} from "../runner/core/playwright-receipt.ts";
import { evidenceDir } from "./engine.ts";

const annotation = (test: TestCase, result: TestResult, type: string): string | undefined =>
  [...result.annotations, ...test.annotations].find((entry) => entry.type === type)?.description;

const stepsOf = (result: TestResult): JourneyStep[] =>
  result.attachments
    .filter((attachment) => attachment.name === STEP_ATTACHMENT && attachment.body)
    .map((attachment) => JSON.parse(attachment.body?.toString("utf8") ?? "{}") as JourneyStep);

export default class ReceiptReporter implements Reporter {
  private readonly records: PlaywrightTestRecord[] = [];

  onTestEnd(test: TestCase, result: TestResult): void {
    this.records.push({
      journey: annotation(test, result, "journey") ?? null,
      title: test.title,
      expectedStatus: test.expectedStatus,
      status: result.status,
      error: result.error?.message,
      defect: annotation(test, result, "defect"),
      skipReason: annotation(test, result, "skip"),
      steps: stepsOf(result),
      attachments: result.attachments
        .filter((attachment) => attachment.path)
        .map((attachment) => ({ name: attachment.name, path: attachment.path })),
    });
  }

  onEnd(): void {
    const dir = evidenceDir();
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, PLAYWRIGHT_RECEIPT),
      `${JSON.stringify(journeyReceipt(this.records, dir), null, 2)}\n`,
    );
  }

  printsToStdio(): boolean {
    return false;
  }
}
