import type { Meta, StoryObj } from "@storybook/react-vite";
import { de } from "@ui/i18n/de";
import { en } from "@ui/i18n/en";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { RECORD_OUTPUT_SCHEMA, RESULT_SAMPLES } from "../cards/result-samples.ts";
import { cardToSurface } from "../cards/to-surface.ts";
import { schemaFieldTitles } from "../catalog/record.ts";
import { ResultViewer } from "./ResultView.tsx";
import { SurfacePlayer } from "./SurfacePlayer.tsx";

const labels = de.catalog;
const r = labels.result;
const rEn = en.catalog.result;

const meta = {
  title: "Catalog/ResultView",
  component: ResultViewer,
  tags: ["visual"],
  args: { payload: RESULT_SAMPLES.object },
  decorators: [
    (Story) => (
      <div className="max-w-2xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ResultViewer>;

export default meta;
type Story = StoryObj<typeof meta>;

const view = (canvasElement: HTMLElement) => within(canvasElement);

export const RecordWithDeclaredTitles: Story = {
  args: {
    payload: RESULT_SAMPLES.record,
    label: r.heading,
    fieldTitles: schemaFieldTitles(RECORD_OUTPUT_SCHEMA, "de"),
  },
  play: async ({ canvasElement }) => {
    const stats = view(canvasElement).getByRole("list", { name: r.stats });
    await expect(within(stats).getByText("H\u00f6chsttemperatur")).toBeVisible();
    await expect(within(stats).getByText("Regenrisiko")).toBeVisible();
    await expect(within(stats).getByText(/^6,1\s\u00b0C$/)).toBeVisible();
    await expect(within(stats).queryByText("Hoechsttemperatur")).toBeNull();
  },
};

export const RecordWithDeclaredTitlesEnglish: Story = {
  globals: { locale: "en" },
  args: {
    payload: RESULT_SAMPLES.record,
    label: en.catalog.result.heading,
    fieldTitles: schemaFieldTitles(RECORD_OUTPUT_SCHEMA, "en"),
  },
  play: async ({ canvasElement }) => {
    const stats = view(canvasElement).getByRole("list", { name: en.catalog.result.stats });
    await expect(within(stats).getByText("High")).toBeVisible();
    await expect(within(stats).getByText("Chance of rain")).toBeVisible();
  },
};

export const Record: Story = {
  args: { payload: RESULT_SAMPLES.record, label: r.heading },
  play: async ({ canvasElement }) => {
    const canvas = view(canvasElement);
    await expect(canvas.getByText(r.shape.record(5))).toBeVisible();
    await expect(canvas.getByTestId("result-record-headline")).toHaveTextContent("Leichter Regen");
    const stats = canvas.getByRole("list", { name: r.stats });
    await expect(within(stats).getAllByRole("listitem")).toHaveLength(3);
    await expect(within(stats).getByText("Hoechsttemperatur")).toBeVisible();
    await expect(within(stats).getByText(/^6,1\s°C$/)).toBeVisible();
    await expect(within(stats).getByText(/^100\s%$/)).toBeVisible();
    await expect(canvas.getByText("Datum")).toBeVisible();
    await expect(canvas.queryByText(/hoechsttemperatur_c/)).toBeNull();
    await userEvent.click(canvas.getByRole("radio", { name: r.raw }));
    const raw = canvas.getByRole("textbox", { name: r.raw }) as HTMLTextAreaElement;
    await expect(raw.value).toContain('"hoechsttemperatur_c": 6.1');
  },
};

export const RecordEnglish: Story = {
  args: { payload: RESULT_SAMPLES.record, label: rEn.heading },
  globals: { locale: "en" },
  play: async ({ canvasElement }) => {
    const canvas = view(canvasElement);
    await expect(canvas.getByText(rEn.shape.record(5))).toBeVisible();
    const stats = canvas.getByRole("list", { name: rEn.stats });
    await expect(within(stats).getByText(/^6\.1\s°C$/)).toBeVisible();
    await expect(within(stats).getByText(/^100\s?%$/)).toBeVisible();
  },
};

export const RecordWithNestedFields: Story = {
  play: async ({ canvasElement }) => {
    const canvas = view(canvasElement);
    await expect(canvas.getByTestId("result-record-headline")).toHaveTextContent("Acme GmbH");
    await expect(canvas.getByText("Revenue")).toBeVisible();
    await expect(canvas.getByText(r.yes)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: /\{3\}/ }));
    const body = within(canvasElement.ownerDocument.body);
    const dialog = await body.findByRole("dialog");
    await waitFor(() => expect(within(dialog).getByText("Berlin")).toBeVisible());
    await userEvent.keyboard("{Escape}");
  },
};

export const JsonObject: Story = {
  args: { payload: RESULT_SAMPLES.nested },
  play: async ({ canvasElement }) => {
    const canvas = view(canvasElement);
    await expect(canvas.getByText(r.shape.structure)).toBeVisible();
    await expect(canvas.getByText("ord_7")).toBeVisible();
    const customer = canvas.getByRole("button", { name: "customer" });
    await expect(customer).toHaveAttribute("aria-expanded", "true");
    await expect(canvas.getByText("Berlin")).toBeVisible();
    await userEvent.click(customer);
    await expect(canvas.queryByText("Berlin")).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "0" }));
    await expect(canvas.getByText("A-1")).toBeVisible();
  },
};

