import { describe, expect, test } from "bun:test";
import { RAIL_MAX_STEPS, railWindow, StatusRail } from "@ui/molecules/status-rail";
import type { StepState } from "@ui/organisms/step-graph";
import { renderToStaticMarkup } from "react-dom/server";

const WORDS: Record<StepState, string> = {
  done: "erledigt",
  active: "aktuell",
  pending: "folgt",
  failed: "fehlgeschlagen",
  waiting: "wartet",
};

const rail = (props: Partial<Parameters<typeof StatusRail>[0]> = {}) =>
  renderToStaticMarkup(
    <StatusRail
      state="running"
      label="Schritt 3/5 · GitHub"
      railLabel="Fortschritt"
      stepWords={WORDS}
      steps={[
        { label: "Kontext", state: "done" },
        { label: "Modell", state: "done" },
        { label: "GitHub", state: "active" },
        { label: "Mail", state: "pending" },
        { label: "Bericht", state: "pending" },
      ]}
      {...props}
    />,
  );

describe("StatusRail", () => {
  test("is a polite status with a visible label and a named step list", () => {
    const html = rail();
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('aria-label="Fortschritt"');
    expect(html).toContain(">Schritt 3/5 · GitHub</span>");
    expect(html).toContain('data-state="running"');
  });

  test("marks the current step and names every step for screen readers", () => {
    const html = rail();
    expect(html.match(/aria-current="step"/g)?.length).toBe(1);
    expect(html).toContain("GitHub: aktuell");
    expect(html).toContain("Kontext: erledigt");
    expect(html).toContain("Bericht: folgt");
  });

  test("a waiting or failed step is the current one and carries its icon", () => {
    const waiting = rail({
      state: "you",
      steps: [
        { label: "A", state: "done" },
        { label: "B", state: "waiting" },
      ],
    });
    expect(waiting).toContain("B: wartet");
    expect(waiting).toContain('aria-current="step"');
    expect(waiting).toContain("lucide-hand");
    const failed = rail({
      state: "failed",
      steps: [
        { label: "A", state: "done" },
        { label: "B", state: "failed" },
      ],
    });
    expect(failed).toContain("lucide-x");
  });

  test("markers and icons are hidden from assistive technology", () => {
    const html = rail({ steps: [] });
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain('role="list"');
    expect(html).toContain("motion-safe:animate-spin");
  });

  test("motion only where the person allows it, no arbitrary text sizes", () => {
    const html = rail({ state: "preparing", steps: [{ label: "A", state: "active" }] });
    expect(html).toContain("motion-safe:animate-pulse");
    expect(html).not.toMatch(/(?<!motion-safe:)animate-(spin|pulse)/);
    expect(html).not.toContain("text-[");
    expect(html).not.toContain("text-white");
  });

  test("the xs size uses meta text", () => {
    expect(rail({ size: "xs" })).toContain("text-xs");
  });

  test("a parent live region can switch the rail's own announcements off", () => {
    const html = rail({ live: false });
    expect(html).not.toContain('role="status"');
    expect(html).not.toContain("aria-live");
  });

  test("long runs show the window around the current step", () => {
    const steps = Array.from({ length: 12 }, (_, i) => ({
      state: (i < 8 ? "done" : i === 8 ? "active" : "pending") as StepState,
    }));
    const view = railWindow(steps);
    expect(view.steps).toHaveLength(RAIL_MAX_STEPS);
    expect(view.steps.some((step) => step.state === "active")).toBe(true);
    expect(railWindow(steps.slice(0, 4)).steps).toHaveLength(4);
  });
});
