import { describe, expect, test } from "bun:test";
import { asksToRun } from "./final-run-mode.ts";

describe("asking to run a declined creation again", () => {
  test("plain run requests count", () => {
    for (const text of [
      "F\u00fchre ihn jetzt aus.",
      "Starte ihn jetzt",
      "Run it now",
      "Mach ihn an",
      "Schalte ihn ein",
      "Frag mich erneut: \u201eSpeichern, im Echtbetrieb einschalten, einmal ausf\u00fchren?\u201c",
    ])
      expect(asksToRun(text)).toBe(true);
  });

  test("thanks, a bare yes and a refusal do not", () => {
    for (const text of [
      "Danke, das war alles.",
      "ja",
      "",
      null,
      "Do not run it.",
      "Don't run it.",
      "what now?",
      "Save it as a draft.",
    ])
      expect(asksToRun(text)).toBe(false);
  });
});

test("AC-5: final-card notes retain the exact yellow findings for acknowledgment", async () => {
  const { finalCardNotes } = await import("./final-run-open.ts");
  const findings = [{ target_url: "https://example.com", message: "Cannot verify robots.txt." }];
  expect(finalCardNotes("test", { session: { scrape_findings: findings } } as never)).toMatchObject(
    { scrape_findings: findings },
  );
});
