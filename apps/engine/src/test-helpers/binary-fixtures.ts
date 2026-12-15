import { Buffer } from "node:buffer";
import { deflateRawSync } from "node:zlib";
import * as XLSX from "xlsx";

export function buildPdfFixture(text: string): Buffer {
  const escaped = text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
    `4 0 obj\n<< /Length ${20 + escaped.length} >>\nstream\nBT /F1 24 Tf 72 720 Td (${escaped}) Tj ET\nendstream\nendobj\n`,
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
  ];
  const header = "%PDF-1.4\n%âãÏÓ\n";
  const offsets: number[] = [];
  let body = "";
  let runningOffset = Buffer.byteLength(header, "binary");
  for (const obj of objects) {
    offsets.push(runningOffset);
    body += obj;
    runningOffset += Buffer.byteLength(obj, "binary");
  }
  const xrefOffset = Buffer.byteLength(header + body, "binary");
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) {
    xref += `${off.toString().padStart(10, "0")} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(header + body + xref + trailer, "binary");
}

export function buildPasswordProtectedPdfFixture(): Buffer {
  return Buffer.from(
    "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",
    "base64",
  );
}

export async function buildDocxFixture(heading: string, paragraph: string): Promise<Buffer> {
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>${heading}</w:t></w:r></w:p>
    <w:p><w:r><w:t>${paragraph}</w:t></w:r></w:p>
  </w:body>
</w:document>`;
  return buildZip([
    { name: "[Content_Types].xml", data: contentTypes },
    { name: "_rels/.rels", data: rels },
    { name: "word/document.xml", data: doc },
  ]);
}

export function buildPdfTableFixture(rows: string[][], ruled = true): Buffer {
  const esc = (t: string) => t.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const xs = [72, 220, 380];
  const x0 = 60;
  const x1 = 460;
  const rowH = 20;
  const top = 712;
  let stream = ruled ? "0.5 w\n" : "";
  if (ruled) {
    for (let r = 0; r <= rows.length; r += 1) {
      const y = top - r * rowH;
      stream += `${x0} ${y} m ${x1} ${y} l S\n`;
    }
    for (const x of [x0, 210, 370, x1]) {
      stream += `${x} ${top} m ${x} ${top - rows.length * rowH} l S\n`;
    }
  }
  stream += "BT /F1 12 Tf\n";
  rows.forEach((row, r) => {
    const y = top - r * rowH - 14;
    row.forEach((cellText, c) => {
      stream += `1 0 0 1 ${xs[c]} ${y} Tm (${esc(cellText)}) Tj\n`;
    });
  });
  stream += "ET";
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
    `4 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`,
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
  ];
  const header = "%PDF-1.4\n%âãÏÓ\n";
  const offsets: number[] = [];
  let body = "";
  let runningOffset = Buffer.byteLength(header, "binary");
  for (const obj of objects) {
    offsets.push(runningOffset);
    body += obj;
    runningOffset += Buffer.byteLength(obj, "binary");
  }
  const xrefOffset = Buffer.byteLength(header + body, "binary");
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) {
    xref += `${off.toString().padStart(10, "0")} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(header + body + xref + trailer, "binary");
}

export function buildPdfPagesFixture(texts: string[], paddingBytes = 0): Buffer {
  const esc = (text: string) =>
    text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const pageIds = texts.map((_, index) => 3 + index * 2);
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    `2 0 obj\n<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${texts.length} >>\nendobj\n`,
  ];
  texts.forEach((text, index) => {
    const pageId = pageIds[index]!;
    const contentsId = pageId + 1;
    const stream = `BT /F1 24 Tf 72 720 Td (${esc(text)}) Tj ET`;
    objects.push(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${contentsId} 0 R /Resources << /Font << /F1 ${pageIds.at(-1)! + 2} 0 R >> >> >>\nendobj\n`,
      `${contentsId} 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`,
    );
  });
  const fontId = pageIds.at(-1)! + 2;
  objects.push(`${fontId} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`);
  const header = `%PDF-1.4\n%âãÏÓ\n${paddingBytes > 0 ? `%${"x".repeat(paddingBytes)}\n` : ""}`;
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

export function buildXlsxFixture(sheets: Record<string, Array<Record<string, unknown>>>): Buffer {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) {
    const ws = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  const out = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
  return Buffer.from(out);
}

export async function buildPptxFixture(slideTexts: string[]): Promise<Buffer> {
  const slideOverrides = slideTexts
    .map(
      (_, i) =>
        `  <Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`,
    )
    .join("\n");
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
${slideOverrides}
</Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`;
  const presentation = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>`;
  const files: Array<{ name: string; data: string }> = [
    { name: "[Content_Types].xml", data: contentTypes },
    { name: "_rels/.rels", data: rels },
    { name: "ppt/presentation.xml", data: presentation },
  ];
  for (let i = 0; i < slideTexts.length; i += 1) {
    const slideXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:sp>
        <p:txBody>
          <a:p><a:r><a:t>${slideTexts[i]}</a:t></a:r></a:p>
        </p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:sld>`;
    files.push({ name: `ppt/slides/slide${i + 1}.xml`, data: slideXml });
  }
  return buildZip(files);
}

interface ZipEntry {
  name: string;
  data: string | Buffer;
}

export function buildZipFixture(entries: ZipEntry[]): Buffer {
  return buildZip(entries);
}

function buildZip(entries: ZipEntry[]): Buffer {
  const localBlocks: Buffer[] = [];
  const centralBlocks: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const raw = typeof entry.data === "string" ? Buffer.from(entry.data, "utf8") : entry.data;
    const compressed = deflateRawSync(raw);
    const crc = crc32(raw);
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);
    const local = Buffer.concat([localHeader, nameBuf, compressed]);
    localBlocks.push(local);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);
    const central = Buffer.concat([centralHeader, nameBuf]);
    centralBlocks.push(central);

    offset += local.length;
  }
  const centralStart = offset;
  const central = Buffer.concat(centralBlocks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(central.length, 12);
  eocd.writeUInt32LE(centralStart, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([Buffer.concat(localBlocks), central, eocd]);
}

const CRC_TABLE: number[] = (() => {
  const t: number[] = new Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = (CRC_TABLE[(c ^ (buf[i] ?? 0)) & 0xff] ?? 0) ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}
