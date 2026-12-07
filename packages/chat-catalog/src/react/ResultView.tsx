import { Button } from "@ui/atoms/button";
import { Pill } from "@ui/atoms/pill";
import { useI18n } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";
import { formatVizValue, type VizLang } from "@ui/lib/viz";
import { FileTile } from "@ui/molecules/file-tile";
import { Popover, PopoverContent, PopoverTrigger } from "@ui/molecules/popover";
import { SegmentedControl } from "@ui/molecules/segmented-control";
import { StatRow } from "@ui/molecules/stat-tile";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@ui/molecules/tabs";
import { DataGrid } from "@ui/organisms/data-grid";
import { MarkdownDocument } from "@ui/organisms/markdown-document";
import { type TreeNode, TreeView } from "@ui/organisms/tree-view";
import { Check, Copy, FileImage, FileSpreadsheet, FileText, Film, Music } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { assertNever } from "../cards/kinds.ts";
import type { CardLabels } from "../cards/labels.ts";
import {
  type FieldTitles,
  fieldLabel,
  type RecordField,
  type RecordView,
} from "../catalog/record.ts";
import { type ResultFile, type ResultPayload, ResultPayloadSchema } from "../catalog/result.ts";
import {
  detectResult,
  formatBytes,
  type ResultShape,
  type ResultTable,
  rawText,
  type ScalarKind,
  scalarKind,
} from "../catalog/result-detect.ts";
import { ResultView } from "../catalog/subkit.ts";
import { isJsonObject } from "../protocol/json-pointer.ts";
import { useLabels, useText } from "./context.tsx";
import { entry } from "./registry.tsx";
import { ChartFigure, Pending, useData } from "./subkit-components.tsx";

export const RAW_LIMIT = 20_000;
const HTML_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'";

type Labels = CardLabels;

interface Formatter {
  readonly labels: Labels;
  readonly titles: FieldTitles;
  readonly lang: VizLang;
  readonly locale: string;
  readonly currency?: string | undefined;
}

function scalarText(value: unknown, kind: ScalarKind, f: Formatter): string {
  switch (kind) {
    case "null":
      return f.labels.result.none;
    case "boolean":
      return value ? f.labels.result.yes : f.labels.result.no;
    case "number":
      return new Intl.NumberFormat(f.locale).format(Number(value));
    case "currency":
      return new Intl.NumberFormat(f.locale, {
        style: "currency",
        currency: f.currency ?? "EUR",
      }).format(Number(value));
    case "date": {
      const text = String(value);
      const withTime = text.length > 10;
      return new Intl.DateTimeFormat(f.locale, {
        dateStyle: "medium",
        ...(withTime ? { timeStyle: "short" } : {}),
        ...(withTime ? {} : { timeZone: "UTC" }),
      }).format(new Date(text));
    }
    case "text":
      return String(value);
    default:
      return assertNever(kind);
  }
}

function leafText(value: unknown, f: Formatter): string {
  if (
    value === null ||
    typeof value === "boolean" ||
    typeof value === "number" ||
    typeof value === "string"
  )
    return scalarText(value, scalarKind(value), f);
  return JSON.stringify(value);
}

export function jsonNodes(value: unknown, f: Formatter, path = ""): TreeNode[] {
  const entries: [string, unknown][] = Array.isArray(value)
    ? value.map((item, index) => [String(index), item])
    : isJsonObject(value)
      ? Object.entries(value)
      : [];
  return entries.map(([key, item]) => {
    const id = `${path}/${key}`;
    if (Array.isArray(item))
      return {
        id,
        label: key,
        hint: f.labels.result.items(item.length),
        children: jsonNodes(item, f, id),
      };
    if (isJsonObject(item))
      return {
        id,
        label: key,
        hint: f.labels.result.fields(Object.keys(item).length),
        children: jsonNodes(item, f, id),
      };
    return { id, label: key, value: leafText(item, f) };
  });
}

export function xmlNodes(element: Element, path = ""): TreeNode {
  const id = `${path}/${element.tagName}`;
  const attributes = [...element.attributes].map((attribute) => ({
    id: `${id}@${attribute.name}`,
    label: `@${attribute.name}`,
    value: attribute.value,
  }));
  const children = [...element.children];
  const text = children.length === 0 ? (element.textContent ?? "").trim() : "";
  if (children.length === 0 && attributes.length === 0)
    return { id, label: element.tagName, value: text };
  return {
    id,
    label: element.tagName,
    children: [
      ...attributes,
      ...children.map((child, index) => xmlNodes(child, `${id}[${index}]`)),
      ...(text ? [{ id: `${id}#text`, label: "#text", value: text }] : []),
    ],
  };
}

