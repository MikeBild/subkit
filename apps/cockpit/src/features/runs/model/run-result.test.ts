import { describe, expect, test } from "bun:test";
import { detectResult } from "@catalog/catalog/result-detect.ts";
import { runResultPayload } from "./run-result";

describe("runResultPayload", () => {
  test("nothing to show", () => {
    for (const value of [null, undefined, "", "  ", "null"])
      expect(runResultPayload(value)).toBeNull();
  });

  test("JSON text and values become inline data", () => {
    expect(runResultPayload('[{"a":1}]')).toEqual({ data: [{ a: 1 }] });
    expect(runResultPayload({ a: 1 })).toEqual({ data: { a: 1 } });
    expect(runResultPayload(42)).toEqual({ data: 42 });
  });

  test("plain text stays text and is sniffed later", () => {
    const payload = runResultPayload("name,amount\nA,1\nB,2");
    expect(payload).toEqual({ data: "name,amount\nA,1\nB,2" });
    expect(payload && detectResult(payload).format).toBe("csv");
  });

  test("an engine payload with a content type is kept as declared", () => {
    expect(
      runResultPayload({ mime: "application/pdf", file: { url: "/v1/files/1", name: "a.pdf" } }),
    ).toEqual({ mime: "application/pdf", file: { url: "/v1/files/1", name: "a.pdf" } });
  });

  test("an unsafe file reference falls back to plain data", () => {
    const payload = runResultPayload({ file: { url: "javascript:alert(1)", name: "x" } });
    expect(payload?.file).toBeUndefined();
  });
});
