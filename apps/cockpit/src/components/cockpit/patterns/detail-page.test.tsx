import { describe, expect, test } from "bun:test";
import { DetailPage, DetailPageLoading } from "./detail-page";
import { renderInRouter } from "./test-utils";

const page = (
  <DetailPage
    testId="p"
    back={{ to: "/workflows", label: "Workflows" }}
    title="Daily briefing"
    technical={<span data-x="fact">route_release</span>}
  >
    <p>Inhalt</p>
  </DetailPage>
);

describe("detail page layers (R6)", () => {
  test("technical facts sit only in a closed “Technische Angaben” section at the end", async () => {
    const html = await renderInRouter(page);
    const toggle = html.indexOf('data-testid="p-technical-toggle"');
    expect(toggle).toBeGreaterThan(html.indexOf("Inhalt"));
    expect(html).toContain("Technische Angaben");
    expect(html).toContain('data-testid="p-technical"');
    expect(html).toMatch(
      /data-testid="p-technical"[^>]*data-state="closed"|data-state="closed"[^>]*data-testid="p-technical"/,
    );
    expect(html).not.toContain("route_release");
    expect(html).not.toContain("Technisch<");
  });

  test("the English page names the section “Technical details”", async () => {
    const html = await renderInRouter(page, "en");
    expect(html).toContain("Technical details");
  });
});

describe("detail page loading", () => {
  const back = { to: "/workflows", label: "Workflows" };

  test("draws only the header slots, strip and tabs the loaded page has", async () => {
    const html = await renderInRouter(
      <DetailPageLoading
        testId="l"
        back={back}
        purpose
        purposeLines={1}
        tabs
        badge={false}
        strip={false}
      >
        <p data-x="body">body</p>
      </DetailPageLoading>,
    );
    expect(html).toContain('data-slot="page-header-grid"');
    expect(html).toContain('data-slot="page-purpose-loading"');
    expect(html).toContain('class="flex max-w-3xl items-start pt-0.5 @xl:col-span-2 h-5"');
    expect(html).toContain('data-slot="detail-tabs-loading"');
    expect(html).not.toContain('data-testid="l-strip"');
    expect(html).not.toContain("rounded-full");
    expect(html).toContain('data-x="body"');
  });

  test("keeps the strip, badge and action placeholders by default", async () => {
    const html = await renderInRouter(<DetailPageLoading testId="l" back={back} />);
    expect(html).toContain('data-testid="l-strip"');
    expect(html).toContain('data-slot="page-actions"');
    expect(html).not.toContain('data-slot="detail-tabs-loading"');
  });
});