function NestedChip({ value, f }: { value: object; f: Formatter }) {
  const count = Array.isArray(value) ? value.length : Object.keys(value).length;
  const hint = Array.isArray(value) ? f.labels.result.items(count) : f.labels.result.fields(count);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex max-w-full items-center rounded-full border bg-muted px-2 py-0.5 font-mono text-xs hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {Array.isArray(value) ? `[${count}]` : `{${count}}`}
          <span className="sr-only"> {hint}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent aria-label={hint} className="max-h-80 w-80 overflow-auto">
        <TreeView nodes={jsonNodes(value, f)} label={hint} />
      </PopoverContent>
    </Popover>
  );
}

function Cell({ value, f }: { value: unknown; f: Formatter }) {
  if (value === null || value === undefined)
    return <span className="text-muted-foreground">–</span>;
  if (typeof value === "object") return <NestedChip value={value} f={f} />;
  return <>{leafText(value, f)}</>;
}

function Grid({ table, label, f }: { table: ResultTable; label: string; f: Formatter }) {
  const numeric = (key: string) => table.rows.some((row) => typeof row[key] === "number");
  return (
    <DataGrid
      label={label}
      columns={table.columns.map((key) => ({
        key,
        label:
          key === "value" && table.columns.length === 1
            ? f.labels.result.value
            : (f.titles[key] ?? fieldLabel(key)),
        align: numeric(key) ? "right" : "left",
      }))}
      rows={table.rows}
      renderCell={(value) => <Cell value={value} f={f} />}
    />
  );
}

function XmlTree({ text, f }: { text: string; f: Formatter }) {
  const root = useMemo(() => {
    const document = new DOMParser().parseFromString(text, "application/xml");
    return document.querySelector("parsererror") ? null : document.documentElement;
  }, [text]);
  if (!root) return <p className="text-sm text-destructive-ink">{f.labels.result.invalidXml}</p>;
  return <TreeView nodes={[xmlNodes(root)]} label={root.tagName} openDepth={2} />;
}

function useObjectUrl(url: string): string | null {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  useEffect(() => {
    const match = /^data:([^;,]+);base64,(.*)$/.exec(url);
    if (!match?.[2]) return;
    const bytes = Uint8Array.from(atob(match[2]), (char) => char.charCodeAt(0));
    const next = URL.createObjectURL(new Blob([bytes], { type: match[1] ?? "" }));
    setObjectUrl(next);
    return () => {
      URL.revokeObjectURL(next);
      setObjectUrl(null);
    };
  }, [url]);
  return url.startsWith("data:") ? objectUrl : url;
}

const FILE_ICON = {
  pdf: FileText,
  image: FileImage,
  audio: Music,
  video: Film,
  file: FileSpreadsheet,
} as const;

function fileMeta(file: ResultFile, f: Formatter): string {
  return [file.mime, file.size === undefined ? undefined : formatBytes(file.size, f.locale)]
    .filter(Boolean)
    .join(" · ");
}

function Download({
  file,
  format,
  f,
}: {
  file: ResultFile;
  format: keyof typeof FILE_ICON;
  f: Formatter;
}) {
  const href = useObjectUrl(file.url) ?? undefined;
  return (
    <FileTile
      name={file.name}
      meta={fileMeta(file, f)}
      href={href}
      icon={FILE_ICON[format]}
      downloadLabel={f.labels.result.download}
    />
  );
}

function Media({
  file,
  format,
  f,
}: {
  file: ResultFile;
  format: "pdf" | "image" | "audio" | "video";
  f: Formatter;
}) {
  const src = useObjectUrl(file.url);
  if (!src) return <Pending label={f.labels.loading} />;
  switch (format) {
    case "pdf":
      return (
        <object
          data={src}
          type="application/pdf"
          title={file.name}
          className="h-96 w-full rounded-md border"
        >
          <p className="p-3 text-sm text-muted-foreground">{file.name}</p>
        </object>
      );
    case "image":
      return (
        <img
          src={src}
          alt={file.name}
          className="max-h-96 max-w-full rounded-md border object-contain"
        />
      );
    case "audio":
      return (
        <audio controls preload="none" src={src} title={file.name} className="w-full">
          <track kind="captions" />
        </audio>
      );
    case "video":
      return (
        <video
          controls
          preload="none"
          src={src}
          title={file.name}
          className="max-h-96 w-full rounded-md border"
        >
          <track kind="captions" />
        </video>
      );
    default:
      return assertNever(format);
  }
}