export const ArrayOfObjectsVirtualized: Story = {
  args: { payload: RESULT_SAMPLES.table },
  play: async ({ canvasElement }) => {
    const canvas = view(canvasElement);
    const region = canvas.getByRole("region", { name: "invoices.json" });
    await expect(region.querySelectorAll("tbody tr[aria-rowindex]").length).toBeLessThan(80);
    await expect(canvas.getByText(r.shape.list(240))).toBeVisible();
    await expect(canvas.getByText(r.rows(240, 240))).toBeVisible();
    await userEvent.type(canvas.getByRole("searchbox", { name: r.filter }), "INV-1239");
    await waitFor(() => expect(canvas.getByText(r.rows(1, 240))).toBeVisible());
    await userEvent.clear(canvas.getByRole("searchbox", { name: r.filter }));
    await userEvent.click(canvas.getByRole("button", { name: r.sortBy("Amount") }));
    await userEvent.click(canvas.getByRole("button", { name: r.sortBy("Amount") }));
    const header = canvas.getByRole("button", { name: r.sortBy("Amount") }).closest("th");
    await expect(header).toHaveAttribute("aria-sort", "descending");
    await expect(canvas.getAllByRole("button", { name: /\[2\]/ }).length).toBeGreaterThan(0);
  },
};

export const NestedValueChip: Story = {
  args: { payload: RESULT_SAMPLES.table },
  play: async ({ canvasElement }) => {
    const canvas = view(canvasElement);
    const chip = canvas.getAllByRole("button", { name: /\{2\}/ })[0];
    if (!chip) throw new Error("chip missing");
    await userEvent.click(chip);
    const body = within(canvasElement.ownerDocument.body);
    const dialog = await body.findByRole("dialog");
    await waitFor(() => expect(within(dialog).getByText("kim@example.com")).toBeVisible());
    await userEvent.keyboard("{Escape}");
  },
};

export const SeriesAsChart: Story = {
  args: { payload: RESULT_SAMPLES.series },
  play: async ({ canvasElement }) => {
    const canvas = view(canvasElement);
    await expect(canvas.getByRole("tab", { name: r.chart })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(canvas.getByRole("figure")).toBeVisible();
    await userEvent.click(canvas.getByRole("tab", { name: r.table }));
    await expect(canvas.getByRole("region", { name: "Revenue per month" })).toBeVisible();
  },
};

export const TableEnglish: Story = {
  args: { payload: RESULT_SAMPLES.table, label: rEn.heading },
  globals: { locale: "en" },
  play: async ({ canvasElement }) => {
    const canvas = view(canvasElement);
    await expect(canvas.getByText(rEn.shape.list(240))).toBeVisible();
    await expect(canvas.getByRole("button", { name: rEn.sortBy("Customer") })).toBeVisible();
  },
};

export const SeriesEnglish: Story = {
  args: { payload: RESULT_SAMPLES.series, label: rEn.heading },
  globals: { locale: "en" },
  play: async ({ canvasElement }) => {
    const canvas = view(canvasElement);
    await expect(canvas.getByText(rEn.shape.timeSeries(5))).toBeVisible();
    await expect(canvas.getByRole("figure")).toBeVisible();
  },
};

export const MarkdownEnglish: Story = {
  args: { payload: RESULT_SAMPLES.markdown, label: rEn.heading },
  globals: { locale: "en" },
  play: async ({ canvasElement }) => {
    await expect(view(canvasElement).getByText(rEn.shape.text)).toBeVisible();
  },
};

export const FileEnglish: Story = {
  args: { payload: RESULT_SAMPLES.file, label: rEn.heading },
  globals: { locale: "en" },
  play: async ({ canvasElement }) => {
    const canvas = view(canvasElement);
    await expect(canvas.getByText(rEn.shape.file)).toBeVisible();
    await expect(canvas.getByText(/4\.5 MB/)).toBeVisible();
  },
};

export const ScalarCurrency: Story = {
  args: { payload: RESULT_SAMPLES.scalar },
  play: async ({ canvasElement }) => {
    await expect(view(canvasElement).getByText(/18\.250,50\s€/)).toBeVisible();
  },
};

export const ScalarDate: Story = {
  args: { payload: RESULT_SAMPLES.date },
  play: async ({ canvasElement }) => {
    await expect(view(canvasElement).getByText(/2026/)).toBeVisible();
  },
};

export const Csv: Story = {
  args: { payload: RESULT_SAMPLES.csv },
  play: async ({ canvasElement }) => {
    await expect(view(canvasElement).getByText("Hamburg, Altona")).toBeVisible();
  },
};

export const XlsxSheets: Story = {
  args: { payload: RESULT_SAMPLES.sheets },
  play: async ({ canvasElement }) => {
    const canvas = view(canvasElement);
    await expect(canvas.getByText("Travel")).toBeVisible();
    await userEvent.click(canvas.getByRole("tab", { name: "Q4" }));
    await expect(canvas.getByText("Hardware")).toBeVisible();
  },
};

export const Xml: Story = {
  args: { payload: RESULT_SAMPLES.xml },
  play: async ({ canvasElement }) => {
    const canvas = view(canvasElement);
    await expect(canvas.getByRole("button", { name: "order" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await expect(canvas.getByText("7781")).toBeVisible();
    await expect(canvas.getByText("Acme GmbH")).toBeVisible();
  },
};

export const InvalidXml: Story = {
  args: { payload: { mime: "application/xml", data: "<order><open></order>" } },
  play: async ({ canvasElement }) => {
    await expect(view(canvasElement).getByText(r.invalidXml)).toBeVisible();
  },
};

export const HtmlSandboxed: Story = {
  args: { payload: RESULT_SAMPLES.html },
  play: async ({ canvasElement }) => {
    const frame = canvasElement.querySelector("iframe");
    if (!frame) throw new Error("iframe missing");
    await expect(frame.getAttribute("sandbox")).toBe("");
    await expect(frame.getAttribute("srcdoc")).toContain("Content-Security-Policy");
    await expect(frame.getAttribute("srcdoc")).toContain("default-src 'none'");
    await expect(canvasElement.querySelector("h1")).toBeNull();
    await expect(canvasElement.ownerDocument.body.innerHTML).not.toContain('pwned"</script><');
  },
};

export const Markdown: Story = {
  args: { payload: RESULT_SAMPLES.markdown },
  play: async ({ canvasElement }) => {
    await expect(
      view(canvasElement).getByRole("heading", { name: "Weekly summary" }),
    ).toBeVisible();
  },
};

export const Pdf: Story = {
  args: { payload: RESULT_SAMPLES.pdf },
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(canvasElement.querySelector("object")?.getAttribute("data")).toMatch(/^blob:/),
    );
    await expect(canvasElement.querySelector("object")).toHaveAttribute("type", "application/pdf");
    await expect(
      view(canvasElement).getByRole("link", { name: /invoice-7781\.pdf/ }),
    ).toBeVisible();
  },
};

export const Image: Story = {
  args: { payload: RESULT_SAMPLES.image },
  play: async ({ canvasElement }) => {
    await expect(await view(canvasElement).findByRole("img", { name: "chart.png" })).toBeVisible();
  },
};

export const Audio: Story = {
  args: { payload: RESULT_SAMPLES.audio },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector("audio[controls]")).not.toBeNull();
  },
};

