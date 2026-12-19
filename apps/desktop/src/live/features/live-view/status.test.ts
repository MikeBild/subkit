import { describe, expect, test } from "bun:test";
import { STATUS_WORDS } from "@ui/lib/status-vocabulary";
import { dictionary } from "../../../shared/i18n.ts";
import { pillTone, sessionState } from "./status.ts";

describe("the overlay pill speaks the shared status vocabulary", () => {
  test("sessions map to one vocabulary state", () => {
    expect(sessionState("idle")).toBe("stopped");
    expect(sessionState("running")).toBe("running");
    expect(sessionState("asking")).toBe("you");
    expect(sessionState("handover")).toBe("you");
    expect(sessionState("typing")).toBe("you");
    expect(sessionState("stopped")).toBe("stopped");
    expect(sessionState("finished")).toBe("done");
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

  test("the words are the vocabulary words in both languages", () => {
    for (const locale of ["de", "en"] as const) {
      const words = dictionary(locale);
      expect(words["live.status.running"]).toBe(STATUS_WORDS[locale].running);
      expect(words["live.status.asking"]).toBe(STATUS_WORDS[locale].you);
      expect(words["live.status.finished"]).toBe(STATUS_WORDS[locale].done);
    }
  });
});
