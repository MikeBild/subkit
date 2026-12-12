import { describe, expect, test } from "bun:test";
import { PageHeader, TopPageHeader } from "./page-header";
import { renderInRouter } from "./test-utils";

const count = (html: string, pattern: RegExp) => [...html.matchAll(pattern)].length;

describe("P2 PageHeader", () => {
  test("renders the one h1, its actions right, and no toggle it does not own", async () => {
    const html = await renderInRouter(
      <PageHeader
        title="Workflows"
        badge={<span data-x="badge" />}
        purpose="What it is for"
        action={
          <button type="button" data-testid="x">
            Run
          </button>
        }
        menu={<span data-x="menu" />}
      />,
    );
    expect(count(html, /<h1/g)).toBe(1);
    expect(html).toContain('data-slot="page-actions"');
    expect(html).toContain('data-slot="page-purpose"');
    expect(html).not.toContain("sidebar-trigger");
    expect(html).not.toContain('data-testid="detail-back"');
  });

  test("a record's page carries the back link to its list, never its own name", async () => {
    const html = await renderInRouter(
      <PageHeader title="account-notify" back={{ to: "/workflows", label: "Workflows" }} />,
    );
    expect(html).toContain('data-testid="detail-back"');
    expect(html).toContain('data-slot="page-back"');
    expect(html).toMatch(/href="\/cockpit\/workflows"/);
    expect(count(html, />account-notify</g)).toBe(1);
  });

  test("an eyebrow names the area above the h1 and is no heading itself", async () => {
    const html = await renderInRouter(<PageHeader eyebrow="Knowledge" title="Sources" />);
    expect(html).toContain('data-slot="page-eyebrow"');
    expect(html.indexOf("Knowledge")).toBeLessThan(html.indexOf("<h1"));
    expect(count(html, /<h[1-6]/g)).toBe(1);
  });
});

describe("P2 TopPageHeader", () => {
  test("shows the title visibly with help beside it, actions right and the count line under the title row", async () => {
    const html = await renderInRouter(
      <TopPageHeader
        title="Workflows"
        summary={<span data-x="summary">17 Workflows</span>}
        help="What it is for"
        action={
          <button type="button" data-testid="x">
            Create
          </button>
        }
      />,
    );
    expect(count(html, /<h1/g)).toBe(1);
    const titleRow = html.slice(
      html.indexOf('data-slot="page-title-row"'),
      html.indexOf('data-slot="page-actions"'),
    );
    expect(titleRow).toContain(">Workflows</h1>");
    expect(titleRow).toContain('data-testid="page-help"');
    expect(html.indexOf('data-slot="page-title-row"')).toBeLessThan(
      html.indexOf('data-slot="page-summary"'),
    );
    expect(html.indexOf('data-slot="page-summary"')).toBeLessThan(
      html.indexOf('data-slot="page-actions"'),
    );
    expect(html).not.toContain('data-slot="page-purpose"');
  });

  test("renders a visible h1 in the title role, never a screen-reader-only one (Calm UI R3)", async () => {
    for (const element of [
      <TopPageHeader key="bare" title="Settings" />,
      <TopPageHeader key="full" title="Connectors" summary="25 Connectors" help="What it is for" />,
    ]) {
      const html = await renderInRouter(element);
      const h1 = html.match(/<h1[^>]*>/g) ?? [];
      expect(h1).toHaveLength(1);
      expect(h1[0]).not.toContain("sr-only");
      expect(h1[0]).toContain("text-2xl");
      expect(h1[0]).toContain("font-semibold");
    }
  });

  test("uses the same title class as a record's PageHeader", async () => {
    const top = await renderInRouter(<TopPageHeader title="Sources" />);
    const record = await renderInRouter(<PageHeader title="Sources" />);
    const titleClass = (html: string) => html.match(/<h1[^>]*class="([^"]*)"/)?.[1];
    expect(titleClass(top)).toBeDefined();
    expect(titleClass(top)).toBe(titleClass(record));
  });
});
