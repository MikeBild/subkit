import { describe, expect, test } from "bun:test";
import sharp from "sharp";
import { PDF_PAGE_SEPARATOR, parseBinaryFile } from "../index.ts";
import { pdfStrategy } from "./pdf.ts";

const A4_300_DPI = { width: 2480, height: 3508 };

async function scannedPage(): Promise<string> {
  const { width, height } = A4_300_DPI;
  const pixels = Buffer.alloc(width * height * 3);
  for (let index = 0; index < pixels.length; index++) pixels[index] = (index * 2654435761) >>> 24;
  const jpeg = await sharp(pixels, { raw: { width, height, channels: 3 } })
    .jpeg({ quality: 30 })
    .toBuffer();
  return jpeg.toString("binary");
}

async function scannedPdf(captions: Array<string | null>): Promise<Buffer> {
  const jpeg = await scannedPage();
  const { width, height } = A4_300_DPI;
  const fontId = 3 + captions.length * 3;
  const pageIds = captions.map((_, index) => 3 + index * 3);
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    `2 0 obj\n<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${captions.length} >>\nendobj\n`,
  ];
  captions.forEach((caption, index) => {
    const id = pageIds[index]!;
    const text = caption === null ? "" : ` BT /F1 12 Tf 72 720 Td (${caption}) Tj ET`;
    const content = `q 595 0 0 842 0 0 cm /Scan Do Q${text}`;
    objects.push(
      `${id} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${id + 1} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> /XObject << /Scan ${id + 2} 0 R >> >> >>\nendobj\n`,
      `${id + 1} 0 obj\n<< /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj\n`,
      `${id + 2} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n${jpeg}\nendstream\nendobj\n`,
    );
  });
  objects.push(`${fontId} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`);
  const header = "%PDF-1.4\n%âãÏÓ\n";
  const offsets: number[] = [];
  let body = "";
  let offset = Buffer.byteLength(header, "binary");
  for (const object of objects) {
    offsets.push(offset);
    body += object;
    offset += Buffer.byteLength(object, "binary");
  }
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const item of offsets) xref += `${item.toString().padStart(10, "0")} 00000 n \n`;
  const xrefOffset = Buffer.byteLength(header + body, "binary");
  return Buffer.from(
    `${header}${body}${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
    "binary",
  );
}

async function peakRssGrowth(work: () => Promise<unknown>): Promise<number> {
  Bun.gc(true);
  const before = process.memoryUsage().rss;
  let peak = before;
  const sampler = setInterval(() => {
    peak = Math.max(peak, process.memoryUsage().rss);
  }, 2);
  try {
    await work();
  } finally {
    clearInterval(sampler);
  }
  return Math.max(peak, process.memoryUsage().rss) - before;
}

describe("pdf text extraction from scanned pages", () => {
  test("reads the text layer of every scanned page without decoding the scans", async () => {
    const captions = Array.from({ length: 6 }, (_, index) => `Contract page ${index + 1}`);
    const pdf = await scannedPdf(captions);
    await pdfStrategy.parse(await scannedPdf(["warm up"]));
    let text = "";
    const growth = await peakRssGrowth(async () => {
      const parsed = await pdfStrategy.parse(pdf);
      text = parsed.text;
      expect(parsed.pages).toBe(6);
    });
    expect(text.split(PDF_PAGE_SEPARATOR)).toEqual(captions);
    expect(growth).toBeLessThan(64 * 1024 * 1024);
  }, 120_000);

  test("a page that is only a scan yields an empty page, not an error", async () => {
    const parsed = await pdfStrategy.parse(await scannedPdf(["Cover letter", null, "Signature"]));
    expect(parsed.text.split(PDF_PAGE_SEPARATOR)).toEqual(["Cover letter", "", "Signature"]);
    expect(parsed.tables).toEqual([]);
  }, 120_000);

  test("the sandboxed parser reads a scanned document of many pages", async () => {
    const captions = Array.from({ length: 12 }, (_, index) => `Page ${index + 1}`);
    const parsed = await parseBinaryFile(await scannedPdf(captions), "pdf");
    if (parsed.format !== "pdf") throw new Error("expected a pdf result");
    expect(parsed.pages).toBe(12);
    expect(parsed.text.split(PDF_PAGE_SEPARATOR)).toEqual(captions);
  }, 180_000);
});
