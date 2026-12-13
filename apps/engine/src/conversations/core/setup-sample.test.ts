import { describe, expect, test } from "bun:test";
import { setupSampleSession } from "./setup-sample.ts";

const digest = "a".repeat(64);

describe("setup sample session", () => {
  test("keeps a valid setup job, language, and definition digest", () => {
    expect(
      setupSampleSession({ job: "tickets", language: "de", definition_digest: digest }),
    ).toEqual({ job: "tickets", language: "de", definition_digest: digest });
  });

  test("rejects incomplete and invalid persisted values", () => {
    for (const value of [
      null,
      [],
      {},
      { job: "unknown", language: "en", definition_digest: digest },
      { job: "tickets", language: "fr", definition_digest: digest },
      { job: "tickets", language: "en", definition_digest: "short" },
    ])
      expect(setupSampleSession(value)).toBeUndefined();
  });
});
