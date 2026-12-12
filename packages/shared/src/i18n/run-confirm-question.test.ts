import { expect, test } from "bun:test";
import { runConfirmQuestion, runConfirmSummary } from "./run-confirm-question.ts";

test("a run confirmation asks in the person's language and names the workflow", () => {
  expect(runConfirmQuestion("Notiz senden", "de")).toBe(
    "Möchtest du „Notiz senden“ jetzt ausführen?",
  );
  expect(runConfirmQuestion(null, "de")).toBe("Möchtest du den Workflow jetzt ausführen?");
  expect(runConfirmQuestion("Send note", "en")).toBe("Run “Send note” now?");
  expect(runConfirmQuestion(null, undefined)).toBe("Run the workflow now?");
});

test("the run card summary speaks the person's language", () => {
  expect(runConfirmSummary("notiz-a", "dev", "de", "1 step ok")).toBe("Run von „notiz-a“ im Test");
  expect(runConfirmSummary("notiz-a", "prod", "de")).toBe("Run von „notiz-a“ im Echtbetrieb");
  expect(runConfirmSummary("notiz-a", "prod", undefined)).toBe('Run workflow "notiz-a" in prod');
  expect(runConfirmSummary("notiz-a", "dev", "en", "1 step ok")).toBe(
    'Run workflow "notiz-a" in dev · last preview: 1 step ok',
  );
});
