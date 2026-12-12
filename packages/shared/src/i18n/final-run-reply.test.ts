import { describe, expect, test } from "bun:test";
import { finalRunReply } from "../typed-reply.ts";

describe("a typed reply to the one final-run card", () => {
  test("a short yes takes the card's default action", () => {
    for (const text of ["ja", "Ja!", "mach", "los", "passt", "yes", "go ahead"])
      expect(finalRunReply(text)).toBe("run");
  });

  test("a no-run instruction only saves", () => {
    for (const text of ["nur speichern", "Ja, aber nur speichern.", "only save", "Save only"])
      expect(finalRunReply(text)).toBe("save");
  });

  test("a bare save word only saves and never starts a run", () => {
    for (const text of ["speichern", "Ja, speichern.", "save", "Save it"])
      expect(finalRunReply(text)).toBe("save");
  });

  test("anything else is no decision", () => {
    for (const text of ["nein", "was macht der?", "speichern und an Ada schicken", ""])
      expect(finalRunReply(text)).toBeNull();
  });
});
