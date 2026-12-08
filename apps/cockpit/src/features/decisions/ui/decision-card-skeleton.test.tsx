import { describe, expect, test } from "bun:test";
import { render } from "@/components/cockpit/patterns/test-utils";
import { DecisionCardSkeleton } from "./decision-card";

describe("decision card loading", () => {
  test("keeps the card frame, meta row, title, effect and action footer", () => {
    const html = render(<DecisionCardSkeleton testId="d" />);
    expect(html).toContain("min-h-[162px] gap-1.5 rounded-2xl border border-l-2 p-3");
    expect(html).toContain("@sm:flex-row @sm:items-start @sm:justify-between");
    expect(html).toContain("mt-auto flex flex-wrap items-center justify-between gap-2");
    expect(html.split('data-slot="skeleton"').length - 1).toBe(6);
  });
});
