import { describe, expect, test } from "bun:test";
import { remoteSupportStatus } from "./support-status.ts";

describe("the status shown by the central support", () => {
  test("reads the codes and the German labels of subkit-support-read", () => {
    expect(remoteSupportStatus("received")).toBe("sent");
    expect(remoteSupportStatus("Eingegangen")).toBe("sent");
    expect(remoteSupportStatus("In Prüfung")).toBe("in_progress");
    expect(remoteSupportStatus("In Bearbeitung")).toBe("in_progress");
    expect(remoteSupportStatus("Gelöst")).toBe("answered");
    expect(remoteSupportStatus("Abgeschlossen")).toBe("answered");
    expect(remoteSupportStatus("wont_fix")).toBe("answered");
  });

  test("an unknown label counts as in progress and a missing one as sent", () => {
    expect(remoteSupportStatus("escalated")).toBe("in_progress");
    expect(remoteSupportStatus(null)).toBe("sent");
  });
});
