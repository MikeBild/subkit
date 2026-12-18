import { escapeMarkdownTableCell } from "@shared/markdown-escape.ts";
import {
  BinaryParseError,
  DetectionPriority,
  type FileParsingStrategy,
  PARSER_TIMEOUT_MS,
  withParserTimeout,
} from "./strategy.ts";

const PDF_MAGIC = Buffer.from([0x25, 0x50, 0x44, 0x46]);
const ROW_TOLERANCE = 2;
const COLUMN_TOLERANCE = 8;
const DRAW_MOVE_TO = 0;
const DRAW_LINE_TO = 1;
const DRAW_RECTANGLE = 5;
export const PDF_PAGE_SEPARATOR = "\n\n---\n\n";

export interface PdfPageTables {
  page: number;
  tables: string[][][];
}

export interface PdfParseOutput {
  format: "pdf";
  text: string;
  pages: number;
  tables: PdfPageTables[];
}

function tableToMarkdown(rows: string[][]): string {
  if (rows.length === 0) return "";
  const header = rows[0] ?? [];
  const lines = [
    `| ${header.map(escapeMarkdownTableCell).join(" | ")} |`,
    `| ${header.map(() => "---").join(" | ")} |`,
    ...rows.slice(1).map((r) => `| ${r.map(escapeMarkdownTableCell).join(" | ")} |`),
  ];
  return lines.join("\n");
}

interface PdfTextItem {
  str?: string;
  transform?: readonly number[];
  hasEOL?: boolean;
}

interface PdfPage {
  getTextContent(): Promise<{ items: unknown[] }>;
  getOperatorList(): Promise<{ fnArray: number[]; argsArray: unknown[] }>;
  cleanup(): boolean;
}

interface PdfDocument {
  numPages: number;
  getPage(pageNumber: number): Promise<PdfPage>;
  cleanup(): void;
}

interface PdfLoadingTask {
  promise: Promise<PdfDocument>;
  destroy(): Promise<void>;
}

interface PdfjsModule {
  getDocument(input: {
    data: Uint8Array;
    disableWorker: boolean;
    useSystemFonts: boolean;
    maxImageSize: number;
    ignoreErrors: boolean;
    isEvalSupported: boolean;
    verbosity: number;
  }): PdfLoadingTask;
  OPS: { constructPath: number; stroke: number };
}

interface PositionedText {
  text: string;
  x: number;
  y: number;
  endsLine: boolean;
}

interface TableBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

interface LineSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function positionedText(items: unknown[]): PositionedText[] {
  return items.flatMap((item) => {
    const { str, transform, hasEOL } = item as PdfTextItem;
    if (!str || !transform || transform.length < 6) return [];
    return [{ text: str, x: transform[4] ?? 0, y: transform[5] ?? 0, endsLine: hasEOL === true }];
  });
}

function textForPage(items: PositionedText[]): string {
  const lines: string[] = [];
  let line = "";
  for (const item of items) {
    line += item.text;
    if (item.endsLine) {
      lines.push(line);
      line = "";
    }
  }
  if (line) lines.push(line);
  return lines.join("\n");
}

function sameCoordinate(left: number, right: number): boolean {
  return Math.abs(left - right) <= ROW_TOLERANCE;
}

function lineSegments(path: unknown): LineSegment[] {
  if (!Array.isArray(path) || path.length < 2) return [];
  const subPaths = Array.isArray(path[1]) ? path[1] : [path[1]];
  const segments: LineSegment[] = [];
  for (const subPath of subPaths) {
    if (!ArrayBuffer.isView(subPath)) continue;
    const commands = subPath as unknown as ArrayLike<number>;
    let index = 0;
    let x = 0;
    let y = 0;
    while (index < commands.length) {
      const command = commands[index++];
      if (command === DRAW_MOVE_TO) {
        x = Number(commands[index++]);
        y = Number(commands[index++]);
      } else if (command === DRAW_LINE_TO) {
        const nextX = Number(commands[index++]);
        const nextY = Number(commands[index++]);
        segments.push({ x1: x, y1: y, x2: nextX, y2: nextY });
        x = nextX;
        y = nextY;
      } else if (command === DRAW_RECTANGLE) {
        const x1 = Number(commands[index++]);
        const y1 = Number(commands[index++]);
        const x2 = x1 + Number(commands[index++]);
        const y2 = y1 + Number(commands[index++]);
        segments.push(
          { x1, y1, x2, y2: y1 },
          { x1: x2, y1, x2, y2 },
          { x1: x2, y1: y2, x2: x1, y2 },
          { x1, y1: y2, x2: x1, y2: y1 },
        );
        x = x1;
        y = y1;
      }
    }
  }
  return segments;
}

