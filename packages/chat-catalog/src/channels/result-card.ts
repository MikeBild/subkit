import { Actions, type CardChild, CardText, LinkButton, Table } from "chat";
import { assertNever } from "../cards/kinds.ts";
import type { CardLabels } from "../cards/labels.ts";
import type { ValueFormat } from "../catalog/record.ts";
import type { ResultFile, ResultPayload } from "../catalog/result.ts";
import { detectResult, formatBytes, type ResultTable } from "../catalog/result-detect.ts";
import { chartChildren } from "./viz-card.ts";

export const CHANNEL_ROWS = 20;
export const CHANNEL_COLUMNS = 8;
export const CHANNEL_TEXT = 1500;

const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

function cell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") return clip(JSON.stringify(value), 60);
  return clip(String(value), 120);
}

function tableOf(table: ResultTable, labels: CardLabels, caption?: string): CardChild[] {
  const columns = table.columns.slice(0, CHANNEL_COLUMNS);
  const rows = table.rows.slice(0, CHANNEL_ROWS);
  const more = table.rows.length - rows.length;
  return [
    Table({
      headers: columns,
      rows: rows.map((row) => columns.map((column) => cell(row[column]))),
      ...(caption ? { caption } : {}),
    }),
    ...(more > 0
      ? [CardText(labels.result.rows(rows.length, table.rows.length), { style: "muted" })]
      : []),
  ];
}

function withUnit(value: unknown, format: ValueFormat): string {
  if (typeof value !== "number") return cell(value);
  const style = format.format?.style;
  if (style === "percent") return `${value} %`;
  if (style === "currency") return `${value} ${format.format?.currency ?? ""}`.trim();
  if (style === "duration") return `${value} ms`;
  return format.unit ? `${value} ${format.unit}` : String(value);
}

const code = (text: string, language = "") =>
  CardText(`\`\`\`${language}\n${clip(text, CHANNEL_TEXT)}\n\`\`\``);

function fileOf(file: ResultFile, labels: CardLabels): CardChild[] {
  const meta = [file.name, file.mime, file.size === undefined ? undefined : formatBytes(file.size)]
    .filter(Boolean)
    .join(" · ");
  return [
    CardText(meta),
    ...(file.url.startsWith("https://")
      ? [Actions([LinkButton({ url: file.url, label: labels.result.download })])]
      : []),
  ];
}

export function resultChildren(payload: ResultPayload, labels: CardLabels): CardChild[] {
  const shape = detectResult(payload);
  switch (shape.format) {
    case "table":
    case "csv":
      return tableOf(shape.table, labels, payload.name);
    case "series":
      return [
        ...chartChildren(
          { ...shape.chart, title: shape.chart.title || labels.result.chart },
          labels,
        ),
        ...tableOf(shape.table, labels),
      ];
    case "sheets":
      return shape.sheets.slice(0, 3).flatMap((sheet) => {
        const columns = Object.keys(sheet.rows[0] ?? {});
        return columns.length > 0
          ? tableOf({ columns, rows: sheet.rows }, labels, sheet.name)
          : [CardText(`${sheet.name}: ${labels.empty}`, { style: "muted" })];
      });
    case "record": {
      const { headline, stats, fields } = shape.view;
      const lines = [...stats, ...fields].map(
        (entry) => `${entry.label}: ${withUnit(entry.value, entry.format)}`,
      );
      return [
        ...(headline ? [CardText(headline.text, { style: "bold" })] : []),
        ...(lines.length > 0 ? [CardText(clip(lines.join("\n"), CHANNEL_TEXT))] : []),
      ];
    }
    case "json":
      return [code(JSON.stringify(shape.value, null, 2), "json")];
    case "scalar":
      return [
        CardText(
          shape.value === null
            ? labels.result.none
            : typeof shape.value === "boolean"
              ? shape.value
                ? labels.result.yes
                : labels.result.no
              : String(shape.value),
          { style: "bold" },
        ),
      ];
    case "xml":
      return [code(shape.text, "xml")];
    case "html":
      return [CardText(labels.result.html, { style: "muted" }), code(shape.text, "html")];
    case "markdown":
    case "text":
      return [CardText(clip(shape.text, CHANNEL_TEXT))];
    case "pdf":
    case "image":
    case "audio":
    case "video":
    case "file":
      return fileOf(shape.file, labels);
    case "empty":
      return [CardText(labels.result.empty, { style: "muted" })];
    default:
      return assertNever(shape);
  }
}
