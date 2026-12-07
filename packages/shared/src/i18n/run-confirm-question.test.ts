import { expect, test } from "bun:test";
import { runConfirmQuestion } from "./run-confirm-question.ts";

test("a run confirmation asks in the person's language and names the workflow", () => {
  expect(runConfirmQuestion("Notiz senden", "de")).toBe(
    "Möchtest du „Notiz senden“ jetzt ausführen?",
  );
  expect(runConfirmQuestion(null, "de")).toBe("Möchtest du den Workflow jetzt ausführen?");
  expect(runConfirmQuestion("Send note", "en")).toBe("Run “Send note” now?");
  expect(runConfirmQuestion(null, undefined)).toBe("Run the workflow now?");
});
