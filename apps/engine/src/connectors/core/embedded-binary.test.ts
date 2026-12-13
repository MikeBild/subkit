import { describe, expect, test } from "bun:test";
import { buildPdfFixture } from "../../test-helpers/binary-fixtures.ts";
import {
  decodeBase64Payload,
  EMBEDDED_BINARY_MIN_CHARS,
  embeddedFilename,
  findEmbeddedBinaries,
  replaceAtPath,
  sniffBinaryContentType,
} from "./embedded-binary.ts";

function paddedPdf(): Buffer {
  return Buffer.concat([buildPdfFixture("Terms"), Buffer.alloc(EMBEDDED_BINARY_MIN_CHARS, 0x20)]);
}

describe("embedded binary detection", () => {
  test("decodes a Gmail attachments.get body (base64url, no padding) to the original PDF", () => {
    const pdf = paddedPdf();
    const data = pdf.toString("base64url");
    const [found] = findEmbeddedBinaries({ size: pdf.byteLength, data });
    expect(found?.path).toEqual(["data"]);
    expect(found?.content_type).toBe("application/pdf");
    expect(found?.bytes.equals(pdf)).toBe(true);
  });

  test("uses the filename and MIME type of the enclosing Gmail message part", () => {
    const pdf = paddedPdf();
    const body = {
      payload: {
        parts: [
          { mimeType: "text/plain", body: { size: 4, data: "aGVsbG8" } },
          {
            filename: "Bestellung.pdf",
            mimeType: "application/pdf",
            body: { size: pdf.byteLength, data: pdf.toString("base64url") },
          },
        ],
      },
    };
    const [found, ...rest] = findEmbeddedBinaries(body);
    expect(rest).toHaveLength(0);
    expect(found?.path).toEqual(["payload", "parts", 1, "body", "data"]);
    expect(found?.filename).toBe("Bestellung.pdf");
  });

  test("leaves long text, tokens and base64-encoded text untouched", () => {
    const text = Buffer.from("plain mail body ".repeat(2_000)).toString("base64");
    expect(findEmbeddedBinaries({ text: "x y z ".repeat(4_000), body: text })).toEqual([]);
    expect(decodeBase64Payload("short")).toBeNull();
  });

  test("sniffs common binary types and falls back on NUL bytes", () => {
    expect(sniffBinaryContentType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0]))).toBe("image/png");
    expect(sniffBinaryContentType(Buffer.from([1, 0, 2]))).toBe("application/octet-stream");
    expect(sniffBinaryContentType(Buffer.from("hello"))).toBeNull();
  });

  test("replaces a nested value without touching the original body", () => {
    const body = { a: [{ data: "x" }] };
    expect(replaceAtPath(body, ["a", 0, "data"], { $file: "fid_1" })).toEqual({
      a: [{ data: { $file: "fid_1" } }],
    });
    expect(body).toEqual({ a: [{ data: "x" }] });
    expect(replaceAtPath("raw", [], 1)).toBe(1);
    expect(replaceAtPath("raw", ["a"], 1)).toBe("raw");
  });

  test("builds a safe filename from a hint or the connector slug", () => {
    expect(
      embeddedFilename({ hint: "../AGB", content_type: "application/pdf", fallback_stem: "g" }),
    ).toBe("AGB.pdf");
    expect(
      embeddedFilename({ hint: null, content_type: "image/png", fallback_stem: "gmail-file" }),
    ).toBe("gmail-file.png");
  });
});
