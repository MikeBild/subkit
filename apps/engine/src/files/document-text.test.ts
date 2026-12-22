import { describe, expect, test } from "bun:test";
import { PDF_PAGE_SEPARATOR } from "../docs-ingestion/index.ts";
import { hasPdfText } from "./document-text.ts";

describe("hasPdfText", () => {
  test("a PDF whose pages are all scans has no text", () => {
    expect(hasPdfText(["", " ", "\n"].join(PDF_PAGE_SEPARATOR))).toBe(false);
    expect(hasPdfText("")).toBe(false);
  });

  test("one page with text is enough", () => {
    expect(hasPdfText(["", "Signature", ""].join(PDF_PAGE_SEPARATOR))).toBe(true);
  });

  test("a page separator alone is not text", () => {
    expect(hasPdfText(PDF_PAGE_SEPARATOR)).toBe(false);
  });
});
