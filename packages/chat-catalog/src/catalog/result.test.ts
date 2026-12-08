import { describe, expect, test } from "bun:test";
import { isSafeResultUrl, ResultPayloadSchema } from "./result.ts";
import {
  detectResult,
  kindOfMime,
  kindOfName,
  parseCsv,
  rawText,
  seriesOf,
  tableOf,
} from "./result-detect.ts";

const format = (payload: Parameters<typeof detectResult>[0]) => detectResult(payload).format;

describe("ResultPayloadSchema", () => {
  test("accepts inline JSON, sheets and file references", () => {
    expect(ResultPayloadSchema.safeParse({ data: { a: 1 } }).success).toBe(true);
    expect(
      ResultPayloadSchema.safeParse({ sheets: [{ name: "Q1", rows: [{ a: 1 }] }] }).success,
    ).toBe(true);
    expect(
      ResultPayloadSchema.safeParse({ file: { url: "https://x.test/a.pdf", name: "a.pdf" } })
        .success,
    ).toBe(true);
  });

  test("refuses script and HTML URLs for files", () => {
    for (const url of [
      "javascript:alert(1)",
      "data:text/html;base64,PHNjcmlwdD4=",
      "//evil.test/a.pdf",
      "http://plain.test/a.pdf",
      "/\\evil.test",
    ]) {
      expect(isSafeResultUrl(url)).toBe(false);
      expect(ResultPayloadSchema.safeParse({ file: { url, name: "a" } }).success).toBe(false);
    }
    expect(isSafeResultUrl("/v1/files/abc")).toBe(true);
    expect(isSafeResultUrl("blob:https://app.test/1")).toBe(true);
    expect(isSafeResultUrl("data:image/png;base64,iVBORw0KGgo=")).toBe(true);
  });

  test("refuses unknown keys", () => {
    expect(ResultPayloadSchema.safeParse({ data: 1, html: "<b>" }).success).toBe(false);
  });
});

describe("detectResult: declared type first", () => {
  test("mime wins over sniffing", () => {
    expect(format({ mime: "text/plain", data: '{"a":1}' })).toBe("text");
    expect(format({ mime: "text/markdown", data: "a,b\n1,2" })).toBe("markdown");
    expect(format({ mime: "text/csv; charset=utf-8", data: "a,b\n1,2" })).toBe("csv");
    expect(format({ mime: "application/ld+json", data: '{"a":{"b":1}}' })).toBe("json");
    expect(format({ mime: "image/svg+xml", file: { url: "/f/1", name: "x" } })).toBe("image");
  });

  test("the file name decides when no mime is given", () => {
    expect(format({ name: "report.xml", data: "a,b\n1,2" })).toBe("xml");
    expect(format({ file: { url: "https://x.test/r", name: "r.PDF" } })).toBe("pdf");
    expect(format({ file: { url: "https://x.test/r", name: "song.mp3" } })).toBe("audio");
    expect(format({ file: { url: "https://x.test/r", name: "clip.webm" } })).toBe("video");
    expect(format({ file: { url: "https://x.test/r", name: "archive.zip" } })).toBe("file");
    expect(format({ file: { url: "https://x.test/r", name: "a", mime: "image/png" } })).toBe(
      "image",
    );
  });

  test("XLSX without parsed sheets stays a downloadable file", () => {
    expect(format({ file: { url: "https://x.test/r", name: "book.xlsx" } })).toBe("file");
    expect(format({ name: "book.xlsx", sheets: [{ name: "A", rows: [] }] })).toBe("sheets");
  });

  test("mime and extension tables", () => {
    expect(kindOfMime("application/vnd.ms-excel")).toBe("sheets");
    expect(kindOfMime("application/octet-stream")).toBe("binary");
    expect(kindOfMime(undefined)).toBeNull();
    expect(kindOfName("notes.md")).toBe("markdown");
    expect(kindOfName("noext")).toBeNull();
  });
});

