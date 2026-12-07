import { describe, expect, test } from "bun:test";
import { render } from "@/components/cockpit/patterns/test-utils";
import { RunDetailSkeleton } from "./runs-detail";

describe("run detail loading", () => {
  test("stands in with the strip, summary, facts, step graph, result panel and step chain", () => {
    const html = render(<RunDetailSkeleton />);
    expect(html).toContain('data-slot="run-detail-skeleton"');
    expect(html).toContain('data-slot="status-strip"');
    expect(html).toContain('data-slot="fact-list"');
    expect(html).toContain('data-testid="run-detail-loading"');
    expect(html.split("rounded-xl border bg-card p-6").length - 1).toBe(2);
    expect(html).toContain("before:left-[9px]");
    expect(html).not.toContain('data-slot="rows-skeleton"');
  });
});
