import { describe, expect, test } from "bun:test";
import { DropZone } from "@ui/molecules/drop-zone";
import { renderAction } from "./action-button";
import { ActionMenu } from "./action-menu";
import { Button } from "./button";
import { FactList } from "./fact-list";
import { FilePreview } from "./file-preview";
import { PageHeader } from "./page-header";
import { StatusStrip } from "./status-strip";
import { SummaryLine } from "./summary-line";
import { render, renderInRouter } from "./test-utils";

describe("loading shapes", () => {
  test("PageHeader keeps title bar, badge and action placeholders, and an h1", async () => {
    const html = await renderInRouter(
      <PageHeader title="Runs" loading loadingSlots={{ badge: true, actions: true }} />,
    );
    expect(html).toContain('data-loading-phase="reserve"');
    expect(html).toContain("<h1");
    expect(html.match(/data-slot="skeleton"/g)?.length).toBe(3);
    expect(html).toContain('data-slot="page-header-grid"');
    expect(html).toContain('data-slot="page-actions"');
  });

  test("PageHeader loading draws only the slots the loaded header has", async () => {
    const html = await renderInRouter(<PageHeader title="Runs" loading />);
    expect(html.match(/data-slot="skeleton"/g)?.length).toBe(1);
    expect(html).not.toContain('data-slot="page-actions"');
  });

  test("StatusStrip, SummaryLine and FactList draw their own shape", () => {
    expect(render(<StatusStrip tone="ok" line="x" loading />)).toContain(
      'data-loading-phase="reserve"',
    );
    expect(render(<SummaryLine text="x" loading />)).toContain('data-slot="skeleton"');
    const facts = render(<FactList items={[]} loading={3} />);
    expect(facts.match(/data-slot="skeleton"/g)?.length).toBe(6);
    expect(facts).not.toContain("<dl");
  });

  test("content without loading renders as before", () => {
    expect(render(<StatusStrip tone="ok" line="fine" />)).toContain("fine");
    expect(render(<FactList items={[{ label: "a", value: "b" }]} />)).toContain("<dl");
    const stacked = render(<FactList layout="stacked" items={[{ label: "a", value: "b" }]} />);
    expect(stacked).toContain('data-shape="stacked"');
    expect(stacked).toContain('class="space-y-3"');
  });

  test("Button keeps its label in place and shows a spinner", () => {
    const html = render(
      <Button pending data-testid="pending-button">
        Freigeben
      </Button>,
    );
    expect(html).toContain("invisible");
    expect(html).toContain("Freigeben");
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("disabled");
  });
});

describe("files", () => {
  test("the drop zone is a labelled file input; a stored PDF previews as a card", () => {
    const drop = render(
      <DropZone
        title="Datei hierher ziehen oder auswählen"
        onFiles={() => {}}
        accept=".csv"
        testId="drop"
      />,
    );
    expect(drop).toContain('type="file"');
    expect(drop).toContain('data-testid="drop-input"');
    expect(drop).toContain("Datei hierher ziehen oder auswählen");
    const pdf = render(
      <FilePreview
        name="Rechnung.pdf"
        mimeType="application/pdf"
        size={2048}
        url="/f/1"
        testId="p"
      />,
    );
    expect(pdf).toContain('data-preview-kind="pdf"');
    expect(pdf).toContain('data-testid="p-open"');
    const csv = render(<FilePreview name="a.csv" text={"x,y\n1,2"} testId="c" />);
    expect(csv).toContain("<table");
  });

  test("a previewed document adds no h1 or h2 to the page", () => {
    const md = render(
      <FilePreview name="a.md" mimeType="text/markdown" text={"# Titel\n\n## Teil\n\nText"} />,
    );
    expect(md).not.toMatch(/<h[12][\s>]/);
    expect(md).toMatch(/<h3[^>]*>Titel</);
    expect(md).toMatch(/<h4[^>]*>Teil</);
  });
});

describe("actions", () => {
  test("a spec draws one button in the grammar; an element passes through", () => {
    const html = render(
      <StatusStrip
        tone="warn"
        line="Freigabe fehlt"
        action={{ label: "Freigeben", variant: "primary", testId: "go" }}
      />,
    );
    expect(html).toContain('data-testid="go"');
    expect(html).toContain('data-variant="default"');
    expect(html).toContain("max-sm:basis-full");
    expect(render(renderAction(<span>own</span>))).toBe("<span>own</span>");
  });

  test("menu entries carry their data attributes", () => {
    const html = render(
      <ActionMenu
        items={[{ label: "Freigeben", testId: "one", data: { "data-opens": "approval" } }]}
      />,
    );
    expect(html).toContain('data-opens="approval"');
  });
});