function tableBounds(
  operatorList: { fnArray: number[]; argsArray: unknown[] },
  ops: PdfjsModule["OPS"],
): TableBounds | null {
  const segments = operatorList.fnArray.flatMap((operation, index) => {
    const path = operatorList.argsArray[index];
    return operation === ops.constructPath && Array.isArray(path) && path[0] === ops.stroke
      ? lineSegments(path)
      : [];
  });
  const horizontal = segments.filter((line) => sameCoordinate(line.y1, line.y2));
  const vertical = segments.filter((line) => sameCoordinate(line.x1, line.x2));
  if (horizontal.length < 3 || vertical.length < 3) return null;

  const minX = Math.min(...vertical.map((line) => line.x1));
  const maxX = Math.max(...vertical.map((line) => line.x1));
  const minY = Math.min(...horizontal.map((line) => line.y1));
  const maxY = Math.max(...horizontal.map((line) => line.y1));
  const horizontalRules = horizontal.filter(
    (line) =>
      sameCoordinate(Math.min(line.x1, line.x2), minX) &&
      sameCoordinate(Math.max(line.x1, line.x2), maxX),
  );
  const verticalRules = vertical.filter(
    (line) =>
      sameCoordinate(Math.min(line.y1, line.y2), minY) &&
      sameCoordinate(Math.max(line.y1, line.y2), maxY),
  );
  return horizontalRules.length >= 3 && verticalRules.length >= 3
    ? { minX, maxX, minY, maxY }
    : null;
}

function tablesForPage(items: PositionedText[], bounds: TableBounds | null): string[][][] {
  if (!bounds) return [];
  const groups: PositionedText[][] = [];
  const tableItems = items.filter(
    (item) =>
      item.text.trim() &&
      item.x > bounds.minX &&
      item.x < bounds.maxX &&
      item.y > bounds.minY &&
      item.y < bounds.maxY,
  );
  for (const item of [...tableItems].sort((left, right) => right.y - left.y || left.x - right.x)) {
    const row = groups.find((candidate) => Math.abs(candidate[0]!.y - item.y) <= ROW_TOLERANCE);
    if (row) row.push(item);
    else groups.push([item]);
  }
  const rows = groups
    .map((group) => group.sort((left, right) => left.x - right.x))
    .filter((group) => group.length >= 2);
  if (rows.length < 2) return [];
  const columns = rows[0]!.map((item) => item.x);
  if (columns.length < 2 || rows.some((row) => row.length !== columns.length)) return [];
  if (
    rows.some((row) =>
      row.some((item, index) => Math.abs(item.x - columns[index]!) > COLUMN_TOLERANCE),
    )
  )
    return [];
  return [rows.map((row) => row.map((item) => item.text))];
}

async function parsePage(
  document: PdfDocument,
  page: number,
  ops: PdfjsModule["OPS"],
): Promise<{ text: string; tables: string[][][] }> {
  const pdfPage = await document.getPage(page);
  try {
    const content = await pdfPage.getTextContent();
    const items = positionedText(content.items);
    if (!items.some((item) => item.text.trim())) return { text: "", tables: [] };
    const operators = await pdfPage.getOperatorList();
    return { text: textForPage(items), tables: tablesForPage(items, tableBounds(operators, ops)) };
  } finally {
    pdfPage.cleanup();
  }
}

async function loadPdfjs(): Promise<PdfjsModule> {
  return (await import("pdfjs-dist/legacy/build/pdf.mjs")) as unknown as PdfjsModule;
}

async function loadPdfjsWorker(): Promise<void> {
  const runtime = globalThis as { pdfjsWorker?: unknown };
  if (!runtime.pdfjsWorker)
    runtime.pdfjsWorker = await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
}

export const pdfStrategy: FileParsingStrategy<PdfParseOutput> = {
  format: "pdf",
  priority: DetectionPriority.BINARY_SIGNATURE,

  canHandle(buffer: Buffer): boolean {
    if (buffer.length < PDF_MAGIC.length) return false;
    return buffer.subarray(0, PDF_MAGIC.length).equals(PDF_MAGIC);
  },

  async parse(buffer: Buffer): Promise<PdfParseOutput> {
    return withParserTimeout("pdf", PARSER_TIMEOUT_MS.pdf, async () => {
      let task: PdfLoadingTask | undefined;
      let document: PdfDocument | undefined;
      try {
        const pdfjs = await loadPdfjs();
        await loadPdfjsWorker();
        task = pdfjs.getDocument({
          data: new Uint8Array(buffer),
          disableWorker: true,
          useSystemFonts: true,
          maxImageSize: 0,
          ignoreErrors: true,
          isEvalSupported: false,
          verbosity: 0,
        });
        document = await task.promise;
        const pages: Array<{ text: string; tables: string[][][] }> = [];
        for (let page = 1; page <= document.numPages; page++) {
          pages.push(await parsePage(document, page, pdfjs.OPS));
        }
        const tablePages = pages.flatMap((page, index) =>
          page.tables.length > 0 ? [{ page: index + 1, tables: page.tables }] : [],
        );
        const text = pages
          .map((page) => {
            const rendered = page.tables.map(tableToMarkdown).filter(Boolean).join("\n\n");
            return rendered ? `${page.text}\n\n${rendered}` : page.text;
          })
          .join(PDF_PAGE_SEPARATOR);
        return { format: "pdf", text, pages: document.numPages, tables: tablePages };
      } catch (err) {
        throw new BinaryParseError("pdf", "pdf: failed to extract text", { cause: err });
      } finally {
        try {
          document?.cleanup();
        } catch {}
        await task?.destroy().catch(() => undefined);
      }
    });
  },
};