function FieldValue({ field, f }: { field: RecordField; f: Formatter }) {
  if (typeof field.value === "number" && (field.format.unit || field.format.format))
    return <>{formatVizValue(field.value, f.lang, field.format)}</>;
  return <Cell value={field.value} f={f} />;
}

function RecordBody({ view, f }: { view: RecordView; f: Formatter }) {
  return (
    <div className="flex min-w-0 flex-col gap-4" data-slot="result-record">
      {view.headline ? (
        <p className="break-words text-base font-semibold" data-testid="result-record-headline">
          {view.headline.text}
        </p>
      ) : null}
      {view.stats.length > 0 ? (
        <StatRow
          label={f.labels.result.stats}
          stats={view.stats.map((stat) => ({
            label: f.titles[stat.key] ?? stat.label,
            value: stat.value,
            unit: stat.format.unit,
            format: stat.format.format,
          }))}
        />
      ) : null}
      {view.fields.length > 0 ? (
        <dl
          aria-label={f.labels.result.details}
          className="grid min-w-0 grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)] sm:gap-y-2"
        >
          {view.fields.map((field) => (
            <div key={field.key} className="contents">
              <dt className="min-w-0 break-words text-muted-foreground">
                {f.titles[field.key] ?? field.label}
              </dt>
              <dd className="mb-2 min-w-0 break-words sm:mb-0">
                <FieldValue field={field} f={f} />
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
    </div>
  );
}

type SeriesChart = Extract<ResultShape, { format: "series" }>["chart"];

function labelledChart(chart: SeriesChart, titles: FieldTitles): SeriesChart {
  if (chart.type !== "bar" && chart.type !== "line" && chart.type !== "area") return chart;
  const label = (key: string) => titles[key] ?? fieldLabel(key);
  return {
    ...chart,
    ...(chart.xLabel ? { xLabel: label(chart.xLabel) } : {}),
    series: chart.series.map((series) => ({ ...series, name: label(series.name) })),
  };
}

export function shapeHint(shape: ResultShape, labels: Labels): string {
  const hint = labels.result.shape;
  switch (shape.format) {
    case "record":
      return hint.record(Object.keys(shape.value).length);
    case "table":
    case "csv":
      return hint.list(shape.table.rows.length);
    case "series":
      return shape.chart.type === "line" && "dates" in shape.chart && shape.chart.dates
        ? hint.timeSeries(shape.table.rows.length)
        : hint.series(shape.table.rows.length);
    case "sheets":
      return hint.sheets(shape.sheets.length);
    case "json":
    case "xml":
      return hint.structure;
    case "scalar":
      return hint.value;
    case "markdown":
    case "text":
      return hint.text;
    case "html":
      return hint.page;
    case "pdf":
    case "image":
    case "audio":
    case "video":
    case "file":
      return hint.file;
    case "empty":
      return hint.empty;
    default:
      return assertNever(shape);
  }
}

function Body({ shape, payload, f }: { shape: ResultShape; payload: ResultPayload; f: Formatter }) {
  const name = payload.name ?? f.labels.result.table;
  switch (shape.format) {
    case "table":
    case "csv":
      return <Grid table={shape.table} label={name} f={f} />;
    case "series":
      return (
        <Tabs defaultValue="chart">
          <TabsList>
            <TabsTrigger value="chart">{f.labels.result.chart}</TabsTrigger>
            <TabsTrigger value="table">{f.labels.result.table}</TabsTrigger>
          </TabsList>
          <TabsContent value="chart">
            <ChartFigure
              chart={labelledChart(
                shape.chart.title ? shape.chart : { ...shape.chart, title: name },
                f.titles,
              )}
            />
          </TabsContent>
          <TabsContent value="table">
            <Grid table={shape.table} label={name} f={f} />
          </TabsContent>
        </Tabs>
      );
    case "sheets":
      return (
        <Tabs defaultValue="0">
          <TabsList aria-label={f.labels.result.sheets}>
            {shape.sheets.map((sheet, index) => (
              <TabsTrigger key={sheet.name} value={String(index)}>
                {sheet.name}
              </TabsTrigger>
            ))}
          </TabsList>
          {shape.sheets.map((sheet, index) => (
            <TabsContent key={sheet.name} value={String(index)}>
              <Grid
                table={{ columns: Object.keys(sheet.rows[0] ?? {}), rows: sheet.rows }}
                label={sheet.name}
                f={f}
              />
            </TabsContent>
          ))}
        </Tabs>
      );
    case "record":
      return <RecordBody view={shape.view} f={f} />;
    case "json":
      return <TreeView nodes={jsonNodes(shape.value, f)} label={name} />;
    case "scalar":
      return (
        <p className="text-2xl font-semibold tabular-nums" data-kind={shape.kind}>
          {scalarText(shape.value, shape.kind, f)}
        </p>
      );
    case "xml":
      return <XmlTree text={shape.text} f={f} />;
    case "html":
      return (
        <iframe
          title={payload.name ?? f.labels.result.html}
          sandbox=""
          referrerPolicy="no-referrer"
          srcDoc={`<!doctype html><meta http-equiv="Content-Security-Policy" content="${HTML_CSP}">${shape.text}`}
          className="h-80 w-full rounded-md border bg-white"
        />
      );
    case "markdown":
      return <MarkdownDocument text={shape.text} compact toolbar={false} toc={false} />;
    case "text":
      return <pre className="whitespace-pre-wrap break-words font-mono text-sm">{shape.text}</pre>;
    case "pdf":
    case "image":
    case "audio":
    case "video":
      return (
        <div className="flex flex-col gap-2">
          <Media file={shape.file} format={shape.format} f={f} />
          <Download file={shape.file} format={shape.format} f={f} />
        </div>
      );
    case "file":
      return <Download file={shape.file} format="file" f={f} />;
    case "empty":
      return <p className="text-sm text-muted-foreground">{f.labels.result.empty}</p>;
    default:
      return assertNever(shape);
  }
}

function CopyButton({ text, labels }: { text: string; labels: Labels }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => setCopied(true));
      }}
    >
      {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
      {copied ? labels.result.copied : labels.result.copy}
    </Button>
  );
}

function Raw({ text, labels }: { text: string; labels: Labels }) {
  const [all, setAll] = useState(false);
  const shown = all ? text : text.slice(0, RAW_LIMIT);
  return (
    <div className="flex flex-col gap-2">
      <textarea
        readOnly
        aria-label={labels.result.raw}
        value={shown}
        rows={Math.min(20, Math.max(3, shown.split("\n").length))}
        className="max-h-96 w-full resize-y rounded-md border bg-muted p-3 font-mono text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      {text.length > RAW_LIMIT ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="self-start"
          onClick={() => setAll(!all)}
        >
          {all ? labels.result.showLess : labels.result.showAll(text.length)}
        </Button>
      ) : null}
    </div>
  );
}