export const Video: Story = {
  args: { payload: RESULT_SAMPLES.video },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector("video[controls]")).not.toBeNull();
  },
};

export const OtherFile: Story = {
  args: { payload: RESULT_SAMPLES.file },
  play: async ({ canvasElement }) => {
    const link = view(canvasElement).getByRole("link", { name: /export\.zip/ });
    await expect(link).toHaveAttribute("href", "https://example.com/export.zip");
    await expect(view(canvasElement).getByText(/4,5 MB/)).toBeVisible();
  },
};

export const PlainText: Story = { args: { payload: RESULT_SAMPLES.text } };

export const RawViewWithCopy: Story = {
  play: async ({ canvasElement }) => {
    const canvas = view(canvasElement);
    await userEvent.click(canvas.getByRole("radio", { name: r.raw }));
    const raw = canvas.getByRole("textbox", { name: r.raw });
    await expect((raw as HTMLTextAreaElement).value).toContain('"cus_1042"');
    await expect(canvas.getByRole("button", { name: r.copy })).toBeEnabled();
  },
};

export const LargeRawShowsAll: Story = {
  args: { payload: { ...RESULT_SAMPLES.table, truncated: true } },
  play: async ({ canvasElement }) => {
    const canvas = view(canvasElement);
    await expect(canvas.getByText(r.truncated)).toBeVisible();
    await userEvent.click(canvas.getByRole("radio", { name: r.raw }));
    const more = canvas.getByRole("button", { name: /Alle .* anzeigen/ });
    await userEvent.click(more);
    await expect(canvas.getByRole("button", { name: r.showLess })).toBeVisible();
  },
};

export const InResultCard: StoryObj<typeof SurfacePlayer> = {
  render: (args) => <SurfacePlayer {...args} />,
  args: {
    surfaceId: "result-card",
    onAction: fn(),
    messages: [
      cardToSurface(
        {
          id: "result-card",
          ref: "r1",
          kind: "result",
          title: "Invoices exported",
          state: "open",
          outcome: "success",
          summary: "240 invoices exported to Drive.",
          result: RESULT_SAMPLES.csv,
        },
        labels,
      ),
    ],
  },
  play: async ({ canvasElement }) => {
    await expect(view(canvasElement).getByText("Hamburg, Altona")).toBeVisible();
  },
};
