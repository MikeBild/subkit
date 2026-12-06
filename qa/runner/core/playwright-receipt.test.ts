import { describe, expect, test } from "bun:test";
import { parseCatalog } from "./catalog.ts";
import { assessSuite } from "./outcome.ts";
import { journeyReceipt, type PlaywrightTestRecord } from "./playwright-receipt.ts";

const EVIDENCE = "/runs/chat/evidence";

const record = (extra: Partial<PlaywrightTestRecord> = {}): PlaywrightTestRecord => ({
  journey: "chat-one",
  title: "chat one",
  expectedStatus: "passed",
  status: "passed",
  steps: [
    {
      action: "Open the chat",
      expected: "The composer has focus",
      actual: "The composer has focus",
      status: "passed",
      evidence: ["chat-one/01-open.png"],
    },
  ],
  attachments: [
    { name: "trace", path: `${EVIDENCE}/playwright/chat-one/trace.zip` },
    { name: "outside", path: "/etc/passwd" },
    { name: "relative", path: "../escape.png" },
    { name: "inline" },
  ],
  ...extra,
});

const suite = {
  kind: "playwright" as const,
  platform: "linux-x64" as const,
  command: ["bash", "qa/chat-first/run.sh"],
  budgetMinutes: 20,
  subjects: ["main" as const],
  cases: ["chat-one", "chat-two"],
};

const run = (receipt: unknown) => ({
  exitCode: 0,
  timedOut: false,
  receipt,
  cleanupVerified: true,
});

describe("Playwright journey receipt", () => {
  test("a passing journey keeps its steps and only evidence inside the evidence directory", () => {
    const [row] = journeyReceipt([record()], EVIDENCE).cases;
    expect(row?.status).toBe("passed");
    expect(row?.steps[0]?.id).toBe("chat-one-1");
    expect(row?.evidence).toEqual(["chat-one/01-open.png", "playwright/chat-one/trace.zip"]);
  });

  test("a failing journey reports the failed step and the known defect", () => {
    const [row] = journeyReceipt(
      [
        record({
          status: "failed",
          expectedStatus: "failed",
          defect: "F024",
          error: "\u001b[31mexpect(received)\u001b[39m\n  more",
          steps: [
            {
              action: "Type ja",
              expected: "The open card is answered",
              actual: "The card stays open",
              status: "failed",
              shows: "F024",
            },
          ],
        }),
      ],
      EVIDENCE,
    ).cases;
    expect(row?.status).toBe("failed");
    expect(row?.expected).toBe("The open card is answered");
    expect(row?.actual).toBe("Known defect F024: The card stays open");
    expect(row?.defect).toBe("F024");
  });

  test("a known-failing journey that stops before its defect step is blocked, not the defect", () => {
    const [row] = journeyReceipt(
      [
        record({
          status: "failed",
          expectedStatus: "failed",
          defect: "F006",
          steps: [
            {
              action: "Send the request",
              expected: "The card opens",
              actual: "Timeout 120000ms exceeded",
              status: "failed",
            },
          ],
        }),
      ],
      EVIDENCE,
    ).cases;
    expect(row?.status).toBe("blocked");
    expect(row?.actual).toBe("Stopped before the step that shows F006: Timeout 120000ms exceeded");
  });

  test("a failure without a recorded step falls back to the first error line", () => {
    const [row] = journeyReceipt(
      [record({ status: "timedOut", steps: [], error: "\n Timeout 30000ms exceeded\nstack" })],
      EVIDENCE,
    ).cases;
    expect(row?.actual).toBe("Timeout 30000ms exceeded");
  });

  test("a known defect that no longer reproduces passes with a note", () => {
    const [row] = journeyReceipt(
      [record({ expectedStatus: "failed", defect: "F019" })],
      EVIDENCE,
    ).cases;
    expect(row?.status).toBe("passed");
    expect(row?.actual).toContain("F019 no longer reproduces");
  });

  test("a skipped journey is blocked with its reason, retries keep the last result", () => {
    const receipt = journeyReceipt(
      [
        record({ status: "failed" }),
        record({ status: "skipped", skipReason: "Engine unreachable" }),
        record({ journey: null }),
      ],
      EVIDENCE,
    );
    expect(receipt.cases).toHaveLength(1);
    expect(receipt.cases[0]?.status).toBe("blocked");
    expect(receipt.cases[0]?.actual).toBe("Engine unreachable");
  });

  test("the runner judges a Playwright receipt like any other receipt", () => {
    const passing = journeyReceipt(
      [record(), record({ journey: "chat-two", title: "chat two" })],
      EVIDENCE,
    );
    expect(assessSuite(suite, run(passing)).outcome).toBe("passed");
    const failing = journeyReceipt(
      [record(), record({ journey: "chat-two", status: "failed" })],
      EVIDENCE,
    );
    const result = assessSuite(suite, run(failing));
    expect(result.outcome).toBe("regression");
    expect(result.cases.find((row) => row.id === "chat-two")?.evidence).toContain(
      "playwright/chat-one/trace.zip",
    );
  });

  test("the catalog accepts the playwright suite kind and the channels surface", () => {
    const catalog = parseCatalog({
      schemaVersion: 1,
      product: "MikeBild/subkit",
      suites: { "chat-first": { ...suite, cases: ["chat-one"] } },
      journeys: [
        { id: "chat-one", surface: "cockpit", status: "automated", suite: "chat-first" },
        { id: "slack-card", surface: "channels", status: "spec-only" },
      ],
    });
    expect(catalog.suites["chat-first"]?.kind).toBe("playwright");
    expect(() =>
      parseCatalog({
        schemaVersion: 1,
        product: "MikeBild/subkit",
        suites: { bad: { ...suite, kind: "jest" } },
        journeys: [],
      }),
    ).toThrow("bad.kind");
  });
});