export function ResultViewer({
  payload,
  label,
  heading,
  compact = false,
  fieldTitles,
  className,
}: {
  payload: ResultPayload;
  label?: string | undefined;
  heading?: "h2" | "h3" | undefined;
  compact?: boolean | undefined;
  fieldTitles?: FieldTitles | undefined;
  className?: string | undefined;
}): ReactNode {
  const { t, lang } = useI18n();
  const labels = t.catalog;
  const [mode, setMode] = useState<"view" | "raw">("view");
  const shape = useMemo(() => detectResult(payload), [payload]);
  const raw = useMemo(() => rawText(payload), [payload]);
  const f: Formatter = {
    labels,
    titles: fieldTitles ?? {},
    lang,
    locale: lang === "de" ? "de-DE" : "en-US",
    currency: payload.currency,
  };
  const title = label || payload.name || labels.result.heading;
  const Title = heading ?? "span";
  return (
    <article
      aria-label={title}
      data-slot="result-view"
      data-format={shape.format}
      className={cn("flex min-w-0 flex-col", compact ? "gap-3" : "gap-4", className)}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
          <Title
            className={cn(
              "min-w-0 truncate",
              compact ? "text-sm font-medium" : "text-base font-semibold",
            )}
          >
            {title}
          </Title>
          <span className="text-xs text-muted-foreground" data-testid="result-view-hint">
            {shapeHint(shape, labels)}
          </span>
        </span>
        {payload.truncated ? <Pill tone="warning">{labels.result.truncated}</Pill> : null}
        <span className="ml-auto flex items-center gap-1">
          <SegmentedControl
            label={title}
            value={mode}
            onValueChange={(next) => setMode(next === "raw" ? "raw" : "view")}
            options={[
              { value: "view", label: labels.result.view },
              { value: "raw", label: labels.result.raw },
            ]}
          />
          <CopyButton text={raw} labels={labels} />
        </span>
      </div>
      {mode === "raw" ? (
        <Raw text={raw} labels={labels} />
      ) : (
        <Body shape={shape} payload={payload} f={f} />
      )}
    </article>
  );
}

export const ResultViewEntry = entry(ResultView, ({ node, scope }) => {
  const labels = useLabels();
  const label = useText(node.label ?? "", scope);
  const payload = useData(ResultPayloadSchema, node.result, scope);
  if (!payload) return <Pending label={labels.loading} />;
  return <ResultViewer payload={payload} label={label} />;
});
