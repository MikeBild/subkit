import { describe, expect, test } from "bun:test";
import { DetailPage } from "./detail-page";
import { SideDetailsContext } from "./side-details";
import { renderInRouter } from "./test-utils";

const page = (
  <DetailPage
    testId="p"
    back={{ to: "/workflows", label: "Workflows" }}
    title="Tägliches Briefing"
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

  test("a side panel never pulls the facts out into an open column", async () => {
    const html = await renderInRouter(
      <SideDetailsContext.Provider value={{ target: null }}>{page}</SideDetailsContext.Provider>,
    );
    expect(html).toContain('data-testid="p-technical-toggle"');
    expect(html).toContain("Technische Angaben");
    expect(html).not.toContain("side-details-technical");
    expect(html).not.toContain("route_release");
  });

  test("the English page names the section “Technical details”", async () => {
    const html = await renderInRouter(page, "en");
    expect(html).toContain("Technical details");
  });
});