describe("detectResult: sniffing", () => {
  test("text content", () => {
    expect(format({ data: '[{"a":1}]' })).toBe("table");
    expect(format({ data: "<!DOCTYPE html><p>x</p>" })).toBe("html");
    expect(format({ data: '<?xml version="1.0"?><a/>' })).toBe("xml");
    expect(format({ data: "<invoice id='1'><total>3</total></invoice>" })).toBe("xml");
    expect(format({ data: "# Title\n\nSome text" })).toBe("markdown");
    expect(format({ data: "name;amount\nA;1\nB;2" })).toBe("csv");
    expect(format({ data: "just a sentence" })).toBe("text");
    expect(format({ data: "2026-12-05T10:00:00Z" })).toBe("scalar");
  });

  test("JSON values", () => {
    expect(format({ data: { id: 1, nested: { a: [1, 2] } } })).toBe("json");
    expect(format({ data: [{ a: 1 }, { b: "x" }] })).toBe("table");
    expect(format({ data: [1, "two", null] })).toBe("table");
    expect(format({ data: [[1, 2], { a: 1 }] })).toBe("json");
    expect(format({ data: 42 })).toBe("scalar");
    expect(format({})).toBe("empty");
  });

  test("numbers over a category become a series", () => {
    const shape = detectResult({
      name: "Revenue",
      data: [
        { month: "2026-10-01", revenue: 10, cost: 4 },
        { month: "2026-11-01", revenue: 12, cost: 5 },
      ],
    });
    expect(shape.format).toBe("series");
    if (shape.format !== "series") return;
    expect(shape.chart.type).toBe("line");
    expect(shape.chart.title).toBe("Revenue");
    if (shape.chart.type !== "line") return;
    expect(shape.chart.series.map((series) => series.name)).toEqual(["revenue", "cost"]);
  });
});

describe("scalars", () => {
  test("kind follows the value and the currency hint", () => {
    const kind = (payload: Parameters<typeof detectResult>[0]) => {
      const shape = detectResult(payload);
      return shape.format === "scalar" ? shape.kind : null;
    };
    expect(kind({ data: 3.5 })).toBe("number");
    expect(kind({ data: 3.5, currency: "EUR" })).toBe("currency");
    expect(kind({ data: true })).toBe("boolean");
    expect(kind({ data: null })).toBe("null");
    expect(kind({ data: "2026-12-05" })).toBe("date");
  });
});

describe("tables and series", () => {
  test("columns are the union of keys in first-seen order", () => {
    expect(tableOf([{ a: 1 }, { b: 2, a: 3 }])?.columns).toEqual(["a", "b"]);
    expect(tableOf([])).toBeNull();
    expect(tableOf({ a: 1 })).toBeNull();
  });

  test("series need a unique label column and only numbers otherwise", () => {
    const table = (rows: Record<string, string | number | null>[]) => ({
      columns: Object.keys(rows[0] ?? {}),
      rows,
    });
    expect(seriesOf(table([{ k: "a", v: 1 }]), "t")).toBeNull();
    expect(
      seriesOf(
        table([
          { k: "a", v: 1 },
          { k: "a", v: 2 },
        ]),
        "t",
      ),
    ).toBeNull();
    expect(
      seriesOf(
        table([
          { k: "a", v: 1 },
          { k: "b", v: null },
        ]),
        "t",
      ),
    ).toBeNull();
    expect(
      seriesOf(
        table([
          { k: "a", v: 1 },
          { k: "b", v: 2 },
        ]),
        "t",
      )?.type,
    ).toBe("bar");
  });

  test("CSV keeps quoted separators and headers", () => {
    expect(parseCsv('name,note\nA,"x, y"\nB,z')).toEqual({
      columns: ["name", "note"],
      rows: [
        { name: "A", note: "x, y" },
        { name: "B", note: "z" },
      ],
    });
  });
});

describe("rawText", () => {
  test("keeps text and pretty-prints JSON", () => {
    expect(rawText({ data: "a,b" })).toBe("a,b");
    expect(rawText({ data: { a: 1 } })).toBe('{\n  "a": 1\n}');
    expect(rawText({ file: { url: "https://x.test/a", name: "a" } })).toBe("a https://x.test/a");
  });
});
