import { describe, expect, test } from "bun:test";
import { STATUS_WORDS } from "@ui/lib/status-vocabulary";
import { dictionary } from "../../../shared/i18n.ts";
import { pillTone, railStepState, sessionState, stepState } from "./status.ts";

describe("the live window speaks the shared status vocabulary", () => {
  test("sessions and steps map to one vocabulary state", () => {
    expect(sessionState("idle")).toBe("stopped");
    expect(sessionState("running")).toBe("running");
    expect(sessionState("asking")).toBe("you");
    expect(sessionState("handover")).toBe("you");
    expect(sessionState("typing")).toBe("you");
    expect(sessionState("stopped")).toBe("stopped");
    expect(sessionState("finished")).toBe("done");
    expect(stepState("queued")).toBe("preparing");
    expect(stepState("waiting")).toBe("you");
    expect(stepState("refused")).toBe("failed");
    expect(stepState("stopped")).toBe("stopped");
  });

  test("pill tones: running is info, a stop is neutral, a person's turn keeps info", () => {
    expect(pillTone("preparing")).toBe("info");
    expect(pillTone("running")).toBe("info");
    expect(pillTone("you")).toBe("info");
    expect(pillTone("service")).toBe("warning");
    expect(pillTone("done")).toBe("success");
    expect(pillTone("failed")).toBe("danger");
    expect(pillTone("stopped")).toBe("neutral");
  });

  test("rail markers follow the step", () => {
    expect(railStepState("done")).toBe("done");
    expect(railStepState("running")).toBe("active");
    expect(railStepState("waiting")).toBe("waiting");
    expect(railStepState("failed")).toBe("failed");
    expect(railStepState("queued")).toBe("pending");
  });

  test("the words are the vocabulary words in both languages", () => {
    for (const locale of ["de", "en"] as const) {
      const words = dictionary(locale);
      expect(words["live.status.running"]).toBe(STATUS_WORDS[locale].running);
      expect(words["live.status.asking"]).toBe(STATUS_WORDS[locale].you);
      expect(words["live.status.finished"]).toBe(STATUS_WORDS[locale].done);
      expect(words["live.result.queued"]).toBe(STATUS_WORDS[locale].preparing);
      expect(words["live.result.running"]).toBe(STATUS_WORDS[locale].running);
      expect(words["live.result.waiting"]).toBe(STATUS_WORDS[locale].you);
      expect(words["live.result.done"]).toBe(STATUS_WORDS[locale].done);
      expect(words["live.result.failed"]).toBe(STATUS_WORDS[locale].failed);
      expect(words["live.result.stopped"]).toBe(STATUS_WORDS[locale].stopped);
    }
  });
});
