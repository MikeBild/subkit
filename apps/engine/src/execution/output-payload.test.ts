import { describe, expect, test } from "bun:test";
import { parseXlsxSheets } from "../docs-ingestion/parsers/xlsx.ts";
import { buildXlsxFixture } from "../test-helpers/binary-fixtures.ts";
import {
  buildOutputPayload,
  findOutputFile,
  isSpreadsheetMime,
  mimeFromName,
  OUTPUT_MAX_SHEETS,
  OUTPUT_SHEET_MAX_ROWS,
  sheetsFromWorkbook,
  sniffTextMime,
  toJson,
} from "./output-payload.ts";

const EXEC = "0b8f2f0e-5f3c-4a54-9d2a-3c1f6b7a8e90";
const FID = "fid_4c7d8a12-1b2c-4d3e-8f90-a1b2c3d4e5f6";
const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function envelope(filename: string, content_type: string | null, size_bytes = 42) {
  return { file: { $file: FID }, filename, content_type, size_bytes };
}

describe("buildOutputPayload", () => {
  test("turns a stored output file into a same-origin file reference", () => {
    expect(
      buildOutputPayload(envelope("report.pdf", "application/pdf"), { execution_id: EXEC }),
    ).toEqual({
      mime: "application/pdf",
      name: "report.pdf",
      file: {
        url: `/v1/executions/${EXEC}/outputs/${FID}/download`,
        name: "report.pdf",
        mime: "application/pdf",
        size: 42,
      },
    });
  });

  test("falls back to the file extension when the content type is generic or missing", () => {
    const octet = buildOutputPayload(envelope("photo.PNG", "application/octet-stream"), {
      execution_id: EXEC,
    });
    expect(octet?.mime).toBe("image/png");
    const missing = buildOutputPayload(envelope("sheet.xlsx", null), { execution_id: EXEC });
    expect(missing?.mime).toBe(XLSX_MIME);
    expect(missing?.file?.mime).toBe(XLSX_MIME);
  });

  test("finds a file envelope under body", () => {
    const payload = buildOutputPayload(
      { status: 200, body: envelope("clip.mp4", "video/mp4; codecs=avc1") },
      { execution_id: EXEC },
    );
    expect(payload?.mime).toBe("video/mp4");
    expect(payload?.data).toBeUndefined();
  });

  test("leaves mime out when nothing names the type", () => {
    const payload = buildOutputPayload(envelope("blob", null), { execution_id: EXEC });
    expect(payload?.mime).toBeUndefined();
    expect(payload?.file?.name).toBe("blob");
  });

  test("keeps JSON values inline as application/json", () => {
    expect(buildOutputPayload({ rows: [{ a: 1 }] }, { execution_id: EXEC })).toEqual({
      mime: "application/json",
      data: { rows: [{ a: 1 }] },
    });
    expect(buildOutputPayload(3, { execution_id: EXEC })?.mime).toBe("application/json");
  });

  test("sniffs text outputs", () => {
    expect(buildOutputPayload("hello", { execution_id: EXEC })).toEqual({
      mime: "text/plain",
      data: "hello",
    });
    expect(buildOutputPayload('{"a":1}', { execution_id: EXEC })?.mime).toBe("application/json");
  });

  test("has no payload for a missing output", () => {
    expect(buildOutputPayload(null, { execution_id: EXEC })).toBeNull();
    expect(buildOutputPayload(undefined, { execution_id: EXEC })).toBeNull();
  });
});

describe("helpers", () => {
  test("ignores objects that only look like file envelopes", () => {
    expect(findOutputFile({ file: { $file: "nope" } })).toBeNull();
    expect(findOutputFile({ file: "x" })).toBeNull();
  });

  test("sniffs html, xml and broken json", () => {
    expect(sniffTextMime("<!DOCTYPE html><html></html>")).toBe("text/html");
    expect(sniffTextMime('<?xml version="1.0"?><a/>')).toBe("application/xml");
    expect(sniffTextMime("<note><to>x</to></note>")).toBe("application/xml");
    expect(sniffTextMime("{not json")).toBe("text/plain");
  });

  test("maps extensions and spreadsheet types", () => {
    expect(mimeFromName("data.csv")).toBe("text/csv");
    expect(mimeFromName("noext")).toBeUndefined();
    expect(isSpreadsheetMime("application/vnd.ms-excel")).toBe(true);
    expect(isSpreadsheetMime("text/csv")).toBe(false);
  });

  test("makes cell values JSON-safe", () => {
    expect(
      toJson({ at: new Date("2026-01-02T03:04:05.000Z"), n: Number.NaN, u: undefined }),
    ).toEqual({ at: "2026-01-02T03:04:05.000Z", n: null, u: null });
  });
});

describe("sheetsFromWorkbook", () => {
  test("caps rows per sheet and sheet count", () => {
    const many = Array.from({ length: OUTPUT_MAX_SHEETS + 2 }, (_, i) => ({
      name: `S${i}`,
      rows: [{ a: i }],
      truncated: false,
    }));
    const result = sheetsFromWorkbook(many);
    expect(result.sheets).toHaveLength(OUTPUT_MAX_SHEETS);
    expect(result.truncated).toBe(true);
    const long = sheetsFromWorkbook([
      {
        name: "x".repeat(150),
        rows: Array.from({ length: OUTPUT_SHEET_MAX_ROWS + 5 }, (_, i) => ({ i })),
        truncated: false,
      },
    ]);
    expect(long.sheets[0]?.rows).toHaveLength(OUTPUT_SHEET_MAX_ROWS);
    expect(long.sheets[0]?.truncated).toBe(true);
    expect(long.sheets[0]?.name).toHaveLength(100);
    expect(long.truncated).toBe(false);
  });
});

describe("parseXlsxSheets", () => {
  test("reads every sheet and flags sheets cut at the row cap", () => {
    const buffer = buildXlsxFixture({
      Small: [{ name: "a", n: 1 }],
      Big: Array.from({ length: 12 }, (_, i) => ({ i })),
    });
    const sheets = parseXlsxSheets(buffer, { max_rows: 10, max_sheets: 32 });
    expect(sheets.map((s) => s.name)).toEqual(["Small", "Big"]);
    expect(sheets[0]).toEqual({ name: "Small", rows: [{ name: "a", n: 1 }], truncated: false });
    expect(sheets[1]?.rows).toHaveLength(10);
    expect(sheets[1]?.truncated).toBe(true);
  });

  test("reads one sheet past the cap so dropping can be reported", () => {
    const buffer = buildXlsxFixture({ A: [{ x: 1 }], B: [{ x: 2 }], C: [{ x: 3 }] });
    const sheets = parseXlsxSheets(buffer, { max_rows: 10, max_sheets: 2 });
    expect(sheets).toHaveLength(3);
    expect(sheetsFromWorkbook(sheets.slice(0, 3)).sheets).toHaveLength(3);
  });
});
